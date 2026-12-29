#!/usr/bin/env node
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { spawn } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  BoardSchema,
  renderBoardManifest,
  renderPinContext,
  renderRelationship,
  type Board,
} from "@pinnables/shared";
import { boardDir, pinnablesHome, writeBoard } from "@pinnables/shared/storage";
import { pageFilesFor, pageFilesOnBoard } from "@pinnables/shared/page-files";
import { statedScope, statedScopeHint, OWN_COPIES_ONLY } from "./scope.js";
import {
  agentConfigured,
  agentKind,
  agentLabel,
  agentModel,
  agentRuntime,
  agentInstallHint,
  agentSetupHint,
  agentStatusSnapshot,
  agentUrlFor,
  closeWarmAgents,
  imagesFromScreenshots,
  isAgentBusyError,
  prewarmAgent,
  projectDir,
  readStickyAgentId,
  shouldAttachScreenshots,
  sendToAgent,
  statusFromAgent,
  type AgentStatus,
} from "./agents/index.js";
import {
  listVersions,
  readChapterBaseline,
  refreshVersionsHealth,
  restore as restoreVersion,
  snapshot as snapshotVersion,
  versionsHealthSnapshot,
} from "./versions.js";

/**
 * The local companion. Extensions can't write to arbitrary filesystem paths, so
 * this is what turns a board into files an agent can read — and it writes the
 * same board.json the MCP server reads, so neither path is redundant.
 *
 * Bound to 127.0.0.1 only. Nothing here should ever be reachable off-machine.
 *
 * Send path (least friction first):
 *   1. The agent chosen by PINNABLES_AGENT on the command that started this
 *      service — Cursor (default), Claude Code, or Codex. All three edit
 *      PINNABLES_PROJECT_DIR / the git repo root so the running app hot-reloads.
 *   2. Cursor Cloud Agents when PINNABLES_CURSOR_RUNTIME=cloud.
 *   3. Local spawn via PINNABLES_AGENT_CMD / `claude` as a fallback.
 *
 * Which agent is live changes nothing below this line: providers answer the
 * same questions, so the queue, the status lifecycle, and the version
 * snapshots are written once and shared.
 */

const PORT = Number(process.env.PINNABLES_PORT ?? 4573);
const HOST = "127.0.0.1";
const MAX_BODY = 128 * 1024 * 1024;

function send(res: ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    "content-type": "application/json",
    "content-length": Buffer.byteLength(payload),
  });
  res.end(payload);
}

/**
 * Whether a request may reach a route at all. Any web page can reach
 * 127.0.0.1 too, and a text/plain POST needs no CORS preflight, so CORS
 * headers never kept pages out: any site could start a Send with words it
 * chose. Browsers stamp a page's request with an Origin the page cannot forge
 * ("null" when the page is opaque). The extension's worker calls from its own
 * chrome-extension:// origin and local tools (curl, scripts, the tests) send
 * none, so those pass. Every other origin is a web page.
 *
 * A page can also rebind its own name to 127.0.0.1 and call this service
 * same-origin, with no Origin at all. Its Host header still names the page,
 * so only this service's own names are served.
 */
const OWN_HOSTS = [`127.0.0.1:${PORT}`, `localhost:${PORT}`, `[::1]:${PORT}`];

function callerAllowed(req: IncomingMessage): boolean {
  const origin = req.headers.origin;
  if (!OWN_HOSTS.includes(req.headers.host ?? "")) return false;
  return origin === undefined || origin.startsWith("chrome-extension://");
}

/**
 * Which extension may call. Any installed extension speaks from its own
 * chrome-extension:// origin, so the first one to call is remembered in
 * PINNABLES_HOME and every other is refused, across restarts. Reinstalling
 * Pinnables from another folder changes its id: deleting the file and
 * restarting the service lets the next caller in.
 */
function trustedExtensionFile(): string {
  return join(pinnablesHome(), "extension.json");
}

let trustedExtension: string | null = null;
let trustedExtensionRead: Promise<void> | null = null;

async function extensionAllowed(origin: string): Promise<boolean> {
  trustedExtensionRead ??= readFile(trustedExtensionFile(), "utf8")
    .then((raw) => {
      const { origin: saved } = JSON.parse(raw) as { origin?: unknown };
      if (typeof saved === "string") trustedExtension = saved;
    })
    .catch(() => {});
  await trustedExtensionRead;
  if (trustedExtension === null) {
    trustedExtension = origin;
    try {
      await mkdir(pinnablesHome(), { recursive: true });
      await writeFile(trustedExtensionFile(), `${JSON.stringify({ origin })}\n`, "utf8");
    } catch (err) {
      /* Still trusted until the service stops; only the restart forgets. */
      console.error(`could not remember ${origin}:`, err instanceof Error ? err.message : err);
    }
  }
  return origin === trustedExtension;
}

async function readBody(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > MAX_BODY) throw new Error("Payload too large");
    chunks.push(chunk as Buffer);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

