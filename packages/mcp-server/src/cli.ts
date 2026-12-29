#!/usr/bin/env node
import { readFileSync } from "node:fs";

/*
 * The command the npm package installs. On its own it is the MCP server an
 * agent starts; `setup` adds that server to the agents on this computer.
 */

/** This package's version. Its package.json is one folder up, here and when published. */
function ownVersion(): string {
  const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as {
    version: string;
  };
  return pkg.version;
}

const [command, ...rest] = process.argv.slice(2);
if (command === "--version" || command === "-v") {
  console.log(ownVersion());
} else if (command === "setup") {
  const { setup, terminalIO } = await import("./setup.js");
  process.exitCode = setup(rest, terminalIO(ownVersion()));
} else if (command === undefined) {
  await import("./index.js");
} else {
  console.error(`pinnables: unknown command "${command}". In your app's folder, run: npx pinnables setup`);
  process.exitCode = 1;
}
