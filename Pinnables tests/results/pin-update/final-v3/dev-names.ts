import { readFileSync, writeFileSync, existsSync } from "fs";
import { query } from "@anthropic-ai/claude-agent-sdk";
import { runWithRetries, pool } from "./resolvers/task-runner";
import { isCorrectFile } from "./utils/is-correct-file";
import { renderPinContext as renderV2 } from "/private/tmp/claude-501/s/322370021228/scratchpad/rb/v2-shared/packages/shared/src/render";
import { renderPinContext as renderN1 } from "/private/tmp/claude-501/s/322370021228/scratchpad/rb/n1-shared/packages/shared/src/render";
import { renderPinContext as renderN2 } from "/private/tmp/claude-501/s/322370021228/scratchpad/rb/n2-shared/packages/shared/src/render";
import { renderPinContext as renderN3 } from "/private/tmp/claude-501/s/322370021228/scratchpad/rb/n3-shared/packages/shared/src/render";
import { renderPinContext as renderV3 } from "/path/to/pinnables/.claude/worktrees/filled-from/packages/shared/src/render";

// Naming check on development cases only. See PIN-UPDATE-PROTOCOL.md, "Naming check".
const DATA = "/private/tmp/claude-501/s/322370021228/scratchpad/rb/data";
const REPO_APP = "/private/tmp/claude-501/s/322370021228/scratchpad/rb/repo/packages/benchmark";
const AGENT_CWD = "/private/tmp/claude-501/s/322370021228/scratchpad/rb/app-src";
const CLAUDE = `${process.env.HOME}/.local/bin/claude`;
const OUT = `${DATA}/dev-names-claude.json`;
const SCHEMA = { type: "object", properties: { filePath: { type: "string", description: "Relative path e.g. components/styled/styled-card.tsx" }, componentName: { type: "string" }, confidence: { type: "string", enum: ["high", "medium", "low"] } }, required: ["filePath", "componentName", "confidence"] };

const runOnce = (model: string) => async (prompt: string): Promise<any> => {
  const start = performance.now();
  let filePath: string | null = null; const tools: string[] = []; let cost = 0; let sawResult = false; let crashed = false; let seen: string | null = null; let err: string | null = null; let usage: any = null;
  try {
    for await (const message of query({ prompt, options: { model, cwd: AGENT_CWD, pathToClaudeCodeExecutable: CLAUDE, allowedTools: ["Read", "Grep", "Glob", "Bash"], permissionMode: "dontAsk", persistSession: false, strictMcpConfig: true, mcpServers: {}, outputFormat: { type: "json_schema", schema: SCHEMA } } }) as any) {
      if (message.type === "system" && message.subtype === "init") seen = message.model ?? null;
      if (message.type === "assistant") for (const b of message.message.content) if (b.type === "tool_use" && b.name !== "StructuredOutput") tools.push(b.name);
      if (message.type === "result") { sawResult = true; cost = message.total_cost_usd ?? 0; usage = message.usage ?? null; if (message.subtype !== "success") err = message.subtype + ": " + String(message.result ?? "").slice(0, 200); else filePath = typeof message.structured_output?.filePath === "string" ? message.structured_output.filePath : null; }
    }
  } catch (e) { crashed = true; err = String(e).slice(0, 300); }
  return { filePath, componentName: null, ms: performance.now() - start, tools, cost, usage, model: seen, err, infra: crashed && !sawResult };
};

