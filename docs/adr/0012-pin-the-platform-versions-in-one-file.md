# ADR 0012: Pin the platform versions in one file

**Date:** 2026-11-03, amended 2026-11-12, 2026-11-13, 2026-12-17 and 2026-12-21 · **Status:** Accepted as a technical choice; Thomas may veto. Forgejo pulled from `data.forgejo.org` (2026-11-12), SPDX's license list pinned by its release beside the rest (2026-11-13), and the release's tools and Git LFS pinned here (2026-12-17), technical choices Thomas may veto. Chosen on 2026-12-17, as a technical choice Thomas may veto: a release's Compose files carry `scripts/versions` beside `versions.env`, so that a server reads the pins of the release its site pins, Docker's among them, by the one reader, with no checkout of the core. Settled by Thomas on 2026-12-21: Konzilo's tests run on a Node of their own, at the version pinned here and outside Homebrew, which comes with this repository, the same on every computer, and never as a setting of one. Chosen on 2026-12-21, as technical choices Thomas may veto: the folder is `~/.konzilo/node/`, which `KONZILO_NODE_FOLDER` moves, and the setting that names another Node is `KONZILO_NODE`; each checksum in `versions.env` names the release it is of, before a dash; the archive is the makers' `.tar.gz`, twice the size of their `.tar.xz`, since every system unpacks it; a fetch the network cuts short is made three times at once before the run goes on without it; a wrong checksum stops the run, and so does a `versions.env` that `scripts/versions` refuses, in that reader's words, where a fetch that fails lets it go on with the Node that started it; the Node of an earlier pin stays in the folder, since a run of an older commit may be on it; and the release's package is packed on the same Node.

## Decision

- **`versions.env` at the repository root is the one source of the core's pinned versions,** read only through `scripts/versions` (POSIX `sh` and `awk`), and never sourced. The reader refuses anything but `KEY=value` with a plain version, and checks the whole file before it prints.
- **It holds:** Node, Astro, Forgejo, Caddy, Typesense, Sveltia, Milkdown, the Public Suffix List's commit and the release of SPDX's license list whose standard texts the editor's notices keep ([ADR 0072](0072-write-the-notices-of-what-the-editors-application-holds-from-the-bundlers-record.md)), images by digest; Go, which builds Caddy, Git LFS, restic and rclone from their makers' tags, at the versions it pins, and the modules those builds raise ([ADR 0005](0005-build-every-container-for-security-and-performance-and-guard-both-with-budgets.md)); and the tools a release signs, lists and scans the core's images with, cosign, syft and grype, the registry a release builds them into and the server test publishes to, and the browsers the server test runs, each by its image's digest ([ADR 0005](0005-build-every-container-for-security-and-performance-and-guard-both-with-budgets.md)). A file that must hold a pinned version of its own gets it from the reader when it is built, or is checked against it in CI.
- **The core's tests run on the pinned Node** (`scripts/pinned-node.js`), whichever Node starts them: `npm test`, `npm run gate`, `npm run acceptance`, `npm run repeat`, `npm run server` and the release's `scripts/images.js` each take it before anything else, and `node scripts/pinned-node.js <command>` runs any other command on it, hands it each signal that would end the run, and ends as it ends.
  - *Which:* the first there is of the one on the PATH, where it is the pin's version and no updater's; one a version manager has installed, nvm, fnm, Volta, asdf or mise; and one in Konzilo's own folder, outside any clone, `~/.konzilo/node/` unless `KONZILO_NODE_FOLDER` names another.
  - *Where there is none,* the command fetches it once into that folder from Node's makers, `nodejs.org`, for macOS and Linux on arm64 and x64, and checks the archive against its SHA-256 in `versions.env` before anything of it is unpacked. It is made in a folder of the fetch's own and put in place by one rename, so that two commands at once disturb neither, and a fetch cut short leaves nothing that passes for a Node. A wrong checksum stops the command.
  - *Everything the command starts takes the same,* npm among them: the Node that started the command hands it over, in the same process, and the pinned one stands first on the run's PATH. A command within a run takes the run's and looks for none.
  - *The first line of a run* says which Node it runs on and where from, and the gate record keeps it for each gate and each run of a file alone.
  - *Without a network* and with none installed, the run goes on with the Node that started it, says so, and the machine check warns as it does of any updater's ([ADR 0101](0101-keep-a-report-of-each-gates-machine-and-of-each-failed-site-outside-the-clone-before-the-site-is-removed.md)).
  - *`KONZILO_NODE`* names another Node, by its path or by a name on the PATH, for whoever wants to try the tests on one, and the run says so; nothing is then fetched. A gate still refuses one of another major than the pin.
  - Nothing else of the computer changes: not its PATH, its version manager, its Homebrew or its own Node.
