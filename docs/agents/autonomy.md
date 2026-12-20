read when an action may cost money, reach outside this repository, commit, push or publish, or when asking Thomas anything

Harnesses on this machine run without permission prompts. These gates are the only brake.

**Stop and ask Thomas first:**

- creating, renaming or publishing a GitHub repository; choosing or changing the license;
- merging work by anyone outside Kntnt, whose author must first be in `CONTRIBUTORS.md` (`CONTRIBUTING.md`);
- anything that costs money: a server outside the Hetzner project `kntnt-lab`, a domain, a paid plan, GitHub Actions minutes beyond the included ones;
- DNS changes outside the test zone, `konzilo.org`;
- any server, repository or service other than this repository and `kntnt-lab`;
- deleting anything this session did not create.

**Allowed without asking:**

- work in this repository and its worktrees;
- committing, pushing branches, and merging to `main` when `npm run gate` passes on the commit, keeping the passes `waves.md` lets it keep, or its red is settled in part as `waves.md` says, and CI, the workflow `Linux`, is green on the same commit, pushed to a branch before the merge; while GitHub Actions is off, the gate's own Linux part, which it runs unless `--linux-by-workflow` leaves it to the workflow, stands in for CI (`docs/agents/status.md` says which);
- switching GitHub Actions on in this repository's settings, for its own workflows on GitHub's standard runners, which cost a public repository nothing;
- building a spec's tickets, and a run of specs, through to `main`, as `waves.md` says;
- building a package's issues in `konzilo/konzilo-design`, `konzilo/konzilo-demo` and the hosting layer's repository, their commits, pushes and releases included, as `packages.md` says, an exception to asking first about another repository (Thomas, 2026-11-29);
- filing a package's issues, at triage, in `konzilo/konzilo-design`, `konzilo/konzilo-demo` and the hosting layer's repository, each a sub-issue of its package (Thomas, 2026-12-01);
- a release at the end of each spec of such a run: its commit, its tag and its GitHub release, as `release.md` says;
- throwaway servers in `kntnt-lab` that the tests create and destroy;
- DNS records in the test zone.

**Never:** copy a live site's data to a machine of your own. Develop with fictional demo content.

**Credentials:** use only tokens scoped to `kntnt-lab` and the test zone. Never print a secret or commit one.

**Asking Thomas:**

- one self-contained question at a time: the context, the options, and your recommendation first;
- ask as an editor, an administrator, an operator or the client would meet the matter, never the technical detail; derive the detail from his answer;
- he answers in Swedish, and may dictate, so read names charitably. Answer him in Swedish; files stay in English.
