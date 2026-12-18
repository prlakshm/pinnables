import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { boardDir, pinnablesHome } from "../packages/shared/src/storage.ts";

/*
 * A board id names a folder under ~/.pinnables/boards, and it arrives in a
 * request body. Joined as it came, "../" in an id writes board.json, brief.md
 * and pins/ anywhere the user can write. The extension has only ever minted
 * board-<base36>, so a plain name (letters, digits, - and _) loses nothing.
 */

const UNSAFE = [
  "",
  ".",
  "..",
  "../escaped",
  "../../escaped",
  "nested/board",
  "back\\slash",
  "/absolute",
  "nul\u0000byte",
];

test("boardDir refuses an id that is not a plain name", () => {
  for (const id of UNSAFE) {
    assert.throws(() => boardDir(id), /plain name/, `${JSON.stringify(id)} must be refused`);
  }
});

test("boardDir keeps the ids the extension mints and the fixtures use", () => {
  for (const id of ["board-lx3k9a2", "dashboard-cards", "b1", "board_1"]) {
    assert.equal(boardDir(id), join(pinnablesHome(), "boards", id));
  }
});

test("the service refuses a board id that climbs out of boards/ before writing anything", async () => {
  /* home sits two levels down, so "../../escaped" lands in this temp root. */
  const root = await mkdtemp(join(tmpdir(), "pinnables-board-id-"));
  const home = join(root, "home");
  const project = join(root, "project");
  await mkdir(project);

  const probe = createServer();
  await new Promise<void>((resolve) => probe.listen(0, "127.0.0.1", resolve));
  const port = (probe.address() as AddressInfo).port;
  await new Promise<void>((resolve) => probe.close(() => resolve()));

  /* No agent configured, and only the two board routes are called: neither
     starts a Send, so nothing here can reach an agent. */
  const child = spawn(process.execPath, ["--import", "tsx", "packages/service/src/index.ts"], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      PINNABLES_HOME: home,
      PINNABLES_PROJECT_DIR: project,
      PINNABLES_PORT: String(port),
      PINNABLES_AGENT: "cursor",
      CURSOR_API_KEY: "",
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
    child.stdout?.on("data", onData);
    child.stderr?.on("data", onData);
  });

  try {
    assert.equal(ready, true, "service should start");
    const now = new Date().toISOString();
    const board = (id: string) => ({
      id,
      schemaVersion: 1,
      projectId: "local",
      title: "Board id test",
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
        },
      ],
      relationships: [],
    });
    const post = (route: string, id: string) =>
      fetch(`http://127.0.0.1:${port}/boards/board-x/${route}`, {
        method: "POST",
        headers: {
          origin: "chrome-extension://abcdefghijklmnopabcdefghijklmnop",
          "content-type": "application/json",
        },
        body: JSON.stringify({ board: board(id), screenshots: {} }),
      });

    for (const route of ["materialize", "push"]) {
      const res = await post(route, "../../escaped");
      /* The service runs @pinnables/shared from dist: rebuild it after
         changing storage.ts, or this still sees the old boardDir. */
      assert.equal(res.status, 400, `${route} must refuse "../../escaped"`);
      assert.match(((await res.json()) as { error: string }).error, /plain name/);
    }
    assert.equal(existsSync(join(root, "escaped")), false, "nothing may land outside boards/");
    assert.equal(existsSync(join(home, "boards")), false, "nothing is written at all");

    const plain = await post("materialize", "board-plain");
    assert.equal(plain.status, 200, "a plain id still materializes");
    assert.ok(existsSync(join(home, "boards", "board-plain", "board.json")));
    assert.ok(existsSync(join(home, "boards", "board-plain", "brief.md")));
  } finally {
    child.kill("SIGTERM");
    await rm(root, { recursive: true, force: true });
  }
});
