import assert from "node:assert/strict";
import test from "node:test";

import { findStyleRules } from "../packages/extension/src/lib/capture.ts";
import { renderPinContext } from "../packages/shared/src/render.ts";
import { PinSchema, type Board, type Pin } from "../packages/shared/src/schema.ts";

/**
 * Just enough of a page: elements with the selectors they match, the stamps
 * the build plugin puts on them (`data-pin-source`, `data-pin-component`) and
 * a parent, a document that finds them by selector, and the style sheets Vite
 * injects during development, each named by the file it came from.
 */
class FakeElement {
  constructor(
    readonly matching: string[],
    readonly parentElement: FakeElement | null = null,
    readonly component: string | null = null,
  ) {
    all.push(this);
  }
  matches(selector: string) {
    return selector.split(",").some((part) => this.matching.includes(part.trim()));
  }
  getAttribute(name: string) {
    if (!this.component) return null;
    if (name === "data-pin-component") return this.component;
    if (name === "data-pin-source") return `src/${this.component}.jsx:1`;
    return null;
  }
  closest(selector: string): FakeElement | null {
    const named = /^\[data-pin-component="(.+)"\]$/.exec(selector);
    const hit = named ? this.component === named[1] : selector === "[data-pin-source]" && this.component !== null;
    return hit ? this : (this.parentElement?.closest(selector) ?? null);
  }
}
let all: FakeElement[] = [];
type Rule = { selectorText: string };
function sheet(id: string, rules: string[]) {
  return {
    ownerNode: { getAttribute: (name: string) => (name === "data-vite-dev-id" ? id : null), textContent: "" },
    cssRules: rules.map((selectorText): Rule => ({ selectorText })),
  };
}
const globals = globalThis as unknown as Record<string, unknown>;
globals.window ??= globalThis;
globals.matchMedia = () => ({ matches: true });
function page(sheets: unknown[]) {
  globals.document = {
    styleSheets: sheets,
    body: null,
    querySelectorAll: (selector: string) => all.filter((el) => el.matches(selector)),
  };
}
const ROOT = "/work/acme";
const at = (el: FakeElement) => el as unknown as Element;

test("a rule that also styles another component on the page says which", () => {
  all = [];
  const app = new FakeElement(["main"], null, "App");
  const grid = new FakeElement([".grid"], app, "Dashboard");
  const card = new FakeElement([".stat-card"], grid, "StatCard");
  const big = new FakeElement([".big"], card, "StatCard");
  new FakeElement([".big"], new FakeElement([".stat-card"], grid, "StatCard"), "StatCard");
  new FakeElement([".big"], new FakeElement([".mini"], grid, "MiniCard"), "MiniCard");
  page([
    sheet(`${ROOT}/src/styles/base.css`, [".big", ".grid", "main"]),
    sheet(`${ROOT}/src/components/StatCard.css`, [".stat-card"]),
  ]);
  assert.deepEqual(findStyleRules(at(big), ROOT), [
    { file: "src/styles/base.css", selector: ".big", depth: 0, alsoStyles: ["MiniCard"] },
    { file: "src/components/StatCard.css", selector: ".stat-card", depth: 1 },
    { file: "src/styles/base.css", selector: ".grid", depth: 2 },
  ]);
});

test("a rule in another component's stylesheet styles that component, even off this page", () => {
  all = [];
  const app = new FakeElement(["main"], null, "App");
  const panel = new FakeElement([".panel"], app, "Panel");
  const row = new FakeElement([".row"], panel, "Settings");
  new FakeElement([".row"], panel, "Settings");
  page([
    sheet(`${ROOT}/src/components/TeamRow.css`, [".row"]),
    sheet(`${ROOT}/src/components/Panel.css`, [".panel"]),
    sheet(`${ROOT}/src/styles/base.css`, ["main"]),
  ]);
  assert.deepEqual(findStyleRules(at(row), ROOT), [
    { file: "src/components/TeamRow.css", selector: ".row", depth: 0, alsoStyles: ["TeamRow"] },
    { file: "src/components/Panel.css", selector: ".panel", depth: 1 },
    { file: "src/styles/base.css", selector: "main", depth: 2 },
  ]);
});

