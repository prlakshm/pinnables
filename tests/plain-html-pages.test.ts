import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";

import { findPageFiles, pageFilesFor, pageFilesOnBoard } from "../packages/shared/src/page-files.ts";
import { renderBoardManifest, renderPinContext } from "../packages/shared/src/render.ts";
import type { Board, Pin } from "../packages/shared/src/schema.ts";

/**
 * A project folder with the given files in it, and a second folder beside it
 * that is not the project. Both are real, so links resolve as they would.
 */
function projectWith(files: string[]): { project: string; outside: string } {
  const base = realpathSync(mkdtempSync(join(tmpdir(), "pinnables-pages-")));
  const project = join(base, "site");
  const outside = join(base, "elsewhere");
  mkdirSync(project);
  mkdirSync(outside);
  for (const file of files) {
    mkdirSync(dirname(join(project, file)), { recursive: true });
    writeFileSync(join(project, file), "<!doctype html>");
  }
  return { project, outside };
}

function elementPin(fields: Partial<Pin> = {}): Pin {
  return {
    id: "pin-1",
    kind: "element",
    status: "todo",
    order: 0,
    url: "http://localhost:8000/textile/",
    route: "/textile/",
    viewport: { width: 1280, height: 720 },
    captureState: "default",
    sourceFile: null,
    componentName: null,
    name: null,
    elementText: "Soft open weave",
    selector: "section#weave > h2.title",
    domPath: "main > section#weave > h2.title",
    outerHtml: '<h2 class="title">Soft open weave</h2>',
    annotation: "",
    computedStyles: {},
    styleEdits: {},
    drawings: [],
    liveSends: [],
    screenshotPath: "pins/pin-1.png",
    projectRoot: null,
    ...fields,
  } as unknown as Pin;
}

function boardOf(...pins: Pin[]): Board {
  return { id: "board-1", title: "Board", status: "open", globalInstruction: "", pins, relationships: [] } as unknown as Board;
}

/* ------------------------------------------------------------ finding the file */

test("a page with no build stamp is found from its address", () => {
  const { project } = projectWith(["public/textile/index.html", "pricing.html", "docs/guide.html", "index.html"]);
  assert.deepEqual(findPageFiles("http://localhost:8000/textile/", project), [join(project, "public/textile/index.html")]);
  assert.deepEqual(findPageFiles("http://localhost:8000/textile", project), [join(project, "public/textile/index.html")]);
  assert.deepEqual(findPageFiles("http://127.0.0.1:5500/pricing.html?x=1#top", project), [join(project, "pricing.html")]);
  assert.deepEqual(findPageFiles("http://localhost:3000/guide", project), [join(project, "docs/guide.html")]);
  assert.deepEqual(findPageFiles("http://[::1]:8080/", project), [join(project, "index.html")]);
  assert.deepEqual(findPageFiles("http://shop.localhost/public/textile/index.html", project), [
    join(project, "public/textile/index.html"),
  ]);
});

test("two files that could be the page are both named, and more than two are not guessed at", () => {
  const two = projectWith(["about.html", "public/about/index.html"]);
  assert.deepEqual(findPageFiles("http://localhost/about", two.project), [
    join(two.project, "about.html"),
    join(two.project, "public/about/index.html"),
  ]);
  const three = projectWith(["about.html", "public/about/index.html", "docs/about.html"]);
  assert.deepEqual(findPageFiles("http://localhost/about", three.project), []);
});

test("build output is not offered as the file to edit", () => {
  const { project } = projectWith(["dist/index.html", "build/index.html", "out/index.html", "_site/index.html"]);
  assert.deepEqual(findPageFiles("http://localhost:4173/", project), []);
});

test("an address that climbs, or is not a page on this machine, finds nothing", () => {
  const { project, outside } = projectWith(["index.html"]);
  writeFileSync(join(outside, "secret.html"), "x");
  for (const url of [
    "http://localhost/../elsewhere/secret.html",
    "http://localhost/..%2felsewhere/secret.html",
    "http://localhost/%2e%2e/elsewhere/secret.html",
    "http://localhost/..%5celsewhere%5csecret.html",
    "http://localhost/a%00.html",
    "http://localhost/%E0%A4%A.html",
    "https://example.com/",
    "file:///etc/passwd.html",
    "not a url",
  ]) {
    assert.deepEqual(findPageFiles(url, project), [], url);
  }
  assert.deepEqual(findPageFiles("http://localhost/", ""), []);
  assert.deepEqual(findPageFiles("http://localhost/", "relative/site"), []);
});