const ask = { orig: (d: string) => "I need to find the source file for a React component in this Next.js app. " + d + ". Where is it defined?", para: (d: string) => "In this Next.js app, which file defines this React component? " + d + "." };
const pinText = (row: any, render: typeof renderV3) => {
  const now = "2026-12-24T00:00:00.000Z";
  const root = row.pin.projectRoot === REPO_APP ? AGENT_CWD : row.pin.projectRoot;
  const pin = { ...row.pin, projectRoot: root, id: "pin-1", kind: "element", status: "todo", route: "/", captureState: "default", name: null, annotation: "", styleEdits: {}, liveSends: [], drawings: [], createdAt: now, updatedAt: now };
  return render({ relationships: [], pins: [pin] } as any, pin as any, "pins/pin-1.png");
};
const rows = new Map<string, any>(JSON.parse(readFileSync(DATA + "/pins-filled.json", "utf8")).map((r: any) => [r.testId, r]));
const clean = new Set<string>(JSON.parse(readFileSync(DATA + "/slices.json", "utf8")).clean);
const dev = [...rows.keys()].filter((t) => !clean.has(t) && rows.get(t).pin);
const wrappers = dev.filter((t) => pinText(rows.get(t), renderV2 as any) !== pinText(rows.get(t), renderV3));
const others = dev.filter((t) => !wrappers.includes(t));
let seed = 20261229; const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
for (let i = others.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [others[i], others[j]] = [others[j], others[i]]; }
const control = others.slice(0, 15);

type Arm = "n1" | "n2" | "n3";
const RENDER: Record<Arm, any> = { n1: renderN1, n2: renderN2, n3: renderN3 };
type Job = { testId: string; arm: Arm; q: "orig" | "para"; model: string; rep: number; group: string };
const jobs: Job[] = [];
for (const model of ["claude-opus-5-5", "claude-sonnet-4-6", "claude-haiku-5-5"]) for (const rep of [1, 2]) for (const q of ["orig", "para"] as const) for (const testId of wrappers) for (const arm of (rep % 2 ? ["n1", "n2", "n3"] : ["n3", "n2", "n1"]) as Arm[]) jobs.push({ testId, arm, q, model, rep, group: "wrapper" });

const done: Record<string, any> = existsSync(OUT) ? JSON.parse(readFileSync(OUT, "utf8")) : {};
let failStreak = 0;
const main = async () => {
  if (process.argv.includes("--dry")) {
    console.log("wrapper cases:", wrappers.join(", "), "\ncontrol cases:", control.join(", "), "\njobs:", jobs.length, "| all development:", [...wrappers, ...control].every((t) => !clean.has(t)));
    console.log("three texts differ on every wrapper case:", wrappers.every((t) => new Set((["n1", "n2", "n3"] as Arm[]).map((a) => pinText(rows.get(t), RENDER[a]))).size === 3), "| n1 is the product text:", wrappers.every((t) => pinText(rows.get(t), renderN1) === pinText(rows.get(t), renderV3)), "| leaks capture folder:", wrappers.some((t) => pinText(rows.get(t), renderN3).includes(REPO_APP)));
    return;
  }
  // Interleaved so no model or arm runs in one block.
  const order = jobs.map((job, i) => ({ job, k: (i * 7919) % jobs.length })).sort((a, b) => a.k - b.k).map((x) => x.job);
  await pool(order.map((job) => async () => {
    const key = [job.testId, job.arm, job.q, job.model, job.rep].join("|");
    if (done[key]) return;
    const row = rows.get(job.testId);
    const prompt = ask[job.q](row.description) + "\n\n" + pinText(row, RENDER[job.arm]);
    const result: any = await runWithRetries(runOnce(job.model), prompt);
    if (result.infra) { console.log("not recorded " + key + ": " + result.err); if (++failStreak >= 3) { console.log("stopping: 3 process failures in a row"); process.exit(3); } return; }
    failStreak = 0;
    done[key] = { ...result, ...job, correct: isCorrectFile(result.filePath, row.expected), expected: row.expected, finishedAt: new Date().toISOString() };
    writeFileSync(OUT, JSON.stringify(done, null, 1));
    console.log(Object.keys(done).length + "/" + jobs.length, key, (result.ms / 1000).toFixed(1) + "s", result.tools.length + " calls", done[key].correct ? "ok" : "WRONG " + result.filePath, result.err ?? "");
  }), 6);
};
main();
