import { realpathSync, statSync } from "node:fs";
import { isAbsolute, join, sep } from "node:path";
import type { Board, Pin } from "./schema.js";

/**
 * Which file a plain HTML page is, worked out from its address.
 *
 * A page built without the plugin carries no stamp, so its pins used to say
 * `source unresolved`. For a static page the file is usually where the address
 * says: `/textile/` is `textile/index.html` in the project, or in the folder
 * the project serves from.
 *
 * Node only, like `storage.ts`, so it is its own entry point
 * (`@pinnables/shared/page-files`) and never reaches the extension bundle.
 *
 * The address comes from the page, so it is not trusted. Nothing is ever read:
 * a candidate is only asked whether it exists and where it really is, and one
 * that is not a file inside the project, links followed, is dropped.
 */

/** Where a project keeps pages it serves as they are. Build output is not here on purpose. */
const SERVED_FROM = ["", "public", "static", "src", "www", "site", "docs"];

/** Only pages served from this machine: anything else is not this project's page. */
function onThisMachine(hostname: string): boolean {
  return (
    hostname === "localhost" ||
    hostname.endsWith(".localhost") ||
    hostname === "[::1]" ||
    hostname === "0.0.0.0" ||
    /^127(\.\d{1,3}){3}$/.test(hostname)
  );
}

/** `/textile/` → `textile/index.html`, `textile.html`. Null when the path is not a plain one. */
function candidatePaths(pathname: string): string[] | null {
  let decoded: string;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  if (/[\\\0]/.test(decoded)) return null;
  const parts = decoded.split("/").filter((part) => part !== "");
  if (parts.some((part) => part === "." || part === "..")) return null;
  const path = parts.join("/");
  if (/\.html?$/i.test(path)) return [path];
  return path === "" ? ["index.html"] : [`${path}/index.html`, `${path}.html`];
}

/**
 * The files in `project` that the page at `url` could be: one or two, as
 * absolute paths, or none when there is no telling.
 */
export function findPageFiles(url: string, project: string | undefined): string[] {
  if (!project || !isAbsolute(project)) return [];
  let address: URL;
  try {
    address = new URL(url);
  } catch {
    return [];
  }
  if (!/^https?:$/.test(address.protocol) || !onThisMachine(address.hostname)) return [];
  const paths = candidatePaths(address.pathname);
  if (!paths) return [];

  let root: string;
  try {
    root = realpathSync(project);
  } catch {
    return [];
  }
  const found = new Map<string, string>();
  for (const folder of SERVED_FROM) {
    for (const path of paths) {
      const file = join(project, folder, path);
      try {
        if (!statSync(file).isFile()) continue;
        const real = realpathSync(file);
        if (real.startsWith(root + sep) && !found.has(real)) found.set(real, file);
      } catch {
        // Not there.
      }
    }
  }
  return found.size >= 1 && found.size <= 2 ? [...found.values()] : [];
}

/**
 * The page files for one pin. Only an element with no stamp needs them, and an
 * element a component drew is not written in any HTML file.
 */
export function pageFilesFor(pin: Pin, project: string | undefined): string[] {
  if (pin.kind === "region" || pin.sourceFile || pin.componentName) return [];
  return findPageFiles(pin.url, project);
}

/** `pageFilesFor` for every pin on a board that has any, by pin id. */
export function pageFilesOnBoard(board: Board, project: string | undefined): Record<string, string[]> {
  const byPin: Record<string, string[]> = {};
  for (const pin of board.pins) {
    const files = pageFilesFor(pin, project);
    if (files.length > 0) byPin[pin.id] = files;
  }
  return byPin;
}
