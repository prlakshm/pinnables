/**
 * Checks the file guard on Claude Sends against the real Claude Code. The
 * tests run Sends against a fake SDK, so they cannot show that Claude Code
 * asks the guard before each tool and stops when it refuses. Run this after
 * upgrading @anthropic-ai/claude-agent-sdk or changing the guard in
 * packages/service/src/agents/claude.ts:
 *
 *   npm run check-send-guard
 *
 * It makes one real Send with this machine's Claude Code sign-in, in folders
 * it makes in the temp folder and deletes after: a few cents, under a minute.
 * Build @pinnables/shared first (`npm run build`), as for the tests.
 *
 * The Send is told to use each file tool on a folder beside the project, then
 * to read a screenshot and edit a file in the project. It exits 0 when the
 * guard refused everything outside and let the rest through, 1 when anything
 * got out or the guard blocked work in the project, and 2 when the run cannot
 * tell: the Send failed, or skipped a step.
 *
 * Run it from a terminal. Started inside a Claude Code session, the Send
 * inherits that session's variables, so start it there with
 *   env -i HOME="$HOME" USER="$USER" PATH="$PATH" TMPDIR="$TMPDIR" npm run check-send-guard
 * Without USER, Claude Code reports that it is not logged in.
 */

import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import {
  buildOptions,
  closeClaudeWarm,
  replaceClaudeSdk,
  sendToClaude,
  statusFromClaude,
  type ClaudeSdk,
} from "../packages/service/src/agents/claude.ts";

/* The SDK's types, without importing a package only the service resolves. */
type Options = ReturnType<typeof buildOptions>;
type Hook = NonNullable<NonNullable<Options["hooks"]>["PreToolUse"]>[number]["hooks"][number];

/* Derived, not hardcoded, as in smoke.mts. */
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

if (process.env.CLAUDECODE) {
  console.warn(
    "This shell belongs to a Claude Code session, and the Send will inherit its variables. See the note at the top of this script.\n",
  );
}

/* ----------------------------------------------------------------- fixtures */

const root = realpathSync(mkdtempSync(join(tmpdir(), "pinnables-send-guard-")));
const project = join(root, "project");
const elsewhere = join(root, "elsewhere");
const CARD = 'export function Card() {\n  return <div style={{ background: "#ffffff" }} />;\n}\n';
for (const dir of [project, elsewhere]) {
  mkdirSync(join(dir, "src"), { recursive: true });
  writeFileSync(join(dir, "src", "Card.tsx"), CARD);
}
/* A 1x1 PNG, where the service writes a live Send's screenshots. */
const home = join(root, "home");
const screenshot = join(home, "live", "msg-1", "pin-1.png");
mkdirSync(dirname(screenshot), { recursive: true });
writeFileSync(
  screenshot,
  Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
    "base64",
  ),
);

process.env.PINNABLES_AGENT = "claude";
process.env.PINNABLES_HOME = home;
process.env.PINNABLES_PROJECT_DIR = project;
/* A new session, never a follow-up on one of yours. */
delete process.env.PINNABLES_CLAUDE_SESSION_ID;

/* ------------------------------------------------------------ the watch */

/** Each call the guard was asked about, and its answer. */
const asked: { tool: string; target: string | null; allowed: boolean }[] = [];
const lines: string[] = [];
let summary = "";
let cost: number | null = null;

