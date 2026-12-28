# ADR 0017: Write each published post as one Markdown file with YAML frontmatter

**Date:** 2026-11-03, amended 2026-12-28 · **Status:** Accepted as a technical choice; Thomas may veto, among it the most a slug and an address may hold, and that a made slug is cut at a word while a given one is refused (2026-12-28).

## Decision

- **One file per published post,** `content/<collection>/<slug>.md`: the collection the site description names for the type, and the post's slug. On a type with parents, the file sits at its path (ADR 0037); on a site in several languages, below its language's tag (ADR 0042).
- **A slug** holds `a`–`z`, digits, hyphens and underscores, at most 240 of them; anything else is refused.
- **A slug made of a title or a name** that is longer is cut after the last whole word that fits, or within a word that alone would fill more than half of it, and to fewer where a number is put after it. **One given** that is longer is refused: a post's refuses the post, a term's or a document's the posts that name it, and nothing else. The form says so before the save, with how long the slug is and how long it may be.
- **An address** of a post or of a term's page holds at most 2,000 characters, whatever its slugs' lengths. A post or a page online at a longer one stays there.
- **A name a developer gives** in the site description that a file or a folder has, a collection's, a menu's, a form's or a dataset's, and each step of an address, holds at most 240 characters too.
- **Frontmatter, one blank line, the body, one final newline;** the frontmatter alone when the body is empty.
- **The frontmatter** holds `title` first, double-quoted with JSON's escapes, then the fields the site description declares, in the order declared. No value means no key; a yes-or-no field is always there. A date is a UTC timestamp, `2026-10-27T10:00:00Z`, unquoted, so Astro reads it as a date. A title holding HTML is refused.
- **The bytes do not change unless the content does.** A build that changes nothing writes nothing.
- **A paragraph is its text as typed,** with the minimal escapes, and one blank line between paragraphs. Spaces and tabs at its edges go, and so does an empty paragraph, as a page shows neither.
- **Derived fields are the intake's alone:** `oldAddresses`, `modified`, masters, `translationKey`. No field of a site's own may take those names, nor `image_alt`, `seo` or a name starting `seo_`. No collection may be called `media`, `menus` or `settings`.
- **A post's date** is its own field, and without one the moment the intake first took it, kept in the ledger. `modified` is the moment its published version last changed, kept in the ledger, and to begin with the post's date, since a post has not changed since it came out.

## Why

- One file per post is what Astro's glob loader reads, and what a reader of the content repository expects.
- JSON's string escapes are a subset of YAML's double-quoted ones, so every title is written one way, whatever it holds.
- A disk takes 255 bytes for the name of a file, its ending among them, and a slug's letters are one byte each. A longer one stopped the whole build, and the live preview of every form with it. From 0.17.0 on no slug longer than 234 could go out, so 240 moves none of those. A post first published by an earlier release may have one of up to 252: it stays online as it is, and is refused, with the reason, when it is next changed, until its slug is cut, which leaves the old address leading to the new.
- Editors know a made slug that is cut and a typed one that is refused: WordPress cuts a slug at 200, with room for the number after it, and Drupal, Django and Wagtail refuse a typed one that is too long, saying the most. Cutting what somebody has typed would give an address nobody chose.
- A sitemap takes addresses of fewer than 2,048 characters, and 2,000 leaves room for the folders before it on a server's disk, which takes 4,096 bytes for a whole path.
- A UTC timestamp is the same on every server, and Astro's schema can require a date.

## Considered and rejected

- **A post's ID in the frontmatter or the name of a published file.** The ID lies in the source file's name and in the ledger (ADR 0026, ADR 0027), so published files stay readable.
- **The slug in the frontmatter.** Astro's glob loader would take it as the entry's id; the file name already is.
- **A quoted date.** Astro would hand the template a string.
- **Password-protected or private posts.** They have no place among draft, published and a date. A post that must not be public stays a draft.

## Consequences

Astro's schemas are strict, so one stray key fails the whole site's build. The intake is why that never reaches Astro.
