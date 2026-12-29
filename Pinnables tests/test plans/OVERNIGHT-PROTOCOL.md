# Overnight: the best mix of speed, quality and cost for Pinnables Sends (written before any run)

December 16, 2026. Goal: a setup for Sends that is as accurate as today's (Opus 5, effort not set, clean agent
setup, V8 prompt) and much faster and cheaper. Then build it into Pinnables and verify it.

## Data split, so nothing is tuned on the test that decides
- Dev set, for choosing and tuning: U1-U24 and W1-W26 on the demo app (50 requests, already seen).
- Held-out set, used once for the final decision: X1-X24, new requests on a new app made tonight with a different
  structure (CSS Modules, CSS variables, a sidebar layout). Written before any round 1 result is read, never used for
  tuning. Same mix of kinds as U, and some requests say "all", "every" or "just this one".
- React Bench is only rerun if the pin text itself (render.ts) changes. Then Pinnables runs once on the 230 clean
  cases with the final version, and the result is reported whatever it is.

## Round 1: model and effort (dev set, 2 tries, one shuffled batch, seed 20261217)
Arms: opus5 (today), opus55-med, sonnet55-med, sonnet55-low, haiku55 (effort not set, as before), haiku55-high.
Same prompt and clean setup for all.
Measured: right; right with nothing unasked (U grader's unasked check, W grader's collateral check); typical time
(geometric mean of per-request mean total time, paired bootstrap 95% range, 10,000 resamples); time to the last edit
(when the change shows on the page); estimated API cost at list prices; turns.
An arm moves on if its runs that are right with nothing unasked are within 3 of opus5's (out of 100) and it is
faster by the bootstrap rule. At most the two fastest of those move on.

## Round 2: setup (dev set, 2 tries, each arm next to the same arm without the change)
- G: Pinnables guidance appended to the agent's built-in system prompt: start at the named file; read the CSS that
  applies before changing layout or spacing; change existing properties instead of stacking new ones; put space
  between copies on their shared parent; don't ask a question when the pin already names the element; after the
  edit, reply with one short sentence.
- C: a short custom system prompt with the same guidance, replacing the built-in one.
A change is kept only if right-with-nothing-unasked drops by at most 1 and the typical time improves. At most two
rounds of wording changes, to limit tuning on the dev set.

## Final: held-out set (X, 3 tries, one shuffled batch)
Arms: today (opus5, V8 prompt, clean setup) and the chosen setup (plus the runner-up if it is close).
The chosen setup becomes the new default if all of these hold (fixed now):
1. Runs right with nothing unasked: chosen >= today minus 3 (out of 72).
2. No kind of edit where the chosen setup has 3 or more fewer of those runs.
3. Faster: the bootstrap 95% range of the typical-time ratio is entirely below 1.
4. Cheaper: lower estimated API cost per edit.
If it fails, today's model stays and only the changes that passed on their own are kept.

## Building it
The passing setup goes into the Pinnables service with tests (narrowest first, then the full suite), committed on a
local branch stacked on fix/claude-send-tools, fix/explicit-scope and perf/warm-start. Nothing is pushed or merged
into main.

## Not covered
Large real codebases, follow-up sends in one conversation, the Codex and Cursor agents.

## Amendment, before any round 1 run
The toolkit Pinnables uses (Agent SDK 0.3.233) bundles Claude Code 2.1.233, which refuses Opus 5.5 (it needs 2.1.280
or newer). Upgrading the toolkit is a download, so it waits for the owner. Claude Code 2.1.323 is already installed
on this Mac, so opus55-med runs on it, and a bridging arm, opus5-new (Opus 5 on 2.1.323), separates the effect of
the newer Claude Code from the effect of the model. Round 1 is 7 arms x 50 requests x 2 tries = 700 runs.

## Amendment, after round 1 ran and before any round 1 result was graded or read
- Smoke run: one held-out run (X1, haiku55, 1 try) checked that the held-out pipeline works end to end. It is not
  part of any result, and nothing was tuned on it. It showed the agent reading PageHeader.jsx and App.jsx before
  finding Orders.jsx, because "used in" listed only DOM ancestors.
