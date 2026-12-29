import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, realpathSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join, parse, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/*
 * When an agent starts this MCP server, the server starts the local service
 * the extension talks to. That is what lets setup be one command: nobody runs
 * the service by hand, and it stops when the agent closes.
 */

type Agent = "claude" | "codex" | "cursor";

export type LaunchPlan =
  | { start: true; projectDir: string; env: Record<string, string> }
  | { start: false; reason: string };

/*
 * Set by the agent that started this server, for its own session. A Claude
 * Code that sees CLAUDECODE refuses to start inside another one, and the rest
 * would tie the service's agent to the session that started it.
 */
const PARENT_SESSION_VARS = new Set([
  "CLAUDECODE",
  "CLAUDE_PID",
  "CLAUDE_CODE_ENTRYPOINT",
  "CLAUDE_CODE_SESSION_ID",
  "CLAUDE_CODE_SSE_PORT",
]);

const DEFAULT_PORT = 4573;

/** How often an agent waiting on another agent's service checks it is still up. */
const TAKEOVER_CHECK_MS = 3000;

function isDirectory(path: string): boolean {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}

function realOrSelf(path: string): string {
  try {
    return realpathSync(path);
  } catch {
    return path;
  }
}

/** The home folder and the filesystem root are never an app, even when named. */
export function isHomeOrRoot(dir: string, home: string): boolean {
  const homes = new Set([resolve(home), realOrSelf(resolve(home))]);
  return dir === parse(dir).root || homes.has(dir) || homes.has(realOrSelf(dir));
}

/** A folder with a package.json or a .git. */
export function looksLikeApp(dir: string): boolean {
  return existsSync(join(dir, "package.json")) || existsSync(join(dir, ".git"));
}

/**
 * Whether to start the service for `projectDir`, and with what environment.
 * The agent may have been opened anywhere, and the service runs an agent that
 * edits files, so it only starts for a folder that is plainly an app, or one
 * the user named. The home folder and the filesystem root are never it.
 */
export function planServiceLaunch(input: {
  env: Record<string, string | undefined>;
  projectDir: string;
  home: string;
}): LaunchPlan {
  const { env } = input;
  if (env.PINNABLES_AUTOSTART === "0") {
    return { start: false, reason: "PINNABLES_AUTOSTART=0, so the service is yours to start." };
  }

  const named = env.PINNABLES_PROJECT_DIR?.trim();
  const dir = resolve(input.projectDir);
  if (!isDirectory(dir)) {
    const what = named ? `PINNABLES_PROJECT_DIR is "${named}", which` : dir;
    return { start: false, reason: `${what} is not a folder, so the service was not started.` };
  }

  const open = "Open your agent in your app's folder, or set PINNABLES_PROJECT_DIR to it.";
  if (isHomeOrRoot(dir, input.home)) {
    return { start: false, reason: `Not starting the service in ${dir}. ${open}` };
  }
  if (!named && !looksLikeApp(dir)) {
    return {
      start: false,
      reason: `${dir} has no package.json or .git, so it doesn't look like an app. ${open}`,
    };
  }

  const childEnv: Record<string, string> = {};
  for (const [key, value] of Object.entries(env)) {
    if (value !== undefined && !PARENT_SESSION_VARS.has(key)) childEnv[key] = value;
  }
  childEnv.PINNABLES_PROJECT_DIR = dir;
  return { start: true, projectDir: dir, env: childEnv };
}

/**
 * The agent to make edits with, from the name the agent gave in the MCP
 * handshake. Setup always says which (PINNABLES_AGENT); this covers configs
 * written by hand, which would otherwise fall back to Cursor.
 */
export function agentForClient(clientName: string | undefined): Agent | null {
  const name = clientName?.toLowerCase() ?? "";
  if (name.includes("claude")) return "claude";
  if (name.includes("codex")) return "codex";
  if (name.includes("cursor")) return "cursor";
  return null;
}

/**
 * The service's entry file, found from this server's own location: next to
 * it in the published package, or in the service package in this repo.
 */
