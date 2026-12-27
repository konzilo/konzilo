read when running the hosted trial of acceptance files on GitHub, checking one, or stopping one

# The hosted trial

The workflow `Hosted trial` (`.github/workflows/hosted-trial.yml`, ADR 0109) runs acceptance files of one commit on GitHub's standard runners, at most five groups at once, so that the time to a complete result can be measured against the gate's. **No result of it counts toward any gate or merge.** The gate on the Mac decides, as `waves.md` says, and the workflow `Linux` stays what every merge rests on.

## Run it

1. Commit, and push the commit to a trial branch, whose name ends in `-trial-<word>`:
   - `git push origin HEAD:refs/heads/<branch>-trial-pilot` runs the pilot, `acceptance/deleted.test.js` alone, one site in one engine with the image build, in about seven minutes: try the route with it first.
   - `git push origin HEAD:refs/heads/<branch>-trial-<word>` runs every file the plan does not leave on the Mac, in at most five groups.
   - Once the workflow is on `main`: `gh workflow run hosted-trial.yml --ref <branch> -f files="<file> …" -f workers=<n>` runs the files given, as the gate on the Mac would select them.
2. `node scripts/hosted.js plan` on the commit says beforehand what the workflow will plan: the groups, their weights and what stays on the Mac.
3. The push also runs the workflow `Linux`, as every push does.

## Check it

1. `gh run list --workflow hosted-trial.yml --branch <branch>` gives the run's number. Its log shows each group's progress and a sanitised summary, never what the commands wrote.
2. `node scripts/hosted.js check <run>` holds every group's result to the plan the commit makes and to the run GitHub says it was, attempt by attempt, and prints the verdict, the account of the required set, the times and what a retry would run. It writes the verdict to `~/.konzilo/hosted-trials/<run>-<attempts>.json`, never to the gate record.
3. A green badge proves nothing alone: only the check's `passed` says that every planned file passed once, on the commit, in its group.

## Recover

- A group that failed, was cancelled or timed out: `gh run rerun <run> --failed`, then `check` again. A red stays a red through a green retry; the check says what is still due.
- A result in doubt, of another plan, commit or run, or of another shape: run the trial again from the push; the check plans every file again.
- The trial is off, GitHub is down, or the runners are busy: nothing changes. The gate runs every file on the Mac, and no required check waits on the trial.

## Stop it

- A run: `gh run cancel <run>`.
- The trial branch: `git push origin --delete <branch>`, one per command, when done.
- The workflow for good: `gh workflow disable hosted-trial.yml`, which leaves every other workflow as it is.

## Where each check runs

- **On the runners, in the trial:** the acceptance files the plan does not leave on the Mac, each whole, one site at a time a runner.
- **On the Mac:** the gate, which stays authoritative: the unit suite on macOS and every acceptance file. The files `LOCAL` in `scripts/hosted-plan.js` names, each with why, fail in Linux's engines or over their budgets on a runner and run nowhere else; a change that makes one pass on a runner, twice, takes it out of `LOCAL`.
- **In the workflow `Linux`:** `npm ci`, the audit, one Markdown reader and the unit suite in Linux, at every push.
- **On the Mac, at a release:** the installed browsers (`npm run browsers`), and the raise of two sites from the release before (`npm run raise`).
- **On throwaway servers of the lab:** the server test, for a release (`npm run server`).
