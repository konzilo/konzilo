# ADR 0085: Give a printed page's links as numbered notes, and say which page of a list it holds

**Date:** 2026-12-02 · **Status:** Accepted. Settled by Thomas on 2026-12-01 (ticket #127, package #135): link notes are on for every site at once, and a site may turn them off, since every visitor who prints gains the addresses and nobody is disturbed by them. Settled for Thomas on 2026-12-01 by his stand-in, from `docs/agents/compass.md`, each a choice he may veto: the site's developer turns the notes off, by an option of `konzilo({ … })`, and an Admin meets no setting for it; only the links of the page's main content take a number, the main content its Markdown alternate is made from, so the header's and the footer's take none, and the list of addresses closes the main content; a paged list prints the page that is printed, without its pager, with a line saying which page of how many it is and the list's address, and printing a whole list waits until a site asks; the notes, the paged list's line and the print check are built and released together. The rest is a technical choice; Thomas may veto, among them, chosen in building it on 2026-12-02:

- **Where they are made.** In the core, after a build has written its pages and their Markdown alternates, from each HTML page's main content as the alternate finds it, so that components, lists and the start page come along as visitors see them. Every HTML page a build writes takes part, with or without an alternate. The dev server, the live preview's among them, does the same to each HTML page it answers with 2xx, by the same function. What is written is put into the page at the places the parser found, so every other byte stays as it was.
- **What takes no number.** What the alternate leaves out of the main content (`nav`, `dialog`, `script`, `style`, `template`, the consent objection and a figure's whole image), so breadcrumbs and a table of contents take none; the pager, which does not print, whatever element holds it; a link to a place on the same page; a link neither `http:` nor `https:`, `mailto:` and `tel:` among them; and a link whose words are its address, compared once both are resolved, the words with or without a scheme, ignoring the scheme and a trailing slash.
- **Numbering.** In the order of first appearance; one address, resolved from the page's and written on the public origin without the base a preview is built below (ADR 0041), has one number. An address is shown with its escapes decoded where they decode, as a reader types it.
- **The number's form** is `[1]`, in a `span` of its own after the link, so that it cannot be taken for a footnote's mark; the list stands after the footnotes, last in the main content. Each address in it is a `p` with its number, `[1]`, before it, not an `ol`, whose own markers would print a second number on a site without a design's styles.
- **An embed** reaches paper as the link its panel holds, whose words are its address, so it takes no note. Once a visitor has let its service load, the script puts the player in the panel's place, and the address is no longer on the page.
- **The list's heading** is a `p`, not a heading element, from the core's catalogues, `site.print.links`, *Links*, in Swedish *Länkar*, in the page's language as its `<html lang>` says it, else the site's.
- **The printed line** is a `p` right after each `.konzilo-pager` of the main content, whoever drew it, from `site.print.page`, *Page 2 of 3 of the list at https://…*, in Swedish *Sida 2 av 3 i listan på https://…*. The pager says its page by the element marked `aria-current="page"`, a link or not, its count by its highest number, and its first page by the link numbered 1, which every pager `pagerOf()` gives holds, or, on the first page, where the current page may be no link, the page's own address; a pager that does not say all three gets no line. It is written whether the notes are on or off.
- **The mark and the rule.** What is written carries `data-konzilo-print`, which the Markdown alternate leaves out, and so `llms-full.txt`, which is made from the alternates. The page gets the core's rule in a `<style>` in its head, one text on every page, so one hash in the Content Security Policy: the numbers, the list and the line hidden on every medium but print, and so from assistive technology on screen, and `.konzilo-pager` hidden on paper. This amends ADR 0039, where the pager has no style of its own.
- **The option** is `linkNotes`, `true` by default; `false` writes neither the numbers nor the list in published pages, the live preview and share links alike, and anything but a boolean fails at once.
- **The classes**: `konzilo-link-note`, `konzilo-link-notes`, `konzilo-link-notes-heading`, `konzilo-link-notes-item`, `konzilo-link-notes-number` and `konzilo-printed-page`, in `docs/site-design.md`, *Printing*, which Konzilo Design draws on paper (konzilo/konzilo-design#46).
- **The print check** runs in Chromium alone, as ADR 0014 splits the engines, from a static build of the site template, served as files, with three pages written into its own content: an article several sheets long, `content-format.md`'s tour page and a post list with three pages. The engines' differences are konzilo/konzilo-design#46's print tests.

## Decision

- **On paper,** each link of a page's main content to another page, another site or a file is followed by its number, and a list of the whole addresses, a number each, closes the main content. A link that leads nowhere else, or says its own address, takes none.
- **A paged list** prints its page, without its pager, followed by a line saying which page of how many it is and the address of the list's first page.
- **On screen** none of it shows, and assistive technology meets none of it; the Markdown alternate and `llms-full.txt` hold none of it.
- **A site turns the notes off** with `konzilo({ linkNotes: false })`; the line stays.

## Why

- A printed link is its words alone, and a reader of paper cannot follow it; a number and an address can be typed.
- The main content is what the alternate already finds, so the two never disagree on what a page says.
- A pager is a control, useless on paper, and the page it stood for is what paper needs said.
- A rule of the core's own keeps a site without the design system's styles from showing notes on screen or a pager on paper.

## Considered and rejected

- **Notes by CSS alone, `a::after { content: attr(href) }`.** It writes each address at its link, as often as it is linked, relative addresses as written, and cannot leave out the links whose words are the address.
- **Notes made in the reader, from the body's Markdown.** They would leave out components, lists and what a template writes, which the main content holds.
- **A setting for an Admin.** Whether a printed page gives its addresses is the design's concern, which its developer settles once.
- **Printing a whole list.** Each way known costs a script that races the print, posts copied into every page, or a page nobody asked for, and each needs a cap on how many posts print (#127, *Put off*).
