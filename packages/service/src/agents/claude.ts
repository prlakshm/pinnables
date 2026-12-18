/**
 * Claude Code bridge.
 *
 * Always local: `query()` drives the Claude Code harness against the repo on
 * disk, so a running Vite/dev server hot-reloads the same way it does under
 * Cursor's local runtime. There is no cloud variant to opt into.
 *
 * Auth: whatever the `claude` CLI already uses — an existing login, or
 * ANTHROPIC_API_KEY. Sticky session: PINNABLES_CLAUDE_SESSION_ID, or the last
 * session id under ~/.pinnables/claude-session.json.
 */

import { mkdir, readFile, readlink, realpath, writeFile } from "node:fs/promises";
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from "node:path";
import {
  query,
  startup,
  type EffortLevel,
  type HookCallback,
  type Options,
  type PermissionMode,
  type Query,
  type SDKMessage,
  type WarmQuery,
} from "@anthropic-ai/claude-agent-sdk";
import { pinnablesHome } from "@pinnables/shared/storage";
import { agentKind, executableOverride, modelOverride, projectDir } from "./env.js";
import type {
  AgentHealth,
  AgentProvider,
  AgentSendRequest,
  AgentSendResult,
  AgentStatus,
} from "./types.js";

/**
 * A pin Send names its file and its change. The tools that turn a ten-second
 * colour edit into a minute of exploration — search, shell, subagents, web —
 * are left off for the same reason they are off on the Cursor path.
 */
const SEND_TOOLS = ["Read", "Edit", "Write", "Grep", "Glob"];

/**
 * Edits apply without prompting; everything else still asks. `bypassPermissions`
 * would also work and is strictly more permissive, which is exactly why it is
 * not the default for a tool pointed at someone's live repo.
 */
const PERMISSION_MODE: PermissionMode = "acceptEdits";

/**
 * Sonnet 5.5 unless told otherwise. On 24 UI edits from an app none of the
 * tuning used, 3 tries each, it was right in all 72 runs, as Opus 5 was, in
 * 54% of the time at 30% of the estimated cost.
 */
const DEFAULT_MODEL = "claude-sonnet-5-5";

/**
 * The effort that measurement used. Sonnet 5.5's own default is high. Effort
 * means something different on each model, so it applies only to the default
 * model, and a model picked with a setting keeps its own.
 */
const DEFAULT_EFFORT: EffortLevel = "medium";

/**
 * How long a warm-up may take before it is abandoned. The SDK's own default is
 * a minute. A healthy one measured 0.5–1.4 s, and a Send that finds one still
 * starting waits for it, so a stuck one has to give up soon enough that the
 * cold start it falls back to is a short detour rather than a stall.
 */
const WARM_INIT_TIMEOUT_MS = 15_000;

/**
 * The two SDK calls this bridge makes, held in one place so tests can run
 * Sends against a fake instead of Claude.
 */
export interface ClaudeSdk {
  query: typeof query;
  startup: typeof startup;
}

let sdk: ClaudeSdk = { query, startup };

/** Swap the SDK. Returns the undo. For tests. */
export function replaceClaudeSdk(next: ClaudeSdk): () => void {
  const previous = sdk;
  sdk = next;
  return () => {
    sdk = previous;
  };
}

interface SessionFile {
  agentId: string;
  cwd?: string;
  updatedAt: string;
}

/**
 * Run outcomes, keyed by the run id we mint. `query()` is one call that
 * resolves when the work is done rather than a handle you poll, so the run's
 * terminal state is recorded here as it lands and `status()` reads it back.
 * This is the same shape the Cursor path uses for exactly the same reason:
 * a version key must never name a snapshot taken before the edits existed.
 */
const runResults = new Map<string, { state: "done" | "failed"; detail: string | null }>();
/** Runs that have started but not settled, so status can tell working from unknown. */
const runsInFlight = new Set<string>();
/** Session id per run, learned from the stream and needed for follow-ups. */
const runSessions = new Map<string, string>();
/**
 * Runs with an Edit or Write the harness carried out. The run is not over:
 * the agent may edit again, then writes its closing message, about three
 * seconds measured. But the file is on disk and a dev server has already
 * reloaded the page.
 */
const runsEdited = new Set<string>();

