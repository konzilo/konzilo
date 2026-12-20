read when Thomas asks to triage or build "the next package" ("nästa paket"), a package by its number, or when asked what the packages hold

Every open issue of `konzilo/konzilo`, `konzilo/konzilo-design`, `konzilo/konzilo-demo` and the hosting layer's private repository belongs to one **package**. A package holds the issues that concern the same function or experience, or that hang together by their blockers. Thomas works through the packages over days, first triaging one and then building it. This file takes precedence over the global triage labels and over the skills where they differ.

## How a package is kept

- **One issue per package, in `konzilo/konzilo`, labelled `package`.**
  - An open package's title is `Package NN: <name>`. NN is its place in the order: the lowest comes first.
  - A package that closes keeps its place in no order. Its title loses the number, `Package: <name>`, and the numbers of the others stay as they are.
  - When Thomas changes the order, the open packages are renumbered from 01.
  - Its body says why the issues belong together, their order and what the package waits on.
- **Its issues are its sub-issues**, in any of these repositories. GitHub gives an issue one parent, so an issue belongs to one package at most. A spec's tickets are the spec's sub-issues, not the package's. The sub-issues are what counts. The list in the body is only a note, and its box is ticked when an issue closes.
- **Its state is its label:**
  - `needs-triage` until every sub-issue is settled;
  - `ready-for-agent` once every sub-issue is `ready-for-agent`, `ready-for-human` or closed;
  - closed once everything in it is built and released, or closed for another reason.

  A package and a spec carry a state label here, although the global triage labels give a parent none.
- **The order between packages** is GitHub's own blockers on the package issues, where one must be built before another.
- **List the packages** with `gh issue list --repo konzilo/konzilo --label package --state all`. A package's issues are listed with `gh api repos/konzilo/konzilo/issues/<number>/sub_issues`.

## The groups

The packages fall in groups, in this order (Thomas, 2026-12-05 and 2026-12-09), and `status.md` says which open package is in which:

1. *Feature complete:* a Konzilo and a Konzilo Design to build complete marketing sites on locally, in one language or several, with data from outside and the schema.org types such a site needs.
2. *Loose ends of local use:* what an Admin, an editor or a site's developer still meets on a local copy, placed before running a site.
3. *Complete to run:* anyone can download Konzilo and run a site on a server of their own, which makes Konzilo 1.0 in that sense.
4. *Hosting at scale:* Kntnt's many customers on a shared server.
5. *The wish list:* what is not urgent.

## The next package

- **To triage:** the open package issue labelled `needs-triage` with the lowest NN. Blockers do not stop triage.
- **To build:** the open package issue labelled `ready-for-agent` with the lowest NN whose blockers are all closed. When there is none, say so and name the next package to triage.
- **"Package 3"** or **"#NNN"** names one directly.

## Triaging a package

Use the `mattpocock-skills:triage` skill on each sub-issue, in the order the package's body gives, one at a time with Thomas. When Thomas asks for the triage process, the package is triaged by proxy instead, as `docs/agents/proxy-triage.md` says.

- **A plain issue** ends `ready-for-agent` with an agent brief, `ready-for-human`, `needs-info` or `wontfix`, as the skill says.
- **A brief names the proofs its issue needs of its own,** such as a reproduction red before the fix and green after, an engine, a repeat count or a lab run, and never a gate or a release of its own: the package's one proof of what it releases and its one release cover what every brief shares (`waves.md`, `release.md`, *What a release holds*).
- **A spec** (a title starting `Spec:`) is grilled with the `mattpocock-skills:grilling` and `mattpocock-skills:domain-modeling` skills until its open questions are settled.
  - Its proposed implementation decisions are settled too: each is taken, changed or vetoed.
  - It is then broken into tickets. Each ticket is a sub-issue of the spec, with GitHub's blockers between them, labelled `ready-for-agent`, and carries an agent brief.
  - The spec itself is then `ready-for-agent`.
- **A spec still to write.** When the package's body says so, it is written first, in the shape of #141: Problem Statement, Solution, User Stories, Implementation Decisions, Testing Decisions, To settle, Out of scope.
  - It is drafted from what the body names, then grilled with Thomas.
  - It is filed as a `Spec:` issue in the repository the work is in, and made a sub-issue of the package.
  - Then it is triaged as any spec. An issue the body says it may fold in is folded in, with a comment, and closed, or kept apart, as Thomas decides.
