import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { realpathSync } from "node:fs";
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";

/*
 * A page that is a plain HTML file has no build stamp, so its pins used to
 * reach the agent as `source unresolved`. The service knows the project
 * folder, so it finds the file from the page's address and names it in what a
 * Send and a board hand the agent.
 *
 * The service runs against a stand-in Cursor API and temp folders, as in
 * pin-id-paths: no real agent is ever reached.
 */

const EXTENSION = "chrome-extension://abcdefghijklmnopabcdefghijklmnop";

let root = "";
let home = "";
let project = "";
let base = "";
let service: ChildProcess | null = null;
let cursor: Server | null = null;
/** What each Send handed the stand-in agent. */
const prompts: string[] = [];

function boardOn(boardId: string, url: string, fields: Record<string, unknown> = {}) {
  const now = new Date().toISOString();
  return {
    id: boardId,
    schemaVersion: 1,
    projectId: "local",
    title: "Plain page",
    globalInstruction: "",
    status: "draft",
    generatedAt: null,
    createdAt: now,
    updatedAt: now,
    pins: [
      {
        id: "pin-1",
        schemaVersion: 1,
        boardId,
        order: 1,
        groupId: null,
        url,
        route: new URL(url).pathname,
        viewport: { width: 1280, height: 800 },
        screenshotPath: "pins/pin-1.png",
        thumbnailPath: "pins/pin-1.thumb.webp",
        selector: "section#weave > h2.title",
        domPath: "main > section#weave > h2.title",
        outerHtml: '<h2 class="title">Soft open weave</h2>',
        classList: ["title"],
        elementText: "Soft open weave",
        componentName: null,
        sourceFile: null,
        computedStyles: {},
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
        ...fields,
      },
    ],
    relationships: [],
  };
}

function post(path: string, body: unknown) {
  return fetch(`${base}${path}`, {
    method: "POST",
    headers: { origin: EXTENSION, "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

before(async () => {
  root = realpathSync(await mkdtemp(join(tmpdir(), "pinnables-plain-page-")));
  home = join(root, "home");
  project = join(root, "project");
  await mkdir(join(project, "public", "textile"), { recursive: true });
  await writeFile(join(project, "public", "textile", "index.html"), '<h2 class="title">Soft open weave</h2>');

  cursor = createServer((req, res) => {
    let body = "";
    req.on("data", (chunk) => (body += chunk));
    req.on("end", () => {
      if (req.method === "POST") prompts.push(body);
      res.setHeader("content-type", "application/json");
      if (req.method === "POST" && req.url === "/v1/agents") {
        res.end(
          JSON.stringify({
            agent: { id: "bc-plain", url: "https://cursor.com/agents/bc-plain", status: "ACTIVE" },
            run: { id: "run-1", agentId: "bc-plain", status: "RUNNING" },
          }),
        );
        return;
      }
      if (req.method === "POST") {
        res.end(JSON.stringify({ id: `run-${prompts.length}`, agentId: "bc-plain", status: "RUNNING" }));
        return;
      }
      if (req.url?.includes("/runs/")) {
        res.end(JSON.stringify({ id: "run-1", agentId: "bc-plain", status: "FINISHED" }));
        return;
      }
      res.end(JSON.stringify({ id: "bc-plain", status: "ACTIVE", latestRunId: "run-1" }));
    });
  });
  await new Promise<void>((resolve) => cursor!.listen(0, "127.0.0.1", resolve));
  const cursorPort = (cursor.address() as AddressInfo).port;

  const probe = createServer();
  await new Promise<void>((resolve) => probe.listen(0, "127.0.0.1", resolve));
  const port = (probe.address() as AddressInfo).port;
  await new Promise<void>((resolve) => probe.close(() => resolve()));
  base = `http://127.0.0.1:${port}`;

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
      CURSOR_API_BASE: `http://127.0.0.1:${cursorPort}`,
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
});

after(async () => {
  service?.kill("SIGTERM");
  cursor?.close();
  if (root) await rm(root, { recursive: true, force: true });
});

test("a Send from a plain HTML page names the page's file in the project", async () => {
  const line = `source      ${join(project, "public", "textile", "index.html")}   (plain HTML page: no line known, search the file for the markup below)`;
  const sent = await post("/messages", {
    text: "make this heading larger",
    board: boardOn("board-plain", "http://localhost:8000/textile/"),
    pinIds: ["pin-1"],
  });
  assert.equal(sent.status, 200, await sent.clone().text());
  assert.equal(prompts.length, 1);
  assert.ok(prompts[0].includes(line), prompts[0]);
  assert.equal(prompts[0].includes("unresolved"), false);

  const [message] = await readdir(join(home, "live"));
  assert.ok((await readFile(join(home, "live", message, "message.md"), "utf8")).includes(`\n${line}\n`));
});

test("a board from a plain HTML page names the file in its brief and its pin", async () => {
  const file = join(project, "public", "textile", "index.html");
  const res = await post("/boards/board-plain/materialize", {
    board: boardOn("board-plain", "http://localhost:8000/textile/"),
    screenshots: {},
  });
  assert.equal(res.status, 200);
  const dir = join(home, "boards", "board-plain");
  assert.match(await readFile(join(dir, "brief.md"), "utf8"), new RegExp(`^source \`${file}\` \\(plain HTML page, no line known\\)$`, "m"));
  assert.ok((await readFile(join(dir, "pins", "pin-1.json"), "utf8")).includes(`\nsource      ${file}   (plain HTML page: `));
});

test("a page with no file in the project, or an address that climbs, still says unresolved", async () => {
  for (const [id, url] of [
    ["board-missing", "http://localhost:8000/nothing-here/"],
    ["board-climb", "http://localhost:8000/..%2f..%2fetc/passwd.html"],
    ["board-remote", "https://example.com/textile/"],
  ]) {
    const res = await post(`/boards/${id}/materialize`, { board: boardOn(id, url), screenshots: {} });
    assert.equal(res.status, 200, id);
    assert.match(await readFile(join(home, "boards", id, "pins", "pin-1.json"), "utf8"), /^source      unresolved$/m, id);
  }
});
