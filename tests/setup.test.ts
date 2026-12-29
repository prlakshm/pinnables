import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, before, test } from "node:test";

import { setup, type SetupIO } from "../packages/mcp-server/src/setup.ts";

/*
 * `npx pinnables setup` is step two of installing: run once in the app's
 * folder, it adds Pinnables to the agent. These tests stand in for the
 * terminal, so no real agent's config is touched.
 */

let root = "";
let home = "";
let app = "";
let loose = "";

before(async () => {
  root = await mkdtemp(join(tmpdir(), "pinnables-setup-"));
  home = join(root, "home");
  app = join(root, "app");
  loose = join(root, "loose");
  await mkdir(home, { recursive: true });
  await mkdir(app, { recursive: true });
  await writeFile(join(app, "package.json"), "{}\n");
  await mkdir(loose, { recursive: true });
});

after(async () => {
  if (root) await rm(root, { recursive: true, force: true });
});

type Call = { line: string; cwd: string; quiet: boolean };

function fakeTerminal(cwd: string, opts: { installed?: string[]; failing?: string[] } = {}) {
  const calls: Call[] = [];
  const lines: string[] = [];
  const io: SetupIO = {
    cwd,
    home,
    version: "1.2.3",
    has: (command) => (opts.installed ?? []).includes(command),
    run: (command, args, runOpts) => {
      const line = [command, ...args].join(" ");
      calls.push({ line, cwd: runOpts.cwd, quiet: !!runOpts.quiet });
      return opts.failing?.some((prefix) => line.startsWith(prefix)) ? 1 : 0;
    },
    log: (line) => lines.push(line),
  };
  return { io, calls, lines, said: () => lines.join("\n") };
}

test("outside an app it stops before touching any agent", () => {
  const term = fakeTerminal(loose, { installed: ["claude"] });
  assert.equal(setup([], term.io), 1);
  assert.deepEqual(term.calls, []);
  assert.match(term.said(), /package\.json/);
});

test("adds Pinnables to Claude Code for this app, pinned to this version", () => {
  const term = fakeTerminal(app, { installed: ["claude"] });
  assert.equal(setup([], term.io), 0);
  const lines = term.calls.map((call) => call.line);
  /* The agent runs this exact command when it starts, so downloading it here
     first means the agent finds it ready instead of waiting on npm. */
  assert.equal(lines[0], "npx -y pinnables@1.2.3 --version");
  /* Running setup again (to update) replaces the entry rather than failing on
     a name already taken, and the "nothing to remove" error stays hidden. */
  const remove = term.calls.find((call) => call.line === "claude mcp remove pinnables --scope local");
  assert.ok(remove?.quiet, lines.join("\n"));
  assert.ok(
    lines.includes("claude mcp add pinnables --scope local -e PINNABLES_AGENT=claude -- npx -y pinnables@1.2.3"),
    lines.join("\n"),
  );
  assert.ok(term.calls.every((call) => call.cwd === app));
  assert.match(term.said(), /Added Pinnables to Claude Code/);
});

test("adds it to every agent it finds", () => {
  const term = fakeTerminal(app, { installed: ["claude", "codex"] });
  assert.equal(setup([], term.io), 0);
  const lines = term.calls.map((call) => call.line);
  assert.ok(lines.some((line) => line.startsWith("claude mcp add pinnables")), lines.join("\n"));
  assert.ok(
    lines.includes("codex mcp add pinnables --env PINNABLES_AGENT=codex -- npx -y pinnables@1.2.3"),
    lines.join("\n"),
  );
});

test("an agent named on the command line is the only one set up", () => {
  const term = fakeTerminal(app, { installed: ["claude", "codex"] });
  assert.equal(setup(["codex"], term.io), 0);
  assert.ok(term.calls.every((call) => !call.line.startsWith("claude")));
});

test("with no agent found, it says how to set up Cursor instead", () => {
  const term = fakeTerminal(app);
  assert.equal(setup([], term.io), 1);
  assert.deepEqual(term.calls, []);
  assert.match(term.said(), /npx pinnables setup cursor/);
});

test("an unknown agent name is refused", () => {
  const term = fakeTerminal(app, { installed: ["claude"] });
  assert.equal(setup(["windsurf"], term.io), 1);
  assert.deepEqual(term.calls, []);
  assert.match(term.said(), /claude, codex or cursor/);
});

test("a failed download stops setup before any agent is changed", () => {
  const term = fakeTerminal(app, { installed: ["claude"], failing: ["npx "] });
  assert.equal(setup([], term.io), 1);
  assert.ok(term.calls.every((call) => !call.line.includes("mcp add")));
});

test("Cursor: writes the app's .cursor/mcp.json and keeps the servers already there", async () => {
  const cursorApp = join(root, "cursor-app");
  await mkdir(join(cursorApp, ".cursor"), { recursive: true });
  await writeFile(join(cursorApp, "package.json"), "{}\n");
  await writeFile(
    join(cursorApp, ".cursor", "mcp.json"),
    JSON.stringify({ mcpServers: { other: { command: "other-server" } } }),
  );
  const term = fakeTerminal(cursorApp);
  assert.equal(setup(["cursor"], term.io), 0);

  const config = JSON.parse(await readFile(join(cursorApp, ".cursor", "mcp.json"), "utf8"));
  assert.deepEqual(config.mcpServers.other, { command: "other-server" });
  /* No key is ever written: the file sits in the app's repo, where it may be
     committed. Cursor fills in ${workspaceFolder} with this app's folder. */
  assert.deepEqual(config.mcpServers.pinnables, {
    command: "npx",
    args: ["-y", "pinnables@1.2.3"],
    env: { PINNABLES_AGENT: "cursor", PINNABLES_PROJECT_DIR: "${workspaceFolder}" },
  });
  assert.deepEqual(
    term.calls.map((call) => call.line),
    ["npx -y pinnables@1.2.3 --version"],
  );
});

test("Cursor: a .cursor/mcp.json that isn't valid JSON is left alone", async () => {
  const brokenApp = join(root, "broken-app");
  await mkdir(join(brokenApp, ".cursor"), { recursive: true });
  await writeFile(join(brokenApp, "package.json"), "{}\n");
  await writeFile(join(brokenApp, ".cursor", "mcp.json"), "{ not json");
  const term = fakeTerminal(brokenApp);
  assert.equal(setup(["cursor"], term.io), 1);
  assert.equal(await readFile(join(brokenApp, ".cursor", "mcp.json"), "utf8"), "{ not json");
});

test("the command line prints its version, which the warm-up above relies on", () => {
  const cli = spawnSync(
    process.execPath,
    ["--import", createRequire(import.meta.url).resolve("tsx"), resolve("packages/mcp-server/src/cli.ts"), "--version"],
    { encoding: "utf8" },
  );
  assert.equal(cli.status, 0, cli.stderr);
  assert.match(cli.stdout.trim(), /^\d+\.\d+\.\d+$/);
});
