import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { delimiter, dirname, join } from "node:path";

import { isHomeOrRoot, looksLikeApp } from "./launcher.js";

/*
 * `npx pinnables setup`, step two of installing. Run once in the app's
 * folder, it adds Pinnables to the agent. From then on, opening the agent
 * there starts Pinnables too (see launcher.ts).
 */

type Agent = "claude" | "codex" | "cursor";

const LABELS: Record<Agent, string> = { claude: "Claude Code", codex: "Codex", cursor: "Cursor" };

/** The terminal, as setup sees it. Tests stand in a fake one. */
export interface SetupIO {
  cwd: string;
  home: string;
  /** This package's version, pinned in everything setup writes. */
  version: string;
  /** Whether a command is on PATH. */
  has(command: string): boolean;
  /** Run a command, its output shown unless quiet. Returns its exit status. */
  run(command: string, args: string[], opts: { cwd: string; quiet?: boolean }): number;
  log(line: string): void;
}

export function setup(args: string[], io: SetupIO): number {
  const app = io.cwd;
  if (isHomeOrRoot(app, io.home) || !looksLikeApp(app)) {
    io.log("Run this in your app's folder, the one with package.json.");
    return 1;
  }

  const asked = args[0];
  if (asked !== undefined && !(asked in LABELS)) {
    io.log(`There's no agent called "${asked}". Use claude, codex or cursor.`);
    return 1;
  }
  const agents: Agent[] = asked
    ? [asked as Agent]
    : (["claude", "codex"] as const).filter((command) => io.has(command));
  if (agents.length === 0) {
    io.log("Couldn't find Claude Code or Codex on this computer.");
    io.log("Using Cursor? Run: npx pinnables setup cursor");
    return 1;
  }

  /* Pinned, so the agent never picks up a new release on its own. Downloaded
     now, where waiting is fine: the agent runs this exact command as it
     starts, and finds it ready instead of waiting on npm. */
  const spec = `pinnables@${io.version}`;
  io.log(`Getting ${spec} ready. The first time can take a minute.`);
  if (io.run("npx", ["-y", spec, "--version"], { cwd: app }) !== 0) {
    io.log(`Couldn't download ${spec}. Check your connection, then run this again.`);
    return 1;
  }

  for (const agent of agents) {
    const added = agent === "cursor" ? addToCursor(app, spec, io) : addWithCli(agent, app, spec, io);
    if (!added) return 1;
    /* Codex keeps one list of servers for every folder; the others keep one
       per app. */
    io.log(
      agent === "codex"
        ? "Added Pinnables to Codex. It starts whenever you open Codex in an app."
        : `Added Pinnables to ${LABELS[agent]} for ${app}.`,
    );
  }
  io.log("");
  io.log("Next: add the Pinnables extension in Chrome, then open your agent in this folder.");
  if (agents.includes("cursor")) {
    io.log("Cursor also needs CURSOR_API_KEY set in your shell before you open it.");
  }
  return 0;
}

function addWithCli(agent: "claude" | "codex", app: string, spec: string, io: SetupIO): boolean {
  const env = `PINNABLES_AGENT=${agent}`;
  /* Setup run again (to update) replaces its entry rather than failing on a
     name already taken. Quiet, because the first time there is nothing to
     remove and the CLI says so. */
  const [remove, add] =
    agent === "claude"
      ? [
          ["mcp", "remove", "pinnables", "--scope", "local"],
          ["mcp", "add", "pinnables", "--scope", "local", "-e", env, "--", "npx", "-y", spec],
        ]
      : [
          ["mcp", "remove", "pinnables"],
          ["mcp", "add", "pinnables", "--env", env, "--", "npx", "-y", spec],
        ];
  io.run(agent, remove, { cwd: app, quiet: true });
  if (io.run(agent, add, { cwd: app }) === 0) return true;
  io.log(`Couldn't add Pinnables to ${LABELS[agent]}. Its message is above.`);
  return false;
}

function addToCursor(app: string, spec: string, io: SetupIO): boolean {
  const file = join(app, ".cursor", "mcp.json");
  let config: { mcpServers?: Record<string, unknown> } = {};
  if (existsSync(file)) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(readFileSync(file, "utf8"));
    } catch {
      parsed = null;
    }
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      io.log(`${file} isn't valid JSON, so it was left alone. Fix it, then run this again.`);
      return false;
    }
    config = parsed as typeof config;
  }
  config.mcpServers = {
    ...config.mcpServers,
    pinnables: {
      command: "npx",
      args: ["-y", spec],
      /* Cursor fills in ${workspaceFolder} with the folder that holds this
         file, which is the app. No key goes in: the file may be committed. */
      env: { PINNABLES_AGENT: "cursor", PINNABLES_PROJECT_DIR: "${workspaceFolder}" },
    },
  };
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(config, null, 2)}\n`);
  return true;
}

function onPath(command: string): boolean {
  const extensions = process.platform === "win32" ? ["", ".cmd", ".exe"] : [""];
  return (process.env.PATH ?? "")
    .split(delimiter)
    .some((dir) => dir && extensions.some((ext) => existsSync(join(dir, command + ext))));
}

/** The real terminal. */
export function terminalIO(version: string): SetupIO {
  return {
    cwd: process.cwd(),
    home: homedir(),
    version,
    has: onPath,
    run: (command, args, opts) =>
      spawnSync(command, args, {
        cwd: opts.cwd,
        stdio: opts.quiet ? "ignore" : "inherit",
        /* npx, claude and codex are .cmd files on Windows. */
        shell: process.platform === "win32",
      }).status ?? 1,
    log: (line) => console.log(line),
  };
}