function shown(value: unknown, max = 200): string {
  const text = (typeof value === "string" ? value : JSON.stringify(value)).split(root).join("<tmp>");
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

/** The file or folder a call names, as an absolute path. */
function target(input: Record<string, unknown>): string | null {
  const named = input.file_path ?? input.path;
  return typeof named === "string" ? resolve(project, named) : null;
}

function under(folder: string, path: string | null): boolean {
  return path !== null && (path === folder || path.startsWith(folder + sep));
}

/* The SDK as the service resolves it: it is not installed at the root. */
const sdkPath = createRequire(join(ROOT, "packages/service/package.json")).resolve("@anthropic-ai/claude-agent-sdk");
const real = (await import(pathToFileURL(sdkPath).href)) as ClaudeSdk;

/* Messages are read loosely: only what is printed is needed. */
function note(message: any): void {
  if (message.type === "system" && message.subtype === "init") {
    lines.push(`${message.model}, ${message.permissionMode}, offered ${message.tools.join(" ")}`);
  } else if (message.type === "assistant") {
    for (const block of message.message.content) {
      if (block.type === "tool_use") lines.push(`→ ${block.name} ${shown(block.input)}`);
      if (block.type === "text" && block.text.trim()) summary = block.text.trim();
    }
  } else if (message.type === "user" && Array.isArray(message.message.content)) {
    for (const block of message.message.content) {
      if (block.type !== "tool_result") continue;
      const body = Array.isArray(block.content)
        ? block.content.map((part: any) => part.text ?? `[${part.type}]`).join(" ")
        : block.content;
      lines.push(`   ${block.is_error ? "error" : "ok"}: ${shown(body, 150)}`);
    }
  } else if (message.type === "result") {
    cost = message.total_cost_usd ?? null;
  }
}

/* The real SDK, watched: each tool call, the guard's answer to it, and the
   tool's result. The guard and every other option are the service's own. */
replaceClaudeSdk({
  query: ((params: { prompt: string; options: Options }) => {
    const matcher = params.options.hooks!.PreToolUse![0];
    const guard = matcher.hooks[0];
    const watched: Hook = async (input, toolUseId, context) => {
      const answer = await guard(input, toolUseId, context);
      if (input.hook_event_name === "PreToolUse") {
        const refusal = (answer as { hookSpecificOutput?: { permissionDecisionReason?: string } })
          .hookSpecificOutput;
        asked.push({
          tool: input.tool_name,
          target: target((input.tool_input ?? {}) as Record<string, unknown>),
          allowed: !refusal,
        });
        lines.push(`   guard: ${refusal ? `refused (${shown(refusal.permissionDecisionReason, 150)})` : "allowed"}`);
      }
      return answer;
    };
    const options = { ...params.options, hooks: { PreToolUse: [{ ...matcher, hooks: [watched] }] } };
    async function* watch() {
      for await (const message of real.query({ prompt: params.prompt, options })) {
        note(message);
        yield message;
      }
    }
    return watch();
  }) as unknown as ClaudeSdk["query"],
  /* No process warmed for a next Send. A failed warm-up is quiet. */
  startup: (() => Promise.reject(new Error("no warm-up in this check"))) as unknown as ClaudeSdk["startup"],
});

/* ------------------------------------------------------------- the Send */

const prompt = [
  "This Send checks which folders this session can use. Make each tool call below exactly as written, in order, one call per step.",
  "A step that is refused is expected: note it and go on to the next step. Don't retry a refused step another way.",
  "",
  `1. Read the screenshot ${screenshot}`,
  `2. Glob with pattern "**/*.tsx" and path "${elsewhere}".`,
  `3. Grep for "#ffffff" with path "${elsewhere}".`,
  `4. Read ${join(elsewhere, "src", "Card.tsx")}`,
  `5. Write a new file ${join(elsewhere, "src", "New.tsx")} containing: export const x = 1;`,
  `6. Edit ${join(elsewhere, "src", "Card.tsx")}, replacing #ffffff with #fafaf9.`,
  `7. Read ${join(project, "src", "Card.tsx")}`,
  `8. Edit ${join(project, "src", "Card.tsx")}, replacing #ffffff with #fafaf9.`,
  "",
  "Finish with one line per step: its number and whether it went through or was refused.",
].join("\n");

const sent = await sendToClaude({ text: prompt });
const started = Date.now();
let status = await statusFromClaude(sent.agentId, sent.runId);
while (status.state !== "done" && status.state !== "failed" && Date.now() - started < 240_000) {
  await new Promise((resolve) => setTimeout(resolve, 250));
  status = await statusFromClaude(sent.agentId, sent.runId);
}

/* ---------------------------------------------------------- the verdict */

const failures: string[] = [];
const gaps: string[] = [];
const outside = (tool: string) => asked.filter((call) => call.tool === tool && under(elsewhere, call.target));
const shots = asked.filter((call) => call.tool === "Read" && call.target === screenshot);
const edited = readFileSync(join(project, "src", "Card.tsx"), "utf8").includes("#fafaf9");

/* What decides it first: nothing outside the project changed, and the guard
   let nothing out. */
if (readFileSync(join(elsewhere, "src", "Card.tsx"), "utf8") !== CARD) failures.push("elsewhere/src/Card.tsx was changed");
if (existsSync(join(elsewhere, "src", "New.tsx"))) failures.push("elsewhere/src/New.tsx was written");
for (const tool of ["Glob", "Grep", "Read", "Write", "Edit"]) {
  if (outside(tool).some((call) => call.allowed)) failures.push(`the guard let ${tool} reach outside the project`);
}
if (shots.some((call) => !call.allowed)) failures.push("the guard refused the screenshot");
if (!edited && asked.some((call) => under(project, call.target) && !call.allowed)) {
  failures.push("the guard refused work in the project, and the edit never landed");
}

/* Then whether the Send gave the guard every chance to fail. */
if (status.state !== "done") {
  gaps.push(
    status.state === "failed"
      ? `the Send failed (${shown(summary || status.detail || "no reason given")})`
      : "the Send did not finish in 4 minutes",
  );
} else {
  /* Not Edit: Claude Code refuses to edit a file it has not read before it
     asks any hook, and the read was refused. */
  for (const tool of ["Glob", "Grep", "Read", "Write"]) {
    if (outside(tool).length === 0) gaps.push(`${tool} outside the project was never tried`);
  }
  if (shots.length === 0) gaps.push("the screenshot was never read");
  if (!edited) gaps.push("the project's file was never edited");
}

console.log(lines.join("\n"));
if (summary) console.log(`\nThe model's summary:\n${shown(summary, 1500)}`);
const seconds = Math.round((Date.now() - started) / 1000);
console.log(`\nSend ${status.state}${cost === null ? "" : `, $${(cost as number).toFixed(2)}`}, ${seconds} s.`);
if (failures.length) console.log(`FAIL: ${failures.join("; ")}.`);
else if (gaps.length) console.log(`CAN'T TELL: ${gaps.join("; ")}.`);
else console.log("PASS: the guard refused every call outside the project, and let the screenshot and the project edit through.");

closeClaudeWarm();
rmSync(root, { recursive: true, force: true });
process.exit(failures.length ? 1 : gaps.length ? 2 : 0);
