import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

import { describeSendFailure } from "../packages/extension/src/lib/service.ts";

/*
 * People who install from the Chrome Web Store have no clone of this repo,
 * so the extension can't send them to a command that only runs in one. Their
 * agent starts Pinnables, once `npx pinnables setup` has added it.
 */

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return /\.tsx?$/.test(entry.name) ? [path] : [];
  });
}

test("the extension never sends people to a command that only works in a clone of this repo", () => {
  for (const file of sourceFiles("packages/extension/src")) {
    assert.doesNotMatch(readFileSync(file, "utf8"), /npm run dev:service/, file);
  }
});

test("when Pinnables isn't running, the alert says how to start it and how to set it up", () => {
  const notice = describeSendFailure(new Error("Failed to fetch"), {
    serviceOnline: true,
    configured: true,
  });
  assert.ok(notice);
  assert.match(notice.message, /Open your coding agent in your app’s folder/);
  assert.match(notice.message, /npx pinnables setup/);
});

test("the panel's offline banner says how to start it too", () => {
  const app = readFileSync("packages/extension/src/sidepanel/App.tsx", "utf8");
  const start = app.indexOf("Local service is offline");
  /* JSX renders a line break inside text as one space. */
  const banner = app.slice(start, app.indexOf("</div>", start)).replace(/\s+/g, " ");
  assert.match(banner, /Open your coding agent in your app&apos;s folder/);
  assert.match(banner, /npx pinnables setup/);
});

test("the panel says why Chrome asks for all sites before Capture opens that prompt", () => {
  const app = readFileSync("packages/extension/src/sidepanel/App.tsx", "utf8").replace(/\s+/g, " ");
  const start = app.indexOf("No pins yet");
  const empty = app.slice(start, app.indexOf("</div>", start));
  assert.match(empty, /access to all sites\. Pinnables needs it to screenshot what you pin/);
});

test("the store summary fits Chrome's 132 characters", () => {
  const manifest = JSON.parse(readFileSync("packages/extension/manifest.json", "utf8"));
  assert.ok(manifest.description.length <= 132);
});
