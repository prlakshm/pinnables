import { readFileSync, writeFileSync, existsSync } from "fs";
import { query } from "@anthropic-ai/claude-agent-sdk";
import { runWithRetries, pool } from "./resolvers/task-runner";
import type { AgentResult } from "./resolvers/types";
import { isCorrectFile } from "./utils/is-correct-file";
import { renderPinContext as renderOld } from "/private/tmp/claude-501/s/322370021228/scratchpad/rb/old-shared/packages/shared/src/render";
import { renderPinContext as renderNew } from "/path/to/pinnables/.claude/worktrees/filled-from/packages/shared/src/render";

// React Bench on Opus 5.6. See TRIAL-PROTOCOL.md.
const DATA = "/private/tmp/claude-501/s/322370021228/scratchpad/rb/data";
const REPO_APP = "/private/tmp/claude-501/s/322370021228/scratchpad/rb/repo/packages/benchmark";
const AGENT_CWD = "/private/tmp/claude-501/s/322370021228/scratchpad/rb/app-src"; // the app without e2e/ (the answer key)
const MODEL = process.env.BENCH_MODEL ?? "claude-opus-5-5";
const CLAUDE = `${process.env.HOME}/.local/bin/claude`;
const CONCURRENCY = Number(process.env.BENCH_CONCURRENCY ?? 4);
const OUT = `${DATA}/${process.env.BENCH_OUT ?? "final-claude-opus-5-5.json"}`;
const CONDITIONS = (process.env.BENCH_ARMS ?? "pinnables-new").split(",");
// BENCH_CASE=a,b,c runs just those cases (a rerun of the pins a change touched).
const CASES: string[] = process.env.BENCH_CASE ? process.env.BENCH_CASE.split(",") : JSON.parse(readFileSync(`${DATA}/slices.json`, "utf8"))[process.env.BENCH_SLICE ?? "final"];
// Full runs: shuffled once so a run stopped early still leaves a random sample, both arms on each case.
if (process.env.BENCH_SHUFFLE_SEED) { let seed = Number(process.env.BENCH_SHUFFLE_SEED); const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648); for (let i = CASES.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [CASES[i], CASES[j]] = [CASES[j], CASES[i]]; } }

const SCHEMA = { type: "object", properties: { filePath: { type: "string", description: "Relative path e.g. components/styled/styled-card.tsx" }, componentName: { type: "string" }, confidence: { type: "string", enum: ["high", "medium", "low"] } }, required: ["filePath", "componentName", "confidence"] };
const runOnce = async (prompt: string): Promise<AgentResult> => {
  const start = performance.now();
  let filePath: string | null = null; let componentName: string | null = null;
  const tools: string[] = []; let turns = 0; let cost = 0; let failedCalls = 0; let sawResult = false; let crashed = false; let usage: any = null; let model: string | null = null; let err: string | null = null;
  try {
    for await (const message of query({ prompt, options: { model: MODEL, cwd: AGENT_CWD, pathToClaudeCodeExecutable: CLAUDE, allowedTools: ["Read", "Grep", "Glob", "Bash"], permissionMode: "dontAsk", persistSession: false, strictMcpConfig: true, mcpServers: {}, outputFormat: { type: "json_schema", schema: SCHEMA } } }) as any) {
      if (message.type === "system" && message.subtype === "init") model = message.model ?? null;
      if (message.type === "assistant") for (const b of message.message.content) if (b.type === "tool_use" && b.name !== "StructuredOutput") tools.push(b.name);
      if (message.type === "user" && Array.isArray(message.message?.content)) for (const b of message.message.content) if (b.type === "tool_result" && b.is_error) failedCalls += 1;
      if (message.type === "result") { sawResult = true; turns = message.num_turns ?? 0; cost = message.total_cost_usd ?? 0; usage = message.usage ?? null; if (message.subtype !== "success") err = message.subtype + ": " + String(message.result ?? "").slice(0, 200); }
      if (message.type === "result" && message.subtype === "success") {
        const o = message.structured_output ?? {};
        filePath = typeof o.filePath === "string" ? o.filePath : null;
        componentName = typeof o.componentName === "string" ? o.componentName : null;
      }
    }
  } catch (e) { crashed = true; err = String(e).slice(0, 300); }
  return { filePath, componentName, ms: performance.now() - start, tools, turns, cost, failedCalls, usage, model, err, infra: crashed && !sawResult } as any;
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

const main = async () => {
  if (process.argv.includes("--dry")) {
    console.log("cases", CASES.length, "| with a pin:", CASES.filter((t) => pins.get(t)?.pin).length, "| model", MODEL);
    const t = CASES.find((c) => pins.get(c)?.pin)!;
    console.log("---- prompt, Pinnables arm, case", t, "----\n" + base(pins.get(t).description) + "\n\n" + pinText(newPins.get(t), renderNew));
    console.log("leaks the capture folder:", CASES.some((c) => pins.get(c)?.pin && pinText(newPins.get(c), renderNew).includes(REPO_APP)));
    return;
  }
  const tasks = CASES.flatMap((testId, i) => {
    const order = CONDITIONS.map((_, k) => CONDITIONS[(k + i) % CONDITIONS.length]);
    return order.map((cond) => async () => {
      const key = testId + ":" + cond;
      if (done[key]) return;
      const row = pins.get(testId);
      const src = cond === "pinnables-new" ? newPins.get(testId) : row;
      const extra = cond !== "no-tool" && src?.pin ? pinText(src, cond === "pinnables-new" ? renderNew : (renderOld as any)) : null;
      const prompt = extra ? base(row.description) + "\n\n" + extra : base(row.description);
      const result: any = await runWithRetries(runOnce, prompt);
      if (result.infra) { console.log("not recorded " + key + ": " + result.err); if (++failStreak >= 3) { console.log("stopping: 3 process failures in a row"); process.exit(3); } return; }
      failStreak = 0;
      done[key] = { ...result, correct: isCorrectFile(result.filePath, row.expected), expected: row.expected, hadHint: Boolean(extra), finishedAt: new Date().toISOString() };
      writeFileSync(OUT, JSON.stringify(done, null, 1));
      console.log(Object.keys(done).length + "/" + CASES.length * CONDITIONS.length, key, (result.ms / 1000).toFixed(1) + "s", "usd " + (result.cost ?? 0).toFixed(3), result.tools.length + " calls", done[key].correct ? "ok" : "WRONG " + result.filePath, result.err ?? "");
    });
  });
  await pool(tasks, CONCURRENCY);
};
main();
