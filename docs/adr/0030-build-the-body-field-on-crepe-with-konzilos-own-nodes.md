# ADR 0030: Build the body field on Crepe, with Konzilo's own nodes

**Date:** 2026-11-03, amended 2026-11-25 and 2026-11-29 · **Status:** Accepted as a technical choice, within Thomas's choice of Crepe (ADR 0001); Thomas may veto. Formulas joined on 2026-11-25 as nodes of the field's own, drawn by Temml, with Crepe's LaTeX left out for good (Thomas, issue #108; ADR 0075); that Crepe's interface for math is not reused is a technical choice Thomas may veto, since it cannot load without CodeMirror. A link's *Open in new tab* and its marks *nofollow*, *sponsored* and *user-generated*, and no box for `noopener` or `noreferrer`, which a link keeps, were settled by Thomas on 2026-11-29 (issue #150); how the tooltip carries them is a technical choice Thomas may veto: a box changes a link the tooltip is on at once, as one step of the undo, and joins a link being made when it is done; Enter and Escape on a box do what they do in the address field; a `rel` a box changes holds each word once in the order of the rule data, `noreferrer`, `noopener`, `nofollow`, `sponsored`, `ugc`, with a word the format does not take kept last for the check to speak of, and one no box changes stays as written; a link pasted from outside comes as its address alone, while one copied within the field keeps both; and a raw `<a>` with no text, an attribute given twice, or a character reference by a name other than `amp`, `lt`, `gt`, `quot`, `apos` and `nbsp` stays as its tags.

## Decision

- **Built with `CrepeBuilder`,** with cursor, list item, link tooltip, placeholder, toolbar, table and block edit. Left out: Crepe's image block, its LaTeX, which draws with KaTeX and whose block is CodeMirror's, CodeMirror, top bar and AI. That gives about 740 KB of JavaScript, in the admin host alone. Registered through `CMS.registerFieldType` as `konzilo-body`, which stores the Markdown string, and loaded when an entry opens, so that Sveltia's first paint pays for neither it nor Sätteri.
- **Konzilo's own nodes and marks** cover every element of ADR 0018:
  - images with alt text and caption, chosen from the image library (ADR 0055);
  - galleries, and embeds as a lone address;
  - formulas, inline and as a block, each drawn by Temml as the site draws it, and edited in a dialog that draws it as it is typed (ADR 0075);
  - `<sup>`, `<sub>`, a non-breaking space and footnotes;
  - a heading's anchor as a badge, a quote's attribution, and a link with *Open in new tab* and the marks *nofollow*, *sponsored* and *user-generated*, as boxes in Crepe's link tooltip, extended and not replaced; `noopener` and `noreferrer` are not offered, since a browser treats a new tab as `noopener`, and a link that holds either keeps it through any change in the tooltip;
  - internal links by search, from the service's list of titles, which holds drafts too;
  - a caption on a table, edited in place and written in the structured form, with a footer section and merged cells as a kept block at first;
  - one component node for every component a site offers, forms included, as a kept block with a small form made from the component's declaration;
  - post lists, with a dialog of their own for the query builder (ADR 0039).
