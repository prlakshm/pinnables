# Pinnables: fair tests, and how to make it faster

December 15 and 16, 2026. Every test plan was written down before its results were read (see "Test plans" at the end). Anything changed after reading results is marked.

## Overnight (December 16): Sends take about half the time, at under a third of the cost

- **New default for Claude Sends: Sonnet 5.5 at medium effort.** On 24 new requests in an app it had never seen, 3 tries each, a typical Send took 7.3 s instead of 13.6 s with Opus 5. That's 46% less time (95% range 42 to 51%). The change showed on the page at 4.3 s instead of 9.6 s. Estimated cost per edit: $0.017 instead of $0.055.
- **Quality held.** Right in all 72 runs, like Opus 5. Right with nothing else changed: 71 of 72 vs 72 of 72. The one miss changed a shared tile component when the request said "just on this page". It passed all four rules written before the test (section 12).
- **Built and checked.** Committed as 1f384b3 on the local branch `perf/overnight`, on top of the clean agent setup and the warm start. Not pushed. All 356 tests pass, and typecheck and lint are clean. Three real Sends through the built service landed the right edits in 5.9 to 10.1 s.
- **Tried and dropped, by the rules:** a short set of agent instructions (no time gain, more unasked changes) and two kinds of new pin text. One of them, "styled by", made Opus and Sonnet 10% faster. But it points at shared CSS rules without saying they're shared, and Sonnet edited them in place. It's parked on its own branch (section 13).
- **Waits for you:** Opus 5.5 needs an upgrade of Pinnables' agent toolkit, which is a download. On the dev set it took 16% less time than Opus 5, but about 1.7 times as long as Sonnet 5.5.
- **Case study:** the React Bench numbers stand. The pin text that ships is the same text React Bench measured, so there was nothing to rerun.
- **Disk:** free space went from 17 GB to 33 GB, and it's 32 GB after the night's runs. What else you could free is in section 14.

## Short answers

- **Are our tests made to win?** Partly. Our edit tests are built around the problems we fixed, so they favour Pinnables. React Bench is the fair one. React Grab's team made it, and 230 of its 330 cases were never run while we worked on Pinnables. Section 8 says which numbers are fair to put in the case study.
- **Should Haiku 5.5 be the default?** Not yet. On 24 everyday UI edits it took 40% less time than Opus 5. But Opus got all 72 runs right and Haiku got 68. Its misses were layout edits where it didn't check the existing CSS. By the rules written before the test, it doesn't pass. Overnight, on new requests, it missed layout edits again and was no faster than Sonnet 5.5.
- **What makes it faster?** Sonnet 5.5 as the default (about half the time, section 12), the clean agent setup (7 s faster), then a warm start (about 1 s). All three are on `perf/overnight`.
- **The case-study draft needs new numbers.** Its React Bench numbers come from the 50 cases we tuned Pinnables on. Section 8 has replacement lines.

## 1. Our edit test (built by us)

26 style edits on a demo app, 3 tries each. Every tool ran on the same model (Sonnet 4.6). Apart from the clean-setup row, every tool also ran in the same default agent.

| Tool | Right | Unasked changes | Typical time |
|---|---|---|---|
| Pinnables (as it runs today) | 78 of 78 | 0 | 21.1 s |
| Pinnables, clean agent setup | 77 of 78 | 0 | 14.2 s |
| React Grab | 63 of 78 | 1 | 21.1 s |
| Cursor (browser) | 67 of 78 | 6 | 22.5 s |

- Run the same way, Pinnables ties React Grab and Cursor on time. Its lead comes from starting a lean agent: only the 5 file tools, none of your account's connectors.
- Its accuracy lead is mostly about scope (one copy or every copy), which is what this test was built to check. So this table shows the fix works. It is not a fair comparison with the other tools.
- **Variant fix:** when your words count the copies or name variants, every copy changes, variants included. It got 99 of 99 runs right (33 requests, 3 tries each). The old rule got 37 of 51 on the requests where the two differ. Committed as 7846546 on `fix/explicit-scope` (not pushed).

## 2. Speed ideas, timed side by side

Opus 5 is the model Pinnables uses on main when you press Send (`perf/overnight` changes that, see section 12). All arms ran in one shuffled batch, on the same 26 edits, 3 tries each, with the clean agent setup.