/** Strip the data-URL prefix and decode. */
function decodeDataUrl(dataUrl: string): Buffer | null {
  const match = /^data:image\/\w+;base64,(.+)$/s.exec(dataUrl);
  return match ? Buffer.from(match[1], "base64") : null;
}

/**
 * Pin ids become file names here (pins/<id>.json, <id>.png) and image paths
 * handed to the agent, so like board ids (see boardDir) they must be plain
 * names: "../" in one would write, or point the agent, anywhere the user can.
 * The extension mints pin-<base36>. Called before anything is written, on the
 * board's pins and on any pin ids the request names.
 */
function assertPlainPinIds(board: Board, requested: readonly string[] = []): void {
  for (const id of [...board.pins.map((pin) => pin.id), ...requested]) {
    if (!/^[A-Za-z0-9_-]+$/.test(id)) {
      throw new Error(
        `Pin id ${JSON.stringify(id)} is not a plain name (letters, digits, - and _ only)`,
      );
    }
  }
}

async function materialize(board: Board, screenshots: Record<string, string>) {
  assertPlainPinIds(board);
  const dir = boardDir(board.id);
  await mkdir(join(dir, "pins"), { recursive: true });

  await writeBoard(board);
  await writeFile(join(dir, "brief.md"), `${renderBoardManifest(board, projectDir(), pageFilesOnBoard(board, projectDir()))}\n`, "utf8");

  for (const pin of board.pins) {
    await writeFile(
      join(dir, "pins", `${pin.id}.json`),
      `${renderPinContext(board, pin, join(dir, "pins", `${pin.id}.png`), projectDir(), pageFilesFor(pin, projectDir()))}\n`,
      "utf8",
    );
    const image = screenshots[pin.id] ? decodeDataUrl(screenshots[pin.id]) : null;
    if (image) await writeFile(join(dir, "pins", `${pin.id}.png`), image);
  }

  return dir;
}

/* ------------------------------------------------------------ live messages */

interface LiveMessage {
  state: "queued" | "starting" | "working" | "done" | "failed";
  detail: string | null;
  transport?: "cursor" | "local";
  agentId?: string;
  runId?: string;
  url?: string;
  /**
   * An edit from this run is already in the project, so the page shows it,
   * while the run is still going. Only some agents report it (Claude). The
   * state still says working until the run ends; done is what snapshots.
   */
  edited?: boolean;
  /**
   * Which board this run belongs to, kept so completion can snapshot the
   * working tree without anyone asking. The extension may be closed when a
   * run lands; the version must exist anyway.
   */
  boardId?: string;
}

interface QueuedAgentSend {
  id: string;
  promptText: string;
  body: LiveMessageBody;
  board: Board;
}

/**
 * Each live send becomes one agent run. Cursor Cloud Agents are preferred when
 * configured; otherwise we spawn a local CLI. Status is polled from this map —
 * for Cursor runs we refresh from the API on each status GET.
 *
 * Cursor allows one active run per agent. Further Sends enqueue here and
 * drain when the active run finishes (status poll + background ticker).
 */
const liveMessages = new Map<string, LiveMessage>();
const agentSendQueue: QueuedAgentSend[] = [];
let liveCounter = 0;
let queueDraining = false;
/** Last Cloud Agent URL we handed back — shown in /health for the panel. */
let lastAgentUrl: string | null = null;

interface LiveMessageBody {
  text: string;
  board: unknown;
  pinIds: string[];
  relationshipId?: string;
  drawingSummary?: string;
  screenshots?: Record<string, string>;
}

function buildLiveMarkdown(
  body: LiveMessageBody,
  board: Board,
  pins: Board["pins"],
  dir: string,
  screenshots: Record<string, string>,
): { lines: string[]; messagePath: string } {
  const lines: string[] = [];
  lines.push("# Live message from Pinnables");
  lines.push("");
  lines.push("A designer is annotating a running app and sent this while working.");
  lines.push("Implement exactly what it asks — it is one focused change, not a backlog.");
  lines.push("");
  lines.push(`## Instruction`);
  lines.push(body.text);
  if (body.drawingSummary?.trim()) {
    lines.push("", `Marks drawn alongside it: ${body.drawingSummary.trim()}`);
  }
  if (body.relationshipId) {
    lines.push("", "## Relationship this message is about", "");
    lines.push(renderRelationship(board, body.relationshipId));
  }
  lines.push("", "## Pinned component context", "");
  for (const pin of pins) {
    const shotPath = join(dir, `${pin.id}.png`);
    const dataUrl = screenshots[pin.id];
    const image = dataUrl ? decodeDataUrl(dataUrl) : null;
    // Screenshots are also attached as Cursor prompt images when using the API;
    // the path line still helps local CLI agents that can open files.
    void image;
    // A plain HTML page has no stamp; its file is found from its address.
    const shot = image ? shotPath : pin.screenshotPath;
    lines.push(renderPinContext(board, pin, shot, projectDir(), pageFilesFor(pin, projectDir())));
    lines.push("");
  }
  const messagePath = join(dir, "message.md");
  return { lines, messagePath };
}