- **In stages.** Built are the text elements, paragraphs, headings with anchors, lists, quotes with citations, code blocks, simple tables, the inline formats and footnotes, links with *Open in new tab* and `rel`, images and galleries (ADR 0055), embeds (ADR 0024), and formulas (ADR 0075), the last loaded only for a type that takes them. Until the rest are, each stays in the value as a **kept block**: its own bytes, shown as source, moved as a whole. A link's mark holds `target` and `rel` beside its address, so a raw `<a>` is read as a link and edited as any other, and a link with either is written as the raw `<a>` the format gives, one with neither as a Markdown link. The site's body styles are not in the field yet (*What practice has shown*).
- **Limits.** Each type's `elements` decide the schema, the toolbar and the block menu. A pasted element the schema does not admit is reduced or dropped; a pasted numbered list starts at 1, and what is pasted in a table's cell becomes one line of it. Level 1 headings, separators and raw HTML are not on offer. A value that holds one all the same, or an element its type does not take, keeps it as a kept block, and the check refuses it at Save.
- **No rewrite on opening.** The field calls `onChange` only on a real edit, so nothing else changes the body. A real edit is a change after which the writer writes something other than it wrote on opening, which a trailing paragraph is not; when it writes that again, an undo say, the value's own bytes come back.
- **A way out.** A toggle shows the Markdown. If parsing and writing a value would change its meaning, as read by Sätteri in the browser, the field opens as Markdown and says why, in the editor's language. Marks that wrap one text mean the same in any order, since the editor holds them in one. If Sätteri did not load, nothing can prove a rewrite safe: the field says the early check is off, and only a value the writer writes back to the byte opens in the editor.
- **The look.** A site names its body styles in `konzilo({ bodyStyles, bodyClass })`: stylesheets that every page loads, and the class its templates wrap a body in. The site's `body.css` loads in the field too, from the same declaration, through Astro's own CSS pipeline, self-contained.
- **The body's HTML holds plain elements.** Konzilo adds its own names only where an element needs one: `konzilo-gallery`, `konzilo-embed`, `konzilo-math`, and Temml its own, `tml-*`, inside a formula. No class of any editor's is written. Adding a class is a minor change; removing or renaming one, or changing the elements written for a body element, is a major one.
- **Text typed that reads as a directive** is escaped by the field's writer, and the intake's repairs stay.

## Why

- Crepe's parts can be left out one by one.
- Exact bytes are the intake's (ADR 0027), so the field must preserve meaning, not form.
- One declaration of body styles keeps the site and the field from drifting apart, and any CSS the site's build takes works, a framework's included.

## Considered and rejected

- **Crepe's image block.** It overwrites a lone image's alt text (Milkdown issue 2520, with a fix in pull request 2521).
- **A plain CSS file read as is.** No imports, packages or PostCSS would work.
- **A second set of class names to map onto the editor.** Three places to keep in step.
- **Editing a table's footer and merged cells visually now.** Settled by Thomas as source at first (ADR 0021).

## What practice has shown

Milkdown 7.23.0:

