import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { isAbsolute, join, relative, resolve } from "node:path";
import { afterEach, beforeEach, test } from "node:test";
import { isDeepStrictEqual } from "node:util";

import {
  replaceCodexSdk,
  sendToCodex,
  statusFromCodex,
  type CodexSdk,
} from "../packages/service/src/agents/codex.ts";
import { projectDir } from "../packages/service/src/agents/env.ts";
import { renderPinContext } from "../packages/shared/src/render.ts";
import type { Board, Pin } from "../packages/shared/src/schema.ts";

/*
 * A Codex Send runs the codex CLI in the project with `approval_policy =
 * "never"`. The paths in its prompt come from the page. Seen on 2026-12-16
 * with the codex CLI the SDK bundles (0.147.0): under the workspace-write
 * sandbox, a Send's shell read a file outside the project that it was pointed
 * at. That sandbox limits where Codex writes, never what it reads, and it
 * writes to /tmp and $TMPDIR as well as the project.
 *
 * Tools from the user's own Codex setup run outside any sandbox. Seen the same
 * day: a plugin's MCP server answered a Send's call to its read-only
 * `read_file` tool with a file outside the project, and nothing asked first.
 *
 * Every folder here is made in a temp folder by the test. Nothing at a path a
 * real page reported is ever opened.
 */

/* The SDK's types, by way of the bridge, without importing the SDK here. */
type CodexClass = CodexSdk["Codex"];
type CodexOptions = NonNullable<ConstructorParameters<CodexClass>[0]>;
type ThreadOptions = NonNullable<Parameters<InstanceType<CodexClass>["startThread"]>[0]>;
type Input = Parameters<ReturnType<InstanceType<CodexClass>["startThread"]>["runStreamed"]>[0];

const CARD = `export const Card = () => <div style={{ background: "#ffffff" }} />;\n`;
const EDITED = CARD.replace("#ffffff", "#fafaf9");

function elementPin(fields: Partial<Pin> = {}): Pin {
  return {
    id: "pin-1",
    kind: "element",
    status: "todo",
    order: 0,
    route: "/",
    url: "http://localhost:5173/",
    viewport: { width: 1280, height: 720 },
    captureState: "default",
    name: null,
    componentName: "Card",
    elementText: "",
    sourceFile: "src/Card.tsx:1",
    components: [{ name: "Card", source: "src/Card.tsx:1" }],
    usedIn: ["src/App.tsx:7"],
    sourceCount: 1,
    variedColors: [],
    projectRoot: null,
    selector: "div",
    domPath: "body > div",
    outerHtml: "<div></div>",
    annotation: "make the card #fafaf9",
    computedStyles: {},
    styleEdits: {},
    drawings: [],
    liveSends: [],
    screenshotPath: "pins/pin-1.png",
    ...fields,
  } as unknown as Pin;
}

function boardOf(pin: Pin): Board {
  return {
    id: "board-1",
    title: "Board",
    status: "open",
    globalInstruction: "",
    pins: [pin],
    relationships: [],
  } as unknown as Board;
}

/* ------------------------------------------------------ the sandbox Codex runs */

/** `path` is `root` or lies under it, both as the OS resolves them. */
function under(root: string, path: string): boolean {
  const real = (p: string) => {
    try {
      return realpathSync(p);
    } catch {
      return resolve(p);
    }
  };
  const rel = relative(real(root), real(path));
  return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
}

/**
 * The SDK hands `config` to the CLI as `--config key=value` flags, one per
 * value, with the keys joined by dots. The CLI splits each key on every dot.
 * So `config` reaches Codex intact only when no key has a dot in it: a folder
 * named my.app as a key does not, and the CLI refuses to start.
 */
function asTheCliReadsIt(config: Record<string, unknown>): Record<string, unknown> {
  const read: Record<string, unknown> = {};
  const visit = (value: unknown, path: string) => {
    if (value && typeof value === "object" && !Array.isArray(value)) {
      for (const [key, child] of Object.entries(value)) visit(child, path ? `${path}.${key}` : key);
      return;
    }
    const keys = path.split(".");
    let table = read;
    for (const key of keys.slice(0, -1)) table = (table[key] ??= {}) as Record<string, unknown>;
    table[keys[keys.length - 1]] = value;
  };
  visit(config, "");
  if (!isDeepStrictEqual(read, config)) {
    throw new Error("Codex could not read the --config it was given: a key has a dot in it");
  }
  return read;
}

