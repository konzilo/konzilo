read first when starting or resuming work

State at 2026-12-28. Overwrite when it changes; this is not a history. What was built is in `CHANGELOG.md`, release by release; why, in `docs/adr/`; how a site is made and run, in `content-format.md`, `docs/site-design.md`, `site-template/README.md` and `compose/README.md`; and how each package went, with the agents' choices Thomas may veto, in its closing comment and its issues'.

## Standing

- **Repository:** `konzilo/konzilo` (Thomas), public since 2026-11-12, under `AGPL-3.0-or-later` with `SITE-EXCEPTION.md`, the name under `TRADEMARKS.md`, the rights Kntnt Sweden AB's and others' work in only by `CONTRIBUTOR-AGREEMENT.md` (ADR 0057 to 0059, `CONTRIBUTING.md`).
- **Released:** Konzilo 0.46.0, tagged `v0.46.0` on ff3bd217 (2026-12-28), the core's five images in `ghcr.io/konzilo`, public, signed, listed and scanned; Konzilo Design 0.36.0 on GitHub, for Konzilo 0.46, and not on npm yet (*Waiting*); the demo's image 1.32.0, on Konzilo 0.46.0. The demo, `konzilo/konzilo-demo`, is public. No server takes 0.46.0 by itself, and it mends weaknesses that every version before has: each site is to be raised by hand, as its changelog begins.
- **CI:** GitHub Actions is on since Konzilo 0.41.1, 2026-12-20, for GitHub's own actions alone, each pinned by its commit, with a token that can only read (Thomas, 2026-12-19, ADR 0010). The workflow `Linux` runs the gate's Linux part at every push to a branch; a merge to `main` rests on `npm run gate` and the workflow green on the same commit (`waves.md`, *A merge rests on two runs*).
- **Spec #1** is closed, and each of its open steps is a package of its own. Of what it asks of the preview, a cap on how many run on a shared server, with a static build past it, and a stop at a deploy are not built, and are the hosting layer's, Package 03 (ADR 0032).
- **Kept, never merged:** the branch `prototype-failing-components`, a prototype of a failing component shown where it stands.
- **Checks:** `npm test`, the unit suite, takes about a minute with no container; a gate that runs every file about 2 h 50 min, the acceptance suite in Compose and three browser engines most of it, and one that keeps every pass about 15 min; `waves.md` says what a gate runs and keeps.

## Running

Nothing. Package 01, #434, is built, released and closed. Package 02, #360, is built and released, and stays open for what only Thomas can do (*Waiting*).

## Waiting

- **On Thomas:**
  - Safari may be driven only with Thomas's leave for that run (`release.md`, step 5). At 0.46.0 Safari, Firefox and Google Chrome for Testing each passed on the Mac on 2026-12-28, Safari by a session handed over, so without Forgejo's sign-in form. Over HTTPS, on a server of the server test, Firefox and Safari passed, and Chrome for Testing did not: by a trial on the Mac that gave the same failure, the check typed before the form had its lock's answer, and lost the first letters. The check waits for it since, and Chrome for Testing is to pass over HTTPS at the next release. Google Chrome is not installed, and Thomas prefers Chrome for Testing.
  - konzilo/konzilo-design#82, `ready-for-human`, by the guided script `~/.kntnt/konzilo/run-360/draft/npm-first.sh`: the first version on npm, npm's trust in the workflow, and Konzilo Design 0.36.0 published by it. Then konzilo/konzilo-design#85 and #367 are closed, the branch `first-npm-version` of konzilo/konzilo-design is removed, and a release of it is published on npm by itself.
  - #399, the two packages under Kntnt that Konzilo's have replaced, `ready-for-human`, by `~/.kntnt/konzilo/run-360/draft/delete-kntnt-packages.sh`. It is the last of Package 02, #360.
  - #435, which release a tagged commit's tests compare with, the cause of the red run of `Linux` on the commit of 0.46.0: `needs-triage`, in no package yet. It is left for a change that runs the whole gate anyway.
  - #307, renaming the repository `konzilo-cms`: `needs-triage`, its package to be given at its triage, and a repository's name is his (`autonomy.md`).
  - The choices each closing comment lists, which he may veto. Package 05, several languages (#129), named its first to look at only here: #203's term slugs per language, #214's and #216's review fixes, and konzilo/konzilo-demo#6's Swedish words.
- **On others' releases:**
  - Playwright stays at 1.64.1 until a release past 1.65.1 whose Firefox no longer crashes on `getByRole` by name (microsoft/playwright#43967); its raise changes the paste test's policy check in `acceptance/field.test.js`, since the newer Chromium logs no refusal there.
  - Reported upstream by Thomas on 2026-11-25: Astro's dev server that restarts as it starts and then has no content layer, withastro/astro#18850, reproduced in `Kntnt/astro-restart-while-starting` and rated a minor bug by Astro's triage; and what the diagnosis of #54 measured of Node's exit deadlock, as a comment on nodejs/node#67596. Not reported, by his decision the same day: Sveltia's sign-in window, whose patch stays the core's (#95).
- **Known and left, with no issue:**
  - A document's file per language, which no package holds (ADR 0081).
  - Google's Rich Results Test on a demo vacancy's markup, run by Thomas on 2026-12-10, found no critical issue, only the optional `baseSalary` and the publisher's `image`; neither is filed.

## Next

The open packages labelled `package`, in the order of their numbers, each triaged and then built as `packages.md` says, in the groups it names:

- *Complete to run*, which makes Konzilo 1.0: nothing left to build but what is found on the way.
- *Hosting at scale*: 03, #149, the hosting layer.
- *The wish list*: 04, #227, other schema.org types; 05, #213, the demo in more languages; 06, #286, a refused block marked in the body field's own text, with #285; 07, #319, what a security scan of a site finds; 08, #348, a save public within seconds, with #347; 09, #352, where a site's own files live and extensions by others, with #353 and #354, thoughts for later that nothing waits on, and which nothing built meanwhile may make hard (Thomas, 2026-12-20); 10, #366, a site's own video and audio files, with #365, after Konzilo 1.0.