test("a link inside the project that leads out of it is not followed", () => {
  const { project, outside } = projectWith([]);
  writeFileSync(join(outside, "index.html"), "x");
  symlinkSync(join(outside, "index.html"), join(project, "index.html"));
  symlinkSync(outside, join(project, "public"));
  writeFileSync(join(outside, "about.html"), "x");
  assert.deepEqual(findPageFiles("http://localhost/", project), []);
  assert.deepEqual(findPageFiles("http://localhost/about", project), []);
});

test("a folder named like a page is not a file", () => {
  const { project } = projectWith(["about.html/keep.txt"]);
  assert.deepEqual(findPageFiles("http://localhost/about", project), []);
});

test("only an element pin with no stamp and no component is looked up", () => {
  const { project } = projectWith(["public/textile/index.html"]);
  const file = join(project, "public/textile/index.html");
  assert.deepEqual(pageFilesFor(elementPin(), project), [file]);
  assert.deepEqual(pageFilesFor(elementPin({ sourceFile: "src/App.tsx:3" }), project), []);
  assert.deepEqual(pageFilesFor(elementPin({ componentName: "Hero" }), project), []);
  assert.deepEqual(pageFilesFor(elementPin({ kind: "region" }), project), []);
  assert.deepEqual(pageFilesFor(elementPin(), undefined), []);
  assert.deepEqual(
    pageFilesOnBoard(boardOf(elementPin(), elementPin({ id: "pin-2", sourceFile: "src/App.tsx:3" })), project),
    { "pin-1": [file] },
  );
});

/* ------------------------------------------------------------ in the prompt */

const NOTE = "(plain HTML page: no line known, search the file for the markup below)";

test("the agent is handed the page's file, and told there is no line", () => {
  const pin = elementPin();
  const text = renderPinContext(boardOf(pin), pin, "x.png", "/work/site", ["/work/site/public/textile/index.html"]);
  assert.match(text, new RegExp(`^source      /work/site/public/textile/index\\.html   ${NOTE.replace(/[()]/g, "\\$&")}$`, "m"));
  assert.doesNotMatch(text, /unresolved/);
  assert.match(text, /^## Markup\n```html\n<h2 class="title">Soft open weave<\/h2>\n```$/m);
  assert.match(
    renderBoardManifest(boardOf(pin), "/work/site", { "pin-1": ["/work/site/public/textile/index.html"] }),
    /^source `\/work\/site\/public\/textile\/index\.html` \(plain HTML page, no line known\)$/m,
  );
});

test("two possible files are both given, as a choice", () => {
  const pin = elementPin();
  const files = ["/work/site/about.html", "/work/site/public/about/index.html"];
  assert.match(
    renderPinContext(boardOf(pin), pin, "x.png", "/work/site", files),
    /^source      \/work\/site\/about\.html · \/work\/site\/public\/about\/index\.html   \(plain HTML page, one of these: no line known, search for the markup below\)$/m,
  );
  assert.match(
    renderBoardManifest(boardOf(pin), "/work/site", { "pin-1": files }),
    /^source `\/work\/site\/about\.html` or `\/work\/site\/public\/about\/index\.html` \(plain HTML page, no line known\)$/m,
  );
});

test("a pin with a stamp keeps its source, and one with no file found still says unresolved", () => {
  const stamped = elementPin({ sourceFile: "src/Card.tsx:1", projectRoot: "/work/site" });
  assert.match(
    renderPinContext(boardOf(stamped), stamped, "x.png", "/work/site", ["/work/site/index.html"]),
    /^source      \/work\/site\/src\/Card\.tsx:1$/m,
  );
  const bare = elementPin();
  assert.match(renderPinContext(boardOf(bare), bare, "x.png", "/work/site"), /^source      unresolved$/m);
  assert.match(renderPinContext(boardOf(bare), bare, "x.png", "/work/site", []), /^source      unresolved$/m);
  assert.match(renderBoardManifest(boardOf(bare), "/work/site", {}), /^source unresolved$/m);
  assert.match(renderBoardManifest(boardOf(bare), "/work/site"), /^source unresolved$/m);
});