- **A release's claim is proved.** An item that says a release of Konzilo, Konzilo Design or the demo already gives something names the release (the latest, where it names none) and the thing. The triager proves it against that released package: by its `CHANGELOG.md`, by its spec, or, where neither says it plainly, by building that release and looking. A claim it cannot prove becomes an issue in that repository for the missing thing, a sub-issue of the package and a blocker of the item that needs it (`autonomy.md`).
- **Order and splits.** The order inside a package is recorded as GitHub's blockers, across repositories too, such as a design issue blocked by the core issue that writes what it draws, and only where it is a real prerequisite: an issue that cannot be built or proved without another's code, interface or decision. A preferred order, a fault first or a short issue that unblocks others first, is said in the package's body, so that independent work starts together. An issue split in triage becomes several issues in the same repository and the same package.
- **Settle and record.** A decision Thomas makes goes into the ADR it changes, or into a comment on the issue. Its first line is the skill's disclaimer, and its second opens "Settled by Thomas on <date>:", as on #121 and #124.
- **What he leaves to the agent** is recorded in the same comment as a choice he may veto.
- **When every sub-issue is settled,** comment on the package issue with what was settled and what waits. Then move it from `needs-triage` to `ready-for-agent`.

## Building a package

Use the `mattpocock-skills:implement-spec` skill on the package issue. It is built as `docs/agents/waves.md` builds a run, where the package is the run. No pull request is opened: an issue is closed with a comment, as `waves.md` says. Its craft check at the code review (step 5) and its veto list (step 8) hold for a package, in every repository it builds in.

**Several packages** named at once ("paket 05–09") are built one after another in their order, each through its releases, the demo's lockstep and its closing before the next begins, without stopping between them or asking Thomas. A package that cannot finish leaves what waits open and named in `docs/agents/status.md`, and the next one begins.

- **A spec in the package** is built as *One spec* says, on `spec-<number>`, its tickets being its sub-issues. Several specs are built in the order their blockers give.
- **The plain tickets of the core** in the package, those that are not a spec's, are built together as *One spec* builds tickets, on `package-<number>`.
- **One tip, one release.** Once its specs and plain tickets are done, each spec's branch is merged into `package-<number>`, and that tip is proved once and released as one ordinary core release, as `waves.md`, steps 6 and 7, and `release.md`, *What a release holds*, say. A spec or a fix goes out on its own release only for a reason that section names, such as a later spec that needs it published.
- **An issue in another repository** is built in that repository, under its own `AGENTS.md` or `README.md`.
  - **When:** once every core issue it is blocked by is released. One with no such blocker may be built at once.
  - **Against what:** the core's release, never its branch.
  - **Released by** that repository's own guide. Konzilo Design has none yet, so it is released as its last release was:
    - `package.json`, `CHANGELOG.md` and the `generator-version` in `examples/example.design.json` in one commit, `Release X.Y.Z: <what>`;
    - `npm test`, and its tests against the core's release, `KONZILO_CORE=<a checkout of that release> node --test test/konzilo-build.test.js test/wire.test.js`: the build test, and `wire` on a site that release's `new-site` makes and on one from each earlier release it knows, the checkout's git history giving them, so that a stale `wire/template.json` is caught before the release;
    - an annotated tag;
    - a GitHub release with the same kinds of files as the last one (`gh release view --json assets`).
  - **Thomas's command to build a package is his asking** under those repositories' rules ("commit, push or publish only when Thomas asks"), for that package's issues, their commits, pushes and releases included (`autonomy.md`).
- **Lockstep.** When a package has released the core or the design system, the demo takes the releases up and publishes its image, as its `docs/agents/releasing.md` says, so that the four repositories stay in step, each release built against the versions published before it. The demo site, `konzilo/konzilo-demo`, is public.
  - **A core release that changes a file of `site-template/files/` that Konzilo Design's `wire/template.json` names** is followed by a design release that adds that file's new digest and the core's release to `releases`, removing none, proved by `test/wire.test.js` against the core's release, before the demo takes the releases up. Where the change is more than a comment or whitespace, that release also brings the file `wire` writes in its place up to what the template now holds.
- **A sub-issue still `needs-info` or `ready-for-human`** is left open with a comment, and the rest is built. The package stays open until it is done.
- **When everything is closed,** close the package issue with a comment naming the releases, and drop its number from its title. Then bring `docs/agents/status.md` up to what is so.

## A run of packages

When Thomas names several packages to build ("paket 05–09"), they are built one after another in the order given, each as *Building a package* says. A package is released, with the demo's lockstep, and closed before the next begins, so that each builds against the releases before it. The run carries on by itself, as `waves.md` says of a run of specs. It is done when every package is closed, or when what is left waits on something only Thomas may do, which `docs/agents/status.md` then says. Thomas gets one report, at the end.

## Adding to the packages

A new issue that belongs to an open package becomes its sub-issue, and the package goes back to `needs-triage` if it had left it. An issue that belongs to none gets a package of its own, placed in the order by Thomas's priority, and the open packages are renumbered from 01.