/** Where a live message's markdown and pin PNGs live. */
function liveDir(id: string): string {
  return join(pinnablesHome(), "live", id);
}

async function writeLiveArtifacts(
  body: LiveMessageBody,
  board: Board,
  pins: Board["pins"],
  id: string,
): Promise<{ messagePath: string; promptText: string; dir: string }> {
  const dir = liveDir(id);
  await mkdir(dir, { recursive: true });
  const screenshots = body.screenshots ?? {};
  const extra = drawingRegionPinIds(body, board)
    .map((id) => board.pins.find((pin) => pin.id === id))
    .filter(
      (pin): pin is Board["pins"][number] =>
        pin !== undefined && !pins.some((existing) => existing.id === pin.id),
    );
  const allPins = [...pins, ...extra];

  for (const pin of allPins) {
    const dataUrl = screenshots[pin.id];
    const image = dataUrl ? decodeDataUrl(dataUrl) : null;
    if (image) await writeFile(join(dir, `${pin.id}.png`), image);
  }

  const { lines, messagePath } = buildLiveMarkdown(body, board, allPins, dir, screenshots);
  await writeFile(messagePath, `${lines.join("\n")}\n`, "utf8");

  /*
   * Cursor Cloud Agents cannot read ~/.pinnables on the user's machine, so the
   * prompt carries the full markdown inline. Screenshots travel separately as
   * prompt.images. Local CLI still gets a path-based prompt as a fallback.
   */
  const drawingHint = messageHasDrawings(body, board)
    ? `The attached screenshot shows the pen marks — treat those marks as the specification. `
    : "";
  /*
   * A shared component's source renders every use of it, so each change is
   * either about the component or about this one use. Nobody should have to say
   * which: what is being changed usually answers it. Left unguided, an agent
   * asked to reword one button hardcodes the words and rewords them all.
   * When the instruction does say which, that answer replaces the defaults.
   */
  const shared = pins.some((pin) => (pin.usedIn ?? []).length > 0 || (pin.sourceCount ?? 1) > 1);
  const stated = shared ? statedScope(body.text, pins.map((pin) => pin.componentName)) : null;
  const sharedHint = stated
    ? statedScopeHint(stated)
    : shared
    ? `The pinned element may be one copy of a shared component. Decide whether the instruction ` +
      `means every copy or only this one. If it says ("all", "every", "just this"), do that. Otherwise: ` +
      `(1) text, labels, icons, links and data mean only this one; edit where this copy is written, ` +
      `looking in the "used in" files, nearest first, for its current text, and never replace a prop ` +
      `or children with a fixed value in the shared component. ` +
      `(2) margin, padding, gap, size, radius, shadow and typography mean every copy; edit the shared component's styles. ` +
      `(3) color means only this one when "colors" says the copies differ, applied where this copy ` +
      `is written without changing a variant other copies use, and every copy when they are the same. ` +
      OWN_COPIES_ONLY
    : "";
  const promptText =
    `${lines.join("\n")}\n\n` +
    drawingHint +
    `Open the named source file and apply this change now. ` +
    `Use the selector, source file, and captured styles — do not invent a different target. ` +
    sharedHint +
    `Do not search the rest of the repo. Do not run tests, git, or the app. ` +
    `Do not commit. Stop as soon as the edit is in the file.`;

  return { messagePath, promptText, dir };
}

/** Pen marks live on the route's region pin; the element crop does not show them. */
function drawingRegionPinIds(body: LiveMessageBody, board: Board): string[] {
  return board.pins
    .filter(
      (pin) =>
        pin.kind === "region" &&
        pin.drawings.length > 0 &&
        (body.pinIds.includes(pin.id) ||
          pin.drawings.some(
            (shape) => shape.ownerPinId !== null && body.pinIds.includes(shape.ownerPinId),
          )),
    )
    .map((pin) => pin.id);
}

function messageHasDrawings(body: LiveMessageBody, board: Board): boolean {
  if (body.drawingSummary?.trim()) return true;
  return drawingRegionPinIds(body, board).length > 0;
}

function imagePinIds(body: LiveMessageBody, board: Board): string[] {
  const ids = [...body.pinIds];
  for (const id of drawingRegionPinIds(body, board)) {
    if (!ids.includes(id)) ids.push(id);
  }
  return ids;
}

