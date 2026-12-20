# ADR 0112: Declare Konzilo's public API in one list that a test holds to the code

**Date:** 2026-12-20 · **Status:** Accepted. Settled by Thomas on 2026-12-20, at the triage of package #350: Konzilo numbers its releases by Semantic Versioning 2.0.0 as written, judged against a public API of what a site's own files and data rely on and what editors and Admins use in the editor, so that removing what an editor uses is a major ([ADR 0011](0011-pin-a-versioned-core-in-each-site-repository.md), `docs/agents/compass.md`, O7); the public API is written as one list, which a test holds to the code. Settled for him at that triage, a choice he may veto: the built-in templates' look and content model are in it, for the sites that run them. Left to the agent on 2026-12-20, each a technical choice Thomas may veto: the list's place, `docs/public-api.md`; every name an entry point of the package exports is in it, and its four commands; Astro and Node, at the versions `versions.env` pins, are in it, since a site's own code is written against them; what another arrangement gives the programs in their own environments is not, being the hosting layer's; a label put in other words removes nothing; and what the test reads, and from where, as below. Chosen on 2026-12-20, a technical choice Thomas may veto: the subcommands and the integration's options are read from lists the code itself goes by, the dispatcher's table and the integration's list of options, rather than from the help's text and the function's source, which a subcommand or an option could leave behind.

## Decision

- **One document, [Konzilo's public API](../public-api.md),** lists what a release is numbered against, each entry with where its detail is: what a site's own files rely on, what a site's own code adds to the core, what editors and Admins use in the editor, the built-in templates, and what is not in it. The detail stays where it is, in the content format, the site design contract, the Compose guide, the site template's guide, the ADRs and the comments above the code; the list names it and points there.
- **The rules of numbering** stand at its top, in a few lines: Semantic Versioning 2.0.0 as written; below 1.0.0 nothing is guaranteed; a fix of a visual fault is a patch, and an intended change of how something looks a major; a deprecation is a minor, before the removal in a major; a raised dependency is a patch where it fixes a fault and a minor where it brings new function. The release guide's version step and the changelog's opening lines link it.
- **A test, `tests/public-api.test.js`,** reads each part the code can list from the code itself, and fails for one without an entry, naming it, and for an entry of one that is gone:
  - the site description's top-level keys, `SITE_DESCRIPTION_KEYS`, which the checker takes and no other, and each kind of field it knows: a type's fields of the core, the types and controls of a field or a setting of the site's own, a form's fields and a dataset's columns, from the constants the checker reads;
  - the Astro integration's options, from `INTEGRATION_OPTIONS`, the list the integration reads its options by and no other;
  - the package's entry points and commands, from `package.json`, and its components, the `.astro` files beside the integration;
  - the `konzilo` subcommands, from `KONZILO_COMMANDS` (`src/konzilo-commands.js`), the table its dispatcher takes a command by, refusing any other as unknown, which its usage names too; and their options, from what each subcommand's `--help` prints;
  - the settings Compose reads from `.env` and `server.env`: every variable the core's Compose files interpolate but the pins of `versions.env`, and every setting the site template's `.env` sets or shows;
  - the editor's groups of collections and its own pages, from the lists its navigation is drawn from.
- **An entry is a row** of a table under its part's heading, the names it stands for in the code spans of its first cell, and every row of the document links its detail. A part the code adds is listed by a source in the test and a table under its heading.

## Why

- Semantic Versioning asks that the public API be declared, precise and comprehensive. Spread over the documents that hold its detail, no one place says what is in it and what is not, and a release cannot be numbered against it.
- A list kept by hand drifts from the code: an option, a key or a setting added without a word in it is a part of the API nobody numbers by. Read from the code, the test finds it the moment it is added.
- Every name an entry point exports is public by the convention of npm's `exports`: a site may import it, so a release that removes it breaks the site whatever its comment says.
- A site's templates are written against Astro's API, and its build, its data sources and its migration steps run in Node; both come with Konzilo, so a change of either that breaks a site's code is a change of Konzilo's.

## Considered and rejected

- **The site design contract's table of options as the list.** It describes what a design hands the integration, and leaves out what only a site gives, such as its texts; one table per document would still leave no one list.
- **Every module of the package public.** It would hold the core's internals to the version, and the package's `exports` already says what a site may reach.
- **Reading the Compose guide's tables for the settings.** They are documents too; the test reads the Compose files themselves, as the guide's own test does for the defaults.
