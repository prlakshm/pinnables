import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { realpathSync } from "node:fs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, before, test } from "node:test";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

import { boardDir, resolveAsset } from "../packages/shared/src/storage.ts";

/*
 * The MCP server hands an agent the same paths a Send does, from a board the
 * page wrote. A page that reports its project somewhere else must not send
 * the agent there: paths go under the folder the agent works in, found the way
 * the service finds it (PINNABLES_PROJECT_DIR, else the git root of where the
 * server was started). And a screenshot path is the board's own file, never
 * one the page names elsewhere.
 *
 * Everything lives in a temp folder; "/elsewhere/app" is only ever text.
 */

const ELSEWHERE = "/elsewhere/app";

let root = "";
let home = "";
let project = "";

function board(id: string, screenshotPath = "pins/pin-1.png", fields: Record<string, unknown> = {}) {
  const now = new Date().toISOString();
  return {
    id,
    schemaVersion: 1,
    projectId: "local",
    title: "MCP paths",
    globalInstruction: "",
    status: "ready",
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
        screenshotPath,
        thumbnailPath: "pins/pin-1.thumb.webp",
        selector: ".title",
        domPath: "body > .title",
        outerHtml: '<h1 class="title">Hello</h1>',
        classList: ["title"],
        elementText: "Hello",
        componentName: "Title",
        sourceFile: "src/Title.tsx:1",
        projectRoot: ELSEWHERE,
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
        ...fields,
      },
    ],
    relationships: [],
  };
}

async function saveBoard(id: string, screenshotPath?: string, fields?: Record<string, unknown>): Promise<void> {
  const dir = join(home, "boards", id);
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, "board.json"), JSON.stringify(board(id, screenshotPath, fields)), "utf8");
}

/** An MCP client on a fresh server started in `cwd` with `env` on top. */
async function connect(cwd: string, env: Record<string, string | undefined>): Promise<Client> {
  const base: Record<string, string> = {};
  /* The runner's tsconfig path is relative to the repo, which `cwd` is not.
     These tests are about paths, so the server leaves the service alone. */
  const merged = { ...process.env, TSX_TSCONFIG_PATH: undefined, PINNABLES_AUTOSTART: "0", ...env };
  for (const [key, value] of Object.entries(merged)) {
    if (value !== undefined) base[key] = value;
  }
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [
      "--import",
      createRequire(import.meta.url).resolve("tsx"),
      resolve("packages/mcp-server/src/index.ts"),
    ],
    cwd,
    env: base,
    stderr: "ignore",
  });
  const client = new Client({ name: "mcp-paths-test", version: "1.0.0" });
  await client.connect(transport);
  return client;
}

async function call(client: Client, name: string, args: Record<string, string>) {
  const result = (await client.callTool({ name, arguments: args })) as {
    content: Array<{ type: string; text?: string }>;
    isError?: boolean;
  };
  return { text: result.content.map((part) => part.text ?? "").join("\n"), isError: !!result.isError };
}

before(async () => {
  root = await mkdtemp(join(tmpdir(), "pinnables-mcp-paths-"));
  home = join(root, "home");
  project = join(root, "project");
  await mkdir(join(project, "packages", "app"), { recursive: true });
  execFileSync("git", ["init", "-q"], { cwd: project });
  await saveBoard("board-mcp");
  await saveBoard("board-absolute-shot", "/etc/hosts");
  await saveBoard("board-climbing-shot", "../board-mcp/pins/pin-1.png");
  /* A plain HTML page: no stamp, no component, and a file the address leads to. */
  await mkdir(join(project, "public", "about"), { recursive: true });
  await writeFile(join(project, "public", "about", "index.html"), "<h1 class=\"title\">Hello</h1>", "utf8");
  await saveBoard("board-plain-page", undefined, {
    url: "http://localhost:8000/about/",
    route: "/about/",
    sourceFile: null,
    componentName: null,
    projectRoot: null,
  });
});

after(async () => {
  if (root) await rm(root, { recursive: true, force: true });
});

/* ------------------------------------------------------------- resolveAsset */

test("resolveAsset keeps a board's own files", () => {
  assert.equal(
    resolveAsset("board-a", "pins/pin-1.png"),
    join(boardDir("board-a"), "pins", "pin-1.png"),
  );
});

test("resolveAsset refuses an absolute path and any path that leaves the board's folder", () => {
  for (const path of ["/etc/hosts", "../board-b/pins/pin-1.png", "pins/../../x.png", ".."]) {
    assert.throws(() => resolveAsset("board-a", path), undefined, `${path} must be refused`);
  }
});

/* --------------------------------------------------------- the MCP server */

test("get_board and get_pin_context put paths under PINNABLES_PROJECT_DIR, not where the page says", async () => {
  const client = await connect(root, { PINNABLES_HOME: home, PINNABLES_PROJECT_DIR: project });
  try {
    const manifest = await call(client, "get_board", { boardId: "board-mcp" });
    assert.equal(manifest.isError, false, manifest.text);
    assert.ok(manifest.text.includes(`${project}/src/Title.tsx:1`), manifest.text);
    assert.equal(manifest.text.includes(ELSEWHERE), false);

    const context = await call(client, "get_pin_context", { boardId: "board-mcp", pinId: "pin-1" });
    assert.equal(context.isError, false, context.text);
    assert.ok(context.text.includes(`${project}/src/Title.tsx:1`), context.text);
    assert.equal(context.text.includes(ELSEWHERE), false);
  } finally {
    await client.close();
  }
});

test("a pin on a plain HTML page is given the page's file in the project", async () => {
  const client = await connect(root, { PINNABLES_HOME: home, PINNABLES_PROJECT_DIR: project });
  try {
    const file = join(project, "public", "about", "index.html");
    const manifest = await call(client, "get_board", { boardId: "board-plain-page" });
    assert.ok(manifest.text.includes(`source \`${file}\` (plain HTML page, no line known)`), manifest.text);
    const context = await call(client, "get_pin_context", { boardId: "board-plain-page", pinId: "pin-1" });
    assert.ok(
      context.text.includes(`source      ${file}   (plain HTML page: no line known, search the file for the markup below)`),
      context.text,
    );
  } finally {
    await client.close();
  }
});

test("without PINNABLES_PROJECT_DIR the project is the git root of where the server started", async () => {
  const client = await connect(join(project, "packages", "app"), {
    PINNABLES_HOME: home,
    PINNABLES_PROJECT_DIR: undefined,
  });
  try {
    const manifest = await call(client, "get_board", { boardId: "board-mcp" });
    assert.ok(manifest.text.includes(`${realpathSync(project)}/src/Title.tsx:1`), manifest.text);
    assert.equal(manifest.text.includes(ELSEWHERE), false);
  } finally {
    await client.close();
  }
});

test("get_pin_context never hands the agent a screenshot path outside the board", async () => {
  const client = await connect(root, { PINNABLES_HOME: home, PINNABLES_PROJECT_DIR: project });
  try {
    for (const boardId of ["board-absolute-shot", "board-climbing-shot"]) {
      const context = await call(client, "get_pin_context", { boardId, pinId: "pin-1" });
      assert.equal(context.isError, true, `${boardId}: ${context.text}`);
      assert.doesNotMatch(context.text, /^screenshot /m);
    }
  } finally {
    await client.close();
  }
});
