import assert from "node:assert/strict";
import test from "node:test";

import {
  advanceLiveSendState,
  liveSendNeedsPoll,
  pendingLiveSendIds,
  recordableLiveSendState,
  STATUS_POLL_MS,
  statusPollMs,
} from "../packages/extension/src/lib/live-send.ts";

test("queued is not recordable; everything after it is", () => {
  assert.equal(recordableLiveSendState("queued"), null);
  assert.equal(recordableLiveSendState("starting"), "starting");
  assert.equal(recordableLiveSendState("working"), "working");
  assert.equal(recordableLiveSendState("done"), "done");
  assert.equal(recordableLiveSendState("failed"), "failed");
});

test("done and failed stay terminal against a later Working poll", () => {
  assert.equal(advanceLiveSendState("done", "working"), "done");
  assert.equal(advanceLiveSendState("done", "starting"), "done");
  assert.equal(advanceLiveSendState("failed", "working"), "failed");
  assert.equal(advanceLiveSendState("failed", "done"), "failed");
});

test("a run only moves forward, and can fail from any non-terminal state", () => {
  assert.equal(advanceLiveSendState("queued", "starting"), "starting");
  assert.equal(advanceLiveSendState("starting", "working"), "working");
  assert.equal(advanceLiveSendState("working", "done"), "done");
  assert.equal(advanceLiveSendState("working", "starting"), "working");
  assert.equal(advanceLiveSendState("starting", "failed"), "failed");
  assert.equal(advanceLiveSendState("working", "working"), "working");
});

test("in-flight ids stay listed when a later send starts", () => {
  assert.deepEqual(
    pendingLiveSendIds([
      {
        liveSends: [
          { messageId: "msg-1", state: "working" },
          { messageId: "msg-2", state: "starting" },
          { messageId: "msg-3", state: "done" },
        ],
      },
    ]),
    ["msg-1", "msg-2"],
  );
  assert.equal(liveSendNeedsPoll("working"), true);
  assert.equal(liveSendNeedsPoll("done"), false);
});

/*
 * A status poll of a run on this machine is a call to 127.0.0.1 and costs
 * nothing, so it comes every 500 ms and "Changed" and "Done" show soon after
 * they happen. Cursor's polls reach its API, and a service too old to say
 * which agent it runs might be Cursor, so those stay at 2.5 s.
 */
test("local runs are polled every 500 ms, Cursor and unknown runs every 2.5 s", () => {
  assert.equal(statusPollMs({ agent: "claude", transport: "cursor" }), 500);
  assert.equal(statusPollMs({ agent: "codex", transport: "cursor" }), 500);
  assert.equal(statusPollMs({ transport: "local" }), 500);
  assert.equal(statusPollMs({ agent: "cursor", transport: "cursor" }), 2_500);
  assert.equal(statusPollMs({ transport: "cursor" }), 2_500);
  assert.equal(statusPollMs({}), 2_500);
  assert.equal(statusPollMs(null), STATUS_POLL_MS);
});