/**
 * Whether this message is the harness answering one of `asked` without an
 * error. A refused or failed edit answers with is_error and changed nothing.
 */
function editLanded(message: SDKMessage, asked: ReadonlySet<string>): boolean {
  if (message.type !== "user" || !Array.isArray(message.message.content)) return false;
  return message.message.content.some(
    (block) =>
      block.type === "tool_result" && asked.has(block.tool_use_id) && block.is_error !== true,
  );
}

/** The ids of the Edit and Write calls this message asks for. */
function editsAsked(message: SDKMessage): string[] {
  if (message.type !== "assistant") return [];
  return message.message.content
    .filter((block) => block.type === "tool_use" && EDIT_TOOLS.includes(block.name))
    .map((block) => (block as { id: string }).id);
}

let lastHealth: { ok: boolean; detail: string | null } | null = null;

function recordHealth(ok: boolean, detail: string | null): void {
  lastHealth = { ok, detail };
}

/**
 * The SDK spawns the Claude Code CLI, so "configured" means that binary is
 * reachable. An API key is not required and often absent: a normal `claude`
 * login is the common case, and there is no way to check that from here
 * without spawning the CLI, which /health must never do. Treating the
 * provider as available and letting the first Send report a real error is
 * more honest than guessing at auth.
 */
export function claudeConfigured(): boolean {
  return true;
}

export function claudeModel(): string {
  return modelOverride() ?? process.env.PINNABLES_CLAUDE_MODEL?.trim() ?? DEFAULT_MODEL;
}

function sessionPath(): string {
  return join(pinnablesHome(), "claude-session.json");
}

export async function readStickyAgentId(): Promise<string | null> {
  const fromEnv = process.env.PINNABLES_CLAUDE_SESSION_ID?.trim();
  if (fromEnv) return fromEnv;
  try {
    const raw = await readFile(sessionPath(), "utf8");
    const parsed = JSON.parse(raw) as SessionFile;
    return parsed.agentId?.trim() || null;
  } catch {
    return null;
  }
}

async function writeStickyAgentId(agentId: string, cwd?: string): Promise<void> {
  await mkdir(pinnablesHome(), { recursive: true });
  const payload: SessionFile = {
    agentId,
    ...(cwd ? { cwd } : {}),
    updatedAt: new Date().toISOString(),
  };
  await writeFile(sessionPath(), `${JSON.stringify(payload, null, 2)}\n`, "utf8");
}

/**
 * Claude Code runs one turn at a time per session, and a second `query()` on a
 * resumed session while the first is still going would interleave two edits
 * over one tree. The queue in index.ts already serialises Sends; this is what
 * tells it to.
 */
export function isAgentBusyError(err: unknown): boolean {
  const message = err instanceof Error ? err.message : String(err);
  return /already (running|in progress)|session is busy|concurrent|locked/i.test(message);
}

/**
 * Screenshots ride as file paths inside the prompt rather than as bytes: the
 * PNGs are already on disk beside the message, and Read opens images. So the
 * cost of attaching one is a path, and the default can be generous where the
 * Cursor cloud path has to be stingy.
 */
export function shouldAttachScreenshots(hasDrawings: boolean): boolean {
  if (process.env.PINNABLES_SEND_IMAGES === "0") return false;
  if (hasDrawings) return true;
  return process.env.PINNABLES_SEND_IMAGES === "1";
}

/**
 * The prompt already carries selector, source file, and captured styles. When
 * there are screenshots on disk, name them: Read handles images, and a pen
 * mark is not describable in text.
 */
function withImagePaths(text: string, req: AgentSendRequest): string {
  const paths = (req.images ?? []).map((image) => image.path).filter(Boolean);
  if (paths.length === 0) return text;
  return (
    `${text}\n\n` +
    `Screenshots of the pinned elements are on disk. Read them before editing:\n` +
    paths.map((path) => `- ${path}`).join("\n")
  );
}

/* -------------------------------------------------------------- warm start */

/**
 * Starting the Claude Code process is about a second of every Send, and none
 * of it depends on the prompt. So one process is started ahead of time with
 * the options the next Send is expected to use, and the Send writes its prompt
 * into it instead of spawning its own. Measured: first reply 1.8 s → 1.4 s,
 * no change in the edits.
 *
 * It is an optimisation and nothing more. The Send uses it only when its own
 * options match exactly, otherwise closes it and starts cold; a warm-up that
 * failed, or a process that died while idle, means a cold start too. Neither
 * case fails a Send or makes it wait longer than it would have.
 */