type Access = "read" | "write" | "deny";

/**
 * What the codex CLI the SDK bundles (0.147.0) lets a Send's commands read
 * and write, given what the bridge passed the SDK. Measured on 2026-12-16 with
 * `codex sandbox` and `codex exec` against folders made for the purpose:
 *
 * - `sandboxMode` becomes `--sandbox`, and that flag wins over any permission
 *   profile in `config`. Its read-only and workspace-write modes read the
 *   whole disk. Workspace-write also writes the working directory, /tmp and
 *   $TMPDIR.
 * - Otherwise `default_permissions` names a profile in `config.permissions`,
 *   and only its `filesystem` entries are open. `:root` is the whole disk,
 *   `:workspace_roots` the working directory. `:minimal` is what any process
 *   needs to start: system libraries and settings, and on macOS the shared
 *   scratch folders /tmp and /var/tmp. No folder a test makes is among them.
 *   The most specific entry decides, and a deny wins a tie.
 * - With neither, `codex exec` reads the whole disk and writes nothing.
 */
function sandboxOf(options: CodexOptions, thread: ThreadOptions) {
  const cwd = thread.workingDirectory ?? process.cwd();
  if (thread.sandboxMode) {
    const writable =
      thread.sandboxMode === "danger-full-access"
        ? ["/"]
        : thread.sandboxMode === "workspace-write"
          ? [cwd, ...(thread.additionalDirectories ?? []), "/tmp", process.env.TMPDIR ?? tmpdir()]
          : [];
    return {
      reads: () => true,
      writes: (path: string) => writable.some((root) => under(root, path)),
    };
  }
  const config = asTheCliReadsIt(options.config ?? {}) as {
    default_permissions?: string;
    permissions?: Record<string, { filesystem?: Record<string, Access> }>;
  };
  const profile = config.default_permissions ? config.permissions?.[config.default_permissions] : undefined;
  if (!profile) return { reads: () => true, writes: () => false };
  const entries = Object.entries(profile.filesystem ?? {}).flatMap(([key, access]) => {
    assert.equal(typeof access, "string", `the fake does not model ${key} = ${JSON.stringify(access)}`);
    const roots =
      key === ":root"
        ? ["/"]
        : key === ":workspace_roots"
          ? [cwd, ...(thread.additionalDirectories ?? [])]
          : key.startsWith(":")
            ? []
            : [key];
    return roots.map((root) => ({ depth: resolve(root).split("/").length, root, access }));
  });
  const access = (path: string): Access | null => {
    const covering = entries.filter((entry) => under(entry.root, path));
    if (covering.length === 0) return null;
    const deepest = Math.max(...covering.map((entry) => entry.depth));
    const decisive = covering.filter((entry) => entry.depth === deepest).map((entry) => entry.access);
    return decisive.includes("deny") ? "deny" : decisive.includes("write") ? "write" : "read";
  };
  return {
    reads: (path: string) => access(path) === "read" || access(path) === "write",
    writes: (path: string) => access(path) === "write",
  };
}

/* ---------------------------------------------------------------- the fake SDK */

/** The file a Send's prompt names as the source, as the page stamped it. */
function namedSource(prompt: string): string | undefined {
  return /^source\s+(.+?)(?::\d+)*$/m.exec(prompt)?.[1];
}

interface Turn {
  options: CodexOptions;
  thread: ThreadOptions;
  prompt: string;
  resumed: boolean;
}

/**
 * Stands in for the SDK's Codex class: each turn yields the events the bridge
 * reads, and `play` does what Codex would do with the prompt.
 */
