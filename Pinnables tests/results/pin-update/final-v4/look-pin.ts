import { readFileSync } from "fs";
import { renderPinContext } from "/path/to/pinnables/.claude/worktrees/filled-from/packages/shared/src/render";
const rows = JSON.parse(readFileSync("/private/tmp/claude-501/s/322370021228/scratchpad/rb/data/pins-filled.json", "utf8"));
const now = "2026-12-24T00:00:00.000Z";
for (const id of process.argv.slice(2)) {
  const row = rows.find((r: any) => r.testId === id);
  if (!row?.pin) { console.log(id, "no pin"); continue; }
  const pin = { ...row.pin, id: "pin-1", kind: "element", status: "todo", route: "/", captureState: "default", name: null, annotation: "", styleEdits: {}, liveSends: [], drawings: [], createdAt: now, updatedAt: now };
  const text = renderPinContext({ relationships: [], pins: [pin] } as any, pin as any, "pins/pin-1.png").replaceAll(pin.projectRoot + "/", "");
  console.log("=====", id, "| description:", row.description, "\n" + text + "\n");
}
