# Pin update: "filled from" and "paths are exact" (written 2026-12-28, before the run)

## What changed, and what it was designed on
Only the 100 development cases were used to choose and shape the changes. The Codex miss on `shadcn-tooltip-button`
(a counted case) prompted the work but no rule was fitted to it, and nothing here is expected to fix it.
1. `filled from`: when an element only draws what a file that uses it wrote, the pin names that file. On development
   pins it fires on all 5 whose source line is a wrapper's, and on 1 of the 95 whose source line is right.
   Dropped: the same line for plain text. It fired on 13 pins that were already right and fixed none.
2. `paths`: says the paths are recorded by the build and exact. In 15 development runs Codex searched to confirm
   the pin's paths in most of them.

## The run (one, no reruns)
- Only the new pin is run, on the same 60 cases as the first Codex run (seed 20261228). It is compared, case by case,
  with results already on file: agent alone and the Dec 24 pin, from Dec 28 (Codex) and Dec 24 (Claude Code).
  Changed before the run, to save cost, from three arms on 60 new cases.
- What that costs: these are not new cases (their results had been seen, though the changes were designed on
  development cases only), and old and new times come from different sessions. A small time difference could be
  the server's speed that day. The number of commands and the right files do not have that problem.
- Same settings as the runs compared with: Codex 2 at a time, Claude Code 6 at a time, one agent after the other.
- Codex CLI 0.180.0 on gpt-6.2-sol, effort high. Claude Code on claude-opus-5-5, default effort.
- Scoring as before: geometric mean, wrong = 120 s, 95% bootstrap range over cases, McNemar's exact test.

## Predictions
1. New pin against old: 5 to 20% less time on Codex, 0 to 10% less on Claude Code.
2. Right files: no lower than the old pin on either agent.
3. Fewer commands on both.

## Rules
- The new pin ships only if, on both agents, it names at least as many right files as the old pin and the time
  ratio's 95% range is not entirely above 1. If either fails, it does not ship and that is reported.
- "Faster" only if the range is entirely below 1. 60 cases cannot show a small accuracy difference either way.
- Limit to state: this asks only where the code is. An agent making a real edit still has to open the file, so
  the time the `paths` line saves here may be smaller on real edits.

## Full run on Claude Code (added 2026-12-28 after the 60-case result, before this run)
- The new pin on the other 170 of the 230 clean cases, Claude Opus 5.5, same settings. With the 60 already run that
  is one run per case on all 230. Those 60 results are known: 60 of 60 right, 32% less time than the old pin.
- Compared with the Dec 24 results on file for the same 230: Claude Code alone (212 right) and the old pin (226 right).
- Speed check: Claude Code alone again on the 60 cases, at the same time as this run (6 at once in total). If its
  time differs from Dec 24 by a ratio whose 95% range excludes 1, the time saved is also reported after dividing out
  that ratio, and the smaller of the two savings is the one to quote.
- Use the new pin if it names at least 226 right files and its time range against the old pin is entirely below 1.
  If it names fewer than 226, report which cases were lost and leave the decision open.
- Codex stays at 60 cases: a fair 230 needs its alone arm too (about $12), and would not change which pin to use.
- Limit, as above: this measures naming the file, not making an edit.

## Full run on Codex (added 2026-12-28 at Pranavi's request, before this run; replaces "Codex stays at 60 cases")
- The other 170 clean cases, none of them run on Codex before. Codex alone and the new pin, side by side, order
  alternating, gpt-6.2-sol at high, 2 at a time, started after the Claude Code run has finished.
- Reported two ways: the 170 on their own (never seen, both arms in one session), and all 230 with the first 60.
  If they disagree, the 170 are the ones to trust.
- Shuffled, so if the credits run out the finished cases are still a random sample. Only cases with both arms count,
  and the number of cases is stated. Runs that fail for lack of credits are not recorded as wrong answers.
- Prediction: 50 to 65% less time, right files within 3 of Codex alone.
- The old pin is not run on these 170, so on Codex old and new are compared on the first 60 only.

## Audit and third version (added 2026-12-28, before any run of it)
### What the audit found
- The `filled from` rule was shaped on 6 development pins. On the 230 it fired on 11 pins and the source line
  named another file than the answer key on 10 of them, so the signal held. What was never tested before the
  counted run was whether an agent acts on the line. Codex did on 7 of those 10 and answered the wrapper on 3.
- Correction: the earlier report said `filled from` appeared on none of Codex's six misses. It appeared on three.
- In all 13 clean cases where the source line names another file than the answer key, Codex answered without
  running a command. It answered the source file in 6. Alone it got all 13 right. Claude checked in 5 of 13.
- The benchmark's question says "find the source file" and the pin has a line labelled `source`. The match
  in wording may carry part of the result. Checked below with a question that does not use the word.
- Only two models had run the new pin. Sonnet 4.6 and Haiku 5.5 are added below.
- Nearly all the time saved is from answering without opening a file (194 of 230 Claude runs, 216 of 230 Codex
  runs). A real edit opens the file anyway. Already a stated limit.
### Rules not adopted, because they would fit the test
- Anything keyed to folder names (`lib/`, `ui/`).
- A rule for the two Radix cases: the pin is right about where that div is written, the answer key asks about
  the component around it, and the 3 development pins of that shape all point the other way.
