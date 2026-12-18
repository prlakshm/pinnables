import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, test } from "node:test";
import {
  buildOptions,
  closeClaudeWarm,
  prewarmClaude,
  sendToClaude,
  statusFromClaude,
  replaceClaudeSdk,
  type ClaudeSdk,
} from "../packages/service/src/agents/claude.ts";
import { closeWarmAgents, prewarmAgent } from "../packages/service/src/agents/index.ts";

/* The SDK's Options, without importing a package only the service resolves. */
type Options = ReturnType<typeof buildOptions>;

/*
 * Pre-starting the Claude Code process before a Send measured about a second
 * off every Send. These pin the rules that make that safe: a warm process is
 * only ever used with exactly the options the Send would have used, and a Send
 * never fails or waits longer because one exists.
 *
 * Nothing here calls Claude. The SDK is replaced with a fake that records what
 * it was asked to start and plays back a scripted run.
 */

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (err: unknown) => void;
}

function deferred<T = void>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (err: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

interface RunScript {
  sessionId?: string;
  /** Held open until this settles, so a test can observe a Send in flight. */
  hold?: Promise<void>;
  /** The process is gone: the stream fails before saying anything. */
  dead?: boolean;
}

async function* scriptedRun(script: RunScript): AsyncGenerator<Record<string, unknown>> {
  if (script.dead) throw new Error("ProcessTransport is not ready for writing");
  const session_id = script.sessionId ?? "session-1";
  yield { type: "system", subtype: "init", session_id };
  yield { type: "assistant", session_id, message: { content: [] } };
  if (script.hold) await script.hold;
  yield { type: "result", subtype: "success", is_error: false, session_id };
}

interface FakeSdk {
  sdk: ClaudeSdk;
  /** Options each warm-up was started with, in order. */
  warmups: Options[];
  /** Warm-ups that finished starting. */
  ready: number;
  /** Prompts sent through a warm process. */
  warmPrompts: string[];
  /** Cold `query()` calls. */
  cold: { prompt: string; options: Options }[];
  /** How many warm processes were closed without being used. */
  closed: number;
  /** What the next warm-up does. Default: ready at once. */
  nextWarmup: () => Promise<void>;
  /** How the next warm process's run behaves. */
  warmRun: RunScript;
  coldRun: RunScript;
}

function fakeSdk(): FakeSdk {
  const fake: FakeSdk = {
    warmups: [],
    ready: 0,
    warmPrompts: [],
    cold: [],
    closed: 0,
    nextWarmup: async () => {},
    warmRun: {},
    coldRun: {},
    sdk: undefined as unknown as ClaudeSdk,
  };
  fake.sdk = {
    startup: (async (params?: { options?: Options }) => {
      fake.warmups.push(params?.options ?? {});
      await fake.nextWarmup();
      fake.ready += 1;
      let used = false;
      return {
        query(prompt: string) {
          if (used) throw new Error("WarmQuery.query() can only be called once");
          used = true;
          fake.warmPrompts.push(prompt);
          return Object.assign(scriptedRun(fake.warmRun), { close() {} });
        },
        close() {
          if (used) return;
          used = true;
          fake.closed += 1;
        },
        async [Symbol.asyncDispose]() {},
      };
    }) as unknown as ClaudeSdk["startup"],
    query: ((params: { prompt: string; options?: Options }) => {
      fake.cold.push({ prompt: params.prompt, options: params.options ?? {} });
      return scriptedRun(fake.coldRun);
    }) as unknown as ClaudeSdk["query"],
  };
  return fake;
}

async function waitFor(check: () => boolean, ms = 2000): Promise<void> {
  const started = Date.now();
  while (!check()) {
    if (Date.now() - started > ms) throw new Error("timed out waiting for condition");
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

async function settle(agentId: string, runId: string) {
  for (;;) {
    const status = await statusFromClaude(agentId, runId);
    if (status.state === "done" || status.state === "failed") return status;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

const ENV_KEYS = [
  "PINNABLES_AGENT",
  "PINNABLES_HOME",
  "PINNABLES_PROJECT_DIR",
  "PINNABLES_MODEL",
  "PINNABLES_CLAUDE_MODEL",
  "PINNABLES_CLAUDE_SESSION_ID",
  "PINNABLES_CLAUDE_PATH",
] as const;
const savedEnv = new Map<string, string | undefined>();
let fake: FakeSdk;
let restoreSdk: () => void;

beforeEach(() => {
  for (const key of ENV_KEYS) savedEnv.set(key, process.env[key]);
  for (const key of ENV_KEYS) delete process.env[key];
  process.env.PINNABLES_AGENT = "claude";
  process.env.PINNABLES_HOME = mkdtempSync(join(tmpdir(), "pinnables-warm-home-"));
  process.env.PINNABLES_PROJECT_DIR = mkdtempSync(join(tmpdir(), "pinnables-warm-app-"));
  fake = fakeSdk();
  restoreSdk = replaceClaudeSdk(fake.sdk);
});

afterEach(async () => {
  /* Let a post-Send warm-up land on this test's fake before it is swapped. */
  await new Promise((resolve) => setTimeout(resolve, 50));
  closeClaudeWarm();
  restoreSdk();
  for (const [key, value] of savedEnv) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

test("a Send runs on the pre-warmed process when its options match", async () => {
  await prewarmClaude();
  assert.equal(fake.warmups.length, 1);
  assert.deepEqual(fake.warmups[0], buildOptions(null));

  const sent = await sendToClaude({ text: "make the card #fafaf9" });
  const status = await settle(sent.agentId, sent.runId);

  assert.equal(status.state, "done");
  assert.deepEqual(fake.warmPrompts, ["make the card #fafaf9"]);
  assert.equal(fake.cold.length, 0);
});

test("a Send waits for a warm-up still in progress instead of starting cold", async () => {
  const ready = deferred();
  fake.nextWarmup = () => ready.promise;
  void prewarmClaude();
  await waitFor(() => fake.warmups.length === 1);

  const sent = await sendToClaude({ text: "make the card #fafaf9" });
  ready.resolve();
  const status = await settle(sent.agentId, sent.runId);

  assert.equal(status.state, "done");
  assert.equal(fake.warmPrompts.length, 1);
  assert.equal(fake.cold.length, 0);
});

test("a warm-up in progress never holds up the Send's reply to the panel", async () => {
  const ready = deferred();
  fake.nextWarmup = () => ready.promise;
  void prewarmClaude();
  await waitFor(() => fake.warmups.length === 1);

  const sent = await Promise.race([
    sendToClaude({ text: "make the card #fafaf9" }),
    new Promise<null>((resolve) => setTimeout(() => resolve(null), 500)),
  ]);
  assert.ok(sent, "sendToClaude should answer before the warm-up finishes");
  ready.resolve();
  await settle(sent.agentId, sent.runId);
});

test("a Send whose options changed closes the warm process and runs cold", async () => {
  process.env.PINNABLES_MODEL = "claude-opus-5";
  await prewarmClaude();
  process.env.PINNABLES_MODEL = "claude-haiku-5-5";

  const sent = await sendToClaude({ text: "make the card #fafaf9" });
  const status = await settle(sent.agentId, sent.runId);

  assert.equal(status.state, "done");
  assert.equal(fake.closed, 1);
  assert.equal(fake.warmPrompts.length, 0);
  assert.equal(fake.cold.length, 1);
  assert.equal(fake.cold[0].options.model, "claude-haiku-5-5");
  assert.deepEqual(fake.cold[0].options, buildOptions(null));
});

test("a failed warm-up falls back to a cold Send without failing it", async () => {
  fake.nextWarmup = async () => {
    throw new Error("Subprocess initialization did not complete");
  };
  await prewarmClaude();
  assert.equal(fake.warmups.length, 1);

  const sent = await sendToClaude({ text: "make the card #fafaf9" });
  const status = await settle(sent.agentId, sent.runId);

  assert.equal(status.state, "done");
  assert.equal(fake.cold.length, 1);
  assert.equal(fake.cold[0].prompt, "make the card #fafaf9");
});

test("a warm process that died while idle falls back to a cold Send", async () => {
  fake.warmRun = { dead: true };
  await prewarmClaude();

  const sent = await sendToClaude({ text: "make the card #fafaf9" });
  const status = await settle(sent.agentId, sent.runId);

  assert.equal(status.state, "done");
  assert.equal(fake.warmPrompts.length, 1);
  assert.equal(fake.cold.length, 1);
  assert.equal(fake.cold[0].prompt, "make the card #fafaf9");
});

test("after a Send finishes, the follow-up on its session is warmed", async () => {
  fake.coldRun = { sessionId: "session-abc" };
  const sent = await sendToClaude({ text: "make the card #fafaf9" });
  await settle(sent.agentId, sent.runId);

  await waitFor(() => fake.warmups.length === 1);
  assert.equal(fake.warmups[0].resume, "session-abc");
  assert.deepEqual(fake.warmups[0], buildOptions("session-abc"));

  fake.warmRun = { sessionId: "session-abc" };
  const next = await sendToClaude({ text: "now #f5f5f4" });
  assert.equal(next.mode, "follow-up");
  await settle(next.agentId, next.runId);
  assert.deepEqual(fake.warmPrompts, ["now #f5f5f4"]);
  assert.equal(fake.cold.length, 1);
});

test("nothing is warmed while a Send is in flight, so a resumed process never misses its last turn", async () => {
  const hold = deferred();
  fake.coldRun = { sessionId: "session-abc", hold: hold.promise };
  const sent = await sendToClaude({ text: "make the card #fafaf9" });

  await prewarmClaude();
  assert.equal(fake.warmups.length, 0);

  hold.resolve();
  await settle(sent.agentId, sent.runId);
  await waitFor(() => fake.warmups.length === 1);
  assert.equal(fake.warmups[0].resume, "session-abc");
});

test("warming again after a settings change replaces the stale process", async () => {
  process.env.PINNABLES_MODEL = "claude-opus-5";
  await prewarmClaude();
  await prewarmClaude();
  assert.equal(fake.warmups.length, 1, "same options keep the process already warm");

  process.env.PINNABLES_MODEL = "claude-haiku-5-5";
  await prewarmClaude();
  assert.equal(fake.closed, 1);
  assert.equal(fake.warmups.length, 2);
  assert.equal(fake.warmups[1].model, "claude-haiku-5-5");
});

test("no Claude process is warmed when the agent is not Claude", async () => {
  for (const agent of ["codex", "cursor"]) {
    process.env.PINNABLES_AGENT = agent;
    prewarmAgent();
    await prewarmClaude();
  }
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(fake.warmups.length, 0);

  process.env.PINNABLES_AGENT = "claude";
  prewarmAgent();
  await waitFor(() => fake.warmups.length === 1);
});

test("switching the agent away from Claude closes its warm process", async () => {
  await prewarmClaude();
  await waitFor(() => fake.ready === 1);
  process.env.PINNABLES_AGENT = "codex";
  prewarmAgent();
  assert.equal(fake.closed, 1);
});

test("shutdown closes the warm process, even one still starting", async () => {
  await prewarmClaude();
  await waitFor(() => fake.ready === 1);
  /* Synchronous: a shutdown handler exits right after, with no later tick. */
  closeWarmAgents();
  assert.equal(fake.closed, 1);

  const ready = deferred();
  fake.nextWarmup = () => ready.promise;
  void prewarmClaude();
  await waitFor(() => fake.warmups.length === 2);
  closeWarmAgents();
  ready.resolve();
  await waitFor(() => fake.closed === 2);
});

/* ------------------------------------------------------------ the service */

/**
 * A stand-in for the Claude Code CLI: logs that it started, never finishes
 * the handshake, and ignores stdin closing, so the only way it ends is being
 * told to. If the service exits without closing it, it outlives the service.
 */
const FAKE_CLAUDE = `
import { appendFileSync } from "node:fs";
const log = process.env.FAKE_CLAUDE_LOG;
appendFileSync(log, "started " + process.pid + "\\n");
process.on("SIGTERM", () => {
  appendFileSync(log, "exited\\n");
  process.exit(0);
});
process.stdin.on("data", () => {});
setInterval(() => {}, 1000);
`;

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port = typeof address === "object" && address ? address.port : 0;
      server.close(() => resolve(port));
    });
  });
}

function startService(agent: string, dir: string, port: number): ChildProcess {
  const fakeClaude = join(dir, "fake-claude.mjs");
  writeFileSync(fakeClaude, FAKE_CLAUDE);
  return spawn(process.execPath, ["--import", "tsx", "packages/service/src/index.ts"], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      PINNABLES_AGENT: agent,
      PINNABLES_HOME: join(dir, "home"),
      PINNABLES_PROJECT_DIR: dir,
      PINNABLES_PORT: String(port),
      PINNABLES_CLAUDE_PATH: fakeClaude,
      FAKE_CLAUDE_LOG: join(dir, "claude.log"),
      CURSOR_API_KEY: "",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
}

function waitForListening(child: ChildProcess, ms = 8000): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("service did not start")), ms);
    const onData = (buf: Buffer) => {
      if (buf.toString().includes("pinnables service on")) {
        clearTimeout(timer);
        resolve();
      }
    };
    child.stdout?.on("data", onData);
    child.stderr?.on("data", onData);
  });
}

