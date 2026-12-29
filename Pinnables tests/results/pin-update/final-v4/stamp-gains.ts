import { readFileSync, readdirSync, statSync } from "fs";
import { join, relative } from "path";
import { stamp as before } from "/private/tmp/claude-501/s/322370021228/scratchpad/rb/plugin-before.ts";
import { stamp as after } from "/path/to/pinnables/.claude/worktrees/filled-from/packages/vite-plugin/src/index.ts";
const root = process.argv[2];
const walk = (dir: string, out: string[] = []): string[] => { for (const name of readdirSync(dir)) { if (name === "node_modules" || name.startsWith(".")) continue; const p = join(dir, name); if (statSync(p).isDirectory()) walk(p, out); else if (/\.(tsx|jsx)$/.test(name)) out.push(p); } return out; };
const names = (code: string) => { const map = new Map<string, string | null>(); for (const m of code.matchAll(/data-pin-source="([^"]+)"(?: data-pin-component="([^"]+)")?/g)) map.set(m[1], m[2] ?? null); return map; };
const how = new Map<string, number>();
for (const file of walk(root)) {
  const src = readFileSync(file, "utf8"), rel = relative(root, file);
  const na = names(before(src, rel)), nb = names(after(src, rel));
  const seen = new Set<string>();
  for (const [where, was] of na) {
    const now = nb.get(where) ?? null;
    if (was !== null || now === null || seen.has(now)) continue;
    seen.add(now);
    // How is that name declared in this file? Keep the shape, drop the specifics.
    const decl = src.match(new RegExp(`(?:const|let|var)\\s+${now}\\b[^=]*=\\s*([^\\n]{0,60})`))?.[1] ?? src.match(new RegExp(`function\\s+${now}\\b`))?.[0] ?? "?";
    const shape = decl.replace(/<[^>(]*>/g, "").match(/^[A-Za-z_.$]+(?:\([^)]*\))?\(?/)?.[0] ?? decl.slice(0, 30);
    how.set(shape, (how.get(shape) ?? 0) + 1);
  }
}
console.log([...how.entries()].sort((a, b) => b[1] - a[1]).map(([k, v]) => String(v).padStart(4) + "  " + k).join("\n"));