interface WarmSlot {
  /** The options it was started with, canonicalised. */
  key: string;
  /** The ready process, or null when the warm-up failed or was closed first. */
  ready: Promise<WarmQuery | null>;
  /** The same process once it is ready, so closing it needs no await: on
      shutdown there is no later tick to close it in. */
  handle: WarmQuery | null;
  closed: boolean;
}

/** At most one, for the options of the Send most likely to come next. */
let warm: WarmSlot | null = null;

/**
 * Options compared as data, key order aside. A callback compares as itself,
 * never as data: two different ones never match. The file guard is one
 * function per project folder, so options built for the same folder do.
 */
function optionsKey(options: Options): string {
  return JSON.stringify(options, (_key, value: unknown) => {
    if (typeof value === "function") return `callback ${callbackId(value)}`;
    return value && typeof value === "object" && !Array.isArray(value)
      ? Object.fromEntries(
          Object.keys(value)
            .sort()
            .map((key) => [key, (value as Record<string, unknown>)[key]]),
        )
      : value;
  });
}

const callbackIds = new WeakMap<object, number>();
let callbackCount = 0;

function callbackId(callback: object): number {
  let id = callbackIds.get(callback);
  if (id === undefined) {
    id = ++callbackCount;
    callbackIds.set(callback, id);
  }
  return id;
}

function claudeIsLive(): boolean {
  try {
    return agentKind() === "claude";
  } catch {
    return false;
  }
}

function closeSlot(slot: WarmSlot): void {
  slot.closed = true;
  slot.handle?.close();
  slot.handle = null;
}

function startWarm(options: Options, key: string): void {
  const slot: WarmSlot = { key, closed: false, handle: null, ready: Promise.resolve(null) };
  let starting: Promise<WarmQuery>;
  try {
    starting = sdk.startup({ options, initializeTimeoutMs: WARM_INIT_TIMEOUT_MS });
  } catch (err) {
    starting = Promise.reject(err);
  }
  slot.ready = starting.then(
    (handle) => {
      /* Closed while it was still starting: it was never handed out. */
      if (slot.closed) {
        handle.close();
        return null;
      }
      slot.handle = handle;
      return handle;
    },
    () => {
      /* Quiet on purpose. The Send that would have used it starts cold, and
         that path reports whatever is actually wrong. */
      if (warm === slot) warm = null;
      return null;
    },
  );
  warm = slot;
}

/**
 * Warm a process for the next Send: a follow-up on the sticky session when
 * there is one. Keeps the one already warm when nothing it was started with
 * has changed, replaces it when something has. Never throws, and never spawns
 * anything while Claude is not the live agent.
 */
export async function prewarmClaude(): Promise<void> {
  try {
    if (!claudeIsLive()) {
      closeClaudeWarm();
      return;
    }
    /*
     * Not while a Send is running. A follow-up keeps the same session id, so a
     * process resumed now would load the conversation without the turn still
     * being written, and nothing in its options would show it. The Send warms
     * the next one itself once its stream has closed.
     */
    if (runsInFlight.size > 0) return;
    const options = buildOptions(await readStickyAgentId());
    /* Asked again: a Send may have started during the read. */
    if (runsInFlight.size > 0 || !claudeIsLive()) return;
    const key = optionsKey(options);
    if (warm?.key === key) return;
    if (warm) closeSlot(warm);
    startWarm(options, key);
  } catch {
    /* Warming is optional; a cold Send is always available. */
  }
}

/** Close the warm process, if there is one nobody has used. */
export function closeClaudeWarm(): void {
  if (!warm) return;
  closeSlot(warm);
  warm = null;
}

/**
 * Hand the warm process to a Send whose options match it. A mismatch closes
 * it: it was started for a Send that is not coming.
 */
function takeWarm(options: Options): Promise<WarmQuery | null> | null {
  const slot = warm;
  if (!slot) return null;
  warm = null;
  if (slot.key !== optionsKey(options)) {
    closeSlot(slot);
    return null;
  }
  return slot.ready;
}

