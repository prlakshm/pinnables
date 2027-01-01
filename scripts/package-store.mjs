import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { resolve } from "node:path";

/**
 * Zip the built extension for the Chrome Web Store.
 *
 * The store wants manifest.json at the root of the zip, so this zips what is
 * inside dist rather than dist itself. Run through `npm run package:store`,
 * which builds first: a zip of a stale dist looks exactly like a good one.
 */

const DIST = resolve("packages/extension/dist");
const manifest = JSON.parse(readFileSync(`${DIST}/manifest.json`, "utf8"));

// The store rejects a package that names a file it doesn't hold.
const named = [
  manifest.background.service_worker,
  manifest.side_panel.default_path,
  ...Object.values(manifest.icons),
  ...manifest.content_scripts.flatMap((script) => script.js),
];
const missing = named.filter((file) => !existsSync(`${DIST}/${file}`));
if (missing.length > 0) {
  console.error(`manifest names files that are not in dist: ${missing.join(", ")}`);
  process.exit(1);
}

mkdirSync("store", { recursive: true });
const out = resolve(`store/pinnables-${manifest.version}.zip`);
rmSync(out, { force: true });
execFileSync("zip", ["-r", "-X", "-q", out, ".", "-x", "*.DS_Store"], { cwd: DIST });
console.log(`wrote ${out}`);
