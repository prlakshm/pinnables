import { readFileSync, writeFileSync } from "fs";
import { renderPinContext as v2 } from "/private/tmp/claude-501/s/322370021228/scratchpad/rb/v2-shared/packages/shared/src/render";
import { renderPinContext as v3 } from "/path/to/pinnables/.claude/worktrees/filled-from/packages/shared/src/render";
// Which clean prompts differ between the second and third versions, built exactly as the runners build them.
const D = "/private/tmp/claude-501/s/322370021228/scratchpad/rb/data";
const REPO_APP = "/private/tmp/claude-501/s/322370021228/scratchpad/rb/repo/packages/benchmark";
const AGENT_CWD = "/private/tmp/claude-501/s/322370021228/scratchpad/rb/app-src";
const rows = new Map<string, any>(JSON.parse(readFileSync(D + "/pins-filled.json", "utf8")).map((r: any) => [r.testId, r]));
const clean: string[] = JSON.parse(readFileSync(D + "/slices.json", "utf8")).clean;
const now = "2026-12-24T00:00:00.000Z";
const text = (row: any, render: any) => { if (!row?.pin) return ""; const root = row.pin.projectRoot === REPO_APP ? AGENT_CWD : row.pin.projectRoot; const pin = { ...row.pin, projectRoot: root, id: "pin-1", kind: "element", status: "todo", route: "/", captureState: "default", name: null, annotation: "", styleEdits: {}, liveSends: [], drawings: [], createdAt: now, updatedAt: now }; return render({ relationships: [], pins: [pin] }, pin, "pins/pin-1.png"); };
const changed = clean.filter((t) => text(rows.get(t), v2) !== text(rows.get(t), v3));
writeFileSync(D + "/changed-clean.json", JSON.stringify(changed));
console.log("clean", clean.length, "| changed", changed.length, "| identical", clean.length - changed.length, "| without a pin", clean.filter((t) => !rows.get(t)?.pin).length, "| every changed pin has a wrapper line:", changed.every((t) => /^wrapper /m.test(text(rows.get(t), v3))));
