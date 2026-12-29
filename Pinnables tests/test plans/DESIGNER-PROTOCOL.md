# Five designers: plan, predictions and pass rules

Written 2026-12-28, before any session. Nothing below changes after the first session, except in a dated note at the end that says what changed and why.

## Question

When a designer who codes makes small visual changes on a real site, does Pinnables help them get the right change on screen faster than Claude Code alone?

## Who

5 designers who write some code (Figma plus some HTML, CSS or React). Recruited from people I know: Brown, HBO Max, Village Values, X. Nobody who has used Pinnables before. Each one agrees before the session that I can quote them, by first name or anonymously, their choice.

## Setup

- My portfolio, run locally from a throwaway copy. I reset the copy after every session, so each designer starts from the same code.
- Claude Code on the same model for every session (record the model at the start). Same Chrome, same window size.
- In person, or on a Zoom call where they control my screen. They do the clicking and the typing. I only read out the task.

## Tasks

Four small changes. Each has a clear "done" that I can see on screen.

1. **Wording.** Change the line under the Mixr poster to "A DJ app for beginners, on the App Store".
2. **This page only.** Make the poster titles on the home page bigger, without changing them anywhere else.
3. **Spacing.** Put more space between the posters on the rail.
4. **Colour.** Make the "Must read" badge a different colour of their choice.

Each designer does 2 tasks with Pinnables and 2 with Claude Code alone. Which tasks get which, and the order, rotate across designers (orders written below), so no task or tool always comes first.

| Designer | Order |
|---|---|
| 1 | 1 alone, 2 Pinnables, 3 alone, 4 Pinnables |
| 2 | 1 Pinnables, 2 alone, 3 Pinnables, 4 alone |
| 3 | 3 alone, 4 Pinnables, 1 alone, 2 Pinnables |
| 4 | 3 Pinnables, 4 alone, 1 Pinnables, 2 alone |
| 5 | 1 alone, 2 Pinnables, 3 alone, 4 Pinnables |

Before the first Pinnables task: a 2-minute demo of clicking an element and typing a change. Nothing else is explained.

## What I record

- **Time:** from when I finish reading the task to when the right change is on screen. Stop at 5 minutes and count it as not done.
- **Messages:** how many messages they sent the agent.
- **Right first try:** whether the first message was enough.
- **Broke something:** anything else on the page that changed and shouldn't have.
- **One question at the end:** "Which would you use for changes like these, and why?" Written down word for word.

Screen recordings are kept, with permission, so the times can be checked.

## Predictions

1. Pinnables takes less time on most of the 10 Pinnables tasks than the matching tasks done alone.
2. Fewer messages with Pinnables, because the click does the pointing.
3. Task 2 (this page only) is where Claude Code alone most often changes other pages too.
4. At least 4 of 5 say they would use Pinnables.

## Rules for reporting

- 5 people is too few for percentages or significance tests. I report counts ("4 of 5"), every time, and the quotes.
- Every session is reported, including any where Pinnables was slower, broke something, or the designer preferred Claude Code alone.
- A session lost to a setup problem (service down, network) is rerun with a new designer and listed as lost, with the reason.
- The case study says "5 designers I know", not "users", and names the model.
- The React Bench numbers stay the headline. This test is about whether real designers get value, not about speed to the second.
