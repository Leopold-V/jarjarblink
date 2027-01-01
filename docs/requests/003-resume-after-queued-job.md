# Keep the offer to resume a failed job when a queued job starts

For Claude Code and Muse. This is a follow-up to pull request 50, which is merged and closed, so the connector could not comment there.

## Problem

When a job fails, Jarjarblink can offer to go on with it. If another job is waiting in the queue, that job starts right after the failure and the offer is lost. The failed job can then no longer be resumed.

## Evidence from the code

Found by reading the code, not by running it.

- `src/desk.ts`, line 128, sets `unfinished` when a job fails.
- `src/main.ts`, line 1392, calls `begin(line.shift()!, null)` after `done` and also after `failed`, if a job is waiting.
- `begin()` calls `desk.start()` (`src/main.ts`, line 225), and `src/desk.ts`, line 111, clears `unfinished` for every new job.
- When the queued job ends well, `src/desk.ts`, line 128, sets `unfinished` to `null` again. Changing line 111 alone is therefore not enough.
- `server/index.ts`, line 255, resumes only if the latest `job` failed. The queued job replaces it, so the server loses the failed job too.
- A search for `unfinished` in the tests finds only `test/server.test.ts`, line 91, which checks the prompt. No test found there covers a queued job after a failure.

## Proposed approach

1. In `src/desk.ts`, keep the failed job when a different job starts or ends well. Clear it when it is resumed. If a second job fails, the newest failure replaces it.
2. In `server/index.ts`, keep the last failed job apart from the latest `job`, and use it when `resume` is true.
3. In `begin()` (`src/main.ts`, lines 213-215), an addition without a new job goes to `unfinished` whenever it is set. Once it outlives a queued job, such an addition could also be meant for the job that has just finished. Make that choice explicit.
4. Decide when the offer ends if the owner declines it, so that it does not come back in every conversation.

## Acceptance criteria

- Test: job A fails while job B is waiting. B starts and ends well. A is still offered, and resuming it continues A with what it had done and found, on the page and on the server.
- Test: after A is resumed and ends well, nothing is offered any more.
- Without a queue, resuming works as it does today.
- `npm run check` passes.

## Not verified

There is no record on pull request 50 of the resume feature being tried by hand in the running app. Please try it once, with and without a waiting job, before calling this finished.
