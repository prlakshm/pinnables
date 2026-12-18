import assert from "node:assert/strict";
import test from "node:test";

import { findStyleRules } from "../packages/extension/src/lib/capture.ts";

/**
 * Just enough of a page: elements that know their parent and which selectors
 * they match, and the style sheets Vite injects during development, each
 * named by the file it came from.
 */
class FakeElement {
  constructor(
    readonly matching: string[],
    readonly parentElement: FakeElement | null = null,
  ) {}
  matches(selector: string) {
    return selector.split(",").some((part) => this.matching.includes(part.trim()) || part.trim() === "*");
  }
  /** No build plugin stamps here: no rule is said to style another component. */
  closest() {
    return null;
  }
}
type Rule = { selectorText?: string; cssRules?: Rule[]; media?: { mediaText: string } };
function sheet(id: string | null, rules: Array<string | Rule>, text = "") {
  return {
    ownerNode: { getAttribute: (name: string) => (name === "data-vite-dev-id" ? id : null), textContent: text },
    cssRules: rules.map((rule) => (typeof rule === "string" ? { selectorText: rule } : rule)),
  };
}
const body = new FakeElement(["body"]);
const globals = globalThis as unknown as Record<string, unknown>;
globals.window ??= globalThis;
function page(sheets: unknown[], media: Record<string, boolean> = {}) {
  globals.document = { styleSheets: sheets, body, querySelectorAll: () => [] };
  globals.matchMedia = (query: string) => ({ matches: media[query] ?? true });
}
const ROOT = "/work/harbor";

test("a pin names the rules that style it and the two elements above it, nearest first, as written", () => {
  const header = new FakeElement(["._header_1dqwu_1"], body);
  const actions = new FakeElement(["._actions_1dqwu_14"], header);
  const button = new FakeElement(["._button_59rh7_1", "._primary_59rh7_10"], actions);
  page([
    sheet(`${ROOT}/src/styles/global.css`, ["*", "main h1"]),
    sheet(`${ROOT}/src/components/PageHeader.module.css`, ["._header_1dqwu_1", "._title_1dqwu_8", "._actions_1dqwu_14"]),
    sheet(`${ROOT}/src/components/Button.module.css`, ["._button_59rh7_1", "._primary_59rh7_10", "._ghost_59rh7_20"]),
  ]);
  assert.deepEqual(findStyleRules(button as unknown as Element, ROOT), [
    { file: "src/components/Button.module.css", selector: ".button", depth: 0 },
    { file: "src/components/Button.module.css", selector: ".primary", depth: 0 },
    { file: "src/components/PageHeader.module.css", selector: ".actions", depth: 1 },
    { file: "src/components/PageHeader.module.css", selector: ".header", depth: 2 },
  ]);
});

test("a module class keeps its name through hyphens, underscores, pseudo-classes and descendants", () => {
  const el = new FakeElement(["._card_title_x1y2z_3:hover", "._table_ab12c_4 th"], body);
  page([sheet(`${ROOT}/src/a.module.css`, ["._card_title_x1y2z_3:hover", "._table_ab12c_4 th"])]);
  assert.deepEqual(
    findStyleRules(el as unknown as Element, ROOT).map((rule) => rule.selector),
    [".card_title:hover", ".table th"],
  );
});

test("generated sheets, sheets with no file, and rules for every element are left out", () => {
  const el = new FakeElement([".p-4", ".label", ":root", "*, ::before, ::after"], body);
  page([
    sheet(`${ROOT}/src/index.css`, ["*, ::before, ::after", ".p-4"], "*, ::before, ::after { --tw-ring-offset-width: 0px }"),
    sheet(null, [".label"]),
    sheet(`${ROOT}/src/styles/base.css`, [":root", "*, ::before, ::after", ".label"]),
  ]);
  assert.deepEqual(findStyleRules(el as unknown as Element, ROOT), [{ file: "src/styles/base.css", selector: ".label", depth: 0 }]);
});

