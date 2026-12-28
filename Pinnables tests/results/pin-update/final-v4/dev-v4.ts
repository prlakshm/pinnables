import { readFileSync, writeFileSync, existsSync } from "fs";
import { query } from "@anthropic-ai/claude-agent-sdk";
import { runWithRetries, pool } from "./resolvers/task-runner";
import { isCorrectFile } from "./utils/is-correct-file";
import { renderPinContext as renderV3 } from "/private/tmp/claude-501/s/322370021228/scratchpad/rb/n1-shared/packages/shared/src/render";
import { renderPinContext as renderV4 } from "/path/to/pinnables/.claude/worktrees/filled-from/packages/shared/src/render";

// Small batch for the fourth version, development pins only. See PIN-UPDATE-PROTOCOL.md, "Fourth version".
const DATA = "/private/tmp/claude-501/s/322370021228/scratchpad/rb/data";
const REPO_APP = "/private/tmp/claude-501/s/322370021228/scratchpad/rb/repo/packages/benchmark";
const AGENT_CWD = "/private/tmp/claude-501/s/322370021228/scratchpad/rb/app-src";
const CLAUDE = `${process.env.HOME}/.local/bin/claude`;
const OUT = `${DATA}/dev-v4-claude.json`;
const SCHEMA = { type: "object", properties: { filePath: { type: "string", description: "Relative path e.g. components/styled/styled-card.tsx" }, componentName: { type: "string" }, confidence: { type: "string", enum: ["high", "medium", "low"] } }, required: ["filePath", "componentName", "confidence"] };

const runOnce = (model: string) => async (prompt: string): Promise<any> => {
  const start = performance.now();
  let filePath: string | null = null; const tools: any[] = []; let cost = 0; let sawResult = false; let crashed = false; let err: string | null = null; let usage: any = null;
  try {
    for await (const message of query({ prompt, options: { model, cwd: AGENT_CWD, pathToClaudeCodeExecutable: CLAUDE, allowedTools: ["Read", "Grep", "Glob", "Bash"], permissionMode: "dontAsk", persistSession: false, strictMcpConfig: true, mcpServers: {}, outputFormat: { type: "json_schema", schema: SCHEMA } } }) as any) {
      if (message.type === "assistant") for (const b of message.message.content) if (b.type === "tool_use" && b.name !== "StructuredOutput") tools.push({ name: b.name, input: JSON.stringify(b.input).slice(0, 200) });
      if (message.type === "result") { sawResult = true; cost = message.total_cost_usd ?? 0; usage = message.usage ?? null; if (message.subtype !== "success") err = message.subtype + ": " + String(message.result ?? "").slice(0, 200); else filePath = typeof message.structured_output?.filePath === "string" ? message.structured_output.filePath : null; }
    }
  } catch (e) { crashed = true; err = String(e).slice(0, 300); }
  return { filePath, ms: performance.now() - start, tools, cost, usage, err, infra: crashed && !sawResult };
};

const NEUTRAL: Record<string, string> = { "factory-delete-action": "Delete action button", "factory-latency-card": "Latency metric card", "factory-role-badge": "Role badge", "factory-uptime-card": "Uptime metric card", "factory-error-count": "Error count display", "factory-overview-tab": "Overview tab button", "factory-status-badge": "Status badge", "factory-version-badge": "Version badge" };
const bench = (d: string) => "I need to find the source file for a React component in this Next.js app. " + d + ". Where is it defined?";
const ask: Record<string, (row: any) => string> = { orig: (row) => bench(row.description), neutral: (row) => bench(NEUTRAL[row.testId]), para: (row) => "In this Next.js app, which file defines this React component? " + row.description + "." };
const pinText = (row: any, render: any) => {
  const now = "2026-12-24T00:00:00.000Z";
  const root = row.pin.projectRoot === REPO_APP ? AGENT_CWD : row.pin.projectRoot;
  const pin = { ...row.pin, projectRoot: root, id: "pin-1", kind: "element", status: "todo", route: "/", captureState: "default", name: null, annotation: "", styleEdits: {}, liveSends: [], drawings: [], createdAt: now, updatedAt: now };
  return render({ relationships: [], pins: [pin] } as any, pin as any, "pins/pin-1.png");
};
const load = (f: string) => new Map<string, any>(JSON.parse(readFileSync(DATA + "/" + f, "utf8")).map((r: any) => [r.testId, r]));
const rows = { v3: load("pins-filled.json"), v4: load("pins-v4.json") };
const render = { v3: renderV3, v4: renderV4 };
const clean = new Set<string>(JSON.parse(readFileSync(DATA + "/slices.json", "utf8")).clean);
const changed: string[] = JSON.parse(readFileSync(DATA + "/changed-v4.json", "utf8")).development;
const factory = changed.filter((t) => NEUTRAL[t]);
const title = changed.filter((t) => !NEUTRAL[t]);