export function serviceEntryFor(selfUrl: string): string | null {
  const candidates = fileURLToPath(selfUrl).endsWith(".ts")
    ? ["../../service/src/index.ts"]
    : ["./service.js", "../../service/dist/index.js"];
  for (const relative of candidates) {
    const path = fileURLToPath(new URL(relative, selfUrl));
    if (existsSync(path)) return path;
  }
  return null;
}

/** The folder a service already on `port` edits, or null when none answers. */
async function runningService(port: number): Promise<{ cwd: string | null } | null> {
  try {
    const res = await fetch(`http://127.0.0.1:${port}/health`, {
      signal: AbortSignal.timeout(1500),
    });
    if (!res.ok) return null;
    const body = (await res.json()) as {
      ok?: boolean;
      agent?: { cwd?: string | null };
      cursor?: { cwd?: string | null };
    };
    if (body?.ok !== true) return null;
    return { cwd: body.agent?.cwd ?? body.cursor?.cwd ?? null };
  } catch {
    return null;
  }
}

function startService(entry: string, projectDir: string, env: Record<string, string>): ChildProcess {
  /* Source runs need the same loader this server runs under; built files do
     not, and passing flags like --inspect on would clash. */
  const args = entry.endsWith(".ts") ? [...process.execArgv, entry] : [entry];
  const child = spawn(process.execPath, args, {
    cwd: projectDir,
    env,
    /* This process's stdout carries the MCP conversation, and one stray line
       breaks the agent's connection, so the service logs to stderr. The IPC
       channel is how the service knows to stop: it closes however this
       process ends, even when it is killed outright. */
    stdio: ["ignore", 2, 2, "ipc"],
  });
  /* Never what keeps this process alive: it exits when the agent closes it. */
  child.unref();
  child.channel?.unref();
  process.once("exit", () => child.kill());
  return child;
}

/**
 * Start the local service for the folder this server runs in, unless one is
 * already up or the folder isn't an app. Says why on stderr either way, which
 * the agent keeps in its MCP log.
 */
export async function autostartService(opts: {
  clientName: string | undefined;
  projectDir: string;
  serviceEntry: string | null;
  env?: Record<string, string | undefined>;
  home?: string;
  log?: (line: string) => void;
}): Promise<ChildProcess | null> {
  const log = opts.log ?? ((line: string) => process.stderr.write(`pinnables: ${line}\n`));
  const env = opts.env ?? process.env;
  const plan = planServiceLaunch({ env, projectDir: opts.projectDir, home: opts.home ?? homedir() });
  if (!plan.start) {
    log(plan.reason);
    return null;
  }
  if (!plan.env.PINNABLES_AGENT) {
    const agent = agentForClient(opts.clientName);
    if (agent) plan.env.PINNABLES_AGENT = agent;
  }

  if (!opts.serviceEntry) {
    log("Couldn't find the Pinnables service next to this server, so it was not started.");
    return null;
  }
  const entry = opts.serviceEntry;
  const port = Number(env.PINNABLES_PORT) || DEFAULT_PORT;
  const running = await runningService(port);
  if (!running) {
    log(`starting the local service for ${plan.projectDir}`);
    return startService(entry, plan.projectDir, plan.env);
  }

  const elsewhere = running.cwd && realOrSelf(running.cwd) !== realOrSelf(plan.projectDir);
  log(
    elsewhere
      ? `Pinnables is already running for ${running.cwd}. It starts here once the agent there closes.`
      : "Pinnables is already running for this folder.",
  );
  /* That service stops with the agent that started it. This agent is still
     open, so it starts its own then, and Pinnables stays up while any agent
     is. One port means one service at a time. */
  const watch = setInterval(() => {
    void runningService(port).then((stillRunning) => {
      if (stillRunning) return;
      clearInterval(watch);
      log(`starting the local service for ${plan.projectDir}`);
      startService(entry, plan.projectDir, plan.env);
    });
  }, TAKEOVER_CHECK_MS);
  watch.unref();
  return null;
}
