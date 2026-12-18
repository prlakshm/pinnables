import { readFile, writeFile, readdir, rename, mkdir } from "node:fs/promises";
import { homedir } from "node:os";
import { join, resolve, isAbsolute, sep } from "node:path";
import { BoardSchema, ProjectSchema, type Board, type Project } from "./schema.js";

/**
 * Board root. Defaults to ~/.pinnables so nothing lands in the user's git
 * tree; PINNABLES_HOME points it at fixtures during development.
 */
export function pinnablesHome(): string {
  const override = process.env.PINNABLES_HOME;
  return override ? resolve(override) : join(homedir(), ".pinnables");
}

function boardsDir(): string {
  return join(pinnablesHome(), "boards");
}

/**
 * A board id becomes a folder name and arrives in a request body, so it must
 * be a plain name before it is joined into a path: "../" in an id would write
 * the board anywhere the user can. The extension mints board-<base36>, so
 * letters, digits, - and _ lose nothing real.
 */
const PLAIN_BOARD_ID = /^[A-Za-z0-9_-]+$/;

export function boardDir(boardId: string): string {
  if (!PLAIN_BOARD_ID.test(boardId)) {
    throw new Error(
      `Board id ${JSON.stringify(boardId)} is not a plain name (letters, digits, - and _ only)`,
    );
  }
  return join(boardsDir(), boardId);
}

/**
 * Screenshot paths are stored relative to the board directory so a board
 * stays portable. Agents need absolute paths to read them. The stored path
 * comes from the page, so one that is absolute or climbs out of the board's
 * folder is refused rather than handed to an agent to open.
 */
export function resolveAsset(boardId: string, assetPath: string): string {
  const dir = boardDir(boardId);
  const path = resolve(dir, assetPath);
  if (isAbsolute(assetPath) || !path.startsWith(dir + sep)) {
    throw new Error(`Asset path ${JSON.stringify(assetPath)} is not inside board ${boardId}`);
  }
  return path;
}

export async function listBoardIds(): Promise<string[]> {
  try {
    const entries = await readdir(boardsDir(), { withFileTypes: true });
    /* A folder whose name boardDir would refuse is not a board, and skipping
       it keeps one stray folder from failing the whole list. */
    return entries
      .filter((e) => e.isDirectory() && PLAIN_BOARD_ID.test(e.name))
      .map((e) => e.name)
      .sort();
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw err;
  }
}

export async function readBoard(boardId: string): Promise<Board | null> {
  try {
    const raw = await readFile(join(boardDir(boardId), "board.json"), "utf8");
    return BoardSchema.parse(JSON.parse(raw));
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw err;
  }
}

export async function readAllBoards(): Promise<Board[]> {
  const ids = await listBoardIds();
  const boards = await Promise.all(ids.map(readBoard));
  return boards.filter((b): b is Board => b !== null);
}

/** Write via temp file + rename so a crash can't leave a half-written board. */
export async function writeBoard(board: Board): Promise<void> {
  const dir = boardDir(board.id);
  await mkdir(dir, { recursive: true });
  const target = join(dir, "board.json");
  const temp = `${target}.${process.pid}.tmp`;
  await writeFile(temp, `${JSON.stringify(board, null, 2)}\n`, "utf8");
  await rename(temp, target);
}

export async function readProject(projectId: string): Promise<Project | null> {
  try {
    const raw = await readFile(join(pinnablesHome(), "projects", `${projectId}.json`), "utf8");
    return ProjectSchema.parse(JSON.parse(raw));
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw err;
  }
}
