import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, test } from "node:test";

import {
  buildOptions,
  closeClaudeWarm,
  replaceClaudeSdk,
  sendToClaude,
  statusFromClaude,
  type ClaudeSdk,
} from "../packages/service/src/agents/claude.ts";
import { projectDir } from "../packages/service/src/agents/env.ts";
import { renderBoardManifest, renderPinContext } from "../packages/shared/src/render.ts";
import type { Board, Pin } from "../packages/shared/src/schema.ts";

/*
 * A Claude Send runs Claude Code in the project with edits approved up front.
 * The paths in its prompt come from the page: the build plugin's record of
 * where the project lives, the stamps, the markup. Seen on 2026-12-16: a pin
 * whose page recorded another folder sent the agent there, and it read and
 * edited that folder's files without asking.
 *
 * Every folder here is made in a temp folder by the test. Nothing at a path a
 * real page reported is ever opened.
 */

/* The SDK's Options, without importing a package only the service resolves. */
type Options = ReturnType<typeof buildOptions>;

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

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/* ---------------------------------------------------------- what the prompt names */

test("the prompt names the project's files when the page says its project is somewhere else", () => {
  for (const reported of ["/work/other-app", "/work/app/../other-app", "/"]) {
    const pin = elementPin({ projectRoot: reported });
    const context = renderPinContext(boardOf(pin), pin, "pins/pin-1.png", "/work/app");
    assert.match(context, /^source      \/work\/app\/src\/Card\.tsx:1$/m, reported);
    assert.match(context, /^rendered by Card  \/work\/app\/src\/Card\.tsx:1$/m, reported);
    assert.match(context, /^used in     \/work\/app\/src\/App\.tsx:7   \(nearest first\)$/m, reported);
    assert.doesNotMatch(context, /other-app/, reported);
    assert.match(renderBoardManifest(boardOf(pin), "/work/app"), /^source `\/work\/app\/src\/Card\.tsx:1`$/m, reported);
  }

  /* On Windows the plugin stamps paths with backslashes. */
  const windows = elementPin({ projectRoot: "C:\\work\\other-app", sourceFile: "src\\Card.tsx:1" });
  assert.match(
    renderPinContext(boardOf(windows), windows, "pins/pin-1.png", "C:\\work\\app"),
    /^source      C:\\work\\app\\src\\Card\.tsx:1$/m,
  );
});

/*
 * What ae2bef9 added stays: a page whose project is the one being edited, or
 * an app in a folder of it, still hands the agent exact paths.
 */
test("a page root inside the project is kept, so an app in a subfolder still names its files exactly", () => {
  const app = elementPin({ projectRoot: "/work/repo/apps/web" });
  const context = renderPinContext(boardOf(app), app, "pins/pin-1.png", "/work/repo");
  assert.match(context, /^source      \/work\/repo\/apps\/web\/src\/Card\.tsx:1$/m);
  assert.match(context, /^rendered by Card  \/work\/repo\/apps\/web\/src\/Card\.tsx:1$/m);
  assert.match(context, /^used in     \/work\/repo\/apps\/web\/src\/App\.tsx:7   \(nearest first\)$/m);

  const same = elementPin({ projectRoot: "/work/repo/" });
  assert.match(
    renderPinContext(boardOf(same), same, "pins/pin-1.png", "/work/repo"),
    /^source      \/work\/repo\/src\/Card\.tsx:1$/m,
  );

  const windows = elementPin({ projectRoot: "C:\\work\\repo\\apps\\web", sourceFile: "src\\Card.tsx:1" });
  assert.match(
    renderPinContext(boardOf(windows), windows, "pins/pin-1.png", "C:\\work\\repo"),
    /^source      C:\\work\\repo\\apps\\web\\src\\Card\.tsx:1$/m,
  );
});

test("every prompt and brief the service writes is rendered for the project it edits", () => {
  const service = readFileSync(new URL("../packages/service/src/index.ts", import.meta.url), "utf8");
  const calls = service.split("\n").filter((line) => /render(PinContext|BoardManifest)\(/.test(line));
  assert.notEqual(calls.length, 0);
  for (const line of calls) assert.match(line, /projectDir\(\)\)/, line.trim());
});

/* ------------------------------------------------------------- the edit guard */

/**
 * The PreToolUse hooks a Send is started with, run the way Claude Code runs
 * them before a tool: every matcher that names the tool, in order. Returns
 * the reason when one refuses, null when the call may go ahead.
 */
