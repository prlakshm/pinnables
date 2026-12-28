import assert from "node:assert/strict";
import test from "node:test";

import { askPage } from "../packages/extension/src/lib/capture.ts";
import { installPageHelper } from "../packages/extension/src/lib/page-helper.ts";
import { renderBoardManifest, renderPinContext, renderRelationship } from "../packages/shared/src/render.ts";
import type { Board, Pin } from "../packages/shared/src/schema.ts";

/**
 * A wrapper draws an element and somebody else writes what is in it. The pin's
 * source line is then the wrapper's, and an agent that stops there opens the
 * wrong file. React keeps the content in the element's props, and the build
 * plugin stamped each piece of it with the line that wrote it.
 */
class FakeElement {
  attributes = new Map<string, string>();
  constructor(stamp?: string) {
    if (stamp) this.attributes.set("data-pin-source", stamp);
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
  closest() {
    return this.attributes.has("data-pin-source") ? this : null;
  }
  dispatchEvent(event: Event) {
    for (const listener of listeners) listener({ type: event.type, target: this } as unknown as Event);
    return true;
  }
}
const listeners: Array<(event: Event) => void> = [];
const globals = globalThis as unknown as Record<string, unknown>;
globals.window ??= globalThis;
globals.Element ??= FakeElement;
globals.document ??= { addEventListener: (_: string, listener: (event: Event) => void) => listeners.push(listener) };
installPageHelper();

const S = "data-pin-source";
const Wrapper = () => null;
/** A React element as JSX makes it: its stamp sits in its props. */
const jsx = (stamp: string | null, children?: unknown, type: unknown = "span") => ({
  $$typeof: Symbol.for("react.transitional.element"),
  type,
  props: { ...(stamp ? { [S]: stamp } : {}), ...(children === undefined ? {} : { children }) },
});
/** The pinned element's fiber and those above it, innermost first: [type, props]. */
function ask(...links: Array<[unknown, Record<string, unknown>]>) {
  let fiber: unknown = null;
  for (const [type, memoizedProps] of [...links].reverse()) fiber = { type, memoizedProps, return: fiber };
  const el = new FakeElement(links[0][1][S] as string | undefined);
  (el as unknown as Record<string, unknown>).__reactFiber$x = fiber;
  return askPage(el as unknown as Element).filledFrom;
}

const usedBy = (stamp: string): [unknown, Record<string, unknown>] => [Wrapper, { [S]: stamp }];

test("elements written in a file that uses the wrapper say where", () => {
  const gauge = jsx("src/Gauge.tsx:11");
  assert.equal(ask(["div", { [S]: "lib/adapter.tsx:25", children: gauge }], usedBy("src/Gauge.tsx:10")), "src/Gauge.tsx:11");
  // The first of several, through fragments and lists.
  const list = [null, jsx(null, [jsx("src/Gauge.tsx:14"), "text"], Symbol.for("react.fragment"))];
  assert.equal(ask(["div", { [S]: "lib/adapter.tsx:25", children: list }], usedBy("src/Gauge.tsx:10")), "src/Gauge.tsx:14");
});

test("elements from a file that does not use this one are a child's own insides, not a caller's", () => {
  // A server-rendered list: React hands over the <li> its item component wrote.
  const item = jsx("src/Item.tsx:13", undefined, "li");
  assert.equal(ask(["ul", { [S]: "src/List.tsx:21", children: [item] }], usedBy("src/Hero.tsx:30")), null);
});

test("text handed down by a caller says nothing: the component is still the source", () => {
  // Naming the caller here sent agents away from a source line that was right; "used in" already has it.
  assert.equal(
    ask(["button", { [S]: "ui/Button.tsx:48", children: "New order" }], [Wrapper, { [S]: "src/Orders.tsx:15", children: "New order" }]),
    null,
  );
});

test("an element that writes any of its own contents is not a wrapper", () => {
  const own = jsx("src/Row.tsx:6");
  assert.equal(ask(["div", { [S]: "src/Row.tsx:5", children: own }], usedBy("src/Page.tsx:2")), null);
  // An icon of its own beside the caller's label: both files matter, so say nothing.
  assert.equal(ask(["div", { [S]: "src/Row.tsx:5", children: [own, jsx("src/Page.tsx:9")] }], usedBy("src/Page.tsx:2")), null);
  // Its own text beside the caller's element.
  assert.equal(ask(["div", { [S]: "src/Row.tsx:5", children: ["Total: ", jsx("src/Page.tsx:9")] }], usedBy("src/Page.tsx:2")), null);
});

test("text the element wrote itself, and elements with nothing in them, say nothing", () => {
  assert.equal(ask(["h1", { [S]: "src/Hero.tsx:3", children: "Welcome" }], [Wrapper, { [S]: "src/App.tsx:9" }]), null);
  assert.equal(ask(["hr", { [S]: "src/Hero.tsx:3" }], [Wrapper, { [S]: "src/App.tsx:9" }]), null);
  assert.equal(ask(["div", { [S]: "src/Hero.tsx:3", children: "" }], [Wrapper, { [S]: "src/App.tsx:9", children: "" }]), null);
  // Same file: the source line already leads there.
  assert.equal(ask(["b", { [S]: "src/A.tsx:3", children: "x" }], [Wrapper, { [S]: "src/A.tsx:9", children: "x" }]), null);
});

test("an unstamped element, and a page without React, say nothing", () => {
  assert.equal(ask(["div", { children: jsx("src/Page.tsx:9") }], usedBy("src/Page.tsx:2")), null);
  assert.equal(askPage(new FakeElement("src/a.tsx:1") as unknown as Element).filledFrom, null);
});

test("contents that refer to themselves end", () => {
  const loop: unknown[] = [];
  loop.push(loop);
  assert.equal(ask(["div", { [S]: "src/A.tsx:1", children: loop }]), null);
});

const pin = {
  id: "pin-1", kind: "element", status: "todo", url: "u", route: "/", viewport: { width: 1, height: 1 },
  captureState: "default", sourceFile: "ui/Button.tsx:48", componentName: "Button", name: null, elementText: "Invite",
  selector: "button", domPath: "button", annotation: "", computedStyles: {}, styleEdits: {}, outerHtml: "<button>Invite</button>",
  liveSends: [], projectRoot: "/work/acme",
} as unknown as Pin;
const board = { relationships: [], pins: [pin] } as unknown as Board;

test("the agent is told where a wrapper's contents are, right under the source, inside its own project", () => {
  const text = renderPinContext(board, { ...pin, filledFrom: "src/Orders.tsx:15" }, "x.png", "/work/acme");
  const lines = text.split("\n");
  const at = lines.findIndex((line) => line.startsWith("source "));
  assert.match(lines[at + 1], /^filled from \/work\/acme\/src\/Orders\.tsx:15 .*written/);
  const elsewhere = renderPinContext(board, { ...pin, projectRoot: "/etc", filledFrom: "src/Orders.tsx:15" }, "x.png", "/work/acme");
  assert.match(elsewhere, /filled from \/work\/acme\/src\/Orders\.tsx:15/);
  assert.doesNotMatch(renderPinContext(board, pin, "x.png"), /filled from/);
});

test("a stamped source is said to be exact, on a line of its own, and an unresolved one is not", () => {
  assert.match(renderPinContext(board, pin, "x.png"), /^source +\S+Button\.tsx:48$/m);
  assert.match(renderPinContext(board, pin, "x.png"), /^paths +recorded by the build.*no need to search/m);
  assert.doesNotMatch(renderPinContext(board, { ...pin, sourceFile: null }, "x.png"), /no need to search/);
});

/*
 * One line has to be the answer. A shared wrapper draws the outer tag for
 * several elements and writes the insides of none, so its line picks out none
 * of them. Seen on 2026-12-28: with the wrapper as `source` and the right file
 * one line below as `filled from`, an agent answered the wrapper in 3 of 10
 * such pins. The line that wrote this element's insides is the only one that
 * is about this element alone, so it leads, and the wrapper is named once.
 */
const outlet = {
  ...pin,
  sourceFile: "lib/Outlet.tsx:43",
  filledFrom: "src/ActionBar.tsx:18",
  sourceCount: 5,
  componentName: "Outlet",
  elementText: "",
  components: [
    { name: "Outlet", source: "lib/Outlet.tsx:36" },
    { name: "ActionBar", source: "src/ActionBar.tsx:13" },
    { name: "App", source: "src/App.tsx:4" },
  ],
  usedIn: ["src/ActionBar.tsx:30", "src/App.tsx:9"],
} as unknown as Pin;

test("a shared wrapper's pin leads with the line that wrote this element's insides", () => {
  const lines = renderPinContext(board, outlet, "x.png", "/work/acme").split("\n");
  const at = lines.findIndex((line) => line.startsWith("source "));
  // Bare, like every other pin's source line: it is the one to open.
  assert.equal(lines[at], "source      /work/acme/src/ActionBar.tsx:18");
  assert.match(lines[at + 1], /^wrapper     \/work\/acme\/lib\/Outlet\.tsx:43   \(Outlet: .*shared.*outer tag/);
  assert.equal(lines.filter((line) => line.startsWith("filled from")).length, 0);
});

test("the name on a shared wrapper's pin is the component that filled it, not the wrapper's", () => {
  const text = renderPinContext(board, outlet, "x.png", "/work/acme");
  assert.match(text, /^# pin-1 — ActionBar$/m);
  assert.match(text, /^component   ActionBar$/m);
  // The copies are the wrapper's, and the line says so now that source is another line.
  assert.match(text, /^copies      5 elements on this page share the wrapper's line$/m);
  // No component of that file in the tree: the wrapper's name is all there is.
  const unnamed = renderPinContext(board, { ...outlet, components: [{ name: "Outlet", source: "lib/Outlet.tsx:36" }] } as Pin, "x.png");
  assert.match(unnamed, /^# pin-1 — Outlet$/m);
  assert.match(unnamed, /^component   Outlet$/m);
  // A name the user gave still comes first.
  assert.match(renderPinContext(board, { ...outlet, name: "Bulk actions" } as Pin, "x.png"), /^# pin-1 — Bulk actions \(ActionBar\)$/m);
});

test("a wrapper that draws one element stays the source, with its contents on the line below", () => {
  for (const sourceCount of [1, undefined]) {
    const lines = renderPinContext(board, { ...outlet, sourceCount } as Pin, "x.png", "/work/acme").split("\n");
    const at = lines.findIndex((line) => line.startsWith("source "));
    assert.equal(lines[at], "source      /work/acme/lib/Outlet.tsx:43");
    assert.match(lines[at + 1], /^filled from \/work\/acme\/src\/ActionBar\.tsx:18 /);
    assert.equal(lines.filter((line) => line.startsWith("wrapper")).length, 0);
    assert.ok(lines.includes("component   Outlet"));
  }
  // Shared, but it wrote its own insides: nothing else to lead with.
  const factory = renderPinContext(board, { ...outlet, filledFrom: null } as Pin, "x.png", "/work/acme");
  assert.match(factory, /^source      \/work\/acme\/lib\/Outlet\.tsx:43$/m);
  assert.match(factory, /^copies      5 elements on this page share that source line$/m);
  assert.doesNotMatch(factory, /^wrapper/m);
});

test("a shared wrapper's lines stay inside the agent's project, whatever folder the page reports", () => {
  const text = renderPinContext(board, { ...outlet, projectRoot: "/etc" } as Pin, "x.png", "/work/acme");
  assert.match(text, /^source      \/work\/acme\/src\/ActionBar\.tsx:18$/m);
  assert.match(text, /^wrapper     \/work\/acme\/lib\/Outlet\.tsx:43 /m);
  assert.doesNotMatch(text, /\/etc\//);
});

test("the board's manifest leads with the same line as the pin", () => {
  const listed = { ...outlet, order: 0, annotation: "tighten this" } as unknown as Pin;
  const whole = { title: "t", status: "draft", globalInstruction: "", relationships: [], pins: [listed] } as unknown as Board;
  const manifest = renderBoardManifest(whole, "/work/acme");
  assert.match(manifest, /^### pin-1 — ActionBar  \[todo\]$/m);
  assert.match(manifest, /^source `\/work\/acme\/src\/ActionBar\.tsx:18`$/m);
  assert.doesNotMatch(manifest, /Outlet\.tsx/);
});

test("a relationship points at the same line as the pin it is about", () => {
  const plain = { ...pin, id: "pin-2" } as Pin;
  const related = {
    relationships: [{ id: "rel-1", type: "match", sourcePinId: "pin-1", targetPinIds: ["pin-2"], properties: [], exception: "", instruction: "" }],
    pins: [outlet, plain],
  } as unknown as Board;
  const text = renderRelationship(related, "rel-1");
  assert.match(text, /^source `pin-1` .*`src\/ActionBar\.tsx:18`$/m);
  assert.match(text, /^target `pin-2` .*`ui\/Button\.tsx:48`$/m);
  assert.doesNotMatch(text, /Outlet\.tsx/);
});