test("rules in a media query count only while it applies", () => {
  const el = new FakeElement([".grid"], body);
  page(
    [
      sheet(`${ROOT}/src/styles/base.css`, [
        { media: { mediaText: "(max-width: 600px)" }, cssRules: [{ selectorText: ".grid" }] },
        { media: { mediaText: "(min-width: 900px)" }, cssRules: [{ selectorText: ".grid" }] },
      ]),
    ],
    { "(max-width: 600px)": false, "(min-width: 900px)": true },
  );
  assert.deepEqual(findStyleRules(el as unknown as Element, ROOT), [{ file: "src/styles/base.css", selector: ".grid", depth: 0 }]);
});

test("a sheet outside the project folder, or with no folder known, names nothing", () => {
  const el = new FakeElement([".label"], body);
  page([sheet("/elsewhere/node_modules/kit/kit.css", [".label"])]);
  assert.deepEqual(findStyleRules(el as unknown as Element, ROOT), []);
  page([sheet(`${ROOT}/src/styles/base.css`, [".label"])]);
  assert.deepEqual(findStyleRules(el as unknown as Element, null), []);
});

test("a sheet whose path climbs out of the project names nothing", () => {
  const el = new FakeElement([".label"], body);
  page([sheet(`${ROOT}/../elsewhere/x.css`, [".label"]), sheet(`${ROOT}/src/../../x.css`, [".label"])]);
  assert.deepEqual(findStyleRules(el as unknown as Element, ROOT), []);
});

test("the list stops at eight rules", () => {
  const selectors = Array.from({ length: 12 }, (_, index) => `.c${index}`);
  const el = new FakeElement(selectors, body);
  page([sheet(`${ROOT}/src/styles/base.css`, selectors)]);
  assert.equal(findStyleRules(el as unknown as Element, ROOT).length, 8);
});

/* ------------------------------------------------------------ in the prompt */

import { renderPinContext } from "../packages/shared/src/render.ts";
import { PinSchema, type Board, type Pin } from "../packages/shared/src/schema.ts";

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
  elementText: "New order",
  selector: "button",
  domPath: "button",
  annotation: "",
  computedStyles: {},
  styleEdits: {},
  outerHtml: "<button>New order</button>",
  liveSends: [],
  projectRoot: "/work/harbor",
} as unknown as Pin;
const board = { relationships: [], pins: [pin] } as unknown as Board;

test("the agent is told which stylesheet rules style the element, grouped by file, nearest first", () => {
  const styled = {
    ...pin,
    styledBy: [
      { file: "src/components/Button.module.css", selector: ".button", depth: 0 },
      { file: "src/components/Button.module.css", selector: ".primary", depth: 0 },
      { file: "src/components/PageHeader.module.css", selector: ".actions", depth: 1 },
      { file: "src/components/PageHeader.module.css", selector: ".header", depth: 2 },
    ],
  };
  const text = renderPinContext(board, styled, "x.png");
  assert.match(text, /\nstyled by   \/work\/harbor\/src\/components\/Button\.module\.css   \.button · \.primary\n/);
  assert.match(text, /\n            \/work\/harbor\/src\/components\/PageHeader\.module\.css   \.actions \(parent\) · \.header \(2 up\)\n/);
});

test("pins without stylesheet rules, old pins included, show no styled-by line", () => {
  assert.doesNotMatch(renderPinContext(board, pin, "x.png"), /styled by/);
  assert.doesNotMatch(renderPinContext(board, { ...pin, styledBy: [] }, "x.png"), /styled by/);
  assert.deepEqual(PinSchema.shape.styledBy.parse(undefined), []);
});

test("a pin with no note of its own has no empty instruction heading", () => {
  assert.doesNotMatch(renderPinContext(board, pin, "x.png"), /## Instruction/);
  assert.match(renderPinContext(board, { ...pin, annotation: "make it bolder" }, "x.png"), /## Instruction\nmake it bolder\n/);
});
