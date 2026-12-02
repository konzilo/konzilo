# ADR 0041: Build every release for the public host, and declare the site's language

**Date:** 2026-11-03, amended 2026-12-02 · **Status:** Accepted as a technical choice; Thomas may veto. Settled for Thomas on 2026-12-01 by his stand-in, a choice he may veto: a local copy may be built for any name its web server answers, each over `http` with a port, and a fresh copy is still built for `localhost` ([ADR 0002](0002-let-the-core-know-one-site-and-run-it-everywhere-with-docker-compose.md)). Chosen on 2026-12-02, as technical choices Thomas may veto: a name of any depth under `.localhost` is taken, and the refusal names the local names.

## Decision

- **`language`** (`en_US`, `en_GB` or `sv_SE`) is optional in the site description, and HTML writes it in BCP 47 form (`sv-SE`); a description without it says `en`. The checker refuses any other value. `languages` replaces it for a site with several (ADR 0042).
- **Every build receives the public host's origin in `KONZILO_ORIGIN`.** It is `https://` and the host, or locally `http://` and a local name, `localhost`, `127.0.0.1`, `[::1]` or a name of any depth under `.localhost`, with a port or without, exactly the origin, in lowercase and with no path. Any other host over `http` is refused, and the refusal names the local names. An origin on `[::1]` is one no browser takes in a Content Security Policy, so a copy there names its other hosts in its policies by the scheme `http:`, which lets in every web host, over `http` or `https`; exactly `http://[::1]`, with a port or without, is named so, and any other IPv6 origin as it is ([ADR 0002](0002-let-the-core-know-one-site-and-run-it-everywhere-with-docker-compose.md)). The integration sets Astro's `site` to it, and `publicSite()` hands templates `{ locale, languageTag, origin }`. Astro's dev server and `astro build` fail at once without an origin, naming the variable. A preview's and a share's build get the public site's.
- **A release is never reused for another origin.** The record of a built release names the origin beside the content and the code, so a launch costs one build.
- **Content files keep root paths,** so launch changes no content file.

## Why

- Canonical addresses, sitemaps, sharing tags and feeds must be absolute.

## Considered and rejected

- **Root-relative canonical addresses,** which search engines discourage and sitemaps and feeds forbid.
- **The domain in the site description,** which is unknown when a site is created.
