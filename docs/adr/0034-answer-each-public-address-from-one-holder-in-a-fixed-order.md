# ADR 0034: Answer each public address from one holder, in a fixed order

**Date:** 2026-10-29, amended 2026-11-13, 2026-12-10, 2026-12-23 and 2026-12-28 · **Status:** Accepted. Settled by Thomas on 2026-10-29: an address belongs to one place, and saving one that a post has, or that is another post's other address or a rule, is refused, naming where it is. The order is a technical choice Thomas may veto, and so are the start page an Admin chose holding `/` as a post's own address (2026-11-13) and what an address taken away must do (2026-12-23).

## Decision

- **The order.** An address is answered by the first of these that holds it:
  1. **The site's own:** a file of the release that is no post's page: the start page, unless an Admin chose a post for it, the build's assets, the sitemap, `robots.txt`, feeds, the search page, anything below `/_konzilo/`, a post list's later pages, and the site's admin path, which leads to the editor ([ADR 0093](0093-lead-a-path-on-the-public-site-to-the-editor-admin-by-default.md)).
  2. **A published post's own address,** or a term's page where its taxonomy declares an address.
  3. **That post's other addresses.**
  4. **The site's exact rules.**
  5. **Old addresses,** the automatic rules.
  6. **Patterns,** in the list's order. The web server asks at each request whether the release has a page or a file there, and answers by a pattern only where it has none (2026-12-28).
  7. **Otherwise `404`,** with the page for addresses not found.
- **At build,** a holder that a higher one shadows never answers, and the build warns of it where its owner reads warnings.
- **At save,** `preSave` refuses, naming the holder: an other address or a rule at an address levels 1–4 hold or the core reserves, and a post published or scheduled at an address an exact rule or another post's other address holds. The intake checks all of it again.
- **Two posts at one address.** The post the current release shows there keeps it; otherwise the one the ledger took first. The other is refused, naming it. A post that is scheduled there anyway wins at the build over a rule, with a warning in its status.
- **Old addresses give way:** a post that goes live at one takes it, and the rule goes.
- **A rule that leads to a post** belongs to it, and answers only while the post is published.
- **Reserved addresses.** One list, in the rule data: `/`, everything below `/_konzilo/` and `/_astro/`, and the files the core writes, `/_redirects` first; `{n}` stands for a whole number from 1. Each feature that writes a file adds its address. Beside the list, each site reserves its admin path, `/admin` by default, at its root and under each language's prefix, which its description names ([ADR 0093](0093-lead-a-path-on-the-public-site-to-the-editor-admin-by-default.md)).
- **The start page an Admin chose** ([ADR 0033](0033-keep-menus-settings-and-the-sites-identity-in-files-an-admin-edits.md)) is a post at `/`, its own address, at level 2, the one post the reserved `/` is open to; no other post, other address or rule may take it. A list with pages of its own on it holds every address below `/page/`.
- **Patterns** never apply below `/_konzilo/`.
- **An address no page can have:** one that holds a control character, a part that is `.` or `..`, or a `\` first, is answered `404` on the web server, but where a rule for an old address holds it (2026-12-28).
- **An address taken away.** A release of the core, or a change of a site's code, that takes away an address someone may keep, be it a page, a feed, a file or one that led on, leads on from it to what took its place, or says `410`, that it is gone for good. That holds for the core's own as for a site's. An update that does neither fails its trial, but for one the site's content does not give, such as a feed, on a site the version in use can no longer build ([ADR 0013](0013-update-a-site-through-its-repository-and-land-a-security-fix-when-the-suites-pass.md)). Free to go are the addresses nobody keeps: those below `/_konzilo/` and `/_astro/`, which the release's own pages alone name, a file named by its contents, a sitemap's numbered files, and a list's later pages while its first is there.

## Why

- One rule serves every feature that makes an address, so no two can disagree.
- The order makes the build deterministic, however the data came in.
- A reader's program, a search engine or a link elsewhere asks for an address long after the release that had it, and no one tells the site that it got nothing.
- Refusing a clash at save tells the person who chose the address, at the moment they chose it.

## Considered and rejected

- **A number added to a held slug.** It changes the address silently.
- **The post always winning.** An Admin's campaign rule would stop answering, and nobody would know why.
- **A rule able to shadow a post.** The post would be live but unreachable.
