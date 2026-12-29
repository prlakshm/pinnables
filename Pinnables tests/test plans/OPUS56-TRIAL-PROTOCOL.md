# React Bench on Opus 5.6: 10-case trial (written 2026-12-24, before any agent run)

## Why
The headline (42% less time, 230 cases) was measured on Sonnet 4.6 with the pin text of Dec 14. Two open questions:
does the gain hold on a newer, stronger model, and what would a full rerun cost? This trial answers the second and
gives a first look at the first. Ten cases cannot answer the first: it is not a result and is not for the case study.

## Setup (rebuilt today; the Dec 15 files were cleared)
- React Bench at its current main (dd05c49), same repo as before. `agentation-improved` (a link to a folder on its
  author's machine) is dropped from package.json so it installs.
- Kept exactly as React Bench does it: prompt "I need to find the source file for a React component in this Next.js
  app. {description}. Where is it defined?" plus the tool's text if any; tools Read, Grep, Glob, Bash; permissionMode
  dontAsk; JSON answer schema; 120 s limit; one retry with its retry prompt; right only if the path matches.
- As on Dec 15: the agent's folder is a copy of the app without e2e/ (the answer key), scripts/ and sandbox/; no MCP
  servers (strictMcpConfig); tool order rotated per case.
- Model: claude-opus-5-6 at its default effort. The benchmark's Agent SDK (0.2.72) is pointed at the Claude Code
  installed on this Mac, because its own bundled one predates the model. So seconds here are not comparable with the
  Dec 15 Sonnet 4.6 seconds; only the two arms of this trial are comparable with each other.
- Arms: "Claude Code alone" (no text) and "Pinnables": pins captured today from Pinnables main (d240850), by its
  build plugin run as a Turbopack loader and its capture code in an isolated world (as on Dec 14), rendered by main's
  renderPinContext. This is today's pin text, which now has "used in" from React's tree and "styled by".
- Cases: 10 of the 230 never run before Dec 15, evenly spaced in manifest order (data/slices.json, made before any
  run). The 230 are the manifest minus the 50 tuned on (floor(i*6.6)) and the 50 fresh (floor((i+0.5)*6.6)).
- One try per case and arm, 4 at a time, runs through the signed-in Claude plan
  (env -u ANTHROPIC_API_KEY -u CURSOR_API_KEY -u CLAUDECODE).

## Reported
Per arm: right of 10, typical time (geometric mean, wrong = 120 s, React Bench's README formula), tool calls, list-
price cost per run. From cost per run: the estimate for all 230 x 2. No claim of faster or slower from 10 cases;
the paired ratio is shown with its range only to say how wide it is.

## Stop rule
If 3 runs in a row die before any result (usage limit), stop and report what finished.