- Leading with the caller whenever text is handed down: 13 development pins say the source line is right.
- Leading with the caller whenever a line is shared: 19 development pins say the source line is right.
### The change
One line has to be the answer. When the source line is shared by several elements on the page AND this
element's insides were written in another file (`filled from`), that line becomes `source`, the title and
`component` name its component, and the shared line is listed once as `wrapper`. Every other pin is unchanged:
309 of 324 pins have byte-identical text (5 development pins and 10 clean pins change).
On development pins the condition holds on 5, and the answer key agrees on 5 of 5. The one development pin
with `filled from` on a line of its own (not shared) is left as it was.
### Small batch, Claude Code, development cases only
- Wrapper cases: the 5 changed development pins, current pin against new, 2 runs each, on Claude Opus 5.5,
  Sonnet 4.6 and Haiku 5.5, with the benchmark's question and with one that does not say "source"
  ("In this Next.js app, which file defines this React component? ...").
- Wording check: 15 other development cases (seed 20261229), new pin (same text as current), both questions,
  Opus 5.5 and Haiku 5.5.
- Predictions: (1) on the wrapper cases the new pin names the right file at least as often as the current one on
  every model; (2) it is not slower on Opus 5.5; (3) fewer steps; (4) without the word "source" the right files
  on the 15 stay within 1 per model.
- It goes on to the final run if (1) and (2) hold. If (4) fails, that is a limit to state, not a reason to tune.
### What the final 230 can and cannot show
The 6 Codex misses and 3 Claude misses were read to understand the cause, so the 230 are not blind for this
change on the 10 pins it alters. On the other 220 the text is identical, so they can only show nothing broke.
Both numbers are reported: all 230, and the 10 changed pins on their own.

### Small batch result (2026-12-28, 180 runs, none failed)
- Wrapper cases, right files out of 20, current pin then new pin: Opus 5.5 20 and 20, Sonnet 4.6 20 and 20,
  Haiku 5.5 4 and 20. Haiku 5.5 with the current pin answers the wrapper's file, mostly without a step, which is
  what Codex did on the 230. Prediction 1 held.
- Typical time, current then new: Opus 5.5 5.26 s and 3.72 s, Sonnet 4.6 8.21 s and 6.68 s. Prediction 2 held.
- Steps per run, current then new: Opus 5.5 0.05 and 0, Sonnet 4.6 0 and 0.10, Haiku 5.5 0.35 and 0.55.
  Prediction 3 held on Opus 5.5 only.
- Wording check, 15 other cases: 15 of 15 with either question on Opus 5.5 and on Haiku 5.5. Prediction 4 held.
  Haiku 5.5's wrapper misses were the same with either question (2 of 10 right each), so the cause is the
  address on the `source` line, not the word in the question.

### Naming check, development cases only (added before it ran)
The small batch named a changed pin by the component that filled the wrapper. In an ordinary app the most common
wrapper is a shared card whose children are written in a page. There that rule would title a pinned card with the
page's name, which says less than the name it replaces. No test case has that shape, so the benchmark cannot see
it, and the choice is made here on purpose rather than left to the 230.
Three names for the same changed pin, every other line equal:
- A, the filler alone: `ProjectedAlertStrip` (as tested in the small batch).
- B, the wrapper alone: `ProjectionOutlet` (the name the pin has today). Run to learn whether the address or the
  name does the work. Not a candidate.
- C, both: `ProjectionOutlet in ProjectedAlertStrip`.
The 5 development wrapper cases, 2 runs each, both questions, Opus 5.5, Sonnet 4.6 and Haiku 5.5, interleaved.
Rule: use C if it names the right file at least as often as A on each model (one miss in 20 allowed on
Haiku 5.5) and its typical time on Opus 5.5 is under the current pin's 5.26 s. Otherwise keep A.

### Naming check result (2026-12-28, 180 runs, none failed)
Right files out of 20, names A, B, C: Opus 5.5 20, 20, 20. Sonnet 4.6 20, 18, 20. Haiku 5.5 20, 16, 12.
Typical time on Opus 5.5: 4.05 s, 4.98 s, 4.93 s. C fails the rule on Haiku 5.5, so A stays, as tested.
What it shows: moving the address did most of the work (Haiku 5.5 went from 4 of 20 with the current pin to 16
with the address moved and the old name), and the name did the rest (20). Whenever the wrapper's name is in the
title, some runs answer the wrapper's file. The pin's name and its address have to point at the same file.
Limit kept on record: in an app where a shared card's children are written in a page, this titles the pinned card
with the page's component, and the card's name appears on the `wrapper` line only. No test case has that shape.

## Final run of the third version (added 2026-12-28, before it ran)
- What runs: the third version of the pin, once on each of the 230 clean cases. First Claude Code on Claude
  Opus 5.5, 4 at a time. Then Codex on gpt-6.2-sol at high, 2 at a time, the new pin only, as Pranavi asked.
  Same prompt, grading, limit and retry as every earlier run. Nothing else runs on the machine meanwhile.
- Compared with what is on file for the same cases: alone (Claude Code Dec 24, Codex Dec 26 and 28), the first pin
  (Claude Code 230 cases, Codex 60), and the second version of the pin (both Dec 28).
- The change alters 10 of the 230 prompts. The other 220 are byte-identical to the second version's (6 of them
  have no pin at all). Those 220 are the control: between this run and the second version's run they can differ
  only by the day's speed and by chance. Their time ratio is the drift. Their right-file count is the noise floor.
- The effect of the change is read on the 10 changed pins: right files, and their time ratio divided by the
  control's ratio. Ten cases give a wide range, and the range is reported.
