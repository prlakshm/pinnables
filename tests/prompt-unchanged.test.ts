import assert from "node:assert/strict";
import test from "node:test";

import { renderBoardManifest, renderPinContext } from "../packages/shared/src/render.ts";
import type { Board, Pin } from "../packages/shared/src/schema.ts";

/**
 * A pin from a page built with the Vite plugin, styled by Vite's development
 * sheets. The words an agent is sent for a pin like this were tuned against
 * real runs, so support for other kinds of site must not move one of them.
 */
const pin = {
  id: "pin-1",
  kind: "element",
  status: "todo",
  order: 0,
  url: "http://localhost:5173/dashboard",
  route: "/dashboard",
  viewport: { width: 1440, height: 900 },
  captureState: "default",
  sourceFile: "src/components/StatCard.tsx:12",
  componentName: "StatCard",
  name: "Revenue card",
  elementText: "$18,204",
  selector: "div.stat-card > div.big",
  domPath: "main > section.grid > div.stat-card > div.big",
  classList: ["big"],
  annotation: "make the number bolder",
  computedStyles: { "font-weight": "500", color: "rgb(17, 24, 39)" },
  styleEdits: { "font-weight": "700" },
  outerHtml: '<div class="big" data-pin-source="src/components/StatCard.tsx:12">$18,204</div>',
  drawings: [],
  liveSends: [],
  screenshotPath: "pins/pin-1.png",
  projectRoot: "/work/acme",
  components: [
    { name: "StatCard", source: "src/components/StatCard.tsx:4" },
    { name: "Dashboard", source: "src/pages/Dashboard.tsx:9" },
  ],
  usedIn: ["src/pages/Dashboard.tsx:21", "src/App.tsx:8"],
  styledBy: [
    { file: "src/styles/base.css", selector: ".big", depth: 0, alsoStyles: ["MiniCard"] },
    { file: "src/components/StatCard.css", selector: ".stat-card", depth: 1 },
    { file: "src/styles/base.css", selector: ".grid", depth: 2 },
  ],
  sourceCount: 3,
  variedColors: ["color"],
} as unknown as Pin;

const board = {
  id: "board-1",
  title: "Dashboard polish",
  status: "open",
  globalInstruction: "",
  pins: [pin],
  relationships: [],
} as unknown as Board;

test("a pin with a build stamp and Vite sheets reads to the agent exactly as it did", () => {
  assert.equal(renderPinContext(board, pin, "/home/.pinnables/live/m1/pin-1.png", "/work/acme"), PIN_TEXT);
});

test("the board manifest for that pin reads exactly as it did", () => {
  assert.equal(renderBoardManifest(board, "/work/acme"), MANIFEST_TEXT);
});

const PIN_TEXT = `# pin-1 — Revenue card (StatCard)

status      todo
url         http://localhost:5173/dashboard
route       /dashboard
viewport    1440×900
state       default
source      /work/acme/src/components/StatCard.tsx:12
rendered by StatCard   /work/acme/src/components/StatCard.tsx:4
            Dashboard  /work/acme/src/pages/Dashboard.tsx:9
used in     /work/acme/src/pages/Dashboard.tsx:21 · /work/acme/src/App.tsx:8   (nearest first)
paths       recorded by the build, so they are exact: no need to search for them or confirm them
styled by   /work/acme/src/styles/base.css   .big (also styles MiniCard) · .grid (2 up)
            /work/acme/src/components/StatCard.css   .stat-card (parent)
copies      3 elements on this page share that source line
colors      copies differ in color
component   StatCard
called      Revenue card   (the user's name for it)
selector    div.stat-card > div.big
dom path    main > section.grid > div.stat-card > div.big
screenshot  /home/.pinnables/live/m1/pin-1.png

## Instruction
make the number bolder

## Captured styles
font-weight: 500 · color: rgb(17, 24, 39)

## Requested values
These were typed into the inspector. Treat them as the target.

- \`font-weight\`  500 → **700**

## Markup
\`\`\`html
<div class="big" data-pin-source="src/components/StatCard.tsx:12">$18,204</div>
\`\`\``;

const MANIFEST_TEXT = `# Board: Dashboard polish
1 pins · 1 routes · status: open

## Pins

### pin-1 — Revenue card (StatCard)  [todo]
route \`/dashboard\` · 1440×900
source \`/work/acme/src/components/StatCard.tsx:12\`
requested values for font-weight — see \`get_pin_context\`
> make the number bolder

---
Call \`get_pin_context\` with a pin id for full styles, markup, DOM path, and screenshot path.`;