| Setup | Typical time | Compared with today | Right | Unasked changes | Est. cost per edit* |
|---|---|---|---|---|---|
| Opus 5 (today) | 18.5 s | | 78 of 78 | 3 | $0.072 |
| Warm start | 17.5 s | 5% less time | 78 of 78 | 2 | $0.070 |
| Low effort | 12.9 s | 30% less time | 78 of 78 | 6 | $0.054 |
| Haiku 5.5 for every edit | 8.3 s | 55% less time | 77 of 78 | 0 | $0.001 |
| Haiku for light edits only | 11.9 s | 36% less time | 77 of 78 | 0 | $0.032 |

*At Anthropic's API list prices. On a Claude plan this is usage, not a bill.

- Every "less time" above held up: the 95% range of each speed difference stayed on the faster side.
- **Haiku 5.5 missed once in 78 tries.** On W8 ("make the ghost one and the other two button types bg #e5e7eb") it styled the three buttons in place instead of changing the shared button. It made no unasked changes; Opus 5 made 3.
- **Low effort** is faster but made twice as many unasked changes. Not worth it.
  - Clearly unasked: on "all cards on the dashboard", every Opus setup edited the shared card files, so 3 cards on the Reports page changed too (Opus 3 runs, warm start 2, low effort 3). Low effort also changed the button text colour once when asked for a background.
  - Open to reading: on "every card", low effort twice changed every kind of card, not just copies of the pinned one.
  - Runs that were right and changed nothing else: Haiku 77, warm start 76, Opus 75, low effort 72.
- **By the rules written before the test, only the warm start passed.** Haiku had one fewer right run (77 vs 78), so it got a second test (section 3).
- **"One step, short reply" instruction** (from the first batch): 2 s faster, but it made unasked changes in 5 of 78 runs. Dropped.
- **Show the edit as soon as it lands:** with hot reload the page already updates when the agent saves the file. The agent then spends about 4.5 s more on its closing message (2.8 s on Haiku). Pinnables only marks the pin done at the very end.

## 3. UI test: Haiku 5.5 vs Opus 5 on everyday edits (built by us)

24 requests, written before any run, on the same demo app: wording, type, spacing and layout, colour and show/hide, small interactions, and two bigger changes (sort a table by its headers, collapse cards by their titles). 3 tries each, clean agent setup, checked in Chrome. Files: [requests and checks](results/ui-test-requests-and-checks.mjs), [results](results/ui-test-analysis.txt).

| Kind of edit | Opus 5 right | Haiku 5.5 right | Haiku, right with nothing else changed |
|---|---|---|---|
| Wording | 21 of 21 | 20 of 21 | 20 |
| Type | 9 of 9 | 9 of 9 | 8 |
| Spacing and layout | 15 of 15 | 12 of 15 | 12 |
| Colour, show/hide | 6 of 6 | 6 of 6 | 6 |
| Small interactions | 15 of 15 | 15 of 15 | 15 |
| Bigger changes | 6 of 6 | 6 of 6 | 6 |
| **All** | **72 of 72** | **68 of 72** | **67** |

Opus changed nothing it wasn't asked to in any run.

- **Speed:** a typical edit took 16.9 s on Opus and 10.0 s on Haiku, 40% less time (33–48%). On the two bigger changes: 33.8 s vs 11.5 s.
- **Cost per edit at list prices:** $0.068 on Opus, $0.0015 on Haiku.
- **Haiku's misses, read by hand:**
  - "change the button text to Upgrade": it asked which of two plan cards to change. There is only one, so nothing changed.
  - "put 16px between these three buttons": it added 16 px on top of the existing 8 px gap (24 px), as a rule for every pair of buttons in the app.
  - "show the four at-a-glance cards in two rows of two" (twice): it set a column layout on a row that is really a flex row, so nothing moved.
  - "make the role text 12px for every team member" (once): right, but it also resized the four stat labels, which share the same class.
- **Pass rules (written before the test):**
  1. Right with nothing else changed, Haiku at least Opus minus 4: 67 vs 72, needs 68. **Fails by one.**
  2. No kind of edit where Haiku is 3 or more behind: layout 12 vs 15. **Fails.**
  3. Faster: yes.