- Not blind: I read the second version's failures to find the cause, and 3 of the 10 changed pins are among
  Codex's. So the 230 are not a blind test of this change. The blind tests were the development cases above.
  What the 230 can show is whether the change does what the development cases said, and that nothing else moved.
- Predictions.
  Claude Code, Claude Opus 5.5: 226 to 228 right (second version 227). All 10 changed pins right, as before, in
  less time than with the second version after drift. Same misses on the two Radix cases. Whole-set time within
  5% of the second version's after drift, since 220 prompts did not change.
  Codex: 226 to 228 right (second version 224, alone 227). The three shared-wrapper misses turn right
  (projected-action-bar, tunnel-sidebar-actions, tunnel-sidebar-status). The two Radix cases and
  shadcn-tooltip-button stay wrong: their prompts did not change. 55 to 65% less time than Codex alone.
- Rule. The third version replaces the second if on the 10 changed pins it names at least as many right files as
  the second version on both agents, and either more on one of them or the same in less time on Claude Code
  (point estimate after drift). If it names fewer on either agent it does not ship. A difference on the 220
  identical prompts is chance, is reported, and does not pick the version.
- If Codex credits run out, the finished cases are a random sample (shuffled order). Failed runs are not recorded
  as wrong answers, the count of finished cases is stated, and the run can be resumed.
- Limit, as before: this measures naming the file, not making an edit.

### Final run, Claude Code result (2026-12-28, 230 of 230 recorded, none failed)
- 226 right (second version 227, first pin 226, alone 212). 54% less time than alone (49 to 59), 16 gained, 2 lost.
- The 10 changed pins: 10 of 10 right with both versions. Steps 0.40 then 0. Typical time 6.43 s then 5.09 s:
  21% less (range 15% more to 46% less), and 23% less after dividing out the control (13% more to 47% less).
- The 220 identical prompts: typical time ratio 1.030 (0.971 to 1.094). 3 answers flipped on the same text
  (factory-throughput-card turned right, factory-avg-session and factory-disk-card turned wrong). So one or two
  cases either way is chance on this model, and 226 against 227 is not a difference.
- All four predictions for Claude Code held. The Claude Code half of the rule is met (same right files on the
  changed pins, less time by point estimate).

### Final run, Codex: stopped before the first case (2026-12-28)
The API answered "Quota exceeded" on the first three calls. The runner stopped, recorded nothing and spent
nothing. No Codex result exists for the third version yet. The run starts again from zero when there is credit.

### Stand-in while Codex waits (added before it ran)
Claude Haiku 5.5 failed on the development wrapper cases the way Codex failed on the 230. So: Haiku 5.5 on the
10 changed clean pins, second version and third version, 2 runs each, the benchmark's question. 40 runs.
Prediction: the third version right on at least 18 of 20, the second on fewer than half.
This is not the Codex run and does not replace it. Not blind, as stated above.

### Stand-in result (2026-12-28, 40 runs, none failed)
Haiku 5.5 on the 10 changed clean pins, right files out of 20: second version 10, third version 20.
The third version met its prediction (at least 18). The second version's did not hold: I said fewer than half
and it got exactly half. With the second version it missed 5 pins both times (adapter-incident-banner,
adapter-team-member-row, projected-action-bar, projected-breadcrumb, projected-stats-row). Codex had missed
3 of the 10, and only projected-action-bar is on both lists: each agent that does not check falls on different
pins of the same shape.
Still open: the Codex run itself.

## After the Claude result: is anything left to improve before the Codex run? (2026-12-28)

### Where the third version still costs Claude Opus 5.5 steps (read from the 230, so these cases are no longer blind for what follows)
- 220 prompts were byte-identical in the second and third version, run twice. Steps were taken in 58 of those 440 runs.
- A shared source line (`copies` above 1): steps in 33 of 82 runs (40%). Every other pin: 25 of 346 (7%).
- 23 cases took steps in both runs. 10 are factory cases, 7 are pins whose title is another file's component, 3 more sit on a shared line.
- All three answers that flipped between the two runs are factory cases.

### Finding A: a borrowed title (a bug)
The build plugin names the component around a JSX element only when the function is declared or assigned directly
(`const Card = () => ...`). Inside `forwardRef(...)` or `memo(...)` it finds no name and writes no `data-pin-component`.
Capture then takes the nearest ancestor element's name, which is a parent from another file (a polymorphic button is
titled "StyledGrid", its layout parent). 10 pins have a borrowed title: 3 development, 7 clean. On 9 of them the name is
from another file. All 7 clean ones took steps in both runs (14 of 14 runs).
The fix does not depend on the answer key: a pin's name must come from the file its source line is in.

### Finding B: factory-made components (a hypothesis, to be tried on development cases before any code)
Diagnostic, development cases only, Claude Opus 5.5, third version, 12 cases x 3 runs, tool inputs kept
(`dev-why-claude.json`): 36 of 36 right, steps in 13 runs. On the 8 factory cases: steps in 10 of 24 runs.
What it did: read the source file "to confirm the factory" (8 runs), or searched for the factory's name and the copy's label,
for example `createCard\(|Latency` (5 runs). The question names the factory (`createCard()`); the pin never does
(it says component `Card`).
Idea: say where the component is defined: `Card  lib/create-card.tsx:10  (defined inside createCard())`.
The plugin can know this (a component defined inside another function).

