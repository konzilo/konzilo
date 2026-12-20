read when building a spec's tickets through to `main`, or a run of specs one after another

A run carries on by itself from its first spec to its last, each spec through to `main` and its release after it, without Thomas (Thomas, 2026-11-11). This is the repository's own form of `implement-spec`, which only he can start, written out so that one spec leads to the next.

## A run of specs

Build the specs in the order their blockers give, each as *One spec* says, then its release, as `release.md` says, then the next. The run is done when every spec is closed, or when what is left waits on something only Thomas may do, which `docs/agents/status.md` then says.

## One spec

1. Read the spec and each of its tickets with their blockers. The tickets are a task graph; its frontier, the open tickets whose blockers are all closed, is what may be built now.
2. Make the spec's integration branch from `main`, `spec-<number>`, in a worktree under `.claude/worktrees/`, its `node_modules` cloned with `/bin/cp -cR`.
3. For each ticket on the frontier, start a fresh implementer subagent in the background, in a worktree of its own on a branch of its own off the integration branch. Brief it with pointers: the ticket, the spec, this file. Each implementer
   - confirms its worktree is at the integration branch's tip, and resets onto it if not;
   - builds the ticket test-first with the Skill tool's `mattpocock-skills:tdd`;
   - amends what its change touches: the ADRs, `content-format.md`, `docs/site-design.md`, the catalogues in both languages, the Compose guide, and `CHANGELOG.md` under `[Unreleased]` for a change a user would notice;
   - gets `npm test` green, merges the integration branch's tip into its branch, gets it green again, and reports its branch and what it settled.
4. Merge each finished branch into the integration branch with a merger subagent, which reconciles what both changed and gets `npm test` green there. Then start implementers for the tickets the merge put on the frontier.
5. Once every ticket is merged, run the Skill tool's `mattpocock-skills:code-review` on the integration branch since `main`, and fix every finding in one fresh implementer. The review's brief names the craft check: every choice the agent settled that a reader meets is held against the convention of its craft (`compass.md`, X18). A choice against it is a finding: remade by the convention, or, where the issue asks for that very choice in plain words, kept as asked and left open for Thomas.
6. Run `npm run gate` on the integration branch's tip, each run to its end even once a test has failed, until it passes or its red is settled in part (*The rules of a run*): each red is found to its cause by an implementer and fixed, and the gate runs again unless the red is settled in part.
7. Fast-forward `main` to the integration branch and push. Where `main` has moved meanwhile, merge it into the integration branch and go back to step 6.
8. Close each ticket and the spec, each with a comment saying what was built and what the agent settled, its veto list marking each choice a reader meets as checked against its craft's convention or naming it as left open for Thomas (step 5); bring `docs/agents/status.md` up to what is so; remove the worktrees and branches the spec made.

## The rules of a run

- **Containers and browsers one at a time.** A run that starts Compose, browsers or an image build of the core, such as the gate, an acceptance file or a release's images, takes the machine's one turn by itself before it starts any, and waits while another run holds it, saying which (ADR 0014). The orchestrator still hands out the gate and the acceptance files, so that no subagent waits long on another's: an implementer whose ticket needs acceptance files runs them in its turn, one at a time, by `npm run acceptance -- <file>…`; the others run `npm test`.
- **Settle and record.** What a ticket leaves to settle is the agent's to choose: take the course the ticket or its ADR recommends, record it in the ADR's status as a technical choice Thomas may veto, and go on. A choice a reader meets follows the convention of its craft (`compass.md`, X18), and step 5 checks it.
- **What only Thomas may do waits, and the rest goes on.** An action `autonomy.md` keeps for Thomas is left undone: its ticket stays open with a comment saying what it waits on, the tickets it blocks wait with it, and the run builds everything else, releases what is done, and says what waits in the status.
- **A red's report first.** Each red leaves a failure report in the gate report, whose folder the gate's output names, as it names each report; whoever looks into a red reads it, and the run's samples, before running anything again (ADR 0101).
- **Red twice is a bug.** A test that fails once runs again once; a second failure is fixed before anything merges.
- **A red gate settled in part** (Thomas, 2026-12-19). Each acceptance file runs alone, in a process, a Compose project, ports and a folder of its own, so a gate run whole again after a change to one test file only draws again on every other test's races. A gate runs to its end even once a test has failed, so that its other files give evidence of their own. A red gate needs no further whole run when all of these hold:
  1. The product as it stands has been through two whole gates run to their end on this machine's present Node and Docker, and every test, but those of a file changed since, passed in one of them. A pass carried over from an earlier gate is no second observation.
  2. The later gate failed in the acceptance suite alone, and each red was looked into: it lies in its test or in the machine, or it is its test's first and its cause was looked for and not found. A fault in the product, new or known, never qualifies, and is fixed and gated whole or waits for Thomas; nor does a test's second red from one cause.
  3. On the commit that merges, `git diff --stat` from the later gate's commit names nothing but red files under `acceptance/`, prose under `docs/` and in Markdown at the root, and `compose/accepted-vulnerabilities.json`, which only the release's scan and the unit tests read. `acceptance/lib/` and `tests/lib/`, the gate itself, the product, a dependency, or a changed Node or Docker need a whole gate.
  4. On that commit, the gate's checks on this machine and in Linux pass, and each red file passes ten runs in a row alone, from a fresh clone, in the engines it needs, leaving no Compose project, image or folder of its own.
  5. A first red left unexplained stays open with its evidence in an issue, and its file runs again in every gate until it is explained and closed; a repeat ends the settlement in part.

  The closing comment of the spec or package says what the merge rests on: each gate's commit, Node and Docker, its count and its reds, each red's cause, `git diff --stat` since, and each red file's ten runs.
