# Speed test: warm start, lower effort, and a lighter model for light edits

Written 2026-12-15, before any run of this test. Nothing below is changed after results are read; any
change is added at the end as a dated amendment, with the reason.

## What is tested
Pinnables V8 (fix/explicit-scope, scope.ts sha 7b5b4ab0e4740c73) with the clean setup (S1: tools Read, Edit,
Write, Grep, Glob only; no MCP servers). The 26 W requests (W1-W26 in prompts-W.json), the same prompts as the
"pinnables-v8-clean" row of the W batch. Each run gets a fresh copy of the demo app.

Agent toolkit: the version Pinnables ships with (@anthropic-ai/claude-agent-sdk 0.3.233), for every arm.

| Arm | Model | Change |
|---|---|---|
| opus5 | claude-opus-5 | none: what Pinnables runs when you press Send (its default model, no effort set) |
| opus5-warm | claude-opus-5 | the agent is started with the toolkit's `startup()` before the request is sent; the clock starts when the request is sent. The warm-up time is recorded on its own. |
| opus5-low | claude-opus-5 | effort "low" (the same model doing less work: the simpler alternative to a second model) |
| haiku55 | claude-haiku-5-5 | the lighter model, no effort set |

3 tries per request per arm: 312 runs, in one shuffled order (seed 20261215), 5 at a time, on this machine.

## The router (fixed before any haiku55 run)
route.mjs writes routes.json from the designer's words only, with the V8 scope check Pinnables already runs:
heavy (keep claude-opus-5) when the words count the copies or name variants, or when more than one element is
pinned; light (send to claude-haiku-5-5) otherwise. On the 26 requests: heavy W1 W2 W4 W5 W7 W10 W12 W13 W14 W15;
light the other 16. Six light ones (W3 W6 W8 W9 W11 W16) are variant or count wordings the scope check misses,
so the router's mistakes are part of the test. The router's result is computed from the runs: for each request,
the haiku55 runs if light, the opus5 runs if heavy. It adds no model call and no wait.

## Measures
- Right runs and runs with unasked changes, graded by grade-W.mjs with the same rules as the W batch.
- Seconds from Send to the agent's final result ("whole run"), and from Send to its last edit ("last edit").
- Cost: the toolkit's own total_cost_usd per run (an API-price estimate; on a Claude plan this is usage, not a bill).
- Speed comparison: per request, the mean over its 3 tries; ratio of geometric means (arm / opus5) over the 26
  requests, with a paired bootstrap (10,000 resamples of requests) 95% interval. "Faster" only if the whole
  interval is below 1. Otherwise "can't tell".

## Pass rules
- Router, and opus5-low: a win only if right runs are not fewer than opus5's, runs with unasked changes are not
  more, and the whole run is faster. Any fewer right run is reported as a quality cost, with the requests named.
- opus5-warm sends the same prompt to the same model, so its pass rule is speed only; its quality is reported.
- "Show the edit as soon as it lands" (no new runs): the gap between last edit and whole run, per arm.

## Failures
A run that fails 3 times with a process error is not recorded, and the batch stops after 3 such failures in a
row, to resume later (a usage limit). Timeouts (180 s) and other agent outcomes are recorded and graded as they are.

## Not covered
- Edits that change behavior or structure: none of the 26 requests do. A real router needs a rule for them, and
  this test cannot check one.
- Follow-up sends. Pinnables resumes the same session for the next Send; a router must pick the model per
  conversation, not switch it inside one.
EOF