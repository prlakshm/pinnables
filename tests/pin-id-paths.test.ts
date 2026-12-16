import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readdir, rm } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { after, before, test } from "node:test";

/*
 * Pin ids become file names the way board ids become folders: materialize
 * writes pins/<id>.json and pins/<id>.png, and a Send writes
 * live/<message>/<id>.png and hands the agent <id>.png paths to read. Joined
 * as they came, "../" in a pin id writes, or points the agent, anywhere the
 * user can. The extension has only ever minted pin-<base36>, so a plain name
 * (letters, digits, - and _) loses nothing.
 *
 * The service runs against a stand-in Cursor API, so a Send that slips through
 * lands on a counter here instead of a real agent, and against temp folders.
 * home sits two folders below this test's root, so every "../" below lands
 * inside the root, where a leak can be seen and cleaned up.
 */

const EXTENSION = "chrome-extension://abcdefghijklmnopabcdefghijklmnop";
const ESCAPE = "../../../../escaped";
const PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

let root = "";
let home = "";
let base = "";
let service: ChildProcess | null = null;
let cursor: Server | null = null;
/** Every POST the stand-in Cursor API takes is a Send reaching an agent. */
let sends = 0;

function boardWithPins(boardId: string, pinIds: string[]) {
  const now = new Date().toISOString();
  return {
    id: boardId,
    schemaVersion: 1,
    projectId: "local",
    title: "Pin id test",
    globalInstruction: "",
    status: "draft",
    generatedAt: null,
    createdAt: now,
    updatedAt: now,
    pins: pinIds.map((id, index) => ({
      id,
      schemaVersion: 1,
      boardId,
      order: index + 1,
      groupId: null,
      url: "http://localhost:5173/",
      route: "/",
      viewport: { width: 1280, height: 800 },
      screenshotPath: `pins/pin-${index + 1}.png`,
      thumbnailPath: `pins/pin-${index + 1}.thumb.webp`,
      selector: ".title",
      domPath: "body > .title",
      outerHtml: '<h1 class="title">Hello</h1>',
      classList: ["title"],
      elementText: "Hello",
      componentName: "Title",
      sourceFile: "src/Title.tsx:1",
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
    })),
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

/** Anything named "escaped" that a refused request left anywhere in the root. */
async function leaks(): Promise<string[]> {
  const entries = await readdir(root, { recursive: true });
  return entries.filter((path) => basename(path).startsWith("escaped"));
}

before(async () => {
  root = await mkdtemp(join(tmpdir(), "pinnables-pin-id-"));
  home = join(root, "nest", "home");
  const project = join(root, "project");
  await mkdir(project);

  cursor = createServer((req, res) => {
    if (req.method === "POST") sends += 1;
    req.resume();
    req.on("end", () => {
      res.setHeader("content-type", "application/json");
      if (req.method === "POST" && req.url === "/v1/agents") {
        res.end(
          JSON.stringify({
            agent: { id: "bc-pins", url: "https://cursor.com/agents/bc-pins", status: "ACTIVE" },
            run: { id: "run-1", agentId: "bc-pins", status: "RUNNING" },
          }),
        );
        return;
      }
      if (req.method === "POST") {
        res.end(JSON.stringify({ id: `run-${sends}`, agentId: "bc-pins", status: "RUNNING" }));
        return;
      }
      if (req.url?.includes("/runs/")) {
        res.end(JSON.stringify({ id: "run-1", agentId: "bc-pins", status: "FINISHED" }));
        return;
      }
      res.end(JSON.stringify({ id: "bc-pins", status: "ACTIVE", latestRunId: "run-1" }));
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

test("plain pin ids, the only kind the extension mints, still materialize and Send", async () => {
  const board = boardWithPins("board-plain", ["pin-lx3k9a2"]);
  const materialized = await post("/boards/board-plain/materialize", {
    board,
    screenshots: { "pin-lx3k9a2": PNG },
  });
  assert.equal(materialized.status, 200);
  const pins = join(home, "boards", "board-plain", "pins");
  assert.ok(existsSync(join(pins, "pin-lx3k9a2.json")));
  assert.ok(existsSync(join(pins, "pin-lx3k9a2.png")));

  const before = sends;
  const sent = await post("/messages", {
    text: "a plain send",
    board,
    pinIds: ["pin-lx3k9a2"],
    screenshots: { "pin-lx3k9a2": PNG },
  });
  assert.equal(sent.status, 200, await sent.clone().text());
  assert.equal(sends, before + 1);
});

test("materialize and push refuse a pin id that climbs out of pins/, before writing anything", async () => {
  for (const route of ["materialize", "push"]) {
    const before = sends;
    const res = await post(`/boards/board-escape/${route}`, {
      board: boardWithPins("board-escape", [ESCAPE]),
      screenshots: { [ESCAPE]: PNG },
    });
    assert.equal(res.status, 400, `${route} must refuse ${JSON.stringify(ESCAPE)}`);
    assert.match(((await res.json()) as { error: string }).error, /Pin id .*plain name/);
    assert.equal(sends, before, `${route} must not reach the agent`);
  }
  assert.deepEqual(await leaks(), [], "nothing may land outside pins/");
  assert.equal(existsSync(join(home, "boards", "board-escape")), false, "nothing is written at all");
});

test("a Send refuses a pin id on the board that is not a plain name, before writing anything", async () => {
  const before = sends;
  const res = await post("/messages", {
    text: "a send whose pin climbs out",
    board: boardWithPins("board-escape-send", [ESCAPE]),
    pinIds: [ESCAPE],
    screenshots: { [ESCAPE]: PNG },
  });
  assert.equal(res.status, 400);
  assert.match(((await res.json()) as { error: string }).error, /Pin id .*plain name/);
  assert.equal(sends, before, "no agent may be asked to do anything");
  assert.deepEqual(await leaks(), [], "nothing may land outside the message's folder");
});

test("a Send that names a pin id that is not a plain name is refused, even off the board", async () => {
  /* Only pin-1 is on the board. The other id would still become an image path
     handed to a local agent, so the request is refused rather than trimmed. */
  const before = sends;
  const res = await post("/messages", {
    text: "a send that names a path",
    board: boardWithPins("board-named", ["pin-1"]),
    pinIds: ["pin-1", ESCAPE],
    screenshots: { "pin-1": PNG, [ESCAPE]: PNG },
  });
  assert.equal(res.status, 400);
  assert.match(((await res.json()) as { error: string }).error, /Pin id .*plain name/);
  assert.equal(sends, before, "no agent may be asked to do anything");
});