- Both misses are by the smallest amount, and on its own the 5-run gap could still be chance (p = 0.06). But the misses are the kind you'd notice, like a layout that didn't change.
- **Marked: grader fixes made after reading the results.** I read every wrong run in both models and found 5 grader mistakes. 4 hurt Opus: a sort button inside the header, a chevron added to the title, and a link placed inside the heading all broke how the checks found elements. A border that simply follows the text colour was also flagged in every run of both models. The fifth hurt Haiku: it darkened buttons with a filter, which the check didn't measure. All were fixed for both models and all 144 runs were regraded. Before the fixes, Opus had 65 right and Haiku 66. By the rules, that read as "Haiku, except for layout edits". The fixed numbers are the accurate ones: each fix was checked again on the unedited app and on hand-made correct edits. Both are listed because the fixes came after the results ([before the fixes](results/ui-test-analysis-before-grader-fixes.txt)).

**Both tests together (150 runs each):** Opus 5 got 150 right and Haiku 5.5 got 145. Right with nothing else changed: Opus 147, Haiku 144.

## 4. Warm start (built and timed)

- **What it does:** starts one Claude Code process when the Pinnables service starts, so Send skips the start-up. After each Send it starts the next one.
- **Where:** committed overnight as f66e275 on `perf/overnight`. It's the same work as the uncommitted changes in the `perf/warm-start` worktree, placed on top of the variant fix.
- **Tests:** 14 new tests pass (I re-ran them). The agent that built it reported the full suite passing (326 of 326) and a clean build.
- **Timing** (Haiku 5.5, one new Send and 3 follow-ups, cold vs warm): the first reply came about 0.7 s sooner (1.75 s vs 1.04 s typical). Every edit landed. With Opus 5 in section 2, it saved 5% of the total time.
- **Trade-offs:**
  - One idle Claude Code process stays open while the service runs.
  - The git status it captured at start can be out of date after a long idle. There is no maximum age yet.
  - If a Send's settings don't match the warm process, it quietly falls back to a normal start.

## 5. What I would ship, in order

1. **The clean agent setup:** 7 s faster, no quality change. It sets strict mode, so no connectors load.
2. **The variant fix** (commit 7846546 on `fix/explicit-scope`).
3. **The warm start:** about 1 s, no quality risk.
4. **Sonnet 5.5 at medium effort as the default:** about half the time and under a third of the cost. On new requests it was right in all 72 runs, like Opus 5, with one unasked change (section 12).

All four are on one local branch, `perf/overnight`, in that order (the clean setup is 5a1dc75 there, the warm start f66e275, Sonnet 1f384b3). Merging that branch brings them all. Nothing is pushed.

Not worth shipping: low effort on Opus, the "one step, short reply" instruction, the short instructions from the overnight test, and Haiku as the default.

Haiku can still be tried with one setting and no code change: start the service with `PINNABLES_CLAUDE_MODEL=claude-haiku-5-5`. I wouldn't add a switch for it to the UI. One design note if you do use it: Pinnables reuses the same agent conversation for follow-up sends, so the model should be picked once per conversation. Switching in the middle throws away the conversation's cache.

## 6. Is a lighter model justified for Pinnables?

- **What people send through Pinnables:** every Send starts from a pinned element, so requests are UI-sized. The UI test included two bigger changes, and Haiku got both right every time. Its misses were small layout edits. So "it's only UI" doesn't close the gap. The risk is in careful small edits, not big ones.
- **Cursor:** Auto is now called Cursor Router (its docs now live under Grok Build). A classifier picks a model per request "based on task type and complexity", and Claude Haiku 5.5 is in its pool. Cursor doesn't publish how many requests go to smaller models, so "mostly" can't be confirmed. The model can change between turns of one conversation.
- **How often a heavier model than needed is used:** no study measures this directly. The closest numbers:
  - CodeRouteBench (2,000 coding-assistant requests): a cheaper model was good enough for 89.2% of requests. A perfect router would cut cost by 82%. From the paper's abstract, which doesn't name the models.
  - RouteLLM (general chat questions, 2024): kept 95% of GPT-4 Turbo's quality while sending it only 14–26% of questions.
  - A later paper notes that figures like these depend on the benchmark and on which two models are paired.
  - Ours, which fits Pinnables best: across 150 UI edits, Haiku 5.5 got 145 right and Opus 5 got 150.
