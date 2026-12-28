import assert from "node:assert/strict";
import test from "node:test";

import { askPage, usedInFor } from "../packages/extension/src/lib/capture.ts";
import { installPageHelper } from "../packages/extension/src/lib/page-helper.ts";

/**
 * Just enough of the page world: one document listener, elements that hold
 * attributes, know their parent, and dispatch to the listener synchronously,
 * as the real DOM does across the isolated and main worlds.
 */
class FakeElement {
  attributes = new Map<string, string>();
  parentElement: FakeElement | null = null;
  constructor(stamp?: string, parent?: FakeElement) {
    if (stamp) this.attributes.set("data-pin-source", stamp);
    this.parentElement = parent ?? null;
  }
  getAttribute(name: string) {
    return this.attributes.get(name) ?? null;
  }
  setAttribute(name: string, value: string) {
    this.attributes.set(name, value);
  }
  removeAttribute(name: string) {
    this.attributes.delete(name);
  }
  closest(selector: string): FakeElement | null {
    assert.equal(selector, "[data-pin-source]");
    return this.attributes.has("data-pin-source") ? this : (this.parentElement?.closest(selector) ?? null);
  }
  dispatchEvent(event: Event) {
    for (const listener of listeners.get(event.type) ?? []) listener({ type: event.type, target: this } as unknown as Event);
    return true;
  }
}
const listeners = new Map<string, Array<(event: Event) => void>>();
const globals = globalThis as unknown as Record<string, unknown>;
globals.window ??= globalThis;
globals.Element ??= FakeElement;
globals.document ??= {
  addEventListener: (type: string, listener: (event: Event) => void) => {
    listeners.set(type, [...(listeners.get(type) ?? []), listener]);
  },
};
installPageHelper();

type Fiber = { type: unknown; memoizedProps?: unknown; return: Fiber | null };
/** A fiber chain, innermost first: [type, the stamp the plugin put in its props]. */
function chain(...links: Array<[unknown, string | null]>): Fiber {
  let fiber: Fiber | null = null;
  for (const [type, stamp] of [...links].reverse()) {
    fiber = { type, memoizedProps: stamp ? { "data-pin-source": stamp } : { children: "x" }, return: fiber };
  }
  return fiber as Fiber;
}
function pinned(el: FakeElement, fiber: Fiber): Element {
  (el as unknown as Record<string, unknown>)["__reactFiber$abc"] = fiber;
  return el as unknown as Element;
}

const Button = () => null;
const PageHeader = () => null;
const Orders = () => null;
const App = () => null;

test("used in names the line that wrote each component on the way up, nearest first", () => {
  // <Button variant="primary">New order</Button> is written in Orders.jsx, inside
  // <PageHeader>, whose own markup is the DOM parent. The DOM alone never reaches Orders.jsx.
  const el = new FakeElement("src/components/Button.jsx:5");
  const fiber = chain(
    ["button", "src/components/Button.jsx:5"],
    [Button, "src/pages/Orders.jsx:15"],
    ["div", "src/components/PageHeader.jsx:10"],
    ["header", "src/components/PageHeader.jsx:5"],
    [PageHeader, "src/pages/Orders.jsx:13"],
    [Orders, "src/App.jsx:24"],
    ["main", "src/App.jsx:21"],
    [App, "src/main.jsx:5"],
  );
  assert.deepEqual(askPage(pinned(el, fiber)).usedIn, [
    "src/pages/Orders.jsx:15",
    "src/components/PageHeader.jsx:10",
    "src/App.jsx:24",
    "src/main.jsx:5",
  ]);
});

test("used in keeps one line per file and never the element's own file", () => {
  const el = new FakeElement("src/components/Card.jsx:7");
  const fiber = chain(
    ["h2", "src/components/Card.jsx:7"],
    ["div", "src/components/Card.jsx:6"],
    ["section", "src/components/Card.jsx:5"],
    [() => null, "src/pages/Team.jsx:19"],
    ["div", "src/pages/Team.jsx:13"],
    [() => null, "src/App.jsx:24"],
    [() => null, "src/main.jsx:5"],
    [() => null, "src/index.jsx:2"],
    [() => null, "src/root.jsx:9"],
  );
  assert.deepEqual(askPage(pinned(el, fiber)).usedIn, ["src/pages/Team.jsx:19", "src/App.jsx:24", "src/main.jsx:5", "src/index.jsx:2"]);
});

test("a pin takes the page's used-in when React answered, and the DOM's when it did not", () => {
  const main = new FakeElement("src/App.jsx:21");
  const header = new FakeElement("src/components/PageHeader.jsx:5", main);
  const el = new FakeElement("src/components/Button.jsx:5", header);
  assert.deepEqual(usedInFor(el as unknown as Element, { components: [], root: null, usedIn: ["src/pages/Orders.jsx:15"], filledFrom: null }), [
    "src/pages/Orders.jsx:15",
  ]);
  assert.deepEqual(usedInFor(el as unknown as Element, { components: [], root: null, usedIn: [], filledFrom: null }), [
    "src/components/PageHeader.jsx:5",
    "src/App.jsx:21",
  ]);
});

test("without React, the page's used-in is empty", () => {
  assert.deepEqual(askPage(new FakeElement("src/a.jsx:1") as unknown as Element).usedIn, []);
});
