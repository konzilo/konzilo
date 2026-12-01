# ADR 0082: Let a setting choose an insert, a post of a type without an address that a template places

**Date:** 2026-12-01 · **Status:** Accepted. Settled by Thomas on 2026-11-30 (ticket #81, package #136): a new kind of setting, `insert`, chooses a published post of a type without an address, which a site's template renders through `Body`, so that an editor writes a band such as a call to action once and the template places it; the `post` setting is not widened, and stays a link, `{ title, url }` ([ADR 0033](0033-keep-menus-settings-and-the-sites-identity-in-files-an-admin-edits.md)); while an editor writes an insert, the live preview's pane shows the insert's body alone, drawn by the site's design; and the glossary gains **Insert**. The technical choices are the agent's, each one Thomas may veto: the key by which an insert setting names its type, `postType`; what `settings.json` holds for it, `{ "title", "file" }`, the post's title and its content file; how a template reaches the chosen post's entry, through `siteSettings()`, which gives `{ title, collection, id }`, a reference Astro's `getEntry()` takes as it is, and `siteInsert(name, url)` beside it, which gives the entry; that the pane's page for the body alone serves every post of every type without an address, not only one an insert setting chooses, so that an insert has a preview before anyone chooses it; that the page is the core's own, the body in the site's body class with its body styles and components, and no frame of the site's around it; that the settings form offers the type's posts that are not drafts, the scheduled among them, which the intake leaves out with a warning until they go out; and that a chosen post of another type, or a term, refuses the settings, as a `post` setting's choice of what has no page does.

## Decision

- **A setting may be of the type `insert`,** shown with the control `insert`, and names the one type it chooses among by its name, `"postType"`, a type of the site's own or a built-in one, which has no address. Naming a type with an address, a type the site description does not declare, or none, refuses the site description, saying why. Like a `post` setting it takes no default and is not `required`, and it is a setting's type alone, never a field's. Only a setting of the type `insert` names a `postType`.

  ```json
  "callToAction": { "label": "Call to action", "type": "insert", "control": "insert", "postType": "callout" }
  ```

- **The editor offers that type's posts by title,** Sveltia's relation over the type's collection, leaving out every draft, and a save writes the chosen post's ID, as any choice of a post is kept in source.
- **The intake writes a chosen post that is published** into the settings as `{ "title": "…", "file": "<collection>/<name>.md" }`, the post's title and its content file, which is published as any post of its type is, its links, images and lists among them. A chosen post that is not published, or gone, is left out with a warning, `warning.setting-insert-unpublished`, and the rest of the settings are published. A refused post that keeps the file it was last published with is chosen there, as a link leads to its kept page. On a site in several languages each language's settings hold the post's translation in that language, and where it has none, the post as it is, with a warning, `warning.setting-insert-translation`. A choice of a post of another type, or of a term, refuses the settings, `refusal.setting-insert-type`, and a document's, as for any setting, `refusal.reference-document`.
- **A template reaches the chosen post's entry** from the site settings: `siteSettings()` gives the setting as `{ title, collection, id }`, which Astro's `getEntry()` takes as it is, and `siteInsert(name, url)`, beside it in `@kntnt/konzilo/astro/site-settings`, gives the entry, in the language of the page at `url`, or undefined while none is chosen or published. The template renders its body through `Body`, as it renders any post's:

  ```astro
  const entry = await siteInsert('callToAction', Astro.url);
  const { Content } = entry ? await render(entry) : {};
  {entry && <Body post={entry}><Content /></Body>}
  ```

- **The live preview draws every post of a type without an address alone,** on a page of its own, `/_konzilo/preview/insert/<collection>/<entry>/`, the post's content file without `.md`, which the pane beside its form shows in place of saying it has no page. The page is the core's (`InsertPreview.astro`): the post's title in its head, its body through `Body`, in the class the site's templates wrap a body in, which the body styles every page loads are written for, with the site's components for its directives and the preview's marks on its blocks, and no frame of the site's. Only the live preview's dev server has it, which answers it before the endpoint; no build has it. Every page whose template places the insert shows a change to it too, since the preview builds everything again; the pane shows the insert's own page alone.

## Why

- A band an editor writes once, such as a call to action under every article, is a post: it has a body of the elements its type allows, and links and images that follow their targets. Its type has no address, since it has no page of its own, and its place is the template's, so a setting chooses it, as one chooses a page.
- The `post` setting is a link, `{ title, url }`, which a template writes as one; an insert has no page to link to, and its template needs its body. Widening `post` would give every `post` setting two shapes (Thomas, 2026-11-30).
- The content file is what a reader of the format knows a post by; the entry's ID in its collection follows from it, and Astro's own reference, `{ collection, id }`, lets a template that reads `siteSettings()` reach the entry with Astro's own `getEntry()`, with no helper of Konzilo's.
- A page for every post of a type without an address lets an editor see an insert before an Admin chooses it, and needs nothing of the settings, which may not yet name it.
- A template places an insert within its own design, in a band, a column or an aside, which no one page of the core's can guess. The body's own look, its styles and components, is the site's design for a body, which the core's page draws.
- A scheduled post goes out by itself; offering it lets an Admin choose a call to action before it is live, and the intake leaves it out until then.

## Considered and rejected

- **Widening `post` to a type without an address.** Settled against by Thomas (2026-11-30).
- **The chosen post's ID in `settings.json`.** A reader of the format would have to find the post by an ID no content file holds.
- **The page for the body alone for a chosen insert only.** An insert nobody has chosen yet would have no preview, and the page would hang on the settings.
- **A page of the site's own for an insert in the preview, given in `konzilo()`.** Every site would give one for a page no visitor sees; a site that wants more than the body's own look can still be given it later.
- **The page below the site's own addresses, outside `/_konzilo/`.** It could meet a type's address; below the prefix it meets nothing of the site's.
- **The insert drawn on a page that places it.** Out of scope (ticket #81).
- **An insert placed by an editor in a body,** a body element or a directive that embeds a post. Out of scope (ticket #81).

## Consequences

- `tests/site-description.test.js` (`a setting of the type insert`) holds the setting read and refused; `tests/intake-site.test.js` (`a setting of the type insert`) the value written, left out with a warning, refused, unchanged for a `post` setting, read back as its ID, and in each language; `tests/intake-refusals.test.js` each refusal and warning; `tests/cms-config.test.js` the relation, its filter and the preview beside every type's form; `tests/preview-runner.test.js` the pane's address and the toolbar's knowledge of it; `tests/site-template.test.js` a template that renders the chosen insert through `Body` in a build, and the preview's page of an insert in the dev server; `acceptance/form.test.js` (`an insert setting in Sveltia`) the choices offered and the ID saved; and `acceptance/preview.test.js` a new insert's body in the pane.
- The design's and the demo's own inserts are Packages 08 and 09.