Go or no-go for building B, stated before the try: a mock of that line (function names typed by hand, 8 development
factory pins, 3 runs each, Claude Opus 5.5) must take steps in at most 5 of 24 runs, against 10 of 24 just measured,
with no wrong answer. Otherwise B is dropped and only A is built. One wording, no second try.

### Not pursued, and why
- The two Radix cases: the element is written in the page and handed into the Radix component. That shape occurs on
  exactly these 2 pins of 324 and on no development pin, so any rule for it would be written from the two cases it fixes.
- The tooltip button: its text is handed down from the file the key wants; 13 development pins of the same shape want
  the shared file instead.
- Rewording the `copies` line to name where this copy is used: it would change 51 clean pins and could pull agents that
  do not check toward the page file. The diagnostic gives it weak support (label searches in 5 of 36 runs).

### Go/no-go result for B (24 runs, none failed)
Mock line on the 8 development factory pins, Claude Opus 5.5: steps in 3 of 24 runs (third version, an hour earlier: 10 of 24).
24 of 24 right in both. The bar was at most 5, so B is built. Times are not compared: the two arms did not run interleaved.

## Fourth version (built 2026-12-28, after the Claude result for the third)

### What changed in the code (each with a test written first and watched failing)
- Build plugin: an element written inside `forwardRef(...)` or `memo(...)` now gets the name of the component it is
  assigned to (`const Button = forwardRef(() => ...)`), and a named function handed to a wrapper names itself. A hook is
  not a wrapper (`useMemo(() => <p />)` stays with the component around it).
- Capture: a name is taken only from the file the source line is in (the element's own stamp, a parent stamped in the
  same file, or the component of that file React says rendered it). Otherwise the pin has no name. Never a parent's from another file.
- Build plugin, page helper, capture, schema, renderer: a component defined inside another function is tagged with that
  function's name, and the row for the component that drew the element says `(defined inside createCard())`.
  Only an identifier is ever printed (the page writes it).
- Tests: `tests/named-in-its-own-file.test.ts`, 10 tests. Whole suite 485 of 485, build and type check clean.

### What changed in the pins (no answer key used)
All 330 cases re-captured with the new plugin and capture code (`pins-v4.json`; the earlier capture is untouched).
- Fields that differ from the earlier capture: `componentName` on 9 pins, `outerHtml` on the same 9 (the element now
  carries its own name), `components` on 40 pins and only by an added `within`, `rect` on 5 pins (not printed).
- Text the agent sees: 287 pins byte-identical to the third version, 37 changed: 10 development, 27 clean.
  9 get a new title (2 development, 7 clean), 28 get the "defined inside" phrase (8 development, 20 clean).
  The new renderer changes nothing when given the old pins.
- The 27 changed clean pins are not blind for this change: the two ideas came from where Claude took steps on the 230.
  The other 203 clean prompts are identical to the third version's and are the control.

### Small batch, development pins only (plan written before the run)
Arms: third version (old capture, old renderer) against fourth (new capture, new renderer), interleaved, concurrency 4.
- Claude Opus 5.5: the 8 factory pins, benchmark question and a neutral one that does not name the factory
  ("Latency metric card" in place of "Factory-generated Latency metric card created by createCard() in a lib file"),
  2 runs each: 64 runs. The 2 title pins, benchmark question and the earlier paraphrase, 2 runs each: 16 runs.
- Claude Haiku 5.5 (stands in for an agent that does not check): all 10 pins, benchmark question, 2 runs each: 40 runs.
120 runs in all. Why the neutral question: the benchmark names the factory in every factory question, and a real request
would not. The fix must not depend on that.

Predictions
1. Right answers: every arm on every model names the right file on all runs.
2. Factory pins, benchmark question, Opus 5.5: the third version takes steps in about 6 of 16 runs, the fourth in at most 3.
3. Factory pins, neutral question, Opus 5.5: the third version takes steps less often than with the benchmark question;
   the fourth is no worse than the third.
4. Title pins, Opus 5.5: the third version takes steps in at least 6 of 8 runs, the fourth in at most 3.
5. Time on Opus 5.5 over the changed pins: lower with the fourth (a lean; 16 to 32 runs an arm).

Rules for going on to the clean pins (all must hold)
- No arm of the fourth version has more wrong answers than the third on the same model and question.
- Opus 5.5, factory pins, benchmark question: runs with steps in the fourth are at most half the third's.
- Opus 5.5, factory pins, neutral question: runs with steps in the fourth are at most the third's plus 1.
- Opus 5.5, title pins: runs with steps in the fourth are at most half the third's.
If a rule fails, that part is taken out (the two parts are separable) and the result is reported as it is.

Added before the run (no runs yet)
- A gap in my own change, found by reading it again: a list built in a loop (`const Rows = rows.map((row) => <tr />)`)
  would have been named like a component. Test written, watched failing, then loops and promise callbacks were left out
  of the wrapper rule. Suite 486 of 486.
- Real-code check of the naming change, old plugin against new, element by element, no app run and no answer key:
  benchmark app 3,184 elements: 256 gain a name (every one declared with `memo(` or `forwardRef(`), 0 renamed, 0 lost;
  my portfolio 1,213 elements and the Pinnables source 395 elements: 0 gained, 0 renamed, 0 lost.
- The capture above is still the final code's: the plugin as it stands stamps all 545 benchmark files byte for byte
  the same as the bundle the capture was taken with, and capture, page helper and renderer have not changed since.
- The 27 changed clean pins do not overlap the 10 that changed in the third version.

