# ADR 0005: Build every container for security and performance, and guard both with budgets

**Date:** 2026-11-02, amended 2026-11-12, 2026-11-25, 2026-12-05 and 2026-12-17 · **Status:** Accepted, settled by Thomas on 2026-11-02: since Docker runs everything, build it right from the first day. The details are technical choices; Thomas may veto. Settled on 2026-11-12, as a technical choice Thomas may veto: the separation below is Compose's, and an arrangement that runs the programs together gives up their own networks, read-only file systems and limits, and says so where it does. Settled on 2026-12-05, when data sources were first run, as technical choices Thomas may veto: `sources` gets 1 GB of memory, as much as installing the site's dependencies takes, and its own network, with a way out, which no other container shares, so that a site's module reaches nothing of the site's by its network, whatever it calls; the folder it shares with `editors` is a volume kept in memory, so that a source's settings are written to no disk. Settled by Thomas on 2026-12-09, for a site on a server, and built on 2026-12-17: the data sources' network has no way out of its own there, and its one way out lets public addresses through alone; the container that is that way out, `sources-proxy`, gets 128 MB of memory and 64 processes, as a technical choice Thomas may veto, and a quarter of a processor beside them ([ADR 0087](0087-run-a-sites-own-data-sources-in-a-container-of-their-own-and-write-what-each-gives-through-the-intake.md)). Settled on 2026-12-17, when a release first carried the core's images, as technical choices Thomas may veto: an image per role, the service's holding Node and the service's code alone; signed by a key the core's maintainers keep, with cosign and no transparency log; listed by syft and scanned by grype, the release stopped on a known vulnerability rated critical or high for which a fix is available unless the maintainers accept it, for a time and a reason, where the fix waits on a program's makers; each image taking its distribution's updates as it is built; and a ceiling on the processor for every container, of a server with two processors, with what works in the background weighing an eighth of the rest while the processors are busy. Settled on 2026-12-17 too, as technical choices Thomas may veto: Caddy, Git LFS, restic and rclone built from their makers' tags by a Go `versions.env` pins, with the modules their tags require, but for those `versions.env` raises to the first version with a fix their makers have not released; Typesense's and the web server's images each one step on its makers' image, rather than copied onto nothing; and the backup's image with no shell and no Perl. Settled on 2026-12-17 too, when the budgets were first measured, as technical choices Thomas may veto: an image's size as the bytes of its layers as a registry holds them, compressed, for `linux/amd64`, Forgejo's image held to a budget beside the core's five; `compose/budgets.json` as the one place of the budgets, which the gate and the server test read and a test holds this record to; the four measures of a site as *Budgets* defines them, the save's asked from the test's machine and the others on the server, the first byte last, with the site left alone, since the work a save leaves behind moved it threefold; one server type for every measured run, Hetzner's `ccx13`, two dedicated processors and 8 GB, the smallest server every ceiling is a share of, since on shared processors one server of a type took half again as long as another over the same site the same day, a run waiting half an hour for room rather than taking another type; budgets of their own for the demo content beside those at 1,000 articles, so that a run between releases holds the demo content to limits it can break; each budget its measure with room for what varies from run to run, as *Budgets* says; and the 1,000 articles fiction made by code from the demo content's words, each with a picture of its own, 1280 by 800 pixels, the site template's display width, as a WebP of about 5 kB.

## Decision

