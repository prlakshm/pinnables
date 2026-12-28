# React Bench, all 330 cases: protocol

Written 2026-12-15, before any agent run in this batch.

## Why
The scope tests were written by us, around the problem we fixed. React Bench is not ours: it is the
public benchmark made by React Grab's team (millionco), with a published leaderboard. It is the only
public benchmark for this kind of tool that I found. Earlier we ran 100 of its 330 cases (50 we tuned
on, 50 fresh). This run covers all 330. The 230 cases we never ran are a clean held-out set.

## Kept exactly as React Bench does it
- Prompt: "I need to find the source file for a React component in this Next.js app. {description}.
  Where is it defined?" plus the tool's text, if any.
- Model claude-sonnet-4-6, tools Read, Grep, Glob, Bash, permissionMode dontAsk, JSON answer schema.
- 120 s timeout, one retry with React Bench's retry prompt if no file came back.
- Scoring: right only if the path matches the expected file; speed is the geometric mean of time,
  with wrong answers counted as 120 s.
- One trial per case, as React Bench does.

## Changed, and why
1. The agent's folder leaves out e2e/, which holds the answer key. React Bench's own runner points
   the agent at the package folder that contains it.
2. strictMcpConfig with no MCP servers. The signed-in account adds five claude.ai connectors to every
   run; React Bench was run with an API key, which has none. Earlier batches showed agents detouring
   into the Figma connector, so this also protects her accounts.
3. 10 runs at a time instead of 20, so rate limits don't distort timing.
4. All tools in one batch, tool order rotated per case.

## Tools
- no tool
- Pinnables: pins captured 2026-12-14 from committed code (pinnables-v4-committed.json), rendered by
  the committed render.ts (identical in ae2bef9 and 1380199). No Pinnables change before this run.
- React Grab 0.2.0 (newest on npm), captured 2026-12-15.
- Cursor's browser text, as React Bench builds it.
- Agentation 2.3.2, as React Bench builds it.
LocatorJS and Click to Component are left out: React Bench's own results put them at the no-tool level.

React Grab text: React Bench builds it as "@<name>" plus generateSnippet. 0.2.0 also has a real
copyElement action. Rule fixed before any run: if the real copy is captured for at least 95% of
cases and differs from the built text, the real copy is the main React Grab row; otherwise the built
text is.

## Reported
- Accuracy (Wilson 95% interval) and speed (geometric mean, 95% interval), as React Bench reports.
- Paired per case, Pinnables vs each tool: typical time ratio with a bootstrap 95% interval, and how
  many cases each was faster on (sign test).
- Four slices: all 330 (headline), the 230 never run before (clean), the 50 tuned on, the 50 fresh.

## Decision rule
"Faster" only if the 95% interval of the paired time ratio excludes no difference, on all 330 and on
the 230 clean cases. Otherwise "tied". Accuracy: "more accurate" only if the paired difference in
right answers is significant (exact McNemar test, p < 0.05). Otherwise "tied".

## Amendment, 2026-12-15, before any 330-case capture or agent run
- React Grab 0.2.0 does not load in React Bench's app the way React Bench installs it (`import "react-grab"`
  in instrumentation-client.ts, Next 16.0.10 with Turbopack). On import it throws "Cannot read properties of
  null (reading 'state')" in its renderer ("[react-grab] Failed to load renderer"), and that stops the rest
  of instrumentation-client.ts: Agentation and Cursor's inspector never load either, and the page never sets
  up the benchmark. The first capture waited on that for 25 minutes (its 120 s wait was passed as an argument,
  not as an option) and was stopped.
- So 0.2.0 is installed the way its own README says for the Next.js App Router: its prebuilt
  dist/index.global.js loaded with next/script, strategy beforeInteractive, in the layout's head. The file is
  the one already downloaded (react-grab-0.2.0.tgz), served from the app's own public folder, not from unpkg.
  The two react-grab imports are removed from instrumentation-client.ts; the Agentation and Cursor imports stay.
  Originals are kept in rg020-download/orig/ and are put back afterwards.
- Without that import there is no generateSnippet, so React Bench's built text cannot be made for 0.2.0. The
  React Grab 0.2.0 row uses the real copied text (copyElement). Cases with no copied text get no tool text.
- Added condition: React Grab 0.1.27 with the built text already captured (data/react-grab-all.json, React
  Bench's own install and format). This is the version and text behind React Bench's published React Grab row,
  so it checks this harness against their published numbers. 330 more runs, in the same shuffled batch.
- The capture's wait now has a real 120 s limit.
- Correction to the line above, before any run: data/react-grab-all.json has the 0.1.27 snippets but not the
  display name, so it cannot rebuild React Bench's "@<name>" text exactly. Instead the app is put back exactly
  as React Bench ships it (original layout.tsx and instrumentation-client.ts, react-grab linked to 0.1.27) and
  all 330 cases are captured again into data/competitors-all330-rg0127.json. The 0.1.27 row uses its built
  text. Cursor's and Agentation's text also come from that capture of the unchanged app.
- Added before any agent run (2026-12-15): (1) the 330 cases run in one shuffled order (seed 20261215), each
  case with every condition, so a run that stops early leaves a random sample with all conditions paired;
  (2) a run whose agent process dies before giving any result (as happened when the account's usage limit was
  reached in another batch) is not recorded and is retried on resume, and the batch stops after 3 in a row.
  Timeouts and wrong answers are still recorded exactly as React Bench does (120 s, one retry).
