import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import test from "node:test";

/**
 * Next.js does not run Vite plugins. Webpack and Turbopack both run loaders,
 * so the same stamping ships as a loader: `@pinnables/vite-plugin/loader`.
 * It is loaded here the way a bundler loads it, with `require`.
 */
const require = createRequire(import.meta.url);
type Loader = (this: unknown, code: string, map?: unknown) => void;
const loader = require("../packages/vite-plugin/src/loader.cts") as Loader;

const ROOT = process.cwd();
const SOURCE = `export function Card({ title }) {
  return (
    <div className="card">
      <h2>{title}</h2>
    </div>
  );
}
`;

/** Run the loader as a bundler would: `this` is the loader context, the answer comes by callback. */
function run(
  resourcePath: string,
  context: Record<string, unknown> = {},
  code = SOURCE,
): Promise<{ code: string; map: unknown }> {
  return new Promise((resolve, reject) => {
    const done = (error: Error | null, out?: string, map?: unknown) =>
      error ? reject(error) : resolve({ code: out ?? "", map });
    loader.call({ resourcePath, async: () => done, getOptions: () => ({}), ...context }, code, "the map");
  });
}

/** Run with NODE_ENV set to `value` for the length of the call. */
async function inMode<T>(value: string | undefined, work: () => Promise<T>): Promise<T> {
  const before = process.env.NODE_ENV;
  if (value === undefined) delete process.env.NODE_ENV;
  else process.env.NODE_ENV = value;
  try {
    return await work();
  } finally {
    if (before === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = before;
  }
}

test("the loader stamps a component file with its path from the project, as the Vite plugin does", async () => {
  const out = await inMode("development", () => run(join(ROOT, "app", "components", "Card.tsx")));
  assert.match(out.code, /<div className="card" data-pin-source="app\/components\/Card\.tsx:3" data-pin-component="Card">/);
  assert.match(out.code, /<h2 data-pin-source="app\/components\/Card\.tsx:4" data-pin-component="Card">/);
  assert.ok(out.code.includes(ROOT), "development records where the project lives");
  /* The helper goes after the last line; every line of the file keeps its number. */
  const lines = out.code.split("\n");
  SOURCE.split("\n").forEach((line, index) => {
    assert.ok(lines[index].startsWith(line.trimEnd().slice(0, 8)), `line ${index + 1} moved`);
  });
  assert.equal(out.map, "the map", "the source map it was given is passed on");
});

test("a production build is left alone unless stamping it is asked for", async () => {
  const file = join(ROOT, "app", "components", "Card.tsx");
  for (const context of [{}, { mode: "production" }]) {
    const mode = "mode" in context ? "development" : "production";
    assert.equal((await inMode(mode, () => run(file, context))).code, SOURCE);
  }
});

test("production output never contains the project root, even when stamping is asked for", async () => {
  const file = join(ROOT, "app", "components", "Card.tsx");
  const asked = { getOptions: () => ({ includeProduction: true }) };
  for (const context of [asked, { ...asked, mode: "production" }]) {
    const mode = "mode" in context ? "development" : "production";
    const out = await inMode(mode, () => run(file, context));
    assert.match(out.code, /data-pin-source="app\/components\/Card\.tsx:3"/);
    assert.equal(out.code.includes(ROOT), false, "the root must not be in production output");
  }
});

test("node_modules and files that are not components are never touched", async () => {
  for (const file of [
    join(ROOT, "node_modules", "some-ui", "Card.tsx"),
    join(ROOT, "app", "node_modules", "x", "Card.jsx"),
    join(ROOT, "app", "util.ts"),
    join(ROOT, "app", "styles.css"),
  ]) {
    assert.equal((await inMode("development", () => run(file))).code, SOURCE, file);
  }
});

test("options given the old way, as `this.query`, are read too", async () => {
  const file = join(ROOT, "app", "components", "Card.tsx");
  const out = await inMode("production", () =>
    run(file, { getOptions: undefined, query: { includeProduction: true } }),
  );
  assert.match(out.code, /data-pin-source=/);
});

test("the package says where the loader is, and the build puts it there", async () => {
  const manifest = JSON.parse(readFileSync("packages/vite-plugin/package.json", "utf8")) as {
    exports: Record<string, { default: string }>;
  };
  assert.equal(manifest.exports["./loader"].default, "./dist/loader.cjs");
  /* Resolved by name, the way `loaders: ["@pinnables/vite-plugin/loader"]` is. */
  const resolved = require.resolve("@pinnables/vite-plugin/loader");
  assert.ok(resolved.endsWith(join("packages", "vite-plugin", "dist", "loader.cjs")), resolved);
  const built = require(resolved) as Loader;
  assert.equal(typeof built, "function");
  const out = await inMode(
    "development",
    () =>
      new Promise<string>((resolve, reject) => {
        const done = (error: Error | null, code?: string) => (error ? reject(error) : resolve(code ?? ""));
        built.call({ resourcePath: join(ROOT, "app", "Card.tsx"), async: () => done }, SOURCE);
      }),
  );
  assert.match(out, /data-pin-source="app\/Card\.tsx:3"/);
});