- **The key the core's images are signed by** is kept outside every repository by the core's maintainers, and its public half is in the repository, `compose/image-signing-key.pub`, trusted as a checksum is.
- **An image pulled by Compose names its registry,** and a comment beside its digest in `versions.env` says which registry and tag the digest is read from, so that a raise reads it from the same place. Forgejo's is `data.forgejo.org`, Forgejo's own, which serves the image `codeberg.org` does by the same digest.
- **What npm reads only in `package.json` and its lock is pinned there,** Sätteri, sharp and the rest.
- **Every download is checked** against a checksum kept in the repository, recorded when its version was pinned. A test fails when a pin is raised without one.

## Why

- One file means one place to raise a version.
- `KEY=value` lines read in any shell, in Python and in Node without a parser to install.
- The file is never sourced, so a value cannot run code.
- A Node an updater owns is replaced while a run goes on: its library changes its name some steps before it is rebuilt, and every Node started meanwhile stops with exit 134; or its folder goes, which `process.execPath` names, and everything the run starts from then on fails. A gate of two hours is then lost to the machine, and each new version ends every kept pass ([ADR 0102](0102-keep-an-acceptance-files-pass-while-nothing-it-runs-on-has-changed-and-hold-an-unexplained-red-open.md)).
- A Node that comes with the repository is the same for whoever runs the tests, with nothing to set up and nothing to remember before a run.
- A key or checksum kept in the repository is trusted because a reviewed commit says so, not because a download on the day said so.

## Considered and rejected

- **Pulling Forgejo from `codeberg.org`.** Its registry refused the pinned tag and digest alike, "under load", through a whole evening, so that a machine without the image could not bring a site up.
- **Downloading checksums when something is installed.** A compromised download site would vouch for itself.
- **Asking whoever starts a run to put the pin on the PATH** (2026-12-21). It is forgotten, and a computer where nobody has set up a version manager has none to put there.
- **Holding Homebrew's Node back, by its pin or its schedule** (2026-12-21). It is a setting of one computer, and another's tests would run as before.
- **Node as a package of npm's** (2026-12-21). `npm ci` in each clone would fetch it again, and the command that runs `npm ci` needs it first.
- **The checksum read from the makers' `SHASUMS256.txt` as the archive is fetched** (2026-12-21). The site that serves the archive would vouch for it.
- **Going on with another Node where the checksum is wrong** (2026-12-21). A pin raised with the wrong checksum, or an archive changed on its way, would pass in silence at every run.

## What practice has shown

- Homebrew rebuilt or raised its Node 21 times in the eleven weeks to 2026-12-20. Twice in that December it replaced it under a run, once by each of the two ways above; the second failed 40 acceptance files in one gate.
- The archive for macOS on arm64 is 58 MB, and 223 MB unpacked. On the Mac the first run fetched it, checked it and was under way in about ten seconds; from then on the choice takes a few tenths of a second.
- A run started by `npm test` goes on to its end, npm's own among it, where both the Node and the npm that started it are removed under it.
- `npm pack` on Homebrew's Node and on the makers' gives the same files, compressed to different bytes, since each is built with another zlib. A release compares its package's SHA-256 with the one the server test made, so both are packed on the pinned Node.