/**
 * The Send's stream through the warm process, still starting or not. When it
 * has nothing to offer — the warm-up failed, or the process is gone and the
 * stream fails before a single message — the same prompt goes cold. Nothing
 * was done in that case: the first thing a run emits comes before any tool.
 */
async function* runWarm(
  prompt: string,
  options: Options,
  warmed: Promise<WarmQuery | null>,
): AsyncGenerator<SDKMessage, void> {
  const handle = await warmed;
  if (handle) {
    let answered = false;
    let run: Query | undefined;
    try {
      run = handle.query(prompt);
      for await (const message of run) {
        answered = true;
        yield message;
      }
    } catch (err) {
      if (answered) throw err;
    }
    if (answered) return;
    run?.close();
  }
  yield* sdk.query({ prompt, options });
}

/* ------------------------------------------------- files stay in the project */

/** The tools that change files. Both name the file in `file_path`. */
const EDIT_TOOLS = ["Edit", "Write"];

/**
 * Every path in a Send's prompt comes from the page: where its build plugin
 * says the project lives, its stamps, its markup. Nothing else in these
 * options keeps a Send in the project: `allowedTools` approves every tool it
 * is offered by name, and a Send from a page that recorded another folder read
 * and edited that folder without a prompt. A PreToolUse hook runs before any
 * rule or mode is consulted and its refusal is final, so this holds whatever
 * the prompt says.
 *
 * One function per folder: options built for the same project then hold the
 * same hook, and a warm process still matches the Send it was started for.
 */
const fileGuards = new Map<string, HookCallback>();

function fileGuard(root: string): HookCallback {
  let guard = fileGuards.get(root);
  if (!guard) {
    guard = async (input) => {
      if (input.hook_event_name !== "PreToolUse") return {};
      const reason = await refusal(root, input.tool_name, input.tool_input, input.cwd || root);
      if (reason === null) return {};
      return {
        hookSpecificOutput: {
          hookEventName: "PreToolUse",
          permissionDecision: "deny",
          permissionDecisionReason: reason,
        },
      };
    };
    fileGuards.set(root, guard);
  }
  return guard;
}

/**
 * Why a call may not go ahead, or null when it may. Edits land only in the
 * project. Reads stay there too, apart from the screenshots the Send was
 * given. Each path is taken as its tool takes it: a file by absolute path,
 * a folder to search from the session's folder, or that folder when none is
 * named. A tool the guard does not know is refused.
 */
async function refusal(root: string, tool: string, input: unknown, cwd: string): Promise<string | null> {
  const fields = (input ?? {}) as Record<string, unknown>;
  if (tool === "Read" || EDIT_TOOLS.includes(tool)) {
    const file = fields.file_path;
    if (typeof file !== "string" || !isAbsolute(file)) {
      return `Name the file by its absolute path in the project, ${root}.`;
    }
    if (tool !== "Read") {
      if (await inside(root, file)) return null;
      return `${file} is outside the project this Send edits. Only files under ${root} can be changed.`;
    }
    if (await inside(root, file)) return null;
    if (extname(file).toLowerCase() === ".png") {
      for (const folder of screenshotFolders()) {
        if (await inside(folder, file)) return null;
      }
    }
    return `${file} is outside the project. This Send reads only files under ${root}, and the screenshots it was given.`;
  }
  if (tool === "Grep" || tool === "Glob") {
    const folder = fields.path ?? cwd;
    const pattern = tool === "Glob" ? fields.pattern : fields.glob;
    if (typeof folder !== "string" || folder.startsWith("~")) {
      return `Search a folder in the project, ${root}.`;
    }
    const searched = resolve(cwd, folder);
    const places = [searched];
    /* A relative pattern matches only under the folder searched. An absolute
       one is searched from where it starts, so that must be in the project. */
    if (pattern !== undefined) {
      if (typeof pattern !== "string" || pattern.startsWith("~")) {
        return `The pattern ${String(pattern)} can reach outside the project. Search under ${root}.`;
      }
      if (isAbsolute(pattern)) places.push(resolve(searched, fixedStart(pattern)));
    }
    for (const place of places) {
      if (!(await inside(root, place))) {
        return `${place} is outside the project. This Send searches only under ${root}.`;
      }
    }
    return null;
  }
  return `This Send does not use ${tool}.`;
}

