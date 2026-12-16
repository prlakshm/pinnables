import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { createServer, request, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";

/*
 * Who may call the local service. Any web page can reach 127.0.0.1 too, and a
 * text/plain POST needs no CORS preflight, so headers alone never kept a page
 * from starting a Send with words it chose. Browsers stamp a page's request
 * with an Origin the page cannot forge ("null" when the page is opaque). The
 * extension's worker speaks from chrome-extension://<id>, and local tools
 * (curl, scripts, these tests) send no Origin at all; those are the callers.
 *
 * The service runs against a stand-in Cursor API, so a Send that slips through
 * lands on a counter here instead of a real agent, and against temp folders,
 * so nothing it writes can land anywhere else.
 */

const EXTENSION = "chrome-extension://abcdefghijklmnopabcdefghijklmnop";
const PAGE = "https://some-site.example";

let root = "";
let home = "";
let base = "";
let port = 0;
let project = "";
let cursorBase = "";
let service: ChildProcess | null = null;
let cursor: Server | null = null;
/** Every POST the stand-in Cursor API takes is a Send reaching an agent. */
let sends = 0;

async function freePort(): Promise<number> {
  const probe = createServer();
  await new Promise<void>((resolve) => probe.listen(0, "127.0.0.1", resolve));
  const { port } = probe.address() as AddressInfo;
  await new Promise<void>((resolve) => probe.close(() => resolve()));
  return port;
}

function boardWithId(id: string) {
  const now = new Date().toISOString();
  return {
    id,
    schemaVersion: 1,
    projectId: "local",
    title: "Origin test",
    globalInstruction: "",
    status: "draft",
    generatedAt: null,
    createdAt: now,
    updatedAt: now,
    pins: [
      {
        id: "pin-1",
        schemaVersion: 1,
        boardId: id,
        order: 1,
        groupId: null,
        url: "http://localhost:5173/",
        route: "/",
        viewport: { width: 1280, height: 800 },
        screenshotPath: "pins/pin-1.png",
        thumbnailPath: "pins/pin-1.thumb.webp",
        selector: ".title",
        domPath: "body > .title",
        outerHtml: '<h1 class="title">Hello</h1>',
        classList: ["title"],
        elementText: "Hello",
        componentName: "Title",
        sourceFile: "src/Title.tsx:1",
        computedStyles: { color: "rgb(0, 0, 0)" },
        styleEdits: {},
        annotation: "",
        captureState: "default",
        status: "todo",
        createdAt: now,
        updatedAt: now,
        name: null,
        kind: "element",
        drawings: [],
        liveSends: [],
      },
    ],
    relationships: [],
  };
}

function message(text: string, boardId = "board-origin") {
  return { text, board: boardWithId(boardId), pinIds: ["pin-1"], screenshots: {} };
}

/** Live messages the service wrote whose instruction carries this text. */
async function liveMessagesSaying(text: string): Promise<string[]> {
  const live = join(home, "live");
  if (!existsSync(live)) return [];
  const found: string[] = [];
  for (const id of await readdir(live)) {
    const path = join(live, id, "message.md");
    if (existsSync(path) && (await readFile(path, "utf8")).includes(text)) found.push(id);
  }
  return found;
}

before(async () => {
  root = await mkdtemp(join(tmpdir(), "pinnables-origin-"));
  home = join(root, "home");
  project = join(root, "project");
  await mkdir(project);

  cursor = createServer((req, res) => {
    if (req.method === "POST") sends += 1;
    req.resume();
    req.on("end", () => {
      res.setHeader("content-type", "application/json");
      if (req.method === "POST" && req.url === "/v1/agents") {
        res.end(
          JSON.stringify({
            agent: { id: "bc-origin", url: "https://cursor.com/agents/bc-origin", status: "ACTIVE" },
            run: { id: "run-1", agentId: "bc-origin", status: "RUNNING" },
          }),
        );
        return;
      }
      if (req.method === "POST") {
        res.end(JSON.stringify({ id: `run-${sends}`, agentId: "bc-origin", status: "RUNNING" }));
        return;
      }
      if (req.url?.includes("/runs/")) {
        res.end(JSON.stringify({ id: "run-1", agentId: "bc-origin", status: "FINISHED" }));
        return;
      }
      res.end(JSON.stringify({ id: "bc-origin", status: "ACTIVE", latestRunId: "run-1" }));
    });
  });
  await new Promise<void>((resolve) => cursor!.listen(0, "127.0.0.1", resolve));
  const cursorPort = (cursor.address() as AddressInfo).port;

  port = await freePort();
  base = `http://127.0.0.1:${port}`;
  cursorBase = `http://127.0.0.1:${cursorPort}`;
  await startService();
});

/** Starts the service on `port` against `home`, as a restart would. */
async function startService(): Promise<void> {
  service = spawn(process.execPath, ["--import", "tsx", "packages/service/src/index.ts"], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      PINNABLES_HOME: home,
      PINNABLES_PROJECT_DIR: project,
      PINNABLES_PORT: String(port),
      PINNABLES_AGENT: "cursor",
      PINNABLES_CURSOR_RUNTIME: "cloud",
      CURSOR_API_KEY: "test-key",
      CURSOR_API_BASE: cursorBase,
      PINNABLES_CURSOR_AGENT_ID: "",
      /* Never let a failed send fall back to spawning a real CLI agent. */
      PINNABLES_AGENT_FALLBACK_LOCAL: "",
      PINNABLES_CURSOR_FALLBACK_LOCAL: "",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  const ready = await new Promise<boolean>((resolve) => {
    const timer = setTimeout(() => resolve(false), 15_000);
    const onData = (buf: Buffer) => {
      if (buf.toString().includes("pinnables service on")) {
        clearTimeout(timer);
        resolve(true);
      }
    };
    service!.stdout?.on("data", onData);
    service!.stderr?.on("data", onData);
  });
  assert.equal(ready, true, "service should start");
}

after(async () => {
  service?.kill("SIGTERM");
  cursor?.close();
  if (root) await rm(root, { recursive: true, force: true });
});

/* ------------------------------------------------- the callers that must stay */

test("the extension's chrome-extension:// origin still gets through: preflight, health, materialize, Send", async () => {
  const preflight = await fetch(`${base}/messages`, {
    method: "OPTIONS",
    headers: {
      origin: EXTENSION,
      "access-control-request-method": "POST",
      "access-control-request-headers": "content-type",
    },
  });
  assert.equal(preflight.status, 204);
  assert.ok(
    ["*", EXTENSION].includes(preflight.headers.get("access-control-allow-origin") ?? ""),
    "the extension's preflight must be granted",
  );
  assert.match(preflight.headers.get("access-control-allow-headers") ?? "", /content-type/);
  assert.match(preflight.headers.get("access-control-allow-methods") ?? "", /POST/);

  const health = await fetch(`${base}/health`, { headers: { origin: EXTENSION } });
  assert.equal(health.status, 200);
  assert.ok(health.headers.get("access-control-allow-origin"), "the extension must be able to read it");
  assert.equal(((await health.json()) as { ok: boolean }).ok, true);

  const materialized = await fetch(`${base}/boards/board-extension/materialize`, {
    method: "POST",
    headers: { origin: EXTENSION, "content-type": "application/json" },
    body: JSON.stringify({ board: boardWithId("board-extension"), screenshots: {} }),
  });
  assert.equal(materialized.status, 200);
  assert.ok(existsSync(join(home, "boards", "board-extension", "board.json")));

  const before = sends;
  const sent = await fetch(`${base}/messages`, {
    method: "POST",
    headers: { origin: EXTENSION, "content-type": "application/json" },
    body: JSON.stringify(message("from the extension")),
  });
  assert.equal(sent.status, 200, await sent.clone().text());
  assert.equal(sends, before + 1, "the extension's Send must reach the agent");
});

test("local tools that send no Origin, like curl and these tests, still get through", async () => {
  const health = await fetch(`${base}/health`);
  assert.equal(health.status, 200);

  const materialized = await fetch(`${base}/boards/board-local-tool/materialize`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ board: boardWithId("board-local-tool"), screenshots: {} }),
  });
  assert.equal(materialized.status, 200);
});

