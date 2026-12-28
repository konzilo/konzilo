# ADR 0023: Check SVG strictly, and keep it SVG on the site

**Date:** 2026-11-02, amended 2026-12-27 · **Status:** Accepted. Settled by Thomas on 2026-11-02: SVG is refused rather than cleaned. The rest is a technical choice; Thomas may veto. Amended 2026-12-27, a technical choice Thomas may veto: a drawing is held to what the site's build does with it later, and to a time and a memory ([ADR 0114](0114-do-the-work-on-a-file-from-outside-in-a-process-of-its-own-within-limits.md)).

## Decision

- **The check.** The intake reads every SVG original strictly as XML, and refuses one holding any of these: a script or a `javascript:` address; an event handler; a `foreignObject`, or any element of XHTML; a reference outside the file, other than a `#id` or a `data:` image that is a still JPEG, PNG or WebP, in `href`, `xlink:href`, `src`, a CSS `url()`, `@import` or `image-set()`, read as a browser reads it, a style's pieces of text together and its escapes as what they spell, or an `xml-stylesheet`; a document type with an internal subset, or entity declarations; an animation that sets a reference or handler; no proportions; malformed XML, an encoding other than UTF-8, or compression; elements inside one another at more than 200 levels, or more than 1,000 attributes on one. The first fault ends the reading, so that the check takes a time that grows with the file's size alone. A still image inside a drawing is read as far as it tells its kind, by the check and by SVGO, and stands in the master as it was, since a photograph in one is megabytes of text that neither has anything to say of. It runs in the preview's intake too.
- **The master** is the checked SVG, optimised with SVGO, with the same bytes each time, named `<slug>-<hash>.svg`, and used everywhere an image goes. An SVG that SVGO cannot get through, such as one whose style nests its selectors deeper than its parsers' call stacks hold, is refused as too complex to optimise, and one that takes it more memory or time than there is, as one of some thousands of parts with a style each does, is refused saying so, so that one file never stops the intake ([ADR 0114](0114-do-the-work-on-a-file-from-outside-in-a-process-of-its-own-within-limits.md)). So is one whose first tag does not end within the first 1,000 bytes of the master, where Astro looks for a drawing's size, and one sharp cannot draw as a sharing image.
- **Rasters** are made with sharp when a template asks for one, through the integration's image service, at the size asked for. Astro's `dangerouslyProcessSVG` stays off. One so wide or so high that the size asked for would take more than 50 million pixels, or a side longer than sharp draws, is drawn as large as it can be and enlarged from there. Drawing an SVG with sharp is safe only because every master has passed the check, and so is letting it read one with an image of more than 10 MB of text inside, which it refuses unless told otherwise (`unlimited`).

## Why

- An SVG can carry script, and a browser runs it when the file is opened by its address.
- An SVG stays sharp, where a raster at its own size would be a blurred icon or a sharing image too small to use.

## Considered and rejected

- **Stripping what fails the check.** It converts silently.
- **Rasterising every SVG.** Blurred logos.
- **Inlining SVG in the page.** It puts design in the content.
