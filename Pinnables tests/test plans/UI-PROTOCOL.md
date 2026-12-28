# UI test: is Haiku 5.5 good enough for everyday UI edits? (written before any run)

December 15, 2026. Follows SPEED-PROTOCOL.md, where Haiku 5.5 was 2.2x faster than Opus 5 on 26 style edits but had
one fewer right run (77 vs 78), so by that test's rules it did not pass. This test checks the edit kinds that one
did not cover.

## Requests
24 requests in `pinnables-timing/ws/nuance/asks-U.mjs`, written by Claude before any run, on the same demo app:
- wording (7): U1–U7, button labels, subtitle, stat text on all three cards, empty state, column name, card label
- type (3): U8–U10, page titles on every page, stat numbers on three cards, team-member roles
- spacing and layout (5): U11–U15, gap between buttons, nav to the right, two rows of two, stack cards, row padding
- colour and show/hide (2): U16–U17
- small interactions (5): U18–U22, hover colour, current-page underline, focus outline, row hover, add a link
- bigger UI changes (2): U23 sort a table by clicking headers, U24 collapse/expand cards by clicking titles
Each request has a pinned element (captured by Pinnables' own capture code on its page) and the prompt Pinnables
builds for it with the variant fix (commit 7846546).

## Arms and runs
- opus5 (today's default) and haiku55. Clean agent setup (5 file tools, no connectors), Agent SDK 0.3.233.
- 24 requests x 2 arms x 3 tries = 144 runs, shuffled (seed 20261216), 5 at a time, 180 s limit, up to 3 attempts.
  Runs where the agent process dies are not recorded and are retried; 3 in a row stops the batch.
- Run after React Bench has finished, so nothing else competes for the machine.

## Grading (grade-U.mjs), checked before the run
- Right: the request's check passes in Chrome (text, computed style, positions, hover/focus/click behaviour).
- Unasked change: any other element on the three pages whose text or computed style changed, beyond what the
  request allows (listed per request in asks-U.mjs).
- Checked on the unedited app (every check false, nothing flagged), on a copy with a correct fix for every request
  (every check true), and on deliberate over-reaches (every label, plan price, team rows: flagged) and a partial fix
  (marked wrong). Two false flags found this way were fixed before the run.

## Pass rules
Haiku 5.5 is recommended as the default for Sends if all three hold:
1. Runs that are right with nothing unasked: Haiku >= Opus minus 4 (about 5% of 72 runs).
2. No kind of edit where Haiku has 3 or more fewer of those runs than Opus.
3. Faster: ratio of geometric means of per-request mean whole-run time, with a paired bootstrap 95% range
   (10,000 resamples, seed 20261216) entirely below 1.
The stricter rule from SPEED-PROTOCOL.md (no fewer right runs, no more runs with unasked changes) is also reported.
Why a margin this time: with about 70 runs per arm, a zero-tolerance rule mostly measures luck. The margin is fixed
here, before any result.
If 1 and 3 hold but 2 fails for one kind, the recommendation is Haiku except for that kind, which would need its own
routing rule and test.

## Not covered
Large real codebases, follow-up Sends in the same conversation, edits outside UI.

## Amendment, 2026-12-15, after the results were read
All 144 runs finished (no retries). Every wrong run in both arms was then read by hand. Five grader mistakes were
found. Each was fixed for both arms and all runs were regraded (fix-grader-U.py, plus the U18 change in asks-U.mjs):
1. U23 sort: Opus put a button inside each header. The check clicked the header by its exact text, which then
   included an arrow, so no click happened. Fix: click the innermost element that shows the words, as a person would.
2. U24 collapse: the same problem, with a chevron added to each title. Same fix.
3. U22 View all: both models sometimes put the link inside the heading, so the heading's text became
   "ProjectsView all" and the check could not find it. Fix: find the heading and the link by how their text starts.
4. U16 down numbers: a border with no colour of its own follows the text colour, so recolouring the text also
   changed the border's computed colour. It was flagged as unasked in every run of both arms. Fix: ignore a border
   or shadow change that is only that text-colour change.
5. U18 hover: one Haiku run darkened the buttons with a brightness filter. That looks darker, but the check only
   read the background colour. Fix: count a brightness filter.
After the fixes, the checks were run again on the unedited app (all false, nothing flagged against itself) and on
the hand-made correct edits (still right, no new flags).

Results before the fixes: Opus 65 right (62 with nothing unasked), Haiku 66 (62). Rules 1 and 3 held and rule 2
failed for layout only, which by the rule above meant "Haiku except layout".
Results after the fixes: Opus 72 of 72 (72), Haiku 68 (67). Rule 1 fails (67, needs 68), rule 2 fails for layout
(12 vs 15), rule 3 holds (x0.60, 0.52-0.67). So Haiku is not recommended as the default.
The fixed results are the accurate ones. Both are reported because the fixes were made after reading results.

Haiku's remaining misses, read by hand: U5 asked which of two plan cards to change (there is one) and changed
nothing; U11 added a 16 px margin on top of the 8 px gap (24 px), as a rule for every button pair; U13 twice set a
column template on a row that is a flex row, so nothing changed; U10 once also resized the four stat labels, which
share the class.
