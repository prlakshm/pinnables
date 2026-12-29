import { readFileSync, writeFileSync, existsSync, mkdtempSync, rmSync } from "fs";
import { spawn } from "child_process";
import { tmpdir } from "os";
import { join } from "path";
import { pool } from "./resolvers/task-runner";
import { isCorrectFile } from "./utils/is-correct-file";
import { renderPinContext as renderOld } from "/private/tmp/claude-501/s/322370021228/scratchpad/rb/old-shared/packages/shared/src/render";
import { renderPinContext as renderNew } from "/path/to/pinnables/.claude/worktrees/filled-from/packages/shared/src/render";

// React Bench on Codex. See CODEX-PROTOCOL.md. Same prompt, pins, grading, limit and retry as the Opus 5.5 run.
const DATA = "/private/tmp/claude-501/s/322370021228/scratchpad/rb/data";
const REPO_APP = "/private/tmp/claude-501/s/322370021228/scratchpad/rb/repo/packages/benchmark";
const AGENT_CWD = "/private/tmp/claude-501/s/322370021228/scratchpad/rb/app-src"; // the app without e2e/ (the answer key)
const CODEX = `${process.env.HOME}/.local/bin/codex`;
const CONCURRENCY = Number(process.env.BENCH_CONCURRENCY ?? 4);
const MODEL = process.env.BENCH_MODEL ?? "gpt-6.2-sol";
const EFFORT = process.env.BENCH_EFFORT ?? "medium";
const OUT = `${DATA}/${process.env.BENCH_OUT ?? `final-codex-${MODEL}-${EFFORT}.json`}`;
const LIMIT_MS = 120_000;
const CONDITIONS = (process.env.BENCH_ARMS ?? "no-tool,pinnables,pinnables-new").split(",");

const clean: string[] = JSON.parse(readFileSync(`${DATA}/slices.json`, "utf8"))[process.env.BENCH_SLICE ?? "final"];
let CASES: string[];
if (process.env.BENCH_CASE) CASES = process.env.BENCH_CASE.split(",");
else {
  const all = [...clean];
  let seed = 20261228; const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  for (let i = all.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [all[i], all[j]] = [all[j], all[i]]; }
  CASES = all.slice(0, Number(process.env.BENCH_N ?? 60));
}

const SCHEMA = { type: "object", additionalProperties: false, properties: { filePath: { type: "string", description: "Relative path e.g. components/styled/styled-card.tsx" }, componentName: { type: "string" }, confidence: { type: "string", enum: ["high", "medium", "low"] } }, required: ["filePath", "componentName", "confidence"] };
const SCHEMA_FILE = join(DATA, "codex-schema.json");
writeFileSync(SCHEMA_FILE, JSON.stringify(SCHEMA));

type Run = { rateLimited?: boolean; filePath: string | null; componentName: string | null; ms: number; commands: number; usage: any; model: string | null; err: string | null; infra: boolean; timedOut: boolean };

const runOnce = (prompt: string): Promise<Run> => new Promise((resolve) => {
  const dir = mkdtempSync(join(tmpdir(), "codex-run-"));
  const outFile = join(dir, "answer.json");
  const start = performance.now();
  const env = { ...process.env }; delete env.OPENAI_API_KEY; delete env.CODEX_API_KEY; delete env.CURSOR_API_KEY; delete env.ANTHROPIC_API_KEY; delete env.CLAUDECODE;
  const child = spawn(CODEX, ["exec", "--json", "--ephemeral", "--skip-git-repo-check", "-s", "read-only", "-m", MODEL, "--effort", EFFORT, "-C", AGENT_CWD, "--output-schema", SCHEMA_FILE, "-o", outFile, "-"], { env, stdio: ["pipe", "pipe", "pipe"] });
  let buf = ""; let commands = 0; const cmdLog: string[] = []; let usage: any = null; let model: string | null = null; let stderr = ""; let sawTurn = false; let timedOut = false; let rateLimited = false;
  child.stdout.on("data", (d) => {
    buf += d; let i;
    while ((i = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, i); buf = buf.slice(i + 1);
      try {
        const ev = JSON.parse(line);
        if (ev.type === "item.completed" && ev.item?.type === "command_execution") { commands++; cmdLog.push(String(ev.item.command).slice(0,400)); }
        if (ev.type === "turn.completed") { sawTurn = true; usage = ev.usage ?? usage; }
        if (ev.model) model = ev.model;
        if (ev.type === "error" && /rate limit/i.test(String(ev.message))) rateLimited = true;
      } catch {}
    }
  });
  child.stderr.on("data", (d) => { stderr += d; });
  const timer = setTimeout(() => { timedOut = true; child.kill("SIGTERM"); setTimeout(() => child.kill("SIGKILL"), 3000); }, LIMIT_MS);
  child.on("close", (code) => {
    clearTimeout(timer);
    const ms = timedOut ? LIMIT_MS : performance.now() - start;
    let filePath: string | null = null; let componentName: string | null = null;
    try { const o = JSON.parse(readFileSync(outFile, "utf8")); filePath = typeof o.filePath === "string" ? o.filePath : null; componentName = typeof o.componentName === "string" ? o.componentName : null; } catch {}
    rmSync(dir, { recursive: true, force: true });
    const err = timedOut ? "timeout" : code === 0 ? null : `exit ${code}: ${stderr.slice(-300)}`;
    resolve({ filePath, componentName, ms, commands, usage, model, err, infra: !timedOut && !sawTurn && code !== 0, timedOut, rateLimited, cmdLog } as any);
  });
  child.stdin.end(prompt);
});