- New pin text, V9: "used in" now lists the line that wrote each component on the way up React's tree, nearest
  first, one per file (commit 98eca21 on perf/overnight). The service build that turns pins into prompts is
  unchanged (the V8 build, the same one that made the dev and held-out prompts). Diffing V8 against V9 prompts:
  every prompt differs only in its "used in" line, except U12, which had no "used in" line before and so now also
  gets the existing "may be one copy of a shared component" sentence.
- Round 2 adds V9 as a third kind of change, with the same keep rule: right with nothing unasked drops by at most 1
  and the typical time improves. Because V9 is a product change that does not depend on the model, it is also
  measured on opus5, so it can be kept even if the model change fails the final.
- Thinking off is a fourth kind of change, only where the model and Claude Code allow it (Opus 5 and Haiku 5.5 at
  effort high or below). Neither Claude Code version here knows Sonnet 5.5's "between tools" mode.
- If V9 is kept, the final uses V9 held-out prompts for the chosen setup and V8 for today's setup, and React Bench
  is rerun once on its 230 clean cases with the V9 capture, reported whatever it shows.

## Round 1 result and decision (written right after the first analysis)
Clean runs out of 100 (opus5 98): opus55-med 98, opus5-new 99, sonnet55-med 97, sonnet55-low 96, haiku55 97,
haiku55-high 97. Typical-time ratio to opus5: sonnet55-low 0.484, sonnet55-med 0.486, haiku55 0.495,
haiku55-high 0.502, opus55-med 0.841 (all faster by the bootstrap rule), opus5-new 1.072 (slower).
By the rule, the two fastest move on: sonnet55-low and sonnet55-med. Haiku55 is third and statistically tied with
both (sonnet55-med vs haiku55 0.98, range 0.93 to 1.03) at about a thirteenth of Sonnet's cost, so it does not move
on, but it is added to the final held-out run as an information-only arm, using the chosen setup's prompt and
settings. It cannot be chosen there, whatever it shows.
Round 2 arms (dev set, 2 tries, one shuffled batch): for sonnet55-low and sonnet55-med each, V8 (control), V9,
V10, V8 + G; for opus5, V8 (control), V9, V10, V8 with thinking off. V10 = V9 plus "styled by" (the stylesheet
rules that style the element and its two nearest ancestors, read from the page's style sheets) and no empty
"## Instruction" heading under the pin. Each change is compared with its own model's control.

## Amendment before round 2 (after one smoke run per new arm kind on U14, not counted)
- The toolkit sends an empty system prompt when none is set, so "appended to the built-in prompt" would add Claude
  Code's whole default prompt and confound the test. G is therefore the protocol's option C: the guidance is the
  whole (short) system prompt.
- First wording of G ("read the stylesheet the element uses along with its source") sent a V8 run searching for
  stylesheets with Glob and Grep, since V8 names none. G is reworded to point at "styled by" and is tested on top
  of V10 (V10 + G against V10, same model). This counts as the first of the two allowed wording rounds.
- Written while round 2 ran, before any round 2 result was graded or read: "the typical time improves" means the
  same thing as in round 1, the paired bootstrap 95% range of the typical-time ratio (change vs its own model's
  control) lies entirely below 1. Clean runs are compared out of 100 per arm. Pairs: V9, V10 and thinking off
  against V8 on the same model; V10 + G against V10 on the same model.
- React Bench rerun plan (fixed before it runs): React Bench's own settings as on 2026-12-15 (Sonnet 4.6, its
  tools, 120 s limit with one retry, 10 at a time), on the 230 never-run cases, four conditions in one shuffled
  batch (seed 20261219, condition order rotated per case): no tool, Pinnables as measured on 2026-12-15 (same
  captured pins, same render), Pinnables V10 (pins recaptured with the V10 capture, rendered by the V10 build),
  and React Grab 0.2.0 (same copied text as before). Reported whatever it shows.
