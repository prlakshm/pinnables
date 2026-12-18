import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, test } from "node:test";
import {
  replaceClaudeSdk,
  sendToClaude,
  statusFromClaude,
  type ClaudeSdk,
} from "../packages/service/src/agents/claude.ts";

/*
 * A Claude Send usually has its edit on disk, and the page hot-reloaded,
 * seconds before the run ends: the agent still writes its closing message.
 * The status says when an edit has landed, so the pin can show the change
 * while the run finishes. Only an Edit or Write the harness carried out
 * counts. A refused or failed one changed nothing.
 *
 * Nothing here calls Claude: the SDK is a fake that plays back a run one
 * message at a time, as the test releases them.
 */

type Message = Record<string, unknown>;

const SESSION = "session-edit";

function toolUse(id: string, name: string): Message {
  return {
    type: "assistant",
    session_id: SESSION,
    message: { content: [{ type: "tool_use", id, name, input: { file_path: "/x" } }] },
  };
}

function toolResult(id: string, isError = false): Message {
  return {
    type: "user",
    session_id: SESSION,
    message: {
      role: "user",
      content: [{ type: "tool_result", tool_use_id: id, is_error: isError, content: "ok" }],
    },
  };
}

const RESULT_OK: Message = { type: "result", subtype: "success", is_error: false, session_id: SESSION };

/** A run that yields each message only when the test steps it. */
function steppedRun(messages: Message[]) {
  let release: (() => void) | null = null;
  let yielded = 0;
  async function* run(): AsyncGenerator<Message> {
    for (const message of messages) {
      await new Promise<void>((resolve) => {
        release = resolve;
      });
      yielded += 1;
      yield message;
    }
  }
  return {
    run,
    /** Let the next message through and wait until the bridge has read it. */
    async step(): Promise<void> {
      const want = yielded + 1;
      while (!release) await new Promise((resolve) => setTimeout(resolve, 1));
      const go = release as () => void;
      release = null;
      go();
      while (yielded < want) await new Promise((resolve) => setTimeout(resolve, 1));
      /* The bridge handles the message on the next turn of its loop. */
      await new Promise((resolve) => setTimeout(resolve, 5));
    },
  };
}

const ENV_KEYS = ["PINNABLES_AGENT", "PINNABLES_HOME", "PINNABLES_PROJECT_DIR"] as const;
const saved = new Map<string, string | undefined>();
let restoreSdk: () => void = () => {};

beforeEach(() => {
  for (const key of ENV_KEYS) saved.set(key, process.env[key]);
  /* Not "claude": nothing is warmed after the run, so only `query` is used. */
  process.env.PINNABLES_AGENT = "cursor";
  process.env.PINNABLES_HOME = mkdtempSync(join(tmpdir(), "pinnables-edit-home-"));
  process.env.PINNABLES_PROJECT_DIR = mkdtempSync(join(tmpdir(), "pinnables-edit-app-"));
});

afterEach(() => {
  restoreSdk();
  for (const [key, value] of saved) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

function useRun(messages: Message[]) {
  const stepped = steppedRun(messages);
  restoreSdk = replaceClaudeSdk({
    query: (() => stepped.run()) as unknown as ClaudeSdk["query"],
    startup: (async () => {
      throw new Error("no warm start in this test");
    }) as unknown as ClaudeSdk["startup"],
  });
  return stepped;
}

test("a Claude run says an edit landed once an Edit succeeds, before it is done", async () => {
  const run = useRun([
    { type: "system", subtype: "init", session_id: SESSION },
    toolUse("read-1", "Read"),
    toolResult("read-1"),
    toolUse("edit-1", "Edit"),
    toolResult("edit-1"),
    { type: "assistant", session_id: SESSION, message: { content: [{ type: "text", text: "Done." }] } },
    RESULT_OK,
  ]);
  const sent = await sendToClaude({ text: "make the card #fafaf9" });

  await run.step(); // init
  await run.step(); // Read asked
  await run.step(); // Read answered
  let status = await statusFromClaude(sent.agentId, sent.runId);
  assert.equal(status.state, "working");
  assert.ok(!status.edited, "reading a file is not an edit");

  await run.step(); // Edit asked
  status = await statusFromClaude(sent.agentId, sent.runId);
  assert.ok(!status.edited, "an Edit asked for has not landed yet");

  await run.step(); // Edit answered
  status = await statusFromClaude(sent.agentId, sent.runId);
  assert.equal(status.state, "working", "the run is still going");
  assert.equal(status.edited, true);

  await run.step(); // closing words
  await run.step(); // result
  status = await statusFromClaude(sent.agentId, sent.runId);
  assert.equal(status.state, "done");
  assert.equal(status.edited, true);
});

test("a refused or failed edit is not a landed one; a Write is", async () => {
  const run = useRun([
    { type: "system", subtype: "init", session_id: SESSION },
    toolUse("edit-1", "Edit"),
    toolResult("edit-1", true),
    toolUse("write-1", "Write"),
    toolResult("write-1"),
    RESULT_OK,
  ]);
  const sent = await sendToClaude({ text: "make the card #fafaf9" });

  await run.step();
  await run.step();
  await run.step(); // Edit refused
  let status = await statusFromClaude(sent.agentId, sent.runId);
  assert.equal(status.state, "working");
  assert.ok(!status.edited, "a refused edit changed nothing");

  await run.step();
  await run.step(); // Write answered
  status = await statusFromClaude(sent.agentId, sent.runId);
  assert.equal(status.edited, true);

  await run.step();
  assert.equal((await statusFromClaude(sent.agentId, sent.runId)).state, "done");
});

test("a run that fails after its edit landed still reports failed", async () => {
  const run = useRun([
    { type: "system", subtype: "init", session_id: SESSION },
    toolUse("edit-1", "Edit"),
    toolResult("edit-1"),
    { type: "result", subtype: "error_during_execution", is_error: true, session_id: SESSION, errors: ["boom"] },
  ]);
  const sent = await sendToClaude({ text: "make the card #fafaf9" });
  for (let i = 0; i < 3; i++) await run.step();
  assert.equal((await statusFromClaude(sent.agentId, sent.runId)).edited, true);

  await run.step();
  const status = await statusFromClaude(sent.agentId, sent.runId);
  assert.equal(status.state, "failed");
  assert.equal(status.detail, "boom");
});
