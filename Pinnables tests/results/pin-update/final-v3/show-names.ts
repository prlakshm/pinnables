import { readFileSync } from "fs";
import { renderPinContext as n1 } from "/private/tmp/claude-501/s/322370021228/scratchpad/rb/n1-shared/packages/shared/src/render";
import { renderPinContext as n2 } from "/private/tmp/claude-501/s/322370021228/scratchpad/rb/n2-shared/packages/shared/src/render";
import { renderPinContext as n3 } from "/private/tmp/claude-501/s/322370021228/scratchpad/rb/n3-shared/packages/shared/src/render";
const rows = JSON.parse(readFileSync("/private/tmp/claude-501/s/322370021228/scratchpad/rb/data/pins-filled.json", "utf8"));
const now = "2026-12-24T00:00:00.000Z";
for (const id of ["adapter-changelog-entry", "adapter-quota-gauge", "projected-alert-strip", "projected-user-card", "tunnel-sidebar-body"]) {
  const row = rows.find((r: any) => r.testId === id);
  const pin = { ...row.pin, id: "pin-1", kind: "element", status: "todo", route: "/", captureState: "default", name: null, annotation: "", styleEdits: {}, liveSends: [], drawings: [], createdAt: now, updatedAt: now };
  const pick = (render: any) => render({ relationships: [], pins: [pin] }, pin, "pins/pin-1.png").split("\n").filter((l: string) => /^(# pin|component|source|wrapper)/.test(l)).map((l: string) => l.replaceAll(pin.projectRoot + "/", "").slice(0, 120));
  console.log(id, "| wants", row.expected); for (const [k, r] of [["n1", n1], ["n2", n2], ["n3", n3]] as const) console.log("  " + k + ": " + pick(r).filter((l: string) => !l.startsWith("wrapper")).join("  |  "));
  console.log("  " + pick(n1).find((l: string) => l.startsWith("wrapper")));
}