- Without CodeMirror and LaTeX, Crepe is 740 KB of JavaScript, 237 KB compressed. Its CSS stays 1.5 MB when fonts are inlined, so theme parts are imported selectively.
- Issues 2501 and 2506 put typed text in the wrong list item in 4 of 6 runs at up to 10 ms between keys, and in none at 20 ms or slower, also with a CPU slowed four times. Turning the list item feature off removed them. It is no reason to wait.
- About 70 lines of plugins fitted Crepe to the format. A `$remark` plugin over the root's children takes each paragraph starting `::` or `:::name`, up to a closing `:::`, slices its source from `String(file)` by position offsets, and swaps in `paragraph > html`, which keeps `&#10;`. For `<sub>` and `<sup>`, a `$remark` folds `html('<sub>') … html('</sub>')` into a custom node, with a `$markSchema` and a handler in `remarkStringifyOptionsCtx` that writes the raw tags back. `bullet: '-'` and `emphasis: '_'` are set there too.
- `prosemirror-tables` assumes a table's children are rows, so a caption inside the table breaks it. It is a block node of its own, `table_caption`, directly above the table, with `inline*` content. Reading is a `$remark` transform, which Milkdown runs on parsing only; writing is a `root` handler in `remarkStringifyOptionsCtx`, the one place that sees a caption and its table together. A real button must also focus the view.
- Crepe kept the whole tour of the format except for table padding and angle brackets around a lone address, which the intake evens out.
- **The build:** the field 740 KB (233 KB compressed), its CSS 24 KB (4 KB), the rule data and the check 64 KB (20 KB). All of it loads with the first entry opened, so the admin host compresses what it serves. Sveltia's first paint gains 7 KB.
- **Every fixture and example opens,** but for two, in Chromium, Firefox and WebKit: Milkdown moves a space out of any mark it closes, so a link or a strikethrough with a space at its edge opens as Markdown. Bold and italic the intake moves likewise, so those keep their meaning.
- **Issues 2501 and 2506 have a cause.** Each list item puts back, a frame after it mounts, the selection it saw at mounting, even when the cursor has moved since. A patch puts it back only if the cursor has not moved (`src/cms/patches.json`), and text then lands right with no delay at all between keys. It should go upstream.
- Milkdown's own text handler returns text that ends in a space unescaped, so a typed `# x ` would be a heading: the field's writes all text through `safe`, and escapes a colon before a letter or a digit, which only Sätteri reads as a directive.
- The nesting of marks follows each mark's `priority` in the schema, with what is open kept open, so a link stays one link whatever formats its text holds. A run whose delimiters the reader would not take, `**` beside a quotation mark and a letter, is written as raw HTML.
- `Editor.remove` before `create` takes a schema, its commands and its input rules out one by one, except `uploadConfig`, which the builder's constructor reads.
- A block in the content of `blockquote` after `block+` is what Enter makes next unless it has a required attribute, so a citation has one with no default.
- A selection set in the first frame after mounting is lost to the restore above, so the test page settles for a frame. A person cannot type that soon.
- **Tried and fine:** plain spaces typed at a mark's edge, with `white-space: pre-wrap`; a link's form, through `resourceLink`; an empty paragraph, which goes, without Milkdown's `remarkPreserveEmptyLinePlugin`; a function control, so nothing overwrites its state; dragging a block by its handle; two editors in one entry.
- **A value comes back later than the next key.** Sveltia answers a write with the value, some milliseconds on, so a field that took that for news from outside opened anew on its own older text, and a person lost their next key and the focus. Keys 20 ms apart never show it, since the short wait ends only between keys further apart; keys about 50 ms apart do. So the field keeps what it has told its owner and not heard back, and tests hold back the answer, as well as type at a person's pace in Sveltia.
- **A paste in a table's cell** is Milkdown's clipboard plugin's before it is the table's, and it fits blocks in by replacing the selection, which carried them out of the cell and broke the table in two; and Milkdown's writer keeps only a cell's first paragraph. So a cell takes one line, of whatever is pasted.
- A space typed last in a paragraph would be written as `&#x20;`, so the writer leaves spaces out at a block's edge and at a line's start, as the intake does; one before a line break it keeps, as the intake does.
- Backspace at the start of a citation, left to the browser, merged it upward and left its italics as an emphasis mark. It goes back to a paragraph, as a heading does.
- About a hundred more values of the kind a tool or a person leaves in a file each gave the intake's meaning or opened as Markdown, in Chromium, Firefox and WebKit, and on 328 bodies the early check never refused what the intake takes.
- **Crossing Sveltia's breakpoint** remounts a control with a new `forID`. The control keeps the field for two seconds, found again by its entry, name and value, so it keeps its undo.
- **The site's body styles are not in the field yet.** `bodyClass` is not an option of the integration, and Astro's pipeline writes the stylesheets into every page's hashed CSS, while the editor is built with the web image, before any site. It takes a build of `body.css` of its own, written beside the generated configuration. So the field has Crepe's frame theme for now.

- **Crepe's link tooltip** makes a link of its address alone when it is done, and does nothing when the address has not changed. So a box changes a link the tooltip is on at once, and a plugin gives the link Crepe makes what the boxes say. The boxes stand in the tooltip's own element, which a click in them does not close. Its preview opens the tooltip on the run of a link the pointer is over, so a box changes the whole link around that run.

In Sveltia:

- **Sveltia lifts whatever has focus above what stands beside it,** with `z-index` on `:focus` and `:focus-visible`. A block's handle stands beside the text, over its margin, so with the cursor in the text the handle showed and took no click, and its clicks placed the cursor or, three in a row, selected a block. The field's stylesheet takes that lift off the editor. A page of the field's own does not show this, so the test stands in Sveltia.
- **Escape closes Sveltia's form from any field,** by its own preference, on by default. Its listener is on the window in the capture phase, ahead of the editor's, and it clicks the form's back button unless something covers it. So Escape with the block menu open closes the form too, while a dialog of the field's covers the button and takes the key alone. The draft is kept as a backup, which Sveltia offers to restore on the way back.
