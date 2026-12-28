import assert from "node:assert/strict";
import test from "node:test";

import { findStyleRules } from "../packages/extension/src/lib/capture.ts";
import { renderPinContext } from "../packages/shared/src/render.ts";
import { PinSchema, type Board, type Pin } from "../packages/shared/src/schema.ts";

/**
 * An element styled with Tailwind has no stylesheet rule of its own to edit:
 * its styles are the utility classes written on it. Tailwind's generated sheet
 * is skipped as a place to edit, so such a pin used to get no `styled by` line
 * at all, and nothing told the agent that the classes are where to look.
 *
 * Just enough of a page: elements with classes, the build plugin's stamp and
 * the selectors they match, and style sheets as the browser lists them.
 */
class FakeElement {
  constructor(
    readonly classList: string[],
    readonly stamp: string | null,
    readonly matching: string[] = [],
    readonly parentElement: FakeElement | null = null,
  ) {}
  getAttribute(name: string) {
    return name === "data-pin-source" ? this.stamp : null;
  }
  matches(selector: string) {
    return selector.split(",").some((part) => this.matching.includes(part.trim()));
  }
  closest(): FakeElement | null {
    return null;
  }
}
type Rule = { selectorText?: string; cssText?: string; cssRules?: Rule[]; name?: string; media?: { mediaText: string } };
const rule = (selectorText: string, body = "padding: 1rem;"): Rule => ({ selectorText, cssText: `${selectorText} { ${body} }` });
/** A sheet Vite injected: a `<style>` that names its file and holds its text. */
function viteSheet(id: string, rules: Rule[], text = "") {
  return {
    ownerNode: { getAttribute: (name: string) => (name === "data-vite-dev-id" ? id : null), textContent: text },
    cssRules: rules,
  };
}
/** A sheet from a `<link>`, as Next.js serves them: no file name, no text, only rules. */
function linkedSheet(rules: Rule[]) {
  return { ownerNode: { getAttribute: () => null, textContent: "" }, cssRules: rules };
}
const globals = globalThis as unknown as Record<string, unknown>;
globals.window ??= globalThis;
globals.matchMedia = (query: string) => ({ matches: !query.includes("1024") });
function page(sheets: unknown[]) {
  globals.document = { styleSheets: sheets, body: null, querySelectorAll: () => [] };
}
const ROOT = "/work/shop";
const at = (el: FakeElement) => el as unknown as Element;

/** Tailwind 3's sheet: the variables rule, then one rule per class in use. */
const TAILWIND = [
  rule("*, ::before, ::after", "--tw-border-spacing-x: 0; --tw-ring-color: rgb(59 130 246 / 0.5);"),
  rule(".px-4"),
  rule(".rounded-lg"),
  rule(".hover\\:bg-blue-500:hover"),
  rule(".w-1\\/2"),
  rule(".bg-\\[\\#fafaf9\\]"),
  { media: { mediaText: "(min-width: 1024px)" }, cssRules: [rule(".lg\\:flex")] },
  rule(".mt-8"),
];

test("an element styled by Tailwind classes says so, at its own source line", () => {
  const button = new FakeElement(
    ["cta", "px-4", "rounded-lg", "hover:bg-blue-500", "w-1/2", "bg-[#fafaf9]", "lg:flex"],
    "src/components/Cta.tsx:12",
    [".px-4", ".rounded-lg"],
  );
  page([viteSheet(`${ROOT}/src/index.css`, TAILWIND, "*{--tw-ring-color:#000}")]);
  assert.deepEqual(findStyleRules(at(button), ROOT), [
    {
      file: "src/components/Cta.tsx:12",
      selector: "px-4 rounded-lg hover:bg-blue-500 w-1/2 bg-[#fafaf9] lg:flex",
      depth: 0,
      utility: true,
    },
  ]);
});

test("it works for a sheet that is not Vite's, and with no project root recorded", () => {
  const button = new FakeElement(["px-4", "mt-8"], "app/page.tsx:7", [".px-4", ".mt-8"]);
  page([linkedSheet(TAILWIND)]);
  const expected = [{ file: "app/page.tsx:7", selector: "px-4 mt-8", depth: 0, utility: true }];
  assert.deepEqual(findStyleRules(at(button), ROOT), expected);
  assert.deepEqual(findStyleRules(at(button), null), expected);
});

test("real stylesheet rules are named as before, and the utility line comes after them", () => {
  const card = new FakeElement(["card", "px-4"], "src/Card.tsx:3", [".card", ".px-4"]);
  page([
    viteSheet(`${ROOT}/src/index.css`, TAILWIND, "*{--tw-ring-color:#000}"),
    viteSheet(`${ROOT}/src/Card.css`, [rule(".card")]),
  ]);
  assert.deepEqual(findStyleRules(at(card), ROOT), [
    { file: "src/Card.css", selector: ".card", depth: 0 },
    { file: "src/Card.tsx:3", selector: "px-4", depth: 0, utility: true },
  ]);
});