async function startViaAgent(
  id: string,
  promptText: string,
  body: LiveMessageBody,
  board: Board,
): Promise<void> {
  /* The same directory writeLiveArtifacts wrote the PNGs into. Providers that
     read files off disk take the path; Cursor takes the bytes. */
  const images = shouldAttachScreenshots(messageHasDrawings(body, board))
    ? imagesFromScreenshots(
        body.screenshots ?? {},
        imagePinIds(body, board),
        liveDir(id),
      )
    : [];
  const result = await sendToAgent({
    text: promptText,
    images,
    name: `Pinnables · ${board.title || board.id}`,
  });
  lastAgentUrl = result.url;
  /* Spread, never replace: the record carries boardId, and completion needs
     it to snapshot. */
  liveMessages.set(id, {
    ...liveMessages.get(id),
    // The run exists; whether the agent has started it is a separate question,
    // answered by the first status refresh.
    state: "starting",
    detail: null,
    /* Always "cursor" on the wire, whichever provider is live: to the
       extension this has only ever meant "the service is driving an agent
       itself" as opposed to a local CLI spawn, and renaming it would break
       every panel built against the old service. */
    transport: "cursor",
    agentId: result.agentId,
    runId: result.runId,
    url: result.url ?? undefined,
  });
  console.log(
    `live message ${id} → ${agentLabel()} ${result.runtime} ${result.mode} ${result.agentId} / ${result.runId}` +
      (result.cwd ? ` @ ${result.cwd}` : ""),
  );
}

function activeAgentRun(): LiveMessage | undefined {
  for (const msg of liveMessages.values()) {
    if (
      msg.transport === "cursor" &&
      (msg.state === "starting" || msg.state === "working") &&
      msg.runId
    ) {
      return msg;
    }
  }
  return undefined;
}

function shouldQueueAgentSend(): boolean {
  return Boolean(activeAgentRun()) || agentSendQueue.length > 0 || queueDraining;
}

function markQueued(id: string, position: number, hint?: LiveMessage): void {
  liveMessages.set(id, {
    state: "queued",
    detail:
      position <= 1
        ? "Queued — waiting for the current Cursor run to finish"
        : `Queued — ${position} sends ahead`,
    transport: "cursor",
    agentId: hint?.agentId,
    url: hint?.url ?? lastAgentUrl ?? undefined,
  });
}

function enqueueAgentSend(item: QueuedAgentSend): void {
  agentSendQueue.push(item);
  markQueued(item.id, agentSendQueue.length, activeAgentRun());
  console.log(`live message ${item.id} → queued (#${agentSendQueue.length})`);
}

async function drainAgentQueue(): Promise<void> {
  if (queueDraining) return;
  queueDraining = true;
  try {
    while (agentSendQueue.length > 0) {
      if (activeAgentRun()) break;
      const next = agentSendQueue.shift()!;
      try {
        await startViaAgent(next.id, next.promptText, next.body, next.board);
      } catch (err) {
        if (isAgentBusyError(err)) {
          // Race with Cursor — put it back at the front and wait for a tick.
          agentSendQueue.unshift(next);
          markQueued(next.id, 1, activeAgentRun());
          console.log(`live message ${next.id} → still busy, keeping queued`);
          break;
        }
        const detail = err instanceof Error ? err.message : String(err);
        console.error(`queued send ${next.id} failed:`, detail);
        liveMessages.set(next.id, {
          state: "failed",
          detail,
          transport: "cursor",
        });
      }
    }
  } finally {
    queueDraining = false;
  }
}

/**
 * Refresh every in-flight Cursor run from the API, then try to start the next
 * queued send. Driven by status GETs and a background ticker so the queue
 * drains even when nothing is polling a finished message.
 */
async function refreshActiveAgentRuns(): Promise<void> {
  const ids = [...liveMessages.entries()]
    .filter(
      ([, msg]) =>
        msg.transport === "cursor" &&
        (msg.state === "starting" || msg.state === "working") &&
        msg.agentId &&
        msg.runId,
    )
    .map(([id]) => id);
  for (const id of ids) {
    await refreshMessageStatus(id);
  }
  await drainAgentQueue();
}