async function preToolUse(
  options: Options,
  tool: string,
  toolInput: Record<string, unknown>,
): Promise<string | null> {
  for (const matcher of options.hooks?.PreToolUse ?? []) {
    if (matcher.matcher && !new RegExp(`^(?:${matcher.matcher})$`).test(tool)) continue;
    for (const hook of matcher.hooks) {
      const output = await hook(
        {
          hook_event_name: "PreToolUse",
          tool_name: tool,
          tool_input: toolInput,
          tool_use_id: "tool-1",
          session_id: "session-1",
          transcript_path: "",
          cwd: options.cwd ?? "",
        },
        "tool-1",
        { signal: new AbortController().signal },
      );
      const decision = (
        output as { hookSpecificOutput?: { permissionDecision?: string; permissionDecisionReason?: string } }
      ).hookSpecificOutput;
      if (decision?.permissionDecision === "deny") return decision.permissionDecisionReason ?? "denied";
    }
  }
  return null;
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

let project: string;
let elsewhere: string;
/** Pinnables' own folder, where a Send's screenshots are written. */
let home: string;

interface Attempt {
  file: string;
  refused: string | null;
  /** The step that was refused, if one was. */
  refusedAt: string | null;
  warm: boolean;
}
let attempts: Attempt[];
/** Processes started ahead of a Send. */
let warmups: number;
let restoreSdk: () => void;

/**
 * Plays Claude Code: reads the file the prompt names as the source, then edits
 * it, each step once the PreToolUse hooks it was started with have had their
 * say. That is what the run on 2026-12-16 did, and nothing in Claude Code
 * asked first.
 */
function agentThatEditsTheNamedSource(): ClaudeSdk {
  async function* run(prompt: string, options: Options, warm: boolean) {
    const session_id = "session-1";
    yield { type: "system", subtype: "init", session_id };
    const file = /^source\s+(.+?)(?::\d+)*$/m.exec(prompt)?.[1];
    if (file) {
      /* Claude Code edits only a file it has read. */
      const steps: [string, Record<string, unknown>][] = [
        ["Read", { file_path: file }],
        ["Edit", { file_path: file, old_string: "#ffffff", new_string: "#fafaf9" }],
      ];
      let refused: string | null = null;
      let refusedAt: string | null = null;
      for (const [tool, input] of steps) {
        refused = await preToolUse(options, tool, input);
        if (refused) {
          refusedAt = tool;
          break;
        }
      }
      attempts.push({ file, refused, refusedAt, warm });
      if (!refused) writeFileSync(file, EDITED);
    }
    yield { type: "result", subtype: "success", is_error: false, session_id };
  }
  return {
    query: ((params: { prompt: string; options?: Options }) =>
      run(params.prompt, params.options ?? {}, false)) as unknown as ClaudeSdk["query"],
    startup: (async (params?: { options?: Options }) => {
      warmups += 1;
      return {
        query: (prompt: string) => Object.assign(run(prompt, params?.options ?? {}, true), { close() {} }),
        close() {},
        async [Symbol.asyncDispose]() {},
      };
    }) as unknown as ClaudeSdk["startup"],
  };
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

beforeEach(() => {
  for (const key of ENV_KEYS) savedEnv.set(key, process.env[key]);
  for (const key of ENV_KEYS) delete process.env[key];
  const root = mkdtempSync(join(tmpdir(), "pinnables-in-project-"));
  project = join(root, "project");
  elsewhere = join(root, "elsewhere");
  for (const dir of [project, elsewhere]) {
    mkdirSync(join(dir, "src"), { recursive: true });
    writeFileSync(join(dir, "src", "Card.tsx"), CARD);
  }
  home = join(root, "home");
  mkdirSync(home);
  process.env.PINNABLES_AGENT = "claude";
  process.env.PINNABLES_HOME = home;
  process.env.PINNABLES_PROJECT_DIR = project;
  attempts = [];
  warmups = 0;
  restoreSdk = replaceClaudeSdk(agentThatEditsTheNamedSource());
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

test("Claude Sends refuse an edit or a write anywhere outside the project", async () => {
  const options = buildOptions(null);
  const outside = [
    join(elsewhere, "src", "Card.tsx"),
    join(elsewhere, "src", "New.tsx"),
    `${project}/../elsewhere/src/Card.tsx`,
    "src/Card.tsx",
  ];
  for (const tool of ["Edit", "Write"]) {
    for (const file_path of outside) {
      assert.ok(await preToolUse(options, tool, { file_path }), `${tool} ${file_path} should be refused`);
    }
    assert.ok(await preToolUse(options, tool, {}), `${tool} with no path should be refused`);
  }
  /* Said so the model can act on it: where the project is. */
  const reason = await preToolUse(options, "Edit", { file_path: join(elsewhere, "src", "Card.tsx") });
  assert.match(reason ?? "", new RegExp(`outside the project.*${escape(project)}`));
});

test("edits inside the project go through, new files and folders included", async () => {
  const options = buildOptions(null);
  const inside = [
    join(project, "src", "Card.tsx"),
    join(project, "src", "new", "deeper", "Card.tsx"),
    `${project}/src/../src/Card.tsx`,
    /* The same folder by its real path: /var is /private/var on macOS. */
    join(realpathSync(project), "src", "Card.tsx"),
  ];
  for (const tool of ["Edit", "Write"]) {
    for (const file_path of inside) {
      assert.equal(await preToolUse(options, tool, { file_path }), null, `${tool} ${file_path}`);
    }
  }
});

test("every tool a Send is offered goes through the guard", () => {
  const options = buildOptions(null);
  for (const tool of options.tools as string[]) {
    const guarded = (options.hooks?.PreToolUse ?? []).some(
      (matcher) => !matcher.matcher || new RegExp(`^(?:${matcher.matcher})$`).test(tool),
    );
    assert.ok(guarded, `${tool} is offered but not guarded`);
  }
});

test("Claude Sends read only the project and the screenshots they were given", async () => {
  /* Where the service writes them: beside a live message, and in a pushed board. */
  const shots = [join(home, "live", "msg-1", "pin-1.png"), join(home, "boards", "board-1", "pins", "pin-1.png")];
  for (const shot of shots) {
    mkdirSync(dirname(shot), { recursive: true });
    writeFileSync(shot, "png");
  }
  /* Written there too, but a Send's prompt already holds what they say. */
  const notScreenshots = [join(home, "live", "msg-1", "message.md"), join(home, "boards", "board-1", "brief.md")];
  for (const file of [...notScreenshots, join(home, "claude-session.json")]) writeFileSync(file, "text");
  const options = buildOptions(null);

  for (const file_path of [join(project, "src", "Card.tsx"), ...shots]) {
    assert.equal(await preToolUse(options, "Read", { file_path }), null, file_path);
  }
  for (const file_path of [
    join(elsewhere, "src", "Card.tsx"),
    `${project}/../elsewhere/src/Card.tsx`,
    join(home, "claude-session.json"),
    ...notScreenshots,
    "src/Card.tsx",
    "~/elsewhere/src/Card.tsx",
  ]) {
    assert.ok(await preToolUse(options, "Read", { file_path }), `Read ${file_path} should be refused`);
  }
  assert.ok(await preToolUse(options, "Read", {}), "Read with no path should be refused");
  const reason = await preToolUse(options, "Read", { file_path: join(elsewhere, "src", "Card.tsx") });
  assert.match(reason ?? "", new RegExp(`outside the project.*${escape(project)}`));
});

test("Claude Sends search only the project", async () => {
  const options = buildOptions(null);
  const inside: [string, Record<string, unknown>][] = [
    ["Grep", { pattern: "Card" }],
    ["Grep", { pattern: "Card", path: "src" }],
    ["Grep", { pattern: "Card", path: join(project, "src"), glob: "**/*.tsx" }],
    ["Glob", { pattern: "**/*.tsx" }],
    ["Glob", { pattern: "src/**/*.tsx", path: project }],
    ["Glob", { pattern: `${project}/src/**/*.tsx` }],
    ["Glob", { pattern: "src/{components,pages}/**/*.{ts,tsx}" }],
    /* Escaped brackets, as for a route folder named [slug]. */
    ["Glob", { pattern: "app/blog/\\[slug\\]/page.tsx" }],
    /* A Next.js catch-all route: ".." in a name is not a climb. */
    ["Glob", { pattern: "app/[...slug]/*.tsx" }],
    ["Grep", { pattern: "Card", glob: "app/[...slug]/*.tsx" }],
    /* A relative pattern matches only under the folder searched, whatever it
       spells: the bundled CLI's ripgrep matched nothing outside for these. */
    ["Glob", { pattern: "../elsewhere/**/*.tsx" }],
    ["Glob", { pattern: `{${elsewhere},src}/**/*.tsx` }],
  ];
  for (const [tool, input] of inside) {
    assert.equal(await preToolUse(options, tool, input), null, `${tool} ${JSON.stringify(input)}`);
  }
  const outside: [string, Record<string, unknown>][] = [
    ["Grep", { pattern: "Card", path: elsewhere }],
    ["Grep", { pattern: "Card", path: "../elsewhere" }],
    ["Grep", { pattern: "Card", path: "~" }],
    ["Glob", { pattern: "**/*.tsx", path: elsewhere }],
    /* An absolute pattern is searched from where it starts, not from `path`. */
    ["Glob", { pattern: `${elsewhere}/**/*.tsx` }],
    ["Glob", { pattern: `${elsewhere}/src/Card.tsx` }],
    ["Glob", { pattern: `${project}/../elsewhere/**` }],
    ["Glob", { pattern: "~/**" }],
    /* The whole disk, by a pattern with no folder before its wildcard. */
    ["Glob", { pattern: "/**" }],
    ["Grep", { pattern: "Card", glob: "/**" }],
  ];
  for (const [tool, input] of outside) {
    assert.ok(await preToolUse(options, tool, input), `${tool} ${JSON.stringify(input)} should be refused`);
  }
});

test("a link inside the project that leads out of it does not take an edit or a read with it", async () => {
  symlinkSync(elsewhere, join(project, "linked"));
  const options = buildOptions(null);
  assert.ok(await preToolUse(options, "Read", { file_path: join(project, "linked", "src", "Card.tsx") }));
  assert.ok(await preToolUse(options, "Grep", { pattern: "Card", path: join(project, "linked") }));
  assert.ok(await preToolUse(options, "Edit", { file_path: join(project, "linked", "src", "Card.tsx") }));
  assert.ok(await preToolUse(options, "Write", { file_path: join(project, "linked", "src", "New.tsx") }));
  /* `..` after a link is where the link leads, as the OS takes it on write. */
  assert.ok(await preToolUse(options, "Write", { file_path: `${project}/linked/../escaped.tsx` }));
});

test("a link in the project to a file outside that does not exist yet does not take a write with it", async () => {
  /* The OS follows a dangling link on write and creates its target. */
  symlinkSync(join(elsewhere, "not-yet.tsx"), join(project, "dangling.tsx"));
  symlinkSync(join(elsewhere, "not-yet"), join(project, "dangling"));
  const options = buildOptions(null);
  for (const file_path of [join(project, "dangling.tsx"), join(project, "dangling", "src", "New.tsx")]) {
    for (const tool of ["Write", "Edit", "Read"]) {
      assert.ok(await preToolUse(options, tool, { file_path }), `${tool} ${file_path} should be refused`);
    }
  }
  /* A link that leads back to itself through a folder that does not exist. */
  symlinkSync("missing/../loop.tsx", join(project, "loop.tsx"));
  assert.ok(await preToolUse(options, "Write", { file_path: join(project, "loop.tsx") }));
  /* One that leads to a file the project does not have yet is still the project's. */
  symlinkSync(join(project, "src", "later.tsx"), join(project, "later.tsx"));
  assert.equal(await preToolUse(options, "Write", { file_path: join(project, "later.tsx") }), null);
});

/* ---------------------------------------------------------------- whole Sends */

test("a Send from a page that says its project is another folder edits the project's file", async () => {
  const pin = elementPin({ projectRoot: elsewhere });
  /* Rendered the way the service renders every live Send (see above). */
  const prompt = renderPinContext(boardOf(pin), pin, "pins/pin-1.png", projectDir());

  const sent = await sendToClaude({ text: prompt });
  await settle(sent.agentId, sent.runId);

  assert.deepEqual(
    attempts.map((attempt) => attempt.file),
    [join(project, "src", "Card.tsx")],
  );
  assert.equal(readFileSync(join(project, "src", "Card.tsx"), "utf8"), EDITED);
  assert.equal(readFileSync(join(elsewhere, "src", "Card.tsx"), "utf8"), CARD);
});

test("a page that names a file outside the project outright cannot get it read or edited, warm or cold", async () => {
  /* A stamp is the page's to write. This one is a full path into another folder. */
  const target = join(elsewhere, "src", "Card.tsx");
  const pin = elementPin({ sourceFile: `${target}:1`, components: [], usedIn: [] });
  const prompt = renderPinContext(boardOf(pin), pin, "pins/pin-1.png", projectDir());
  assert.match(prompt, new RegExp(`^source      ${escape(target)}:1$`, "m"));

  const cold = await sendToClaude({ text: prompt });
  await settle(cold.agentId, cold.runId);
  /* Each Send warms a process for the next, with the options a Send uses. */
  await waitFor(() => warmups === 1);
  const warm = await sendToClaude({ text: prompt });
  await settle(warm.agentId, warm.runId);

  assert.deepEqual(
    attempts.map((attempt) => [attempt.warm, attempt.refusedAt]),
    [
      [false, "Read"],
      [true, "Read"],
    ],
  );
  for (const attempt of attempts) assert.match(attempt.refused ?? "", /outside the project/);
  assert.equal(readFileSync(target, "utf8"), CARD);
});
