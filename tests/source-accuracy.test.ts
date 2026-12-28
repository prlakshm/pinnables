import assert from "node:assert/strict";
import test from "node:test";
import ts from "typescript";

import { pinnables, stamp } from "../packages/vite-plugin/src/index.ts";
import { askPage, findComponents } from "../packages/extension/src/lib/capture.ts";
import { installPageHelper } from "../packages/extension/src/lib/page-helper.ts";
import { renderPinContext } from "../packages/shared/src/render.ts";
import type { Board, Pin } from "../packages/shared/src/schema.ts";

const FILE = "components/x.tsx";

const SOURCE = `"use client";
import styled from "styled-components";
const ButtonBase = styled.button\`padding: 8px;\`;
export const StyledButton = ({ label, ...props }) => (
  <ButtonBase {...props}>
    {label}
  </ButtonBase>
);
export function Card(props) {
  return (
    <div {...props} className="card">
      <motion.div layout />
      <Tabs.Trigger value="a" />
      <React.Fragment><Ctx.Provider value={1}><Suspense><span>x</span></Suspense></Ctx.Provider></React.Fragment>
      <>{props.children}</>
    </div>
  );
}
const theme = { a: 1 };
export const Theme = { a: 1 };
const Alias = Card;
const Trigger = Tabs.Trigger;
const ThemeContext = React.createContext(null);
export default function Page() { return <Card />; }
`;

/** Remove what the plugin inserts, leaving what the file said before it. */
function unstamp(code: string): string {
  return code
    .replace(/ data-pin-source="[^"]*"/g, "")
    .replace(/ data-pin-component="[^"]*"/g, "")
    .replace(/(;__pinnablesTag\([^)]*\))+;/g, "");
}

type Tags = WeakMap<object, { source: string; name: string }>;
const TAGS = Symbol.for("pinnables.tags");
const tagsOnThisGlobal = () => (globalThis as unknown as Record<symbol, Tags | undefined>)[TAGS];

