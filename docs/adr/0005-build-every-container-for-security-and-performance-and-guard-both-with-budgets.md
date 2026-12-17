# ADR 0005: Build every container for security and performance, and guard both with budgets

**Date:** 2026-11-02, amended 2026-11-12, 2026-11-25, 2026-12-05 and 2026-12-17 · **Status:** Accepted, settled by Thomas on 2026-11-02: since Docker runs everything, build it right from the first day. The details are technical choices; Thomas may veto. Settled on 2026-11-12, as a technical choice Thomas may veto: the separation below is Compose's, and an arrangement that runs the programs together gives up their own networks, read-only file systems and limits, and says so where it does. Settled on 2026-12-05, when data sources were first run, as technical choices Thomas may veto: `sources` gets 1 GB of memory, as much as installing the site's dependencies takes, and its own network, with a way out, which no other container shares, so that a site's module reaches nothing of the site's by its network, whatever it calls; the folder it shares with `editors` is a volume kept in memory, so that a source's settings are written to no disk. Settled by Thomas on 2026-12-09, for a site on a server, and built on 2026-12-17: the data sources' network has no way out of its own there, and its one way out lets public addresses through alone; the container that is that way out, `sources-proxy`, gets 128 MB of memory and 64 processes, as a technical choice Thomas may veto, and a quarter of a processor beside them ([ADR 0087](0087-run-a-sites-own-data-sources-in-a-container-of-their-own-and-write-what-each-gives-through-the-intake.md)). Settled on 2026-12-17, when a release first carried the core's images, as technical choices Thomas may veto: an image per role, the service's holding Node and the service's code alone; signed by a key the core's maintainers keep, with cosign and no transparency log; listed by syft and scanned by grype, the release stopped on a known vulnerability rated critical or high for which a fix is available unless the maintainers accept it, for a time and a reason, where the fix waits on a program's makers; each image taking its distribution's updates as it is built; and a share of the processor for every container, of a server with two processors.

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
| Web server | Caddy at a pinned digest, without its file capability: static pages | Always; one per server in hosting | The only one with public ports |
| Typesense | The vendor's image, with a folder for its data that a user other than root owns: published text alone, with a key per site | Always; one per server in hosting | Its own network |

**An image per role, where the roles need different things.** A release builds five, each in stages, for `linux/amd64` and `linux/arm64` under one index digest, from base images pinned by digest in `versions.env` ([ADR 0012](0012-pin-the-platform-versions-in-one-file.md)), and Compose builds the same from a checkout ([ADR 0011](0011-pin-a-versioned-core-in-each-site-repository.md)):

| Image | Runs | Holds |
|---|---|---|
| `konzilo-web` | The web server | Caddy without its file capability, the editor's static files, and the shell and `wget` its health check needs; no package manager |
| `konzilo-service` | `editors` and `visitors` | Node and the service's code alone: the files its program loads and the packages they import, and the distribution's libraries Node runs on, each with its record; no shell, no package manager |
| `konzilo-builder` | The seed, `builder`, `preview`, `sources`, `purge`, `accounts`, and on a server the data sources' proxy and the settings' checker, and `code` | Node, Git, Git LFS and the core; npm, which installs a site's dependencies, and no other package manager |
| `konzilo-typesense` | Typesense | The vendor's image, with a folder for its data that a user other than root owns; no package manager |
| `konzilo-backup` | `backup`, and the export's container of its own | Node, Git, OpenSSH's client and the core, with restic and rclone copied from their makers' images by digest ([ADR 0099](0099-back-up-a-site-from-within-its-project-to-restic-destinations-at-a-levels-times-and-make-every-later-purge-again-at-a-restore.md)); the core's dependencies installed in a stage of their own, so no package manager |

Forgejo and a local copy's mailbox run from their makers' images by digest. Each image the release builds takes its distribution's updates as it is built, and then its package manager goes, but npm in the builder; the record of its packages stays, so that its list of contents names them. Git LFS is its makers' release, checked against a sum in `versions.env`, since the distribution's is built with a Go long out of support.

