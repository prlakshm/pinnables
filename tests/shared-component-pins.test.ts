import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { findCopies, findUsedIn, findVariedColors } from "../packages/extension/src/lib/capture.ts";
import { renderPinContext } from "../packages/shared/src/render.ts";
import type { Board, Pin } from "../packages/shared/src/schema.ts";

/** Just enough DOM for the stamp walk: parents, `closest`, and a document query. */
class Node {
  parentElement: Node | null = null;
  ownerDocument: { querySelectorAll: () => Node[] } = { querySelectorAll: () => [] };
  constructor(private stamp: string | null) {}
  getAttribute(name: string) {
    return name === "data-pin-source" ? this.stamp : null;
  }
  closest(): Node | null {
    return this.stamp ? this : (this.parentElement?.closest() ?? null);
  }
}

/** Outermost first; returns the innermost. */
function nest(...stamps: Array<string | null>): Element {
  const nodes = stamps.map((stamp) => new Node(stamp));
  nodes.forEach((node, i) => (node.parentElement = nodes[i - 1] ?? null));
  return nodes.at(-1) as unknown as Element;
}

test("a pin on a shared component names the files that use it, nearest first", () => {
  const button = nest(
    "src/App.jsx:9",
    "src/pages/Dashboard.jsx:20",
    "src/components/Panel.jsx:6",
    "src/pages/Dashboard.jsx:60",
    null,
    "src/components/Button.jsx:5",
  );
  assert.deepEqual(findUsedIn(button), [
    "src/pages/Dashboard.jsx:60",
    "src/components/Panel.jsx:6",
    "src/App.jsx:9",
  ]);
});

test("the component's own file and unstamped pages add no usage", () => {
  assert.deepEqual(findUsedIn(nest("src/Button.jsx:4", "src/Button.jsx:5")), []);
  assert.deepEqual(findUsedIn(nest(null, null)), []);
});

test("copies are only the elements from the same source line", () => {
  const el = nest("src/Button.jsx:5") as unknown as Node;
  el.ownerDocument.querySelectorAll = () =>
    ["src/Button.jsx:5", "src/Button.jsx:5", "src/Button.jsx:55"].map((s) => new Node(s));
  assert.equal(findCopies(el as unknown as Element).length, 2);
  assert.equal(findCopies(nest(null)).length, 1);
});

test("varied colors name what the copies do not share, and skip undrawn borders", () => {
  const look = (color: string, background: string, borderStyle = "none") =>
    ({ color, "background-color": background, "border-color": color, borderStyle }) as Record<string, string>;
  const varied = (...looks: Array<Record<string, string>>) => {
    const real = globalThis.getComputedStyle;
    globalThis.getComputedStyle = ((el: unknown) => {
      const look = el as Record<string, string>;
      return { borderStyle: look.borderStyle, getPropertyValue: (name: string) => look[name] };
    }) as unknown as typeof getComputedStyle;
    try {
      return findVariedColors(looks as unknown as Element[]);
    } finally {
      globalThis.getComputedStyle = real;
    }
  };
  assert.deepEqual(varied(look("white", "blue"), look("white", "gray")), ["background-color"]);
  assert.deepEqual(varied(look("red", "blue"), look("white", "blue")), ["color"]);
  assert.deepEqual(varied(look("white", "blue"), look("white", "blue")), []);
  assert.deepEqual(varied(look("white", "blue")), []);
});

const pin = {
  id: "pin-1",
  kind: "element",
  status: "todo",
  url: "u",
  route: "/",
  viewport: { width: 1, height: 1 },
  captureState: "default",
  sourceFile: "src/components/Button.jsx:5",
  componentName: "Button",
  name: null,
  elementText: "Invite",
  selector: "button",
  domPath: "button",
  annotation: "",
  computedStyles: {},
  styleEdits: {},
  outerHtml: "<button>Invite</button>",
  liveSends: [],
} as unknown as Pin;
const board = { relationships: [], pins: [pin] } as unknown as Board;

test("the agent is shown usage and copies, and old pins still render", () => {
  const shared = { ...pin, usedIn: ["src/pages/Dashboard.jsx:60"], sourceCount: 3 };
  const text = renderPinContext(board, shared, "x.png");
  assert.match(text, /used in +src\/pages\/Dashboard\.jsx:60/);
  assert.match(text, /copies +3 elements/);
  assert.match(text, /colors +the same on every copy/);
  assert.match(
    renderPinContext(board, { ...shared, variedColors: ["background-color"] }, "x.png"),
    /colors +copies differ in background-color/,
  );
  assert.doesNotMatch(renderPinContext(board, pin, "x.png"), /used in|copies/);
});

test("the live prompt sorts changes into this copy or every copy", () => {
  const service = readFileSync(
    new URL("../packages/service/src/index.ts", import.meta.url),
    "utf8",
  );
  assert.match(service, /text, labels, icons, links and data mean only this one/);
  assert.match(service, /margin, padding, gap, size, radius, shadow and typography mean every copy/);
  assert.match(service, /color means only this one when "colors" says the copies differ/);
});
