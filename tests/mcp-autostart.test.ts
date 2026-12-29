import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, before, test } from "node:test";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

/*
 * Setup is one command because the agent starts Pinnables: opening the agent
 * in an app starts the MCP server, which starts the local service the
 * extension talks to, and closing the agent stops both.
 */

let root = "";

before(async () => {
  root = await mkdtemp(join(tmpdir(), "pinnables-autostart-"));
});

after(async () => {
  if (root) await rm(root, { recursive: true, force: true });
});

async function freePort(): Promise<number> {
  return new Promise((done, fail) => {
    const probe = createServer();
    probe.once("error", fail);
    probe.listen(0, "127.0.0.1", () => {
      const { port } = probe.address() as { port: number };
      probe.close(() => done(port));
    });
  });
}

type Health = { ok: boolean; agent: { cwd: string; kind: string } };

async function health(port: number): Promise<Health | null> {
  try {
    const res = await fetch(`http://127.0.0.1:${port}/health`, { signal: AbortSignal.timeout(1000) });
    return res.ok ? ((await res.json()) as Health) : null;
  } catch {
    return null;
  }
}

async function until<T>(check: () => Promise<T | null>, ms: number): Promise<T | null> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const value = await check();
    if (value) return value;
    await new Promise((done) => setTimeout(done, 150));
  }
  return null;
}

async function gone(port: number, ms: number): Promise<boolean> {
  return (await until(async () => ((await health(port)) ? null : true), ms)) === true;
}

async function makeApp(name: string, withPackageJson = true): Promise<string> {
  const dir = join(root, name);
  await mkdir(dir, { recursive: true });
  if (withPackageJson) await writeFile(join(dir, "package.json"), "{}\n");
  return realpath(dir);
}

/** An agent opened in `project`: its MCP client, on a server it started there. */
async function openAgent(project: string, port: number, clientName = "claude-code") {
  const home = join(root, "home");
  await mkdir(home, { recursive: true });
  const env: Record<string, string> = {};
  /* The runner's tsconfig path is relative to the repo, which `project` is not. */
  for (const [key, value] of Object.entries({ ...process.env, TSX_TSCONFIG_PATH: undefined })) {
    if (value !== undefined) env[key] = value;
  }
  for (const key of ["PINNABLES_PROJECT_DIR", "PINNABLES_AGENT", "PINNABLES_AUTOSTART"]) delete env[key];
  Object.assign(env, {
    PINNABLES_HOME: home,
    PINNABLES_PORT: String(port),
    /* The Claude service warms Claude Code as it starts. Nothing to start
       here, so this test never reaches the real CLI. */
    PINNABLES_CLAUDE_PATH: join(home, "claude-not-installed"),
    CURSOR_API_KEY: "",
  });
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [
      "--import",
      createRequire(import.meta.url).resolve("tsx"),
      resolve("packages/mcp-server/src/index.ts"),
    ],
    cwd: project,
    env,
    stderr: "pipe",
  });
  let log = "";
  transport.stderr?.on("data", (chunk) => {
    log += String(chunk);
  });
  const client = new Client({ name: clientName, version: "1.0.0" });
  await client.connect(transport);
  return { client, transport, log: () => log };
}

test("opening the agent in an app starts the service there, and closing it stops the service", async () => {
  const project = await makeApp("app");
  const port = await freePort();
  const agent = await openAgent(project, port);
  try {
    const up = await until(() => health(port), 20_000);
    assert.ok(up, `the service should answer.\n${agent.log()}`);
    assert.equal(up.agent.cwd, project);
    /* Setup did not say which agent, so the one that opened it edits. */
    assert.equal(up.agent.kind, "claude");

    /* The service logs as it starts. None of it may reach stdout, where the
       agent reads MCP messages, or this call would fail. */
    const { tools } = await agent.client.listTools();
    assert.equal(tools.length, 4);
  } finally {
    await agent.client.close();
  }
  assert.ok(await gone(port, 8_000), "the service should stop with the agent");
});

test("the service stops even when the agent's server is killed outright", async () => {
  const project = await makeApp("killed");
  const port = await freePort();
  const agent = await openAgent(project, port);
  try {
    assert.ok(await until(() => health(port), 20_000), `the service should answer.\n${agent.log()}`);
    const pid = agent.transport.pid;
    assert.ok(pid);
    process.kill(pid, "SIGKILL");
    assert.ok(await gone(port, 8_000), "the service should notice and stop");
  } finally {
    await agent.client.close().catch(() => {});
  }
});

test("a folder that isn't an app gets no service, says why, and the tools still work", async () => {
  const project = await makeApp("loose", false);
  const port = await freePort();
  const agent = await openAgent(project, port);
  try {
    const said = await until(
      async () => (agent.log().includes("doesn't look like an app") ? true : null),
      10_000,
    );
    assert.ok(said, agent.log());
    assert.equal(await health(port), null);
    const { tools } = await agent.client.listTools();
    assert.equal(tools.length, 4);
  } finally {
    await agent.client.close();
  }
});

test("a second agent in the same app shares the service, and keeps it up once the first closes", async () => {
  const project = await makeApp("shared");
  const port = await freePort();
  const first = await openAgent(project, port);
  let second: Awaited<ReturnType<typeof openAgent>> | null = null;
  try {
    assert.ok(await until(() => health(port), 20_000), `the service should answer.\n${first.log()}`);
    second = await openAgent(project, port);
    const said = await until(
      async () => (second?.log().includes("already running for this folder") ? true : null),
      10_000,
    );
    assert.ok(said, second.log());

    /* The service belonged to the first agent and stops with it. The second
       is still open, so it starts its own. */
    await first.client.close();
    const tookOver = await until(
      async () => (second?.log().includes("starting the local service") ? health(port) : null),
      20_000,
    );
    assert.ok(tookOver, second.log());
    assert.equal(tookOver.agent.cwd, project);
  } finally {
    await first.client.close().catch(() => {});
    await second?.client.close();
  }
  assert.ok(await gone(port, 8_000), "the service should stop with the last agent");
});
