import { readFileSync, writeFileSync } from "fs";
import { renderPinContext as renderV3 } from "/private/tmp/claude-501/s/322370021228/scratchpad/rb/n1-shared/packages/shared/src/render";
import { renderPinContext as renderV4 } from "/path/to/pinnables/.claude/worktrees/filled-from/packages/shared/src/render";
const DATA = "/private/tmp/claude-501/s/322370021228/scratchpad/rb/data";
const oldRows = JSON.parse(readFileSync(DATA + "/pins-filled.json", "utf8"));
const newRows = new Map<string, any>(JSON.parse(readFileSync(DATA + "/pins-v4.json", "utf8")).map((r: any) => [r.testId, r]));
const clean = new Set<string>(JSON.parse(readFileSync(DATA + "/slices.json", "utf8")).clean);
const now = "2026-12-24T00:00:00.000Z";
const text = (row: any, render: any) => { const pin = { ...row.pin, id: "pin-1", kind: "element", status: "todo", route: "/", captureState: "default", name: null, annotation: "", styleEdits: {}, liveSends: [], drawings: [], createdAt: now, updatedAt: now }; return render({ relationships: [], pins: [pin] }, pin, "pins/pin-1.png").replaceAll(pin.projectRoot + "/", ""); };
let same = 0; const changed: Array<{ id: string; clean: boolean; lines: string[] }> = [];
// Also: does the new renderer change anything when given the OLD pins? It should not (no pin had "within").
let renderOnly = 0;
for (const row of oldRows) {
  if (!row.pin) continue;
  const a = text(row, renderV3), b = text(newRows.get(row.testId), renderV4);
  if (text(row, renderV4) !== a) renderOnly++;
  if (a === b) { same++; continue; }
  const la = a.split("\n"), lb = b.split("\n");
  const lines: string[] = [];
  for (let i = 0; i < Math.max(la.length, lb.length); i++) if (la[i] !== lb[i]) lines.push("    - " + (la[i] ?? "").slice(0, 150) + "\n    + " + (lb[i] ?? "").slice(0, 150));
  changed.push({ id: row.testId, clean: clean.has(row.testId), lines });
}
console.log("identical text:", same, "| changed:", changed.length, "| development:", changed.filter((c) => !c.clean).length, "| clean:", changed.filter((c) => c.clean).length, "| changed by the renderer alone on old pins:", renderOnly);
const kinds = new Map<string, number>();
for (const c of changed) { const k = c.lines.map((l) => l.split("\n")[1].trim().slice(2).split(/\s+/)[0]).join(","); kinds.set(k, (kinds.get(k) ?? 0) + 1); }
console.log("which lines change:", [...kinds.entries()]);
for (const id of ["factory-latency-card", "polymorphic-card", "hoc-licensed-premium-badge"]) console.log(id + "\n" + changed.find((c) => c.id === id)?.lines.join("\n"));
writeFileSync(DATA + "/changed-v4.json", JSON.stringify({ development: changed.filter((c) => !c.clean).map((c) => c.id), clean: changed.filter((c) => c.clean).map((c) => c.id) }, null, 1));
