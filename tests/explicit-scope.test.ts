import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { OWN_COPIES_ONLY, statedScope, statedScopeHint } from "../packages/service/src/scope.ts";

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
  assert.deepEqual(statedScope("on each of the buttons, not just the one i clicked", ["Button"]), { scope: "every", words: "each of the buttons" });
  assert.deepEqual(statedScope("not only this one but every card", ["StatCard"]), { scope: "every", words: "every card" });
  assert.deepEqual(statedScope("make all the buttons #DC2626, but leave the variants alone", ["Button"]), { scope: "every", words: "all the buttons" });
});

test("an instruction that counts the copies or names variants is read as every copy, variants included", () => {
  assert.deepEqual(statedScope("rename it on both of them", ["Button"]), { scope: "every", words: "both of them", count: 2 });
  assert.deepEqual(statedScope("make both buttons #0F766E", ["Button"]), { scope: "every", words: "both buttons", count: 2 });
  assert.deepEqual(statedScope("apply to all 3 buttons: background #7C3AED", ["Button"]), { scope: "every", words: "all 3 buttons", count: 3 });
  assert.deepEqual(statedScope('on all four small cards set the label to "Releases"', ["MiniCard"]), { scope: "every", words: "all four small cards", count: 4 });
  assert.deepEqual(statedScope("make the 3 buttons navy", ["Button"]), { scope: "every", words: "the 3 buttons", count: 3 });
  assert.deepEqual(statedScope("button bg: #7C3AED, apply to all variants", ["Button"]), { scope: "every", words: "all variants", variants: true });
  assert.deepEqual(statedScope("every variant of this button gets 12px 20px padding", ["Button"]), { scope: "every", words: "every variant", variants: true });
  assert.deepEqual(statedScope("padding 12px 20px, including the variants", ["Button"]), { scope: "every", words: "including the variants", variants: true });
  assert.deepEqual(statedScope("same color across all the button variants please", ["Button"]), { scope: "every", words: "across all the button variants", variants: true });
  assert.deepEqual(statedScope("make all the buttons #DC2626, variants too", ["Button"]), { scope: "every", words: "all the buttons", variants: true });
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
    "this variant only: padding 12px",
    "make the 3px border darker",
  ]) {
    assert.equal(statedScope(text, ["Button", "StatCard", "TeamRow"]), null, text);
  }
});

test("a stated scope replaces the default rules in the live prompt", () => {
  const one = statedScopeHint({ scope: "one", words: "only this card" });
  assert.match(one, /says "only this card", so change only this copy/);
  assert.doesNotMatch(one, /mean every copy/);
  // Without a count or variants, the sentence stays as it was, plus the own-copies note.
  assert.equal(
    statedScopeHint({ scope: "every", words: "all the buttons" }),
    'The pinned element may be one copy of a shared component. The instruction says "all the buttons", ' +
      "so change every copy, whatever the kind of change: edit the shared component's styles, or for text, " +
      "every place a copy's text is written, and never replace a prop or children with a fixed value in the shared component. " +
      OWN_COPIES_ONLY,
  );
  const counted = statedScopeHint({ scope: "every", words: "all 3 buttons", count: 3 });
  assert.match(counted, /says "all 3 buttons", so change all 3 of them, including any that a variant, size or class styles differently/);
  assert.match(counted, /wherever a variant or class sets the changed property differently, change it there too/);
  assert.match(statedScopeHint({ scope: "every", words: "all variants", variants: true }), /so change every copy in every variant, including/);
  const service = readFileSync(new URL("../packages/service/src/index.ts", import.meta.url), "utf8");
  assert.match(service, /const sharedHint = stated\s+\? statedScopeHint\(stated\)/);
});

test("every copy means this component's copies, not other components sharing a rule", () => {
  const every = statedScopeHint(statedScope("add 8px more padding above and below each preference row", ["PrefRow"])!);
  assert.match(every, /copies of this component only/);
  assert.match(every, /also styles/);
  assert.doesNotMatch(statedScopeHint({ scope: "one", words: "only this card" }), /also styles/);
});

test("an instruction that keeps the change to this page is read as this page's copies", () => {
  const cases: [string, string][] = [
    ["make the big numbers in these four tiles 30px, just on this page", "just on this page"],
    ["only on this page: padding 20px", "only on this page"],
    ["make the titles bold on this page only", "on this page only"],
    ["bigger gap here only", "here only"],
    ["make the tiles blue, not on the other pages", "not on the other pages"],
    ["leave the other pages alone and make these cards taller", "leave the other pages"],
    ["make the tiles taller, the other pages should stay the same", "the other pages should stay the same"],
    ["round the corners on this screen only", "on this screen only"],
  ];
  for (const [text, words] of cases) {
    assert.deepEqual(statedScope(text, ["KpiTile", "StatCard"]), { scope: "page", words }, text);
  }
  // A page part, or a page component, is not a page scope.
  assert.notEqual(statedScope("only this page header: padding 12px", ["PageHeader"])?.scope, "page");
  assert.notEqual(statedScope("make the page title 32px", ["PageHeader"])?.scope, "page");
});

test("a page scope keeps the component's own styles as they are", () => {
  const page = statedScopeHint({ scope: "page", words: "just on this page" });
  assert.match(page, /says "just on this page", so change the copies on this page and no others/);
  assert.match(page, /other pages/);
  assert.match(page, /leave the shared component's own styles as they are/);
  assert.match(page, /"used in"/);
  assert.doesNotMatch(page, /edit the shared component's styles/);
});

test("close variations of a page scope are read as this page's copies too", () => {
  const cases: [string, string][] = [
    ["make the numbers bigger, just this page", "just this page"],
    ["round the corners, this page only", "this page only"],
    ["make the labels uppercase only on the orders page", "only on the orders page"],
    ["keep it to this page: padding 16px", "keep it to this page"],
    ["make the buttons taller but don't change the other pages", "don't change the other pages"],
    ["make these cards blue, everywhere else should stay the same", "everywhere else should stay the same"],
    ["bold titles, leave everywhere else as it is", "everywhere else as it is"],
    ["tighter rows in this view only", "in this view only"],
  ];
  for (const [text, words] of cases) {
    assert.deepEqual(statedScope(text, ["KpiTile", "StatCard"]), { scope: "page", words }, text);
  }
  for (const text of ["change it here and everywhere else", "just this page title: 32px", "only this page's header: padding 12px"]) {
    assert.notEqual(statedScope(text, ["PageHeader"])?.scope, "page", text);
  }
});
