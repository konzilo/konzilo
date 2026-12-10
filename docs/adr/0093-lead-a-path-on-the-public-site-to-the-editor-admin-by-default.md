# ADR 0093: Lead a path on the public site to the editor, `/admin` by default

**Date:** 2026-12-10 · **Status:** Accepted. Settled by Thomas on 2026-12-10: the default path is `/admin`, short and familiar from other systems; a scanner that tries it reaches only the sign-in that is already open, with two factors.

Technical choices Thomas may veto, each checked against the convention of its craft:

- **The site's developer chooses the path, or switches it off,** in the site description, as what takes an address on the site is the developer's: `"adminPath": "/editor"`, or `"adminPath": false`; with nothing declared, it is `/admin`. A JSON key in the description's own words, the glossary's *admin path*, and `false` for *none*, as a type's `"search": false` says it is in no search.
- **A temporary redirect, `302`, with `Cache-Control: no-store`.** `302 Found` is HTTP's temporary redirect for a link followed by a browser, which every client takes as a `GET`, and what a web server answers such a path with by default; `307` would keep a `POST`, which nothing sends here. Never `301`, which a browser keeps, since the path may change or go; `no-store` says so to every cache, which a `302` alone leaves to each cache's default.
- **The path at the site's root and under each language's prefix,** `/admin`, `/sv/admin` and `/en/admin`, since a visitor of a site in several languages reads its addresses under the prefix.
- **Exactly the path, with and without its last slash,** `/admin` and `/admin/`, as every other address of the site answers both; matched in its case, as the site's addresses are; its query left behind. `/admin/anything` is answered as any address the site does not have, not passed on, so that the path leads to the editor's start and nothing else.
- **The editor's address is the web server's own,** `KONZILO_ADMIN_ORIGIN`, which it already leads the root of Forgejo's host to ([ADR 0007](0007-sign-in-through-the-customers-own-forgejo-with-two-factors-and-close-the-rest-at-the-proxy.md)): Compose, the demo's image and a server each give it, and a release holds no address of the editor's, so that one moved with an archive leads to the editor of the copy it is served by ([ADR 0006](0006-move-a-site-with-one-archive.md)).
- **A path of one plain segment:** a slash, then `a` to `z` in lowercase, digits, hyphens and underscores, as a term's slug is; and not an address the site holds itself: one the core reserves ([ADR 0034](0034-answer-each-public-address-from-one-holder-in-a-fixed-order.md)), a type's feed, the search page, or a language's prefix. Each is refused in the description with its reason.

## Context

The editor and the live preview have hosts of their own ([ADR 0002](0002-let-the-core-know-one-site-and-run-it-everywhere-with-docker-compose.md)): on a local copy and in the demo the ports 8081 and 8083, on a server their own names. Without a way from the public host, an editor must know the editor's address, which differs on every copy.

## Decision

- **The site description's `adminPath`** names the path, `/admin` by default, or `false`. Its read form holds the path, or `null` where it is off, and `adminPaths()` (`src/format/admin-path.js`) the addresses the site answers it at, the root's first and then each language's prefix's.
- **The release's rules lead each address to the editor.** The builder hands the addresses to the build, which writes them into the release's web server rules (`src/build/web-server.js`) before every rule of the release's own: a matcher of the decoded path, exactly, with and without its last slash, then `Cache-Control: no-store`, then `redir` to `{env.KONZILO_ADMIN_ORIGIN}/` with `302`. A release's rules and pages go live together, so a site that changes the path or switches it off has the new rules with the release its code makes. The admin path is the site's own, level 1 of the order of holders ([ADR 0034](0034-answer-each-public-address-from-one-holder-in-a-fixed-order.md)), above a page of the site's design, a rule and a pattern.
- **The intake reserves it.** A post at it, an other address, a rule of the site's whatever its query, and a term whose page would be at it in a language, which refuses the posts in that language that use the term, are refused, naming the address, as a reserved address is. The editor's configuration names the addresses, so that the *Redirects* page refuses a rule there before saving, the import of a CSV a row there, and *Addresses not found* offers no rule there and saves none. With the path switched off, nothing is reserved, and the site answers `/admin` as any address it does not have.
- **No link on the site.** A builder may add one in their templates; the live preview gets no path of its own now, since it is reached from the editor, and one can be added later in the same way.

## Why

- An editor who knows the site knows where to begin, on every copy, without learning the editor's own address.
- The developer decides what the site's addresses are; one who needs `/admin` for a page of their own, or wants no path, says so in the description.
- The web server already knows the editor's address and already answers the site's rules, so the redirect costs no request to any program, and a release holds no address that a move would make wrong.
- A scanner that tries the path reaches the sign-in, which is open already and asks for two factors ([ADR 0007](0007-sign-in-through-the-customers-own-forgejo-with-two-factors-and-close-the-rest-at-the-proxy.md)).

## Considered and rejected

- **A path in the Caddyfile,** read from a setting. The site description is where the site's addresses are declared, and the intake must know the path to reserve it; a setting would be a second place, which could disagree with the first.
- **The editor's address written into the release by the builder.** The release would have to be built again for an editor that moves, and an archive's release would lead to the copy it came from.
- **`/admin/anything` passed on to the editor.** The editor is one page with its own routes in the fragment, and a path beneath it would name nothing there.
- **An Admin's setting for the path.** What takes an address on the site is the developer's, and a setting would change it without a release.

## Consequences

- A site whose post or rule is at `/admin` has it refused at its next build, naming the address, until it moves or the description names another path or switches it off.
