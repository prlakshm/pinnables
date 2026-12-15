import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { statedScope, statedScopeHint } from "../packages/service/src/scope.ts";

test("an instruction that says only this copy is read as one copy", () => {
  assert.deepEqual(statedScope("only this card: background #f4f7ff", ["StatCard"]), { scope: "one", words: "only this card" });
  assert.deepEqual(statedScope("only this button: more padding, 12px 20px", ["Button"]), { scope: "one", words: "only this button" });
  assert.deepEqual(statedScope("just this one: padding 20px 24px", ["MiniCard"]), { scope: "one", words: "just this one" });
  assert.deepEqual(statedScope("change the background of this card only to #fff3e0", ["StatCard"]), { scope: "one", words: "this card only" });
  assert.deepEqual(statedScope("make this card's background #f4f7ff but leave the others alone", ["MiniCard"]), { scope: "one", words: "leave the others" });
  assert.deepEqual(statedScope("make this red, don't change the other buttons", ["Button"]), { scope: "one", words: "don't change the other buttons" });
  assert.deepEqual(statedScope("make this red, not all of them", ["Button"]), { scope: "one", words: "not all of them" });
});

test("an instruction that says every copy is read as every copy", () => {
  assert.deepEqual(statedScope("make all the buttons green #2f7d4f", ["Button"]), { scope: "every", words: "all the buttons" });
  assert.deepEqual(statedScope("all of these cards: padding 16px 20px", ["StatCard"]), { scope: "every", words: "all of these cards" });
  assert.deepEqual(statedScope("every row gets 12px padding", ["TeamRow"]), { scope: "every", words: "every row" });
  assert.deepEqual(statedScope("rename it on both of them", ["Button"]), { scope: "every", words: "both of them" });
});

test("no stated scope, a quoted label, a stripe or mixed signals leave it to the defaults", () => {
  for (const text of [
    'change label to "Invite teammate"',
    "more padding, 12px 20px",
    "make this green #2f7d4f",
    "make the background #f4f7ff",
    'change this to "Members"',
    "make this light blue #dbe7ff",
    'change label to "Only this week"',
    "padding on all sides 12px",
    "keep the rest of the card the same, make the title bold",
    "make every other row grey",
    "not only this one but every card",
  ]) {
    assert.equal(statedScope(text, ["Button", "StatCard", "TeamRow"]), null, text);
  }
});

test("a stated scope replaces the default rules in the live prompt", () => {
  const one = statedScopeHint({ scope: "one", words: "only this card" });
  assert.match(one, /says "only this card", so change only this copy/);
  assert.doesNotMatch(one, /mean every copy/);
  assert.match(statedScopeHint({ scope: "every", words: "all the buttons" }), /so change every copy/);
  const service = readFileSync(new URL("../packages/service/src/index.ts", import.meta.url), "utf8");
  assert.match(service, /const sharedHint = stated\s+\? statedScopeHint\(stated\)/);
});