| Container | Holds | Runs | Network |
|---|---|---|---|
| `forgejo` | The vendor's rootless image at a pinned digest: accounts, repositories | Always, or started on demand later | Reached by the web server and the builder |
| `visitors` | The service's code alone | Up, and works when a request comes | Reached by the web server; reaches only the mail adapter |
| `editors` | The service's code; a read credential for the source repository | Up, and works while someone edits | Reached by the web server; reaches Forgejo |
| `builder` | The intake, Astro, Git, sharp; a credential that reads the source and writes the content repository, and one that can only read who is who | Up and asleep, with one build at a time, in Compose (ADR 0002); one build, then gone, where the hosting layer starts it | Shares the web server's network and has no port; hears of a build through a file. Later: reaches Forgejo through the proxy only, so a dependency's code cannot call out |
| `preview` | The gate, Astro's dev server, the site's code, the preview's files, a credential that can only read the source | Up and asleep, with the dev server only while someone edits, under a cap | Shares the web server's network, so that nothing else reaches it |
| `sources` | The site's code, a copy of its own; the settings of the source it runs, for that run alone; no credential | Up, and runs one data source at a time, as `editors` hands each in, each in a process of its own under a time limit; where the site declares no source, it only waits | A network of its own, with nothing else of the site's on it; the `fetch` the core hands a module reaches public addresses alone, unless a setting names the host. On a local copy the network has a way out, and what the module reaches by `node:net` or `node:http` is whatever it reaches; on a server it has none, and its one way out is `sources-proxy`, which holds every way out to public addresses too. Shares with `editors` a folder kept in memory, and reads the site's folder, which on a local copy holds `local-secrets/` |
| `sources-proxy`, on a server | The core's proxy, in the builder's image; no credential, nothing mounted | Up, and passes on what a run asks of a public address, unless a setting names the host | On the data sources' network, its one way out, and on a network of its own with a way out, which nothing else is on |
| `backup` | The core's code, Git, restic and rclone; the backup's key, each destination's access and the SSH key that reaches an SFTP destination, which no other container holds; what an archive takes, read as each volume holds it ([ADR 0099](0099-back-up-a-site-from-within-its-project-to-restic-destinations-at-a-levels-times-and-make-every-later-purge-again-at-a-restore.md)) | Up and asleep, waking at each destination's times; holds the builds and, for the seconds it copies, every save | A network of its own, with a way out and nothing else on it, which nothing reaches; no Docker socket |
| Web server | Caddy built from its makers' tag, without a file capability: static pages | Always; one per server in hosting | The only one with public ports |
| Typesense | The vendor's image, with a folder for its data that a user other than root owns: published text alone, with a key per site | Always; one per server in hosting | Its own network |

**An image per role, where the roles need different things.** A release builds five, for `linux/amd64` and `linux/arm64` under one index digest, from base images pinned by digest in `versions.env` ([ADR 0012](0012-pin-the-platform-versions-in-one-file.md)), and Compose builds the same from a checkout ([ADR 0011](0011-pin-a-versioned-core-in-each-site-repository.md)). Four are built in stages, each of which keeps what only builds the image out of it: the web server's the editor's build, and Go with Caddy's source and modules; the builder's Go with Git LFS's, and npm's cache; the service's npm and the core's sources; and the backup's Go with restic's and rclone's, and npm. Typesense's is one step on its makers' image, since it builds nothing a stage could keep out. What a last step on a makers' image replaces or removes, such as the packages Typesense's updates replace or Caddy's makers' build, stays in that image's layers below, which no container sees and a server keeps from one release to the next:

| Image | Runs | Holds |
|---|---|---|
| `konzilo-web` | The web server | Caddy, built from its makers' tag, without a file capability, the editor's static files, and the shell and `wget` its health check needs; no package manager |
| `konzilo-service` | `editors` and `visitors` | Node and the service's code alone: the files its program loads and the packages they import, and the distribution's libraries Node runs on, each with its record; no shell, no package manager |
| `konzilo-builder` | The seed, `builder`, `preview`, `sources`, `purge`, `accounts`, and on a server the data sources' proxy and the settings' checker, and `code` | Node, Git, Git LFS, built from its makers' tag, and the core; npm, which installs a site's dependencies, and no other package manager, Perl's CPAN neither |
| `konzilo-typesense` | Typesense | The vendor's image, with a folder for its data that a user other than root owns; no package manager |
| `konzilo-backup` | `backup`, and the export's container of its own | Node, Git, OpenSSH's client and the core, with restic and rclone, built from their makers' tags ([ADR 0099](0099-back-up-a-site-from-within-its-project-to-restic-destinations-at-a-levels-times-and-make-every-later-purge-again-at-a-restore.md)); no shell and no Perl, since Node runs each program by its path; the core's dependencies installed in a stage of their own, so no package manager |

Forgejo and a local copy's mailbox run from their makers' images by digest. Each image the release builds takes its distribution's updates as it is built, and then its package manager goes, but npm in the builder; the record of its packages stays, so that its list of contents names them. Caddy, Git LFS, restic and rclone are built from their makers' tags, as Go's module proxy serves them, each module checked against Go's checksum database, by the Go `versions.env` pins, with the build tags and the version of their makers' releases, so that their standard library has the fixes made since the Go their makers built with; the distribution's Git LFS is built with a Go long out of support. Each is built as what a module of the build's own requires, Caddy with its makers' own program, so that it names its own version to the scan, and the modules its tag requires stay as its makers chose them, but where one has a known vulnerability whose fix the makers have not released: `versions.env` raises that module to the first version with the fix, and a build whose tag requires more stops, until the raise goes.

