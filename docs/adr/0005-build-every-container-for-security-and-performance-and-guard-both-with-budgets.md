# ADR 0005: Build every container for security and performance, and guard both with budgets

**Date:** 2026-11-02, amended 2026-11-12, 2026-11-25, 2026-12-05 and 2026-12-17 · **Status:** Accepted, settled by Thomas on 2026-11-02: since Docker runs everything, build it right from the first day. The details are technical choices; Thomas may veto. Settled on 2026-11-12, as a technical choice Thomas may veto: the separation below is Compose's, and an arrangement that runs the programs together gives up their own networks, read-only file systems and limits, and says so where it does. Settled on 2026-12-05, when data sources were first run, as technical choices Thomas may veto: `sources` gets 1 GB of memory, as much as installing the site's dependencies takes, and its own network, with a way out, which no other container shares, so that a site's module reaches nothing of the site's by its network, whatever it calls; the folder it shares with `editors` is a volume kept in memory, so that a source's settings are written to no disk. Settled by Thomas on 2026-12-09, for a site on a server, and built on 2026-12-17: the data sources' network has no way out of its own there, and its one way out lets public addresses through alone; the container that is that way out, `sources-proxy`, gets 128 MB of memory and 64 processes, as a technical choice Thomas may veto ([ADR 0087](0087-run-a-sites-own-data-sources-in-a-container-of-their-own-and-write-what-each-gives-through-the-intake.md)).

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

**The separation is Compose's.** The table is how Compose arranges the programs, and it holds wherever Compose runs them. The programs take their peers and their own folders as settings ([ADR 0002](0002-let-the-core-know-one-site-and-run-it-everywhere-with-docker-compose.md)), so a hosting layer or a site may arrange them otherwise. One that runs several programs in one container, or outside containers, gives up their own networks, `visitors`' and Typesense's with no way out among them and that of `sources` with nothing else of the site's on it, their read-only file systems and their limits, and says so where it does. It holds the service's roles to the loopback by `KONZILO_LISTEN`, and Forgejo and Typesense by their own settings, where something else shares its host.

**Security, on all of them:**

- A non-root user, a read-only file system with temporary space in memory, every capability dropped, `no-new-privileges`, Docker's default seccomp profile, and limits on memory, CPU and processes.
- Built in several stages, with no compiler, package manager or shell in what runs, where the role allows it. The base image is chosen by measuring, with `builder` as the one that may need more.
- Images pinned by digest, signed, with a list of contents, and scanned in CI, which fails on a known vulnerability above an agreed level.
- Secrets as files in the container, never in the environment. No container gets Docker's socket.
- On a server, Docker runs with **user namespaces**, with a firewall and unattended updates.
- A rebuild whenever a base image has a security fix, through the update flow, for everyone running Konzilo.

**Performance:**

- A visitor's request meets only the web server and static files, compressed ahead of time, with no Node in the way.
- Volumes on local disk for what changes. Astro's cache and dependencies in layers and volumes, so that a build starts fast.
- On a Mac, `node_modules` in a volume and not shared with the host.
- Ports published so that Docker's network adds as little as it can. Measured, not assumed.

**Budgets in CI, each failing the run when broken:** image size, start time, idle memory per customer, time from save to the public page, and time to first byte of a page. "Best possible" is a direction, not a state: the numbers make it checkable, and they are raised as they are met.

## Why

Numbers make security and performance checkable, and keep them from eroding one change at a time.

## Considered and rejected

- **Rootless Docker.** Its default driver loses the client's address, so the jail against guessing cannot work; its alternative driver is five times slower.
- **Caddy's vendor image as it is, with every capability dropped.** It does not start: `exec /usr/bin/caddy: operation not permitted`, because of a file capability on the binary. Keeping `NET_BIND_SERVICE` was weighed; a one-line own image with `setcap -r` runs as UID 1000 with everything dropped and binds port 80.

## What practice has shown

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