function startViaLocalSpawn(id: string, promptText: string, messagePath: string): void {
  const localPrompt =
    `Read ${messagePath} and implement the change it describes. ` +
    `The file carries the pinned component's selector, source file, captured styles ` +
    `and a screenshot path. Make the change in this project's source.`;

  /*
   * PINNABLES_AGENT_CMD overrides the whole invocation (run through a shell,
   * with $PINNABLES_PROMPT and $PINNABLES_MESSAGE set). The default is the
   * Claude Code CLI in print mode, editing files without prompting.
   */
  const custom = process.env.PINNABLES_AGENT_CMD;
  const cwd = projectDir();
  /*
   * Piped rather than ignored so the run can say when it has actually begun.
   * A spawned process is not a working agent — it is a process that has yet to
   * read its prompt. The first byte it emits is the earliest honest evidence
   * that the agent is doing the work, so that is what promotes the run from
   * "starting" to "working". The output itself is drained and dropped; only
   * its existence is information here.
   */
  const stdio: ["ignore", "pipe", "pipe"] = ["ignore", "pipe", "pipe"];
  const child = custom
    ? spawn(custom, {
        cwd,
        shell: true,
        stdio,
        env: {
          ...process.env,
          PINNABLES_PROMPT: localPrompt,
          PINNABLES_MESSAGE: messagePath,
        },
      })
    : spawn("claude", ["-p", localPrompt, "--permission-mode", "acceptEdits"], {
        cwd,
        stdio,
      });

  /* Spread, never replace: the record carries boardId from startLiveMessage,
     and completion needs it to snapshot. Replacing wholesale here silently
     dropped it, and every local run finished without its version. */
  liveMessages.set(id, { ...liveMessages.get(id), state: "starting", detail: null, transport: "local" });
  const markWorking = (): void => {
    const found = liveMessages.get(id);
    if (found?.state !== "starting") return;
    liveMessages.set(id, { ...found, state: "working", detail: null, transport: "local" });
  };
  child.stdout?.on("data", markWorking);
  child.stderr?.on("data", markWorking);
  child.on("error", (err) => {
    liveMessages.set(id, {
      ...liveMessages.get(id),
      state: "failed",
      detail: `Could not start the agent: ${err.message}`,
      transport: "local",
    });
  });
  child.on("exit", (code) => {
    const found = liveMessages.get(id);
    if (found?.state === "failed") return;
    if (code !== 0) {
      liveMessages.set(id, {
        ...found,
        state: "failed",
        detail: `Agent exited with code ${code ?? "unknown"}`,
        transport: "local",
      });
      return;
    }
    /*
     * Snapshot before "done" is visible. The extension mints the version key
     * the moment it sees done, and a key must never name a snapshot that is
     * still being written — so completion waits on the patch. A snapshot
     * failure (not a git tree) downgrades gracefully: the run is still done,
     * there is simply no way back to it, same as before versions existed.
     */
    void (async () => {
      const boardId = found?.boardId;
      if (boardId) {
        try {
          await snapshotVersion({ boardId, messageId: id, pinIds: [], baseline: false });
          console.log(`snapshot ${id} on completion`);
        } catch (err) {
          console.error(`snapshot ${id} failed:`, err instanceof Error ? err.message : err);
        }
      }
      liveMessages.set(id, { ...found, state: "done", detail: null, transport: "local" });
    })();
  });
  console.log(`live message ${id} → local spawn ${messagePath}`);
  void promptText;
}

/**
 * The tree as it stands before this chapter's first run touches it — version
 * 1, the original. Taken before a run starts because completion is too late:
 * by then the original is gone. Once per chapter (per HEAD); a commit opens
 * the next chapter and the next first run takes its baseline. A failure (no
 * git) only means the rail never appears, which /health already explains.
 */
async function ensureChapterBaseline(boardId: string): Promise<void> {
  try {
    if (!(await readChapterBaseline())) {
      const meta = await snapshotVersion({
        boardId,
        messageId: "baseline",
        pinIds: [],
        baseline: true,
      });
      console.log(`chapter baseline ${meta.messageId}`);
    }
  } catch {
    /* Not a git tree — versions are off and /health says so. */
  }
}

async function startLiveMessage(body: LiveMessageBody): Promise<string> {
  const board = BoardSchema.parse(body.board);
  assertPlainPinIds(board, body.pinIds);
  const pins = body.pinIds
    .map((pinId) => board.pins.find((pin) => pin.id === pinId))
    .filter((pin): pin is Board["pins"][number] => pin !== undefined);
  if (pins.length === 0) throw new Error("No pins found for this message");

  liveCounter += 1;
  const id = `msg-${Date.now().toString(36)}${liveCounter.toString(36)}`;
  const { messagePath, promptText } = await writeLiveArtifacts(body, board, pins, id);

  await ensureChapterBaseline(board.id);

  liveMessages.set(id, { state: "starting", detail: null, boardId: board.id });

  if (agentConfigured()) {
    const queuedItem: QueuedAgentSend = { id, promptText, body, board };
    if (shouldQueueAgentSend()) {
      enqueueAgentSend(queuedItem);
      return id;
    }
    try {
      await startViaAgent(id, promptText, body, board);
      return id;
    } catch (err) {
      if (isAgentBusyError(err)) {
        enqueueAgentSend(queuedItem);
        return id;
      }
      const detail = err instanceof Error ? err.message : String(err);
      console.error(`${agentLabel()} send failed for ${id}, falling back to local:`, detail);
      // If the user picked an agent, a silent local fallback is confusing —
      // only fall back when explicitly allowed. The older Cursor-specific name
      // still works; it always described this behavior rather than Cursor's.
      if (
        process.env.PINNABLES_AGENT_FALLBACK_LOCAL === "1" ||
        process.env.PINNABLES_CURSOR_FALLBACK_LOCAL === "1"
      ) {
        startViaLocalSpawn(id, promptText, messagePath);
        return id;
      }
      liveMessages.set(id, {
        state: "failed",
        detail,
        transport: "cursor",
      });
      throw err;
    }
  }

  startViaLocalSpawn(id, promptText, messagePath);
  return id;
}