- So I wouldn't fill in "__% use heavier models than needed". No study measures that, and our own test says the heavier model still earns its place for layout.
- **Overnight answer for Pinnables:** the middle model was enough. Sonnet 5.5 matched Opus 5 on new requests in about half the time (section 12). Haiku, the lightest, still missed layout edits. So the honest line is "Pinnables uses a lighter model than before, tested on new requests", not a percentage.

## 7. React Bench (built by React Grab's team)

All 330 cases × 6 setups (1,980 runs), with React Bench's own settings: Sonnet 4.6, its tools and its 120 s limit with one retry. Each tool only changes the text pasted in with the request. The test checks that the agent names the right file. The tool order rotated from case to case, so no tool always went first.

The fair slice is the **230 cases never run before**. We had run 100 cases earlier: 50 we tuned Pinnables on, 50 as a check.

| Setup | 230 never run: right | Typical time | All 330: right | Typical time |
|---|---|---|---|---|
| Pinnables | 219 (95%) | 18.0 s | 314 (95%) | 17.7 s |
| React Grab 0.2.0 (current) | 218 (95%) | 20.6 s | 311 (94%) | 20.7 s |
| React Grab 0.1.27 (the version React Bench publishes) | 213 (93%) | 22.2 s | 306 (93%) | 21.9 s |
| Agentation | 211 (92%) | 24.4 s | 308 (93%) | 23.7 s |
| Cursor (browser) | 205 (89%) | 28.4 s | 299 (91%) | 27.9 s |
| No tool | 187 (81%) | 31.0 s | 271 (82%) | 30.6 s |

On the 230:
- **Vs React Grab 0.2.0:** 13% less time (7–18%), faster on 140 cases and slower on 85. Accuracy is a tie: 7 cases right only with Pinnables, 6 only with React Grab.
- **Vs Cursor:** 37% less time (32–41%) and more often right (19 cases vs 5, p = 0.007).
- **Vs Agentation:** 26% less time; right only with Pinnables 13 vs 5 (not a clear difference, p = 0.10).
- **Vs no tool:** 42% less time (36–47%); right only with Pinnables 37 vs 5.
- **Time formula:** "typical time" follows React Bench's README: a geometric mean, with a wrong answer counted as 120 s. React Bench's website leaves wrong answers out instead. Done that way, Pinnables is 16.4 s and React Grab 18.7 s on the 230, the same order ([both ways](results/react-bench-analysis.txt)).
- **React Bench's published numbers** (React Grab 96% in 20.7 s, Cursor 95%, no tool 86%) are close to ours but not identical. Same cases and settings, a different day and machine.
- React Grab 0.2.0 crashed in this app when installed as an import, so it ran with the script-tag install from its README.
- The run paused once and resumed. Only 1 of the 330 cases had its runs split across the pause.

## 8. Bias check for the case study

What each test can fairly support:

| Test | Made by | Bias risk | Use in the case study? |
|---|---|---|---|
| React Bench, 230 never-run cases | React Grab's team | Lowest. Never tuned on. Same agent, prompt and app for every tool. | **Yes, as the headline.** |
| React Bench, all 330 | React Grab's team | Small: includes the 50 tuned-on cases. Results are nearly the same. | As a second line, if needed. |
| React Bench, the 50 tuned-on cases | React Grab's team | High: Pinnables' file finding was improved while looking at these. | **No.** |
| Our edit test (section 1) | Us | Built around scope, the thing we fixed. | Only labelled as your own test, and never as a comparison with other tools. |
| UI and speed tests (sections 2–4) | Us | Ours. They compare settings inside Pinnables, not tools. | Not needed. |

What's off in the draft (`public/pinnables/index.html`, not linked yet):

1. **Its React Bench numbers come from the 50 tuned-on cases.** The 42.7 s → 20.9 s line, 82% → 98%, and the table (41, 50, 49 and 49 of 50) all come from those 50.
2. **"Time is React Bench's own score: the average per case" isn't quite right.** 42.7 and 20.9 are plain averages. React Bench uses a typical case (geometric mean). On the same 50 cases that would be 32.7 s → 18.7 s.
3. **Its React Grab row is the older 0.1.27.** The fair comparison is the current 0.2.0.
4. **"In 21 test edits on a demo app, across Codex and Claude Code, the agent picked the right scope every time."** It started as 9 Codex edits and grew to 21. Both tests were small and ours. Bigger tests later found requests where the scope rule picked the wrong copies: the rule before the variant fix got 37 of 51 on the tricky ones. The variant fix got 99 of 99, but it isn't merged, and it was only tested with Claude.
5. **The version measured isn't on GitHub.** The React Bench run used the source-accuracy work (ae2bef9), and the scope numbers use the variant fix. Both are on local branches. GitHub has v1.0.0, and the case study says "Pinnables is free on GitHub". Merge and push first (after the project-folder fix in section 13), or say the numbers are for the next version.

