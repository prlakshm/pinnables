/*
 * Builds the `pinnables` npm package: `npx pinnables setup`, the MCP server
 * agents start, and the local service that server starts.
 *
 * Our code goes into two bundled files, with the MCP library and zod inside,
 * so nothing of ours is left for npm to install. The agent libraries stay
 * dependencies because they ship the agents' own programs for each platform,
 * and they are pinned to the versions this repo runs its tests with.
 *
 *   node scripts/build-npm-package.mjs [out-dir]    (default: npm-package)
 *   npm publish ./npm-package
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const out = resolve(process.argv[2] ?? join(root, "npm-package"));
const readJson = (path) => JSON.parse(readFileSync(path, "utf8"));

/* The service loads one of these, for whichever agent makes the edits. */
const AGENT_SDKS = ["@anthropic-ai/claude-agent-sdk", "@openai/codex-sdk", "@cursor/sdk"];

/** The copy of `name` that code in `from` gets, found the way Node finds it. */
function installed(from, name) {
  for (let dir = from; ; dir = dirname(dir)) {
    const manifest = join(dir, "node_modules", name, "package.json");
    if (existsSync(manifest)) return { dir: dirname(manifest), ...readJson(manifest) };
    if (dirname(dir) === dir) throw new Error(`${name} is not installed. Run npm install first.`);
  }
}

const dependencies = {};
for (const name of AGENT_SDKS) {
  const sdk = installed(join(root, "packages/service"), name);
  dependencies[name] = sdk.version;
  /* Libraries an agent library expects beside it (Claude's needs zod 4, while
     our bundled code uses zod 3), pinned to the copies it runs with here. */
  for (const peer of Object.keys(sdk.peerDependencies ?? {})) {
    if (sdk.peerDependenciesMeta?.[peer]?.optional) continue;
    dependencies[peer] ??= installed(sdk.dir, peer).version;
  }
}

rmSync(out, { recursive: true, force: true });
mkdirSync(join(out, "dist"), { recursive: true });

const common = {
  absWorkingDir: root,
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node22",
  external: AGENT_SDKS,
  /* Our shared package straight from source, so this needs no build first. */
  alias: { "@pinnables/shared": "./packages/shared/src" },
  logLevel: "warning",
};
await build({ ...common, entryPoints: ["packages/mcp-server/src/cli.ts"], outfile: join(out, "dist/cli.js") });
/* The MCP server looks for it next to itself (serviceEntryFor in launcher.ts). */
await build({ ...common, entryPoints: ["packages/service/src/index.ts"], outfile: join(out, "dist/service.js") });

const rootPkg = readJson(join(root, "package.json"));
const pkg = {
  name: "pinnables",
  version: rootPkg.version,
  description: readJson(join(root, "packages/extension/manifest.json")).description,
  license: rootPkg.license,
  repository: rootPkg.repository,
  homepage: "https://github.com/prlakshm/pinnables#readme",
  type: "module",
  bin: { pinnables: "dist/cli.js" },
  files: ["dist"],
  /* @cursor/sdk needs it, and the service loads every agent library. */
  engines: { node: ">=22.13" },
  dependencies: Object.fromEntries(Object.entries(dependencies).sort(([a], [b]) => a.localeCompare(b))),
};
writeFileSync(join(out, "package.json"), `${JSON.stringify(pkg, null, 2)}\n`);
copyFileSync(join(root, "LICENSE"), join(out, "LICENSE"));
copyFileSync(join(root, "README.md"), join(out, "README.md"));

console.log(`built ${pkg.name}@${pkg.version} in ${out}`);