- Tie-breaks, written while round 2 ran, before any round 2 result was graded or read:
  - Pins: V10 contains V9. If both are kept, V10 is used. If only one is kept, that one. A pin change that is not
    kept comes off perf/overnight (moved to its own branch), and the final uses the kept pins for the chosen setup.
  - G is kept only on top of the pins it was tested with (V10). If V10 is not kept, G is not used.
  - Sonnet low vs medium: each model's setup is its control plus the changes kept for it. The one with more runs
    right with nothing unasked on the dev set is chosen; if they are within 1, the faster typical time is chosen.
  - The runner-up (the other Sonnet setup) joins the final only if it is within 2 clean runs, and only as
    information: like haiku55 there, it cannot be chosen, whatever it shows.
  - React Bench is rerun with the pin version that is kept (V10 or V9). If neither is kept, it is not rerun.

## Round 2 result and decision (written right after the first analysis)
Clean runs out of 100 and typical-time ratio to the same model's control (paired bootstrap 95% range):
- V9 ("used in" from React's tree): o5 +1, x0.98 [0.94-1.03]; sl +1, x0.99 [0.96-1.02]; sm -1, x0.98 [0.96-1.00].
  Not faster by the rule on any model: dropped.
- V10 (V9 + "styled by"): o5 +1, x0.90 [0.85-0.96] kept; sl +0, x0.90 [0.86-0.94] kept; sm -3, x0.89 [0.85-0.92]
  dropped. The extra unasked changes were read by hand and are real: on U9 and U15, "styled by" names a shared
  rule (.big in base.css, .row in TeamRow.css) and the agent changed it in place, which also changed other pages.
- Thinking off on o5: -1, x0.91 [0.86-0.96]: kept (for Opus only).
- G on V10: sl -2, x1.00 [0.97-1.03]; sm -2, x1.03 [0.99-1.06]: dropped.
Tie-break: Sonnet medium's setup is its control with nothing added (sm-V8, 98 clean, 8.2 s); Sonnet low's is
sl-V10 (95 clean, 7.2 s). More clean runs wins by more than 1, so the chosen setup is sm-V8: Sonnet 5.5 at
medium effort with today's prompt and pins. sl-V10 is 3 behind, so it does not join the final.

## Final arms (fixed before the final runs)
X, 3 tries, one shuffled batch, seed 20261220: o5-V8 (today), sm-V8 (chosen), h55-V8 (information only, the
chosen setup's prompt on Haiku 5.5), and o5-V10-nothink (information only: the setup Opus would keep if the
chosen one fails, so its held-out result can be reported; it decides nothing). The pass rules are the ones above.

## Final result (held-out X, 288 runs, all finished, no retries; written right after the analysis)
sm-V8 (Sonnet 5.5, medium effort, today's prompt) vs o5-V8 (today):
1. Clean runs 71 of 72 vs 72 of 72; needs at least 69: pass.
2. Worst kind: type 8 of 9 vs 9 of 9 (1 behind): pass.
3. Typical time 7.3 s vs 13.6 s, ratio 0.54 [0.49-0.58]: pass. Time to the edit 4.3 s vs 9.6 s (0.45 [0.40-0.49]).
4. Estimated cost per edit $0.0165 vs $0.0546 (0.30 times): pass.
The one run that was not clean (X9, try 1) changed the shared KpiTile module although the request said "just on
this page", so the Orders page's numbers grew too; the other two tries scoped it to the page.
Information only: h55-V8 69 clean (layout 12 of 15; X11 twice spaced every pair of buttons app-wide, X14 once),
0.59 [0.55-0.64]; o5-V10-nothink 71 clean (X14 once), 0.93 [0.88-0.97].
Decision: Sonnet 5.5 at medium effort becomes the default for Claude Sends. V9 and V10 (with the path guard) move
to their own branch, since they are not part of the chosen setup; React Bench is not rerun, because the pin text
that ships is the one measured on 2026-12-15.