function claudeLog(dir: string): string {
  const path = join(dir, "claude.log");
  return existsSync(path) ? readFileSync(path, "utf8") : "";
}

function killFakeClaude(dir: string): void {
  for (const match of claudeLog(dir).matchAll(/started (\d+)/g)) {
    try {
      process.kill(Number(match[1]), "SIGKILL");
    } catch {
      /* already gone */
    }
  }
}

test("a service started with Claude warms it at once and closes it on shutdown", async () => {
  const dir = mkdtempSync(join(tmpdir(), "pinnables-warm-service-"));
  const child = startService("claude", dir, await freePort());
  try {
    await waitForListening(child);
    await waitFor(() => claudeLog(dir).includes("started"), 8000);

    const exited = new Promise((resolve) => child.once("exit", resolve));
    child.kill("SIGTERM");
    await exited;
    await waitFor(() => claudeLog(dir).includes("exited"), 4000);
  } finally {
    child.kill("SIGKILL");
    killFakeClaude(dir);
  }
});

test("a service started with another agent never starts Claude", async () => {
  const dir = mkdtempSync(join(tmpdir(), "pinnables-warm-service-"));
  const child = startService("codex", dir, await freePort());
  try {
    await waitForListening(child);
    await new Promise((resolve) => setTimeout(resolve, 1500));
    assert.equal(claudeLog(dir), "");
  } finally {
    child.kill("SIGKILL");
    killFakeClaude(dir);
  }
});