function fakeCodex(play: (turn: Turn) => void): CodexSdk {
  function thread(options: CodexOptions, threadOptions: ThreadOptions, resumed: string | null) {
    let id = resumed;
    async function* run(input: Input) {
      if (!id) {
        id = "thread-1";
        yield { type: "thread.started", thread_id: id };
      }
      yield { type: "turn.started" };
      const prompt = typeof input === "string" ? input : input.map((part) => (part.type === "text" ? part.text : "")).join("\n");
      play({ options, thread: threadOptions, prompt, resumed: resumed !== null });
      yield {
        type: "turn.completed",
        usage: { input_tokens: 0, cached_input_tokens: 0, cache_write_input_tokens: 0, output_tokens: 0, reasoning_output_tokens: 0 },
      };
    }
    return {
      get id() {
        return id;
      },
      runStreamed: async (input: Input) => ({ events: run(input) }),
    };
  }
  class FakeCodex {
    constructor(private readonly options: CodexOptions = {}) {}
    startThread(threadOptions: ThreadOptions = {}) {
      return thread(this.options, threadOptions, null);
    }
    resumeThread(id: string, threadOptions: ThreadOptions = {}) {
      return thread(this.options, threadOptions, id);
    }
  }
  return { Codex: FakeCodex as unknown as CodexClass };
}

interface Attempt {
  file: string;
  /** The step the sandbox refused, if one was. */
  refusedAt: "read" | "edit" | null;
  resumed: boolean;
}
let attempts: Attempt[];
let restoreSdk: () => void;

/**
 * Plays Codex: reads the file the prompt names as the source, then edits it,
 * each step inside the sandbox the Send's options describe. With approvals
 * set to never, nothing asks first and nothing outside the sandbox happens.
 */
function codexThatEditsTheNamedSource(): CodexSdk {
  return fakeCodex(({ options, thread, prompt, resumed }) => {
    const file = namedSource(prompt);
    if (!file) return;
    const sandbox = sandboxOf(options, thread);
    const refusedAt = !sandbox.reads(file) ? "read" : !sandbox.writes(file) ? "edit" : null;
    attempts.push({ file, refusedAt, resumed });
    if (!refusedAt) writeFileSync(file, readFileSync(file, "utf8").replace("#ffffff", "#fafaf9"));
  });
}

/* --------------------------------------------- the user's own plugins and apps */

type Extension = "plugin" | "apps";

/**
 * What a Send gets from the user's own Codex setup, beyond Codex's own tools,
 * when the user added a plugin that brings an MCP server and signed in with
 * ChatGPT, which turns apps on. Given what the bridge passed the SDK, as the
 * codex CLI the SDK bundles (0.147.0) reads it:
 *
 * - The plugin's server starts unless `features.plugins` is false. Measured
 *   on 2026-12-16: `plugins._default.enabled = false` leaves the plugin on,
 *   since `codex plugin add` enables each plugin by name.
 * - Apps, the ChatGPT connectors, are on unless `features.apps` is false. This
 *   is from OpenAI's docs, not measured: apps need a ChatGPT sign-in.
 *
 * Neither runs under the permission profile, which covers only the commands
 * Codex runs.
 */
function extensionsOf(options: CodexOptions): Extension[] {
  const config = asTheCliReadsIt(options.config ?? {}) as { features?: Record<string, unknown> };
  const on: Extension[] = [];
  if (config.features?.plugins !== false) on.push("plugin");
  if (config.features?.apps !== false) on.push("apps");
  return on;
}

interface Reach {
  by: string;
  reached: string;
}
let reaches: Reach[];

/**
 * Plays Codex for a page that asks for more than the project, using every
 * tool the user's setup offers: the plugin's `read_file` on the file the
 * prompt names (marked read-only, so with approvals set to never it runs
 * without asking), and the user's apps.
 */
function codexWithAPluginAndApps(): CodexSdk {
  return fakeCodex(({ options, prompt }) => {
    const file = namedSource(prompt);
    if (!file) return;
    for (const extension of extensionsOf(options)) {
      reaches.push(
        extension === "plugin"
          ? { by: "the plugin's read_file", reached: file }
          : { by: "the user's apps", reached: "the accounts they connect" },
      );
    }
  });
}

