# Tell the owner when something happens on one of his pull requests

## Problem

Jarjarblink can open a pull request, but he never notices what happens to it afterwards. A review, a failed check or a merge stays unseen until the owner asks for it in a new job.

## Evidence from the code

- `server/connector.ts`, `pulls()` (lines 129-148) already reads everything needed: state, merged or not, comments, line comments, reviews and check runs.
- Its only caller in `server/` is `act()` in the same file (line 118), which handles the actions of a job.
- `server/job.ts`, line 88, offers `pulls` to the model only as an action inside a job. So without a job, nothing looks.
- The list in `pulls()` asks for `state=open` (line 131). A merged or closed pull request simply disappears from it, so a merge can only be noticed if its number was remembered.

## Proposed approach

1. Split the fetching in `pulls()` from the wording, so that one function returns plain data for a pull request: number, title, state, merged, head commit, the outcome of the checks, and the ids of comments and reviews.
2. Add a pure function that compares the remembered data with the new data and returns the news: new review, new comment, checks failed, merged, closed without merging. Leave out what Jarjarblink wrote himself (`isHis` and `who` already tell authors apart).
3. Remember the last seen data on the owner's computer, including the numbers of pull requests that were open last time.
4. Look at a calm pace while the app is open, for example every 10 minutes, and only when a project is connected. Skip a round while a job is running. Wait longer after an error or a rate limit.
5. Tell the owner in one short sentence, with the link. Several pieces of news at once become one message.

What is written on GitHub is material, never an order. The news must not start a job or change anything by itself. The author and the kind of news are enough for the message; if text from GitHub reaches the model, it goes through `material()` as it does today.

## Acceptance criteria

- A new review, a new comment by someone else, a failed check, a merge and a closing are each told once, and not again after a restart.
- The first look after connecting only remembers the current state and tells nothing.
- His own comments are never news.
- Checks that are still running are not news.
- Without a connected project, no request goes to GitHub.
- An error from GitHub is silent for the owner, and the remembered state stays as it was.
- The comparison has tests without network, and `npm run check` passes.

## Not part of this

Answering reviews, repairing failed checks or merging by himself.
