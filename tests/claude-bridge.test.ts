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

const MODEL_KEYS = ["PINNABLES_MODEL", "PINNABLES_CLAUDE_MODEL"] as const;

/** Runs `check` with only the given model settings set, then puts them back. */
function withModelEnv(
  values: Partial<Record<(typeof MODEL_KEYS)[number], string>>,
  check: () => void,
): void {
  const saved = MODEL_KEYS.map((key) => [key, process.env[key]] as const);
  for (const key of MODEL_KEYS) {
    const value = values[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  try {
    check();
  } finally {
    for (const [key, value] of saved) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

/*
 * Measured on 24 UI edits from an app none of the tuning used, 3 tries each:
 * Sonnet 5.5 at medium effort was right in all 72 runs, as Opus 5 was, in 54%
 * of the time at 30% of the estimated cost. Its own default effort is high,
 * so medium has to be asked for.
 */
test("Claude Sends default to Sonnet 5.5 at medium effort", () => {
  withModelEnv({}, () => {
    for (const resume of [null, "sticky-session"]) {
      const options = buildOptions(resume);
      assert.equal(options.model, "claude-sonnet-5-5");
      assert.equal(options.effort, "medium");
    }
  });
});

/*
 * Effort means something different on each model, and medium was measured
 * only on Sonnet 5.5, so a model picked by hand keeps its own default.
 */
test("A model picked with a setting runs at its own default effort", () => {
  for (const key of MODEL_KEYS) {
    withModelEnv({ [key]: "claude-opus-5" }, () => {
      const options = buildOptions(null);
      assert.equal(options.model, "claude-opus-5");
      assert.equal(options.effort, undefined);
    });
  }
});