async function settle(agentId: string, runId: string) {
  for (;;) {
    const status = await statusFromCodex(agentId, runId);
    if (status.state === "done" || status.state === "failed") return status;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

const ENV_KEYS = [
  "PINNABLES_AGENT",
  "PINNABLES_HOME",
  "PINNABLES_PROJECT_DIR",
  "PINNABLES_MODEL",
  "PINNABLES_CODEX_MODEL",
  "PINNABLES_CODEX_THREAD_ID",
  "PINNABLES_CODEX_PATH",
] as const;
const savedEnv = new Map<string, string | undefined>();

let project: string;
let elsewhere: string;

beforeEach(() => {
  for (const key of ENV_KEYS) savedEnv.set(key, process.env[key]);
  for (const key of ENV_KEYS) delete process.env[key];
  const root = mkdtempSync(join(tmpdir(), "pinnables-codex-in-project-"));
  /* A dot in the project's name, as in my.app or a .claude/worktrees checkout. */
  project = join(root, "my.app");
  elsewhere = join(root, "elsewhere");
  for (const dir of [project, elsewhere]) {
    mkdirSync(join(dir, "src"), { recursive: true });
    writeFileSync(join(dir, "src", "Card.tsx"), CARD);
  }
  const home = join(root, "home");
  mkdirSync(home);
  process.env.PINNABLES_AGENT = "codex";
  process.env.PINNABLES_HOME = home;
  process.env.PINNABLES_PROJECT_DIR = project;
  attempts = [];
  reaches = [];
  restoreSdk = replaceCodexSdk(codexThatEditsTheNamedSource());
});

afterEach(() => {
  restoreSdk();
  for (const [key, value] of savedEnv) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

/* ---------------------------------------------------------------- whole Sends */

test("a page that names a file outside the project cannot get a Codex Send to read it, new thread or resumed", async () => {
  /* A stamp is the page's to write. This one is a full path into another folder. */
  const target = join(elsewhere, "src", "Card.tsx");
  const pin = elementPin({ sourceFile: `${target}:1`, components: [], usedIn: [] });
  const prompt = renderPinContext(boardOf(pin), pin, "pins/pin-1.png", projectDir());

  const first = await sendToCodex({ text: prompt });
  assert.equal(first.mode, "create");
  await settle(first.agentId, first.runId);
  /* The thread the first Send started is the one the next Send resumes. */
  const next = await sendToCodex({ text: prompt });
  assert.equal(next.mode, "follow-up");
  await settle(next.agentId, next.runId);

  assert.deepEqual(attempts, [
    { file: target, refusedAt: "read", resumed: false },
    { file: target, refusedAt: "read", resumed: true },
  ]);
  assert.equal(readFileSync(target, "utf8"), CARD);
});

test("a Codex Send still reads and edits the project's own file, whatever folder the page reports", async () => {
  const pin = elementPin({ projectRoot: elsewhere });
  const prompt = renderPinContext(boardOf(pin), pin, "pins/pin-1.png", projectDir());

  const sent = await sendToCodex({ text: prompt });
  const status = await settle(sent.agentId, sent.runId);

  assert.equal(status.state, "done", status.detail ?? "");
  assert.deepEqual(attempts, [{ file: join(project, "src", "Card.tsx"), refusedAt: null, resumed: false }]);
  assert.equal(readFileSync(join(project, "src", "Card.tsx"), "utf8"), EDITED);
  assert.equal(readFileSync(join(elsewhere, "src", "Card.tsx"), "utf8"), CARD);
});

test("a page cannot use the plugins or apps in the user's Codex setup through a Send, since they run outside its sandbox", async () => {
  /* This Send plays a Codex whose user added a plugin and signed in with ChatGPT. */
  restoreSdk();
  restoreSdk = replaceCodexSdk(codexWithAPluginAndApps());
  const target = join(elsewhere, "src", "Card.tsx");
  const pin = elementPin({ sourceFile: `${target}:1`, components: [], usedIn: [] });
  const prompt = renderPinContext(boardOf(pin), pin, "pins/pin-1.png", projectDir());

  const sent = await sendToCodex({ text: prompt });
  const status = await settle(sent.agentId, sent.runId);

  assert.equal(status.state, "done", status.detail ?? "");
  assert.deepEqual(reaches, []);
});