**Signed, listed and scanned at each release** (`docs/agents/release.md`). Each image is signed, its index and each platform's image, by a key the core's maintainers keep outside every repository, whose public half is `compose/image-signing-key.pub`, as checksums are kept (ADR 0012), with cosign and no transparency log, so that checking a signature needs the registry and that key alone. Syft lists each platform's contents, as SPDX, which the same key attests beside the image. Grype scans each list, and the release stops on a known vulnerability rated critical or high for which a fix is available, unless `compose/accepted-vulnerabilities.json` names that one in that package's version in that image, with why and a day after which it stops the release again; an acceptance that meets nothing stops it too, until it is removed. An acceptance is for a fix that waits on a program's makers, such as Caddy's own build or npm's own `tar`, and never for one a raise of a pin would bring. The scan stops a release too on an acceptance whose day is more than six weeks after the release's, and on a list of contents that names its image's distribution and none of its packages, since the records of the distribution's packages are what a scan reads, and a scan of such a list would find nothing. Nothing of a release is in the registry before its scan passes, and nothing there bears the version's tag before it is signed, so that a release the scan stops leaves no tag anywhere: each image is built into a registry of the release's own on the maintainer's machine, since Docker's own builder pushes by a tag alone, listed and scanned there, then copied into the registry by its digest alone, signed and attested, and only then tagged. The release's two files, its package and its Compose files, are signed by the same key, the bundle of each signature attached beside its file, and `new-site --release` checks both before it reads them. A server checks the signatures of the images its site names, and the attested list of each platform's contents, before it starts them.

**A share of the processor.** Each service states `cpus` beside `mem_limit` and `pids_limit`, a share of the smallest server, two processors, since Docker refuses to start a container given more than the machine has: what builds, `builder`, one and a half, so that the web server always has the rest; the web server, Forgejo, Typesense, `editors`, `preview`, `sources`, the seed and `purge` one; `visitors` a half; and the small programs, the data sources' proxy among them, a quarter. `tests/compose.test.js` holds every service of `compose.yaml` and the server overlay to the three.

**The separation is Compose's.** The table is how Compose arranges the programs, and it holds wherever Compose runs them. The programs take their peers and their own folders as settings ([ADR 0002](0002-let-the-core-know-one-site-and-run-it-everywhere-with-docker-compose.md)), so a hosting layer or a site may arrange them otherwise. One that runs several programs in one container, or outside containers, gives up their own networks, `visitors`' and Typesense's with no way out among them and that of `sources` with nothing else of the site's on it, their read-only file systems and their limits, and says so where it does. It holds the service's roles to the loopback by `KONZILO_LISTEN`, and Forgejo and Typesense by their own settings, where something else shares its host.

**Security, on all of them:**

- A non-root user, a read-only file system with temporary space in memory, every capability dropped, `no-new-privileges`, Docker's default seccomp profile, and limits on memory, CPU and processes.
- Built in several stages, with no compiler, package manager or shell in what runs, where the role allows it. The base image is chosen by measuring, with `builder` as the one that may need more.
- Images pinned by digest, signed, with a list of contents, and scanned at each release, which stops on a known vulnerability rated critical or high for which a fix is available, and in CI once CI is on.
- Secrets as files in the container, never in the environment. No container gets Docker's socket.
- On a server, Docker runs with **user namespaces**, with a firewall and unattended updates, as the line that installs a site sets them ([ADR 0002](0002-let-the-core-know-one-site-and-run-it-everywhere-with-docker-compose.md)): `userns-remap`, a firewall of chains of its own that `INPUT` and `DOCKER-USER` jump to, letting in SSH, 80 and 443 alone, and Ubuntu's unattended security updates.
- A rebuild whenever a base image has a security fix, through the update flow, for everyone running Konzilo; each build takes the distribution's updates published by then.

**Performance:**

- A visitor's request meets only the web server and static files, compressed ahead of time, with no Node in the way.
- Volumes on local disk for what changes. Astro's cache and dependencies in layers and volumes, so that a build starts fast.
- On a Mac, `node_modules` in a volume and not shared with the host.
- Ports published so that Docker's network adds as little as it can. Measured, not assumed.

