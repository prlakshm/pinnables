import { readFileSync, readdirSync, statSync } from "fs";
import { join, relative } from "path";
import { stamp as now } from "/path/to/pinnables/.claude/worktrees/filled-from/packages/vite-plugin/src/index.ts";
// Is the plugin as it stands now byte-for-byte the one the capture was taken with?
const captured = require("/private/tmp/claude-501/s/322370021228/scratchpad/rb/repo/packages/benchmark/pin-plugin-v4.cjs");
const root = "/private/tmp/claude-501/s/322370021228/scratchpad/rb/repo/packages/benchmark";
const walk = (dir: string, out: string[] = []): string[] => { for (const name of readdirSync(dir)) { if (name === "node_modules" || name.startsWith(".") || name === "e2e" || name === "test-results") continue; const p = join(dir, name); if (statSync(p).isDirectory()) walk(p, out); else if (/\.tsx$/.test(name)) out.push(p); } return out; };
let same = 0, differ: string[] = [];
for (const file of walk(root)) { const src = readFileSync(file, "utf8"), rel = relative(root, file); if (captured.stamp(src, rel) === now(src, rel)) same++; else differ.push(rel); }
console.log("files stamped the same by the capture's plugin and today's:", same, "| differ:", differ.length, differ.slice(0, 5));