Suggested replacement lines (same wording where possible, no em dashes):

- **Hero:** "I measured it with one question: how long does the agent take to find the right file? On 230 cases from React Bench, a public test of 330 components, it went from 31.0 seconds with no tool to 18.0 seconds with Pinnables."
- **Hero stat:** "31.0s → 18.0s to find the file"
- **Problem:** "On 230 cases from React Bench, a public test of 330 components, Claude Code with no tool took 31.0 seconds in a typical case just to find the right file from a description, and got 43 of them wrong."
- **Results heading:** "From 31.0 to 18.0 seconds to find the right file."
- **Results stats:** "31.0s → 18.0s" and "81% → 95%"
- **Method:** "I ran Pinnables through React Bench, the public test other tools report against: 330 components modeled on real apps like Cal.com and Excalidraw. I ran every tool on all 330 cases, side by side. Every run used the same agent, Claude Sonnet 4.6 through the Claude Agent SDK, with the same prompt and the same copy of the app. Only the tool's hint changed. I had already run 100 of the cases while working on Pinnables, so the numbers here use only the other 230."
- **Table:** No tool 187 of 230, 31.0s. Cursor's browser 205 of 230, 28.4s. React Grab 218 of 230, 20.6s. Pinnables 219 of 230, 18.0s.
- **Add, to be fair to React Grab:** "Pinnables and React Grab found the right file about equally often. Pinnables got there with 13% less time."
- **Footnote:** "Time is React Bench's own score: a typical case, with a wrong answer counted as 120 seconds. Its published numbers come from a separate run of all 330 cases by React Grab's team, so they aren't mixed in here."
- **Scope line, safest:** "Saying "all" or "just this one" still wins." (drop the count)
- **Scope line, only after the variant fix is merged:** "Saying "all" or "just this one" still wins. In my own test of 26 edits, run 3 times each, the agent changed the right copies all 78 times."
- **After the overnight test:** these lines still stand. React Bench wasn't rerun, because the pin text that ships is the one it measured.
- **Optional speed line, only after `perf/overnight` is merged, and only labeled as your own test:** "In my own test of 24 UI edits on an app made for the test, 3 tries each, moving the agent from Opus 5 to Sonnet 5.5 cut a typical edit from 13.6 to 7.3 seconds. Sonnet made 71 of 72 edits cleanly, and Opus 72."

## 9. Overnight: how the test was set up

- **Goal:** a setup for Sends that is as accurate as today's (Opus 5) and much faster and cheaper.
- **Dev set, for choosing:** the 50 requests from sections 1 and 3, on the demo app.
- **Held-out set, for the final decision, used once:** 24 new requests on a new app made last night, with a different structure (CSS Modules, CSS variables, a sidebar layout). The requests were written before any result was read ([requests and checks](results/held-out-requests-and-checks.mjs)). Hand-made correct edits pass all 24 checks, and edits that change too much are flagged.
- Every rule for keeping a change was written down before its results were read ([test plan](test%20plans/OVERNIGHT-PROTOCOL.md)).
- **Clean** means right, with nothing else changed. **Typical time** is the geometric mean, as before. **Time to the edit** is when the change shows on the page (the last file edit).
- All 2,188 runs finished, with no retries.

## 10. Round 1: which model (dev set, 50 requests, 2 tries each)

| Model | Clean (of 100) | Typical time | Time to the edit | Est. cost per edit* |
|---|---|---|---|---|
| Opus 5 (today) | 98 | 16.5 s | 12.1 s | $0.067 |
| Opus 5.5, medium effort** | 98 | 13.9 s | 8.8 s | $0.043 |
| Sonnet 5.5, medium effort | 97 | 8.0 s | 4.7 s | $0.017 |
| Sonnet 5.5, low effort | 96 | 8.0 s | 4.6 s | $0.017 |
| Haiku 5.5 | 97 | 8.2 s | 5.3 s | $0.001 |