**Signed, listed and scanned at each release** (`docs/agents/release.md`). Each image is signed, its index and each platform's image, by a key the core's maintainers keep outside every repository, whose public half is `compose/image-signing-key.pub`, as checksums are kept (ADR 0012), with cosign and no transparency log, so that checking a signature needs the registry and that key alone. Syft lists each platform's contents, as SPDX, which the same key attests beside the image. Grype scans each list, and the release stops on a known vulnerability rated critical or high for which a fix is available, unless `compose/accepted-vulnerabilities.json` names that one in that package's version in that image, with why and a day after which it stops the release again; an acceptance that meets nothing stops it too, until it is removed. An acceptance is for a fix that waits on a program's makers, such as npm's own `tar`, which npm holds inside itself, and never for one a raise of a pin would bring. The scan stops a release too on an acceptance whose day is more than six weeks after the release's, and on a list of contents that names its image's distribution and none of its packages, since the records of the distribution's packages are what a scan reads, and a scan of such a list would find nothing. Nothing of a release is in the registry before its scan passes, and nothing there bears the version's tag before it is signed, so that a release the scan stops leaves no tag anywhere: each image is built into a registry of the release's own on the maintainer's machine, since Docker's own builder pushes by a tag alone, listed and scanned there, then copied into the registry by its digest alone, signed and attested, and only then tagged. The release's two files, its package and its Compose files, are signed by the same key, the bundle of each signature attached beside its file, and `new-site --release` checks both before it reads them. A server checks the signatures of the images its site names, and the attested list of each platform's contents, before it starts them.

**A share of the processor.** Each service states `cpus` and `cpu_shares` beside `mem_limit` and `pids_limit`. `cpus` is a ceiling, and reserves nothing: a share of the smallest server, two processors, since Docker refuses to start a container given more than the machine has: what builds, `builder`, one and a half; the web server, Forgejo, Typesense, `editors`, `preview`, `sources`, the seed, `purge` and `backup` one; `visitors` a half; and the small programs, the data sources' proxy among them, a quarter. `cpu_shares` is the weight by which Docker shares the processors while they are busy: what works in the background, `builder`, `preview`, `sources` and its proxy, `purge` and `backup`, weighs 128, and every other container Docker's default, 1024, so that under contention the web server, `visitors`, Forgejo, which editors wait on, Typesense and `editors` each get about eight times the time of each of those. `tests/compose.test.js` holds every service of `compose.yaml` and the server overlay to the four.

**The separation is Compose's.** The table is how Compose arranges the programs, and it holds wherever Compose runs them. The programs take their peers and their own folders as settings ([ADR 0002](0002-let-the-core-know-one-site-and-run-it-everywhere-with-docker-compose.md)), so a hosting layer or a site may arrange them otherwise. One that runs several programs in one container, or outside containers, gives up their own networks, `visitors`' and Typesense's with no way out among them and that of `sources` with nothing else of the site's on it, their read-only file systems and their limits, and says so where it does. It holds the service's roles to the loopback by `KONZILO_LISTEN`, and Forgejo and Typesense by their own settings, where something else shares its host.

**Security, on all of them:**

- A non-root user, a read-only file system with temporary space in memory, every capability dropped, `no-new-privileges`, Docker's default seccomp profile, and limits on memory, CPU and processes.
- Built in stages, where a stage keeps something out, with no compiler, package manager or shell in what runs, where the role allows it. The base image is chosen by measuring, with `builder` as the one that may need more.
- Images pinned by digest, signed, with a list of contents, and scanned at each release, which stops on a known vulnerability rated critical or high for which a fix is available, and in CI once CI is on.
- Secrets as files in the container, never in the environment. No container gets Docker's socket.
- On a server, Docker runs with **user namespaces**, with a firewall and unattended updates, as the line that installs a site sets them ([ADR 0002](0002-let-the-core-know-one-site-and-run-it-everywhere-with-docker-compose.md)): `userns-remap`, a firewall of chains of its own that `INPUT` and `DOCKER-USER` jump to, letting in SSH, 80 and 443 alone, and Ubuntu's unattended security updates.
- A rebuild whenever a base image has a security fix, through the update flow, for everyone running Konzilo; each build takes the distribution's updates published by then.

