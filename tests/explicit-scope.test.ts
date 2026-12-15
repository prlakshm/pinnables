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
  assert.deepEqual(statedScope("make this one a pale green (#E8F5EE), the other two stay white", ["StatCard"]), { scope: "one", words: "the other two stay" });
  assert.deepEqual(statedScope("don't touch the other 3", ["Button"]), { scope: "one", words: "don't touch the other 3" });
  assert.deepEqual(statedScope("only the deployments card gets a fill of #FFF4E5", ["MiniCard"]), { scope: "one", words: "only the deployments card" });
  assert.deepEqual(statedScope("the second card only, padding 12px", ["StatCard"]), { scope: "one", words: "the second card only" });
  assert.deepEqual(statedScope("ths one alone: background -> #F0F7FF", ["ActivityCard"]), { scope: "one", words: "ths one alone" });
});

test("an instruction that says every copy is read as every copy", () => {
  assert.deepEqual(statedScope("make all the buttons green #2f7d4f", ["Button"]), { scope: "every", words: "all the buttons" });
  assert.deepEqual(statedScope("all of these cards: padding 16px 20px", ["StatCard"]), { scope: "every", words: "all of these cards" });
  assert.deepEqual(statedScope("every row gets 12px padding", ["TeamRow"]), { scope: "every", words: "every row" });
  assert.deepEqual(statedScope("rename it on both of them", ["Button"]), { scope: "every", words: "both of them" });
  assert.deepEqual(statedScope("apply to all 3 buttons: background #7C3AED", ["Button"]), { scope: "every", words: "all 3 buttons" });
  assert.deepEqual(statedScope('on all four small cards set the label to "Releases"', ["MiniCard"]), { scope: "every", words: "all four small cards" });
  assert.deepEqual(statedScope("on each of the buttons, not just the one i clicked", ["Button"]), { scope: "every", words: "each of the buttons" });
  assert.deepEqual(statedScope("not only this one but every card", ["StatCard"]), { scope: "every", words: "every card" });
});

test("no stated scope, a quoted label, a part, an amount, a stripe or mixed signals leave it to the defaults", () => {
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
    "padding on all sides of the cards",
    "make only the button text bold",
    "make the card only 2px wider",
    "leave this card alone and recolor the rest",
    "make every other row grey",
    "this card only, and all the buttons",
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