test("a component's own sheet, a module sheet, and a page's sheet for what it holds are not shared", () => {
  all = [];
  const app = new FakeElement(["main"], null, "App");
  const dashboard = new FakeElement([".dash"], app, "Dashboard");
  const button = new FakeElement(["._button_59rh7_1", ".stat-card"], dashboard, "Button");
  page([
    sheet(`${ROOT}/src/components/Button.module.css`, ["._button_59rh7_1"]),
    sheet(`${ROOT}/src/pages/Dashboard.css`, [".stat-card"]),
    sheet(`${ROOT}/src/App.css`, [".dash"]),
  ]);
  assert.deepEqual(findStyleRules(at(button), ROOT), [
    { file: "src/components/Button.module.css", selector: ".button", depth: 0 },
    { file: "src/pages/Dashboard.css", selector: ".stat-card", depth: 0 },
    { file: "src/App.css", selector: ".dash", depth: 1 },
  ]);
});

test("unstamped matches name nobody, and at most three components are named", () => {
  all = [];
  const label = new FakeElement([".label"], null, "Field");
  new FakeElement([".label"]);
  for (const name of ["A", "B", "C", "D"]) new FakeElement([".label"], null, name);
  page([sheet(`${ROOT}/src/styles/base.css`, [".label"])]);
  assert.deepEqual(findStyleRules(at(label), ROOT), [
    { file: "src/styles/base.css", selector: ".label", depth: 0, alsoStyles: ["A", "B", "C"] },
  ]);
});

test("a selector the page cannot look up still names the rule", () => {
  all = [];
  const el = new FakeElement([".x"], null, "X");
  page([sheet(`${ROOT}/src/styles/base.css`, [".x"])]);
  (globals.document as Record<string, unknown>).querySelectorAll = () => {
    throw new SyntaxError("bad selector");
  };
  assert.deepEqual(findStyleRules(at(el), ROOT), [{ file: "src/styles/base.css", selector: ".x", depth: 0 }]);
});

/* ------------------------------------------------------------ in the prompt */

const pin = {
  id: "pin-1",
  kind: "element",
  status: "todo",
  url: "u",
  route: "/",
  viewport: { width: 1, height: 1 },
  captureState: "default",
  sourceFile: "src/components/StatCard.jsx:7",
  componentName: "StatCard",
  name: null,
  elementText: "$18,204",
  selector: "div.big",
  domPath: "div.big",
  annotation: "",
  computedStyles: {},
  styleEdits: {},
  outerHtml: "<div class=\"big\">$18,204</div>",
  liveSends: [],
  projectRoot: "/work/acme",
} as unknown as Pin;
const board = { relationships: [], pins: [pin] } as unknown as Board;

test("the agent is told which styled-by rules also style other components", () => {
  const styled = {
    ...pin,
    styledBy: [
      { file: "src/styles/base.css", selector: ".big", depth: 0, alsoStyles: ["MiniCard", "PlanCard"] },
      { file: "src/components/StatCard.css", selector: ".stat-card", depth: 1 },
      { file: "src/styles/base.css", selector: ".grid", depth: 2, alsoStyles: ["Reports"] },
    ],
  };
  const text = renderPinContext(board, styled, "x.png");
  assert.match(
    text,
    /\nstyled by   \/work\/acme\/src\/styles\/base\.css   \.big \(also styles MiniCard, PlanCard\) · \.grid \(2 up; also styles Reports\)\n/,
  );
  assert.match(text, /\n            \/work\/acme\/src\/components\/StatCard\.css   \.stat-card \(parent\)\n/);
});

test("stored pins keep the components a rule also styles, and older pins read without them", () => {
  const rule = { file: "a.css", selector: ".a", depth: 0, alsoStyles: ["B"] };
  assert.deepEqual(PinSchema.shape.styledBy.parse([rule]), [rule]);
  assert.deepEqual(PinSchema.shape.styledBy.parse([{ file: "a.css", selector: ".a", depth: 0 }]), [
    { file: "a.css", selector: ".a", depth: 0 },
  ]);
});