### Confirmation on the clean pins (plan written while the development batch was still running, before any of its results were read)
Runs only if the development rules above pass. If one of the two parts fails, its pins are dropped from this step.
- Cases: only the clean pins whose text changed: 27 (20 factory, 7 title). The other 203 clean prompts are byte-identical
  to the third version's, so their results on file stand. Running them again would add noise, not information.
- Arm: fourth version only, Claude Opus 5.5, the benchmark question, the same runner and settings as the 230 run
  (`final-claude.ts`, concurrency 4), 2 runs each: 54 runs.
- Compared with what is on file for the same 27 pins: 2 runs each from the second- and third-version 230 runs
  (their text for these pins was the same in both). On file: right 51 of 54 (wrong: factory-avg-session,
  factory-disk-card, factory-throughput-card, once each), steps in 37 of 54 runs (factory 23 of 40, title 14 of 14),
  typical 8.10 s with a wrong answer counted as 120 s.
- These 27 are not blind for this change: both ideas came from reading where Claude took steps on the 230.
  Neither idea uses the answer key, and the wording of the factory phrase was fixed on development pins.
- Times here are across sessions, not side by side. Last time the same prompts drifted 3% between sessions, so only a
  difference well beyond that is read as real. Side-by-side timing comes from the development batch.

Predictions
1. Right answers: at least 51 of 54, most likely 53 or 54.
2. Runs with steps: title pins at most 4 of 14 (on file 14); factory pins at most 12 of 40 (on file 23).
3. Typical time on the 27: about 5 to 6 s (on file 8.10 s).
4. Put together with the 203 results on file: about 4.7 to 4.8 s typical on the 230 (third version 5.03 s),
   227 or 228 right (third version 226).

Rule for calling the fourth version the candidate for the Codex run (all must hold)
- Right answers on the 27 are not fewer than on file (51 of 54).
- Runs with steps on the 27 are fewer than on file (37 of 54) by more than chance: an exact two-sided test on pins
  that changed between "steps in both runs" and "steps in neither" is not needed if the count is at most 18 of 54.
If the rule fails, the third version stays the candidate and this section stays in as a null result.

### Development batch result (2026-12-28, 120 runs recorded, none failed)
Rules: all four pass.
| Claude Opus 5.5 | third version | fourth version |
|---|---|---|
| factory pins, benchmark question (16 runs each): right | 15 | 16 |
| factory pins, benchmark question: runs with steps | 6 | 1 |
| title pins, benchmark question and paraphrase (8 runs each): right | 8 | 8 |
| title pins: runs with steps | 6 | 0 |
| factory pins, my neutral question (16 runs each): matches the key | 4 | 8 |
| factory pins, my neutral question: runs with steps | 16 | 14 |
Claude Haiku 5.5, all 10 pins, benchmark question (20 runs each): right 20 and 20, runs with steps 17 and 17.

Time, fourth over third, pairs run side by side, interval resamples pins:
- Opus 5.5, title pins: 0.585 (8 pairs on 2 pins, so the interval means little; every pair but one was faster).
- Opus 5.5, factory pins, benchmark question: 0.890 (0.575 to 1.278), 16 pairs. Not clear of 1.
- Opus 5.5, benchmark question and paraphrase together: 0.774 (0.578 to 1.094), 24 pairs. Not clear of 1.
- Haiku 5.5, all 10 pins: 0.894 (0.846 to 0.943), 20 pairs. Not predicted, so a hint only.

Predictions against results
1. "Every arm names the right file on all runs": WRONG. Benchmark question: one miss in the third version
   (factory-latency-card answered the page). Neutral question: 4 of 16 and 8 of 16 matched the key.
2. Factory, benchmark question, about 6 of 16 then at most 3: held (6, then 1).
3. "With the neutral question the third version takes steps less often": WRONG, it took steps in 16 of 16.
   "The fourth is no worse": held (14).
4. Title pins, at least 6 of 8 then at most 3: held (6, then 0).
5. Time lower on Opus 5.5: direction held, not clear of chance at this size.

The neutral question was a poor probe, and it is mine, not the benchmark's
- Taking the factory out of the question changed what is being asked. "Latency metric card. Where is it defined?"
  has two fair answers: the factory file that draws every such card, or the page line that makes this one
  (`const LatencyCard = createCard({...})`). The key accepts only the factory file.
- With either pin, Claude went looking for the line that makes this card and answered the page in 12 of 16 runs
  (third) and 8 of 16 (fourth). Only the fourth 5, only the third 1, exact p = 0.22: no difference shown.
- Read as: the factory phrase does no harm when the request does not name the factory, and no benefit is shown there.
  Its measured benefit is for requests that name the factory, which every factory question in the benchmark does.
  The title fix does not depend on the wording (it held on the benchmark question and on a paraphrase).
- A limit this exposes, not acted on: for a part made by a factory there are two files that matter, and the pin
  leads with one. Which is "right" depends on the request. Saying where this particular part is made
  (the line that calls the factory) would be a new line in the pin and a product decision. The benchmark cannot judge
  it, because its key takes only the factory file.