*At Anthropic's API list prices. On a Claude plan this is usage, not a bill.
**Pinnables' agent toolkit can't run Opus 5.5 yet, so it ran on the newer Claude Code already on your Mac. Opus 5 on that same Claude Code was 7% slower than on the toolkit's own, so Opus 5.5's gain comes from the model.

- Both Sonnet arms took about half the time of Opus 5 (0.48 and 0.49 times; 95% ranges 0.45 to 0.52).
- By the rule, the two fastest arms within 3 clean runs of Opus moved on: Sonnet low and Sonnet medium.
- Haiku was tied with Sonnet on time, at about a thirteenth of its cost. It came third, so it didn't move on, but it ran in the final as information. Haiku at high effort did no better (97 clean, 8.3 s).
- [Full results](results/overnight-round1-analysis.txt).

## 11. Round 2: what to add (dev set, 12 arms, 1,200 runs)

Each change ran next to the same model without it, in one shuffled batch.

| Change | Opus 5 | Sonnet low | Sonnet medium | Kept? |
|---|---|---|---|---|
| "Used in" read from React's tree: names the line that places the pinned copy | +1 clean, no clear time change | +1, no clear change | −1, no clear change | No |
| Also "styled by": the CSS rules that style the element | +1 clean, 10% less time | same clean, 10% less time | −3 clean, 11% less time | Opus and Sonnet low only |
| Thinking off (Opus only) | −1 clean, 9% less time | | | Opus only |
| Short instructions: a 7-line system prompt in place of Claude Code's own, tested on top of "styled by" | | −2 clean, no time change | −2 clean, no time change | No |

- **Why "styled by" cost Sonnet medium 3 clean runs (read by hand):** it names the rule that styles the element, but not that other pages share it. On "make the numbers in these three stat cards 36px", it pointed to `.big` in the app's shared base.css. The agent changed it there, which also resized the $29 price on the Settings page. Without it, Sonnet medium changed the stat card's own CSS both times. On "8px more padding" for the preference rows, "styled by" pointed to a `.row` rule that the team rows share. Sonnet medium changed it in place in both tries, against 1 of 2 without it.
- **The choice:** Sonnet medium with nothing added had 98 clean runs. Sonnet low with "styled by" had 95. By the rule written before round 2, more clean runs wins, so the final tested Sonnet 5.5 at medium effort with today's prompt.
- [Full results](results/overnight-round2-analysis.txt).

## 12. Final check on new requests (held-out, used once)

24 new requests on the new app, 3 tries each, all four setups in one shuffled batch.

| Setup | Right | Clean | Typical time | Time to the edit | Est. cost per edit |
|---|---|---|---|---|---|
| Opus 5 (today) | 72 of 72 | 72 | 13.6 s | 9.6 s | $0.055 |
| **Sonnet 5.5, medium effort (chosen)** | **72 of 72** | **71** | **7.3 s** | **4.3 s** | **$0.017** |
| Haiku 5.5 (information only) | 69 of 72 | 69 | 8.1 s | 5.3 s | $0.001 |
| Opus 5 with "styled by" and thinking off (information only) | 71 of 72 | 71 | 12.6 s | 7.9 s | $0.052 |

Pass rules, written before the test:

1. Clean runs at least today's minus 3: 71 vs 72. **Pass.**
2. No kind of edit 3 or more behind: the worst is type, 8 of 9 vs 9 of 9. **Pass.**
3. Faster: 0.54 times the time (95% range 0.49 to 0.58). **Pass.**
4. Cheaper: $0.017 vs $0.055. **Pass.**

- **Sonnet's one miss, read by hand:** "make the big numbers in these four tiles 30px, just on this page". Once in 3 tries it changed the shared tile component, so the Orders page's numbers grew too. The other two tries scoped it to the page, as Opus did every time.
- **Haiku 5.5** missed layout edits again. Twice it spaced every pair of buttons in the app instead of the two pinned, and once it didn't move a card where asked. It wasn't faster than Sonnet here (8.1 s vs 7.3 s), so Sonnet is the better default.
- **Through the real service:** three Sends from the new app (wording, type, layout) on the built branch, the way the extension sends them. All three landed the right edits, in 5.9, 10.1 and 6.9 s from Send to done. That's in line with the test runs (7.7, 10.8 and 7.1 s on average for the same three requests), so going through the service adds no delay I could see.
- **Upgrading mid-conversation:** Pinnables saves the agent conversation and picks it up again after a restart. So I started one on Opus 5, restarted the service on the new default, and sent a follow-up. Sonnet 5.5 continued the same conversation and landed the edit in 5.8 s, with no error.
- [Full results](results/overnight-final-analysis.txt).

