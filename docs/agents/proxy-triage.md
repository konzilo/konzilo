read when Thomas asks to run the triage process ("kör trianguleringsprocessen", "kör triageringen"), or to triage a package by proxy

Packages are triaged by proxy, unattended: agents put, answer and settle every question, record the result on GitHub, and go on to the next package. Thomas is asked nothing while it runs. He reads afterwards what was settled in his place, and may veto any of it. It replaces the one-at-a-time triage with Thomas that `packages.md` describes, and everything else there still holds. Thomas's asking for it is his opt-in to the workflow `proxy-triage` (`.claude/workflows/proxy-triage.js`), once per package, with no further confirmation.

## Who does what

- **The triager** (Opus, high effort), fresh every round. It keeps the package's state file, `.claude/triage/package-<number>.md` (ignored by Git), and puts the next frontier of forks: questions as a person would meet them, with neutral options, its recommendation apart.
- **The stand-in** (Fable, extra-high effort), fresh every round. It answers every fork from `docs/agents/compass.md`, blind to the recommendation.
- **The comparison**, plain code in the workflow. A fork is settled when the stand-in picks the recommended option, or calls it a pure "how".
- **The arbiter** (Fable, extra-high effort), fresh every round. It settles every other fork: where the stand-in picked another option, found a case the options missed, or handed the fork over by an N test. It sees both views. Where the compass would hand a fork to Thomas, it picks what he would most likely pick, and the option easiest to undo once he has looked.
- **Recording**: once every fork is settled, a triager drafts the GitHub records, a stand-in reviews them, and a triager posts them.

Rounds repeat within a run until no fork is left to put (at most five).

## Running it

1. **The packages:** those Thomas has put in scope, in their order, each one still `needs-triage`: #135 (print), #138 (developer tools), #139 (the design tool), #137 (the demo). Another package only when Thomas names it.
2. **For each in turn,** start `Workflow({ name: "proxy-triage", args: { package: <number>, date: "<today, YYYY-MM-DD>" } })`. A session that began before the workflow file existed, or last changed, does not know it by name (or runs its old copy), and passes `scriptPath: ".claude/workflows/proxy-triage.js"` (as an absolute path) instead.
3. **When a run returns,** start the next package's run at once. Do not stop, do not ask Thomas anything, and do not wait for him between packages.
   - **Recorded:** the run returns `recorded`.
   - **Not recorded:** `for_thomas` is not empty, because the arbiter failed to settle a fork. Run the package once more with `resumeFromRunId`. If that fails too, leave the package `needs-triage`, note why in a comment on it, and go on.
4. **When the last package is done,** report to Thomas once, in Swedish:
   - each package, with what its issues became and links, in a line or two;
   - then `to_look_at` from every run, the forks the arbiter settled: each as a person meets it, what was chosen, and in a line what the triager and the stand-in each wanted.

Add `pilot: true` when Thomas asks to see every answer, or `ask: true` when he asks to be asked. Either makes a run stop with questions for him, as before, and records only on a later run with `record: true` or his answers.

A run that stops partway resumes with `resumeFromRunId`. The state file outlives any run.

## When Thomas vetoes

He may veto any decision afterwards, in a later message or session.

1. **Record his decision** on the issue as "Settled by Thomas on <date>:", and change the issue's brief and tickets to match. If the issue is already built, file the change as a new issue in its package.
2. **Grow the compass.** Where he went against the stand-in or the arbiter, add the principle he went by to `docs/agents/compass.md`, or correct the one that misled.
   - Tell him the change in one line.
   - Commit it on `main` and push, pulling first.

## The triager's part

- **Building the state file.** The first round builds it from the package issue, its sub-issues and their comments, the ADRs, the glossary, the code (for the redundancy check) and `.out-of-scope/`. What Thomas has recorded on an issue is settled and never put again.
- **A spec still to write** is drafted into the state file, and its forks are drawn from the draft.
- **Its forks** are a spec's "To settle" questions, and its implementation decisions where a person would meet the difference.
- **A release's claim** is proved as `packages.md`, *Triaging a package*, says. The state file holds each claim under its issue, with its proof or the issue to file, and recording files that issue.
- **A pure "how"** is no fork. It is the agent's choice, which Thomas may veto, written into the state file.
- **What the stand-in is told** about settled forks names nothing of what the triager recommends for the open ones.
- **It writes only the state file:** never GitHub, never a commit.

## Recording

As `packages.md` says, with these additions:

- **Every comment** starts with `> *This was generated by AI during triage.*`.
- **A settled issue's comment** keeps four kinds apart, the arbiter's first:
  - "Settled for Thomas on <date> where his stand-in and the triager disagreed, or the stand-in handed it over; he may veto each, and should look at these first:" for the arbiter's, each with the two views in a line;
  - "Settled by Thomas on <date>:" for his own answers;
  - "Settled for Thomas on <date> by his stand-in, from `docs/agents/compass.md`; he may veto each:" for the stand-in's;
  - "Left to the agent, each a choice Thomas may veto:" for the rest.
- **A decision that changes an ADR or the glossary** is committed on `main` and pushed, pulling first. It touches docs only, since a builder may be at work.
- **The rest:** each issue gets its brief, label, split, tickets and blockers. An issue the package needs in Konzilo Design, the demo or the hosting layer is filed there, as a sub-issue of the package (`autonomy.md`). The package gets its comment and `ready-for-agent`.
- **Clean up:** the drafts file and the state file are deleted.

## What a run costs

Per round, one triager, one stand-in, and an arbiter when they disagree; recording adds three. A package of three issues takes two to four rounds, 20 to 40 minutes.