async function refreshMessageStatus(id: string): Promise<LiveMessage | null> {
  const found = liveMessages.get(id);
  if (!found) return null;
  if (found.state === "queued") return found;
  if (found.transport !== "cursor" || !found.agentId || !found.runId) return found;
  if (found.state !== "working" && found.state !== "starting") return found;

  try {
    const status: AgentStatus = await statusFromAgent(found.agentId, found.runId);
    const next: LiveMessage = {
      ...found,
      state: status.state,
      detail: status.detail,
      url: status.url ?? found.url,
      edited: status.edited || found.edited || undefined,
      /* Cursor knows its agent id when the send returns. The local agents only
         learn theirs once the run starts talking — a session, a thread — so the
         record adopts whatever the status now knows and stops reporting the
         placeholder the send had to invent. */
      agentId: status.agentId ?? found.agentId,
    };
    /*
     * A local-runtime Cursor agent edits this working tree, so its completion
     * is snapshot the same way the local spawn's is — before "done" is
     * visible, because the extension mints the key on first sight of done.
     * (A cloud run edits a remote VM; snapshotting here would record nothing,
     * but it is harmless and keeps the two paths identical.)
     */
    /* found.state is starting|working here (guard above), so this fires once. */
    if (next.state === "done" && found.boardId) {
      try {
        await snapshotVersion({
          boardId: found.boardId,
          messageId: id,
          pinIds: [],
          baseline: false,
        });
        console.log(`snapshot ${id} on completion`);
      } catch (err) {
        console.error(`snapshot ${id} failed:`, err instanceof Error ? err.message : err);
      }
    }
    liveMessages.set(id, next);
    if (next.url) lastAgentUrl = next.url;
    if (next.state === "done" || next.state === "failed") {
      void drainAgentQueue();
    }
    return next;
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    const next: LiveMessage = { ...found, state: "failed", detail };
    liveMessages.set(id, next);
    void drainAgentQueue();
    return next;
  }
}

/* --------------------------------------------------------------- board push */

interface PushBoardBody {
  board: unknown;
  screenshots?: Record<string, string>;
}

/**
 * Full-board handoff without clipboard. Materialize to disk (MCP / files still
 * work) and create or follow up a Cursor agent with the brief inlined.
 */
async function pushBoard(body: PushBoardBody): Promise<{
  messageId: string;
  boardDir: string;
  agentId?: string;
  runId?: string;
  url?: string;
  pointer: string;
  transport: "cursor" | "clipboard";
  state?: LiveMessage["state"];
}> {
  const board = BoardSchema.parse(body.board);
  const screenshots = body.screenshots ?? {};
  const dir = await materialize(board, screenshots);
  const pointer = `Load Pinnables board "${board.id}" and implement it.`;

  if (!agentConfigured()) {
    return { messageId: "", boardDir: dir, pointer, transport: "clipboard" };
  }

  const brief = renderBoardManifest(board, projectDir(), pageFilesOnBoard(board, projectDir()));
  const pinBlocks = board.pins
    .slice()
    .sort((a, b) => a.order - b.order)
    .map((pin) => {
      const shot = join(dir, "pins", `${pin.id}.png`);
      return renderPinContext(board, pin, shot, projectDir(), pageFilesFor(pin, projectDir()));
    })
    .join("\n\n");

  const promptText =
    `Implement this Pinnables annotation board.\n\n` +
    `${brief}\n\n` +
    `---\n\n` +
    `## Full pin context\n\n` +
    `${pinBlocks}\n\n` +
    `Work from the relationships and requested values. Do not ask for the board id — ` +
    `everything you need is above. Prefer editing the named source files.`;

  liveCounter += 1;
  const id = `msg-${Date.now().toString(36)}${liveCounter.toString(36)}`;
  /*
   * A board push is a run like any other: it gets the chapter baseline
   * before it starts and a record that knows its board, so completion can
   * snapshot and the pins it touched can mint the same key.
   */
  await ensureChapterBaseline(board.id);
  liveMessages.set(id, { state: "starting", detail: null, boardId: board.id });
  // Same shape as live messages so queue drain can call startViaAgent.
  const queueBody: LiveMessageBody = {
    text: promptText,
    board,
    pinIds: board.pins.map((p) => p.id),
    screenshots,
  };
  const queuedItem: QueuedAgentSend = {
    id,
    promptText,
    body: queueBody,
    board,
  };

  const finishFromLive = (): {
    messageId: string;
    boardDir: string;
    agentId?: string;
    runId?: string;
    url?: string;
    pointer: string;
    transport: "cursor";
    state?: LiveMessage["state"];
  } => {
    const status = liveMessages.get(id);
    return {
      messageId: id,
      boardDir: dir,
      agentId: status?.agentId,
      runId: status?.runId,
      url: status?.url ?? lastAgentUrl ?? undefined,
      pointer,
      transport: "cursor",
      state: status?.state,
    };
  };

  if (shouldQueueAgentSend()) {
    // startViaAgent expects LiveMessageBody.pinIds for images — already set.
    // Override send path: queue uses startViaAgent which re-reads screenshots.
    enqueueAgentSend(queuedItem);
    return finishFromLive();
  }

  try {
    // Prefer the same path as live messages so queue drain stays uniform.
    await startViaAgent(id, promptText, queueBody, board);
    return finishFromLive();
  } catch (err) {
    if (isAgentBusyError(err)) {
      enqueueAgentSend(queuedItem);
      return finishFromLive();
    }
    throw err;
  }
}