/**
 * Where the service writes a Send's screenshots: beside a live message, and in
 * a pushed board. Only the PNGs there are for a Send to read. The rest says
 * what its prompt already says, and Pinnables' own files sit beside them.
 */
function screenshotFolders(): string[] {
  return [join(pinnablesHome(), "live"), join(pinnablesHome(), "boards")];
}

/**
 * The folder a glob pattern names before its first wildcard: `/src/` for
 * `/src/**`, `/` for `/**`.
 */
function fixedStart(pattern: string): string {
  const wildcard = pattern.search(/[*?[\]{}()!]/);
  if (wildcard === -1) return pattern;
  const before = pattern.slice(0, wildcard);
  const end = Math.max(before.lastIndexOf("/"), sep === "\\" ? before.lastIndexOf("\\") : -1);
  return end === -1 ? "." : pattern.slice(0, end + 1);
}

/**
 * Whether `target` is in `folder`. First as written, so a path elsewhere is
 * refused without being looked at on disk. Then as the OS resolves it, so a
 * link in the folder that leads out of it does not take the call with it.
 */
async function inside(folder: string, target: string): Promise<boolean> {
  if (!isAbsolute(target)) return false;
  const realFolder = await realpath(folder).catch(() => null);
  if (!realFolder) return false;
  if (!within(folder, target) && !within(realFolder, target)) return false;
  const landing = await onDisk(target);
  return landing !== null && within(realFolder, landing);
}

/** `path` is `folder` or lies under it, as written. */
function within(folder: string, path: string): boolean {
  const rel = relative(folder, path);
  return rel === "" || (rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel));
}

/**
 * Where `path` leads: the part that exists as the OS resolves it, links and
 * `..` included, then the names a write would create. A link whose target does
 * not exist yet leads to that target, since a write follows it and creates it.
 * Null when the disk will not say.
 */
async function onDisk(path: string): Promise<string | null> {
  const created: string[] = [];
  let links = 0;
  for (let current = path; ; ) {
    try {
      return join(await realpath(current), ...created);
    } catch (err) {
      const parent = dirname(current);
      if ((err as NodeJS.ErrnoException).code !== "ENOENT" || parent === current) return null;
      const link = await readlink(current).catch(() => null);
      if (link !== null) {
        /* As many as the OS follows before it gives up. */
        if (++links > 40) return null;
        current = resolve(parent, link);
        continue;
      }
      created.unshift(basename(current));
      current = parent;
    }
  }
}

export function buildOptions(resume: string | null): Options {
  const executable = executableOverride("claude");
  const model = claudeModel();
  const cwd = projectDir();
  return {
    model,
    ...(model === DEFAULT_MODEL ? { effort: DEFAULT_EFFORT } : {}),
    cwd,
    permissionMode: PERMISSION_MODE,
    /* `allowedTools` only skips the permission prompt. `tools` is what the model
       is offered at all: without it every built-in tool is listed, ToolSearch
       included. */
    tools: SEND_TOOLS,
    allowedTools: SEND_TOOLS,
    /* Ahead of `allowedTools`: a Send reads and edits only the project. */
    hooks: { PreToolUse: [{ matcher: SEND_TOOLS.join("|"), hooks: [fileGuard(cwd)] }] },
    /* Without this the signed-in claude.ai account's connectors join every
       session: a one-line style Send stopped to load Figma tools, and once
       ended without the edit. Keep it while `tools` is set, because with no
       ToolSearch to defer them, connector tools load straight into context. */
    strictMcpConfig: true,
    /* The annotated repo's own CLAUDE.md and settings are not this service's
       business, and loading them would let an unrelated project's rules
       reshape a one-line style edit. */
    settingSources: [],
    ...(resume ? { resume } : {}),
    ...(executable ? { pathToClaudeCodeExecutable: executable } : {}),
  };
}

/**
 * One Send is one `query()`. We mint the run id because the SDK has no notion
 * of one; the session id it reports becomes the sticky agent id so the next
 * Send is a follow-up on the same conversation.
 */