### Confirmation result on the clean pins (2026-12-28, 54 runs recorded, none failed)
Rule: passes (right answers 54 of 54 against 51 on file; runs with steps 8 of 54, limit 18).
| The 27 changed clean pins, Claude Opus 5.5, 2 runs each | on file (second and third version) | fourth version |
|---|---|---|
| right | 51 of 54 | 54 of 54 |
| runs with steps, all 27 | 37 | 8 |
| runs with steps, 7 title pins | 14 of 14 | 0 of 14 |
| runs with steps, 20 factory pins | 23 of 40 | 8 of 40 |
| typical time, wrong counted as 120 s | 8.10 s | 5.87 s |
Pins with fewer step-runs than on file 18, more 2 (factory-priority-badge, factory-success-alert), same 7:
exact two-sided p = 0.0004. Steps in both runs before and in neither now: 13 pins. The reverse: 0.
The three misses on file (factory-avg-session, factory-disk-card, factory-throughput-card, once each) are right in both runs.

The 230 put together (203 results on file with byte-identical prompts, plus these 27), Claude Opus 5.5
| | right | typical | no-step answers | less time than Claude Code alone |
|---|---|---|---|---|
| Claude Code alone | 212 | 11.00 s | | |
| third version, as run | 226 | 5.03 s | 193 | 54% (49 to 59) |
| fourth, with run 1 | 228 | 4.79 s | 210 | 56% (52 to 61) |
| fourth, with run 2 | 228 | 4.83 s | 204 | 56% (51 to 61) |

Predictions against results: 1 held (54). 2 held (title 0 of 14, factory 8 of 40). 3 held (5.87 s).
4 held for right answers (228); typical 4.79 to 4.83 s is at the top edge of the 4.7 to 4.8 s I wrote.

How far this can be trusted
- Not blind: the two ideas came from reading where Claude took steps on these same 230. The answer key was not used,
  and the development pins, never part of the 230, show the same thing side by side.
- 228 against 226 is two cases, which is inside chance (3 of 220 identical prompts flipped between sessions before).
  What is solid is the fall in extra steps.
- Time on the 27 is across sessions: fourth over on-file 0.725 (0.583 to 0.876) with wrong counted as 120 s,
  0.837 (0.743 to 0.945) in raw seconds. On the 5 pins that took no step in all four runs, this session was slower
  (4.55 s on file, 5.38 s now), so drift between sessions does not explain the gain and may hide some of it.
- All 20 clean factory questions name the factory ("created by createCard() in a lib file"). The factory phrase is
  shown to help that kind of request. For a request that does not name the factory no benefit is shown (see above).
  The 7 title pins do not depend on the wording.

What this means for the Codex run
- With the second version's pin Codex already had these 27 pins right, 27 of 27, with commands in 3 runs.
  So the fourth version is expected to change little there. Expectation stays: about 227 of 230 (level with Codex alone)
  and about 61% less time.
- The Codex 230 should read the fourth version's capture so both agents are measured on the same pin:
  `BENCH_PINS=pins-v4.json BENCH_SLICE=clean BENCH_N=230 BENCH_ARMS=pinnables-new BENCH_EFFORT=high BENCH_MODEL=gpt-6.2-sol BENCH_CONCURRENCY=2 BENCH_OUT=v4-codex-gpt-6.2-sol-high.json BENCH_BUDGET_USD=9.5 npx tsx e2e/final-codex.ts`

Where the gain on the 230 comes from (Claude Opus 5.5, same composite, one part at a time)
| | right | typical | less time than Claude Code alone |
|---|---|---|---|
| third version, as run | 226 | 5.03 s | 54.3% |
| naming fix only (7 pins swapped in) | 226 | 4.96 to 4.97 s | 54.8 to 54.9% |
| factory phrase only (20 pins swapped in) | 228 | 4.86 to 4.89 s | 55.6 to 55.9% |
| both (27 pins) | 228 | 4.79 to 4.83 s | 56.1 to 56.4% |
Most of the movement, and both extra right answers, come from the factory phrase, the part that fits how the
benchmark words its factory questions. The naming fix is a bug fix that holds whatever the wording, and on its own
it moves the 230 by about half a point.

## Codex run of the fourth version (plan written 2026-12-28, 17:25 EST, before any Codex run of it)

Her decision (2026-12-28): keep both fixes, run the Codex 230 once on the fourth version, and treat the result as the final Codex numbers.

### What is run
- The 230 clean cases, one arm: Codex with the fourth version's pin. Codex CLI 0.180.0 (the same build as the earlier
  Codex runs today), API-key login, gpt-6.2-sol, effort high, concurrency 2, read-only sandbox, 120 s limit,
  React Bench's own retry. Same runner as the earlier Codex runs. The only changes to it are the name of the capture
  file and a dry-run option that writes out the prompts; the lines that build and send a prompt do the same thing.
- Not rerun, by choice: Codex alone (227 right, typical 5.22 s) and the earlier pins. They were measured
  earlier the same day, 16:28 to 17:22 UTC, on the same machine with the same settings.

### Checked for free before spending
- The 230 prompts the runner will send were written out and match an independent rebuild, 230 of 230.
- Against what Codex was sent in the second-version run: 193 prompts are byte-identical (187 with a pin and 6 plain
  questions where no pin could be captured), 10 changed in the third version, 27 in the fourth, none in both.
- No prompt mentions the capture folder or the answer-key folder. Every path in a pin is under the agent's folder.
  The agent's folder has no answer key, and no file in it changed since the first Codex run today.
- The scoring script (`analyze-codex-v4.py`) was written first and reproduces the second version's result from the
  files on record: 224 right, 2.01 s, 61% less time (57 to 65).
- The runner differs from the copy saved after the second-version run only in the lines described above.

### What counts as the final numbers
- Right answers of 230 against Codex alone (227), with an exact test on the cases that differ.
- Typical time (geometric mean, a wrong answer counted as 120 s) and the percent less time than Codex alone,
  with an interval from resampling cases.