## 13. What's in Pinnables now (local branches, not pushed)

`perf/overnight` (worktree `.claude/worktrees/overnight`), on top of `fix/explicit-scope`:

1. 5a1dc75: the clean agent setup (the same change as 6d6d5ce on `fix/claude-send-tools`).
2. f66e275: the warm start.
3. 1f384b3: Sonnet 5.5 at medium effort by default. A model picked with `PINNABLES_MODEL` keeps its own default effort. To go back to Opus 5, start the service with `PINNABLES_MODEL=claude-opus-5`. The README's example now shows that.

Checks: 356 of 356 tests pass, typecheck and lint are clean, and the service builds.

Parked on `parked/pin-text-v9-v10`, not in `perf/overnight`:

- "Used in" read from React's tree (98eca21), "styled by" (b5fb9d0), and a guard that ignores stylesheet paths outside the project (cce6991). They have tests, and the full suite passed with them (368 tests).
- By the rules they don't go in: "used in" didn't change the time, and "styled by" led Sonnet to edit shared CSS rules in place.
- A next version could mark a rule as shared when other components use it. That would need a new round of testing.

Flagged as a separate task (a chip in the app, not started): in my first service check, a pin whose project root pointed at another folder made the agent edit files in that folder without asking. Both folders were under the same temp folder, and I didn't test others. The project root comes from the web page, so it's untrusted. This comes from the source-accuracy change (ae2bef9), which puts full file paths under that root into the prompt. The released v1.0.0 doesn't have it, so it should be fixed before that work, or `perf/overnight`, is merged.

## 14. Space on your Mac

Free space went from 17 GB to 33 GB, and it's 32 GB after the night's runs.

- I removed 8 of Claude's agent worktrees in Mixr and 1 in x-projects. None had uncommitted work, and all their branches are kept.
- I deleted my own leftovers: old test-run copies whose results are saved, a 1.7 GB in-between file from the finished keychain texture, and React Bench's build caches, which rebuild themselves.

Left for you to decide (I didn't touch these):

| What | Size |
|---|---|
| 3 portfolio worktrees: youthful-leavitt, determined-cartwright, peaceful-darwin | 10.5 GB |
| Claude Code's saved conversations | about 15 GB (measured December 15) |
| Mixr's named worktrees: engine-wire, engine-runner, engine-int, auto-focus, engine-safer | about 7 GB |
| x-projects agent-a166a67c3c6ba3b8f. It holds about 130 MB of in-progress renders for the ending (frames, audio, drafts) that aren't in the main checkout | 1.3 GB |
| Pinnables nervous-kowalevski-52e302 | 821 MB |
| Mixr mixr-uxr-metrics-c98673 | 89 MB |
| Pinnables `perf/warm-start`, whose work is now commit f66e275 | 11 MB |

## Not covered

- Large real codebases, follow-up sends, and other models on React Bench.
- DesignBench (a public design-to-code benchmark) needs a dataset download. I'll ask first.
- The UI test grader doesn't flag new elements an agent adds. It checks positions only through each request's own check.
- Overnight, every test run started a new conversation. Follow-up Sends in one conversation were only tried through the real service (section 12), not measured at scale.
- Opus 5.5 inside Pinnables needs a newer agent toolkit, which is a download.
- Sonnet 5.5 with thinking off wasn't tested. Neither Claude Code version here can turn it off for Sonnet 5.5.

## Test plans

Written before the results were read, with dated amendments:

- [Edit test](test%20plans/FIX-PROTOCOL.md)
- [Speed test](test%20plans/SPEED-PROTOCOL.md)
- [UI test](test%20plans/UI-PROTOCOL.md) (the amendment lists the grader fixes)
- [React Bench](test%20plans/FULL-PROTOCOL.md)
- [Overnight model and setup test](test%20plans/OVERNIGHT-PROTOCOL.md) (each amendment says when it was written)