/* --------------------------------------------------- the callers that must not */

test("a web page cannot start a Send, even with a text/plain body that skips the preflight", async () => {
  const before = sends;
  const res = await fetch(`${base}/messages`, {
    method: "POST",
    headers: { origin: PAGE, "content-type": "text/plain" },
    body: JSON.stringify(message("from a web page")),
  });
  assert.equal(res.status, 403);
  assert.equal(
    res.headers.get("access-control-allow-origin"),
    null,
    "a refused page gets no CORS grant, so it cannot even read the refusal",
  );
  assert.equal(sends, before, "no agent may be asked to do anything");
  assert.deepEqual(await liveMessagesSaying("from a web page"), [], "nothing is written for it");
});

test("a page with an opaque origin (Origin: null) is refused too", async () => {
  const res = await fetch(`${base}/boards/board-opaque/materialize`, {
    method: "POST",
    headers: { origin: "null", "content-type": "text/plain" },
    body: JSON.stringify({ board: boardWithId("board-opaque"), screenshots: {} }),
  });
  assert.equal(res.status, 403);
  assert.equal(existsSync(join(home, "boards", "board-opaque")), false);
});

test("a web page's preflight is refused, so the browser never sends the real request", async () => {
  const res = await fetch(`${base}/messages`, {
    method: "OPTIONS",
    headers: {
      origin: PAGE,
      "access-control-request-method": "POST",
      "access-control-request-headers": "content-type",
    },
  });
  assert.equal(res.status, 403);
  assert.equal(res.headers.get("access-control-allow-origin"), null);
});

