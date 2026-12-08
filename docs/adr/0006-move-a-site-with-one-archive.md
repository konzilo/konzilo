# ADR 0006: Move a site with one archive

**Date:** 2026-11-02, amended 2026-12-08 · **Status:** Accepted, settled by Thomas on 2026-11-02: one archive moves a site, and a customer that leaves runs the export on any Docker host, and its public pages on any web host. Settled by Thomas on 2026-12-08, for spec #142: an uncompressed POSIX tar, its manifest with `format`, the kind, the parts and every part's digest, and an import that refuses a newer format, core or Forgejo before it changes anything. The rest is a technical choice; Thomas may veto, among them, each chosen in building the archive's format on 2026-12-08: the manifest's keys, `holds` for the site and the release and `parts` for its members, `kind` `release` for the release alone, and `visitorsLeftOnServer` only where the site is held; the file's moment in ISO 8601's basic form, `acme-20261208T093805Z.konzilo`; a path too long for ustar, or a size too large, in a pax header, as POSIX writes them; the instruction listed first among the parts with its digest, the manifest alone not listed; a reading that also refuses a member the manifest does not name, one held twice, any member but a file or a folder, and a manifest whose parts break its kind, a scrubbed archive with Forgejo's keys or `state`; a reading that unpacks into a new folder through a hidden one beside it, moved into place once all is checked and removed on a refusal; versions compared as semantic versioning orders them; and the refusals in plain British English, as the command line's other messages are, not in the catalogues.

## Decision

- **One format moves a site.** `konzilo export` writes one archive, and `konzilo import` takes one, in every case. Backups, the restore drill, handover packages, moving between local and live, and a customer leaving all use it.
- **It holds:** the customer's Forgejo data with the source repository and its LFS objects, the site's code, the content repository, the service's SQLite and the accounts.
- **A backup keeps everything, encrypted,** so that a restore gives back the logins people had. **An export for leaving scrubs secrets** and leaves out passwords and second factors, so that people set new ones. Kntnt's administrator account comes along without them, and the instruction says to remove it once it is not needed. What logs in, resets a login or opens something goes: passwords, reset keys, sessions, second factors and their recovery codes, tokens, stored keys. The customer's own data stays. A test proves that no secret is left, at any depth.
- **Everything a customer owns can be found in Forgejo, or in the archive.** A hosted site's code stays on GitHub and is mirrored into the customer's Forgejo. On a stand-alone site, Forgejo holds the code outright. Form submissions and consent records are not in Git, so they come only with the archive.
- **One format, read whole before anything is taken from it.** An archive is an uncompressed POSIX tar, named `<site>-<UTC moment>.konzilo`, whose first member is its manifest, `konzilo-archive.json`, then its instruction, `README.md`, then its parts. The manifest holds `format`, a whole number, `1` to begin with; `kind`, `whole`, `scrubbed` or `release`; `holds`, the site, the release or both; where it holds the site, `visitorsLeftOnServer`; the site's name; the moment it was made, in UTC; the versions of the core and of Forgejo that made it; the hosts the site answered on; and every part's path, size and SHA-256 (`src/archive/manifest.js`). A reading refuses, naming what it found, an archive of a newer format, from a newer core, or from a newer Forgejo than the one its core pins, a part missing, of another size or another digest, and a member outside the tar's root, at an absolute path, a link or a device, and a refusal leaves nothing written. A change to what an archive holds, or how, raises `format`, and an older one is brought forward by numbered steps, as the service's data is (`src/archive/`).
- **Git history travels as objects and refs alone,** so no hook or setting travels with it, and LFS objects travel beside it.
- **The service's SQLite is taken through its backup API,** so that a copy is consistent while the service runs.
- **Leaving is proved.** An acceptance test exports a hosted site, imports it into a fresh Compose with no setting or package of Kntnt's, and checks that it publishes, signs in and takes a form. It runs in every release's suite, and on any change to the archive's code.
- **Public packages and images are part of leaving.** An imported site pins the core, so these must be available without a token by the day a customer leaves.
- **The archive comes with an instruction,** written for a developer who does not know Konzilo: what each part is, how to run it, how to check that it works, and what it leaves out.

## Why

- Leaving and Kntnt being gone need the same thing, so one path serves both, and the one path is the one that is tested.
- The backups exist anyway, and a restore drill proves the format every day.
- A customer must not depend on one person.

## Considered and rejected

- **An ordinary WordPress site as the exit:** one zip that installs on a plain host. A customer with only a plain web host can show its pages there but cannot edit them there, which Thomas has weighed. A converter into WordPress can be built if a customer ever wants one (Thomas, 2026-11-02).
- **An export made only on request.** It would be a second path, untested until the day it is needed.
- **A copy of `.git`.** The repository's settings and hooks would travel with it onto the developer's machine, where git runs them.
- **Cleaning a dump on its way through by editing text.** One value that looks like a key lets a secret through.

## What practice has shown

Forgejo was away 3.7 s while the archive was made (612 MB, tar 1.6 s). A restore's 13.4 s was 10.3 s stopping, nearly all a stand-in ignoring its signal, 1.0 s unpacking and 2.2 s starting. Afterwards: the archive's commit, the later change gone, LFS 1,001 of 1,001, users 5 of 5, `fsck` clean, and sign-in with the same second factor. A browser left open showed the older data after a reload and saved, without signing in again. That customer's Forgejo answered 502 while away; the other's answered every time, with a median save of 0.46 s.
