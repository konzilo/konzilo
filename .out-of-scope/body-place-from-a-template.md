# A body told its place by its template

Konzilo does not let a template hand `<Body>` the place the body stands in, so that a post list at the top of a body, among a page's loose blocks or in an article's reading column, would make its teasers' pictures in that place's widths.

## Why this is out of scope

A component that renders a slot with `[place]` hands the place to the presentations that slot renders (ADR 0068). A design's own parts know the place of every block they render through a slot. A template's body is another matter:

- **The template has to carry the place itself.** Astro gives a component no way to reach one nested inside it without the template between them handing it on. Every site's template would write the body as a function of the place, `<ArticleBody>{(place) => <Body post={entry} place={place}><Content /></Body>}</ArticleBody>`, where today it writes `<ArticleBody><Body post={entry}><Content /></Body></ArticleBody>`. The site template, the demo and every site would carry that, for every page part.
- **A page's loose blocks have no place to give beforehand.** A design's page part groups them into sections by what it reads of the body once it is drawn, so their place is known only after the post lists in them are drawn.
- **The gain is files no one loads.** The design rewrites each teaser's `sizes` for the place it stands in, so a reader loads the right file either way; what a known place saves is a step or two of the width ladder per teaser at build, for the rare post list at the top of an article.

## Prior requests

- #160: "Let a template hand a body the place it stands in", found while building package #133 (konzilo-design#47 covers every place a directive gives).
