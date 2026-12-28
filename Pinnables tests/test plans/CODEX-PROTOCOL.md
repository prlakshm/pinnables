# React Bench on Codex: 60 never-run cases (written 2026-12-28, before any Codex run)

## Why
Both headline runs used Claude Code. This run asks: with a different agent and a different model family, does a pin
still cut the time to find the right file, and does it still change how often the right file is named?

## Setup: same as OPUS55-FULL-PROTOCOL.md except
- Agent: Codex CLI 0.147.0 (`codex exec`), signed in with an OpenAI API key (ChatGPT sign-in does not offer
  gpt-6.3-astra or gpt-6.2-sol). Budget: $10 of prepaid credits, so gpt-6.2-sol only. gpt-6.3-astra is not tested (its run would
  cost $20 to $50) and the case study says so. The astra effort rule below stays for a later run.
- Reasoning effort for gpt-6.3-astra: matched to Claude Opus 5.5 by measurement, not by name. Opus 5.5 at its
  default (medium) wrote a median of 539 output tokens per case, thinking included, with Claude Code alone in the
  Dec 24 run. Before the real run, Codex alone runs 5 development cases (not among the 60) at low and at medium;
  the effort whose median output tokens is closer to 539 is used. Both results are kept in the folder.
- Reasoning effort for gpt-6.2-sol: high. The Sonnet 4.6 run saved no token counts, so it cannot be matched by
  measurement. Sonnet 4.6's default is high, and a lower effort tends to make Pinnables look better, so high is
  the choice that cannot tilt the result in Pinnables' favor. Read-only sandbox, no network, no MCP servers, a fresh
  session per run (`--ephemeral`), the same JSON answer schema (filePath, componentName, confidence).
- Same app copy without e2e/ (the answer key), same prompt, same pin text (data/pins-main.json, captured Dec 24
  from Pinnables main before any agent run; nothing in the pin text changed since). Cases Pinnables could not
  capture run with no pin text in the Pinnables arm and count against it.
- Cases: 60 of the 230 never run during development. The 230 ("clean" in data/slices.json) are shuffled once
  with seed 20261228 and the first 60 are taken. Chosen by the seed, not by me.
- 120 s limit and one retry, as React Bench. A run still going at 120 s is stopped and counts as wrong.
  Arm order rotates per case. 4 at a time. One try per case and arm.
- A run whose process dies before any answer is not recorded and is retried; 3 in a row stops the batch.
- Budget stop: the runner adds up each run's cost from its token counts and starts no new run past $9.50. Because
  cases are shuffled once and both arms run per case, a run stopped early is still a random, paired sample; only
  cases with both arms finished are analyzed, and the count is reported.
- One smoke run first, on a case from the 100 used in development (not one of the 60), to check the runner.
  It is not counted.

## Predictions (before the run)
1. Right file: Codex alone 85% or more on both models; Pinnables not lower than Codex alone.
2. Time: Pinnables takes less, between 15% and 40% less, on both models. Smaller gain on gpt-6.3-astra than on
   gpt-6.2-sol, as with Opus 5.5 against Sonnet 4.6.
3. Shell commands: fewer with Pinnables.

## What will be said
- "Less time" only if the 95% range of the paired time ratio (bootstrap over cases, React Bench's scoring:
  geometric mean, wrong = 120 s) is entirely below 1. Otherwise "no difference found".
- "More right files" only if McNemar's exact test on the paired right/wrong gives p < 0.05. Otherwise "a tie".
  With 60 cases a tie is likely even if there is a real difference; that is said if it happens.
- Seconds are not compared with the Claude runs (different agent and machine load). Only percentages within this run.
- Whatever comes out goes in the case study, including if it shows nothing, labeled with the model, e.g. "Codex on gpt-6.2-sol, 60 cases".
