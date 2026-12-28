# React Bench on Opus 5.5: all 230 never-run cases (written 2026-12-24, before any Opus 5.5 run)

## Why
The 42% headline is from Sonnet 4.6 with the Dec 14 pin text. This run asks: on a stronger model, with today's
Pinnables, how much time does a pin still save, and does it still change how often the right file is named?
Opus 5.5 was chosen by Pranavi over 5.6 (5.6 is too recent). The 10-case Opus 5.6 trial stays a trial.

## Setup: same as OPUS56-TRIAL-PROTOCOL.md except
- Model: claude-opus-5-5, Claude Code's default effort, through the Claude Code installed on this Mac (2.1.323).
- Cases: all 230 never run before Dec 15 (data/slices.json "clean", made before the trial). The 10 trial cases are
  among them; they were run on Opus 5.6 only, and nothing in Pinnables changed after seeing them.
- Pins: data/pins-main.json, captured today from Pinnables main (d240850) before any agent run. Cases Pinnables
  could not capture run with no pin text in the Pinnables arm and count against it, as on Dec 15.
- Order: cases shuffled once (seed 20261224) so a run stopped early leaves a random sample with both arms paired.
  Arm order rotates per case. 6 at a time. One try per case and arm.
- A run whose agent process dies before any result is not recorded and is retried; 3 in a row stops the batch.

## Predictions (before the run)
1. Right file: both arms at 95% or more; Pinnables not lower than Claude Code alone.
2. Time: Pinnables takes less, somewhere between 5% and 20% less. Much smaller than the 42% on Sonnet 4.6.
3. Tool calls: fewer with Pinnables (about 1.5 against 2.5).

## What will be said
- "Less time" only if the 95% range of the paired time ratio (bootstrap over cases, React Bench's scoring:
  geometric mean, wrong = 120 s) is entirely below 1. Otherwise "no difference found".
- "More right files" only if McNemar's exact test on the paired right/wrong gives p < 0.05. Otherwise "a tie".
- The Sonnet 4.6 seconds and these seconds are from different Claude Code versions; only percentages within a
  run are compared across the two.
- Whatever comes out goes in the case study's "Where this might not hold" section, including if it shows nothing.
