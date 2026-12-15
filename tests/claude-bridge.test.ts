import assert from "node:assert/strict";
import test from "node:test";
import { buildOptions } from "../packages/service/src/agents/claude.ts";

const FILE_TOOLS = ["Read", "Edit", "Write", "Grep", "Glob"];

/*
 * A one-line style Send stopped to search for the signed-in user's claude.ai
 * Figma connector tools and load them, and once ended without making the edit.
 * `allowedTools` only waives the permission prompt. What the model is offered
 * is `tools`, and whether account connectors attach is `strictMcpConfig`.
 */
test("Claude Sends offer the model only the file tools", () => {
  for (const resume of [null, "sticky-session"]) {
    const options = buildOptions(resume);
    assert.deepEqual(options.tools, FILE_TOOLS);
    assert.deepEqual(options.allowedTools, FILE_TOOLS);
  }
});

test("Claude Sends attach no MCP servers, claude.ai connectors included", () => {
  for (const resume of [null, "sticky-session"]) {
    const options = buildOptions(resume);
    assert.equal(options.strictMcpConfig, true);
    assert.equal(options.mcpServers, undefined);
  }
});