test("every route refuses a web page before it runs", async () => {
  const routes: Array<[string, string]> = [
    ["GET", "/health"],
    ["POST", "/messages"],
    ["GET", "/messages/msg-anything"],
    ["POST", "/versions/msg-anything/snapshot"],
    ["POST", "/versions/msg-anything/restore"],
    ["GET", "/versions/board-anything"],
    ["POST", "/boards/board-anything/materialize"],
    ["POST", "/boards/board-anything/push"],
  ];
  for (const [method, path] of routes) {
    const res = await fetch(`${base}${path}`, {
      method,
      headers: { origin: PAGE, ...(method === "POST" ? { "content-type": "text/plain" } : {}) },
      ...(method === "POST" ? { body: "{}" } : {}),
    });
    assert.equal(res.status, 403, `${method} ${path} must refuse a web page`);
  }
});

/* ------------------------------------------------------------ DNS rebinding */

/** A GET sent to the service with whatever Host header it is given. */
function getWithHost(path: string, host: string): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const req = request({ host: "127.0.0.1", port, path, headers: { host } }, (res) => {
      let body = "";
      res.setEncoding("utf8");
      res.on("data", (chunk: string) => (body += chunk));
      res.on("end", () => resolve({ status: res.statusCode ?? 0, body }));
    });
    req.on("error", reject);
    req.end();
  });
}

test("a page that rebinds its own name to 127.0.0.1 is refused: the Host must be the service's own", async () => {
  /* Same-origin to the page, so the browser sends no Origin, only its Host. */
  for (const host of [`evil.example:${port}`, "evil.example", `127.0.0.1:${port + 1}`, "127.0.0.1"]) {
    const res = await getWithHost("/health", host);
    assert.equal(res.status, 403, `Host ${host} must be refused`);
    assert.equal(res.body.includes(home), false, "nothing about the machine is served");
  }
});

test("the service's own names still get through: 127.0.0.1, localhost and [::1] on its port", async () => {
  for (const host of [`127.0.0.1:${port}`, `localhost:${port}`, `[::1]:${port}`]) {
    const res = await getWithHost("/health", host);
    assert.equal(res.status, 200, `Host ${host} must be served`);
  }
});

/* ------------------------------------------------ one extension, not any */

const OTHER_EXTENSION = "chrome-extension://zyxwvutsrqponmlkzyxwvutsrqponmlk";

test("the first extension to call is remembered, and every other extension is refused", async () => {
  /* The first test's extension was the first to call this home's service. */
  const first = await fetch(`${base}/health`, { headers: { origin: EXTENSION } });
  assert.equal(first.status, 200);
  const remembered = JSON.parse(await readFile(join(home, "extension.json"), "utf8")) as { origin: string };
  assert.equal(remembered.origin, EXTENSION);

  const before = sends;
  const other = await fetch(`${base}/messages`, {
    method: "POST",
    headers: { origin: OTHER_EXTENSION, "content-type": "application/json" },
    body: JSON.stringify(message("from another extension")),
  });
  assert.equal(other.status, 403);
  assert.equal(sends, before, "no agent may be asked to do anything");
  /* The way out after a reinstall from another folder: forget the old one. */
  const { error } = (await other.json()) as { error: string };
  assert.ok(error.includes(join(home, "extension.json")), error);

  const health = await fetch(`${base}/health`, { headers: { origin: OTHER_EXTENSION } });
  assert.equal(health.status, 403);
});

test("the extension is still remembered after the service restarts", async () => {
  const exited = new Promise((resolve) => service!.once("exit", resolve));
  service!.kill("SIGTERM");
  await exited;
  await startService();

  assert.equal((await fetch(`${base}/health`, { headers: { origin: OTHER_EXTENSION } })).status, 403);
  assert.equal((await fetch(`${base}/health`, { headers: { origin: EXTENSION } })).status, 200);
  assert.equal((await fetch(`${base}/health`)).status, 200, "local tools with no Origin still get through");
});

/*
 * A run's status says which agent is doing it. Every provider reports
 * transport "cursor" on the wire, so that is what tells the extension whether
 * a poll is a free call to this machine (Claude, Codex) or reaches Cursor.
 */
test("a message's status names the agent running it", async () => {
  const sent = await fetch(`${base}/messages`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(message("which agent")),
  });
  assert.equal(sent.status, 200, await sent.clone().text());
  const { messageId } = (await sent.json()) as { messageId: string };
  const status = (await (await fetch(`${base}/messages/${messageId}`)).json()) as {
    transport?: string;
    agent?: string;
  };
  assert.equal(status.transport, "cursor");
  assert.equal(status.agent, "cursor");
});