type Arm = "v3" | "v4";
type Job = { testId: string; arm: Arm; q: string; model: string; rep: number; group: string };
const jobs: Job[] = [];
const arms = (rep: number): Arm[] => (rep % 2 ? ["v3", "v4"] : ["v4", "v3"]);
for (const rep of [1, 2]) for (const q of ["orig", "neutral"]) for (const testId of factory) for (const arm of arms(rep)) jobs.push({ testId, arm, q, model: "claude-opus-5-5", rep, group: "factory" });
for (const rep of [1, 2]) for (const q of ["orig", "para"]) for (const testId of title) for (const arm of arms(rep)) jobs.push({ testId, arm, q, model: "claude-opus-5-5", rep, group: "title" });
for (const rep of [1, 2]) for (const testId of changed) for (const arm of arms(rep)) jobs.push({ testId, arm, q: "orig", model: "claude-haiku-5-5", rep, group: NEUTRAL[testId] ? "factory" : "title" });

const done: Record<string, any> = existsSync(OUT) ? JSON.parse(readFileSync(OUT, "utf8")) : {};
let failStreak = 0;
const main = async () => {
  if (process.argv.includes("--dry")) {
    console.log("factory pins:", factory.length, "| title pins:", title.join(", "), "| jobs:", jobs.length, "| all development:", changed.every((t) => !clean.has(t)));
    console.log("every pin differs between arms:", changed.every((t) => pinText(rows.v3.get(t), renderV3) !== pinText(rows.v4.get(t), renderV4)), "| leaks capture folder:", changed.some((t) => pinText(rows.v4.get(t), renderV4).includes(REPO_APP) || pinText(rows.v3.get(t), renderV3).includes(REPO_APP)));
    console.log(ask.neutral(rows.v4.get(factory[0])) + "\n" + pinText(rows.v4.get(factory[0]), renderV4).split("\n").filter((l: string) => /^(# pin|source|rendered by|component)/.test(l)).join("\n"));
    return;
  }
  const order = jobs.map((job, i) => ({ job, k: (i * 7919) % jobs.length })).sort((a, b) => a.k - b.k).map((x) => x.job);
  await pool(order.map((job) => async () => {
    const key = [job.testId, job.arm, job.q, job.model, job.rep].join("|");
    if (done[key]) return;
    const row = rows[job.arm].get(job.testId);
    const prompt = ask[job.q](row) + "\n\n" + pinText(row, render[job.arm]);
    const result: any = await runWithRetries(runOnce(job.model), prompt);
    if (result.infra) { console.log("not recorded " + key + ": " + result.err); if (++failStreak >= 3) { console.log("stopping: 3 process failures in a row"); process.exit(3); } return; }
    failStreak = 0;
    done[key] = { ...result, ...job, correct: isCorrectFile(result.filePath, row.expected), expected: row.expected, finishedAt: new Date().toISOString() };
    writeFileSync(OUT, JSON.stringify(done, null, 1));
    console.log(Object.keys(done).length + "/" + jobs.length, key, (result.ms / 1000).toFixed(1) + "s", result.tools.length + " calls", done[key].correct ? "ok" : "WRONG " + result.filePath, result.err ?? "");
  }), 4);
};
main();