**Performance:**

- A visitor's request meets only the web server and static files, compressed ahead of time, with no Node in the way.
- Volumes on local disk for what changes. Astro's cache and dependencies in layers and volumes, so that a build starts fast.
- On a Mac, `node_modules` in a volume and not shared with the host.
- Ports published so that Docker's network adds as little as it can. Measured, not assumed.

**Budgets, each failing the run that breaks it,** naming the budget, the measure and the limit: each image's size, the start, the idle memory per customer, the time from a save to the public page, and the time to the first byte of a page. "Best possible" is a direction, not a state: the numbers make it checkable. Each is set by measuring, with room for what varies from one run to the next, and a budget met with room is lowered by a person, never raised to let a change through. `compose/budgets.json` holds them, which the checks read, and the tables below say them, `tests/budgets.test.js` holding the two to each other. CI is off until the first usable version, and `npm run gate` stands in for it.

- **An image's size** is the bytes of its layers as a registry holds them, compressed, which a server downloads, for `linux/amd64`, in megabytes of a million bytes, as a registry shows them. The gate measures each image a site on a server runs, the core's five, built as a release builds them that day, and Forgejo's at the digest `versions.env` pins, each from the manifest `docker save` writes, so that a machine of another platform reads it as one of that platform does (`acceptance/image-sizes.test.js`). The budget of each is its size that day and about a twentieth more, rounded up to a whole megabyte.
- **The rest the server test measures** (`server/budgets.test.js`), on a site the install line installs from a release of the checkout. It measures on Hetzner's `ccx13`, two dedicated processors and 8 GB: the smallest server every ceiling is a share of, with processors of its own, since a neighbour's work moves what a shared processor measures. Every measured run takes that one type, since a budget holds for the machine it was set on: where no location has room for it, the test waits and asks again, half an hour at most, and then fails, and never measures on another type. The site holds the demo content, as a local copy's seed gives it, and at a release 1,000 articles more (`docs/agents/release.md`), each with an image of its own; each content has budgets of its own. The start, the save and the first byte each have their measure and half again, since one server of a type is never quite as fast as the next, and the idle memory its measure and a quarter, each rounded up to two significant figures.
  - *The start*: from every container of the site stopped, as after the server restarts, until `docker compose up --wait` has every one up and the public host's start page answers, on the server; the median of three.
  - *The idle memory*: what the site's containers hold together, as `docker stats` says it, a minute after the last start with nothing asked of them; the median of three, ten seconds apart.
  - *The save to the public page*: from the save of an article, a commit by Forgejo's API, as the editor saves one, until its page on the public host shows it, asked from the test's machine; the median of three.
  - *The first byte of a page*: the time to the first byte of that article's page over a new HTTPS connection, on the server, once the idle memory is measured, with nothing else asked of it; the median of 21.

**The images' size budgets, set on 2026-12-17**

| Image | Size |
|---|---:|
| `konzilo-web` | 58 MB |
| `konzilo-builder` | 162 MB |
| `konzilo-typesense` | 414 MB |
| `konzilo-service` | 74 MB |
| `konzilo-backup` | 193 MB |
| `forgejo` | 85 MB |

For `linux/amd64`, compressed; `forgejo` is Forgejo's own image.

**The budgets of a site on a server, set on 2026-12-17**

| Budget | With the demo content | With 1,000 articles more |
|---|---:|---:|
| Start | 19 s | 45 s |
| Idle memory | 570 MiB | 840 MiB |
| Save to the public page | 11 s | 120 s |
| First byte of a page | 7.4 ms | 13 ms |

On Hetzner's `ccx13`. What each was set from is under *What practice has shown*.

## Why

Numbers make security and performance checkable, and keep them from eroding one change at a time.

## Considered and rejected