const server = createServer((req, res) => {
  void (async () => {
    if (!callerAllowed(req)) {
      console.warn(
        `refused ${req.method} ${req.url} from origin ${JSON.stringify(req.headers.origin)}` +
          ` host ${JSON.stringify(req.headers.host)}`,
      );
      return send(res, 403, { error: "Web pages cannot call the Pinnables service" });
    }
    const origin = req.headers.origin;
    if (origin !== undefined && !(await extensionAllowed(origin))) {
      const error =
        `Another extension already uses this Pinnables service. If you reinstalled ` +
        `Pinnables, delete ${trustedExtensionFile()} and restart the service.`;
      console.warn(`refused ${req.method} ${req.url} from ${origin}: ${error}`);
      return send(res, 403, { error });
    }
    /* Granted only past that check, so a refused page cannot even read its
       refusal. The extension is the one browser caller left. */
    res.setHeader("access-control-allow-origin", "*");
    res.setHeader("access-control-allow-headers", "content-type");
    res.setHeader("access-control-allow-methods", "GET,POST,OPTIONS");
    if (req.method === "OPTIONS") return send(res, 204, {});

    const url = new URL(req.url ?? "/", `http://${HOST}:${PORT}`);

    if (req.method === "GET" && url.pathname === "/health") {
      /* Served from the last real send or poll — /health itself never calls
         an agent's API. The panel keys "set up" off `configured`; `ok` is
         best-effort connectivity that real traffic keeps honest. */
      const health = agentStatusSnapshot();
      const stickyAgentId = agentConfigured() ? await readStickyAgentId() : null;
      /* Only Cursor's cloud runtime hosts a page to link to. The local agents
         put their work in the working tree instead, so there is nothing to
         open and the panel's link stays hidden. */
      const agentUrl =
        lastAgentUrl ?? (stickyAgentId ? agentUrlFor(stickyAgentId) : null);
      /* Versions need a git working tree. Reported so the extension can hide
         the rail rather than offer keys that would not work. The head is the
         chapter: everything stamped with an older one has been absorbed by a
         commit, and the extension quiets those keys and rows. Served from the
         last refresh rather than awaited — /health must stay inside the
         extension's abort budget — with a refresh kicked so a moved HEAD is
         at most one poll stale. */
      const versions = versionsHealthSnapshot();
      void refreshVersionsHealth().catch(() => {});
      const status = {
        configured: agentConfigured(),
        ok: health.ok,
        detail: health.detail,
        runtime: health.runtime,
        cwd: health.cwd,
        agentId: stickyAgentId,
        agentUrl,
        queueLength: agentSendQueue.length,
      };
      return send(res, 200, {
        ok: true,
        home: pinnablesHome(),
        versions,
        /* `cursor` is the shape every shipped panel reads, so it keeps its
           name and is filled from whichever provider is live. `agent` is the
           same status plus who is actually answering, for panels that learn
           to ask. Dropping the old key would blank the ready state on any
           extension built before this change. */
        cursor: status,
        agent: {
          ...status,
          kind: agentKind(),
          label: agentLabel(),
          model: agentModel(),
          setupHint: agentSetupHint(),
          installHint: agentInstallHint(),
        },
      });
    }

    if (req.method === "POST" && url.pathname === "/messages") {
      try {
        const body = (await readBody(req)) as LiveMessageBody;
        const messageId = await startLiveMessage(body);
        const status = liveMessages.get(messageId);
        return send(res, 200, {
          messageId,
          transport: status?.transport ?? null,
          url: status?.url ?? lastAgentUrl ?? null,
          state: status?.state ?? null,
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        console.error("live message failed:", message);
        return send(res, 400, { error: message });
      }
    }

    const liveMatch = /^\/messages\/([^/]+)$/.exec(url.pathname);
    if (req.method === "GET" && liveMatch) {
      let found = await refreshMessageStatus(liveMatch[1]);
      if (!found) return send(res, 404, { error: "Unknown message" });
      /*
       * Always refresh siblings. A later send's poll used to skip this when
       * it was still working, so the first run could finish (files landed)
       * and stay Working forever because nothing asked after its own poll
       * was stolen.
       */
      await refreshActiveAgentRuns();
      found = liveMessages.get(liveMatch[1]) ?? found;
      /* Which agent runs it: transport says "cursor" for every provider, and
         the extension polls a run on this machine faster than Cursor's. */
      return send(res, 200, { ...found, agent: agentKind() });
    }

    /*
     * Versions. Snapshot records the working tree as it stands; restore puts it
     * back. Both are scoped to a board because that is where the patches live.
     */
    const snapMatch = /^\/versions\/([^/]+)\/snapshot$/.exec(url.pathname);
    if (req.method === "POST" && snapMatch) {
      try {
        const body = (await readBody(req)) as {
          boardId: string;
          pinIds?: string[];
          baseline?: boolean;
        };
        const meta = await snapshotVersion({
          boardId: body.boardId,
          messageId: snapMatch[1],
          pinIds: body.pinIds ?? [],
          baseline: body.baseline,
        });
        console.log(`snapshot ${meta.messageId} — ${meta.files.length} files`);
        return send(res, 200, { ok: true, ...meta });
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        console.error("snapshot failed:", message);
        return send(res, 400, { error: message });
      }
    }

    const restoreMatch = /^\/versions\/([^/]+)\/restore$/.exec(url.pathname);
    if (req.method === "POST" && restoreMatch) {
      try {
        const body = (await readBody(req)) as { boardId: string; fromMessageId?: string | null };
        const result = await restoreVersion({
          boardId: body.boardId,
          messageId: restoreMatch[1],
          fromMessageId: body.fromMessageId ?? null,
        });
        console.log(
          `restored ${restoreMatch[1]} — ${result.files.length} files` +
            (result.conflicts.length ? `, ${result.conflicts.length} overwritten` : ""),
        );
        return send(res, 200, result);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        console.error("restore failed:", message);
        return send(res, 400, { error: message });
      }
    }

    const listMatch = /^\/versions\/([^/]+)$/.exec(url.pathname);
    if (req.method === "GET" && listMatch) {
      try {
        /* Snapshots are project-scoped now; the path segment is history. */
        return send(res, 200, { versions: await listVersions() });
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        return send(res, 400, { error: message });
      }
    }

    const match = /^\/boards\/([^/]+)\/materialize$/.exec(url.pathname);
    if (req.method === "POST" && match) {
      try {
        const body = (await readBody(req)) as {
          board: unknown;
          screenshots?: Record<string, string>;
        };
        const board = BoardSchema.parse(body.board);
        const dir = await materialize(board, body.screenshots ?? {});
        console.log(`materialized "${board.id}" — ${board.pins.length} pins → ${dir}`);
        return send(res, 200, {
          pointer: `Load Pinnables board "${board.id}" and implement it.`,
          boardDir: dir,
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        console.error("materialize failed:", message);
        return send(res, 400, { error: message });
      }
    }

    const pushMatch = /^\/boards\/([^/]+)\/push$/.exec(url.pathname);
    if (req.method === "POST" && pushMatch) {
      try {
        const body = (await readBody(req)) as PushBoardBody;
        const result = await pushBoard(body);
        console.log(
          `pushed board → ${result.transport}` +
            (result.agentId ? ` agent ${result.agentId}` : ""),
        );
        return send(res, 200, result);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        console.error("board push failed:", message);
        return send(res, 400, { error: message });
      }
    }

    send(res, 404, { error: "Not found" });
  })();
});

/*
 * Resolve the agent before anything else. A typo in PINNABLES_AGENT that
 * quietly fell back to Cursor would send every pin to the wrong place with no
 * hint as to why, so it is fatal here instead.
 */
try {
  agentKind();
} catch (err) {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
}

/*
 * A warmed agent process is a child of this one and must not outlive it.
 * Exiting (rather than dying of the signal) also runs the SDK's own exit hook,
 * which ends a process still in its warm-up.
 */
for (const [signal, code] of [
  ["SIGINT", 130],
  ["SIGTERM", 143],
] as const) {
  process.once(signal, () => {
    closeWarmAgents();
    process.exit(code);
  });
}

/*
 * Started by the MCP server an agent opened (packages/mcp-server/src/
 * launcher.ts), the service lives as long as that agent does. The IPC channel
 * closes however the MCP server ends, even when it is killed outright, so a
 * closed agent never leaves the port taken.
 */
if (process.send) {
  process.once("disconnect", () => {
    closeWarmAgents();
    process.exit(0);
  });
}

/*
 * The first versions refresh happens before the port opens, so no request can
 * ever see the cache's cold-start placeholder: a git tree answers ok from the
 * first poll, and a non-git project never flashes a rail it would then take
 * back. refreshVersionsHealth swallows git failures into its result, so this
 * cannot reject.
 */
void refreshVersionsHealth().finally(() => {
  server.listen(PORT, HOST, () => {
    console.log(`pinnables service on http://${HOST}:${PORT}`);
    console.log(`boards → ${pinnablesHome()}`);
    const model = agentModel();
    const modelNote = model ? ` on ${model}` : "";
    if (agentConfigured()) {
      if (agentRuntime() === "local") {
        console.log(`${agentLabel()}${modelNote}: edits ${projectDir()}`);
      } else {
        console.log(`${agentLabel()}${modelNote}: configured (Send will push to remote)`);
      }
    } else {
      console.log(`${agentLabel()}: set CURSOR_API_KEY to enable one-click Send`);
    }
    /* Start the agent now, so the first Send does not pay for it. Only the
       providers that can are affected (Claude Code); the rest ignore it. */
    if (agentConfigured()) prewarmAgent();
    // Keep the queue moving when the extension is not polling a finished run.
    if (agentConfigured()) {
      setInterval(() => {
        void refreshActiveAgentRuns().catch((err) => {
          console.error(
            "queue tick failed:",
            err instanceof Error ? err.message : String(err),
          );
        });
      }, 2_500);
    }
  });
});
