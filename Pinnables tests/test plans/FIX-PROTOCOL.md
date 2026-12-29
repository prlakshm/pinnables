# Fixing "only this card", written before any run (2026-12-14)
Finding: asked "only this card: background #f4f7ff", the agent with Pinnables' note recolored all three stat cards, 3 of 3 tries.

## Step 1, why (12 runs, E1 only, Pinnables only, 3 tries each)
V0 the current rule, unchanged. The agent's own words are recorded too.
V1 only the wording: the list of scope words grows from ("all", "every", "just this") to include "only this" and "this one only", and the user's words win over rules (1) to (3).
V2 only the method: one extra sentence on HOW to change one copy (edit where this copy is written, by a prop, class or inline style; never the shared component's own styles).
V3 both.

## Step 2, does the fix hold up (Pinnables only, 3 tries each)
- All 10 earlier requests with the fixed rule (30 runs). It must keep the other 9 at 27 of 27.
- 7 NEW requests where the user names the scope, with the current rule and with the fixed rule (42 runs). None of these were used to write the fix:

| id | pinned element | request | right |
|---|---|---|---|
| X1 | Button "Invite member" | only this button: more padding, 12px 20px | only this one |
| X2 | MiniCard "Deployments" | just this one: padding 20px 24px | only this one |
| X3 | Button "Invite member" | make all the buttons green #2f7d4f | every one |
| X4 | StatCard "Revenue" | change the background of this card only to #fff3e0 | only this one |
| X5 | ActivityCard "This week" | only this one: background #f4f7ff | only this one |
| X6 | MiniCard "Contributors" | make this card's background #f4f7ff but leave the others alone | only this one |
| X7 | StatCard "Revenue" | all of these cards: padding 16px 20px | every one |

- Speed check: steps and time per edit with the fixed rule, against the 30 Pinnables runs from the earlier test.
- Same app, agent, settings and grading as COPIES-PROTOCOL.md.
- If the fix only works on wording seen while writing it, that is reported as a failure.

Changed before any run: V1's first draft listed "this card only" and "just this one" as examples, which are held-out wordings (X2, X4). V1 now keeps the original examples ("all", "every", "just this") and adds only that the user's words decide how far the change goes, whatever rules (1) to (3) say, and that "this" on its own does not say which.

Step 1 result: V0 0/3, V1 0/3, V2 2/3, V3 0/3. In every wrong run the agent's first sentence cites the color rule ("the same on every copy, so ... every copy") and never mentions "only this card".
Added before running them: V4 makes the order explicit (the user's words first; rules 1 to 3 are defaults that apply only when the words don't say), plus the V2 sentence on how to change one copy. V5 is V4 with the instruction quoted at that step. E1, 5 tries each. The one that does best goes on to step 2 unchanged.
V4 5/5, V5 5/5. Tie, so the simpler V4 (no quoting) goes to step 2 unchanged.

## Step 3, written before the new wordings exist
Step 2 result: V4 fixed E1 (8 of 8 over two batches) but not the 7 new requests: 13 of 21, against 12 of 21 for today's rule. Every miss had the scope words as a label before a colon ("only this one:", "just this one:", "only this button:"). In each miss the agent's first sentence named the default for that kind of change. With today's rule, the scope words were followed when written into the sentence (X4, X6: 6 of 6) and never when written as a label (E1, X1, X2, X5: 0 of 12).
V6: the service finds the scope words itself (packages/service/src/scope.ts). When it finds them, it replaces the default rules with one sentence stating the answer. When it finds none, the prompt is byte-for-byte today's.
Frozen now, before the new wordings exist: scope.ts sha256 starts db7ec9ddcb29e003. It is not changed after this point; any change means a new protocol and new wordings.
New wordings: written by a separate agent that has not seen scope.ts or these notes.
- Offline: detection on all of them, counted as found right, found wrong, or not found.
- End to end, 3 tries each: each new request with a padding or background change and a stated scope, under V6, and under today's rule wherever V6's prompt differs.
- Other rules: the 9 earlier requests with no scope words must give prompts byte-identical to today's under V6.
Held-out wordings saved as written by the separate agent (only fixes: &gt; back to >, id y7 to Y7).

## Step 3 results (scope.ts unchanged, sha256 still starts db7ec9ddcb29e003)
Offline, 34 new wordings: found right 18 of 24 with a stated scope, found wrong 0, not found 6 (Y8, Y9, Y12, Y15, Y21, Y23). Nothing found in any of the 10 with no stated scope.
End to end, Y1 to Y20, 3 tries each. Today's rule: 16 changed requests run separately; Y8, Y9, Y12, Y15 have identical prompts, so one run of each counts for both.
- "only this copy": today 26/36, fix 33/36. All 3 fix misses are Y12 ("ths one alone:"), which was not found, so it got today's prompt.
- "every copy": today 24/24, fix 24/24. Stricter view on B (every button, variants too): today 4/12, fix 6/12. That is not the protocol's grade, so it is noted only.
- Requests seen while writing the fix (E1, X1 to X7): today 12/24, fix 24/24.
- 9 earlier requests with no scope words: byte-identical prompts.
- Collateral 0, did not finish 0. Steps 3.6 (fix) vs 3.5 (today) on the 16 changed requests. Median edit 19.0 s vs 22.5 s, but the two batches ran back to back, not interleaved, so this is not counted as a speed gain.
- Pattern under today's rule: scope said once, as a short lead-in (E1, X1, X2, X5, Y1, Y3, Y12) was followed 0 of 21 times; said in the sentence or twice, it was followed 32 of 33 times (one miss of the target).
Tests 337/337 pass and npm run build passes in the worktree (branch fix/explicit-scope, uncommitted).

## Step 4, the missed wordings, written before any change (2026-12-15)
She asked to commit V6 and add the wordings it missed. V6 is committed unchanged as e96c2aa on fix/explicit-scope.
V7 widens the patterns by kind, not by exact phrase:
- a count before the noun: "all 3 buttons", "all four small cards" (a number, then up to two describing words; describing words are never "of", "on", "the", "sides" and the like, so "padding on all sides" stays unstated);
- the others staying put: "the other two stay white" (also remain, unchanged, untouched, as they are); "the other two" also counts in "leave/keep ..." and "don't touch ...";
- a copy named by its label: "only the deployments card", and the same with "only" after it ("the revenue card only"), but not "only the card's ..." or "only the button text";
- "alone" after this copy: "this one alone", not after leave, let or keep;
- one-letter slips in "this" and "that" (a letter dropped, doubled or swapped, never a real word like "his");
- "not only this one" and "not just the one I clicked" no longer count as asking for this copy.
Y8, Y9, Y12, Y15, Y21 and Y23 are now seen while writing V7; they no longer count as new for it. All of Y stays new for V6, React Grab and Cursor's browser.
Checks before freezing: unit tests, npm test, npm run build; the 9 earlier requests with no scope words stay byte-identical; every wording V6 found right is still found right; nothing found in Y25 to Y34.
Then V7 is frozen (sha256 recorded here) and a new separate agent gets the same request as the Y agent, ids Z1 upward. Nobody reads its wordings before the freeze.
- Offline: found right, found wrong, not found, for V6 and V7.
- End to end, 3 tries each, one shuffled batch: every new request with a padding or background change and a stated scope, under V7, under today's rule where V7's prompt differs, and with React Grab's and Cursor's notes.
- Also, started now and independent of V7: React Grab and Cursor's browser on Y1 to Y20, 3 tries each, so all three tools are compared on requests none of them was tuned on.
- Pass: found wrong stays 0, nothing found in the unstated ones, and V7 is at least today's rule on each group. Otherwise V7 is reported as failing and not committed.
V7 frozen before the new wordings exist: scope.ts sha256 starts 22784bfcc5d84ea5. Checks: scope tests 4/4, npm test 337/337, build passes. On all 51 earlier wordings, the 6 misses are now found right and every other result is identical to V6 (same answer, same quoted words). Prompts for the 37 earlier requests are byte-identical to V6's except Y8, Y9, Y12, Y15.
Held-out wordings Z saved as written by the separate agent (only fix: &gt; back to >), after the freeze.
Before the Z batch: a clean build of ae2bef9 gives byte-identical prompts to today's for all 37 earlier requests. Offline on Z: V6 found right 16 of 24 stated, V7 21 of 24, found wrong 0 for both, nothing found in Z25 to Z34. V7's prompt differs from today's on 17 of Z1 to Z20 (identical: Z9, Z12, Z15). Batch: 20 V7 + 17 today + 20 React Grab + 20 Cursor's browser, 3 tries each = 231 runs, one shuffled order.
Y1 to Y20 with React Grab's and Cursor's notes (120 runs, graded the same way): React Grab 40/60 (this copy 21/36, every copy 19/24), Cursor's browser 50/60 (28/36, 22/24); Pinnables today 50/60, V6 57/60. The agent loaded the Figma tools from her account in 5 React Grab runs (all 5 wrong) and 6 Cursor runs (3 wrong), never with Pinnables' prompt. No run in any batch called a connector tool.

## Step 4 results (scope.ts unchanged, sha256 still starts 22784bfcc5d84ea5)
Z1 to Z20, 231 runs in one shuffled batch, all finished on the first try. Z9, Z12, Z15 get the same prompt under V7 and today (not found), so their runs count for both.
- "only this copy": today 26/36, V7 36/36, React Grab 24/36, Cursor's browser 30/36.
- "every copy": today 24/24, V7 24/24, React Grab 24/24, Cursor's browser 22/24.
- Time per edit (per-request means, 95% bootstrap range): React Grab +3.8 s vs V7 (+1.2 to +6.4), Cursor's browser +3.8 s (+1.2 to +6.1), today +2.8 s (+0.8 to +5.0, over the 17 changed requests). Steps: V7 3.7, today 3.3, React Grab 6.3, Cursor 6.5.
- Collateral: V7 0, today 1, React Grab 3, Cursor's browser 7 (mostly button text color changed along with a button background).
- Stricter view, noted only (every button including the two variants, Z13 to Z16): V7 9/12 (Z13 "all 3 buttons" 0/3), today 3/9, React Grab 11/12, Cursor's browser 10/12.
- The agent loaded a connector in 6 Cursor runs (5 made no edit) and 4 React Grab runs (1), never with Pinnables. No connector tool was called.
Pass: found wrong 0, nothing found in the unstated ones, V7 at least today's rule on both groups. V7 is committed.

## Step 5, variants, written before any run (2026-12-15)
She approved: when the words count the copies ("all 3 buttons") or name variants ("all variants"), every copy changes, including copies a variant styles differently. Otherwise nothing changes.
V8: statedScope also returns the count ("both" is 2) or that variants are named; statedScopeHint then says to change all N of them (or every copy in every variant), and to change the property wherever a variant or class sets it differently. With no count and no variants, the sentence is byte-identical to V7.
Frozen before the new wordings exist: scope.ts sha256 starts 7b5b4ab0e4740c73. Checks: scope tests 5/5, npm test 338/338, build passes.
Offline on all 155 earlier wordings: 134 identical to V7 (same answer, words and sentence). The 21 that differ all count copies or name variants (Y14, Y15, Y19, Y21, Y23, Z13, Z15, Z18, Z19, Z21, Z24, 3 probes); no one-copy or unstated wording changed. Earlier run requests whose prompt changes: Y14, Y15, Y19, Z13, Z15, Z18, Z19.
New wordings W: a separate agent that has not seen scope.ts or these notes writes 30 requests for the demo app.
Grading: requests that count copies or name variants are graded strictly: right only if the pinned copy and every copy on every route, variants included, show the wanted value. Other requests are graded as before.
Batch, 3 tries each, one shuffled order: the W requests that change padding or background, plus Y14, Y15, Y19, Z13, Z15, Z18, Z19; under V7 (committed 1380199), V8, React Grab 0.2.0 and Cursor's browser.
V8 is kept only if, on the counted or variant requests, it is strictly right on more runs than V7; its runs with changes nobody asked for are no more than V7's plus 2; and on counted card requests (no variant overrides on cards) it is not worse than V7 by more than 1 run.

## Speed, written before any run (2026-12-15)
Same requests and batch as Step 5, Pinnables V8 prompts only:
- S0: the harness setup used so far (allowedTools only).
- S1: the clean setup from commit 6d6d5ce (fix/claude-send-tools): tools limited to Read, Edit, Write, Grep, Glob, and strictMcpConfig with no MCP servers. This is how Pinnables' Send would launch the agent.
- S2: S1, plus one sentence after the stop rules: "Open every file you need in one step and make all your edits in one step. When the edit is in, reply in one short sentence."
Measured: whole-run time, time to the last edit, turns. Grading as Step 5.
S1 counts as faster than S0 only if the per-request mean difference has a 95% bootstrap range above zero, with no more than 1 extra wrong run. S2 is judged against S1 the same way.

## Batch as run (amendment, written at 26 of 462 runs, before any result was read or graded)
- Requests: W1 to W26 (the 26 that change padding or background; W27 to W30 change nothing and are scored offline only) plus Y14, Y15, Y19, Z13, Z15, Z18, Z19. 33 requests.
- V8 (worktree build) on all 33. V7 (clean build of 1380199) only on the 17 whose prompt differs from V8's (W1, W2, W4, W5, W7, W10, W12, W13, W14, W15 and the 7 earlier ones). On the other 16 the two prompts are byte-identical, so V8's runs count for V7 too.
- S1 and S2 on W1 to W26. S0 is the V8 row (same prompts, harness setup).
- React Grab 0.2.0 (its real copied text) and Cursor's browser on W1 to W26. React Grab 0.2.0 copies one line with file names only, for example "[<button>Invite member</button> in Button (at Button.jsx) in Dashboard (at Dashboard.jsx) in App (at App.jsx)]"; 0.1.27 gave root paths.
- 3 tries each: 17 + 33 + 26 x 4 = 154 requests, 462 runs, one shuffled order, 5 at a time.
- The 330-case React Bench capture (Chrome and a Next dev server, no agent runs) was still running during this batch. All tools share the same shuffled order, so it slows them alike.
- Each run also records when the session was ready and when the model first answered (measurement only).

## Rerun of failed runs (amendment, written before any W result was read or graded)
- 51 of the 462 runs failed with "Claude Code process exited with code 1". They were the last 51 runs to finish,
  with no success after the first failure, so the account's usage limit had been reached (not a tool failure).
- They are removed from w-all.json (backup: w-all.before-rerun.json) and rerun with the same command and settings
  after the limit reset. Their timings come from a later time window than the other 411 runs; the speed analysis
  is run twice, with and without the rerun requests, and both are reported if they differ.