**Budgets in CI, each failing the run when broken:** image size, start time, idle memory per customer, time from save to the public page, and time to first byte of a page. "Best possible" is a direction, not a state: the numbers make it checkable, and they are raised as they are met.

## Why

Numbers make security and performance checkable, and keep them from eroding one change at a time.

## Considered and rejected

- **Google's distroless image for the service.** It held the distribution's libraries at older versions than Debian had published fixes for, and has no package manager to take them by, so the service's image unpacks the same few packages itself, at their newest.
- **Signing keylessly, or into Sigstore's transparency log.** Keyless signing needs an identity from CI, which is off until the first usable version; and a check that needs Sigstore's services online would hold every server to a service that is neither the site's nor its owner's (ADR 0003).
- **A release that stops on whatever has a fix, with no acceptance.** Caddy's binary is built by its makers with the Go of its day, and npm holds `tar` at a major version whose advisories are fixed only in the next; no release could pass until they release, so an acceptance names each such one, for a time and a reason, and stops the release again when the time is out.

- **Rootless Docker.** Its default driver loses the client's address, so the jail against guessing cannot work; its alternative driver is five times slower.
- **Caddy's vendor image as it is, with every capability dropped.** It does not start: `exec /usr/bin/caddy: operation not permitted`, because of a file capability on the binary. Keeping `NET_BIND_SERVICE` was weighed; a one-line own image with `setcap -r` runs as UID 1000 with everything dropped and binds port 80.
- **A builder of BuildKit's own, in a container, which pushes an image by its digest alone.** Docker's own builder cannot, but its cache is the one the release and the server test build from; a builder of its own keeps a cache of its own, so that each run would build every image anew for both platforms, one of them under emulation. The release's own registry holds the build instead, for the minutes of its list and scan.

## What practice has shown

- **User namespaces on Docker 29** (2026-12-17, Ubuntu 26.04): with `userns-remap`, Docker keeps its images by overlay2 under `/var/lib/docker/100000.100000`, not in containerd's image store, which it uses otherwise; every image of the core runs with its hardening, a container's uid 1000 as the server's 101000, which reads a secret only where that user owns it. A container in the server's own network, `--network host`, as the check of the images' signatures runs, needs `--userns host` beside it. A published port is reached through `DOCKER-USER`, where a rule that matches the original port, `--ctorigdstport`, lets 80 and 443 in and drops the rest, while the containers' own traffic and a container's request to the server's public address pass.
- **The first scan of the core's images** (2026-12-17) found, beside what the distribution's updates fixed: in Node 26.13.1's binary, four high, fixed in 26.15.0, which the core now pins; in Debian's Git LFS 3.3.0, built with Go 1.19, 53, of which its makers' release 3.8.1 leaves 11; in npm's own `tar`, 22, fixed only in `tar` 8, which npm has not taken; in Caddy 2.11.9's binary, eight, in the Go and the modules it was built with; and in Alpine's busybox on ARM, whose fix Alpine had published for x86 alone. The service's and Typesense's images had none. The accepted ones are in `compose/accepted-vulnerabilities.json`.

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

**Where they stand after image versions** (2026-11-25), reckoned from what [ADR 0022](0022-make-each-images-master-from-its-original-and-write-images-and-galleries-in-markdown.md) measured, not measured again at 1,000 articles: each image is served in a few fixed widths, which made a release's images 1.64 times the bytes on photographs, and a first build some 60 ms longer an image on a 12-core Mac. A release at 1,000 articles, each with a photograph, so holds at most about 900 MB, were every byte of its 553 MB an image's, and less, since its pages and drawings grow little, and the disk's budget has to allow that for each release kept. The first build makes the versions of 1,000 images, about a minute on that Mac and a few on 4 vCPU, so about 16 to 18 minutes in all; a later build takes them from Astro's cache and makes only a new image's, so the save to a public page stays about 21 s. Both are to be measured again at 1,000 articles before the budgets are set.

Not measured: a build at 1,000 articles on 2 vCPU, where 20 articles took twice as long, or several customers building at once.