- **Google's distroless image for the service.** It held the distribution's libraries at older versions than Debian had published fixes for, and has no package manager to take them by, so the service's image unpacks the same few packages itself, at their newest.
- **Signing keylessly, or into Sigstore's transparency log.** Keyless signing needs an identity from CI, which is off until the first usable version; and a check that needs Sigstore's services online would hold every server to a service that is neither the site's nor its owner's (ADR 0003).
- **A release that stops on whatever has a fix, with no acceptance.** npm holds `tar` at a major version whose advisories are fixed only in the next, and a distribution may publish a fix for one platform before the other; no release could pass until they release, so an acceptance names each such one, for a time and a reason, and stops the release again when the time is out.
- **Rootless Docker.** Its default driver loses the client's address, so the jail against guessing cannot work; its alternative driver is five times slower.
- **Caddy's vendor image as it is, with every capability dropped.** It does not start: `exec /usr/bin/caddy: operation not permitted`, because of a file capability on the binary. Keeping `NET_BIND_SERVICE` was weighed; an own image whose Caddy has no file capability runs as UID 1000 with everything dropped and binds port 80.
- **A builder of BuildKit's own, in a container, which pushes an image by its digest alone.** Docker's own builder cannot, but its cache is the one the release and the server test build from; a builder of its own keeps a cache of its own, so that each run would build every image anew for both platforms, one of them under emulation. The release's own registry holds the build instead, for the minutes of its list and scan.
- **Accepting what a module a program's tag requires carries, until its makers release.** A raise of the module clears it now, at the cost of running the program with a module its makers have not released it with, which their next release takes; the raise is the first version with the fix, so that it changes as little as it can.
- **Copying the other images onto nothing in a last stage, as the service's is.** It would keep out of every layer what a last step replaces or removes, such as the second copy of its program that Typesense's makers' image holds and Caddy's makers' build; but each release would then be pulled whole, rather than the layers its updates change, and the builder and the backup would no longer share Node's.

## What practice has shown

- **User namespaces on Docker 29** (2026-12-17, Ubuntu 26.04): with `userns-remap`, Docker keeps its images by overlay2 under `/var/lib/docker/100000.100000`, not in containerd's image store, which it uses otherwise; every image of the core runs with its hardening, a container's uid 1000 as the server's 101000, which reads a secret only where that user owns it. A container in the server's own network, `--network host`, as the check of the images' signatures runs, needs `--userns host` beside it. A published port is reached through `DOCKER-USER`, where a rule that matches the original port, `--ctorigdstport`, lets 80 and 443 in and drops the rest, while the containers' own traffic and a container's request to the server's public address pass.
- **The first scan of the core's images** (2026-12-17) found, beside what the distribution's updates fixed: in Node 26.13.1's binary, four high, fixed in 26.15.0, which the core now pins; in Debian's Git LFS 3.3.0, built with Go 1.19, 53, of which its makers' release 3.8.1 leaves 11; in npm's own `tar`, 22, fixed only in `tar` 8, which npm has not taken; in Caddy 2.11.9's binary, eight, in the Go and the modules it was built with; and in Alpine's busybox on ARM, whose fix Alpine had published for x86 alone. The service's and Typesense's images had none. The accepted ones are in `compose/accepted-vulnerabilities.json`.
- **Caddy, Git LFS, restic and rclone built from their tags by Go 1.27.5** (2026-12-17), with `golang.org/x/net` raised to 0.64.0 and, in Caddy and Git LFS, `github.com/klauspost/compress` to 1.20.2, leave none of the four high in Go 1.27.3's and Go 1.27.4's standard library that their makers' builds had, nor the findings in those modules and in `golang.org/x/crypto` and `golang.org/x/text`, which the raise of `x/net` raises with it. Before restic and rclone were built so, copied from their makers' images, the scan stopped the release on theirs, which no acceptance covered.

| Mode | Server | 200 MB download | Median request | Client's address | Ban |
|---|---|---:|---:|---|---|
| Docker as usual | cx33 | 587 MB/s | 13 ms | Kept | `DOCKER-USER` |
| User namespaces | cx23 | 326 MB/s | 11 ms | Kept | `DOCKER-USER` |
| Rootless, default driver | cx23 | 248 MB/s | 14 ms | Lost (`172.18.0.1`) | The jail cannot work |
| Rootless, slirp4netns | cx23 | 48 MB/s | 12 ms | Kept | `INPUT` |

The first row is another server type, so it is no fair baseline. Under user namespaces all images run with their hardening, as host UIDs 100000 and 101000.

