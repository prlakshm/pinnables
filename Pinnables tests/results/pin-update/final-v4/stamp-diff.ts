import { readFileSync, readdirSync, statSync } from "fs";
import { join, relative } from "path";
import { stamp as before } from "/private/tmp/claude-501/s/322370021228/scratchpad/rb/plugin-before.ts";
import { stamp as after } from "/path/to/pinnables/.claude/worktrees/filled-from/packages/vite-plugin/src/index.ts";

// What does the new plugin name differently on real code? No app is run and no answer key is read.
const roots = process.argv.slice(2);
const walk = (dir: string, out: string[] = []): string[] => {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name.startsWith(".") || name === "dist" || name === "build") continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path, out);
    else if (/\.(tsx|jsx)$/.test(name)) out.push(path);
  }
  return out;
};
const names = (code: string) => {
  const map = new Map<string, string | null>();
  for (const m of code.matchAll(/data-pin-source="([^"]+)"(?: data-pin-component="([^"]+)")?/g)) map.set(m[1], m[2] ?? null);
  return map;
};
const tags = (code: string) => [...code.matchAll(/;__pinnablesTag\(([^)]*)\)/g)].map((m) => m[1]);
for (const root of roots) {
  const files = walk(root);
  let elements = 0, gained: string[] = [], renamed: string[] = [], lost: string[] = [], within: string[] = [], failed = 0, tagChanges = 0;
  for (const file of files) {
    const src = readFileSync(file, "utf8"), rel = relative(root, file);
    let a: string, b: string;
    try { a = before(src, rel); b = after(src, rel); } catch { failed++; continue; }
    const na = names(a), nb = names(b);
    for (const [where, was] of na) {
      elements++;
      const now = nb.get(where) ?? null;
      if (was === now) continue;
      const line = src.split("\n")[Number(where.split(":").pop()) - 1]?.trim().slice(0, 70);
      (was === null ? gained : now === null ? lost : renamed).push(`${where}  ${was} -> ${now}   | ${line}`);
    }
    const ta = tags(a), tb = tags(b);
    tb.forEach((t, i) => { if (t !== ta[i]) { if (t.startsWith(ta[i] ?? "\u0000") && t.split(",").length === 4) within.push(rel + "  " + t); else tagChanges++; } });
  }
  console.log(`\n=== ${root}\nfiles ${files.length} (could not parse ${failed}) | elements ${elements} | gained a name ${gained.length} | renamed ${renamed.length} | lost a name ${lost.length} | tags with a "defined inside" ${within.length} | other tag changes ${tagChanges}`);
  const show = (label: string, list: string[], n: number) => { if (list.length) console.log(label + "\n  " + list.slice(0, n).join("\n  ") + (list.length > n ? `\n  … ${list.length - n} more` : "")); };
  show("RENAMED", renamed, 40); show("LOST", lost, 20); show("gained", gained, 14); show("defined inside", within, 14);
}
