# ADR 0038: Give terms a description, an image and a parent, and build no archive

**Date:** 2026-10-29, amended 2026-12-01 and 2026-12-04 · **Status:** Accepted. Settled by Thomas on 2026-10-29: categories and tags, and no automatic archives. Amended on 2026-12-01, settled by Thomas on 2026-11-30: a term's image, offered by the built-in `authors` always and by a taxonomy of the site's own that declares `"image": true`, written as a featured image is, after `description`. Its master is named by its original, not by the term's slug, by the rule Thomas settled in ADR 0022: one master per original, named by the original, the logo and the site icon alone excepted, so one portrait shown elsewhere too is one file. The rest is a technical choice; Thomas may veto. Technical choices of the amendment: the image is the same in each language's file of a term, as `parent` is, and its alt text follows the rule `description` follows; amended on 2026-12-04 (#214), settled for Thomas by a consultant from `docs/agents/compass.md`, a choice he may veto, since a screen reader reads the alt text in the page's language: a term's description and its image's alt text are written in each language's form, each language's own, while the image, its original and its focal point, is chosen once, in the main language's form, and shown in the others, where its alt text alone is written, a save without it in a language refused, naming the field and the language ([ADR 0042](0042-publish-a-site-in-several-languages-with-a-prefix-per-language.md) holds the agent's choices of how); a term's page shares the term's image; an author's `Person` in structured data takes it as `image`, at its own size as the logo is; the form labels it *Portrait* for an author and *Image* for any other term; and a post that names a term names the master of its image, and of each term above it, in the ledger, so that a refused post's kept term file keeps its master.

## Decision

- **Any declared type takes any declared taxonomy** through a field. A site may declare `category` and `post_tag`, as any other name. Terms are edited in collections of their own.
- **No default category.** A field's `required` decides whether one is needed.
- **A term's published file** holds `name`, `description` (plain text, only when there is one), `image` (only when there is one, in a taxonomy that offers it) and `parent` (the parent's slug, only for a child). It is written whenever a published post uses the term, and a parent's whenever a child's is, and removed when no content file names it, a refused post's kept file among them. So a term has a page only while a published post has it, or a term below it.
- **A term's source file** may exist whether or not a post uses it.
- **A term's image**, such as an author's portrait, is offered by the built-in `authors`, and by a taxonomy of the site's own where the site description declares `"image": true`; a site cannot declare it on a built-in taxonomy, whose shape is the core's. It is written as a featured image is, `{ "src": "../media/<name>", "alt", "focalPoint" }`, its alt text required, and its master stays while a term's file names it. An image on a term of a taxonomy that offers none, or one whose original is gone, refuses the posts that use the term, naming the term.
- **Markup** in a term's name, description or image's alt text refuses the posts that use it, naming the term.
- **Terms have no order** of their own.
- **No archives.** Nothing builds a page for an author, a date, a type or a term. A term has a page only where its taxonomy declares an address (ADR 0039).

## Why

- Without a default category, `required` means what it says.
- A description and a parent are what lists and breadcrumbs need.
- An author's byline and page need a portrait, and an author is a term. A taxonomy of the site's own may need a picture too, such as a region's, but most do not, so it is the site's to declare.

## Considered and rejected

- **A default category.** It would put a category nobody chose on every post.
- **An order of terms.** No reader needs one.
- **An image on every term of every taxonomy.** A category or a topic would show an image field nobody fills.
- **A master named by the term's slug.** It would break the rule that one original is one master, named by the original, whichever file shows it: a portrait named by its author would be a second file of the same picture where an article shows it too.
