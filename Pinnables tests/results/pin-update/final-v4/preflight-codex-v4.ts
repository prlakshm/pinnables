import { readFileSync, writeFileSync } from "fs";
import { createHash } from "crypto";
import { renderPinContext as renderV2 } from "/private/tmp/claude-501/s/322370021228/scratchpad/rb/v2-shared/packages/shared/src/render";
import { renderPinContext as renderV3 } from "/private/tmp/claude-501/s/322370021228/scratchpad/rb/n1-shared/packages/shared/src/render";
import { renderPinContext as renderV4 } from "/path/to/pinnables/.claude/worktrees/filled-from/packages/shared/src/render";

// Free check before the Codex run: what will be sent, and how it differs from what the earlier Codex run was sent.
const DATA = "/private/tmp/claude-501/s/322370021228/scratchpad/rb/data";
const REPO_APP = "/private/tmp/claude-501/s/322370021228/scratchpad/rb/repo/packages/benchmark";
const AGENT_CWD = "/private/tmp/claude-501/s/322370021228/scratchpad/rb/app-src";
// Copied from final-codex.ts, word for word.
const base = (d: string) => "I need to find the source file for a React component in this Next.js app. " + d + ". Where is it defined?";
const pinText = (row: any, renderPinContext: any) => {
  const now = "2026-12-24T00:00:00.000Z";
  const root = row.pin.projectRoot === REPO_APP ? AGENT_CWD : row.pin.projectRoot;
  const pin = { ...row.pin, projectRoot: root, id: "pin-1", kind: "element", status: "todo", route: "/", captureState: "default", name: null, annotation: "", styleEdits: {}, liveSends: [], drawings: [], createdAt: now, updatedAt: now };
  return renderPinContext({ relationships: [], pins: [pin] } as any, pin as any, "pins/pin-1.png");
};
const load = (f: string) => new Map<string, any>(JSON.parse(readFileSync(DATA + "/" + f, "utf8")).map((r: any) => [r.testId, r]));
const main = load("pins-main.json"), filled = load("pins-filled.json"), v4 = load("pins-v4.json");
const clean: string[] = JSON.parse(readFileSync(DATA + "/slices.json", "utf8")).clean;
const prompt = (t: string, rows: Map<string, any>, render: any) => { const row = main.get(t), src = rows.get(t); return src?.pin ? base(row.description) + "\n\n" + pinText(src, render) : base(row.description); };
const sent: Array<{ key: string; prompt: string }> = JSON.parse(readFileSync(DATA + "/v4-codex-prompts.json", "utf8"));
const sentBy = new Map(sent.map((s) => [s.key.split(":")[0], s.prompt]));
const sha = (s: string) => createHash("sha256").update(s).digest("hex").slice(0, 12);

let mine = 0; const identical: string[] = [], third: string[] = [], fourth: string[] = [], both: string[] = [], bare: string[] = [];
for (const t of clean) {
  const p2 = prompt(t, filled, renderV2), p3 = prompt(t, filled, renderV3), p4 = prompt(t, v4, renderV4);
  if (p4 === sentBy.get(t)) mine++;
  if (!v4.get(t)?.pin) bare.push(t);
  const c3 = p2 !== p3, c4 = p3 !== p4;
  if (p2 === p4) identical.push(t); else if (c3 && c4) both.push(t); else if (c3) third.push(t); else fourth.push(t);
}
console.log("cases", clean.length, "| the runner's prompts match this script's fourth-version prompts:", mine, "of", clean.length, "| same set and order as the runner:", sent.length === clean.length && new Set(sent.map((s) => s.key.split(":")[0])).size === clean.length && sent.every((s) => clean.includes(s.key.split(":")[0]) && s.key.endsWith(":pinnables-new")));
console.log("against the second version's prompts: identical", identical.length, "| changed by the third version", third.length, "| changed by the fourth", fourth.length, "| changed by both", both.length, "| no pin (bare question)", bare.length, bare.join(", "));
const all = [...sentBy.values()];
console.log("mentions the capture folder:", all.filter((p) => p.includes(REPO_APP)).length, "| mentions e2e:", all.filter((p) => /\be2e\b/.test(p)).length, "| pinned prompts whose paths are all under the agent's folder:", clean.filter((t) => v4.get(t)?.pin && [...sentBy.get(t)!.matchAll(/\/private\/tmp\/[^\s:]+/g)].every((m) => m[0].startsWith(AGENT_CWD + "/"))).length, "of", clean.length - bare.length);
console.log("bare prompts equal the plain question:", bare.every((t) => sentBy.get(t) === base(main.get(t).description)), "| 'defined inside' in", all.filter((p) => p.includes("(defined inside ")).length, "prompts | 'wrapper' line in", all.filter((p) => /^wrapper\s/m.test(p)).length, "| longest prompt", Math.max(...all.map((p) => p.length)), "chars | median", all.map((p) => p.length).sort((a, b) => a - b)[115]);
console.log("third-version changes:", third.join(", "));
console.log("fourth-version changes:", fourth.join(", "));
writeFileSync(DATA + "/v4-codex-prompt-classes.json", JSON.stringify({ identical, third, fourth, both, bare, sha: Object.fromEntries(clean.map((t) => [t, sha(sentBy.get(t)!)])) }, null, 1));