// React Bench's retry: one more try, with its own nudge, if no file was named. Times add up.
const runWithRetry = async (prompt: string): Promise<Run & { retried: boolean }> => {
  const first = await runOnce(prompt);
  if (first.filePath || first.infra) return { ...first, retried: false };
  const nudge = `${prompt}\n\nIMPORTANT: You must find and READ the actual source file. The component definitely exists in this codebase. Try searching with different patterns, then READ the file you find.`;
  const second = await runOnce(nudge);
  if (second.filePath) return { ...second, ms: first.ms + second.ms, commands: first.commands + second.commands, rateLimited: first.rateLimited || second.rateLimited, retried: true };
  return { ...first, retried: true };
};

const base = (d: string) => "I need to find the source file for a React component in this Next.js app. " + d + ". Where is it defined?";
const pinText = (row: any, renderPinContext: typeof renderNew) => {
  const now = "2026-12-24T00:00:00.000Z";
  const root = row.pin.projectRoot === REPO_APP ? AGENT_CWD : row.pin.projectRoot;
  const pin = { ...row.pin, projectRoot: root, id: "pin-1", kind: "element", status: "todo", route: "/", captureState: "default", name: null, annotation: "", styleEdits: {}, liveSends: [], drawings: [], createdAt: now, updatedAt: now };
  return renderPinContext({ relationships: [], pins: [pin] } as any, pin as any, "pins/pin-1.png");
};

// BENCH_PINS names the capture the new-pin arm reads (pins-v4.json for the fourth version).
const newPins = new Map<string, any>(JSON.parse(readFileSync(DATA + "/" + (process.env.BENCH_PINS ?? "pins-filled.json"), "utf8")).map((r: any) => [r.testId, r]));
const pins = new Map<string, any>(JSON.parse(readFileSync(DATA + "/pins-main.json", "utf8")).map((r: any) => [r.testId, r]));
const done: Record<string, any> = existsSync(OUT) ? JSON.parse(readFileSync(OUT, "utf8")) : {};
let failStreak = 0;
// Budget stop: price per million tokens (input, cached input, output). Stops before starting a run once spent.
const PRICES: Record<string, [number, number, number]> = { "gpt-6.2-sol": [2, 0.2, 10], "gpt-6-sol": [2, 0.2, 10], "gpt-6-astra": [10, 1, 50] };
const BUDGET = Number(process.env.BENCH_BUDGET_USD ?? 9.5);
const costOf = (u: any) => { const [i, c, o] = PRICES[MODEL] ?? [10, 1, 50]; const inp = u?.input_tokens ?? 0, ca = u?.cached_input_tokens ?? 0, out = u?.output_tokens ?? 0; return ((inp - ca) * i + ca * c + out * o) / 1e6; };
let spent = Object.values(done).reduce((a: number, v: any) => a + (v.usd ?? 0), 0);

// One place builds the prompt, so a dry run can write out exactly what a real run sends.
const promptFor = (testId: string, cond: string) => {
  const row = pins.get(testId);
  const src = cond === "pinnables-new" ? newPins.get(testId) : row;
  const extra = cond !== "no-tool" && src?.pin ? pinText(src, cond === "pinnables-new" ? renderNew : (renderOld as any)) : null;
  return { row, extra, prompt: extra ? base(row.description) + "\n\n" + extra : base(row.description) };
};

const main = async () => {
  if (process.argv.includes("--dry")) {
    console.log("cases", CASES.length, "| with a pin:", CASES.filter((t) => pins.get(t)?.pin).length, "| in clean:", CASES.every((c) => clean.includes(c)));
    console.log("first 5:", CASES.slice(0, 5).join(", "));
    // BENCH_DUMP=file writes every prompt this run would send, in order, and sends nothing.
    if (process.env.BENCH_DUMP) { writeFileSync(process.env.BENCH_DUMP, JSON.stringify(CASES.flatMap((t) => CONDITIONS.map((cond) => ({ key: t + ":" + cond, prompt: promptFor(t, cond).prompt }))), null, 1)); console.log("prompts written:", CASES.length * CONDITIONS.length, "| model", MODEL, "| effort", EFFORT, "| concurrency", CONCURRENCY, "| out", OUT, "| already recorded there:", Object.keys(done).length); }
    return;
  }
  const tasks = CASES.flatMap((testId, i) => {
    const order = CONDITIONS.map((_, k) => CONDITIONS[(k + i) % CONDITIONS.length]);
    return order.map((cond) => async () => {
      const key = testId + ":" + cond;
      if (done[key]) return;
      if (spent >= BUDGET) { console.log("budget reached ($" + spent.toFixed(2) + "), skipping " + key); return; }
      const { row, extra, prompt } = promptFor(testId, cond);
      const result = await runWithRetry(prompt);
      if (result.infra) { console.log("not recorded " + key + ": " + result.err); if (++failStreak >= 3) { console.log("stopping: 3 process failures in a row"); process.exit(3); } return; }
      failStreak = 0;
      const usd = costOf(result.usage); spent += usd;
      done[key] = { ...result, usd, correct: isCorrectFile(result.filePath, row.expected), expected: row.expected, hadHint: Boolean(extra), finishedAt: new Date().toISOString() };
      writeFileSync(OUT, JSON.stringify(done, null, 1));
      console.log(Object.keys(done).length + "/" + CASES.length * CONDITIONS.length, key, (result.ms / 1000).toFixed(1) + "s", result.commands + " cmds", "$" + usd.toFixed(3) + " (total $" + spent.toFixed(2) + ")", done[key].correct ? "ok" : "WRONG " + result.filePath, result.err ?? "");
    });
  });
  await pool(tasks, CONCURRENCY);
};
main();
