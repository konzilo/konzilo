read when Thomas asks to triage or build "the next package", a package by its number, or when asked what the packages hold

Every open issue of `Kntnt/konzilo`, `Kntnt/konzilo-design`, `Kntnt/konzilo-demo` and the hosting layer's private repository belongs to one **package**. A package holds the issues that concern the same function or experience, or that hang together by their blockers. Thomas works through the packages over days, first triaging one and then building it.

## How a package is kept

- **One issue per package, in `Kntnt/konzilo`, labelled `package`.**
  - Its title is `Package NN: <name>`.
  - Its number NN is its place in the order among the open packages: 01 comes first. When Thomas changes the order, the open packages are renumbered so that NN stays the order. A closed package keeps the title it closed with.
  - Its body says why the issues belong together, their order and what the package waits on.
- **Its issues are its sub-issues**, in any of these repositories. An issue belongs to one package at most, since GitHub gives it one parent.
- **Its state is its label:**
  - `needs-triage` until every sub-issue is settled;
  - `ready-for-agent` once every sub-issue is `ready-for-agent`, `ready-for-human` or closed;
  - closed once everything in it is built and released, or closed for another reason.
- **The order between packages** is GitHub's own blockers on the package issues, where one must be built before another.
- **List the packages** with `gh issue list --repo Kntnt/konzilo --label package --state all`. A package's issues are listed with `gh api repos/Kntnt/konzilo/issues/<number>/sub_issues`.

## The next package

- **To triage:** the open package issue labelled `needs-triage` with the lowest NN. Blockers do not stop triage.
- **To build:** the open package issue labelled `ready-for-agent` with the lowest NN whose blockers are all closed.
- **"Package 3"** or **"#NNN"** names one directly.

## Triaging a package

Use the `mattpocock-skills:triage` skill on each sub-issue, in the order the package's body gives, one at a time with Thomas.

- **A plain issue** ends `ready-for-agent` with an agent brief, `ready-for-human`, `needs-info` or `wontfix`, as the skill says.
- **A spec** (a title starting `Spec:`) is grilled until its open questions are settled. Then it is broken into tickets: each becomes a sub-issue of the spec, with GitHub's blockers between them, labelled `ready-for-agent`. The spec itself is then `ready-for-agent`.
- **Settle and record.** A decision Thomas makes goes into the ADR it changes, or into a comment on the issue headed with his name and the date, as the issues of 2026-11-29 have them.
- **What he leaves to the agent** is recorded in the same comment as a choice he may veto.
- **When every sub-issue is settled,** comment on the package issue with what was settled and what waits. Then move it from `needs-triage` to `ready-for-agent`.

## Building a package

Use the `mattpocock-skills:implement-spec` skill on the package issue. It is built as `docs/agents/waves.md` builds a run, where the package is the run:

- **A spec in the package** is built as *One spec* says.
- **The plain tickets of the core** in the package are built together on one integration branch, `package-<number>`, as *One spec* builds its tickets.
- **An issue in another repository** is built in that repository, under its own `AGENTS.md` or `README.md`, after the core issue it is blocked by is released. Build it against the core's release, not its branch.
- **Each repository makes its own release** once its part is merged and its gate passes, as its own guide says. For the core that is `release.md`.
- **A sub-issue still `needs-info` or `ready-for-human`** is left open with a comment, and the rest is built. The package stays open until it is done.
- **When everything is closed,** close the package issue with a comment naming the releases. Then bring `docs/agents/status.md` up to what is so.

## Adding to the packages

A new issue that belongs to an open package becomes its sub-issue, and the package goes back to `needs-triage` if it had left it. An issue that belongs to none gets a package of its own, placed in the order by Thomas's priority, and the open packages after it are renumbered.