- Drift check: the 193 byte-identical prompts, this session against the earlier one. If the interval of that time
  ratio includes 1, the headline is the figure as measured. If it does not, the headline is the figure with that
  ratio divided out, and both are shown.
- Integrity check: on identical prompts answered with no command in both sessions, the input token count must be
  the same. If it is not, the harness or the Codex build changed, and I say so.

### Validity rules, fixed now
- A case that fails before a turn completes (quota, network) is not recorded, and the same command is run again to
  fill it in. If credit runs out, I stop, report what exists as incomplete, and give no headline.
- A run flagged as rate-limited is rerun once after the main pass, because waiting on a limit is the account's doing
  and none of the earlier runs had one. Both attempts are reported and the rerun is used.
- Timeouts, retries and runs that name no file are kept as recorded and listed. They are outcomes under the
  benchmark's own rules.
- One pass. No second run of the 230 if the result is not what I hoped, no change of settings, nothing dropped.

### Predictions
1. Right: 227 of 230, range 225 to 229. The three wrapper cases the second version lost (projected-action-bar,
   tunnel-sidebar-actions, tunnel-sidebar-status) come back, at least 2 of 3. radix-accordion-content,
   radix-tabs-panel-content and shadcn-tooltip-button stay wrong, since no version changes them.
2. The 10 pins changed by the third version: at least 9 of 10 right (second version 7).
3. The 27 pins changed by the fourth version: 26 or 27 right (second version 27), commands in at most 3 runs
   (second version 3).
4. Typical time 1.9 to 2.0 s (second version 2.01 s), which is 61 to 64% less time than Codex alone,
   if the session does not drift.
5. Answers with no command: 215 to 222 of 230 (second version 216).
6. Control: the same verdict on at least 188 of the 193 identical prompts.
7. Against Codex alone on right answers: level. The exact test will not show a difference either way.

### Run log
- 2026-12-28 17:27 EST. Smoke case on a development pin (factory-latency-card, separate output file): not recorded.
  Codex stopped before a turn completed with "Your API key has reached its spend limit." Nothing was spent and
  nothing was recorded. The 230 has not started.
- 2026-12-28 17:30 EST. Cause: the API key had reached its own monthly spending cap, so every request was
  refused. Nothing to do with the test itself.