- **`builder` cannot reach Forgejo alone while LFS is in use.** The LFS batch answer points at `ROOT_URL` even when Forgejo is asked internally, and no setting changes it. With only Forgejo on its internal network the build failed at `dial tcp: lookup git…`. With the proxy also on that network, under Forgejo's public name as a network alias, the build ran in 15.9 s with no way out (`example.com` unreachable).
- `tmpfs` is `noexec`, so Git hooks do not run there, and pushes need an explicit `git lfs push`.

**First numbers for the budgets:**

| Budget | First number |
|---|---|
| Image size | Forgejo 282 MB, Caddy 93 MB, a builder not yet slimmed 1.01 GB |
| Start | Forgejo about 1 s, preview 10–13 s |
| Idle memory | Forgejo 99 MB with 20 articles, 147–170 MB with 1,000; the webhook service 10–13 MB; Caddy 21 MB, shared |
| Save to public page | About 21 s at 1,000 articles on 4 vCPU |
| First byte of a page | 7–9 ms on the server, 120–200 ms from Sweden over a new connection |
| Build memory | 1.9 GiB warm and 2.45 GiB cold at 1,000 articles |
| Disk at 1,000 articles | LFS 608 MB, content history 746 MB, Astro's cache 543 MB, each release 553 MB |
| First build | 14.4 min: 10 min for 1,000 masters one at a time (it could run in parallel), 3.8 min for Astro |

**Where they stand after image versions** (2026-11-25), reckoned from what [ADR 0022](0022-make-each-images-master-from-its-original-and-write-images-and-galleries-in-markdown.md) measured, not measured again at 1,000 articles: each image is served in a few fixed widths, which made a release's images 1.64 times the bytes on photographs, and a first build some 60 ms longer an image on a 12-core Mac. A release at 1,000 articles, each with a photograph, so holds at most about 900 MB, were every byte of its 553 MB an image's, and less, since its pages and drawings grow little, and the disk's budget has to allow that for each release kept. The first build makes the versions of 1,000 images, about a minute on that Mac and a few on 4 vCPU, so about 16 to 18 minutes in all; a later build takes them from Astro's cache and makes only a new image's, so the save to a public page stays about 21 s. Both were measured again at 1,000 articles on 2026-12-17, below.

**The budgets measured** (2026-12-17), by `server/budgets.test.js` on a site the install line installed from a release of the core, with Let's Encrypt's staging CA, its source given the demo content, and then 1,000 articles more, in one commit each: fiction made by code from the demo content's words, each article with a headline, a standfirst, an author, a category, one or two topics and five paragraphs, and an image of its own, a picture of a sky, a sun and two hills, 1280 by 800 pixels, the site template's display width, as a WebP at quality 75, of about 5 kB, 5 MB in all. The budgets of a site on a server are set from these, and the images' from their sizes that day: `konzilo-web` 55.2 MB, `konzilo-builder` 154.3 MB, `konzilo-typesense` 394.0 MB, `konzilo-service` 70.2 MB, `konzilo-backup` 183.5 MB and `forgejo` 80.1 MB.

**Measured on Hetzner's `ccx13` at `fsn1`, 2026-12-17**

| Measure | With the demo content | With 1,000 articles more |
|---|---:|---:|
| Start | 12.4 s | 29.4 s |
| Idle memory | 452 MiB | 670 MiB |
| Save to the public page | 7.2 s | 76.7 s |
| First byte of a page | 4.9 ms | 8.6 ms |
| First build, from the push until its pages were public | 0.3 min | 5.9 min |
| A release on the disk | 2 MiB | 62 MiB |

Each the median its measure takes. Of the idle memory, the live preview's container held 62 and 232 MiB, Forgejo's 104 and 106 MiB.

The same day, two servers of Hetzner's `cpx32`, four shared processors and 8 GB, measured the same site with the demo content at a start of 25.7 and 15.7 s, a save of 14.0 and 8.6 s and a first byte of 11.6 and 7.1 ms: one server took half again as long as the other, which is why the budgets are measured on processors of a server's own. On `ccx13` the three starts of a run each took 12.4 s. Against the first numbers: the save to the public page at 1,000 articles took 76.7 s rather than about 21, on two processors rather than four, with the builder held to one and a half; the first build 5.9 minutes rather than 14.4, and a release 62 MiB rather than 553 MB, the images being drawings of a few kilobytes rather than photographs.

Not measured: several customers building at once.