test("nothing is added without a utility sheet, without its classes, or without the element's own stamp", () => {
  const plain = new FakeElement(["card"], "src/Card.tsx:3", [".card"]);
  page([viteSheet(`${ROOT}/src/Card.css`, [rule(".card"), rule(".px-4")])]);
  assert.deepEqual(findStyleRules(at(plain), ROOT), [{ file: "src/Card.css", selector: ".card", depth: 0 }]);

  page([viteSheet(`${ROOT}/src/index.css`, TAILWIND, "*{--tw-ring-color:#000}")]);
  assert.deepEqual(findStyleRules(at(new FakeElement(["card", "px-40"], "src/Card.tsx:3")), ROOT), []);
  assert.deepEqual(findStyleRules(at(new FakeElement(["px-4"], null, [".px-4"])), ROOT), []);
  /* The classes of an element above it are that element's line, not this one's. */
  const parent = new FakeElement(["px-4"], "src/App.tsx:5", [".px-4"]);
  assert.deepEqual(findStyleRules(at(new FakeElement([], "src/Card.tsx:3", [], parent)), ROOT), []);
});

test("in Tailwind 4's layers, only the utilities layer counts: a component class there is a real rule", () => {
  const sheet = linkedSheet([
    { name: "properties", cssRules: [rule("*, ::before, ::after", "--tw-shadow: 0 0 #0000;")] },
    { name: "components", cssRules: [rule(".card")] },
    { name: "utilities", cssRules: [rule(".px-4"), { media: { mediaText: "(hover: hover)" }, cssRules: [rule(".hover\\:underline:hover")] }] },
  ]);
  page([sheet]);
  const el = new FakeElement(["card", "px-4", "hover:underline"], "app/page.tsx:9", [".card", ".px-4"]);
  assert.deepEqual(findStyleRules(at(el), null), [
    { file: "app/page.tsx:9", selector: "px-4 hover:underline", depth: 0, utility: true },
  ]);
});

test("a sheet the page may not read, or a very long class list, does no harm", () => {
  const locked = { ownerNode: { getAttribute: () => null, textContent: "" }, get cssRules(): never { throw new Error("SecurityError"); } };
  const many = Array.from({ length: 40 }, (_, index) => `gap-${index}`);
  page([locked, linkedSheet([...TAILWIND, ...many.map((name) => rule(`.${name}`))])]);
  const [entry] = findStyleRules(at(new FakeElement(many, "app/page.tsx:2")), null);
  assert.equal(entry.utility, true);
  assert.ok(entry.selector.length <= 80, entry.selector);
  assert.match(entry.selector, /^gap-0 gap-1 .*…$/);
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
  sourceFile: "src/components/Cta.tsx:12",
  componentName: "Cta",
  name: null,
  elementText: "Buy",
  selector: "button.cta",
  domPath: "button.cta",
  annotation: "",
  computedStyles: {},
  styleEdits: {},
  outerHtml: '<button class="cta px-4 rounded-lg">Buy</button>',
  liveSends: [],
  projectRoot: "/work/shop",
} as unknown as Pin;
const board = { relationships: [], pins: [pin] } as unknown as Board;
const UTILITY = { file: "src/components/Cta.tsx:12", selector: "px-4 rounded-lg", depth: 0, utility: true };

test("the agent is told the styles are classes on the element, in one line", () => {
  const text = renderPinContext(board, { ...pin, styledBy: [UTILITY] } as Pin, "x.png", "/work/shop");
  assert.match(
    text,
    /\nstyled by   \/work\/shop\/src\/components\/Cta\.tsx:12   utility classes in className \(px-4 rounded-lg\): no stylesheet rule to edit\ncomponent   Cta\n/,
  );
});

test("with real rules too, their lines are unchanged and the utility line follows", () => {
  const rules = [{ file: "src/Card.css", selector: ".card", depth: 0 }, UTILITY];
  const text = renderPinContext(board, { ...pin, styledBy: rules } as Pin, "x.png", "/work/shop");
  assert.match(
    text,
    /\nstyled by   \/work\/shop\/src\/Card\.css   \.card\n            \/work\/shop\/src\/components\/Cta\.tsx:12   utility classes in className \(px-4 rounded-lg\): no stylesheet rule to edit\n/,
  );
});

test("a page that names its project somewhere else has the line placed in the project", () => {
  const elsewhere = { ...pin, projectRoot: "/elsewhere/app", styledBy: [UTILITY] } as Pin;
  const text = renderPinContext(board, elsewhere, "x.png", "/work/shop");
  assert.match(text, /\nstyled by   \/work\/shop\/src\/components\/Cta\.tsx:12   utility classes/);
  assert.doesNotMatch(text, /elsewhere/);
});

test("boards saved before this, and ones with it, both parse", () => {
  const rules = PinSchema.shape.styledBy;
  assert.deepEqual(rules.parse(undefined), []);
  assert.deepEqual(rules.parse([{ file: "src/a.css", selector: ".a", depth: 1 }]), [
    { file: "src/a.css", selector: ".a", depth: 1 },
  ]);
  assert.deepEqual(rules.parse([UTILITY]), [UTILITY]);
});