- Cost correction. Checked against the provider's billing page, my cost counter is about right, if anything
  about 10% low. My earlier statement that the real cost was about half the counter was wrong: it rested on a
  billing figure that had not caught up. The fourth-version arm (counter $7.21 for the second version's 230)
  should really cost about $7.35 to $8.15, which is more than the budget left.
- Waiting on the key's cap to be raised, and on a choice between all 230 and a smaller run. Nothing run.

### Change of plan (2026-12-28, 17:40 EST, still before any Codex run of the fourth version)

Why: the key refused the smoke case (its monthly cap), and all 230 would cost about $8, more than the budget left.
I had said the cost was about half that, which was wrong. The choice was to run only
what changed, with a control, and reuse today's results for the rest.

What is run now
- Fresh, in one session: the 37 prompts whose text differs from what Codex was sent in the second-version run
  (10 changed by the third version, 27 by the fourth), plus 30 unchanged prompts as a control. 67 runs in one
  mixed order.
- Reused: the results on file for the 193 unchanged prompts, from the second-version Codex run earlier today
  (same machine, Codex build, model, effort and runner). Their prompts are byte-identical to what the fourth
  version sends (checked above).
- The fourth-version number for Codex is therefore assembled: 193 results on file plus 37 fresh. It is always
  reported with that note.

Control
- Drawn before the run by a fixed seed (20261228): 30 of the 187 unchanged prompts that carry a pin. The 6
  unchanged prompts with no pin were left out before drawing, because every rerun prompt carries a pin and a plain
  question takes several commands, so it would measure a different kind of run. One draw, not redrawn. On file
  those 30 are all right and 28 used no command.
- Run order: the 37 and the 30 shuffled together by the same seed, so both see the same conditions.
- Drift = this session's time over the time on file, on control cases right in both. If its interval includes 1,
  the headline is the figure as measured. If not, the headline is the figure with the 37 fresh times divided by
  the drift (a wrong answer still counts as 120 s), and both are shown.
- The control's fresh results are used only for that. The assembled number uses the results on file for all 193
  unchanged prompts, these 30 included.
- The scoring script was rewritten for this design before the run and tested twice on results on file. It
  reproduces 224 right, 2.01 s, 61% less time. With the same results made 20% slower it reports a drift of 1.200
  and corrects back to the same figures.

What this design cannot show
- The 193 carried-over results include 3 wrong answers (radix-accordion-content, radix-tabs-panel-content,
  shadcn-tooltip-button). So the assembled count cannot exceed 227 of 230, which is what Codex alone got. A fresh
  run of all 230 could have landed a little higher or lower on those, since answers on unchanged prompts flip
  between runs now and then.
- Run-to-run noise on the unchanged prompts is measured on the 30 control cases only.

Unchanged from the plan above: settings, runner, validity rules, one pass, nothing dropped.
Cost: 67 runs and one smoke case, about $2.30.

Predictions for the assembled number (these replace 1, 5 and 6 above, which were written for a fresh 230)
1. Right: 227 of 230 (range 225 to 227), which is 190 carried over plus 35 to 37 of the 37 fresh.
2. Third-version pins: at least 9 of 10 right (second version 7). Of the three wrapper cases the second version
   lost, at least 2 come back.
3. Fourth-version pins: 26 or 27 of 27 right, with a command used in at most 3 runs (second version 3).
4. Typical time 1.9 to 2.0 s, which is 61 to 64% less time than Codex alone.
5. Answers with no command: 216 to 219 of 230 (182 carried over plus 34 to 37 fresh).
6. Control: the same verdict on at least 29 of 30, and a drift between 0.85 and 1.15.
7. Against Codex alone on right answers: level at best. The exact test will not show a difference.

### Run log, continued
- 2026-12-28 17:47 EST. Still refused: the key's cap had not been raised yet. Nothing run or spent.
- 2026-12-28 17:49 EST. The key's monthly cap was raised. The smoke case went through: right file,
  1.8 s, no command, no error. It is a development pin and is not counted.

### Result of the Codex run of the fourth version (2026-12-28, 17:50 to 17:51 EST)

Run
- 67 of 67 runs recorded in one pass, 22:50:19 to 22:51:16 UTC, exit 0. No run was refused, rate-limited, timed
  out or retried. Every run named a file and reported usage. Nothing was dropped and nothing was rerun.
- The inputs matched their fingerprints at the start. Machine: 10 cores, load 2.3 at the start, 3.2 at the end.
- Scored with `analyze-codex-v4.py` exactly as it stood before the run (sha256 starts 7fb22ec6).

Control, 30 unchanged prompts, this session against the results on file
- Right 30 of 30 in both sessions. The same file named on 30 of 30.
- Drift, by the measure fixed before the run: 1.029 (0.914 to 1.128). The interval includes 1, so by the rule the
  headline is the figure as measured.
- Input tokens identical on 28 of 28 prompts answered with no command in both sessions. Same prompt, same
  harness, same Codex build.
- Seen after the fact: on those 28 alone this session took 1.078 times as long (1.013 to 1.152). That is not the
  measure I fixed and I did not switch to it. It works against the fresh runs, so the figure as measured is on
  the cautious side. Dividing by it would give 64.7% in place of 64.2%.

Assembled 230: 193 results on file plus 37 fresh. Codex, gpt-6.2-sol, effort high.

| | right of 230 | typical time | answered with no command |
|---|---|---|---|
| Codex alone | 227 | 5.22 s | 0 |
| second-version pin | 224 | 2.01 s | 216 |
| fourth-version pin | 227 | 1.87 s | 219 |

- Fourth-version pin against Codex alone: 64% less time (61 to 67). Ratio 0.358 (0.327 to 0.392). Less time on
  220 of 230 cases.
- Right answers are level, 227 and 227. The pin is right on 3 that Codex alone misses (factory-url-field,
  generic-data-card, generic-path-crumb) and wrong on 3 that Codex alone gets (radix-accordion-content,
  radix-tabs-panel-content, shadcn-tooltip-button). Exact test p = 1.
- Against the second version: 3 more right, none lost (exact p = 0.25). They are projected-action-bar,
  tunnel-sidebar-actions and tunnel-sidebar-status. Time ratio 0.927 (0.865 to 0.980).
- With the drift divided out, for comparison: 64% less time (61 to 68), typical 1.86 s.
- A second calculation written separately (`crosscheck-codex-v4.py`) gives the same: 227 right, 1.867 s, 64.2%
  less time (60.8 to 67.2).

The changed pins, all run fresh
- The third version's 10 wrapper pins: right on 7 before, 10 now. None used a command.
- The fourth version's 27 pins: right on 27 before, 27 now. Runs that used a command: 3 before, 0 now. Time 0.873
  of the second version's (0.740 to 1.013), so no claim of a time saving on these alone.
- All 37: right on 34 before, 37 now. Every answer is the exact expected file. None used a command. Typical time
  2.71 s before, 1.69 s now.
- The changed text really went out: the input token count differs from the earlier run on 34 of 34 pins that
  can be compared.

Predictions against the outcome
1. 227 right (range 225 to 227): held, 227.
2. Third-version pins at least 9 of 10, and at least 2 of the 3 wrapper cases back: held, 10 of 10 and 3 of 3.
3. Fourth-version pins 26 or 27 right, a command in at most 3 runs: held, 27 and 0.
4. Typical time 1.9 to 2.0 s, 61 to 64% less time: the time came in just under my range (1.87 s). The percent is
   at the top of it (64%).
5. Answers with no command 216 to 219: held, 219.
6. Control, same verdict on at least 29 of 30 and drift 0.85 to 1.15: held, 30 and 1.029.
7. Level with Codex alone on right answers: held.

What this does and does not show
- The number is assembled from two sessions on the same day: 193 results from the earlier run, 37 from this one.
  The 3 wrong answers are all carried over from the earlier run. A fresh run of all 230 could land one or two
  either side of 227.
- The 3 recovered cases are not a blind test. The third version was designed after seeing them fail on Codex.
  What is independent: nothing else moved (27 of 27 on the fourth version's pins, 30 of 30 on the control), and
  the same change was tried on development pins and on Claude first.
- On right answers Pinnables does not beat Codex alone on this benchmark. Codex alone already finds 227 of 230.
  The gain on Codex is time.
- Three more right answers than the second version is within chance on its own (p = 0.25).
- One model and effort, one benchmark app, one pass. It measures finding the file, not making the edit.

Cost: $2.06 on the counter for the 67 runs and $0.03 for the smoke case.
