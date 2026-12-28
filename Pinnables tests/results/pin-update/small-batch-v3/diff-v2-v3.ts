import { readFileSync } from "fs";
import { renderPinContext as v2 } from "/private/tmp/claude-501/s/322370021228/scratchpad/rb/v2-shared/packages/shared/src/render";
import { renderPinContext as v3 } from "/path/to/pinnables/.claude/worktrees/filled-from/packages/shared/src/render";
const D = "/private/tmp/claude-501/s/322370021228/scratchpad/rb/data";
const rows = JSON.parse(readFileSync(D + "/pins-filled.json", "utf8"));
const clean = new Set<string>(JSON.parse(readFileSync(D + "/slices.json", "utf8")).clean);
const now = "2026-12-24T00:00:00.000Z";
const text = (row: any, render: typeof v3) => { const pin = { ...row.pin, id: "pin-1", kind: "element", status: "todo", route: "/", captureState: "default", name: null, annotation: "", styleEdits: {}, liveSends: [], drawings: [], createdAt: now, updatedAt: now }; return render({ relationships: [], pins: [pin] } as any, pin as any, "pins/pin-1.png"); };
let same = 0; const changedDev: string[] = []; let changedClean = 0;
for (const row of rows) { if (!row.pin) continue; if (text(row, v2 as any) === text(row, v3)) same++; else if (clean.has(row.testId)) changedClean++; else changedDev.push(row.testId); }
console.log("pins with identical text:", same, "| changed, development:", changedDev.join(", "), "| changed, clean (count only):", changedClean);
if (process.argv[2]) { const row = rows.find((r: any) => r.testId === process.argv[2]); console.log(text(row, v3).split("\n## Captured")[0].replaceAll("/private/tmp/claude-501/s/322370021228/scratchpad/rb/repo/packages/benchmark", "…")); }