export async function sendToClaude(req: AgentSendRequest): Promise<AgentSendResult> {
  const cwd = projectDir();
  const runId = `claude-${Date.now().toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`;
  /* In flight before anything is awaited, so no warm-up starts under it. */
  runsInFlight.add(runId);
  const sticky = req.agentId ?? (await readStickyAgentId());
  const mode: AgentSendResult["mode"] = sticky ? "follow-up" : "create";

  const prompt = withImagePaths(req.text, req);
  const options = buildOptions(sticky);
  /* The warm path resolves inside the drain below, so a warm-up still
     starting never holds up this reply to the panel. */
  const warmed = takeWarm(options);
  let stream: AsyncIterable<SDKMessage>;
  try {
    stream = warmed ? runWarm(prompt, options, warmed) : sdk.query({ prompt, options });
  } catch (err) {
    runsInFlight.delete(runId);
    throw err;
  }

  /*
   * Drained in the background so the POST can answer immediately, the same way
   * the Cursor path hands back a run id and lets the extension poll. The
   * terminal `result` message is the moment the edits are actually on disk, so
   * that — not the first byte, and not the call resolving — is what settles the
   * run and releases the version snapshot.
   */
  void (async () => {
    const editIds = new Set<string>();
    try {
      for await (const message of stream) {
        for (const id of editsAsked(message)) editIds.add(id);
        if (editLanded(message, editIds)) runsEdited.add(runId);
        if ("session_id" in message && message.session_id) {
          const sessionId = message.session_id;
          if (runSessions.get(runId) !== sessionId) {
            runSessions.set(runId, sessionId);
            await writeStickyAgentId(sessionId, cwd).catch(() => {});
          }
        }
        if (message.type === "result") {
          if (message.subtype === "success" && !message.is_error) {
            runResults.set(runId, { state: "done", detail: null });
          } else {
            const detail =
              "errors" in message && message.errors?.length
                ? message.errors.join("; ")
                : `Claude run ended with ${message.subtype}`;
            runResults.set(runId, { state: "failed", detail });
          }
          recordHealth(true, null);
        }
      }
      /* A stream that ends without a result message never reached the model. */
      if (!runResults.has(runId)) {
        runResults.set(runId, {
          state: "failed",
          detail: "Claude run ended without a result",
        });
      }
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err);
      runResults.set(runId, { state: "failed", detail });
      recordHealth(false, detail);
    } finally {
      runsInFlight.delete(runId);
      /* The stream closes only once the process has exited, so the session
         is fully on disk and a follow-up resumed from it sees this turn. */
      void prewarmClaude();
    }
  })();

  return {
    agentId: sticky ?? runId,
    runId,
    url: null,
    mode,
    runtime: "local",
    cwd,
  };
}

export async function statusFromClaude(
  agentId: string,
  runId: string,
): Promise<AgentStatus> {
  const settled = runResults.get(runId);
  const sessionId = runSessions.get(runId) ?? agentId;
  const edited = runsEdited.has(runId) || undefined;
  if (settled) {
    runResults.delete(runId);
    runSessions.delete(runId);
    runsEdited.delete(runId);
    return { ...settled, edited, agentId: sessionId, runId, url: null };
  }
  if (runsInFlight.has(runId)) {
    /* Once the session id is known the harness has answered, so the run has
       moved past merely having been asked. */
    const state = runSessions.has(runId) ? "working" : "starting";
    return { state, detail: null, edited, agentId: sessionId, runId, url: null };
  }
  return {
    state: "failed",
    detail: "Unknown Claude run",
    agentId: sessionId,
    runId,
    url: null,
  };
}

export function claudeStatusSnapshot(): AgentHealth {
  return {
    ok: lastHealth?.ok ?? true,
    detail: lastHealth ? lastHealth.detail : "waiting for the first send",
    runtime: "local",
    cwd: projectDir(),
  };
}

export const claudeProvider: AgentProvider = {
  kind: "claude",
  label: "Claude Code",
  configured: claudeConfigured,
  runtime: () => "local",
  model: claudeModel,
  send: sendToClaude,
  status: statusFromClaude,
  isBusyError: isAgentBusyError,
  wantsImages: shouldAttachScreenshots,
  healthSnapshot: claudeStatusSnapshot,
  readStickyAgentId,
  prewarm: () => void prewarmClaude(),
  closeWarm: closeClaudeWarm,
  setupHint: () => "Run claude login in a terminal, then restart the service.",
  installHint: () =>
    "Install Claude Code, or set PINNABLES_CLAUDE_PATH to its full path on the local service.",
};
