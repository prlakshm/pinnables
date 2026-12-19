import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";

import { pathToFileURL } from "node:url";

import {
  agentForClient,
  planServiceLaunch,
  serviceEntryFor,
} from "../packages/mcp-server/src/launcher.ts";

/*
 * When an agent starts the MCP server, the MCP server starts the local
 * service, so nobody has to run it in a second terminal. The agent might have
 * been opened anywhere, though, and the service runs an agent that edits
 * files. So it only starts for a folder that is plainly a project, or one the
 * user named.
 */

let root = "";
let home = "";
let app = "";
let repo = "";
let loose = "";

before(async () => {
  root = await mkdtemp(join(tmpdir(), "pinnables-launcher-"));
  home = join(root, "home");
  app = join(root, "app");
  repo = join(root, "repo");
  loose = join(root, "loose");
  await mkdir(home, { recursive: true });
  await mkdir(app, { recursive: true });
  await writeFile(join(app, "package.json"), "{}\n");
  await mkdir(join(repo, ".git"), { recursive: true });
  await mkdir(loose, { recursive: true });
});

after(async () => {
  if (root) await rm(root, { recursive: true, force: true });
});

test("starts for a folder with a package.json, and tells the service which folder", () => {
  const plan = planServiceLaunch({ env: {}, projectDir: app, home });
  assert.equal(plan.start, true);
  if (!plan.start) return;
  assert.equal(plan.projectDir, app);
  assert.equal(plan.env.PINNABLES_PROJECT_DIR, app);
});

test("starts for a git repo", () => {
  const plan = planServiceLaunch({ env: {}, projectDir: repo, home });
  assert.equal(plan.start, true);
});

test("does not start for a folder that is neither", () => {
  const plan = planServiceLaunch({ env: {}, projectDir: loose, home });
  assert.equal(plan.start, false);
  if (plan.start) return;
  assert.match(plan.reason, /PINNABLES_PROJECT_DIR/);
});

test("does not start in the home folder, even when it is a git repo", async () => {
  await mkdir(join(home, ".git"), { recursive: true });
  const plan = planServiceLaunch({ env: {}, projectDir: home, home });
  assert.equal(plan.start, false);
});

test("does not start at the filesystem root", () => {
  const plan = planServiceLaunch({ env: {}, projectDir: "/", home });
  assert.equal(plan.start, false);
});

test("a folder the user named wins, without the project checks", () => {
  const plan = planServiceLaunch({
    env: { PINNABLES_PROJECT_DIR: loose },
    projectDir: loose,
    home,
  });
  assert.equal(plan.start, true);
});

test("naming the home folder does not get around the home check", () => {
  /* Cursor's ${workspaceFolder} is the folder that holds .cursor/mcp.json, so
     in the global ~/.cursor/mcp.json it would name the home folder. */
  const plan = planServiceLaunch({ env: { PINNABLES_PROJECT_DIR: home }, projectDir: home, home });
  assert.equal(plan.start, false);
});

test("a named folder that does not exist is refused, not created", () => {
  /* Cursor fills in ${workspaceFolder}; if it ever passes the text through
     unfilled, the service must not go looking for a folder by that name. */
  const plan = planServiceLaunch({
    env: { PINNABLES_PROJECT_DIR: "${workspaceFolder}" },
    projectDir: "${workspaceFolder}",
    home,
  });
  assert.equal(plan.start, false);
  if (plan.start) return;
  assert.match(plan.reason, /\$\{workspaceFolder\}/);
});

test("PINNABLES_AUTOSTART=0 leaves the service to the user", () => {
  const plan = planServiceLaunch({ env: { PINNABLES_AUTOSTART: "0" }, projectDir: app, home });
  assert.equal(plan.start, false);
});

test("the service's agent does not inherit the parent Claude Code session", () => {
  /* A Claude Code that sees CLAUDECODE refuses to start nested, and the
     session ids would tie the service's agent to the session that started it. */
  const plan = planServiceLaunch({
    env: {
      PATH: "/usr/bin",
      ANTHROPIC_BASE_URL: "https://gateway.example",
      CLAUDE_CODE_USE_BEDROCK: "1",
      CLAUDECODE: "1",
      CLAUDE_PID: "123",
      CLAUDE_CODE_ENTRYPOINT: "cli",
      CLAUDE_CODE_SESSION_ID: "abc",
      CLAUDE_CODE_SSE_PORT: "5555",
    },
    projectDir: app,
    home,
  });
  assert.equal(plan.start, true);
  if (!plan.start) return;
  for (const name of ["CLAUDECODE", "CLAUDE_PID", "CLAUDE_CODE_ENTRYPOINT", "CLAUDE_CODE_SESSION_ID", "CLAUDE_CODE_SSE_PORT"]) {
    assert.equal(plan.env[name], undefined, name);
  }
  /* The user's own settings stay: they choose how their agent signs in. */
  assert.equal(plan.env.PATH, "/usr/bin");
  assert.equal(plan.env.ANTHROPIC_BASE_URL, "https://gateway.example");
  assert.equal(plan.env.CLAUDE_CODE_USE_BEDROCK, "1");
});

test("the agent that started the server makes the edits when setup did not say", () => {
  /* Matched loosely: these are the names each agent gives itself in the MCP
     handshake, and a version suffix or rename should not drop back to Cursor. */
  assert.equal(agentForClient("claude-code"), "claude");
  assert.equal(agentForClient("codex-mcp-client"), "codex");
  assert.equal(agentForClient("cursor-vscode"), "cursor");
  assert.equal(agentForClient("mcp-inspector"), null);
  assert.equal(agentForClient(undefined), null);
});

test("finds the service bundled next to the published server", async () => {
  const dist = join(root, "bundle", "dist");
  await mkdir(dist, { recursive: true });
  await writeFile(join(dist, "cli.js"), "");
  await writeFile(join(dist, "service.js"), "");
  assert.equal(serviceEntryFor(pathToFileURL(join(dist, "cli.js")).href), join(dist, "service.js"));
});

test("says so when the service is nowhere to be found", async () => {
  const lonely = join(root, "lonely");
  await mkdir(lonely, { recursive: true });
  await writeFile(join(lonely, "cli.js"), "");
  assert.equal(serviceEntryFor(pathToFileURL(join(lonely, "cli.js")).href), null);
});
