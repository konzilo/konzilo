read first when starting or resuming work

State at 2026-12-26. Overwrite when it changes; this is not a history. What was built is in `CHANGELOG.md`, release by release; why, in `docs/adr/`; how a site is made and run, in `content-format.md`, `docs/site-design.md`, `site-template/README.md` and `compose/README.md`; and how each package went, with the agents' choices Thomas may veto, in its closing comment and its issues'.

## Standing

- **Repository:** `konzilo/konzilo` (Thomas), public since 2026-11-12, under `AGPL-3.0-or-later` with `SITE-EXCEPTION.md`, the name under `TRADEMARKS.md`, the rights Kntnt Sweden AB's and others' work in only by `CONTRIBUTOR-AGREEMENT.md` (ADR 0057 to 0059, `CONTRIBUTING.md`).
- **Released:** Konzilo 0.44.1, tagged `v0.44.1` on 2c624bd9 (2026-12-26), the core's five images in `ghcr.io/konzilo`, public, signed, listed and scanned; Konzilo Design 0.34.0; the demo's image 1.29.0, on Konzilo 0.41.0 and Konzilo Design 0.34.0. The demo, `konzilo/konzilo-demo`, is public.
- **CI:** GitHub Actions is on since Konzilo 0.41.1, 2026-12-20, for GitHub's own actions alone, each pinned by its commit, with a token that can only read (Thomas, 2026-12-19, ADR 0010). The workflow `Linux` runs the gate's Linux part at every push to a branch; a merge to `main` rests on `npm run gate` and the workflow green on the same commit (`waves.md`, *A merge rests on two runs*).
- **Spec #1** is closed, and each of its open steps is a package of its own. Of what it asks of the preview, a cap on how many run on a shared server, with a static build past it, and a stop at a deploy are not built, and are the hosting layer's, Package 03 (ADR 0032).
- **Kept, never merged:** the branch `prototype-failing-components`, a prototype of a failing component shown where it stands.
- **Checks:** `npm test`, the unit suite, takes about a minute with no container; a gate that runs every file about 2 h 30 min, the acceptance suite in Compose and three browser engines most of it, and one that keeps every pass about 15 min; `waves.md` says what a gate runs and keeps.

## Running

Package 02, #360, since 2026-12-26, on `package-360`: the core's #368 to #373, to go out as one release, then konzilo/konzilo-design#83 to #85 and konzilo/konzilo-demo#20. A run says here what it builds as it starts, and its close brings this file up to what is so.

## Waiting

- **On Thomas:**
  - Google Chrome installed on the Mac (#344), by `bash scripts/ready-browsers.sh`; Safari's remote automation is allowed there already. Until then `npm run browsers`, a release's step, says that Chrome waits, and it says so of Safari without Thomas's leave for that run (`release.md`, step 5). At 0.44.1 Firefox passed, on the Mac and over HTTPS, and Safari waited, with no leave given; it last passed on the Mac on 2026-12-24, at 0.44.0. Chrome has not passed yet.
  - konzilo/konzilo-design#82, a few minutes at the start of Package 02, `ready-for-human`, by a guided script the package's first session writes: the first version on npm, and npm's trust in the workflow that publishes the rest, with no token (Thomas, 2026-12-21). The npm organisation `konzilo` exists.
  - #399, the packages under Kntnt that Konzilo's have replaced, deleted last in Package 02, `ready-for-human`.
  - #427, a backup destination that two runs made at once, before 0.44.1, and that no longer opens: `needs-triage`, in no package yet.
  - Before Package 02's release: whether a design made from Konzilo's default one is the site's own to license (`SITE-EXCEPTION.md`).
  - #307, renaming the repository `konzilo-cms`: `needs-triage`, its package to be given at its triage, and a repository's name is his (`autonomy.md`).
  - The choices each closing comment lists, which he may veto. Package 05, several languages (#129), named its first to look at only here: #203's term slugs per language, #214's and #216's review fixes, and konzilo/konzilo-demo#6's Swedish words.
- **The demo's lockstep is set aside** for the core releases of 04B, 04B2, 04B3, 04C and Package 01, #420: no site is built until Package 02, #360, so the demo stays on its present releases until then (Thomas, 2026-12-20; #350, #360).
- **On others' releases:**
  - Playwright stays at 1.64.1 until a release past 1.65.1 whose Firefox no longer crashes on `getByRole` by name (microsoft/playwright#43967); its raise changes the paste test's policy check in `acceptance/field.test.js`, since the newer Chromium logs no refusal there.
  - Reported upstream by Thomas on 2026-11-25: Astro's dev server that restarts as it starts and then has no content layer, withastro/astro#18850, reproduced in `Kntnt/astro-restart-while-starting` and rated a minor bug by Astro's triage; and what the diagnosis of #54 measured of Node's exit deadlock, as a comment on nodejs/node#67596. Not reported, by his decision the same day: Sveltia's sign-in window, whose patch stays the core's (#95).
- **Known and left, with no issue:**
  - A document's file per language, which no package holds (ADR 0081).
  - Google's Rich Results Test on a demo vacancy's markup, run by Thomas on 2026-12-10, found no critical issue, only the optional `baseSalary` and the publisher's `image`; neither is filed.

## Next

The open packages labelled `package`, in the order of their numbers, each triaged and then built as `packages.md` says, in the groups it names:

- *Complete to run*, which makes Konzilo 1.0: 02, #360, every site's components drawn by Konzilo in a design an Admin imports (ADR 0100), called 04D until 2026-12-26 and being built. It begins with konzilo/konzilo-design#82.
- *Hosting at scale*: 03, #149, the hosting layer.
- *The wish list*: 04, #227, other schema.org types; 05, #213, the demo in more languages; 06, #286, a refused block marked in the body field's own text, with #285; 07, #319, what a security scan of a site finds; 08, #348, a save public within seconds, with #347; 09, #352, where a site's own files live and extensions by others, with #353 and #354, thoughts for later that nothing waits on, and which nothing built meanwhile may make hard (Thomas, 2026-12-20); 10, #366, a site's own video and audio files, with #365, after Konzilo 1.0.