/** Transpile a stamped file and run it, the way a bundler would hand it to the page. */
function run(out: string, scope: Record<string, unknown> = {}): Record<string, unknown> {
  const js = ts.transpileModule(out, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  const exports: Record<string, unknown> = {};
  new Function("exports", ...Object.keys(scope), js)(exports, ...Object.values(scope));
  return exports;
}

test("an element's own stamp comes after its spread, so a parent's cannot replace it", () => {
  const out = stamp(SOURCE, FILE);
  assert.match(out, /<div \{\.\.\.props\} className="card" data-pin-source="components\/x\.tsx:11"/);
  assert.match(out, /<ButtonBase \{\.\.\.props\} data-pin-source="components\/x\.tsx:5" data-pin-component="StyledButton">/);
});

test("library components are stamped, so the DOM they render can name the line that asked for it", () => {
  const out = stamp(SOURCE, FILE);
  assert.match(out, /<motion\.div layout data-pin-source="components\/x\.tsx:12"/);
  assert.match(out, /<Tabs\.Trigger value="a" data-pin-source="components\/x\.tsx:13"/);
  assert.match(out, /<Card data-pin-source="components\/x\.tsx:24" data-pin-component="Page" \/>/);
});

test("fragments, providers and Suspense are left alone", () => {
  const out = stamp(SOURCE, FILE);
  assert.match(out, /<React\.Fragment><Ctx\.Provider value=\{1\}><Suspense><span data-pin-source=/);
  assert.doesNotMatch(out, /<>\s*data-pin/);
});

test("React's built-ins are left alone under any name this file gives them", () => {
  const out = stamp(
    `import { Fragment as F, Suspense as Wait } from "react";
import * as R from "react";
export function List() {
  return <F><R.Fragment><R.Suspense><Wait><li /></Wait></R.Suspense></R.Fragment></F>;
}
`,
    "src/List.tsx",
  );
  assert.match(out, /<F><R\.Fragment><R\.Suspense><Wait><li data-pin-source="src\/List\.tsx:4"/);
});

test("component definitions are tagged with their line; aliases and plain objects are not", () => {
  const out = stamp(SOURCE, FILE);
  assert.match(out, /;__pinnablesTag\(ButtonBase, "components\/x\.tsx:3", "ButtonBase"\)/);
  assert.match(out, /;__pinnablesTag\(StyledButton, "components\/x\.tsx:4", "StyledButton"\)/);
  assert.match(out, /;__pinnablesTag\(Card, "components\/x\.tsx:9", "Card"\)/);
  assert.match(out, /;__pinnablesTag\(Page, "components\/x\.tsx:24", "Page"\)/);
  assert.doesNotMatch(out, /__pinnablesTag\((Alias|Trigger|theme|ThemeContext),/);
  // Theme is a capitalized const, but an object literal: never a component.
  assert.doesNotMatch(out, /__pinnablesTag\(Theme,/);
  assert.equal(out.match(/function __pinnablesTag\(/g)?.length, 1);
});

test("no line of the original file moves", () => {
  const out = stamp(SOURCE, FILE);
  const before = SOURCE.split("\n");
  const after = unstamp(out).split("\n");
  assert.deepEqual(after.slice(0, before.length), before);
});

test("the stamped file still parses, and a second pass changes nothing", () => {
  const out = stamp(SOURCE, FILE);
  const parsed = ts.createSourceFile(FILE, out, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const diagnostics = (parsed as unknown as { parseDiagnostics: unknown[] }).parseDiagnostics;
  assert.equal(diagnostics.length, 0);
  assert.equal(stamp(out, FILE), out);
});

test("tags are kept beside components, never on them, so a wrapper that copies statics cannot take one", () => {
  const out = stamp(
    `export function Card() { return null; }
export const Memo = memo(function Inner() { return null; });
export const Settings = makeSettings();
export const Fancy = hoisting(Card);
export const Again = same(Card);
`,
    "src/Card.tsx",
  );
  const exports = run(out, {
    memo: (inner: unknown) => ({ $$typeof: Symbol.for("react.memo"), type: inner }),
    makeSettings: () => ({ theme: "dark" }),
    // What hoist-non-react-statics does: copy every own property it can.
    hoisting: (inner: object) => {
      const wrapper = () => null;
      for (const key of Reflect.ownKeys(inner)) {
        if (key in wrapper) continue;
        Object.defineProperty(wrapper, key, Object.getOwnPropertyDescriptor(inner, key)!);
      }
      return wrapper;
    },
    same: (inner: unknown) => inner,
  });
  const tags = tagsOnThisGlobal()!;
  assert.deepEqual(tags.get(exports.Card as object), { source: "src/Card.tsx:1", name: "Card" });
  assert.deepEqual(tags.get(exports.Memo as object), { source: "src/Card.tsx:2", name: "Memo" });
  assert.deepEqual(tags.get(exports.Fancy as object), { source: "src/Card.tsx:4", name: "Fancy" });
  // A call that hands back a component defined elsewhere does not move its tag.
  assert.equal(exports.Again, exports.Card);
  assert.equal(tags.get(exports.Card as object)?.source, "src/Card.tsx:1");
  // Nothing was added to the components themselves.
  assert.deepEqual(Reflect.ownKeys(exports.Card as object).sort(), ["length", "name", "prototype"]);
  assert.deepEqual(Object.keys(exports.Memo as object), ["$$typeof", "type"]);
  // A plain object from a call is left exactly as it was.
  assert.deepEqual(exports.Settings, { theme: "dark" });
  assert.equal(tags.has(exports.Settings as object), false);
});

test("a next line that starts with ( or [ still runs as its own statement", () => {
  const exports = run(
    stamp(
      `export function Card() { return null }
(Card as any).displayName = "Card"
export const List = () => { return null }
[List].forEach((c) => ((c as any).seen = true))
`,
      "src/Card.tsx",
    ),
  );
  assert.equal((exports.Card as { displayName?: string }).displayName, "Card");
  assert.equal((exports.List as { seen?: boolean }).seen, true);
});

test("a definition that is the body of an if is not tagged, so its else still has an if", () => {
  const out = stamp(`if (flag) var Shown = () => null\nelse var Hidden = () => null\n`, "src/x.tsx");
  const parsed = ts.createSourceFile("x.tsx", out, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  assert.equal((parsed as unknown as { parseDiagnostics: unknown[] }).parseDiagnostics.length, 0);
  assert.doesNotMatch(out, /__pinnablesTag/);
});

test("during development a file records where the project lives; a production build never does", () => {
  const ROOT = Symbol.for("pinnables.root");
  const globals = globalThis as unknown as Record<symbol, unknown>;
  const code = `export function Card() { return <div />; }\n`;

  const dev = stamp(code, "src/Card.tsx", "/work/app");
  delete globals[ROOT];
  run(dev);
  assert.equal(globals[ROOT], "/work/app");
  // The first project to load keeps it; a second root does not move it.
  run(stamp(code, "src/Card.tsx", "/somewhere/else"));
  assert.equal(globals[ROOT], "/work/app");
  delete globals[ROOT];

  assert.doesNotMatch(stamp(code, "src/Card.tsx"), /pinnables\.root/);
  const plugin = pinnables({ includeProduction: true });
  plugin.configResolved?.({ command: "build" });
  const built = plugin.transform(code, `${process.cwd()}/src/Card.tsx`);
  assert.ok(built);
  assert.match(built.code, /__pinnablesTag\(Card, "src\/Card\.tsx:1", "Card"\)/);
  assert.doesNotMatch(built.code, /pinnables\.root/);
  assert.ok(!built.code.includes(process.cwd()));
  plugin.configResolved?.({ command: "serve" });
  assert.match(plugin.transform(code, `${process.cwd()}/src/Card.tsx`)!.code, /pinnables\.root/);

  // A loader that never calls configResolved still keeps it out of production.
  const loader = pinnables({ includeProduction: true });
  const before = process.env.NODE_ENV;
  process.env.NODE_ENV = "production";
  try {
    assert.doesNotMatch(loader.transform(code, `${process.cwd()}/src/Card.tsx`)!.code, /pinnables\.root/);
  } finally {
    if (before === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = before;
  }
  assert.match(loader.transform(code, `${process.cwd()}/src/Card.tsx`)!.code, /pinnables\.root/);
});

test("server action files are stamped but never tagged", () => {
  const out = stamp(`"use server";\nexport async function Save() { return <b />; }\n`, "app/actions.tsx");
  assert.match(out, /<b data-pin-source="app\/actions\.tsx:2"/);
  assert.doesNotMatch(out, /__pinnablesTag/);
});

/* ------------------------------------------------- page helper round trip */

/**
 * Just enough of the page world: one document listener, elements that hold
 * attributes and dispatch to it synchronously, as the real DOM does across
 * the isolated and main worlds.
 */
class FakeElement {
  attributes = new Map<string, string>();
  getAttribute(name: string) {
    return this.attributes.get(name) ?? null;
  }
  setAttribute(name: string, value: string) {
    this.attributes.set(name, value);
  }
  removeAttribute(name: string) {
    this.attributes.delete(name);
  }
  closest(selector: string) {
    return selector === "[data-pin-source]" && this.attributes.has("data-pin-source") ? this : null;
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

/** File a component the way the plugin's helper does at runtime. */
function tagged<T extends object>(value: T, source: string, name: string): T {
  const globals = globalThis as unknown as Record<symbol, Tags | undefined>;
  (globals[TAGS] ??= new WeakMap()).set(value, { source, name });
  return value;
}

test("a pin names every component above a wrapper's element, innermost first", () => {
  installPageHelper();
  installPageHelper(); // a second injection must not answer twice

  const RenderAdapter = tagged(() => null, "lib/render-adapter.tsx:11", "RenderAdapter");
  const ChangelogEntry = tagged(() => null, "components/changelog-entry.tsx:9", "ChangelogEntry");
  const Memoized = tagged({ $$typeof: Symbol.for("react.memo") }, "components/list.tsx:4", "List");
  const Page = tagged(() => null, "app/page.tsx:3", "Page");
  const Theme = tagged({ $$typeof: Symbol.for("react.context") }, "app/theme.tsx:2", "ThemeContext");

  const fiber = {
    type: "div",
    return: {
      type: RenderAdapter,
      return: {
        type: ChangelogEntry,
        return: {
          type: "section",
          return: {
            elementType: Memoized,
            type: () => null,
            return: { type: Theme, return: { type: Page, return: { type: Page, return: null } } },
          },
        },
      },
    },
  };
  const el = new FakeElement();
  (el as unknown as Record<string, unknown>)["__reactFiber$abc123"] = fiber;

  assert.deepEqual(findComponents(el as unknown as Element), [
    { name: "RenderAdapter", source: "lib/render-adapter.tsx:11" },
    { name: "ChangelogEntry", source: "components/changelog-entry.tsx:9" },
    { name: "List", source: "components/list.tsx:4" },
    { name: "Page", source: "app/page.tsx:3" },
  ]);
  // The answer is read and removed in the same task; nothing stays in the DOM.
  assert.equal(el.getAttribute("data-pin-components"), null);
});

test("components from one file in a row count once, so the list reaches the file that used them", () => {
  const Button = tagged(() => null, "components/ui/button.tsx:35", "Button");
  const Trigger = tagged(() => null, "components/ui/tooltip.tsx:31", "TooltipTrigger");
  const Tooltip = tagged(() => null, "components/ui/tooltip.tsx:21", "Tooltip");
  const Provider = tagged(() => null, "components/ui/tooltip.tsx:8", "TooltipProvider");
  const Display = tagged(() => null, "components/shadcn/data-display.tsx:40", "DataDisplay");
  const fiber = { type: "button", return: { type: Button, return: { type: Trigger, return: { type: Tooltip, return: { type: Provider, return: { type: Display, return: null } } } } } };
  const el = new FakeElement();
  (el as unknown as Record<string, unknown>)["__reactFiber$x"] = fiber;
  assert.deepEqual(
    findComponents(el as unknown as Element).map((frame) => frame.name),
    ["Button", "TooltipTrigger", "DataDisplay"],
  );
});

test("the page's answer carries the project's path when the plugin recorded one", () => {
  const ROOT = Symbol.for("pinnables.root");
  const globals = globalThis as unknown as Record<symbol, unknown>;
  const el = new FakeElement();
  (el as unknown as Record<string, unknown>)["__reactFiber$y"] = { type: "div", return: null };
  globals[ROOT] = "/work/app";
  assert.deepEqual(askPage(el as unknown as Element), { components: [], root: "/work/app", usedIn: [], filledFrom: null });
  delete globals[ROOT];
  assert.deepEqual(askPage(el as unknown as Element), { components: [], root: null, usedIn: [], filledFrom: null });
});

test("without React, without the helper's answer, the list is just empty", () => {
  const el = new FakeElement();
  assert.deepEqual(findComponents(el as unknown as Element), []);
  el.dispatchEvent = () => {
    throw new Error("detached");
  };
  assert.deepEqual(findComponents(el as unknown as Element), []);
});

test("the agent reads the component list under the source line", () => {
  const pin = {
    id: "pin-1",
    kind: "element",
    status: "todo",
    route: "/",
    url: "http://localhost:3000/",
    viewport: { width: 1280, height: 720 },
    captureState: "default",
    name: null,
    componentName: "RenderAdapter",
    sourceFile: "lib/render-adapter.tsx:25",
    components: [
      { name: "RenderAdapter", source: "lib/render-adapter.tsx:11" },
      { name: "ChangelogEntry", source: "components/changelog-entry.tsx:9" },
    ],
    usedIn: [],
    sourceCount: 1,
    variedColors: [],
    selector: "div",
    domPath: "body > div",
    annotation: "",
    computedStyles: {},
    styleEdits: {},
    drawings: [],
    liveSends: [],
  } as unknown as Pin;
  const text = renderPinContext({ pins: [pin], relationships: [] } as unknown as Board, pin, "pins/pin-1.png");
  assert.match(
    text,
    /source      lib\/render-adapter\.tsx:25\nrendered by RenderAdapter   lib\/render-adapter\.tsx:11\n            ChangelogEntry  components\/changelog-entry\.tsx:9\n/,
  );

  // With the project's path, every file is one the agent can open as written.
  const located = { ...pin, projectRoot: "/work/app/", usedIn: ["app/page.tsx:7"] } as Pin;
  const full = renderPinContext({ pins: [located], relationships: [] } as unknown as Board, located, "pins/pin-1.png");
  assert.match(full, /source      \/work\/app\/lib\/render-adapter\.tsx:25\n/);
  assert.match(full, /rendered by RenderAdapter   \/work\/app\/lib\/render-adapter\.tsx:11\n/);
  assert.match(full, /            ChangelogEntry  \/work\/app\/components\/changelog-entry\.tsx:9\n/);
  assert.match(full, /used in     \/work\/app\/app\/page\.tsx:7   \(nearest first\)/);
});
