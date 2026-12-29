import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { after, before, test } from "node:test";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

/*
 * The `pinnables` npm package is what `npx pinnables` runs, for setup and for
 * every agent start after it. Built here into a temp folder and run the way an
 * agent runs it, with the agent libraries linked in as npm would install them.
 */

const AGENT_SDKS = ["@anthropic-ai/claude-agent-sdk", "@openai/codex-sdk", "@cursor/sdk"];

let root = "";
let out = "";
let pkg: {
  name: string;
  version: string;
  bin: Record<string, string>;
  engines: { node: string };
  dependencies: Record<string, string>;
};

/** Where this repo installed `name`, as the service package sees it. */
function installedDir(name: string): string {
  for (let dir = resolve("packages/service"); ; dir = dirname(dir)) {
    const candidate = join(dir, "node_modules", name);
    if (existsSync(join(candidate, "package.json"))) return candidate;
    if (dirname(dir) === dir) throw new Error(`${name} is not installed`);
  }
}

before(async () => {
  root = await mkdtemp(join(tmpdir(), "pinnables-npm-"));
  out = join(root, "package");
  execFileSync(process.execPath, ["scripts/build-npm-package.mjs", out], { stdio: "pipe" });
  pkg = JSON.parse(readFileSync(join(out, "package.json"), "utf8"));
  for (const name of AGENT_SDKS) {
    await mkdir(dirname(join(out, "node_modules", name)), { recursive: true });
    await symlink(installedDir(name), join(out, "node_modules", name), "dir");
  }
});

after(async () => {
  if (root) await rm(root, { recursive: true, force: true });
});

test("the package is `pinnables`, with one command and the repo's version", () => {
  const rootPkg = JSON.parse(readFileSync("package.json", "utf8"));
  assert.equal(pkg.name, "pinnables");
  assert.equal(pkg.version, rootPkg.version);
  assert.deepEqual(pkg.bin, { pinnables: "dist/cli.js" });
  assert.ok(readFileSync(join(out, "dist/cli.js"), "utf8").startsWith("#!/usr/bin/env node\n"));
  assert.ok(existsSync(join(out, "dist/service.js")));
  assert.ok(existsSync(join(out, "LICENSE")));
});

test("its libraries are pinned to the versions tested here, and none of ours is left to install", () => {
  for (const name of AGENT_SDKS) {
    const installed = JSON.parse(readFileSync(join(installedDir(name), "package.json"), "utf8"));
    assert.equal(pkg.dependencies[name], installed.version, name);
  }
  for (const [name, version] of Object.entries(pkg.dependencies)) {
    assert.match(version, /^\d+\.\d+\.\d+/, `${name} should be an exact version`);
    assert.ok(!name.startsWith("@pinnables/"), `${name} is ours and belongs in the bundle`);
  }
  /* The Cursor library needs it, and it loads whichever agent is picked. */
  assert.equal(pkg.engines.node, ">=22.13");
});

test("`pinnables --version` prints the version without starting anything", () => {
  const printed = execFileSync(process.execPath, [join(out, "dist/cli.js"), "--version"], {
    encoding: "utf8",
  });
  assert.equal(printed.trim(), pkg.version);
});

test("started by an agent, the bundled server starts the bundled service", async () => {
  const app = join(root, "app");
  const home = join(root, "home");
  await mkdir(app, { recursive: true });
  await mkdir(home, { recursive: true });
  await writeFile(join(app, "package.json"), "{}\n");
  const port = await new Promise<number>((done) => {
    const probe = createServer().listen(0, "127.0.0.1", () => {
      const { port: free } = probe.address() as { port: number };
      probe.close(() => done(free));
    });
  });

  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (value !== undefined && !key.startsWith("TSX_") && !key.startsWith("PINNABLES_")) env[key] = value;
  }
  Object.assign(env, {
    PINNABLES_HOME: home,
    PINNABLES_PORT: String(port),
    PINNABLES_CLAUDE_PATH: join(home, "claude-not-installed"),
    CURSOR_API_KEY: "",
  });
  /* Plain node, no TypeScript loader, as an agent runs it. */
  delete env.NODE_OPTIONS;
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [join(out, "dist/cli.js")],
    cwd: app,
    env,
    stderr: "pipe",
  });
  let log = "";
  transport.stderr?.on("data", (chunk) => {
    log += String(chunk);
  });
  const client = new Client({ name: "claude-code", version: "1.0.0" });
  await client.connect(transport);

  const health = async () => {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/health`, { signal: AbortSignal.timeout(1000) });
      return res.ok ? ((await res.json()) as { agent: { cwd: string; kind: string } }) : null;
    } catch {
      return null;
    }
  };
  try {
    let up = null;
    for (let i = 0; i < 100 && !up; i++) {
      up = await health();
      if (!up) await new Promise((done) => setTimeout(done, 200));
    }
    assert.ok(up, `the bundled service should answer.\n${log}`);
    assert.equal(up.agent.cwd, await realpath(app));
    assert.equal(up.agent.kind, "claude");

    const { tools } = await client.listTools();
    assert.equal(tools.length, 4);
    const boards = (await client.callTool({ name: "list_boards", arguments: {} })) as { isError?: boolean };
    assert.ok(!boards.isError, log);
  } finally {
    await client.close();
  }
  let stopped = false;
  for (let i = 0; i < 40 && !stopped; i++) {
    stopped = (await health()) === null;
    if (!stopped) await new Promise((done) => setTimeout(done, 200));
  }
  assert.ok(stopped, "the bundled service should stop with the agent");
});
