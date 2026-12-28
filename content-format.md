# Konzilo's content format

A site built on Konzilo keeps its published content as plain files: Markdown with YAML frontmatter for each post, JSON for its terms, menus, settings and redirect rules, an image file for each picture it shows, a file, a PDF or an image, with a JSON file of its facts for each document it publishes, and a CSV file for each dataset it declares. The *intake* writes them into the site's *content folder*, `content/` in the site repository, and Astro builds the site's pages from them. This document describes those files, the *content files*, for a reader who knows Markdown, YAML and JSON but not Konzilo, so that a developer, or another content management system, can read and write them.

It says what the format is. Why it is so is in Konzilo's decisions, the ADRs in `docs/adr/` of the core's repository.

What the intake writes is the *exact form*: another tool that writes content files should write it, byte for byte. The site's *reader*, which Astro reads the files with, takes more; [Written against read](#written-against-read) says what.

## Its version

This document is part of Konzilo's npm package, `@konzilo/core`, and its version is the package's, the core's version in the `package.json` beside it: it describes the files that core writes and reads. A site runs the newest release of the major its `package.json` names, `engines.konzilo`, whose package Konzilo's command keeps in its release store, so each site reads the description of the format its own core writes, in the package of its release in use. The content files carry no version of their own.

- A change that makes an existing content file read otherwise, or refused, is a major change of the core, and comes with a new major version.
- A new element, field or file is a minor change.

Every change to the format changes this document in the same change. The core's tests hold the two in step: they fail when the core knows a block, an inline element, an embed service, a field, a type of field or setting or a kind of file that this document does not name, and when an example here is not what the core writes and reads.

## The examples

Every example is of the site description in [The site description](#the-site-description), a site in British English with articles and pages, but those of [Several languages](#several-languages), which gives its own.

- An example headed by a path, such as `articles/opening-hours.md`, is a whole file at that path in the content folder.
- An example of a body alone, with no frontmatter, is the body of a page, `pages/example.md`, whose file starts with these lines and a blank line:

  ```markdown
  ---
  title: "Example"
  date: 2026-11-03T12:00:00Z
  modified: 2026-11-03T12:00:00Z
  ---
  ```

- An example is in the exact form unless the text before it says otherwise. One with an image is followed by the HTML the site's reader renders of its body.

In this document's source, each example's info string marks it for the core's tests: `site-description` for a site description, `site=<name>` for an example of another than the first, `file=<path>` for a whole file, `body` for a body alone, `read` for one followed by its rendering (`html rendered`), `reader-only` for a form only the reader takes, and `tour` for [Every element in one file](#every-element-in-one-file).

## The content folder

Each kind of file has its path. The placeholders are a collection's folder, `<collection>`, named in the site description; a post's slug, `<slug>`, its address's last segment in lowercase letters, digits, hyphens and underscores, at most 240 characters; a hierarchical post's path, `<path>`, its ancestors' slugs from the top and its own, joined by `/`; a language's tag, `<tag>`, such as `sv-SE`; a menu's name, `<menu>`; a master's name, `<name>`; and a document's slug, `<slug>` too, in `documents/`.

| Path | What it holds |
|---|---|
| `<collection>/<slug>.md` | A post, in the collection of its type ([A post's file](#a-posts-file)). |
| `<collection>/<path>.md` | A post of a hierarchical type, such as a page below another, `pages/about-us/team.md`. |
| `<collection>/<tag>/<slug>.md`, `<collection>/<tag>/<path>.md` | A post on a site in several languages, in the folder of its language ([Several languages](#several-languages)). |
| `<collection>/<slug>.json` | A term of a taxonomy, in the taxonomy's collection ([A term](#a-term)). |
| `<collection>/<tag>/<slug>.json` | A term on a site in several languages, once in each language a post uses it in, named by its slug in that language. |
| `menus/<menu>.json` | A menu the site description declares ([A menu](#a-menu)). |
| `menus/<tag>/<menu>.json` | A menu on a site in several languages, once in each language. |
| `settings.json` | The site settings ([The site settings](#the-site-settings)). |
| `settings/<tag>.json` | The site settings on a site in several languages, once in each language. |
| `design/design.json`, `design/<path>` | The site's design and each file it names, once an Admin has imported one ([The site's design](#the-sites-design)). |
| `consent.json` | The service registry ([The service registry](#the-service-registry)). |
| `redirects.json` | The site's own redirect rules ([The redirect rules](#the-redirect-rules)). |
| `start.<type>.md` | The start page an Admin chose, a post of the type named `<type>`, on a site in one language ([The start page](#the-start-page)). |
| `start/<tag>.<type>.md` | The chosen start page's translation in the language of the tag `<tag>`, on a site in several languages ([The start page](#the-start-page)). |
| `not-found.md` | The 404 page ([The 404 page](#the-404-page)). |
| `not-found/<tag>.md` | The 404 page in another language than the main one, on a site in several languages ([The 404 page](#the-404-page)). |
| `media/<name>.webp`, `media/<name>.svg` | A master, an image as the site shows it ([Masters](#masters)). |
| `documents/<slug>.<type>` | A document, as visitors download it, `<type>` its type, `pdf`, `jpeg`, `png` or `webp` ([Documents](#documents)). |
| `documents/<slug>.json` | A document's facts: its title, type, size, page count, hash and cover ([Documents](#documents)). |
| `datasets/<name>.csv` | A dataset's rows, by the dataset's name in the site description ([Datasets](#datasets)). |
| `.post-ids.json` | Which post each post's file is ([The post IDs](#the-post-ids)). |

### What a build writes, adds and removes

- **Every build writes every file again**, and the same content always gives the same bytes: a file whose content has not changed is left as it was, so the content repository's history changes only where the content does. Every build writes the site settings' files, `consent.json`, `redirects.json` and each declared menu's files, but where it refuses the settings or a menu, whose last file then stays.
- **A post's file comes and goes with its post.** A build writes the file of each post the site publishes: published, its date come, of a declared type. It owns every post's file in a collection's folder, and the start page's at the root or, on a site in several languages, in `start/`, and removes each one it did not write: a post that left the site, and a post that moved to another path, whose old file goes, as the start page's does when another is chosen, or none. A file another tool puts there is taken off by the next build.
- **A refused post keeps its last file.** A post the site cannot publish, such as one holding an element the site cannot write, is *refused*: it gets no new file, and the file it was last published with stays as it was, the one `.post-ids.json` names for it. A post in a language the site does not declare keeps none.
- **A term's file, a master and a document go when nothing names them.** A term's file stays while a post's file names the term, or a term below it; a master stays while a content file names it, a term's file among them; and a document's file and its facts stay while a published post's file names it, a refused post's kept file among them. A corrected document is written again at its address; one whose facts already hold its hash is left as it was.
- **A dataset's file comes and goes with its declaration.** A build writes the file of each dataset the site description declares, every row published, and removes the file of one it no longer declares. A refused dataset keeps its last file.
- **The rest is left alone:** a menu the site description no longer declares keeps its file, which the site no longer reads; a file in a folder that is neither a collection's nor `media/` nor `documents/` is never touched, nor is a file in `datasets/` that is no `.csv`; and nor is a file or a folder whose name starts with a dot, but `.post-ids.json`.
- **A build that would take most posts off the site, or most of a dataset's rows, stops** until it is confirmed, as one deletion by one code ([ADR 0028](docs/adr/0028-stop-a-build-that-would-take-most-posts-off-until-the-deletion-is-confirmed.md)): more than half and more than one, the rows counted dataset by dataset by their key, so that a row whose other values change is no deletion, and a refused dataset, which keeps its last file, removes nothing. An Admin's confirmation of a data source's run held back is the yes for exactly the posts and rows that run removes, so the build that publishes it does not stop for them ([A post made from a source](#a-post-made-from-a-source)).
- **The content repository keeps a document's file in Git LFS**, `documents/*.pdf`, `documents/*.jpeg`, `documents/*.png` and `documents/*.webp`, by its `.gitattributes`, which the build writes, so that a corrected document's earlier file stays in no plain Git history for good. Every other file, a document's facts and masters among them, is plain Git.

## The site description

The site description, `site-description.json`, declares the site's content model: the site repository's own where the site has templates of its own, else the built-in templates', from the release in use. As far as it decides the content files:

- **`language`**, a locale such as `en_GB`, or **`languages`**, several, the main one first, which put each post into a language's folder ([Several languages](#several-languages)).
- **`timeZone`**, the site's time zone by its IANA name, such as `Europe/Stockholm`, UTC where it declares none; a name the runtime does not know refuses the description, and one it knows is taken as the runtime names the zone, whatever case or alias it is written in, so that `europe/stockholm` is `Europe/Stockholm`. A post's address takes its date's day in it ([A post's address](#a-posts-address)), a post list's date condition compares a post's date as a day in it ([Post lists](#post-lists)), and `consent.json`'s `revised` is a day in it. Every moment a file holds stays in UTC, a field of the type `moment` among them, and a field of the type `date` a day with no zone.
- **`types`**, the post types: the core's built-in `canvas`, `page` and `article`, each by its name ([The built-in types](#the-built-in-types)), and any of the site's own, each by a name of the site's own. Each has its `collection`, the folder of its files; its `address`, where visitors reach a post, a path from the site's root ending in `{slug}/`, or in `{path}/` for a hierarchical type, before which a step may hold the post's date or its term ([A post's address](#a-posts-address)), and none for a type whose posts have no page of their own; `hierarchical`, whether its posts have parents; `elements`, the body elements its posts may hold, by their names in the rule data ([The body](#the-body)), which a built-in type may leave to the core; and `fields`, what its frontmatter holds after the title, in that order ([A post's file](#a-posts-file)). A field of the site's own shown as a `select` lists its `options`, each a string, which is its own value and its label in every language, or an object of a value and its label by locale, `{ "value": "battery", "label": { "en_GB": "Battery", "sv_SE": "Batteri" } }`, the two kinds mixed as the site likes, and an option's object may name under `schema` the schema.org value it stands for, such as `FULL_TIME`, leaving out its label, which is then its value ([Job postings, events and offices](#job-postings-events-and-offices)): the value is what a post's file holds, and the label is what an editor picks and a visitor reads, a label for each of the site's languages and for no other, a site in one language giving it by its one locale; the values differ from each other, and so do the labels in each language. A field of the site's own shown as a `country`, `{ "type": "string", "control": "country" }`, is the choice of one of every country ISO 3166-1 gives a two-letter code, which the form names in the Admin's or editor's interface language, ordered by that name, and which a post's file holds as its code, `"SE"`; it takes no `options`, and a template names it in the page's language with the helper `countryName(code, Astro.url)`. A field of the site's own may declare `"translated"`, `true` or `false`, of any kind: on a site in several languages it is written per language, or holds the same value in every language; left out, a text shown as text or a text area is written per language, and every other kind, a select, a country, a number, a yes or no, a date, a choice of documents and a choice of posts, holds the same value in each ([Several languages](#several-languages)). A site in one language takes it, and it changes nothing there. A type of the site's own may list `structuredDataTypes`, the structured data types its posts may have, each once, its default first, such as `["BlogPosting", "Article"]`; one that lists none offers what a page offers. It may instead offer `JobPosting`, `Event` or `LocalBusiness`, alone, and name under `structuredData` which of its fields gives which property ([Job postings, events and offices](#job-postings-events-and-offices)). A type's `feed`, and a taxonomy's, the address of an RSS feed the site builds, holds no file, but a post at a feed's address is refused; on a site in several languages it may be one for each language, by locale, as a type's address may, every language's, `{ "en_GB": "/feed/", "sv_SE": "/flode/" }`, and each language's feed stands under its prefix at its address in that language ([Several languages](#several-languages)).
- **`search`**, the site's search page, a page of the site's design at its `address`, a path from the site's root ending in `/`, such as `/search/`, or on a site in several languages one for each language, by locale, as a feed's may, `{ "en_GB": "/search/", "sv_SE": "/sok/" }`, each language's search page standing under its prefix at its address in that language; it holds no file, but a post at its address is refused, and so is a declaration that gives a feed the search page's address in a language. A template reads the search page's address through `searchPage()` of `@konzilo/core/astro/search`, never `search.address`, which is an object once a site gives it by locale. A site that changes the address of its search page or of a feed leaves nothing at the old one by itself: whoever changes it adds a rule on the *Redirects* page from the old address to the new ([The redirect rules](#the-redirect-rules)).
- **`adminPath`**, the site's admin path: a path of one segment, a slash and then `a` to `z` in lowercase, digits, hyphens and underscores, such as `/editor`, `/admin` where the description declares none, or `false`, which switches it off. The public site answers it, at its root and on a site in several languages under each language's prefix too, `/admin`, `/sv/admin` and `/en/admin`, each with and without its last slash, with a temporary redirect, `302`, to the editor's address, which no cache keeps; an address below it, such as `/admin/anything/`, is answered as any other address. It holds no file, but a post, a term's page, an other address and a rule at it are refused, naming the address, whatever its query; with it switched off, nothing is. A path the core keeps for itself, a type's feed, the search page and a language's prefix refuse the description.
- **`taxonomies`**, each with its `collection`, the folder of its terms' files, `hierarchical`, whether its terms have parents, and `image`, whether its terms may have an image, `false` unless it says `true` ([A term](#a-term)). A taxonomy's `address`, such as `/category/{slug}/`, or with `{path}/`, its parents' slugs and its own, in a hierarchical one, gives each term that has a file a page there, the site design's; on a site in several languages it may be one for each language, by locale, as a type's may, `{ "sv_SE": "/kategori/{slug}/", "en_GB": "/category/{slug}/" }`, and a term's page stands under each language's prefix, at the address in that language ([Several languages](#several-languages)); it holds no file of its own, but a post at a term's page's address is refused, and links, menu entries and rules may lead to the page. A taxonomy without one has no pages.
- **`presentations`**, ways of the site's own to show a post list, each with its options, which a post list in a body takes as attributes ([Post lists](#post-lists)). Every site has Konzilo's four and declares none of them: `cards` and `featured`, which take no options; `rows`, with `pictures`, whether each row shows its post's picture, and `group`, `year` to gather the rows under their years; and `filtered`, with `filters`, the rows of terms above the list and the search, each by its name with a space between, `category topics search`. A presentation a site declares by one of these names stands in place of Konzilo's. One of the site's own is declared by its name, a label and its options, `"presentations": { "timetable": { "label": "Timetable", "options": { "days": { "label": "Days", "type": "boolean", "control": "toggle" } } } }`, and drawn by a component of the site's templates.
- **`menus`**, each a file of its own, and **`settings`**, the site's own settings, in the order `settings.json` holds them; on a site in several languages a text setting that declares `"translated": true` has a value in each language. A setting of the type `insert` chooses an *insert*, a post of a type without an address that a site's template places, such as a call to action under every article, and names that one type, of the site's own or built in, by `"postType"`: `{ "label": "Call to action", "type": "insert", "control": "insert", "postType": "callout" }`. A type with an address, or none, refuses the description; like a `post` setting, it takes no default and is not `required`.
- **`forms`**, which a form in a body names ([Forms](#forms)), with each form's `editable`, the texts an editor may change where it is placed, and each of whose confirmation text `settings.json` holds, and **`consent`**, the site's departures from the consent rules, which `consent.json` holds, and `domain`, the domain the consent choice is kept on for every site below it, which the consent's own storage in `consent.json` names.
- **`images`**, the widths an image is checked against, which decide which images the site refuses, not how a file names them.
- **`datasets`**, each a file of its own, `datasets/<name>.csv`, with its columns, its key and who writes it ([Datasets](#datasets)).
- **`sources`**, the site's data sources, modules of its own that the core runs on a schedule, each with the post types and datasets it writes, and the contract its answer is held to ([Data sources](#data-sources)).
- **`components`**, the site's own components, each a directive a body may hold beside the core's elements and Konzilo's components, by a name that begins with `site-`, and **`componentChecks`**, the module of the site's own files that checks what they hold ([A site's own components](#a-sites-own-components), [What a component's check gives](#what-a-components-check-gives)). **`componentLabels`** gives Konzilo's components labels of the site's, and the reasons they are refused for texts of the site's ([Konzilo's components](#konzilos-components)).

What the description declares for the editors alone, such as `interfaceLanguage`, a type's `label` and `plural`, and a field's `label` and `control`, is not described here; nor are `security`, a form's fields and its own `button` text, which decide no content file.

### The built-in types

Three post types are the core's own, and a site uses one by naming it among its `types`: `canvas`, a blank page; `page`, a canvas with the site's header and footer; and `article`, a page with the parts of an article. A site gives a built-in type what it gives a type of its own, but its fields and its structured data types: its `collection`, `address`, `feed`, `elements`, its body's `editor` and `search`, `hierarchical` for a page and a canvas alone, and a `label` and `plural` only where it wants its own in place of the core's. Its fields are the core's, in this order:

| Type | Its fields |
|---|---|
| `canvas` | `date`, `modified`, `breadcrumb`, `teaser`, `seo` |
| `page` | `date`, `modified`, `breadcrumb`, `teaser`, `seo` |
| `article` | `date`, `modified`, `image`, `breadcrumb`, `eyebrow`, `headline`, `subheadline`, `standfirst`, `authors`, `category`, `topics`, `teaser`, `seo` |

A built-in type that names no `elements` holds the core's, Konzilo's components among them ([Konzilo's components](#konzilos-components)); one that names them holds those it names and no other:

| Type | What its posts' bodies hold by default |
|---|---|
| `canvas` | `paragraph`, `heading`, `list`, `embed`, `image`, `gallery`, `post-list`, `form`, and all fourteen of Konzilo's components |
| `page` | What a canvas holds, and `quote`, `code`, `table` and `consent-objection` |
| `article` | `paragraph`, `heading`, `list`, `quote`, `code`, `table`, `footnotes`, `embed`, `image`, `gallery`, and of Konzilo's components `aside`, `callout`, `sidenote`, `eyebrow` and `list-directive` |

A canvas and a page offer every structured data type, `WebPage`, `AboutPage`, `ContactPage`, `CollectionPage`, `Article`, `BlogPosting` and `NewsArticle`, `WebPage` their default, and an article the kinds of article, `Article`, `BlogPosting` and `NewsArticle`, `Article` its default.

Every post of a built-in type is published at a moment, its `date`, and has its last change, `modified`. A page and a canvas have the article's parts that name and show a post, the name in breadcrumbs and the teaser, and none of its others. An article's main headline, `headline`, is required, and every other part optional. A site may give a built-in type fields of its own, under `fields`, which its posts' files hold after the core's and before `seo`. A field named as one of the type's own is refused, whether declared again or left out with `false` or `null`, and so is one named as another field of the core's, such as `excerpt` on an article.

Naming `article` brings three built-in taxonomies, each held by the article's field of the same name: `authors`, whose terms are the article's authors, each with its name and its biography, the term's `description`; `category`, hierarchical, of which an article takes one or none, as with `"most": 1`; and `topics`. Their collections are `authors`, `categories` and `topics`. Each author may have an image, its portrait, and a category and a topic none. A site may give each, under `taxonomies` by its name, an `address`, a `feed`, and a `label` and `plural` of its own, and nothing of its shape: not `collection`, `hierarchical` or `image`. The site's pages call the taxonomy by its `label` too, on a term's page and in the row a filtered list has of its terms. On a site without an article, a taxonomy by one of these names is the site's own.

The site description every example in this document is of:

```json site-description
{
  "language": "en_GB",
  "images": { "smallestWidth": 400, "displayWidth": 1280 },
  "types": {
    "article": {
      "collection": "articles",
      "address": "/{slug}/",
      "elements": ["paragraph", "heading", "list", "quote", "code", "table", "footnotes", "embed", "image", "gallery", "post-list", "form", "inline-math", "block-math"],
      "fields": {
        "readingTime": { "label": "Reading time", "type": "integer", "control": "number" },
        "rating": { "label": "Rating", "type": "number", "control": "number" },
        "featured": { "label": "Featured", "type": "boolean", "control": "toggle" },
        "eventDay": { "label": "Event day", "type": "date", "control": "date" },
        "doorsOpen": { "label": "Doors open", "type": "moment", "control": "moment" },
        "size": { "label": "Size", "type": "string", "control": "select", "options": ["small", "large"] }
      }
    },
    "page": {
      "collection": "pages",
      "hierarchical": true,
      "address": "/pages/{path}/",
      "elements": ["paragraph", "heading", "list", "quote", "code", "table", "footnotes", "embed", "image", "gallery", "post-list", "form", "inline-math", "block-math", "consent-objection"]
    },
    "canvas": {
      "collection": "canvases",
      "address": "/landing/{slug}/",
      "elements": ["paragraph", "heading", "list", "image", "gallery", "post-list", "form"]
    }
  },
  "menus": {
    "main": { "label": "Main menu" }
  },
  "settings": {
    "footerText": { "label": "Footer text", "type": "string", "control": "textarea" },
    "openingDay": { "label": "Opening day", "type": "date", "control": "date" },
    "seats": { "label": "Seats", "type": "integer", "control": "number" },
    "ticketPrice": { "label": "Ticket price", "type": "number", "control": "number" },
    "showOffer": { "label": "Show the offer", "type": "boolean", "control": "toggle" },
    "contactPage": { "label": "Contact page", "type": "post", "control": "post" },
    "heroImage": { "label": "Hero image", "type": "image", "control": "image" }
  },
  "forms": {
    "contact": {
      "label": "Contact us",
      "button": "Send the message",
      "editable": ["button"],
      "fields": [
        { "name": "email", "label": "Email", "kind": "email", "required": true },
        { "name": "message", "label": "Message", "kind": "textarea", "required": true }
      ]
    }
  }
}
```

A type of the site's own may take a built-in taxonomy, on a site that names `article`, by a field of terms that names it, as it takes a taxonomy of its own: `"topics": { "taxonomy": "topics" }`. Its posts name the same terms as the articles, whose files are in the taxonomy's collection, and where the taxonomy has an `address`, a term's page lists the posts of each type that takes it. These examples are of a site whose events take the articles' topics:

```json site-description=events
{
  "language": "en_GB",
  "images": { "smallestWidth": 400, "displayWidth": 1280 },
  "types": {
    "article": {
      "collection": "articles",
      "address": "/{slug}/",
      "elements": ["paragraph"]
    },
    "event": {
      "label": "Event",
      "plural": "Events",
      "collection": "events",
      "address": "/events/{slug}/",
      "elements": ["paragraph"],
      "fields": {
        "topics": { "taxonomy": "topics" }
      }
    }
  },
  "taxonomies": {
    "topics": { "address": "/topic/{slug}/" }
  }
}
```

```markdown file=events/lantern-night.md site=events
---
title: "Lantern night"
topics: ["harbours","lanterns"]
---

Every lantern on the quay is lit at dusk.
```

```json file=topics/harbours.json site=events
{
  "name": "Harbours"
}
```

```json file=topics/lanterns.json site=events
{
  "name": "Lanterns"
}
```

### A post's address

A type's `address` is filled with each post's values to give the post's address. It ends in `{slug}/`, the post's slug, or in a hierarchical type in `{path}/`, its path. Each step before it, the text between two slashes, is a text of lowercase letters, digits, hyphens and underscores, at most 240 characters, or one *token* alone, which the post's values fill:

- **`{year}`, `{month}` and `{day}`**, from the post's `date`, its day in the site's time zone, `timeZone`, as every date the site shows is: `{year}`, `{year}/{month}` or `{year}/{month}/{day}`, together and in that order, the month and the day in two digits, so that a post dated `2026-03-07T23:30:00Z` is under `/2026/03/07/` on a site in UTC and under `/2026/03/08/` on one in `Europe/Stockholm`. Only a type with a date takes them. A changed zone moves a post whose day it changes, as a changed date does.
- **The term of a field of terms** that takes exactly one, `"most": 1` and `"required": true`, named by the field's name, such as `{category}`: the term's slug, or in a hierarchical taxonomy its path, its parents' slugs from the top and its own, so that a post in PTSD below Health is under `/health/ptsd/`. The built-in article's category, which takes one at most, is required where its address holds it. A hierarchical type's posts stand under their parents, so its address holds no term.

Each token stands once, never shares a step with text, as `/archive-{year}/` would, and never stands after the slug. A post's file is at its slug, or its path, whatever else its address holds, so two posts of a type never share a slug. A post moves when a value its address holds changes, its date, its term, or its term's slug or parent, and the address it was live at becomes one of its old addresses ([Old and other addresses](#old-and-other-addresses)). No two types, nor a type and a taxonomy, have addresses of one shape, such as `/{year}/{slug}/` and `/{category}/{slug}/` where the category is not hierarchical, since either would give every address the other gives: each token fills one step, but a hierarchical taxonomy's term and `{path}`, which fill one or more. Two whose addresses can only meet, as `/{year}/{slug}/` and `/{path}/` can, are left to their posts: a post that would take an address another holds is refused. So is a post whose address would have more than 2,000 characters, but where it is online there.

A site whose news is by its date, each news item's page at its day, `/news/2026/03/07/new-lanterns/`:

```json site-description=dated
{
  "language": "en_GB",
  "types": {
    "news": {
      "label": "News item",
      "plural": "News",
      "collection": "news",
      "address": "/news/{year}/{month}/{day}/{slug}/",
      "elements": ["paragraph"],
      "fields": {
        "date": {}
      }
    }
  }
}
```

```markdown file=news/new-lanterns.md site=dated
---
title: "New lanterns on the quay"
date: 2026-03-07T23:30:00Z
---

Twelve lanterns were lit for the first time.
```

A site whose guides are by their subject, a hierarchical taxonomy, each guide's page below its subject's path, `/guides/health/ptsd/sleep/`, and whose subject is required, one to a guide:

```json site-description=sorted
{
  "language": "en_GB",
  "types": {
    "guide": {
      "label": "Guide",
      "plural": "Guides",
      "collection": "guides",
      "address": "/guides/{subject}/{slug}/",
      "elements": ["paragraph"],
      "fields": {
        "subject": { "taxonomy": "subject", "most": 1, "required": true }
      }
    }
  },
  "taxonomies": {
    "subject": { "label": "Subject", "plural": "Subjects", "collection": "subjects", "hierarchical": true }
  }
}
```

```markdown file=guides/sleep.md site=sorted
---
title: "Sleep"
subject: ["ptsd"]
---

What helps a night's sleep.
```

```json file=subjects/health.json site=sorted
{
  "name": "Health"
}
```

```json file=subjects/ptsd.json site=sorted
{
  "name": "PTSD",
  "parent": "health"
}
```

## A post's file

A post is one Markdown file with YAML frontmatter. Its path names it: its type's collection, then its slug, or its path in a hierarchical type, then `.md`, whatever else its address holds; the start page an Admin chose is at the content folder's root, named by its type ([The start page](#the-start-page)).

### The bytes

- UTF-8, with a line feed ending each line.
- `---` on a line of its own, the frontmatter, one key on each line, `---` again, one blank line, the body, and one final newline. A post with an empty body is the frontmatter alone, ending in `---` and its newline.
- One blank line between the blocks of the body, never two, and no space or tab at the end of any line.

```markdown file=articles/opening-hours.md
---
title: "Opening hours"
date: 2026-10-20T08:00:00Z
modified: 2026-10-21T09:30:00Z
headline: "Open every day"
authors: []
category: ["news"]
topics: []
featured: false
oldAddresses: ["/hours/"]
otherAddresses: [{"address":"/open/","answer":301}]
---

Open every day, from 10 to 18.

Closed on **midsummer's eve**.
```

### The frontmatter

The keys come in this order, each on one line: `title`; then each field the type declares, in the order declared, or, in a built-in type, the core's fields in their order with the site's own before `seo` ([The built-in types](#the-built-in-types)); then `translationKey`, `oldAddresses`, `otherAddresses`, `originalAddress` and `videoFacts`, each only when the post has one. A field without a value is left out, unless the table says otherwise. Every value is written so that YAML reads it as meant: a text, a list and an object as JSON, which YAML reads alike, on one line; a number and `true` or `false` as YAML's own; a moment and a day unquoted, so that YAML reads them as dates.

| Key | Declared as | Written as |
|---|---|---|
| `title` | Every post has it. | The title as visitors read it, as a JSON string: `"Harbour lights & lanterns"`. No markup. |
| `date` | `"date": {}` | When the post was published, to the second in UTC, whatever the site's time zone, unquoted: `2026-10-20T08:00:00Z`. Always there. |
| `modified` | `"modified": {}` | When the post last changed, as `date`. Always there. |
| `excerpt` | `"excerpt": {}` | The post's own summary, a JSON string without spaces at its ends. Plain text. |
| `image` | `"image": {}` | The featured image, an article's main image: `{"src":"../media/<name>","alt":"…"}`, its master ([Masters](#masters)) and its alt text, which it never goes without, and its focal point, `"focalPoint":{"x":0.3,"y":0.6}`, where it has one ([Focal point](#focal-point)). |
| `breadcrumb` | `"breadcrumb": {}` | The post's name in breadcrumbs, in place of the label of the menu entry that leads to it and of its title, a JSON string without spaces at its ends. Plain text. A post that has one ends its breadcrumbs with itself, whatever its type's setting. |
| `eyebrow`, `headline` and `subheadline` | `"headline": { "required": true }` | An article's headline in its three parts: the eyebrow above it, the main headline, and the subheadline under it, each a JSON string without spaces at its ends. Plain text. Only the main headline may be required. |
| `standfirst` | `"standfirst": {}` | An article's standfirst, between its headline and its body, a JSON string without spaces at its ends. Plain text. |
| `teaser` | `"teaser": {}` | What shows the post elsewhere, in a list or a search result, as one JSON object, each part only when the post sets it: `image`, as the featured image is written; `headline`; and `text`. Plain text. No key when the post sets none. |
| the terms of a taxonomy | `"regions": { "taxonomy": "region" }` | The slugs of the post's terms, each once, sorted, as a JSON list: `["harbours","lanterns"]`, `[]` for none; each names a term's file ([A term](#a-term)). A required field, `"required": true`, is never empty, and one with `"most": 1`, or another whole number, holds at most that many. An article's `authors`, `category` and `topics` are such fields, of the built-in taxonomies of their names, `category` with at most one. An article's `authors` alone is not sorted, and keeps the order the editor gave them, its first author first: `["ben-holm","ada-lind"]`. |
| `seo` | `"seo": {}` | The search and sharing fields the post sets, as one JSON object, in this order, each only when set: `title`, the title tag; `description`, the meta description; `canonical`, the post's canonical address where it names one, a whole `http://` or `https://` address as a browser sends it, such as the original's where the text was published elsewhere first; `socialTitle` and `socialDescription`, for a shared link; `socialImage`, a master as the featured image's `src`, with `socialImageAlt`, its alt text, and `socialImageFocalPoint`, its focal point, where it has one ([Focal point](#focal-point)); `schema`, a structured data type, one of `Article`, `BlogPosting`, `NewsArticle`, `WebPage`, `AboutPage`, `ContactPage` and `CollectionPage` that its type offers, of which the intake leaves out, with a warning, one its type does not offer; and `noindex` and `nofollow`, `true` when set. No key when the post sets none. |
| a field of the site's own | `{ "type": … }` | By its `type`, below. |
| `translationKey` | Not declared. | On a site in several languages: 16 lowercase hexadecimal digits that a post shares with its translations ([Several languages](#several-languages)). |
| `oldAddresses` | Not declared. | The addresses the post had before, which redirect to it, sorted, as a JSON list ([Old and other addresses](#old-and-other-addresses)). |
| `otherAddresses` | Not declared. | Other addresses that lead to the post, each with its answer, a redirect's status or `"show"`, sorted by address: `[{"address":"/open/","answer":301}]`. |
| `originalAddress` | Not declared. | The address of the original, where the post's text was first published, a whole `http://` or `https://` address as a JSON string: `"https://news.example.com/releases/17"`. A post made from a feed has its item's link here ([A post made from a feed](#a-post-made-from-a-feed)), which a template may link to. |
| `videoFacts` | Not declared. | What the services of the videos its body embeds said of them, for the structured data, as a JSON list in the body's order, a video its service gave nothing for left out: each with its `address`, as the body holds it; `name`, its title; `thumbnailUrl`, an `https` address; `uploadDate`, the day the service gives, `2013-10-15`, else the post's publication date, its `date` where its type has one, otherwise the moment it was first published; and `duration`, in ISO 8601, `PT1H2M5S`, and `description`, where the service gives them ([Embeds](#embeds)). The intake alone writes it, and no change of it changes `modified`. |

A field of the site's own is written by its type:

| Type | Written as |
|---|---|
| `string` | A JSON string without spaces at its ends: `"A night on the quay"`. A field shown as a `select` holds the value of one of its `options`, the string an option is or the `value` of an option given with its labels: `"battery"`. A field shown as a `country` holds a country's two-letter code, in capitals, `"SE"`; anything else is refused, naming the field. |
| `number` | A number: `4.5`. |
| `integer` | A whole number: `7`. |
| `boolean` | `true` or `false`, always there. |
| `date` | A day, unquoted: `2026-11-05`, with no zone: the site shows it as that day, whatever its time zone. |
| `moment` | A day and a time of day, to the second in UTC, unquoted, as `date` is: `2026-11-05T17:30:00Z`. The form takes it in the editor's browser's time zone, which it names under the control, warning where it is not the site's, as it does the post's own `date`, and a source file may give it in any form [Source files](#source-files) reads a moment in, one with no zone read as UTC. Shown by the control `moment` alone, the same in every language, and taken by any type that takes fields of the site's own; a site setting is never of the type. It reaches a template as a `Date`, which `longMoment(moment, language)` from `@konzilo/core/astro/helpers` writes as its long date and its time of day in the site's time zone and the page's language, as Intl's `dateStyle: 'long'` and `timeStyle: 'short'` write them, `5 November 2026 at 18:30` on a site in `Europe/Stockholm`, the same whatever zone the build runs in, where `longDate()` writes a day alone; a metadata template's `{{ post.custom_field.<name> }}` writes it so too. A post list compares it with a day, `YYYY-MM-DD`, as the day it falls on in the site's time zone, and orders by it, as it does the post's own `date` ([Post lists](#post-lists)). |
| `document` | The address of each document it names ([Documents](#documents)), each once, in the order the editor gave them, as a JSON list: `["/documents/annual-report-2026.pdf"]`. One declared with `"most": 1` holds one, as a JSON string: `"/documents/annual-report-2026.pdf"`; one with another whole number holds at most that many. A field that names none is left out, and a required one, `"required": true`, always names one. A type of the site's own takes it; a built-in type does not. |
| `post` | Each post it chooses ([Posts that choose posts](#posts-that-choose-posts)), each once, in the order the editor gave them, as a JSON list, each `{ "title", "url", "file" }`: the post's title in this post's language, its current address, which a post of a type without an address has none of, and its content file, by which a template reads its entry: `[{"title":"Ada Lind","file":"speakers/ada-lind.md"}]`. One declared with `"most": 1` holds one, as one object: `{"title":"Energy","url":"/industries/energy/","file":"industries/energy.md"}`; one with another whole number holds at most that many. A choice without a page in this post's language is left out, and a field left with none is left out too, a required one among them. Any type that takes fields of the site's own takes it, a built-in type among them. |

An article that sets every field. Its body renders as the HTML after it.

```markdown file=articles/harbour-lights.md read
---
title: "Harbour lights & lanterns"
date: 2026-10-20T08:00:00Z
modified: 2026-10-21T09:30:00Z
image: {"src":"../media/lantern-at-dusk-e978159ef2.webp","alt":"A lantern on the quay at dusk","focalPoint":{"x":0.3,"y":0.6}}
breadcrumb: "Harbour lights"
eyebrow: "The quay"
headline: "Why the harbour keeps its lanterns lit"
subheadline: "A night with the keepers"
standfirst: "The lanterns have burned every night for two hundred years."
authors: ["ben-holm","ada-lind"]
category: ["local"]
topics: ["harbours","lanterns"]
teaser: {"image":{"src":"../media/keepers-5c0ffee5a1.webp","alt":"Two keepers by a lantern"},"headline":"The keepers of the lanterns","text":"Two hundred years of light."}
readingTime: 7
rating: 4.5
featured: true
eventDay: 2026-11-05
doorsOpen: 2026-11-05T17:30:00Z
size: "large"
seo: {"title":"Harbour lights","description":"Why the lanterns stay lit.","socialImage":"../media/lanterns-along-the-quay-a7b543496f.webp","socialImageAlt":"Lanterns along the quay","socialImageFocalPoint":{"x":0.5,"y":0.25},"schema":"NewsArticle"}
oldAddresses: ["/harbour-light/"]
otherAddresses: [{"address":"/campaign/","answer":302},{"address":"/lights/","answer":"show"}]
---

The lantern keeps the harbour.
```

```html rendered
<p>The lantern keeps the harbour.</p>
```

A page has its date and its last change, as every post of a built-in type has, and a teaser and a name in breadcrumbs where it sets them. A page below another sits in its parent's folder:

```markdown file=pages/about-us.md
---
title: "About us"
date: 2026-05-01T08:00:00Z
modified: 2026-05-01T08:00:00Z
---

Who we are.
```

```markdown file=pages/about-us/team.md
---
title: "Team"
date: 2026-05-01T08:00:00Z
modified: 2026-05-01T08:00:00Z
---

Who does what.
```

```markdown file=pages/privacy.md
---
title: "Privacy policy"
date: 2026-05-01T08:00:00Z
modified: 2026-05-01T08:00:00Z
---

What we keep, and for how long.
```

## The body

The body is Markdown, as GFM, GitHub's Markdown, writes it, with raw HTML where Markdown has no form, and a directive for a component. It is a sequence of top-level blocks, one blank line apart. Each body element has a name in the rule data, `src/format/rules.json` in this package; a post type takes the elements its `elements` list ([The site description](#the-site-description)), and a file whose body holds any other is refused. The names, which this section gives with each element:

| Body element | Its name |
|---|---|
| [Paragraphs](#paragraphs) | `paragraph` |
| [Headings](#headings) | `heading` |
| [Lists](#lists) | `list` |
| [Quotes](#quotes) | `quote` |
| [Code blocks](#code-blocks) | `code` |
| [Formulas](#formulas) | `inline-math` for one in the text, `block-math` for one on lines of its own |
| [Simple tables](#simple-tables) and [structured tables](#structured-tables) | `table` |
| [Footnotes](#footnotes) | `footnotes`, with the footnote marks in the text |
| [Embeds](#embeds) | `embed` |
| [Images](#images) | `image` |
| [Galleries](#galleries) | `gallery`, each image an `image` |
| [Post lists](#post-lists) | `post-list` |
| [Forms](#forms) | `form` |
| [The right to object](#the-right-to-object) | `consent-objection` |
| [Konzilo's components](#konzilos-components) | the component's name, and `list-directive` for the styled list |
| [A site's own components](#a-sites-own-components) | the component's name, which begins with `site-` |

### Paragraphs

A paragraph is its text on one line, with the [inline elements](#inline-elements) and the [escapes](#escapes-and-fallbacks) below. A line break inside it is a backslash at the end of the line. Spaces at its ends are not written, and an empty paragraph is left out, as a page shows neither.

```markdown body
Hello world.

Two  spaces and a	tab stay, as typed.
```

### Headings

A heading is ATX, `##` to `######` and a space, at levels 2 to 6; level 1 is the page's title, never in the body, where Konzilo's component `hero` alone draws it, once on a page ([`docs/site-design.md`](docs/site-design.md#how-a-page-is-drawn)). Its text takes the inline elements but the line break and the footnote mark. An anchor, which a link can lead to, is an empty raw `<a>` with its id before the text, of lowercase letters `a` to `z`, digits, hyphens and underscores; the site gives the heading that id. No two headings of a post hold one anchor, and none takes an id of the footnotes', `footnote-label` or one starting `user-content-fn`, since a link to it would land elsewhere.

```markdown body
## <a id="the-start"></a>The start

### Getting there

#### Level 4

##### Level 5

###### Level 6
```

### Lists

A bulleted item starts with `- `, a numbered item with its number, counted from 1, and `. `. A list is tight, no blank line inside it. An item's text is one paragraph; a line after a line break in it, and a list nested in it, are indented by the width of the item's own marker, two for `- `, three for `1. `, four for `10. `. Nothing follows a nested list in an item. A list right after a list of its kind takes the other marker, `*` after `-` and `1)` after `1.`, and back, so that the two stay apart. A numbered list always starts at 1.

```markdown body
- Fruit
  - Apple
  - Pear
- Vegetables\
  in season

1. Prepare
   - Wash
2. Cook

1) Serve
```

An item may be a task, its box after its marker: `[ ] ` for one not done, `[x] ` for one done, in a bulleted or a numbered list, and a list may hold tasks and plain items both. A plain item whose text begins as a box would is written with its brackets escaped, `\[ \]`. The site shows a task with a checkbox the visitor cannot change.

```markdown body read
- [ ] Is the camera allowed here?
- [x] Ask the board
- Keep the answer
```

```html rendered
<ul class="contains-task-list">
<li class="task-list-item"><input type="checkbox" disabled> Is the camera allowed here?</li>
<li class="task-list-item"><input type="checkbox" checked disabled> Ask the board</li>
<li>Keep the answer</li>
</ul>
```

An item's text may hold an image, as a list of logos does, or an image that is a link, its alt text then naming where the link leads. The image is its master, as a figure's ([Images](#images)), and never goes without its alt text.

```markdown body read
- ![The harbour office](../media/quay-3f9a1c2b7d.webp)
- [![The lantern guild](../media/quay-3f9a1c2b7d.webp)](/pages/about-us/)
```

```html rendered
<ul>
<li><img src="../media/quay-3f9a1c2b7d.webp" alt="The harbour office"></li>
<li><a href="/pages/about-us/"><img src="../media/quay-3f9a1c2b7d.webp" alt="The lantern guild"></a></li>
</ul>
```

### Quotes

A quote puts `> ` before each line of its blocks, paragraphs, headings, lists and quotes, and a lone `>` between them. Its citation, who said it, is its last paragraph, after a lone `>`, wrapped whole in raw `<cite>`; it takes the inline elements a heading takes.

```markdown body
> Words worth repeating.
>
> > Said first.
>
> <cite>Ada _Lovelace_</cite>
```

### Code blocks

A code block is fenced with backticks, at least three and more than any run of them in the code, with no info string: a code block has no language. The code is written as typed, with no escapes; spaces at the ends of its lines, and its final newline, are not. It holds text alone, and stands at the top level of the body, never in a quote or a list.

`````markdown body
```
npm ci
npm test
```

````
```
nested
```
````
`````

### Formulas

A formula is LaTeX, as [Temml](https://temml.org) reads it, which the site shows as MathML, drawn by the browser itself. One in the text, an *inline formula*, is its LaTeX between two `$`, `$\pi r^2$`, on the block's one line, a soft line break in it a space; it stands where inline code does ([Inline elements](#inline-elements)). One on lines of its own, a *block formula*, is `$$` on a line, its LaTeX on the lines after it, and `$$` on a line again, without spaces at the ends of its lines or blank lines at its own; it stands at the top level of the body, never in a quote or a list. A type takes them by the names `inline-math` and `block-math`, each by itself. A type that takes neither reads a `$` as text, and one that takes block formulas alone reads `$…$` as text.

**When a `$` opens a formula** follows Pandoc's rule: the LaTeX after it neither starts nor ends with a space, holds no `$`, and is ended by the next `$`, which no digit follows; so "It costs $5 and $10." holds no formula. A `$` that would open one where none is meant is written `\$`, and since a formula ends at the next `$`, written `\$` or not, a `$` before such a `\$` that would open a formula ending there is written `\$` too ([Escapes and fallbacks](#escapes-and-fallbacks)). A digit or another formula right after a formula follows the empty comment, `<!-- -->` ([Escapes and fallbacks](#escapes-and-fallbacks)). An inline formula's LaTeX cannot hold a `$`, not even as `\$`; a block formula's can.

The LaTeX is what Temml reads in its default settings, without the commands it trusts only when told to, such as `\href`, `\url`, `\class`, `\style` and `\includegraphics`, and a block formula's in display mode, where an environment such as `aligned` or `\tag` is read. A file whose formula Temml cannot read is refused, naming what Temml says it cannot read. A formula is numbered by none but itself: no number or reference reaches from one formula to another.

```markdown body read
The area of a circle is $\pi r^2$, and it costs $5 and $10.

$$
\int_0^1 x^2 \, dx = \frac{1}{3}
$$
```

```html rendered
<p>The area of a circle is <math><semantics><mrow><mi>π</mi><msup><mi>r</mi><mn class="tml-sml-pad">2</mn></msup></mrow><annotation encoding="application/x-tex">\pi r^2</annotation></semantics></math>, and it costs $5 and $10.</p>
<div class="kz-math"><math display="block" class="tml-display" style="display:block math;"><semantics><mrow><msubsup><mo movablelimits="false">∫</mo><mn>0</mn><mn>1</mn></msubsup><msup><mi>x</mi><mn class="tml-sml-pad">2</mn></msup><mspace width="0.1667em"></mspace><mi>d</mi><mi>x</mi><mo>=</mo><mfrac><mn>1</mn><mn>3</mn></mfrac></mrow><annotation encoding="application/x-tex">\int_0^1 x^2 \, dx = \frac{1}{3}</annotation></semantics></math></div>
```

The site shows an inline formula as Temml's `math` element in the text, and a block formula as its `math` element with `display="block"`, in a `div` of the class `kz-math`; each keeps its LaTeX in its annotation. A dollar sign that is text, and a formula that is none, read so:

```markdown body
Write \$x$ for a formula, and $x$ for $x$.
```

### Simple tables

A table with one header row, no caption, no note, no footer and no merged cells is a GFM pipe table: a pipe at both ends of each row and one space either side of each cell's text, not padded to its column's width, an empty cell `|  |`. The delimiter row gives each column's alignment, `---`, `:---`, `:---:` or `---:`: none, the start of the line, its centre or its end, so that on a site read from right to left a column aligned to the right stands on the left. A cell takes the inline elements a heading takes, and `\|` for a pipe in its text, a link's text or a link's address.

```markdown body
| Item | Note | Price |
| --- | :---: | ---: |
| Tent | Two \| three people | 120 |
|  | Spare | 5 |
```

The site writes an aligned cell with `data-align`, `start`, `center` or `end`, and no `style`, a simple table's and a structured table's alike, each table in a `div` of the class `kz-table`:

```markdown body read
| Item | Note | Price |
| --- | :---: | ---: |
| Tent | Two people | 120 |
```

```html rendered
<div class="kz-table"><table>
<thead>
<tr>
<th>Item</th>
<th data-align="center">Note</th>
<th data-align="end">Price</th>
</tr>
</thead>
<tbody>
<tr>
<td>Tent</td>
<td data-align="center">Two people</td>
<td data-align="end">120</td>
</tr>
</tbody>
</table></div>
```

### Structured tables

A table with a caption, a note, a footer section or merged cells is an HTML table of one fixed shape: a line for each tag that opens or closes the table and its sections, a line for the caption and one for each row, and no blank line. The caption is the table's title, and stands above it. The caption comes first, then `thead` with its one row of `th` cells, `tbody` and `tfoot`, each only when it has rows, every cell outside the header row a `td`. A cell's attributes are `colspan` and `rowspan`, each only when 2 or more, then `style="text-align: left"`, `center` or `right` when its column is aligned, which say the start of the line, its centre and its end, as a simple table's alignments do. A cell and the caption take the inline elements a heading takes, as HTML: `<strong>`, `<em>`, `<a href>`, `<sup>`, `<sub>`, `<code>` and `<del>`; a link's tag is a raw link's ([Inline elements](#inline-elements)), with `target` and `rel` where it has them. Their characters are written as typed, but `&` as `&amp;` and `<` as `&lt;`, and in an address `"` as `&quot;` too. Nothing in it is read as Markdown, so it takes no Markdown escapes.

```markdown body
<table>
<caption>What we <strong>packed</strong></caption>
<thead>
<tr><th>Category</th><th>Item</th><th style="text-align: right">Price</th></tr>
</thead>
<tbody>
<tr><td rowspan="2">Shelter</td><td>Tent &amp; pegs</td><td style="text-align: right">120</td></tr>
<tr><td><a href="https://example.com/?a=1&amp;b=2">A tarp</a></td><td style="text-align: right">5</td></tr>
</tbody>
<tfoot>
<tr><td colspan="2">Total</td><td style="text-align: right">125</td></tr>
</tfoot>
</table>
```

A note under a table, such as the source of its figures, is the `figcaption` of a `figure` that holds the table, each on a line of its own: `<figure>`, the table in the structured form, `<figcaption>` with the note on one line, and `</figure>`, with nothing else in the figure and no attribute on either tag. The note takes what the caption takes, and no line break; a note and a source are written in that one line. A table with a note has a caption or not, as it has a footer section or not. A note of nothing but spaces, on one line or more, goes, and its figure with it, and a table that then needs nothing of the structured form is a simple table again. Any other figure round a table is refused, by name, one that a blank line splits among them, as is a note over more than one line.

```markdown body
<figure>
<table>
<caption>Prices</caption>
<thead>
<tr><th>Item</th><th style="text-align: right">Price</th></tr>
</thead>
<tbody>
<tr><td>Tent</td><td style="text-align: right">120</td></tr>
</tbody>
</table>
<figcaption>Source: <a href="https://example.com/prices">the price list</a>, 2026</figcaption>
</figure>
```

The site writes the figure with the class `kz-table-figure`, holding the table's box and the note after it, so that a wide table scrolls in its box without its note:

```markdown body read
<figure>
<table>
<thead>
<tr><th>Item</th></tr>
</thead>
<tbody>
<tr><td>Tent</td></tr>
</tbody>
</table>
<figcaption>Source: the price list</figcaption>
</figure>
```

```html rendered
<figure class="kz-table-figure"><div class="kz-table"><table>
<thead>
<tr><th>Item</th></tr>
</thead>
<tbody>
<tr><td>Tent</td></tr>
</tbody>
</table></div><figcaption>Source: the price list</figcaption></figure>
```

### Footnotes

A footnote is GFM's: its mark, `[^1]`, where it is referred to, and its text after the body's last block, `[^1]: …`, one blank line apart. They are numbered 1, 2, 3 in the order of their marks, each marked once. A footnote's text takes the inline elements a paragraph takes, but the footnote mark; a line after a line break in it is indented four spaces. A mark stands in a paragraph, a list's item or a quote, never in a heading, a table or a link's text.

```markdown body
Bees dance[^1] to show the way[^2].

- Nectar[^3]

[^1]: The waggle dance.

[^2]: Towards food, as **the** guide at [example.com](https://example.com/guide) says\
    on its second line.

[^3]: And pollen.
```

### Embeds

Content from another service, such as a video, is its address alone in a paragraph, bare, or in angle brackets, `<…>`, where a bare address would not read back whole. The site shows such a paragraph as the service's player, which loads nothing until the visitor asks for it, when a service of the rule data takes the address in one of its forms; an embed of any other address is refused. A link alone in a paragraph whose text is such an address stays a link: its text is split by the empty comment ([Escapes and fallbacks](#escapes-and-fallbacks)), so that it is no longer the address alone. The services, by their names in the rule data's `embeds`, and the forms of their addresses:

| Service | Its addresses |
|---|---|
| `youtube`, YouTube | A video, `https://www.youtube.com/watch?v=<id>`, with `&t=<seconds>` or not, or `https://youtu.be/<id>`, with `?si=…` and `t=<seconds>` or not; a short, a live video or an embed, `https://www.youtube.com/shorts/<id>`, `/live/<id>` or `/embed/<id>`; a playlist, `https://www.youtube.com/playlist?list=<list>`. `www.` may be `m.` or left out. |
| `vimeo`, Vimeo | `https://vimeo.com/<id>`, also below `channels/<channel>/` or `groups/<group>/videos/`, or with a private video's hash, `https://vimeo.com/<id>/<hash>`; or the player's, `https://player.vimeo.com/video/<id>`, with `?h=<hash>` or not. |
| `screen9`, Screen9 | The address in a video's embed code, `https://qcnl.tv/e/<token>` or `https://api.screen9.com/embed/<token>`, with `?ratio=<height by width>` or not. |
| `loom`, Loom | `https://www.loom.com/share/<id>` or `/embed/<id>`. |
| `spotify`, Spotify | `https://open.spotify.com/<kind>/<id>` of a track, an episode, a show, an album, a playlist or an artist, with `intl-<language>/` or `embed/` before the kind, or `?si=…` after it, or not. |
| `acast`, Acast | An episode: `https://shows.acast.com/<show>/episodes/<episode>`, `https://play.acast.com/s/<show>/<episode>` or `https://embed.acast.com/<show>/<episode>`. |
| `apple-podcasts`, Apple Podcasts | `https://podcasts.apple.com/<country>/podcast/<name>/id<show>`, with `?i=<episode>` or not. |
| `speaker-deck`, Speaker Deck | The address in a deck's embed code, `https://speakerdeck.com/player/<id>`. |
| `datawrapper`, Datawrapper | `https://datawrapper.dwcdn.net/<id>/`, with its version, `<id>/<version>/`, or not, or `https://www.datawrapper.de/_/<id>/`. |
| `codepen`, CodePen | `https://codepen.io/<user>/pen/<pen>`, or `/embed/`, `/full/` or `/details/`. |
| `linkedin`, LinkedIn | A post's address, `https://www.linkedin.com/posts/…-activity-<id>-…`, or `https://www.linkedin.com/feed/update/urn:li:activity:<id>`. |

The exact patterns are the rule data's. An embed has no caption.

A video is marked up in the page's structured data, as a `VideoObject` with its title, thumbnail, day, duration and description, where its service's oEmbed endpoint gives these facts for the address the site embeds by: YouTube's, Vimeo's and Loom's, each video but a YouTube playlist. The rule data says so of each service, by its `video`, `{ "oembed": <the endpoint's address> }`, and of a form that is no video, as a playlist's, by `"video": false`. Screen9's videos are not marked up: its oEmbed endpoint takes the addresses of its console and video site, not the address in a video's embed code, so its `oembed` is `null`, and nothing asks it. Audio and the other services' embeds are no videos, and are not marked up either.

| Service | Its videos in the structured data |
|---|---|
| `youtube`, YouTube | Marked up, but a playlist. |
| `vimeo`, Vimeo | Marked up. |
| `screen9`, Screen9 | Not marked up: no oEmbed endpoint takes the address in a video's embed code. |
| `loom`, Loom | Marked up. |

A video's facts are asked of its service once for each save of its post: the build that takes up a post published or scheduled whose source file has changed since the intake last took it asks each service at once, for five seconds at most, and keeps what it says in the [ledger](#the-post-ids) with the source file's hash, and the intake writes it into the post's content file as `videoFacts`. A build of a post not saved since, the live preview and the check of waiting posts ask nothing, and a post saved before the site took the release that marks videos up has them marked up from its next save. A [coming version](#coming-versions) saved published or scheduled is asked as a post is, and its post's content file holds what the services gave from the build the version goes out in; the save that then brings it into its post's own source file asks nothing, and what was kept for the coming version's file is kept for the post's. A service that gives no day the video was published leaves it the post's publication date: its `date` where its type has one, otherwise the moment it was first published. A video its service refuses, as one that is private or gone, or that it gives no title or thumbnail of, is left out with nothing to say. A service that does not answer in time is warned of on the post, which goes live all the same, without the video in its structured data, until the post is saved again and the service answers ([ADR 0090](docs/adr/0090-mark-up-author-pages-embedded-videos-and-questions-and-answers-in-the-structured-data.md)).

```markdown body
https://www.youtube.com/watch?v=Kz3pQ8vXw1A

https://vimeo.com/76979871

https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT
```

A paragraph that is a link to a video, not the video:

```markdown body
[https<!-- -->://www<!-- -->.youtube.com/watch?v=Kz3pQ8vXw1A](https://www.youtube.com/watch?v=Kz3pQ8vXw1A)
```

### Images

An image is a Markdown image of its master ([Masters](#masters)) alone in a paragraph, its caption, when it has one, on the next line after a line break. The master's address climbs from the file's folder to the content folder's root: `../media/<name>` from a collection's folder, `../../media/<name>` from a folder below it. The alt text, which an image never goes without, is plain text, with `\`, `*`, `` ` ``, `[` and `]` always escaped. The caption takes bold, italic, inline code, superscript and subscript, and the escapes of a line's start.

The site shows such a paragraph as a figure:

```markdown body read
![A lantern on the quay](../media/quay-3f9a1c2b7d.webp)\
The quay _at dusk_
```

```html rendered
<figure><img src="../media/quay-3f9a1c2b7d.webp" alt="A lantern on the quay"><figcaption>The quay <em>at dusk</em></figcaption></figure>
```

An image is drawn as wide as its column lets it, and never wider than its master. One drawn at most a width of its own, its *display width*, such as a diagram or a screenshot saved at twice the size it is meant to be read at, has it as its title, `width=` and a whole number of pixels from 1 to 16383, in double quotes after the address. The site writes its `width` and `height` at that width, by its master's proportions, or its crop's ([Focal point](#focal-point)), and its versions as any other image's, up to its master's width, so that a dense screen draws it sharp ([Masters](#masters)). An image in a gallery keeps its display width, and fills what the design gives it all the same.

An image's title holds its *focal point* too, `focus=` and two fractions with a comma between: `"width=632 focus=0.3,0.6"` ([Focal point](#focal-point)). A writer puts it after the display width, with a space between where it has both, and a reader takes the two in either order. A title that says anything else, or one thing twice, is refused, and so is a display width or a focal point that is not one.

```markdown body read
![A diagram of the flow of work](../media/flow-of-work-8c1e5d2a90.webp "width=632")\
The flow _of work_
```

```html rendered
<figure><img src="../media/flow-of-work-8c1e5d2a90.webp" alt="A diagram of the flow of work" width="632"><figcaption>The flow <em>of work</em></figcaption></figure>
```

### Focal point

An image's *focal point* is what every crop of it keeps: two fractions, `x` of its width from the left and `y` of its height from the top, each from 0 to 1, to the thousandth, so that it holds for the original, the master and every version alike. It is copied into a post with the image from its image library entry, and the post may move it there ([Source files](#source-files)). An image in a body or a gallery has it in its title, `focus=0.3,0.6`; a featured image and a teaser's image as `"focalPoint":{"x":0.3,"y":0.6}`, beside its `src` and its `alt`; and a sharing image as `socialImageFocalPoint`, beside `socialImage`. An image without one has none of these. One that is not two such fractions is refused.

A site's design may draw the images of a context in an aspect ratio of its own, a body's, a gallery's, a hero's or a card's, by `konzilo({ images })` ([`docs/site-design.md`](docs/site-design.md#images-and-galleries-in-a-body)). An image of another ratio is then served there as versions of its crop to that ratio: as large as fits in the image, and centred on its focal point as far as the image's edges allow, or on its middle where it has none, scaled to the context's widths, with `width` and `height` in the crop's ratio, so that no pixel outside the crop is sent. An image in that ratio already is not cropped. The sharing image a page's head names is cropped to 1.91:1 so, 1200 × 630, around the focal point of the image it is made of. The lightbox shows the whole image, and an SVG is never cropped. The reader holds the point as the figure's own data, and renders no more of it:

```markdown body read
![A lantern on the quay](../media/lantern-2d4f6a8c0e.webp "focus=0.3,0.6")
```

```html rendered
<figure><img src="../media/lantern-2d4f6a8c0e.webp" alt="A lantern on the quay"></figure>
```

### Galleries

A gallery is its images, each in the form of an image, on lines of their own in one paragraph, and its own caption, when it has one, on the last line. The line after an image is its caption, after a line break; or the next image, or the gallery's caption, after a plain newline.

```markdown body read
![A red barn](../media/red-barn-faf546aae9.webp)
![A lake at dawn](../media/lake-at-dawn-500a71b248.webp)\
At dawn
A farm in summer
```

```html rendered
<figure class="kz-gallery"><figure><img src="../media/red-barn-faf546aae9.webp" alt="A red barn"></figure><figure><img src="../media/lake-at-dawn-500a71b248.webp" alt="A lake at dawn"><figcaption>At dawn</figcaption></figure><figcaption>A farm in summer</figcaption></figure>
```

### Post lists

A post list, a list of posts the site picks at every build, is the leaf directive `::post-list{…}` alone on its line. Its attributes come in this order, each only when it is not at its default: `type`, the post type it lists, required; `include` and `exclude`, terms as `<taxonomy>:<slug>,<slug>`, taxonomies apart by a space, on a site in several languages each term by its slug in the language of the post the list sits in; `where`, conditions on fields, `<field><op><value>` apart by `;`, a field of the type `post` with `=` and `!=` alone, by a chosen post's content file or `this` ([Posts that choose posts](#posts-that-choose-posts)); `order`, `direction`, `offset` (0 by default) and `number` (10 by default, at most 100); `leaveOutThis` and `leaveOutShown` (`true` by default); `pages` (`false` by default), `true` for the one list in a post that has pages of its own, at the post's address and `<address>page/<n>/`; `firstPage` (`false` by default), `true` for a list shown on the first page of that list with pages alone, which the list with pages itself does not take; `presentation`, one the site description declares, required; `empty`, the text shown when no post matches; then the options of the presentations, in the order the site description declares them. [ADR 0039](docs/adr/0039-write-a-post-list-as-a-directive-evaluated-at-every-build.md) gives each attribute's values.

A body's lists are evaluated in the order they are written, those in a component at any depth among them, so a list that leaves out the posts shown leaves out the posts of its type that the lists written above it showed, wherever each stands. A list in a component counts in its place whether the component shows its body or not.

On each later page of a post's list with pages, every other list shows its first slice again, but for a list with `firstPage`, which is not shown there. It still leaves out its posts from the lists below it, as on the first page, so each page of the list with pages holds the same posts whether or not the lists above it are shown. On a post without a list with pages, `firstPage` changes nothing.

A list whose `order` is `related` takes no `direction`, and lists the posts that share a term with the post it sits in, as the recommended reading under a post ranks them ([ADR 0070](docs/adr/0070-rank-related-posts-by-shared-topics-and-category-times-a-freshness-that-halves.md)): in a list of articles, a point for each topic a post shares and half a point for the same category, its authors none; in a list of another type, a point for each term it shares, of any taxonomy. Each score is multiplied by the post's freshness, 2^(-age / half-life), its age from its date to the build and the half-life in days `related.halfLife` in the site settings ([The site settings](#the-site-settings)), unless `related.freshness` is `false`; a post without a date is not decayed. The highest comes first, then the newest, then by title, and a post that scores nothing is not listed. Since every post ages alike, the order is the same whenever the site is built.

Such a list ranks by the terms the post it sits in holds, so the post's own type must take a taxonomy that scores in it: in a list of articles, topics or the category, in a list of another type, one of that type's taxonomies. A post whose type takes none would always show an empty list, and is refused. The built-in page takes no terms, so a site that wants a related list on a page gives the page a field of topics of its own in the site description, and the list ranks the articles by the page's topics:

```json
"page": { "fields": { "topics": { "taxonomy": "topics" } } }
```

A post whose type takes such a taxonomy but which holds no term of it is published; its list shows nothing, or its `empty` text. The 404 page ([The 404 page](#the-404-page)) holds no terms, whatever its post's type takes, so a related list in its body would always list nothing, and refuses the post chosen as the 404 page.

```markdown body
::post-list{type="article" include="category:news" number="3" presentation="rows" group="year"}

::post-list{type="article" order="title" presentation="cards"}
```

The three newest articles in News, shown on the first page alone, above a list with pages of every article, which leaves the three out of each of its pages:

```markdown body
::post-list{type="article" include="category:news" number="3" firstPage="true" presentation="cards"}

::post-list{type="article" pages="true" presentation="rows"}
```

The site's design shows a list by the presentation it names, a component that is given the posts of the page it shows, the presentation's options as the list sets them, the text for a list that matches nothing, the pager of a list with pages, and what the whole list holds, in the page's language: its type, how many posts it matches on all its pages, after its offset and what it leaves out, and the terms those posts hold in each of the type's taxonomies, each with how many of them hold it ([`docs/site-design.md`](docs/site-design.md#what-a-site-gives-the-integration)). Which rows of terms a list that filters shows is an option the site declares for its presentation. A taxonomy's key in a query, in such a row and on the search page, is the taxonomy's name, `category`, `topics` or `authors`.

A directive's name follows `::` for a leaf, a directive with no body, and `:::` for a container, which holds blocks, then a blank line, the blocks, a blank line and its closing fence, a colon more than any fence inside. Its attributes are `name="value"`, apart by a space, a value with `&`, `"` and `}` written as `&amp;`, `&quot;` and `&#125;`, and a line feed and a carriage return as `&#10;` and `&#13;`. The rule data registers each directive the core knows, the post list, the [form](#forms) and the [right to object](#the-right-to-object), and a site adds [its own](#a-sites-own-components); a directive neither registers reads as its text, and the intake escapes every colon that would begin one ([Escapes and fallbacks](#escapes-and-fallbacks)).

### Forms

A form, one of those the site description declares under `forms`, is the leaf directive `::form{name="…"}` alone on its line. Its attribute `name`, required, is the form's name; a file that names a form the site description does not declare is refused, naming the form; a post refused so keeps its last file, which the site shows without the form, and the site's build warns of it. What the form asks, its fields, and its texts are not in the file: the site shows the form the site description declares, as its design renders it; its button says the `button` text the description gives the form, one text or one by locale, or else the site's word for sending. On a site in several languages the form's `label`, its name to visitors and editors, and each field's `label`, `help` and `options` are each one text too, or one by locale, `{ "en_GB": "Topic", "sv_SE": "Ämne" }`, every language given, an option one text or one such object; a page draws each in its own language, and a submission keeps the words of the page it was sent from, beside its language. Where the form lists `button` under its `editable`, a file may give the button a text of its own where it places the form, the attribute `button`, after `name`, some text other than white space, in the post's language; a file that gives it where the form does not list it is refused, naming the form, and the site shows the form's own text where a post's last file still gives one. `button` is the one text an editor may change yet. A field's label there, each language's by itself, may hold links, written as Markdown links, `I have read the [privacy policy](/privacy-policy/)`, and nothing else of Markdown, each to an address a menu's entry may have, as *A link's address* says of a body's; the form draws each link, one to a path on the site below the site's base as a body's is, and a submission, its mail and its CSV keep the label's words without them.

```markdown body
Write to us, and we answer within a day.

::form{name="contact"}
```

The contact form lists `button` under its `editable`, so a post may give it a text of its own:

```markdown body
Book a call, and we ring you within a day.

::form{name="contact" button="Book the call"}
```

### The right to object

The right to object to the counting of visits, which a site that counts them without storage before consent offers its visitors, is the leaf directive `::consent-objection` alone on its line, with no attributes and no label. A site counts so where its site description declares the departure `statisticsWithoutStorageBeforeConsent` under `consent`. There the site shows the consent's own control in its place, as the consent's dialog has it under statistics: a paragraph that explains the counting, whose link objects, and once the visitor objects, a paragraph whose link takes the objection back, all of it hidden while the visitor allows statistics. A privacy policy places it beside what it says of the counting. A site that counts no visits so shows nothing in its place, and the intake warns of it in the post. What the paragraphs say is in the site settings' consent texts, not in the file, and a page's Markdown alternate leaves the control out.

```markdown body
We count the visits to these pages, and store nothing in your browser to do so.

::consent-objection
```

### Konzilo's components

Konzilo has components of its own, which every site has without declaring them: directives a body holds, each drawn by Konzilo with the site's design ([ADR 0100](docs/adr/0100-draw-every-sites-components-in-konzilo-and-take-its-look-from-a-design-an-admin-imports.md)). Which of them a type's posts may hold, its `elements` says, as for every body element.

| Component | Written as | Its settings |
|---|---|---|
| A hero, with the page's heading | `:::hero` | `surface`, `height`, `logoColors` |
| A section | `:::section` | `surface`, `anchor`, `body`, `align`, `type` |
| A fact box | `:::aside` | `anchor` |
| A callout, a message a reader should not miss | `:::callout` | `status`, `style` |
| A sidenote, a short note beside the text | `:::sidenote` | |
| A styled list, round a list | `:::list`, in `elements` as `list-directive`, since Markdown's list is `list` | `type`, `markers`, `colors` |
| Cards, one from each heading | `:::cards` | `type`, `markers`, `picture`, `symbol` |
| An accordion, one item from each heading | `:::accordion` | `first`, `expand` |
| Tabs, one from each heading | `:::tabs` | |
| A table of contents of what it holds | `:::toc` | |
| A choice, one answer from each heading | `:::choice` | |
| An eyebrow, a line above a heading | `::eyebrow[Text]` | |
| Small print | `::small[Text]` | |
| Breadcrumbs, the page's place on the site | `::breadcrumbs` | |

The first eleven are containers, which hold blocks: each an element the type takes, images and other components among them, with a blank line after the opening fence and before the closing one, and a fence one colon longer than the longest fence inside it. The last three are leaves, on a line of their own, and the label of `eyebrow` and `small` holds the inline elements of a heading. A setting at its default is left out, and the others are written in the order above. Konzilo's declarations, `src/format/konzilo-components.json`, hold each setting's values, what an editor reads for each, such as *Warning* for a callout's `warning`, and the reasons a component is refused for what it holds, such as cards with no heading to begin a card at. A file holds the value, never what an editor reads for it.

`::breadcrumbs` in a hero shows nothing where the page has its breadcrumbs above it already, over its title or in a hero before it.

A callout's first heading is its title. Its `status` is `info`, the default, `success`, `warning` or `error`, and its `style` `filled`, the default, or `outlined`; a callout with no heading is titled by its status. A sidenote belongs to the block before it, and holds paragraphs, with a heading first where it has one, and no other block. Any other is refused, naming the block to move out of it.

A section on its raised surface, holding an eyebrow, a heading and a styled list:

```markdown body site=components read
::::section{surface="raised"}

::eyebrow[Opening _hours_]

## Every day

:::list

- From 10 to 18
- Closed on midsummer's eve

:::

::::
```

```html rendered
<div data-directive="section" data-surface="raised" data-align="start"><div data-directive="eyebrow">Opening <em>hours</em></div><h2>Every day</h2><div data-directive="list"><ul>
<li>From 10 to 18</li>
<li>Closed on midsummer's eve</li>
</ul></div></div>
```

Under `componentLabels`, by a component's name, a site gives one of Konzilo's labels of its own: the component's `label`, and under `attributes` a setting's `label` and, by the value, those of its values, `valueLabels`, each one text for every language, or one by interface language, which takes the place of Konzilo's in that language alone. The texts of the reasons it is refused for are given there too, under the component's `reasons` ([What a component's check gives](#what-a-components-check-gives)). Labels for a component Konzilo does not have, or for a setting, a value or a reason the component does not have, are refused.

A site changes none of Konzilo's declarations. One that draws a component in its own way names its own drawing in the integration (`docs/site-design.md`), and the component keeps its name, its settings and what it is refused for, so no post is written anew.

### A site's own components

A site declares components of its own in its site description, under `components`, each by the name of its directive, which begins with `site-`, such as `site-booking`. No name of Konzilo's begins so, so a component a later release of Konzilo brings never meets one of the site's, and a name without it is refused, naming the component. Each has its `label`, the name an editor reads; its `form`, `leaf`, a directive on a line of its own, or `container`, around blocks; its `body`, a leaf's `none` or `text`, a label in brackets after its name, or a container's `blocks`; and its `attributes`, each by its name in camelCase, with its `type`, `string`, `integer`, `boolean` or `dataset`, the `values` it takes or a `pattern` of them, its `default` or `required`, the `label` an editor reads, the `valueLabels` they read for its values, and the `refusal`, the site's words for a value it does not take, with `{value}` for the value. `valueLabels` holds a label by the value, for all of the `values` or some of them, each one text for every language, or one by interface language, as a `label` is: the editor's menu and buttons show it in place of the value, which the file still holds, and show a value with no label as it stands. A label for a value that is none of the `values` is refused. An attribute of the type `dataset` takes as its values the names of the datasets the site declares ([Datasets](#datasets)), which the editor offers by their labels, so it has no `values`, `valueLabels`, `pattern`, `default` or `refusal` of its own; a post whose component names a dataset the site does not declare is refused, naming the post, the component and the datasets the site declares, as one that names an undeclared form is. A container may say `"questions": true`: it holds questions and answers, which the page's structured data names, each heading at the level of its first heading an item, with the blocks after it up to the next such heading, what stands before its first heading in no item. Konzilo's accordion says so. Where every item's heading ends in a question mark, `?`, `？` or `؟`, the page is an `FAQPage` beside what else it is, and each item a question, its heading's text the question and its blocks' the answer, at any depth of the body, several such components on a page giving one list, and one within another's answer part of that answer alone ([ADR 0090](docs/adr/0090-mark-up-author-pages-embedded-videos-and-questions-and-answers-in-the-structured-data.md)).

A component of the site's own is a body element by its name, which a type's `elements` names, and is written as Konzilo's are. Its attributes are written in the order the site description declares them, one at its default left out, and a value it does not take is refused, in the site's words where it gives a `refusal`. It may stand in Konzilo's containers, and Konzilo's components in its own.

`componentChecks` names the JavaScript module that checks what a component of the site's own holds beyond its attributes, by its path in the site repository, from its root, such as `component-checks.js`: its export `componentProblems(name, attributes, blocks)` gives the reasons the site cannot publish a component, and the post is refused for each ([What a component's check gives](#what-a-components-check-gives)). It is asked only of the site's own: Konzilo checks its own components itself. The module may import what the site's packages export, but `componentChecks` names no package's module itself.

A site with two components of its own, a booking and a price, beside Konzilo's, and a label of its own for Konzilo's fact box:

```json site-description=components
{
  "language": "en_GB",
  "images": { "smallestWidth": 400, "displayWidth": 1280 },
  "components": {
    "site-booking": {
      "label": { "en": "Booking", "sv": "Bokning" },
      "form": "container",
      "body": "blocks",
      "attributes": {
        "room": {
          "type": "string",
          "label": { "en": "Room", "sv": "Rum" },
          "values": ["any", "large"],
          "valueLabels": {
            "any": { "en": "Any room", "sv": "Vilket rum som helst" },
            "large": { "en": "The large room", "sv": "Stora rummet" }
          },
          "default": "any"
        }
      }
    },
    "site-price": { "label": { "en": "Price", "sv": "Pris" }, "form": "leaf", "body": "text" }
  },
  "componentLabels": {
    "aside": { "label": { "en": "Good to know", "sv": "Bra att veta" } }
  },
  "types": {
    "page": {
      "collection": "pages",
      "address": "/{slug}/",
      "elements": ["paragraph", "heading", "list", "section", "aside", "eyebrow", "list-directive", "site-booking", "site-price"]
    }
  }
}
```

A booking of the large room, with its price, in one of Konzilo's sections:

```markdown body site=components read
::::section

## The large room

:::site-booking{room="large"}

Holds forty people.

::site-price[1,200 kronor a _day_]

:::

::::
```

```html rendered
<div data-directive="section" data-surface="page" data-align="start"><h2>The large room</h2><div data-directive="site-booking" data-room="large"><p>Holds forty people.</p><div data-directive="site-price">1,200 kronor a <em>day</em></div></div></div>
```

#### What a component's check gives

`componentProblems(name, attributes, blocks)` is called for each of the site's own components a body holds: `name` is the directive's name, `attributes` the settings written on it, by name, each of its type, and `blocks` what a container holds, as the core's model of a body has it, none for a leaf. It gives a list of reasons, an empty one where the component can be published as it is.

A reason is one of two shapes. A text is words an editor reads, shown as they are whatever the interface language, and its refusal stands on the component. An object gives the reason by name, with what it is about and what would put it right. Only its `name` is needed:

- **`name`**, the reason's name: lowercase letters, digits and hyphens, starting with a letter, such as `numbered-picture`. The component declares the reason's texts by it, under `reasons`.
- **`values`**, what fills those texts: an object of texts and numbers, by the key a text names as `{key}`.
- **`attribute`**, the setting the reason is about, by the attribute's name: a setting the component declares, or, where `block` names a block, a setting that block declares, which is then a directive, a component or one of the core's. A post list's settings are its attributes and the options of the presentation it names. The refusal then names the setting and says where in the body it is written.
- **`block`**, the block within the component the reason is about, by its place among `blocks`: a text of whole numbers, from 1, with a `.` between them. `"2"` is the second of `blocks`, and `"2.1"` the first of what that block holds, at any depth. A container holds its blocks, `children`, a quote its blocks, `children`, a list its items, `items`, and an item the items of the list within it, `list.items`. A table's rows and cells have no place of their own. The refusal then stands on that block, by the block's own path and line, where one in words alone stands on the component, and `attribute` is then a setting of that block's.
- **`acts`**, what would put it right: a list of acts, each one of the five a field knows how to do, and never code. An act is done to the component, or to the block its **`path`** names, a place as `block` is, and is one that can be done to that block:
  - `{ "act": "set", "attribute": "surface", "value": "page" }` sets a setting to a value. The block it is done to is a directive that declares the setting, and the value is one the setting takes: a text for a setting of the type `string` or `dataset`, a whole number for `integer`, and true or false for `boolean`; one of the setting's `values` where it declares them; for a setting that names a form or a dataset, one the site declares; and a value its `pattern` matches where it has one.
  - `{ "act": "unset", "attribute": "picture" }` takes a setting out. The block it is done to is a directive that declares the setting and does not need it: a `required` setting is never taken out.
  - `{ "act": "add", "block": "heading", "at": 1 }` adds a block to what a container holds: the component, or the component at `path`, whose `body` is `blocks`. `block` is the new block's element, as a type's `elements` names it, so a component by its own name, and Konzilo's styled list by `list-directive`, and one the container takes. `at` is the place it takes among the blocks held there, counted as `block` counts, from 1 to one past the last, or `"start"` or `"end"`. `attributes` gives the new block its settings, by name, where it is a directive: each a setting it declares, on a value the setting takes, as `set` is held to.
  - `{ "act": "level", "path": "2", "level": 2 }` puts a heading on a level. The block at `path` is a heading, and the level one a heading takes, 2 to 6.
  - `{ "act": "unmark", "path": "1", "mark": "strong" }` takes every mark of one kind out of a block's text, which keeps its words: `strong`, `em`, `s`, `sup`, `sub`, `a` or `code`. The block it is done to holds text: a paragraph, a heading, a list's item, or a leaf component whose `body` is `text`.

In the editor, the structure field tells such a refusal in the form of the block it stands on, under the label of the setting it is about, with one button for each of its acts. A button does its act as the field's own form would: a setting set to the value it has by default leaves the directive without it; a block is added as the field adds one, a paragraph, a list of one item or a component with a first text to write over, and a heading on level 3; and a mark is taken out of a text written in the forms of [Inline elements](#inline-elements). An act that would change nothing has no button, and neither has an `add` of an element the field makes no block of, such as an image, which an editor chooses from the library.

A place is counted among `blocks` as the check is handed them. A block the core has refused already, such as a heading on a level the type does not take, is not among them, and neither is an empty comment. The core gives each place as the body's own path, which counts those too, so a check needs to know nothing of them.

Anything else is a fault in the check: the site refuses the post, or the page, whose body holds the component, alone, and the log of the build, and of the live preview, names the file and the component and says what is wrong:

- a list that holds anything but texts and such objects, a reason with no name, and a key that is none of the five;
- a reason by a name the component declares no texts for, and a text of its three, in any language it is given in, with a `{key}` the reason's `values` have no value for;
- an `attribute` that the component, or the block at `block`, does not declare, and one of a block that is no directive;
- a `block` or a `path` the component holds no block at;
- an act that is none of the five, or holds a key its kind does not have, a function among them;
- a `set` or an `unset` done to a block that is no directive, or of a setting it does not declare; a `set` to a value the setting does not take; and an `unset` of a setting the block needs;
- a `level` done to a block that is no heading, the component among them, or to a level a heading does not take;
- an `add` done to a block that is no container, of a block the container does not take, at a place further than one past the last, or with `attributes` the new block does not declare or on values they do not take;
- an `unmark` done to a block that holds no text, such as a container, a whole list or a code block.

An act is held to the components and the rule data, and not to the post: a check is not told the post's type, so a block it adds may be one that type does not take, which the site then refuses in its turn.

A component declares **`reasons`**, the texts of the reasons its check gives by name, each by the reason's name: **`short`**, a short name of a few words, with no full stop; **`what`**, what is wrong; and **`how`**, what to do. A reason has all three, each one text for every language, or one by interface language, British English, `en`, among them, as a label is. `{key}` in a text is where the reason's value by that key goes, and a reason gives a value for every key its texts hold, in whichever language. The editor tells a reason by its texts in the interface language, each in British English where that language has none, and the command line and the build log tell it in British English, what is wrong and then what to do. Konzilo's components declare theirs so too. Under `componentLabels`, by the component's name and then `reasons`, a site gives a reason of one of Konzilo's texts of its own over Konzilo's, any of the three, as it gives labels: one text for every language, or one by interface language, which need not give British English.

The editor runs no component's check, Konzilo's no more than a site's. It has such a reason from the live preview's answer to each draft, and each refusal carries its reason's texts with it, so the editor tells it in the interface language with nothing else of the site's.

A site whose steps, a component of its own, have a check, with the texts of the two reasons it gives:

```json site-description=reasons
{
  "language": "en_GB",
  "images": { "smallestWidth": 400, "displayWidth": 1280 },
  "components": {
    "site-steps": {
      "label": { "en": "Steps", "sv": "Steg" },
      "form": "container",
      "body": "blocks",
      "attributes": {
        "markers": { "type": "string", "label": { "en": "Markers", "sv": "Markörer" }, "values": ["numbers"] },
        "picture": { "type": "string", "label": { "en": "Picture", "sv": "Bild" }, "values": ["behind"] }
      },
      "reasons": {
        "numbered-picture": {
          "short": { "en": "Picture behind numbered steps", "sv": "Bild bakom numrerade steg" },
          "what": {
            "en": "Numbered steps have no picture behind them, so the picture of each of the {steps} steps would be left out.",
            "sv": "Numrerade steg har ingen bild bakom sig, så bilden i vart och ett av de {steps} stegen skulle utelämnas."
          },
          "how": {
            "en": "Take out the picture, or the markers.",
            "sv": "Ta bort bilden eller markörerna."
          }
        },
        "before-first-heading": {
          "short": { "en": "Block before the first step", "sv": "Block före första steget" },
          "what": {
            "en": "Each step begins at a heading. This block stands before the first heading, so it belongs to no step and would be left out.",
            "sv": "Varje steg börjar vid en rubrik. Det här blocket står före den första rubriken, så det hör inte till något steg och skulle utelämnas."
          },
          "how": {
            "en": "Add a heading above it, or move it into a step.",
            "sv": "Lägg till en rubrik ovanför det, eller flytta in det i ett steg."
          }
        }
      }
    }
  },
  "componentChecks": "component-checks.js",
  "types": {
    "page": {
      "collection": "pages",
      "address": "/{slug}/",
      "elements": ["paragraph", "heading", "site-steps"]
    }
  }
}
```

Its check, `component-checks.js`:

```js component-checks site=reasons
export function componentProblems(name, attributes, blocks) {
  if (name !== 'site-steps') return [];
  const reasons = [];
  const headings = blocks.filter((block) => block.type === 'heading').length;
  if (attributes.markers === 'numbers' && attributes.picture === 'behind') {
    reasons.push({
      name: 'numbered-picture',
      values: { steps: headings },
      attribute: 'picture',
      acts: [{ act: 'unset', attribute: 'picture' }, { act: 'unset', attribute: 'markers' }],
    });
  }
  const first = blocks.findIndex((block) => block.type === 'heading');
  blocks.slice(0, first === -1 ? blocks.length : first).forEach((block, at) => {
    reasons.push({
      name: 'before-first-heading',
      block: String(at + 1),
      acts: [{ act: 'add', block: 'heading', at: at + 1 }],
    });
  });
  return reasons;
}
```

A page of that site that is refused for both reasons:

```markdown refused-body site=reasons
Three steps.

:::site-steps{markers="numbers" picture="behind"}

How we work.

## Listen

We begin by listening.

## Build

Then we build.

:::
```

The first refusal stands on the steps, block `2`, and is about the setting `picture`, written on line 3 from column 33, with two acts, each done to block `2`: `picture` taken out, or `markers`. The command line reads *Numbered steps have no picture behind them, so the picture of each of the 2 steps would be left out. Take out the picture, or the markers.* The second stands on the paragraph within them, block `2.1`, on line 5, with one act: a heading added to block `2` at place 1. An editor whose interface is in Swedish reads its short name as *Block före första steget*.

### Inline elements

Within a block's text, by their names in the rule data's `inline`:

| Element | Its name | Written as |
|---|---|---|
| Bold | `strong` | `**bold**` |
| Italic | `em` | `_italic_`, or `*italic*` where a letter or a digit touches the run: `un*believ*able` |
| A link | `a` | `[text](address)`, or `[text](<address>)` when the address holds a space or a parenthesis; raw `<a>` when the link opens in a new tab or carries `rel`, below |
| Superscript | `sup` | Raw `<sup>2</sup>` |
| Subscript | `sub` | Raw `<sub>2</sub>` |
| A line break | `br` | A backslash at the end of the line |
| Inline code | `code` | `` `code` ``, between the shortest run of backticks the code does not hold, with a space inside each end where the code starts or ends with a backtick, or starts and ends with a space |
| An inline formula | `math` | `$\pi r^2$`, in a type that takes `inline-math` ([Formulas](#formulas)) |
| Strikethrough | `s` | `~~struck~~` |
| A footnote's mark | `footnote` | `[^1]` ([Footnotes](#footnotes)) |

A non-breaking space is the character itself, U+00A0, never `&nbsp;`.

```markdown body
Some **bold**, _italic_, un*believ*able, `npm test`, ~~old~~ new, H<sub>2</sub>O and E = mc<sup>2</sup>.

It weighs 10 kg.\
On a line of its own.

The shell runs `` echo `date` `` first.
```

**A link's address** is `http://` or `https://`, `mailto:`, `tel:`, or a path on the site, `/…`, never `//`, nor `/\`, which a browser reads as `//`. A link to another post of the site is its target's current address, a path, and a link to a heading's anchor that address with `#<anchor>`; so is a link to a term of a taxonomy with an address, its page's current address.

```markdown body
Read [the guide](https://example.com/guide), [about us](/pages/about-us/), [our team](/pages/about-us/team/#the-start), [write](mailto:hello@example.com), [call](tel:+46701234567) or see [Lund](<https://example.com/wiki/Lund_(city)>).
```

**A link that opens in a new tab, or carries `rel`,** is raw `<a href="…" target="_blank" rel="…">` around its text, which stays Markdown, and `</a>`: `href`, then `target`, then `rel`, each only when the link has it, `&` and `"` in a value as `&amp;` and `&quot;`. `target` is `_blank` alone; `rel` holds one or more of `noreferrer`, `noopener`, `nofollow`, `sponsored` and `ugc`, each once, apart by a space.

```markdown body
Read <a href="https://example.com/guide" target="_blank" rel="noopener">the **guide**</a> first.

An <a href="https://example.com/" rel="nofollow sponsored">advertiser</a>.
```

### Escapes and fallbacks

A character is written as typed, with no smart punctuation, but where Markdown would read it as more. Then a backslash goes before it, as few as needed:

- `\`, `*` and `` ` `` always; `_` outside a word (`snake_case` stays);
- `&` before what reads as a character reference (`\&copy;`), and `<` before what reads as a tag (`\<b>`);
- at the start of a line, `#`, `>`, `-`, `+` and `*`, and the `.` or `)` after a number (`2024\. A year`);
- a colon that would begin a directive: before a name no colon follows, unless a colon comes right before it (`10\:30`, `a\:b`, but `:smile:` stays), and at a line's start before two or more colons (`\::x`);
- a `$` beside another `$`, and one that would open a formula, in every type, since the site reads every file's formulas ([Formulas](#formulas)): `\$x$`, but `$5 and $10`.

Code, inline code, a formula and a structured table take none, but a `|` in a formula in a table's cell, `\|`.

```markdown body
2\*3\*4, \`code\`, a back\\slash, snake_case and \_emphasis\_.

\&copy; but AT&T, and \<b>not bold\</b> but 1 < 2.

\# not a heading, at 10\:30.

2024\. A good year.
```

Where the minimal form does not read back as the content, the block takes a *fallback*, each level adding to those below it, the block's own alone:

1. **The empty comment.** What GFM would make a link of itself, an address or an email address in the text, is split by an empty HTML comment, which no page shows: `www<!-- -->.example.com`, `https<!-- -->://…`, `name<!-- -->@example.com`. A formula that a digit or another formula follows ends with one: `$n$<!-- -->2`.
2. **Strict escaping.** `[`, `]`, `!`, `~`, `|` and `$` too, `=` and `-` at a line's start, a `#` that ends a heading, and every colon before a letter or a digit.
3. **Raw emphasis.** Bold and italic that Markdown cannot close as `**` and `_` are raw `<strong>` and `<em>`, and strikethrough raw `<del>`.

```markdown body
Visit www<!-- -->.example.com or mail hello<!-- -->@example.com.

The \~\~old\~\~ price and the \~new\~ one.

Plural <strong>"quote"</strong>s look odd.
```

## Masters

A *master* is an image as the site shows it, made from the original an editor uploaded, in the content folder's `media/`:

- **Its format.** A JPEG, PNG or still WebP becomes a WebP at quality 90, its longest side at most 2520 pixels, upright, in sRGB and without metadata. An original that is a lossless WebP, as an image the editor uploads with *Lossless compression* is, becomes a lossless WebP: a master says it is lossless as its original does, by its own encoding, its picture in a `VP8L` chunk where a lossy one's is in `VP8 `, which `isLosslessWebp()` in [`src/format/originals.js`](src/format/originals.js) reads. An SVG stays an SVG, checked and optimised, which the site shows as it is: no script, event handler, `javascript:` address, `foreignObject` or reference outside itself, no more than 200 elements inside one another or 1,000 attributes on one, and nothing the site's build could not draw. An original no master can be made of, since its file is not whole, has more than 268 million pixels or takes more memory or time to open than there is for one, is refused where it is named.
- **Its name**: its original's stem, a hyphen, the first ten hexadecimal digits of the original's SHA-256, and `.webp` or `.svg`. The original's stem is its file name without its extension and without a trailing hyphen and ten hexadecimal digits, as the editor ends the name of an upload, in lowercase words joined by hyphens, letters without their accents, at most 60 characters, or `image` where nothing is left: `Harbour At Dusk.jpg` and `harbour-at-dusk-3f9a1c2b7d.webp` both give `harbour-at-dusk-` and the original's own hash. One original is one master, whichever posts and settings show it, and every content file that shows it names the same master, so a post's new slug leaves its images' names as they were. The site's logo and its icon are the exception, with the stems `logo` and `site-icon`, which a web manifest and the icon links name. The same original always gives the same name and the same bytes.
- **How a file names it**: by its address from the file's folder, `../media/<name>` in a post's file or a term's in a collection's folder, `../../media/<name>` one folder below, `media/<name>` in `settings.json`, `start.<type>.md` and `not-found.md`, at the content folder's root, and `../media/<name>` in `settings/<tag>.json`, `start/<tag>.<type>.md` and `not-found/<tag>.md`.

## Documents

A *document*, such as a report, a price chart or a scanned letter, is a file an editor added to the document library, a PDF, a JPEG, a PNG or a WebP, published in the content folder's `documents/` while a published post names it, and taken off when none does. An image document is a file to open, as a PDF is, and never drawn on a page:

- **Its file**, `documents/<slug>.<type>`, holds the bytes of the original the editor uploaded, as they are, `<type>` its type by its first bytes, `pdf`, `jpeg`, `png` or `webp`. Its address, `/documents/<slug>.<type>`, is by the document's own slug, which its entry in the document library gives, and its type, and holds no hash: a corrected file, which keeps its type, is written again at the same address, and no post's file changes with it.
- **Its facts**, `documents/<slug>.json`, are what a template shows of it beside a link: `title`, the document's title, a text, or on a site in several languages a value by locale where its entry gives one; `type`, `"pdf"`, `"jpeg"`, `"png"` or `"webp"`, which its file's name ends in; `size`, the file's size in bytes; `pages`, its page count, or `null` where its entry gives none, as an image's always is; `hash`, the file's SHA-256, which changes with every correction; and `cover`, its picture, `{ "src", "alt" }`, a master named from `documents/`, `../media/<name>` ([Masters](#masters)), and its alt text, empty by default, since the document's title stands beside it, or `null` where it has none, as an image's always is.
- **What names it**: a post's field of the type `document`, which holds its address ([The frontmatter](#the-frontmatter)), and a link in a post's body, `[text](/documents/<slug>.<type>)`, a plain link to its address, with no fragment, which a page follows with the document's type and size from its facts. A menu entry and a setting name none. A draft and a scheduled post name nothing that is published, so a document goes public in the same build as the first post that names it, and never before. A [coming version](#coming-versions) names nothing that is published either, until it goes out: what only it names goes public in that build, and what its post named and it does not leaves the site in it, as when a published post's file stops naming it.
- **Its old addresses** are rules of the site's in `redirects.json` ([The redirect rules](#the-redirect-rules)), from where the ledger says it was live: a document published at a new slug leaves each address it had leading to the new one, with 301, and one that no published post names any longer leaves each address it had answering 410, for good. Neither is written where a rule of the site's, a pattern among them, or a post answers that address, and an address where a document was never live has no rule, and answers 404. A document the content folder holds is a file of the site's, above every rule at its address.
- **On the public site** a build puts each document the content folder holds into the release at its address, and the web server serves it with its own headers, `Content-Type` of its type, `application/pdf`, `image/jpeg`, `image/png` or `image/webp`, `X-Content-Type-Options: nosniff`, a bare `Content-Security-Policy: sandbox`, `Content-Disposition: inline; filename="<slug>.<type>"` and `Cache-Control: public, no-cache`, and a strong ETag of its `hash`, so that a browser and a cache ask again each time and a correction is never missed. An unchanged document is the same file in two releases.

These examples are of a site whose reports name their documents:

```json site-description=documents
{
  "language": "en_GB",
  "images": { "smallestWidth": 400, "displayWidth": 1280 },
  "types": {
    "report": {
      "label": "Report",
      "plural": "Reports",
      "collection": "reports",
      "address": "/reports/{slug}/",
      "elements": ["paragraph"],
      "fields": {
        "date": {},
        "file": { "label": "File", "type": "document", "control": "document", "most": 1 },
        "annexes": { "label": "Annexes", "type": "document", "control": "document" }
      }
    }
  }
}
```

```json file=documents/annual-report-2026.json site=documents
{
  "title": "Annual report 2026",
  "type": "pdf",
  "size": 2418204,
  "pages": 48,
  "hash": "5e2b7c0d91a4f3e8b6c2d7a9e0f1b3c5d8e4a6f2b9c1d3e7a0f5b8c2d4e6a9f1",
  "cover": {
    "src": "../media/annual-report-2026-cover-a1b2c3d4e5.webp",
    "alt": ""
  }
}
```

An image document's facts, a chart the report names as an annex, with no pages and no cover:

```json file=documents/price-chart-2026.json site=documents
{
  "title": "Share price 2026",
  "type": "png",
  "size": 184213,
  "pages": null,
  "hash": "9a4c1e7b3d5f2a8c6e0b4d9f1a3c5e7b2d4f6a8c0e2b4d6f8a1c3e5b7d9f0a2c",
  "cover": null
}
```

A report that names it, and two annexes beside it, the chart among them:

```markdown file=reports/annual-report.md site=documents
---
title: "Annual report"
date: 2026-11-03T12:00:00Z
file: "/documents/annual-report-2026.pdf"
annexes: ["/documents/annual-report-2026-annex.pdf","/documents/price-chart-2026.png"]
---

The year in figures.
```

## Posts that choose posts

A post's field of the type `post` chooses other posts of the site ([ADR 0088](docs/adr/0088-let-a-posts-field-choose-other-posts-by-their-ids.md)), such as a case study's industry, a page of its own, or a talk's speakers, posts of a type without an address that a template shows by name, picture and role. The site description names the types it chooses among by `postTypes`, by name, built in or of the site's own, with or without an address, and how many it takes by `most`; left out, `postTypes` is every type with an address, and `most` takes any number. A type that does not exist, a key the field does not take and a `most` that is no whole number from 1 refuse the description:

```json
"industry": { "label": "Industry", "type": "post", "control": "post", "postTypes": ["industry"], "most": 1 },
"speakers": { "label": "Speakers", "type": "post", "control": "post", "postTypes": ["employee", "guest"] }
```

- **Its source file** holds each chosen post by its ID, a list in the order chosen, each once, or the ID alone where `most` is 1 ([Source files](#source-files)). A new title, slug, parent or term of the chosen post changes nothing there; the next build writes its new title and address. A value that is no ID, more IDs than `most`, and none where the field is `"required": true` refuse the post, naming the field.
- **Its content file** holds each chosen post as the table in [The frontmatter](#the-frontmatter) says. A post of a type with an address is chosen in this post's language alone, since a link leads to a page in the reader's language; one without an address is chosen there, else as it is in another language, as an insert setting chooses one. A choice that has no page in this post's language now, a draft, a scheduled post, one deleted or purged, one with no translation there, or one of a type the field no longer chooses among, is left out with a warning naming the field and the post, and this post is published. Deleting a chosen post is never refused for it, and restoring it brings the choice back, since the ID stays in the source.
- **A post list** filters by such a field ([Post lists](#post-lists)): `where="industry=<ID>"` lists the posts whose field chooses that post, `where="industry!=<ID>"` those whose field does not, and `where="industry=this"` those whose field chooses the post the list sits in, its translation in the list's language on a site in several. The content file names the post by its content file in the list's language, `where="industry=industries/energy.md"`, as the field writes it, and keeps `this`, which the build resolves; a post the field could not choose now keeps its ID, which no field holds, with a warning. A list whose `this` sits in a post of a type the field does not choose among is refused.

## Job postings, events and offices

A type of the site's own may offer one of three structured data types whose properties come from its own fields ([ADR 0089](docs/adr/0089-let-a-type-of-the-sites-own-be-a-job-posting-an-event-or-an-office-its-fields-mapped-to-their-properties.md)): `JobPosting`, a vacancy, `Event`, and `LocalBusiness`, an office. It lists the one alone in `structuredDataTypes`, and names under `structuredData` which field gives which property, by the field's name, and a property of several parts part by part, each from a field, in the form Google's guide for the type gives it. The built-in types offer none of them. Nothing of it is in a post's file but the fields themselves, and the form shows only the site's own fields and options:

```json
"vacancy": {
  "label": "Vacancy", "plural": "Vacancies", "collection": "vacancies", "address": "/jobs/{slug}/", "elements": ["paragraph"],
  "structuredDataTypes": ["JobPosting"],
  "fields": {
    "date": {},
    "lastDay": { "label": "Last day", "type": "date", "control": "date" },
    "office": { "label": "Office", "type": "post", "control": "post", "postTypes": ["office"], "most": 1 },
    "employment": { "label": "Employment", "type": "string", "control": "select", "options": [{ "value": "full", "label": { "en_GB": "Full time" }, "schema": "FULL_TIME" }, { "value": "part", "label": { "en_GB": "Part time" }, "schema": "PART_TIME" }] }
  },
  "structuredData": { "validThrough": "lastDay", "employmentType": "employment", "jobLocation": { "office": "office" } }
},
"office": {
  "label": "Office", "plural": "Offices", "collection": "offices", "elements": ["paragraph"],
  "structuredDataTypes": ["LocalBusiness"],
  "fields": { "street": { "label": "Street", "type": "string", "control": "text" }, "city": { "label": "City", "type": "string", "control": "text" }, "phone": { "label": "Telephone", "type": "string", "control": "text" } },
  "structuredData": { "address": { "streetAddress": "street", "addressLocality": "city" }, "telephone": "phone" }
}
```

| Type | A property and the field that gives it |
|---|---|
| `JobPosting` | `validThrough`, a `date`, its last moment in the site's time zone, or a moment; `employmentType`, a select whose options each name one of `FULL_TIME`, `PART_TIME`, `CONTRACTOR`, `TEMPORARY`, `INTERN`, `VOLUNTEER`, `PER_DIEM` and `OTHER`; `jobLocation`, a place, required; `jobLocationType`, a `boolean`, yes for remote work, with `applicantLocationRequirements`, a text naming the countries applicants may live in, by comma or line; `baseSalary`, of `currency`, a text, `value`, `minValue` and `maxValue`, numbers, and `unitText`, a select of `HOUR`, `DAY`, `WEEK`, `MONTH` and `YEAR`, its currency, its unit and its amount or least needed; `identifier`, a text; `directApply`, a `boolean` |
| `Event` | `startDate`, a moment, required; `endDate`, a moment, not before the start; `eventStatus`, a select of `EventScheduled`, `EventCancelled`, `EventMovedOnline`, `EventPostponed` and `EventRescheduled`; `location`, a place, its online address under `url` among its parts, required; `offers`, of `price`, a number, `priceCurrency`, a text, both needed, `url`, a text, `availability`, a select of `InStock`, `SoldOut` and `PreOrder`, and `validFrom`, a `date`, its first moment in the site's time zone, or a moment; `performer`, a field of the type `post` |
| `LocalBusiness` | `name`, a text, else the post's title; `address`, a postal address, required; `telephone` and `email`, texts; `image`, the core's featured image, `image` |

A place is `{ "office", "name", "address" }`, and an event's `location` `{ "office", "name", "address", "url" }`, each part optional but one: `office` a field of the type `post` that chooses among types that offer `LocalBusiness`, `name` and `address` a place written in the post's own fields, its name and its postal address, and `url` a text, the event's online address. A postal address is `{ "streetAddress", "postalCode", "addressLocality", "addressRegion", "addressCountry" }`, each a text but the country, `addressLocality` needed; `addressCountry` is a country by its two-letter code, as search engines read it, from a field shown as a `country` or a select whose every option's value is a code, such as `"SE"`, and is written as the code. The core fills the rest: a job posting's title, the post's main headline where it has one, else its title, its description, its body, its date posted, its date, which its type must have, and its hiring organisation, the publisher; an event's name likewise, its description, the page's meta description, its image, the image the page shares, and its organiser, the publisher; an office's name where no field gives it, its page's address where its type has one, and its parent organisation, the publisher, but a `Person`.

- **What is refused.** The description is refused, naming the type and the property, where a type lists one of the three beside another structured data type, where a type without an address offers `JobPosting` or `Event`, where no field gives a property marked required above, where it maps a property or a part the type has not got, a field the type has not got, or one not of the kind its property takes, where an event's `performer` chooses among a type that offers one of the three, whose posts are no people, where a select's options do not each name a value of its list, where `addressCountry` is mapped to a field that is neither shown as a `country` nor a select whose every option's value is a two-letter code, and where a type that offers none of the three maps fields.
- **What a save needs.** A field that alone gives a required property is required, such as a vacancy's office, an event's start, or an office's `addressLocality`, and refuses a post without it, naming the field. Where one of several will do, a vacancy's office or that it is remote, or an event's place or its online address, a post with none of them is refused, naming each; a remote vacancy without its countries is refused, naming that field. An event whose end is before its start is refused, naming both fields.
- **What the build makes of it.** A post's own page holds its job posting, or its event, as its structured data's main entity; an office stands in the structured data of each page that shows it, its own page as its main entity, a page whose post list or whose template's `listedPosts()` lists it, and a vacancy or an event at it, and of no other. An event's start and end are in UTC, as the file holds them; its attendance mode follows from its places, offline at an office or a place in its own fields, online at its online address, mixed with both, but an event whose status is `EventMovedOnline` and that has its online address is online, that address its one place, and holds no office; its status, and its offer's availability, are written as schema.org addresses, such as `https://schema.org/EventScheduled`; its offer is written once its price and its currency are filled in, a free event's price `0`; and each post its `performer` field chooses is a `Person` by its title, with its page's address where its type has one. A chosen office or performer that is not published leaves the choice out, with the warning of [Posts that choose posts](#posts-that-choose-posts), the vacancy's job posting out while it has neither a place nor remote work, and the event out while it has neither a place nor an online address. An empty optional field leaves its property out. A published office no page shows is named in the build's log.

## Datasets

A *dataset* holds rows of declared columns as one file, such as a share's closing price for each trading day, key figures for each quarter or the dates of a financial calendar. Its rows have no page of their own: a template reads them, and a site's component is handed them. The site description declares each dataset under `datasets`, by its name, lowercase letters and digits with single hyphens inside, starting with a letter:

- **`label`**, one text, or one by interface language, as a type's label is.
- **`columns`**, in order, each `{ "name", "type", "required", "label", "translated" }`: its `name`, letters, digits and underscores starting with a lowercase letter, which no other column of the dataset has; its `type`, one of `string`, `number`, `integer`, `boolean`, `date` and `moment`; `required`, `false` where it is left out; its `label`, one text or one by interface language; and `translated`, `false` where it is left out, which only a column of the type `string` may declare, and which gives it a value in each of the site's languages on a site in several, as a translated field of the site's own has ([Several languages](#several-languages)). Numbers, yes or no, days, moments and untranslated text are one value for every language.
- **`key`**, the column, or the list of columns, that makes a row unique, such as `"date"`, each of them required and none translated.
- **`source`**, the data source that writes the dataset, one the site declares under `sources`, which lists the dataset under its `datasets` ([Data sources](#data-sources)); left out, editors write it, and never both.

A declaration that breaks any of this refuses the site description, naming the dataset and what is wrong.

The file, `datasets/<name>.csv`, is UTF-8, its first line a header row of the column names, then a row a line, sorted by the key, column by column: a number by its size, a day, a moment and a text by their characters' UTF-16 code units, as JavaScript compares texts, so that `Z` comes before `a` and `Ö` before `ä`, `false` before `true`. On a site in several languages a translated column is a column per language, `<name>.<locale>`, such as `event.en_GB` and `event.sv_SE`, in the order of the site's languages; on a site in one language it is the one column, `<name>`. Each value is written in its column's one form:

- a `string` as it is, on one line;
- a `number` with a point, no grouping and no exponent, in the fewest digits that read back as it, such as `12.5`, `0.0000001` and `-3`; an `integer` as its digits;
- a `boolean` as `true` or `false`;
- a `date` as a day, `YYYY-MM-DD`, and a `moment` as every moment the format holds, to the second in UTC, `2026-11-03T17:30:00Z`;
- an empty value as nothing between its commas.

A value is quoted only where CSV needs it, where it holds a comma or a quote, a quote in it doubled, and every line ends with `\n`, the last among them. So the same rows always give the same bytes, and a change of one row changes one line. A dataset with no rows is its header row alone, as is one declared with no source file.

A dataset holds at most 100,000 rows, and its file at most 10 MB, 10,000,000 bytes, counted with every row of its source file. A dataset whose source file does not fit is refused whole, as [Source files](#source-files) says, and its last file stays. So is one whose source file a Reviewer was the last to change, while it is not back at what the site last took, as a post a Reviewer changed is; and so is one a data source writes that any other account changed, and one editors write that a source's account changed ([A post made from a source](#a-post-made-from-a-source)).

A template reads a dataset through `dataset(name, language)` from `@konzilo/core/astro`, `language` the page's address, `Astro.url`, or a language tag or locale, the main language where it is left out: `{ name, label, columns, rows, changed }`, its label and each column's `{ name, type, label }` in that language; its rows as the content folder's file holds them, in key order, each an object by column name, a number and an integer as a number, a yes or no as `true` or `false`, a day as a field of the type `date` gives it, a `Date` on that day in UTC and in the site's time zone, a moment as a `Date`, a translated column's value in the page's language, and an empty value as `null`; and `changed`, the moment of the build that last changed its rows, as the ledger names it ([The post IDs](#the-post-ids)), a `Date`, or `null` where it names none. A dataset not yet published has its columns and no rows, and a name the site does not declare throws, naming it. A dataset refused since its declaration changed keeps its last file, which `dataset()` reads by that file's own header: a column the dataset no longer declares is left out, a declared column the file lacks is `null`, and so is a value that no longer fits its column's type, so that the site still builds with the rows last published. A site's component with an attribute of the type `dataset` is handed the dataset it names as `dataset()` gives it in the page's language, never the name alone, so that a component draws it without importing the core.

A dataset's rows reach the site's search, a page's Markdown alternate and `llms-full.txt` only as the page that shows them renders them: search reads a post's content file, which holds a dataset's name alone, and the alternates are made from the built pages. No dataset has an address of its own.

These examples are of a site that shows its share price and its financial calendar:

```json site-description=datasets
{
  "languages": ["en_GB", "sv_SE"],
  "types": {
    "notice": {
      "label": "Notice",
      "plural": "Notices",
      "collection": "notices",
      "address": "/notices/{slug}/",
      "elements": ["paragraph"]
    }
  },
  "datasets": {
    "share-price": {
      "label": { "en": "Share price", "sv": "Aktiekurs" },
      "columns": [
        { "name": "date", "type": "date", "required": true, "label": "Date" },
        { "name": "share", "type": "string", "required": true, "label": "Share" },
        { "name": "close", "type": "number", "required": true, "label": "Closing price" },
        { "name": "volume", "type": "integer", "label": "Volume" },
        { "name": "halted", "type": "boolean", "label": "Halted" }
      ],
      "key": ["date", "share"]
    },
    "calendar": {
      "label": "Financial calendar",
      "columns": [
        { "name": "at", "type": "moment", "required": true, "label": "Date and time" },
        { "name": "event", "type": "string", "required": true, "label": "Event", "translated": true }
      ],
      "key": "at"
    }
  }
}
```

```csv file=datasets/share-price.csv site=datasets
date,share,close,volume,halted
2026-11-02,KNZ A,112.5,18400,false
2026-11-02,KNZ B,98.25,240100,false
2026-11-03,KNZ A,113,,true
2026-11-03,KNZ B,99.75,198350,false
```

```csv file=datasets/calendar.csv site=datasets
at,event.en_GB,event.sv_SE
2027-02-11T07:00:00Z,"Year-end report, 2026","Bokslutskommuniké, 2026"
2027-04-22T15:00:00Z,Annual general meeting,Årsstämma
```

### A row's state

A row of a dataset editors write has a post's states, so that figures go out with the report they belong to. Its source file holds them in two columns of its own, anywhere in its header row beside the declared ones, whose names no declared column can have, since a column's name starts with a letter:

- **`_status`**, `draft`, `scheduled` or `published`, a draft where it is empty, as a post that names no status is; a header row without the column holds drafts alone, and a file with rows but without the column is warned of, since none of its rows is published, as happens to a file saved straight from a spreadsheet.
- **`_date`**, the moment the row goes out at, written as every moment the format holds; a scheduled row needs one, and a published row with a moment ahead waits for it too, as a post does.

The content file holds no state, only the rows on the site's way: each published row, and each scheduled row whose moment has come by the build's moment. A draft row never reaches it. A scheduled row whose moment has passed when the intake first reads it is published at once, with a warning, as a scheduled post is, and one the intake saw waiting for its moment goes out at it with nothing to say, which the [ledger](#the-post-ids) remembers while the row waits; a row the content file holds already is never taken as first read. The service asks for a build at the earliest moment a row waits for, as it does at a scheduled post's. Every row is checked at every build, whatever its state, so that a scheduled row that does not fit refuses its dataset when it is saved, not when its moment comes.

The live preview shows each row at its moment of the timeline: the rows published by then, each scheduled row whose moment has come, and a draft row from its own moment, or from now where it has none, as it shows a draft post. A share link's build shows the rows as the site will stand now, and no draft row.

The editor's *Datasets* page writes a source file in its content file's form, every row in it whatever its state, with `_status` after the declared columns, always named, and `_date` last, empty where a row has no moment, and writes none that is larger than a dataset may be ([ADR 0077](docs/adr/0077-find-read-and-restore-a-deleted-post-term-or-image-library-entry-from-the-source-history.md)).

A dataset a data source writes has no states: every row of it is published at the next build, and a source file that names either column is refused.

A status none of these, a moment that is none and a scheduled row without one refuse the dataset, naming the row and the column.

These are the source files of the examples above, at a build on 3 November 2026 at noon UTC: a draft row and a row scheduled for 4 November, which the content files leave out, beside the rows published.

```csv source=datasets/share-price.csv site=datasets
date,share,close,volume,halted,_status,_date
2026-11-02,KNZ A,112.5,18400,false,published,
2026-11-02,KNZ B,98.25,240100,false,published,
2026-11-03,KNZ A,113,,true,published,
2026-11-03,KNZ B,99.75,198350,false,published,
2026-11-04,KNZ A,114,,false,scheduled,2026-11-04T07:30:00Z
```

```csv source=datasets/calendar.csv site=datasets
at,event.en_GB,event.sv_SE,_status,_date
2027-02-11T07:00:00Z,"Year-end report, 2026","Bokslutskommuniké, 2026",published,
2027-04-22T15:00:00Z,Annual general meeting,Årsstämma,published,
2027-05-06T06:00:00Z,"Interim report, January–March","Delårsrapport, januari–mars",draft,
```

## Data sources

A *data source* is a module of the site's own that the core runs on a schedule, such as one that reads a distributor's press releases or a trading venue's prices, and whose answer it writes as source files, under the source's own machine account, through the intake, which checks them as it checks any save. The site description declares each under `sources`, by its name, lowercase letters and digits with single hyphens inside, starting with a letter, and at most 33 characters, so that its machine account, `source-<name>`, is a Forgejo login:

- **`label`**, one text, or one by interface language, as a type's label is.
- **`module`**, the module, a path in the site repository from its root, such as `sources/exchange.js`, or a package specifier, such as `@example/sources/exchange`, found from the site repository's root, as Node finds a `require()` of it there, in the `node_modules` of that folder and then of each folder above it, so a package exports the file under `default` or by a plain path.
- **`types`**, the post types it may write, by name, none of them a type that requires a featured image, since a source brings no image; and **`datasets`**, the datasets it may write, by name, each of which names this source as its `source`, as each dataset that names a source is listed in that source's `datasets`. Left out, each is none, and a source writes at least one type or dataset.
- **`every`**, the minutes between its runs, a whole number from 1 to 1440, and **`staleAfter`**, the minutes without a successful run after which its data is stale, a whole number no less than `every`.
- **`settings`**, the values an Admin gives it, such as a key to the distributor's interface, each by a name of a field's shape, `{ "label", "secret" }`, its label one text or one by interface language, and `secret` `false` where it is left out. The values are kept in the service's data, never in Git.

A site that declares no source has none. A declaration that breaks any of this refuses the site description, naming the source and what is wrong.

```json site-description=sources
{
  "language": "en_GB",
  "types": {
    "release": {
      "label": "Press release",
      "plural": "Press releases",
      "collection": "releases",
      "address": "/releases/{slug}/",
      "elements": ["paragraph", "heading", "list"],
      "fields": {
        "attachments": { "label": "Attachments", "type": "document", "control": "document" }
      }
    }
  },
  "datasets": {
    "share-price": {
      "label": "Share price",
      "columns": [
        { "name": "date", "type": "date", "required": true, "label": "Date" },
        { "name": "close", "type": "number", "required": true, "label": "Closing price" }
      ],
      "key": "date",
      "source": "exchange"
    }
  },
  "sources": {
    "exchange": {
      "label": { "en": "Stock exchange", "sv": "Börsen" },
      "module": "sources/exchange.js",
      "types": ["release"],
      "datasets": ["share-price"],
      "every": 15,
      "staleAfter": 60,
      "settings": {
        "apiKey": { "label": "API key", "secret": true },
        "market": { "label": "Market" }
      }
    }
  }
}
```

The module exports one function, `read({ state, settings, now, fetch })`, which returns, or resolves to, its *answer*, `{ posts, rows, state }`; `state` is what its last successful run returned, `settings` the values an Admin set, by name, `now` the moment of the run, a JavaScript `Date`, and `fetch` the core's, as Node's `fetch` but that it reaches public addresses alone, and every address a redirect leads to alone, unless a setting of the server names the host, that it drops `Authorization`, `Proxy-Authorization` and `Cookie` where a redirect leads to another origin, as Node's does, and that what its answers hold counts towards the run's limit. On a local copy that rule holds for this `fetch` alone: the module is the site's own code, trusted as the rest of it is, and its container's network has a way out, so what it reaches through `node:net`, `node:http` or the like is not held to it, and the site's folder, which the container reads, holds `local-secrets/`, which the module can read too, except where the container reads a copy of the folder, which leaves it out, as for some developers on Linux ([`compose/README.md`](compose/README.md#a-developers-day)). On a server the container's network has no way out but the data sources' proxy, which holds whatever the module reaches outside to the same rule, by `node:http`, a library or a program it starts alike, every address a redirect leads to among them, and the module reads none of the server's secrets ([`compose/README.md`](compose/README.md#a-site-on-a-server-of-its-own)). Each run is a process of its own, in the container `sources`, with nothing of that container's environment but `KONZILO_SOURCE_RUN`, which names the run, and on a server the proxy, `HTTP_PROXY` and `HTTPS_PROXY` in both cases with `NODE_USE_ENV_PROXY=1`, by which Node's own `fetch`, `node:http` and `node:https` and the common tools go through it, and ends with everything it started, a process it started in a session of its own among them, each told by that variable, which a process inherits; a process the module hands an environment without it is the module's to end: a run that takes longer than two minutes fails as `timeout`, one whose module throws, or cannot be found or read, as `threw`, with its message, and one whose fetches' answers hold more than 10 MB together as `too-large` ([`compose/README.md`](compose/README.md#what-runs-on-demand)). Left out, `posts` and `rows` are none, and `state` is `null`:

- **`posts`**, a list, each a post to put, `{ "key", "type", "title", "date", "fields", "body" }`, or one to withdraw, `{ "key", "withdrawn": true }`. `key` is a text of the source's own, as an incoming feed's item is known by its ID, one per post in the answer; `type` one of its `types`; `title` a text; `date` a moment, in any form [Source files](#source-files) reads one in, until which a post is off the site, also one already on it; `fields` the values its type declares, as a source file holds them ([Source files](#source-files)), each by its name, or `null` for none, the search and sharing fields as `search`, `sharing` and `structured`, and never `date`, which is the post's `date`, or `modified`, a field its type requires never empty; and `body` its body in Markdown. A featured image, a teaser's image and a sharing image are no part of it, since an image comes without alt text. A field of the type `post` holds the chosen posts by their IDs, one or a list, as a field of terms holds its terms. A field of the type `document` holds the files attached to the post, a list, each `{ "name", "title", "bytes" }`, `name` the file's name alone, with no `/`, `\` or `..`, which no other file of the field has, `title` the document's, and `bytes` the file in base64, padded as RFC 4648 writes it, a PDF, JPEG, PNG or WebP by its first bytes, as the document library takes them. Its original is named by the type its first bytes give, whatever `name` ends in, as an uploaded document's original is ([Source files](#source-files)).
- **`rows`**, by dataset, each one of its `datasets`, `{ "put": [...], "remove": [...] }`, either left out where it holds none: each row put an object of its values by column name, each of its column's type as JSON holds it, its texts read trimmed, as a cell of a dataset's file is, so that a value of spaces is empty and two keys that differ in spaces alone are one, a text on one line, a number, a whole number, `true` or `false`, a day `YYYY-MM-DD` or a moment, a value left out or `null` empty, a required value never empty, and a translated column's value, on a site in several languages, an object of one by locale; each row removed an object of the values of the dataset's key. No key is put or removed twice, nor both put and removed.
- **`state`**, any JSON value, which the next run is handed.

Any other key is no shape the core takes. The core checks the answer before it writes anything of it: an answer larger than 10 MB, 10,000,000 bytes of JSON, or with a state larger than 64 kB, 64,000 bytes, fails as too large, naming which; an answer of any shape the contract does not take fails as invalid, each reason naming where in the answer it lies, as JavaScript reaches it, such as `posts[3].fields.price` or `rows["share-price"].put[0].close`. An answer that would make a dataset larger than [a dataset may be](#datasets), 100,000 rows or 10,000,000 bytes, once its rows are put and removed, fails as a dataset too large, naming the dataset, the limit and how large it would be. A failed answer writes nothing. What only the intake can know, such as a body's Markdown against its type's elements or a term's ID, the build refuses as it refuses any save.

```json source-answer=exchange site=sources
{
  "posts": [
    {
      "key": "release-17",
      "type": "release",
      "title": "Year-end report, 2026",
      "date": "2027-02-11T07:00:00Z",
      "fields": {
        "attachments": [
          { "name": "year-end-report-2026.pdf", "title": "Year-end report, 2026", "bytes": "JVBERi0xLjcK" }
        ]
      },
      "body": "Net sales rose by **12 percent**."
    },
    { "key": "release-9", "withdrawn": true }
  ],
  "rows": {
    "share-price": {
      "put": [{ "date": "2027-02-11", "close": 118.25 }],
      "remove": [{ "date": "2027-02-10" }]
    }
  },
  "state": { "since": "2027-02-11T07:00:00Z" }
}
```

An Admin sets a source's settings on the editor's *Sources* page, in Swedish *Datakällor*, where a secret one is kept as given, never shown back, and may be removed, turns a source off, so that it is not run and what it wrote stays as it is, and runs it at once. A template reads when a source last succeeded through `lastSuccess(name)` from `@konzilo/core/astro`: the moment of its last successful run as the build knew it, a `Date`, or `null` before one, so that a page can say how new its data is, "prices as of 17:30"; while the site does not show what the last run gave, since it waits for Forgejo to name who pushed it (ADR 0008) or a dataset of it was refused, the moment stays that of the last success the site shows, and one post refused does not hold it back; a developer's own build and the live preview know none. A name the site does not declare throws, naming it.

## The JSON files

Every JSON file is written with two spaces of indent and one final newline, its keys in the order given here, as JavaScript's `JSON.stringify(value, null, 2)` writes it.

### A term

A term of a taxonomy is `<collection>/<slug>.json` in the taxonomy's collection: `name`, as visitors read it; `description`, plain text without spaces at its ends, only when it has one; `image`, in a taxonomy that offers one, the built-in `authors` and one of the site's own that declares `"image": true`, only when it has one, as a featured image is written: `src`, its master by its address from the file's folder, `../media/<name>` ([Masters](#masters)), `alt`, its alt text, plain text, which it never goes without, and `focalPoint`, `{ "x", "y" }`, where it has one ([Focal point](#focal-point)); and, in a hierarchical taxonomy, `parent`, its parent's slug, only when it has one. A build writes the file of each term a published post names, and of each term above it, and the master its image names. An image on a term of a taxonomy that offers none, one without alt text or with markup in it, and one whose `src` names no image of the site's refuse the posts that use the term, naming the term. On a site in several languages, each language's file holds the term's description and its image's alt text in that language, and the same image and parent ([Several languages](#several-languages)).

```json file=categories/news.json
{
  "name": "News",
  "description": "What happened."
}
```

```json file=categories/local.json
{
  "name": "Local news",
  "parent": "news"
}
```

```json file=topics/harbours.json
{
  "name": "Harbours"
}
```

```json file=topics/lanterns.json
{
  "name": "Lanterns"
}
```

An author is a term of the built-in taxonomy `authors`, its description its biography, and its image its portrait:

```json file=authors/ada-lind.json
{
  "name": "Ada Lind",
  "description": "Keeps the harbour's history.",
  "image": {
    "src": "../media/ada-lind-on-the-quay-4c7e2a9b1d.webp",
    "alt": "Ada Lind on the quay",
    "focalPoint": {
      "x": 0.5,
      "y": 0.3
    }
  }
}
```

```json file=authors/ben-holm.json
{
  "name": "Ben Holm"
}
```

### A menu

A menu the site description declares is `menus/<menu>.json`: `items`, its entries in order, each with `title`, its label; `post`, the ID of the post or the term it leads to, only for an entry that leads to one, so that an entry for a post is told from a link to the same address, as the site's breadcrumbs name a post by the entry that leads to it and not by a link; `url`, where it leads, a post's current address, a term's page's where its taxonomy has an address, or another address, and none for an entry that only holds others; `description`, a line under the entry, as a large menu shows it, only when it has one: one line of plain text, trimmed, of at most 160 characters, and never HTML; and `items`, the entries under it, only when it has any. An entry for a post or a term that has no page now is left out, with the entries under it.

```json file=menus/main.json
{
  "items": [
    {
      "title": "Home",
      "url": "/"
    },
    {
      "title": "About us",
      "post": "8d7010ec68d2",
      "url": "/pages/about-us/",
      "description": "Who we are, and how to reach us.",
      "items": [
        {
          "title": "Our team",
          "post": "84bccaa20747",
          "url": "/pages/about-us/team/"
        }
      ]
    },
    {
      "title": "Elsewhere",
      "items": [
        {
          "title": "Shop",
          "url": "https://shop.example.com/"
        }
      ]
    }
  ]
}
```

### The site settings

`settings.json` holds, in this order:

1. **The site's identity**, each only when it is set: `title`, the site's title; `logo`, `{ "src": "media/<name>", "alt": "…" }`, its alt text only when it has one; `logoDark`, `{ "src": "media/<name>" }`, the logo shown in its place where the background is dark, with the same alt text; and `icon`, the site icon, `{ "src": "media/<name>" }`, square, from which every build makes the site's icons.
2. **The site's own settings**, each by its name in the order the site description declares them, by its `type`: a `string` as a string, a `number` and an `integer` as a number, a `boolean` as `true` or `false`, always there, a `date` as a day, `"YYYY-MM-DD"`, quoted; a `post`, the choice of a post, as `{ "title": "…", "url": "…" }`, the post's title and current address, left out while the post has no page; an `insert`, the choice of a post of the type it names, as `{ "title": "…", "file": "<collection>/<name>.md" }`, the post's title and its content file, which is published as any post of its type, left out while the post is not published or is not of that type, as after the setting's type changes, and on a site in several languages the post's translation in each language's settings, or the post itself where it has none; and an `image`, the choice of an image, as `{ "src": "media/<name>", "alt": "…" }`, as the logo. A setting without a value is left out.
3. **Konzilo's own settings groups** that apply to the site, each an object under its name: `search`, the search and sharing settings, with each type's templates and its structured data type, `schema`, under `types`, one its type offers, else its type's default, and no title tag or sharing title template, `title` and `socialTitle`, for a type with a teaser, whose teaser gives both, and the publisher, `publisher`: its `kind`, `Organization` or `Person`, its `name`, the site's title by default, and its `organisationNumber`, `vatNumber`, `tradeRegister`, `supervisoryAuthority`, `street`, `postalCode`, `locality`, `country`, `email`, `telephone` and `profiles`, each only once given, of which the place, the register and the supervisory authority are written per language on a site in several languages and the others are one in every language, the country its two-letter code, `SE`, chosen from every country and refused as anything else, which the structured data writes as it is and the site template's footer names in the page's language (`postalAddress()`), and whose absence beside a street, a postal code or a place is a warning at every build; `metaLine`, the format of each type's meta line, `format`, by type, the article's by default, text with variables in braces, `{authors}`, `{date}`, `{modified}` and `{category}`, each a type has, and none where the type has no format, nor any part for the canvas; `breadcrumbs`, whether a page's breadcrumbs end with the page itself, `current`, by type, by default `true` for a hierarchical type and `false` for any other; `ai`, AI visibility; `consent`, the consent texts, the banner's text, `bannerText`, only where an Admin has written one, since the banner otherwise writes it from the facts of the services that ask for consent ([The service registry](#the-service-registry)); `tagManager`, what the public site loads to measure visits, `None`, `Matomo Tag Manager` or `Matomo`, Matomo's own tracker, with the instance's `address`, the `container`'s ID, the `site`'s ID in Matomo, the tracker's `cookieDomain` and `timeZone`, the site's time zone in Matomo by its IANA name, which the tracker takes the site's own `timeZone` in place of where none is given, and who runs the instance, `provider`, each only once given; `legalPages`, the legal pages, each a choice of a post; `forms`, each declared form's confirmation text, by the form's name; `feeds`, what the site's feeds hold, `item`, `"The summary"` or `"The whole text"`, and `posts`, a whole number from 1; `related`, on a site with articles or a taxonomy of its own, how related posts rank ([Post lists](#post-lists)): `freshness`, `true` or `false`, and `halfLife`, the days in which a post's freshness halves, a whole number from 1; and `imageUpload`, how the editor converts an image before it is uploaded ([Source files](#source-files)): `longestSide`, in pixels, a whole number from 1 to 16383, 3840 by default, and `quality`, from 1 to 100, 90 by default, which the build reads nothing of; and `shareLinks`, how long share links last ([ADR 0032](docs/adr/0032-preview-live-beside-the-form-and-share-a-draft-through-a-secret-link.md)): `days`, the days a new link lasts, a whole number from 1, 3 by default, and `recordDays`, the days a personal link's record of who opened it is kept after the link ends, a whole number from 0, 30 by default, 0 removing it as the link ends, each of which the service in its role for editors holds under the ceiling the server may set, a link's 30 days where it sets none, and which the build reads nothing of either. The 404 page an Admin chooses is no setting here: it is `not-found.md`; nor is the start page: it is `start.<type>.md`, or `start/<tag>.<type>.md` in each language. A group holds its settings, then its named parts, each an object under its name, then `types`, a part for each post type it applies to, by the type's name, which leaves out a setting that says nothing for the type, and the part of a type left with none. A setting with a default is always there. [`src/format/settings-groups.json`](src/format/settings-groups.json) describes each group's settings.

```json file=settings.json
{
  "title": "The Quiet Lantern",
  "logo": {
    "src": "media/logo-908319c58a.svg",
    "alt": "A lantern beside the words The Quiet Lantern"
  },
  "icon": {
    "src": "media/site-icon-f521d4c15b.svg"
  },
  "footerText": "Open every day.",
  "openingDay": "2026-05-01",
  "seats": 40,
  "ticketPrice": 12.5,
  "showOffer": true,
  "contactPage": {
    "title": "About us",
    "url": "/pages/about-us/"
  },
  "heroImage": {
    "src": "media/harbour-at-dusk-dc2dd17407.webp",
    "alt": "The harbour at night"
  },
  "search": {
    "separator": "–",
    "description": "Lanterns, the harbour and the people by it.",
    "publisher": {
      "kind": "Organization",
      "name": "The Quiet Lantern"
    },
    "home": {
      "title": "{{ site.title }}",
      "description": "{{ site.description }}",
      "socialTitle": "{{ site.title }}",
      "socialDescription": "{{ site.description }}"
    },
    "types": {
      "article": {
        "description": "{{ post.auto_description }}",
        "socialDescription": "{{ post.auto_description }}",
        "schema": "Article"
      },
      "page": {
        "description": "{{ post.auto_description }}",
        "socialDescription": "{{ post.auto_description }}",
        "schema": "WebPage"
      },
      "canvas": {
        "description": "{{ post.auto_description }}",
        "socialDescription": "{{ post.auto_description }}",
        "schema": "WebPage"
      }
    }
  },
  "metaLine": {
    "types": {
      "article": {
        "format": "Published on {date} in {category} by {authors}"
      },
      "page": {}
    }
  },
  "breadcrumbs": {
    "types": {
      "article": {
        "current": false
      },
      "page": {
        "current": true
      },
      "canvas": {
        "current": false
      }
    }
  },
  "ai": {
    "home": {
      "markdown": true,
      "llms": true,
      "llmsFull": true
    },
    "signals": {
      "search": "defer",
      "aiInput": "grant",
      "aiTrain": "defer"
    },
    "types": {
      "article": {
        "markdown": true,
        "llms": true,
        "llmsFull": false
      },
      "page": {
        "markdown": true,
        "llms": true,
        "llmsFull": true
      },
      "canvas": {
        "markdown": true,
        "llms": true,
        "llmsFull": false
      }
    }
  },
  "consent": {
    "bannerTitle": "Your privacy",
    "bannerAccept": "Accept all",
    "bannerReject": "Reject optional",
    "bannerCustomise": "Customise",
    "dialogTitle": "Privacy settings",
    "dialogIntroduction": "Choose what the site may load and store beyond what it needs to work. Each category lists its services, who provides them, what they store and for how long. Your choice holds for 12 months, and you can change it at any time.",
    "dialogAccept": "Accept all",
    "dialogReject": "Reject optional",
    "dialogSave": "Save my choices",
    "dialogClose": "Close",
    "footerChange": "Change privacy settings",
    "footerWithdraw": "Withdraw consent",
    "noticeWithdrawn": "Your consents have been withdrawn. The page will reload.",
    "placeholderQuestion": "Allow {service} to play this content?",
    "placeholderButton": "Allow and play",
    "objectionText": "We can’t see who you are, we don’t follow you from one visit to the next, and we don’t profile you. All we do is count the visits: how many there are, which pages are read and for how long, from which country, in which language and with which browser, and when in the day. We do so on our legitimate interest in knowing this. If you disagree, you have the right to [object].",
    "objectionObjected": "You have objected to the counting, so your visits are not counted. [Undo your objection]",
    "objectionTitle": "Don’t count my visits",
    "objectionAppeal": "Do you really want us to stop counting your visits? We can’t see who you are, and we don’t follow you from one visit to the next. The figures help us understand what is valuable on the site and what we need to do better.",
    "objectionConfirm": "Don’t count my visits",
    "objectionCancel": "Cancel",
    "necessaryName": "Necessary",
    "necessaryDescription": "What the site needs to work and to remember your choice. Always on.",
    "functionalName": "Functional",
    "functionalDescription": "Content and features from other services, such as videos and charts, whose providers do not use what they learn for their own advertising or profiling.",
    "statisticsName": "Statistics",
    "statisticsDescription": "Measuring how visitors use the site, so that it can be made better.",
    "statisticsWithoutStorageDescription": "Measuring how visitors use the site, so that it can be made better. Each visit is counted from the first page, without storing anything in your browser or reading your device’s properties. With your consent, the statistics also store an ID in your browser, so that a visitor who comes back is counted once.",
    "marketingName": "Marketing",
    "marketingDescription": "Content and features from services whose providers may use what they learn about you for their own advertising or profiling."
  },
  "tagManager": {
    "manager": "None",
    "provider": {}
  },
  "legalPages": {
    "privacyPolicy": {
      "title": "Privacy policy",
      "url": "/pages/privacy/"
    },
    "cookiePolicy": {
      "title": "Privacy policy",
      "url": "/pages/privacy/"
    }
  },
  "forms": {
    "contact": {
      "confirmation": "Thank you. Your message has been sent."
    }
  },
  "related": {
    "freshness": true,
    "halfLife": 90
  },
  "imageUpload": {
    "longestSide": 3840,
    "quality": 90
  },
  "shareLinks": {
    "days": 3,
    "recordDays": 30
  }
}
```

### The site's design

`design/design.json` is the site's design ([ADR 0100](docs/adr/0100-draw-every-sites-components-in-konzilo-and-take-its-look-from-a-design-an-admin-imports.md)), and beside it lies each file it names, at the path it names it by. [The schema](src/design/schema.json) says what it holds. A site has one from the first import on, and is drawn in Konzilo's default design until then.

- **Its images are not here.** An import puts the design's logo, its logo for a dark background and its icon into `settings.json` as `logo`, `logoDark` and `icon`, and their files among the originals, so that an Admin changes them in the editor. The design in this folder names none of them, and an export adds those that stand in the settings.
- **The source and the content hold the same design.** The build writes the source's design into the content folder with `konzilo`, the release it is made for, as the release that runs, and brought forward where a release has changed a name. `design.json` is written last, so that whatever reads it finds the files it names.
- **A collection cannot have its folder.** No type and no taxonomy has `design` as its `collection`.
- **Each save of a design is marked,** in the source alone: `design/saved.json` holds `on`, the commit the save was made on, which no other save has. So the history of the folder tells one design from the next, also where they differ in nothing but a logo, whose file is not there. An Admin's save with a new mark counts as theirs of each file in the folder, those it left as they were among them, where nobody changed the folder between the commit `on` names and the save. No export holds it, and an import that changes nothing leaves it.
- **It is taken whole or not at all.** A design with a fault, or one that somebody other than an Admin changed, is refused, and the one the site was drawn in before stays. An Admin's save of the mark counts as theirs of each file in the folder that nobody has changed since, also where it left the file as somebody else had pushed it.
- **A file in the folder that the design does not name** stays in the source, and the build leaves it out.
- **It is the same in every language.**

A design outside a site is a zip of `design.json` and the files it names, or `design.json` alone. The design is the `design.json` nearest the top of the zip, and paths are read from there. A zip holds at most 500 files, which unpack to at most 50 MB, and none whose name leads out of its folder. `design.json` holds at most 5 MB, as Konzilo writes it, with nothing nested deeper than 50 levels, and a value at most 10,000 characters, with no more than 100 brackets inside one another. Each file a design names, an address in a value too, is named by its path from `design.json`, of at most 200 characters, whose names hold the letters a to z, large or small, digits, `-`, `_` and `.` alone and do not begin with a full stop. None stands in a folder `konzilo-default`, which Konzilo keeps for what a design takes from its default design, nor at or below the names `design.json` and `saved.json`, where Konzilo keeps files of its own, in whatever letters. A file the design does not name may have any name, and is not taken in. A typeface is a WOFF2, a picture an SVG, PNG, JPEG or WebP, and a licence plain text, with no ending or `.txt` or `.md`: each is told by its bytes, not by its name. A picture has at most 50 megapixels, and an SVG 2 MB. An import that takes more than a minute to look through a design, or more memory than it may, as a very large picture or an SVG of very many parts can, refuses it.

### The service registry

`consent.json` is the service registry: every service the site's pages may let a visitor's browser reach, which the site's consent banner asks about. It holds `revision`, 16 hexadecimal digits that change with what a visitor consents to, and `revised`, the day it last changed, in the site's time zone; `categories`, each with `id` (`necessary`, `functional`, `statistics` or `marketing`), `name`, `description` and the ids of its `services`; `services`, each with its `id`, `name`, `category`, `provider` (`null` for the site itself), `purpose`, `storage`, `hosts`, `transfers` and `necessity`, each stored item with its `name`, `kind`, `lifetime`, `party` and `domain`, the domain it is on: `null` for the host of the page that stores it, a domain for one shared with the sites below it, or a third party's, the host its service shows in or loads from where its facts name none; `departures`, the site's departures from the consent rules; and `texts`, the consent texts, by where a visitor meets them, the banner's `text` only where an Admin has written one, and `objection` the texts of the right to object to counting without storage, which a registry an older core wrote may lack; and, on a site in several languages, `serviceTexts`, by service id, each fact of the core's own services, its `name`, `purpose` or `necessity`, that is a text of the core's catalogues, by its name, `{ "text": "site.service.consent.purpose" }`, with the `values` that fill it where it has any, which the services hold in the main language and a page in another language reads in its own, that language's catalogue, else British English's, while a site's own service and a reason a departure gives keep the site's words. A site in one language has no `serviceTexts`, since its pages are in the registry's language, and a registry without it, an older core's too, shows its services as they are in every language. A banner without its own text says what the site needs to work and how to change or withdraw consent, and, of the services that ask for consent, that they may store data in the browser only where one of them lists what it stores, use what they learn for their own purposes only where one of them is marketing, and send data to countries outside the EU and EEA only where one of them lists a transfer, in the core's words in the page's language. Every build writes it, from the site settings, the embeds of the published posts and the services an Admin declares; nothing in it is a post's.

```json file=consent.json
{
  "revision": "9db7b6a0279df359",
  "revised": "2026-10-30",
  "categories": [
    {
      "id": "necessary",
      "name": "Necessary",
      "description": "What the site needs to work and to remember your choice. Always on.",
      "services": [
        "consent"
      ]
    }
  ],
  "services": [
    {
      "id": "consent",
      "name": "Consent",
      "category": "necessary",
      "provider": null,
      "purpose": "Remembers which categories and services you allowed, and when, so that the site respects your choice.",
      "storage": [
        {
          "name": "konzilo-consent",
          "kind": "localStorage",
          "lifetime": "P12M",
          "party": "first",
          "domain": null
        }
      ],
      "hosts": {
        "scripts": [],
        "frames": [],
        "connections": [],
        "images": [],
        "styles": [],
        "fonts": []
      },
      "transfers": [],
      "necessity": "Without it the site could not keep to your choice, and would ask you on every page."
    }
  ],
  "departures": [],
  "texts": {
    "banner": {
      "title": "Your privacy",
      "accept": "Accept all",
      "reject": "Reject optional",
      "customise": "Customise"
    },
    "dialog": {
      "title": "Privacy settings",
      "introduction": "Choose what the site may load and store beyond what it needs to work. Each category lists its services, who provides them, what they store and for how long. Your choice holds for 12 months, and you can change it at any time.",
      "accept": "Accept all",
      "reject": "Reject optional",
      "save": "Save my choices",
      "close": "Close"
    },
    "footer": {
      "change": "Change privacy settings",
      "withdraw": "Withdraw consent"
    },
    "notice": {
      "withdrawn": "Your consents have been withdrawn. The page will reload."
    },
    "placeholder": {
      "question": "Allow {service} to play this content?",
      "button": "Allow and play"
    },
    "objection": {
      "text": "We can’t see who you are, we don’t follow you from one visit to the next, and we don’t profile you. All we do is count the visits: how many there are, which pages are read and for how long, from which country, in which language and with which browser, and when in the day. We do so on our legitimate interest in knowing this. If you disagree, you have the right to [object].",
      "objected": "You have objected to the counting, so your visits are not counted. [Undo your objection]",
      "title": "Don’t count my visits",
      "appeal": "Do you really want us to stop counting your visits? We can’t see who you are, and we don’t follow you from one visit to the next. The figures help us understand what is valuable on the site and what we need to do better.",
      "confirm": "Don’t count my visits",
      "cancel": "Cancel"
    }
  }
}
```

### The redirect rules

`redirects.json` holds the site's own redirect rules, those that lead to no post: `rules`, first the exact rules, sorted by `from`, each `{ "from", "to", "status" }`, then the patterns, in the order an Admin gave them, each `{ "pattern", "to", "status" }`; `{ "rules": [] }` when there are none. `from` is an address on the site as a browser sends it, with a query or not; `pattern` a regular expression, which starts with `^`, matched against the whole path as a browser sends it, `%C3%A9` for `é`, in the part of RE2's syntax that JavaScript and Go read alike, its target naming its groups as `$1` to `$9`; a pattern that does not match the path so is tried against the path with its percent signs read, before the next one is. `status` is 301, 302, 307 or 308, a redirect, with `to`, an address on the site or `https://…`, or 404 or 410, without one. A rule that leads to a post is the post's, in its file ([Old and other addresses](#old-and-other-addresses)). A rule that leads to a term's page, and each old address of a term's page, an address it was live at before its term's slug changed, is the site's, with the page's current address as `to`; on a site in several languages a rule that leads to a term names no language, and leads to its page in the first of the site's languages that has one, and an old address of a term's page leads to its page in that address's language. So is each old address of a document, an address where it was live before its slug changed, with its current address as `to`, and, once no published post names it, each address it had, with 410 ([Documents](#documents)).

```json file=redirects.json
{
  "rules": [
    {
      "from": "/gone/",
      "status": 410
    },
    {
      "from": "/old-shop/",
      "to": "https://shop.example.com/",
      "status": 301
    },
    {
      "pattern": "^/blog/(.*)$",
      "to": "/$1",
      "status": 301
    }
  ]
}
```

### The post IDs

`.post-ids.json`, the *ledger*, says which post each post's file is, by the post's ID, and what the intake remembers of it from one build to the next. Only the intake writes it. Every build does, and the content repository keeps it in every commit, so that a post can be purged from every commit of the history. Its name starts with a dot, so no collection reads it, and a file written by another tool has no entry in it. A feed's `guid` is the one thing the site takes from it, `<origin>/?p=<ID>`, so that a moved post is no new item to a feed reader.

An ID is text, the name of the post's source file, such as `96ba709ec918`, which never changes. A post's translations share it, so on a site in several languages an entry's key is `<tag>/<ID>`. The file holds, each sorted by its keys:

- **`posts`**, by key, each with `path`, the post's file now, `null` while it has none; `paths`, every path it has had, the first first; `address`, where the current release shows it, which stays while it is off the site; `addresses`, those it had while live, from which its `oldAddresses` come; `title`, as it was published; `source`, the SHA-256 of the source file of its published version, and `published`, that of its published file without `modified`; `taken`, when the intake first took it, the post's `date` where it has none of its own; `modified`, when its published version last changed; `names`, what its file names, `media`, the masters of its images and of its terms' images, `terms`, `embeds` and `documents`, the file names of the documents it names, `<slug>.<type>`, which stay for it while it is refused; `fromFeed`, `true` while its published version is a post made from a feed, which only the feed reader changes, left out otherwise; `fromSource`, the name of the data source whose post its published version is, which only that source's account changes, left out otherwise; and `released`, sorted by address, the source's `redirects.json` `released` entries for it that the intake has taken, each named by its address, or as `{ "address", "removed" }` where the entry has a `removed`, each address taken out of `addresses` as it is taken, kept while the source lists that entry and left out where there are none. An address there that is among `addresses` again, since the post has been live there since, counts no more. An entry for the same address with another `removed` is a removal of its own, taken in place of the one there. A post that went out with a [publishing set](#publishing-sets) has `publishedWith`, `{ "posts", "at", "own" }`: the keys of the set's other members, sorted, a coming version among them by its key among `versions`, the set's moment, which is its `date` on the site, and its own moment then, by which it keeps that date, and the address a type's dated address gives it, in every later build while its own moment stays what it was. A post a publishing set holds back has an entry from the first build that held it, its `path` null and its `paths` empty, its `taken` the moment that build first took it. A post written from a [coming version](#coming-versions) keeps its entry, with `source` the hash of the post's own source file all the same; one the version gave another date than it had, the version's own `date` or the moment it went out, has `versionDate`, `{ "at", "before" }`: the date the version gave it, which is its `date`, and the date it had before, at which a trigger of another post still counts it as published, kept while its `date` stays the one the version gave it, as it does once the version's content is the post's own file's.
- **`awaited`**, by key, what a scheduled post was seen waiting for, kept while it stays scheduled for it, so that it goes live with no warning: its moment, for a post scheduled for a moment alone, or the SHA-256 of its [triggers](#triggers) as the intake read them.
- **`released`**, by key, for a post that went out by its triggers, `triggers`, their SHA-256, and `at`, the moment they came to hold, its date, kept while it keeps the same triggers, so that it stays out whatever becomes of what released it. The file names it only where a post has one.
- **`sets`**, the [publishing sets](#publishing-sets) the intake last took from the source, each the IDs of its posts and coming versions, sorted, which stand while the source's file of them is refused. The file names it only where there is a set.
- **`versions`**, by the path of its source file without the extension, such as `pages-coming/5ce0a1b2c3d4`, what the intake remembers of a [coming version](#coming-versions) while its file stands: `post`, the key of the post it names; `awaited`, what a scheduled one was seen waiting for, its moment or the SHA-256 of its triggers, so that it goes out with no warning; `taken`, the moment the intake first took one set to `published` that a [publishing set](#publishing-sets) holds back, from which it is due; and, once it has gone out, `out`, the moment it did, with `triggers`, the SHA-256 of the triggers it went out by, where it did, by which it stays out while it keeps them, and `publishedWith`, `{ "posts", "at", "own" }`, where it went out with a publishing set, as a post's entry has it: the keys of the set's other members, the set's moment, which is the moment it went out, and its own moment then, by which it stays out at the set's moment while its own stays what it was. One the intake has nothing to remember of has no entry, and the file names `versions` only where there is one.
- **`terms`**, by the term's ID, on a site in several languages `<tag>/<ID>`, one for each language it has a page in, each with the `address` of its page and the `addresses` it has had, for a taxonomy with an address.
- **`documents`**, by the ID of the document's entry in the document library, each with the `address` it is published at, `null` while no published post names it, and the `addresses` it has been published at, the first first, from which a document's former addresses come. An address another document is published at now is that one's alone. The file names it only where a document has been published.
- **`entries`**, by ID, each entry of the document library, with `source`, the SHA-256 of its file the site last took, and `fromSource`, the name of the data source whose account changed it last, left out where none did, by which a source's account changes only the documents its source added ([A post made from a source](#a-post-made-from-a-source)). A change no one is yet known to have made is taken all the same, and leaves both as they were, with `unnamed`, the commits of such changes, the first first, and `added: true` where the first of them added the entry; the entry is no source's to change until each is named, by which a later build learns whose it is (ADR 0008), and which a purge that rewrites them names by their new identities. An entry held keeps what it had, and so does one whose deletion is held, or made by no one yet known; one deleted otherwise leaves it, and so does one purged. The file names it only where there is an entry.
- **`datasets`**, by the dataset's name, each declared dataset that has been published, with `source`, the SHA-256 of its source file the site last took, which a Reviewer's change, and a change by any account but its source's to a dataset a data source writes, must be back at to be taken, left out where it has none; `published`, the SHA-256 of its content file; `changed`, the moment of the build that last changed its rows, which stays while `published` stays the same, and which a template is given ([Datasets](#datasets)); and `awaited`, each scheduled row seen waiting for its moment, `{ "row", "at" }`, the values of its key as its cells write them, in the order of the key, and the moment, kept while it waits, so that it goes out at its moment with no warning, and dropped by the build that publishes it, after which the content file holds it, left out where there is none ([A row's state](#a-rows-state)). A refused dataset keeps what it had, and one the site description no longer declares leaves it. The file names it only where there is a dataset.
- **`files`**, the SHA-256 of each of an Admin's source files the site last took.
- **`chosen`**, the posts the settings last chose as `legalPages` and for `notFound`, and as `startPage`, which it names only where one is chosen.
- **`settingsMedia`**, the masters the settings last named, which stay while a later settings file is refused.
- **`design`**, the [site's design](#the-sites-design), with `files`, the content files it is; `hashes`, the SHA-256 of each source file it was last taken from; and `taken`, one SHA-256 for each design the site has taken since the first import, of its files and of the account that saved it, the one the site is drawn in last, by which a design still counts as the site's once whoever saved it is an Admin no more. The file names it only once the site has taken a design.
- **`consent`**, the service registry's `revision`, and `revised`, the day it last changed.
- **`videos`**, by key, for each post whose body embeds a video its service marks up and whose service was asked, and for each such [coming version](#coming-versions), by its key among `versions`, while its file stands, `source`, the SHA-256 of the source file it was asked for, and `videos`, by each video's address, what its service said: its facts, `{ "name", "thumbnailUrl", "uploadDate", "duration", "description" }`, the last three where it gave them, `{ "refused": true }` where it refused the video or gave too little, or `{ "unanswered": true }` where it did not answer in time; kept while the source file stays as it was ([Embeds](#embeds)). The file names it only where there is one.

```json file=.post-ids.json
{
  "posts": {
    "84bccaa20747": {
      "path": "pages/about-us/team.md",
      "paths": [
        "pages/about-us/team.md"
      ],
      "address": "/pages/about-us/team/",
      "addresses": [
        "/pages/about-us/team/"
      ],
      "title": "Team",
      "source": "661f669b023c9c066a1968192577e1a55da2e84ae7b02f3aca1b9313212e58a0",
      "published": "013a5b77c59aed21ea19084ddc7310d70a1799bdb2787ceaff92bb82a52317d8",
      "taken": "2026-05-01T08:00:00Z",
      "modified": "2026-05-01T08:00:00Z",
      "names": {}
    },
    "84d238eb4622": {
      "path": "not-found.md",
      "paths": [
        "not-found.md"
      ],
      "address": null,
      "addresses": [],
      "title": "Not found",
      "source": "5bc2d038434bc1659c34c3373491db12179e390c9d68daf56e02a9e5782c8860",
      "published": "c3ddfbcb3a115cb52b1bc7bbe5e164f2be1b8ec15ad66a8d757396a379fd3225",
      "taken": "2026-05-01T08:00:00Z",
      "modified": "2026-05-01T08:00:00Z",
      "names": {}
    },
    "8d7010ec68d2": {
      "path": "pages/about-us.md",
      "paths": [
        "pages/about-us.md"
      ],
      "address": "/pages/about-us/",
      "addresses": [
        "/pages/about-us/"
      ],
      "title": "About us",
      "source": "d166febac5302b4081c5ffb479eeb69ebcfd1ff8fe1bfa1fb84ade8416f25378",
      "published": "e5147ebd22f1517cf6ffcf0a3451b1a35d362763d4428f925748e0c6659ef4fb",
      "taken": "2026-05-01T08:00:00Z",
      "modified": "2026-05-01T08:00:00Z",
      "names": {}
    },
    "96ba709ec918": {
      "path": "articles/opening-hours.md",
      "paths": [
        "articles/hours.md",
        "articles/opening-hours.md"
      ],
      "address": "/opening-hours/",
      "addresses": [
        "/hours/",
        "/opening-hours/"
      ],
      "title": "Opening hours",
      "source": "173d671093aad56b1824c16bd0853ca2dec63501925cb656f71cc60be0827fb2",
      "published": "2b619238aa50652d9913f43c651243fc3f926723de44bcaca9fcb0cb4cb4e370",
      "taken": "2026-10-20T08:00:00Z",
      "modified": "2026-10-21T09:30:00Z",
      "names": {
        "terms": [
          "categories/news.json"
        ]
      }
    },
    "9c39c3b2be4e": {
      "path": "pages/privacy.md",
      "paths": [
        "pages/privacy.md"
      ],
      "address": "/pages/privacy/",
      "addresses": [
        "/pages/privacy/"
      ],
      "title": "Privacy policy",
      "source": "1dbbd4046c9040ca59ee81e4f9ec7a9560d46eee4af3530ec2a7dc470eeeb6ef",
      "published": "3e41001f463e136b7af5c5bed0cf14ebda470abdf98595db5a3f08c043b86dfa",
      "taken": "2026-05-01T08:00:00Z",
      "modified": "2026-05-01T08:00:00Z",
      "names": {}
    },
    "a7be960c8ef2": {
      "path": "start.page.md",
      "paths": [
        "pages/welcome.md",
        "start.page.md"
      ],
      "address": "/",
      "addresses": [
        "/pages/welcome/",
        "/"
      ],
      "title": "Welcome",
      "source": "23e71b981f3fed50e7b4f65d16a9c82a1ac2e4f626ea1d18566ed99978123e60",
      "published": "6d8b18fc7ab00fe845791147893cd8c61eb287ef182dcb0fcee6189c93329a72",
      "taken": "2026-05-01T08:00:00Z",
      "modified": "2026-05-01T08:00:00Z",
      "names": {}
    },
    "de6aeaae949d": {
      "path": "articles/harbour-lights.md",
      "paths": [
        "articles/harbour-light.md",
        "articles/harbour-lights.md"
      ],
      "address": "/harbour-lights/",
      "addresses": [
        "/harbour-light/",
        "/harbour-lights/"
      ],
      "title": "Harbour lights & lanterns",
      "source": "0460549245463f79413abbc43014d3a501425b70aa8eef159aa64c731a85bb4e",
      "published": "025ec7df9f0bbfcb0c46657d770a60c3434675cb6318713d99e8d57bab81b346",
      "taken": "2026-10-20T08:00:00Z",
      "modified": "2026-10-21T09:30:00Z",
      "names": {
        "media": [
          "ada-lind-on-the-quay-4c7e2a9b1d.webp",
          "keepers-5c0ffee5a1.webp",
          "lantern-at-dusk-e978159ef2.webp",
          "lanterns-along-the-quay-a7b543496f.webp"
        ],
        "terms": [
          "authors/ada-lind.json",
          "authors/ben-holm.json",
          "categories/local.json",
          "categories/news.json",
          "topics/harbours.json",
          "topics/lanterns.json"
        ]
      }
    }
  },
  "awaited": {},
  "terms": {},
  "files": {
    "menus/main.json": "f84f1a0e3bc087a76f33c39e32840bcd0436641941f14b2b9508d172e2260ba5",
    "redirects.json": "085117efe120292600d9f626c75d16f9653ac63a34b3c343b452d365925dbfc2",
    "settings.json": "07916f716fcb32ecc9ba223a6e32d9e504312918a0023eff06f932d97d9baf3c"
  },
  "chosen": {
    "legalPages": [
      "9c39c3b2be4e"
    ],
    "notFound": "84d238eb4622",
    "startPage": "a7be960c8ef2"
  },
  "settingsMedia": [
    "media/harbour-at-dusk-dc2dd17407.webp",
    "media/logo-908319c58a.svg",
    "media/site-icon-f521d4c15b.svg"
  ],
  "consent": {
    "revision": "9db7b6a0279df359",
    "revised": "2026-10-30"
  }
}
```

## The start page

`start.<type>.md`, where `<type>` is a post type's name, is the start page an Admin chooses among the posts, which the site shows at its root, `/`, in place of the start page of its own design: the chosen post's file as its type writes it ([A post's file](#a-posts-file)), at the content folder's root, its images named from there, `media/<name>`, with its own `slug` after its `title`, and in a hierarchical type its parent's path, `parent`, where it has one, which its file's name does not hold, so that whatever reads the content files back, such as Compose's seed reading demo content, gives the post its own place again, and the site puts it at its own address once it is no longer chosen. The site reads it as a post of that type, at the root and at no other address: the address it had before is among its old addresses, an other address leads there and never shows it, and a link, a menu entry, a chosen page or a redirect rule that names it by its ID leads to `/`. Its children in a hierarchical type keep their paths, which hold its slug, and their files stay in its collection's folder. A list with pages of its own has its later pages at `/page/<n>/`. Without one, the site shows its own start page.

On a site in several languages ([Several languages](#several-languages)) the choice is one, in the main language's settings, and each language's start page is the chosen post's translation in it, `start/<tag>.<type>.md`, of the same form, its images named from its folder, `../media/<name>`, with the `translationKey` its translations share, which the site shows at that language's prefix, `/sv/`, as it shows the file at the root on a site in one language, its later pages at `/sv/page/<n>/`: its address before leads there, and a link that names it by its ID leads to its translation in the link's language. Each language's start page is the others' `hreflang` alternate, and `x-default` the main language's, whichever start page each language shows. The editing tool refuses a choice at Save until the chosen post has a source file in every language, whatever its status. A language whose translation cannot serve, not published, deleted or of a type without an address, shows the site's own start page, and the settings page says so, naming the language; a refused one keeps the file it was last published with.

```markdown file=start.page.md read
---
title: "Welcome"
slug: "welcome"
date: 2026-05-01T08:00:00Z
modified: 2026-05-01T08:00:00Z
breadcrumb: "Home"
oldAddresses: ["/pages/welcome/"]
---

The harbour's lights, and what we write of them.
```

```html rendered
<p>The harbour's lights, and what we write of them.</p>
```

## The 404 page

`not-found.md` is the page the site shows at every address it has nothing at, which an Admin chooses among the posts: the chosen post's title alone in its frontmatter, then its body, in its type's elements, its images named from the content folder's root, `media/<name>`. It has no address of its own, and is in no collection of a type, so no list, menu or link leads to it. Without one, the site shows plain text of its own. On a site in several languages ([Several languages](#several-languages)) the chosen post is the main language's 404 page, and its translation in each other language is that language's, `not-found/<tag>.md`, of the same form, its images named from its folder, `../media/<name>`, with no address of its own either; a language without one shows the site's plain text in that language.

```markdown file=not-found.md read
---
title: "Not found"
---

There is nothing here. Try [the start page](/).
```

```html rendered
<p>There is nothing here. Try <a href="/">the start page</a>.</p>
```

## Old and other addresses

A post of a type with an address answers at its own address, and at two more kinds, each a redirect to it or the post itself shown there:

- **`oldAddresses`**, the addresses it had before, where the site showed it, which redirect permanently, with 301. A build adds the address a post was live at when it is published at another, as when its slug or its parent changes, or a value its address holds: its date, its term, or its term's slug or parent ([A post's address](#a-posts-address)). An Admin changes one into a rule of the site's at that address on the Redirects page, which answers first, or removes it there, by an entry of the source's `redirects.json` `released`; a removed one comes back only if the post is live there again and then leaves, after which one save on the page removes it again.
- **`otherAddresses`**, addresses an editor gave it, each `{"address":…,"answer":…}`, its answer 301, 302, 307 or 308, or `"show"`: the post's own page at that address too, its canonical address the post's, at a path without a query. A build writes the post's page again there; no sitemap or list holds such an address.

Each is an address on the site as a browser sends it, a path, with a query or not. The site answers an address from one holder, in this order: the site's own files, the documents among them, a post's own address, a post's other addresses, the site's exact rules in `redirects.json`, old addresses, and last the patterns.

## Several languages

On a site that declares several `languages`, each post is in one of them, and a translation of a post is a post of its own. Every language has a prefix, the first segment of its posts' addresses: its language subtag in lowercase, `sv`, or its whole tag, `en-gb`, where another of the site's languages has the same subtag.

- **A post's file** is in the folder of its language's tag in its collection, `articles/sv-SE/om-lyktorna.md`, and its masters one folder further up, `../../media/<name>`. Its address is its type's, in its language where the type gives one in each, after its language's prefix: `/sv/om-lyktorna/`. Its slug is its own, made from its own title, and unique within its language, so a translation's may differ from its original's, `sv-SE/om-lyktorna.md` beside `en-GB/about-the-lanterns.md`, or match a slug in another language.
- **`translationKey`**, after the declared fields, ties a post to its translations: the same 16 lowercase hexadecimal digits in each, written when the site publishes a translation of it.
- **A translation's `status`, `date` and `triggers`** are its own, each in its own file: a translation may be a draft, scheduled or published by itself, goes out at its own moment, dated by it, and waits for its own triggers, a post-published trigger met only by a post published in its language ([Triggers](#triggers)). Its translations go out together by default, at the moment the last of them is due, each dated by it, unless they are uncoupled ([Publishing sets](#publishing-sets)). Its `modified` is its own file's. A type whose address holds the date gives each translation's address its own date.
- **A field of the site's own** is in each translation's file. One written per language holds the translation's own value; one held the same in every language holds the main language's, which the site reads from the main language's file: a translation's file that lacks it takes it from there, and one that holds another value is published with the main language's, with a warning naming the post and the field. A translation that lacks a required value of a field written per language, as a file saved while the field was held the same in each does, is published with the main language's value, with a warning, until it is saved with its own. A select's `options` are one list of values for every language, each with its label in each language, which the editor shows in the interface language where the site has that language, else in the main language, and a template reads in the page's language; a choice of documents held the same in each names each document by its title in the page's language, and a choice of posts held the same in each chooses each post's translation in each language ([Posts that choose posts](#posts-that-choose-posts)). The core's own fields are held per language or alike as the core has them, the same on every site.
- **A post in the main language** keeps its address without the prefix among its old addresses.
- **`otherAddresses`** are each translation's own list, each address leading to, or showing, that translation's page, and any path, below any language's prefix or none. An address is one translation's alone: two translations that give one are refused, but where their lists are the same, address for address, as every file saved while the list was alike in every language holds them, the translation in the first of the site's languages among them holds each address, and the others' copies are left out of their content files with a warning, until an editor takes them out. An absent translation's other addresses answer as a gone post's do.
- **The start page an Admin chose** is the chosen post's translation in each language, `start/<tag>.<type>.md`, at that language's prefix ([The start page](#the-start-page)).
- **A term's file** is in the folder of each language a post uses it in, named by its slug in that language, with its name in that language, and a post names it with its folder, `["sv-SE/nyheter"]`; a term's `parent` names its parent's file in the same folder, `sv-SE/nyheter`. A term is one term in every language, with a name and a slug in each: its slug in a language is the one its source file there holds, else one made from its name there, and where its name lacks a translation, the main language's name and slug, with a warning. A slug is one term's alone in its taxonomy and its language. Its description and its image's alt text are each language's own, written in that language's form, and a language without a description has none, with nothing said; its image, its master and its focal point, and its parent are the same in each language's file, and its image names its master one folder further up, `../../media/<name>`. A term's image is chosen in the main language's form: another language's source file that holds another image, or an image where the main language's holds none, is published with the main language's image and its alt text, since an alt text written for another picture does not describe it; one that holds another focal point is published with the main language's; and one that lacks the alt text takes the main language's; each with a warning naming the term and the language. Markup in a language's description or alt text refuses the posts in that language that use the term, naming it. **`translationKey`**, after its other keys, ties its files in the languages, 16 lowercase hexadecimal digits, the same in each, written where the release holds its file in more than one language.
- **A term's page**, where its taxonomy has an address, stands in each language a published post holds it in, or a term below it, under that language's prefix, at the taxonomy's address in that language and the term's slug, or path, there: `/sv/kategori/nyheter/` and `/en/category/news/`. Elsewhere it has none: its address answers 404, and the language switcher, `hreflang` and the sitemap leave it out. Its pages in the other languages are its `hreflang` alternates. A term's slug that changes in a language leaves its old page's address in that language as a rule of the site's to the new one, as on a site in one language.
- **The search page and each feed** stand in each language, under its prefix, at their address in that language where the site gives one in each, `/sv/sok/` and `/sv/kategori/nyheter/flode/` beside `/en/search/` and `/en/category/news/feed/`. The main language's address without its prefix, `/search/` or `/feed/`, leads to the main language's; another language's without its prefix, `/sok/`, answers nothing.
- **Each menu** is `menus/<tag>/<menu>.json` in each language, and **the site settings** `settings/<tag>.json`, in place of `menus/<menu>.json` and `settings.json`: each language's file holds every setting, the site's title and each translated setting in its language, the publisher's `locality`, `tradeRegister` and `supervisoryAuthority` among them, a value given once, not by locale, being every language's and one a language lacks being absent there, a choice of a post as its translation in that language where the site shows one, else as the chosen post, and names its images one folder up, `../media/<name>`. The service registry, `consent.json`, is one, from the main language's settings; the facts of the core's own services that its `serviceTexts` names, a page reads in its own language.

The examples of this section are of a site in Swedish and English, Swedish the main language, whose pages have an address in each language:

```json site-description=languages
{
  "languages": ["sv_SE", "en_GB"],
  "images": { "smallestWidth": 400, "displayWidth": 1280 },
  "types": {
    "article": {
      "collection": "articles",
      "address": "/{slug}/",
      "elements": ["paragraph"]
    },
    "page": {
      "collection": "pages",
      "hierarchical": true,
      "address": { "sv_SE": "/sidor/{path}/", "en_GB": "/pages/{path}/" },
      "elements": ["paragraph"]
    }
  },
  "menus": {
    "main": { "label": "Main menu" }
  },
  "settings": {
    "footerText": { "label": "Footer text", "type": "string", "control": "textarea", "translated": true }
  }
}
```

A Swedish article and its English translation:

```markdown file=articles/sv-SE/om-lyktorna.md site=languages
---
title: "Om lyktorna"
date: 2026-10-20T08:00:00Z
modified: 2026-10-20T08:00:00Z
headline: "Om lyktorna"
authors: []
category: ["sv-SE/nyheter"]
topics: []
translationKey: "3a1dace55ce438b2"
oldAddresses: ["/om-lyktorna/"]
---

Lyktan vaktar hamnen.
```

```markdown file=articles/en-GB/about-the-lanterns.md site=languages
---
title: "About the lanterns"
date: 2026-10-20T08:00:00Z
modified: 2026-10-20T08:00:00Z
headline: "About the lanterns"
authors: []
category: ["en-GB/news"]
topics: []
translationKey: "3a1dace55ce438b2"
---

The lantern keeps the harbour.
```

```json file=categories/sv-SE/nyheter.json site=languages
{
  "name": "Nyheter",
  "translationKey": "7c1e0a5f93b2d846"
}
```

```json file=categories/en-GB/news.json site=languages
{
  "name": "News",
  "translationKey": "7c1e0a5f93b2d846"
}
```

A page and its translation, at `/sv/sidor/om-oss/` and `/en/pages/about-us/`, which each language's main menu leads to:

```markdown file=pages/sv-SE/om-oss.md site=languages
---
title: "Om oss"
date: 2026-10-20T08:00:00Z
modified: 2026-10-20T08:00:00Z
translationKey: "4b61ce33f4918c84"
oldAddresses: ["/sidor/om-oss/"]
---

Vilka vi är.
```

```markdown file=pages/en-GB/about-us.md site=languages
---
title: "About us"
date: 2026-10-20T08:00:00Z
modified: 2026-10-20T08:00:00Z
translationKey: "4b61ce33f4918c84"
---

Who we are.
```

```json file=menus/sv-SE/main.json site=languages
{
  "items": [
    {
      "title": "Om oss",
      "post": "c302b12f149a",
      "url": "/sv/sidor/om-oss/",
      "description": "Vilka vi är."
    }
  ]
}
```

```json file=menus/en-GB/main.json site=languages
{
  "items": [
    {
      "title": "About us",
      "post": "c302b12f149a",
      "url": "/en/pages/about-us/",
      "description": "Who we are."
    }
  ]
}
```

A site in one language is written as if it declared no languages.

## Written against read

Three forms meet in a content file:

- **The exact form**, the one this document describes: what the intake writes, byte for byte, and the one another tool should write. Each example above that is not marked as read is in it.
- **What the site's reader takes besides.** The reader is [Sätteri](https://github.com/bruits/satteri) 0.11.7 with GFM, raw HTML, directives and formulas on and smart punctuation off, the reader Astro uses, its formulas read by the rule of [Formulas](#formulas). It renders any Markdown and any raw HTML a file holds as ordinary Markdown and HTML, below; the intake never writes it.
- **The shapes the site gives a meaning of its own**, below.

### What more the reader takes

The reader renders these as Markdown and HTML always render them; none of them is in the exact form. Raw HTML is rendered as written, so a file another tool writes is trusted as the site's own.

```markdown body read reader-only
*Italic* and __bold__, with other markers.

A line
and the next, without a backslash.

Visit https://example.com today, linked by GFM.

<span class="note">Raw HTML</span>, as written.

$$x^2 + y^2$$
```

```html rendered
<p><em>Italic</em> and <strong>bold</strong>, with other markers.</p>
<p>A line
and the next, without a backslash.</p>
<p>Visit <a href="https://example.com">https://example.com</a> today, linked by GFM.</p>
<p><span class="note">Raw HTML</span>, as written.</p>
<p><math display="block" class="tml-display" style="display:block math;"><semantics><mrow><msup><mi>x</mi><mn class="tml-sml-pad">2</mn></msup><mo>+</mo><msup><mi>y</mi><mn class="tml-sml-pad">2</mn></msup></mrow><annotation encoding="application/x-tex">x^2 + y^2</annotation></semantics></math></p>
```

````markdown body read reader-only
Title
=====

***

3. A list that starts at three

- [ ] A task

```js
let code = 'in a language';
```
````

```html rendered
<h1>Title</h1>
<hr>
<ol start="3">
<li>A list that starts at three</li>
</ol>
<ul class="contains-task-list">
<li class="task-list-item"><input type="checkbox" disabled> A task</li>
</ul>
<pre><code class="language-js">let code = 'in a language';
</code></pre>
```

### Shapes with a meaning of their own

The site's reader gives these shapes a meaning beyond Markdown's:

- **A paragraph of one image**, with its caption or not, is a figure ([Images](#images)), and **a paragraph of two or more images** a gallery ([Galleries](#galleries)).
- **A paragraph of one address an embed service takes** is that service's player ([Embeds](#embeds)).
- **An empty `<a id>` before a heading's text** is the heading's id ([Headings](#headings)).
- **A quote's last paragraph wrapped in `<cite>`** is its citation ([Quotes](#quotes)).
- **A directive the rule data registers**, the post list or the form, one of Konzilo's components or one of the site's own, is that component; any other reads as its text ([Post lists](#post-lists), [Forms](#forms), [Konzilo's components](#konzilos-components), [A site's own components](#a-sites-own-components)).
- **A formula**, `$…$` in the text or `$$` on lines around a block of LaTeX, is Temml's MathML ([Formulas](#formulas)).
- **An empty HTML comment**, `<!-- -->`, shows nothing.

## Source files

The source files are what the intake reads: what editors save, one file per thing an editor edits, named by a generated ID that never changes, in the site's source repository. They are not published, and only the core reads them. Exact bytes are the intake's job, so they need not be in the exact form.

| Path | What it holds |
|---|---|
| `<collection>/<ID>.md` | A post, its fields as YAML frontmatter, then its body as Markdown. On a site in several languages, `<collection>/<tag>/<ID>.md`, with the same ID in each language. |
| `<collection>-coming/<ID>.md` | A [coming version](#coming-versions) of a post of the type, a file as a post's is, with an ID of its own, which names its post in `versionOf`. On a site in several languages, `<collection>-coming/<tag>/<ID>.md`, with the same ID in each language. The builder removes it once it has gone out and its content is in its post's own file, and where its post was deleted since it was last saved. |
| `<taxonomy's collection>/<ID>.json` | A term, `name`, `slug`, `description`, `image`, `{ "src": "/media/<name>", "alt" }` with `focalPoint`, `{ "x", "y" }`, where it has one, as a featured image, in a taxonomy that offers one, and `parent`, whether or not a post uses it. On a site in several languages, `<collection>/<tag>/<ID>.json`, each language's with its own name, slug, description and image's alt text, a slug left empty made from its name there, the image chosen in the main language's form, whose original and focal point every language's file takes, and the same parent, which the intake refuses otherwise; `translationKey`, where the editing tool or a seed wrote one, is kept as the key that ties its content files. |
| `menus/<menu>.json`, `menus/<tag>/<menu>.json` | A menu: `items`, each with `title`, `post`, the ID of a post or a term, `url`, `description` and `items`. Without a file, a menu has no entries. |
| `settings.json` | The site's identity and settings, and the groups under their names, each holding only what differs from a default; a translated setting as a value by locale. A choice of a post is its ID, and an image `{ "src": "/media/<name>", "alt": "…" }`. |
| `design/design.json`, `design/<path>`, `design/saved.json` | The site's design as an import saved it, each file it names, and the mark of the save, in Git and not in Git LFS ([The site's design](#the-sites-design)). |
| `redirects.json` | `rules`, each `{ "from", "status" }` with `to`, a path on the site or an `https://` address, or `post` or `term`, an ID; a source that starts with `^` is a pattern, which the Redirects page writes as `{ "pattern", "to", "status" }`. The page keeps the rules in the order the file has them, adds an exact rule after the last exact rule and a pattern last, and writes a target that is a published post's current address as `post`. Its CSV import adds and replaces rules the same way, and also writes a target that is a term's page, or the ID of a post or a term, as `term` or `post`. A rule that leads to a post goes into its file. `released`, left out where there are none, lists the automatic old addresses an Admin removed on the page, each `{ "post", "address", "removed" }`, the post's ID, or its key, `<tag>/<ID>`, the address, and the moment in UTC the Admin removed it, to the second, such as `2026-12-09T10:15:42Z`, which tells a removal from an earlier one of the same address; an entry without `removed`, as an earlier release wrote it, is read as before. While an entry is listed, the post has no old address there, until it has been live at that address again, after which the entry counts no more and the page takes it out at its next save, and a removal of that address on the page writes a new entry, with its own moment, in the same save ([Old and other addresses](#old-and-other-addresses)). A list or an entry not of this shape, or an entry listed twice for the same post and address, refuses the file, as a rule does. |
| `services.json` | `services`, the services an Admin declares on the *Services* form under the site settings, each with `id`, which the form makes from its name at its first save, a slug of a to z, digits and hyphens that starts with a letter and that no other service holds, the core's among them, and keeps from then on, so that a departure can name it; `name`; `category`, `functional`, `statistics` or `marketing`, `necessary` only through a departure; `provider`, with `name`, its legal name, `country`, its two-letter code, and `privacyPolicy`, an `https://` address; `purpose`; `storage`, each stored item with `name`, `kind` (`cookie`, `localStorage`, `sessionStorage` or `other`), `lifetime` (`session`, `persistent`, or an ISO 8601 duration of one unit, such as `P3M` or `PT30M`) and `party` (`first` or `third`); `hosts`, the hosts of each kind of request, `scripts`, `frames`, `connections`, `images`, `styles` and `fonts`, each a list of `https://` hosts, `*.` before a host for its subdomains, never the admin host or a host visitors reach the site on, nor one that takes them in; and `transfers`, each country outside the EU and EEA its data goes to, `country`, a two-letter code, with its `safeguards` (`adequacy`, `scc`, `bcr`), none where the list is left out. A list or an object left out is empty. A service the build refuses is named with the file, its id or name and the field, such as `pixel.storage.1.kind`, and keeps the last registry; the form refuses it at Save. |
| `publishing-sets.json` | The [publishing sets](#publishing-sets) an Editor made, `{ "sets": [ { "members": [ { "post": "<ID>" }, … ] }, … ] }`, which any writer saves, from a post's form. |
| `migrations.json` | The migration step of the site's own the content has been brought through, `{ "step": 3 }`, which the steps' save writes beside what they change, as the account `migrator`, and the seed in a new copy's first push, at the last step of the code that holds the demo content ([ADR 0091](docs/adr/0091-bring-a-sites-content-forward-by-numbered-migration-steps-when-its-code-changes-its-shape.md)). A build runs every step of the site's `migrations/` after it, over every current source file, before it reads anything else; without the file, every step. The core's own steps, which bring forward what a release of the core changes the shape of, such as the publisher's country, run at every build before the site's, tell by the file itself whether there is anything to do, go in the same save, and record nothing here. No content file is made of it, and the intake reads nothing of it. |
| `media/<name>` | Originals, in Git LFS. One the editor uploads is a WebP its browser made of the chosen JPEG, PNG or WebP, upright, in sRGB, its longest side at most `imageUpload.longestSide` in the settings, at `imageUpload.quality`, and without metadata; or, with *Lossless compression*, a lossless WebP, which marks the image lossless. An SVG is as it was chosen, and a file that reaches the source another way, as an import, as it came. |
| `documents/<name>` | A document's original, in Git LFS, the PDF, JPEG, PNG or WebP the editor uploaded, as it is, named as an uploaded image's original is, `<stem>-<first ten hexadecimal digits of its SHA-256>.<type>`, ending in its type, `pdf`, `jpeg`, `png` or `webp`, so that the same file uploaded twice is one original. The intake reads its size and its SHA-256 from its LFS pointer, as Git holds it at the checkout's HEAD, and its bytes only for a document a published post names; an original Git holds as its bytes, not in Git LFS, is refused. |
| `document-library/<ID>.json` | An entry of the document library: `title`, a text, or a value by locale on a site in several languages, where one text is the title in every language, which the editor shows in each language's field and writes by locale at a save; `slug`, in lowercase letters, digits, hyphens and underscores, which no other entry holds; `file`, `/documents/<name>`, or a value by locale where a language has a file of its own, which the build refuses until it publishes a file per language; `pages`, a PDF's page count; and `cover`, a PDF's, `{ "src": "/media/<name>", "alt" }`, its alt text empty where it is left out, with `"own": true` where the editor chose the picture rather than the first page, which an image document has none of, whatever its entry holds. A post that names an entry that is gone, whose original is gone, is of none of the four types by its first bytes, a PDF's `%PDF-` or a JPEG's, a PNG's or a WebP's as an image's original is told, or is larger than 100 MB, 100,000,000 bytes, is refused, naming the field; and so is one whose original is of another type than the document has been published as, since its address ends in its type, or whose original's name ends in another type than its first bytes give. |
| `datasets/<name>.csv` | A dataset's rows, in the form of its content file ([Datasets](#datasets)), save that the header row may hold the columns in any order; a value may be quoted where it needs no quotes and have spaces round it, which are taken off; a number may be written in another form JavaScript reads as the same number, such as `+12.50`, `1225e-2` or, in an integer column, `1e3`; a yes or no as `TRUE`, `FALSE`, `1` or `0`; a moment with an offset, a space for its `T` or no seconds, such as `2026-11-03 18:30+01:00`, and a day alone as its midnight in UTC; the rows in any order, a line that holds nothing skipped; and line ends of `\r\n`, with a byte-order mark before it all. The intake reads it at every build and writes the content file in the exact form, or refuses the dataset whole, naming the dataset, the row by its key and its line, and the column, where a quote is never closed, the values are separated by semicolons, as some spreadsheets save CSV, which is then its one reason, the header row names a column the dataset does not declare, lacks one it declares or names one twice, a row holds more or fewer values than the header row, a value is not of its column's type, a text holds a line break, a required value is missing, a required translated column lacks a value in one of the site's languages, two rows hold one key, or the dataset is over a limit; its last content file then stays, as a refused post keeps its last file. A file of a dataset the site description does not declare is not published, with a warning. A dataset editors write gives each row its state in the columns `_status` and `_date`, of which only the rows on the site's way reach the content file, and a dataset a data source writes has none ([A row's state](#a-rows-state)). |
| `image-library/<ID>.json` | An entry of the image library, which no content file reads: `src`, `/media/<name>`; `alt`; `caption`, left out when it has none; `lossless`, `true` where the editor uploaded the file with *Lossless compression*, else left out, which records the editor's choice, while the original's own encoding is what the intake and the build go by; `displayWidth`, the image's display width, a whole number of pixels from 1 to 16383, left out where it fills the column, which a post's body copies with the image ([Images](#images)); and `focalPoint`, the image's focal point, `{ "x": 0.3, "y": 0.6 }`, left out where it has none, which a post copies with the image wherever it holds it, and may move there, the entry staying as it is ([Focal point](#focal-point)). |

A post's frontmatter holds `title`; `slug`, made from the title if left empty, cut at a word where that gives more than 240 characters, and refused where it is given with more; `parent`, the ID of a post of its type, in a hierarchical type; `status`, `draft`, `scheduled` or `published`, a draft when left out; `date`, which also says when a scheduled post goes live, and a scheduled post whose moment had passed when the intake first read it goes live at once, with that moment as its date and a warning; `triggers`, in place of `date`, on a scheduled post that waits for more than a moment alone ([Triggers](#triggers)); each field its type declares, a taxonomy's terms by their IDs, a list or, for a field of one term at most, the ID alone, a field of the type `document` its documents by their entries' IDs in the document library, in the same way, a field of the type `post` the posts it chooses by their IDs, in the same way, an image by `/media/<name>`, a featured image and a teaser's image `{ "src", "alt" }` with `focalPoint`, `{ "x", "y" }`, where it has one; where the type has the search and sharing fields, `search` (`title`, `description`, `canonical`, `noindex`, `nofollow`), `sharing` (`image`, `{ "src", "alt" }`, with `focalPoint` where it has one, `title`, `description`) and `structured` (`schema`), three groups the intake writes as the one `seo` map, and never `seo` itself, which is refused; `otherAddresses`, each `{ "address", "answer" }`, each translation's own on a site in several languages; on a site in several languages `translationKey` where the same ID does not tie a translation set; `originalAddress`, the address of the original, which the content file holds as it is; `translationsTogether`, on a site in several languages, `false` where an Editor uncoupled the post's translations, written alike in each and left out while they are coupled ([Publishing sets](#publishing-sets)); `feed`, on a post made from a feed alone ([A post made from a feed](#a-post-made-from-a-feed)); and `source`, on a post made from a data source alone ([A post made from a source](#a-post-made-from-a-source)). What the intake derives is in no source file: `modified`, `oldAddresses`, masters, `consent.json` and `not-found.md`.

A key nothing declares is left out with a warning. A key in a post's frontmatter that neither its type's fields nor the core read, such as a misspelt field or one the site description no longer declares, is published without its value, which stays in the source file; `parent` outside a hierarchical type and `search`, `sharing` and `structured` in a type without the search and sharing fields are such keys. So is a key in a term's file but its `name`, `slug`, `description`, `image` and, in a hierarchical taxonomy, `parent`; in a menu's file or one of its entries; in `redirects.json` beside `rules` and `released`, or in a rule; in `services.json` beside `services`; and in `settings.json` at its top, in a group, a group's part, its part per type, a type in it or its part for each form. Each such key gives one warning, `warning.key-undeclared`, naming the file and the key, and the entry or the setting it is in, at every build while the file holds it; the file is not refused for it. A key declared again shows its value at the next build. A file that is refused gives no such warning, since it publishes nothing, and the page for addresses not found, which publishes a post's title and body alone, gives none. `seo` in a post, a service's other key and an entry of `released` with another key are refused.

Each source file is read as it was saved, byte by byte. What a file in the repository says to Git or to Git LFS changes no other file, and nothing of what the site fetches: `.gitattributes`, `.gitmodules` and `.lfsconfig` have no effect on a build or on the live preview. `.gitattributes` alone is of use there, since Forgejo goes by it as it stores a file in Git LFS. A build warns of the other two. A symbolic link and a submodule are not read. ([ADR 0027](docs/adr/0027-let-the-intake-read-source-files-and-write-content-files-or-refusals.md))

### What a source file may hold

A source file is read alone, and one that is past a limit is refused alone, with what to do. Each limit is far above what anybody writes:

- At most 100 levels one within another, a list and its item a level each: quotes, lists, components and styles of text in a body, the MathML of a formula, a post's fields, and what a file of JSON holds.
- At most two million characters in a post, and ten million in a file of JSON, which are some 80,000 redirect rules.
- At most 30 MB, 30,000,000 bytes, in a dataset's source file, three times what its content file may take ([Datasets](#datasets)).
- At most 1,000 columns in a table.
- At most 255 bytes in the name of a file or of a folder, and 1,000 in a whole path. A letter beyond a to z takes two or more. A name is text in UTF-8.
- Not more marks in one text than the reader goes through in a few seconds. A mark is one the reader looks from to the end of its text, for what would end it: a colon above all, and a `$` that opens no formula, a `_`, a bracket or `www.`. A text is a paragraph, a list's item, or a whole table or quote. A table of 3,000 rows with a time in each is taken, and one of 10,000 is not: divide it, or make it a [dataset](#datasets).

### A post made from a feed

An Admin may have the site read RSS 2.0 or Atom feeds of other sites, each into a post type, and each item a feed gives after the feed was added becomes a published post, which mirrors its item: the feed reader, an account of its own in the source repository's Forgejo, writes its source file, and changes it again when its item changes, and deletes it when its item is withdrawn. Its frontmatter holds its `title`, the item's; `slug`, one no other post of its type holds in its folder, made from its title as the editor makes one, else from the last step of its link's path, else `item`, with `-2`, `-3` and on after it where another post holds that, and kept when the title changes; `status: published`; `date`, the item's publishing moment, or when the feed reader first read it where the item gives none or gives one ahead; an article's main headline, `headline`, its title; `originalAddress`, the item's link, where it has one; and `feed`, which marks it as a feed's, a JSON object of the item's ID in its feed, `item`, its RSS `guid` or Atom `id`, else its link; `version`, the SHA-256 of what tells that the item has changed, its title, its text, its date and its link; and `dropped`, the names of the body elements the item held that the post's type does not take, which the feed reader left out, keeping the text of a heading, a list, a quote and a code block as paragraphs, and which the intake warns of, where there were any; and `textOnly`, `true` where the item's HTML took too much memory or time to read, or made a body longer than a post's file may be, so that the post holds the item's text alone, as paragraphs, which the intake warns of too. Its body is the item's full content where it has one, else its summary, as the body elements its type takes. It holds nothing of the item's images.

```yaml
title: "The harbour opens at dawn"
slug: "the-harbour-opens-at-dawn"
status: published
date: 2026-11-25T08:00:00Z
headline: "The harbour opens at dawn"
originalAddress: "https://news.example.com/releases/17"
feed: {"item":"tag:news.example.com,2026:17","version":"3f1d…","dropped":["table"]}
```

Only the feed reader changes such a post. A change to its source file pushed by anyone else, which is not back at the version last accepted, is refused, and visitors still see the version the feed reader last left, where there is one; so is the file taken away, and so is `feed` taken away, since the ledger's `fromFeed` remembers it. A change Forgejo has not yet named anyone for waits, neither taken nor refused, while visitors see the version last accepted. Once Forgejo names the feed reader, a build takes it by itself; where it names anyone else, the build refuses it. One Forgejo has named no one for within ten minutes is refused, and once Forgejo has named the feed reader, the next build, of any save on the site, takes it (ADR 0008). A change made after `feed` was taken away waits for that push in the same way, whoever made it, and after the ten minutes only an Admin's is taken; so is only an Admin's after the file was deleted by a push Forgejo never names anyone for. When an Admin removes the feed, the feed reader takes `feed` out of each of its posts' files, which are then posts like any other, and keep their `originalAddress`.

### A post made from a source

A [data source](#data-sources) writes each post it gives as a published post of one of its `types`, under its own machine account, `source-<name>`, an account in the source repository's Forgejo that the seed makes for each source the site description declares. Its frontmatter holds what any post of its type holds, and `source`, which marks it as the source's, a JSON object of the source's `name` in the site description; `item`, the source's own key for the post; and `version`, which tells that what the source gave for the post has changed. The intake reads nothing of `source` into the content file. A field of the site's own may not be named `source`.

```yaml
title: "Year-end report, 2026"
slug: "year-end-report-2026"
status: published
date: 2027-02-11T07:00:00Z
attachments: ["5ce0a1b2c3d4"]
source: {"name":"exchange","item":"release-17","version":"9b2c…"}
```

The core writes what a run's answer changes in one commit by the source's account, and none where nothing changes. A post the source gives for the first time is a new source file, `<collection>/<ID>.md`, on a site in several languages in its main language's folder, with `title`, `slug`, one no other post of its type holds in its folder, made from its title as a feed's post's is and kept when the source changes the title, `status: published`, `date`, each field the answer gives, and `source`, whose `version` is the SHA-256 of the post's type, title, date, fields and body as the answer gives them, so that a post the source gives again unchanged is left as it is, unless its file is gone from the source repository, when it is written again. A post it withdraws is deleted; one its answer does not name stays as it is. A file it attaches, in a field of the type `document`, is an entry of the document library, `document-library/<ID>.json`, of its `title`, a `slug` made from the file's name, else its title, else `document`, that no other entry holds, and its `file`, an original named as an uploaded one is, with no `pages` and no `cover`; the post's field holds the entries' IDs. A file of the same name in the same field of the same post is the same document: it keeps its entry, its slug and its address, and bytes that changed are a new original in its entry. One the source no longer gives leaves the field, and its entry leaves the library, with its original where no other entry, an editor's or another source's, names it. A dataset's source file, `datasets/<name>.csv`, is written in the exact form, its rows sorted by key, each row put taking the place of the row of its key, and each row removed taken out. A run whose rows would take the file past what a dataset holds writes nothing, neither its posts nor its other datasets, and the source's next run that fits is written as usual; so is one that makes a file fit that already is too large, which the build refuses. A run that would take more than half of the source's posts off the site, or remove more than half of a dataset's rows, and more than one, is held, nothing of it written, until an Admin confirms it, which writes it and lets the build that publishes it through the [mass-deletion guard](#what-a-build-writes-adds-and-removes) for exactly what it removes. A post leaves the site where the run withdraws it, and where it gives it a `date` that has not come, until then, but for a legal page, which stays until an Admin chooses another; the two count together, and the *Sources* page tells the Admin which it is of each post, and to when, and which is a legal page, since one withdrawn goes with the others once the run is confirmed. A yes to a date is none to a withdrawal: a run that withdraws the post later is counted anew. A new post dated ahead takes nothing off and does not count. Posts and rows are counted against what the site shows, each once, whichever run removed it, and none an Admin has said yes to already, neither among those that go nor among how many there are, so that the build sees no deletion that no Admin was offered. What the site shows is what the last build published, with each post and each dataset it kept as an earlier build took it, since the change waits for Forgejo to name who pushed it, or was refused; those count where the run itself takes a post off, or changes the dataset, and the Admin is told how many of what would go went before the run. A run that removes what an earlier one added and the site does not show yet waits for the build under way, or the one asked for, for at most three minutes, and is counted by what that build published. Where that build takes longer, the run is counted by what it brings as well; and after a build that failed once it had published in the content repository, or that the guard stopped, by what the content repository holds too, which is what the guard counts by. An Admin is asked where any of these counts says that most goes. A new post counts among those that stay only once a build has published it, since a build under way may refuse it or leave it waiting, so an Admin is now and then asked about a run that then turns out to take less.

Only the source's account makes, changes and deletes such a post. A change to its source file pushed by any other account, which is not back at the version last accepted, is refused, naming the account and the source, and visitors still see the version the source last left; so is the file taken away, but where an Admin has said yes to a run that withdraws the post, and so is `source` taken away, since the ledger's `fromSource` remembers it. A file another account makes with `source` in it is refused too, and so is one the source's account marks as its source's where the version last accepted was not, so that no account takes over another's post by marking it. A dataset whose declaration names a source as its `source` is the source's in the same way: a change to `datasets/<name>.csv` by any other account, which is not back at what was last accepted, is refused, and its last content file stays. A change to either that Forgejo has not yet named anyone for waits as one to a feed's post does, and what follows after ten minutes is the same, an Admin's change of a post whose file was deleted by such a push among it. A source's account changes nothing else: a post that is not its source's, or of a type its source does not write, a dataset editors write, a term, the publishing sets, an image, the site settings and a menu, each such change refused, naming the account and the file, as a Reviewer's change is. The files a source attaches to its posts are documents, so its account may add an entry to the document library with its original, and change or delete an entry, or an original an entry names, where the entry's version last accepted was its own, which the ledger's `entries` remember, and no change after it is one Forgejo has not named anyone for; until it has, the source's change waits, and is refused after ten minutes. A change to any other, which is not back at what was last accepted, is none the site takes, and each post that names the document is refused, naming the account and the file. When a source is taken out of the site description, its posts are posts like any other, which an Editor may change, though `source` stays in their files until a save in the editor leaves it out; its account may still change the posts and the documents its source wrote, and makes no new post and adds no document.

### Triggers

A scheduled post waits for its *triggers* before it goes out: a moment, which has happened once it has passed, or the publishing of another post that meets the conditions an Editor gives, which has happened once such a post is published. One scheduled for a moment alone holds it in `date`, as it always has. One that waits for more holds them all in `triggers`, and no `date`: a list of rows, each a list of triggers, those on one row alternatives, combined by *or*, and the rows combined by *and*.

- **A moment**, `{ "moment": "<moment>" }`.
- **A post published**, `{ "published": [[<condition>, …], …], "since": "<moment>" }`: its conditions in rows the same way, every one of them about the same post. `since` is when the trigger was saved, new or changed, which the form writes at the save; only a post published from then on counts. A condition is `{ "type": "<type>" }`, the post is of the type, by its name in the site description; `{ "words": "<words>" }`, its title holds each word, whole and whatever its case; `{ "term": "<ID>" }`, it has the term, of any taxonomy, or one below it; or `{ "from": "<moment>", "to": "<moment>" }`, it is published within the window, either end left out where it has none, and never before `since`.

A post is published at its date on the site: its own, else the moment the intake first took it. The waiting post never counts for itself, nor a post that is refused. On a site in several languages a translation's post-published trigger counts only posts published in its own language, its words matched against their titles and its terms against their terms there. A trigger is a state, not an edge: a moment passed or a matching post published while no build ran still counts at the next. The post's `date` on the site is the moment its triggers came to hold, the last of those an *and* needs, so the same source gives the same date. A post that waits for a post that itself waited goes out in the same build, after it, and posts that wait for each other in a cycle wait. One that went out stays out, by the ledger's `released`, whatever becomes of what released it; one whose triggers change waits for its new ones. One whose triggers had held before the site first read it goes out at once, with that moment as its date and a warning, as a passed moment does. A post with triggers is refused where it also has a `date`, where they are not of this shape, where a moment is none, where a post-published trigger has no `since`, where a type is none of the site's, and where a window ends before it starts.

```yaml
status: scheduled
triggers:
  - - moment: 2026-12-01T08:00:00Z
    - published:
        - - type: article
        - - words: harbour opening
          - term: 3f9a1c2b7d01
      since: 2026-11-25T10:00:00Z
  - - published:
        - - from: 2026-11-26T00:00:00Z
            to: 2026-12-31T00:00:00Z
      since: 2026-11-25T10:00:00Z
```

This post goes out on the 1st of December, or before it once an article whose title holds both words, or which has the term, is published; and in either case not before some post is published within the window.

### Coming versions

A *coming version* is the next state of a post that is published: a whole post, saved beside the published one as a source file of its own, in the folder beside its type's collection, the collection's name with `-coming` after it. Its frontmatter holds what a post of its type holds, read and checked as a post's is, and three keys of its own:

- **`versionOf`**, the ID of the post it is a version of, a post of its type, on a site in several languages the post's file in the same language's folder.
- **`moment`**, the moment a scheduled coming version goes out, apart from its `date`, which is the post's date. One that waits for more than a moment holds its [triggers](#triggers) in `triggers` instead, and no `moment`.
- **`dateByMoment`**, `true` where the post is dated by the moment the version goes out, left out or `false` otherwise.

```yaml
title: "The offer"
slug: "offer"
status: scheduled
versionOf: 96ba709ec918
moment: 2026-12-01T08:00:00Z
dateByMoment: true
```

Its `status` means what a post's does. A draft is off. A scheduled one waits for its `moment`, or for its triggers, and a published one goes out at the next build; a `date` that lies ahead keeps no coming version waiting, and a `moment` is read of a scheduled one alone. Its `date` may not lie after the moment it goes out, since a published post dated ahead waits for its date, off the site: one that would go out so, at its `moment`, as its triggers come to hold, at its publishing set's moment, or at once where it is published, is refused at that moment, in its field `date`, and the check of the posts that wait foresees it. One with `dateByMoment` holds no `date` that counts. One that is on replaces its post: the intake writes the post's content file from it, under the post's ID and in the post's entry of the ledger, so that the post keeps its paths, its addresses, its old addresses and its `taken`, and where the version changes the slug, the post's address changes and the old one leads on, as when a published post's slug changes. The post's `date` is the version's own `date`, or, where it has none, the date the post had, by its own file, by its triggers or by its publishing set; with `dateByMoment` it is the moment the version went out. A post dated by the moment of the [publishing set](#publishing-sets) it went out with stays dated by it where the version's `date` is the one the post's own file held then, as it does when its own file is saved with that date. Its `modified` is that moment in each case, in the build the version goes out in. The moment a coming version went out is its `moment`; for one that waited for triggers, the moment they came to hold; and for a published one, the moment of the build that first took it so, each of which the ledger keeps. Of several coming versions of one post that are on, the one that went out last is the post, of two at one moment the one whose file's path sorts last.

A coming version the intake refuses leaves its post as it is, written from the coming version that went out before it, or from the post's own source file, and its refusals name the coming version, by its own ID and its file. While its post is not published, a draft, one that waits for its moment or its triggers, one a publishing set holds back, or one whose own file is refused for who changed it, for its status or because it cannot be read, a scheduled or published coming version waits, whatever its moment. One that names no post, a post whose source file is gone, or a post of another type than its folder's, is off. One that names a post made from a feed or from a data source is refused, whatever its status, and so is one a Reviewer or a data source's account pushed, and a coming version of a post chosen as a legal page pushed by anyone but an Admin. A scheduled one with neither a moment nor triggers, with a `moment` that is none, or with both a `moment` and `triggers`, is refused; one whose moment had passed when the site first read it goes out at once, as from that moment, with a warning.

A [publishing set](#publishing-sets) may hold a coming version, named by its own ID, with posts that have never gone out and with other posts' coming versions, and on a site in several languages its files, one in each language under one ID, form a set as a post's translations do, unless each says `translationsTogether: false`. One that goes out with a set goes out at the set's moment, which is then the moment it went out, its post's `modified`, and its post's `date` with `dateByMoment`. What a coming version names, a document or an image, is written and public from the build it goes out in, and never before ([Documents](#documents)).

It is no post of its own. No content file is its own, it has no address and no entry among the ledger's `posts`, a link `konzilo:<ID>` and a field of the type `post` that name its ID find no post, and its going out is no publishing that another post's [trigger](#triggers) waits for: a post a coming version gave another date, the version's own `date` or, with `dateByMoment`, the moment it went out, counts as published, for such a trigger, at the date it had before. What its post is for such a trigger, its title and its terms, is what the post is written from, the coming version's from the build it goes out in, so that a post that waits for a title or a term the version gives its post goes out in that build, as it does when a published post's own file is saved with them, and the build of the version writer's save changes nothing. The translation set its post is of stays the post's, whatever the version's `translationKey` says, and `feed` and `source` mark nothing in it. On a site in several languages each language's file replaces the post's file in that language alone, and a field held the same in every language is read from what the post is written from in the main language, its coming version there once that has gone out and the post's own file until then: a coming version that waits or is a draft gives no other language anything.

Once a coming version has gone out, the builder brings it into its post's own source file, by one save of the machine account `version-writer`, after the build that took it out: the post's file gets the coming version's file, each key that stays as it was written, without `versionOf`, `moment`, `dateByMoment` and `triggers`, with `status: published`, with the `translationKey` the post's own file held, and, where `dateByMoment` was on, with the moment the version went out as its `date`, or, where the coming version's file holds no `date`, with the date the post kept; and the coming version's file is removed, with each coming version of the post that went out before it. The same save removes each coming version that names a post whose source file is gone, in every language the site has, where the source's history says the post was deleted since a person last saved the coming version's file: one a person saved after its post went, as one restored from the *Deleted* page or saved from a form that was open when the post was deleted, stays, and so does one that names a post the history holds no deletion of. A machine account's save of the coming version's file, as a migration step's, is no such save. Each file is saved against the version the build read, so a file saved since leaves the save for the next build. A save that was not made is made by the next build, which the service's clock asks for at the start of each minute while the last build's record holds a coming version its post is written from and the source stands at the commit that build read, five times at most for one commit of the source. The build of that save writes the content files the build before it wrote. The save's message says, in a line for each file, what became of it and which account saved the coming version last, and the intake counts the save of the post's file as that account's ([ADR 0098](docs/adr/0098-keep-a-coming-version-of-a-published-post-as-a-source-file-of-its-own-which-replaces-its-post-when-it-goes-out.md)).

In the JSON the intake's command prints, `posts` holds each coming version's file after the posts', as it holds a post's, told from a post's by `versionOf`, the ID it names, `null` where it names none: its `file`, its own `id`, `type` and `title`; its `state`, `refused`, `live` while its post is written from it, `held-back` while a [publishing set](#publishing-sets) holds it back, with `heldBy`, `waiting` or `off`; its `status`; `at`, the moment it waits for; `why`, where it has a reason of its own to wait or be off, `post-unpublished`, `no-post`, or `replaced` for one that went out before the one that is the post; `out`, the moment it went out, once it has, with `wentOut`, `true`; `by`, the account that saved it last, while its post is written from it and one is known; `postDate`, the date its post keeps, while its post is written from it and its own file holds no `date`, which the version writer's save writes into the post's file; and its triggers as a post's. Its `address` is `null` and its `shown` `false`. A post written from a coming version is reported under the post's own file, as live, with `fromVersion`, the path of the coming version's file it is written from, which it keeps once the version writer's save has brought that version into the post's own file, for as long as that save is the file's last change. Each post that is live is reported with `date`, the date its content file holds, where its type has one: its own file's, or the moment it went out by its triggers, with its publishing set or by a coming version that dated it. The editor's form of a coming version gives the version that date where its file holds none.

A site's collection is never given a name that ends in `-coming`, and no field of a site's own is named `versionOf`, `moment` or `dateByMoment`.

### Publishing sets

Posts in a *publishing set* go out together, in the first build at which every one is due, or not at all. A member is due at its own moment: its scheduled moment, the moment its triggers hold, or, set to `published`, its `date` where it has one, else the moment the intake first took it. The set's moment is the latest of these, and each member's `date` on the site is the set's moment where its own is earlier. A member still a draft, refused, or due later holds the others back; a member that waits for another member's publishing goes out with the set, and a post outside the set that waits for a member's publishing sees it published at the set's moment, so it goes out no earlier, dated by that moment. Only a refused member is refused; the others are *held back*, the intake's state `held-back`, each naming the member that holds it, `heldBy`: `{ "file", "id", "type", "title", "why", "at" }`, `why` one of `refused`, `draft`, `post-unpublished`, `triggers`, `unconfirmed`, where the holder's change waits for Forgejo to name who pushed it (ADR 0008), and `moment`, `at` the set's moment where it is known, and `translation`, `true`, where the holder is the member's own translation. A post that has gone out once is free of every set for good, also after it is taken off the site, so its later changes go out alone, and a translation added to a post already out holds nothing: a set ties no post whose ID has gone out in any language.

An Editor makes a set on a post's form, and the source keeps the sets in `publishing-sets.json`, never in a post's file:

```json
{
  "sets": [
    { "members": [{ "post": "3f9a1c2b7d01" }, { "post": "96ba709ec918" }] }
  ]
}
```

Each member is an object naming its kind by its one key, a post by its ID, which is every translation's; a member of another kind is passed over, so that one can be added later beside it. Sets that share a post are one set, and an ID no post has is no member.

A [coming version](#coming-versions) is a member as a post is, named under `post` by its own ID, never its post's, with posts that have never gone out and with other posts' coming versions. It is due at its `moment`, at the moment its triggers hold, or, set to `published`, at the moment the intake first took it so; while it is a draft or refused it holds the others, and while it waits for its post, which is not published, it holds them too, `why` then `post-unpublished`. A coming version that holds a member is named in `heldBy` by its post's title, with `versionOf`, the post's ID, and its own file and ID. Once it has gone out it is free of every set, as a post is, and one that names no post is no member. A set ties posts language by language: a post's translation in Swedish to the other post's in Swedish. On a site in several languages a post's translations form a set too, unless each of their files says `translationsTogether: false`, and so do a coming version's files in its languages, which no set ties to its post's; a translation with no partner in the other post's languages goes by its own post's. What goes out together is each whole these ties connect. A file the intake cannot read, or one a Reviewer was the last to change, is refused, naming the file, and the sets the ledger last took stand meanwhile. On a site in one language `translationsTogether` is ignored.

A site's demo content, the fictional content a local copy starts with, is content files, never source files. It holds a scheduled post as a post whose `date` lies ahead, and a draft as a post whose frontmatter says `status: draft`, after its title, a key no other content file holds, with no `date`, since it has not been published. Compose's seed makes each post a source file with `status: published`, but one dated after the moment it seeds, which it makes `scheduled` for that `date`, and a draft, which it makes `draft`, whatever its date, keeping the date it has as the draft's moment. `draft` is the one status demo content says; the seed reads another as none. A copy without Compose leaves a draft and a scheduled post out of the content folder it fills, so the folder never holds the key, and one filled after a scheduled post's moment holds that post as published. The page for addresses not found, `not-found.md`, is never scheduled or a draft, whatever its date and status: the seed makes it `published`, and a copy holds it. On a site in several languages the seed makes it a page in each language's folder that has it, from `not-found.md` and each `not-found/<tag>.md`, under one ID, which the settings choose.

Demo content holds a document as the content folder does, `documents/<slug>.<type>` with its facts file beside it, naming its type, ([Documents](#documents)), and a post names it by its address. Compose's seed makes of each what an editor's upload leaves: an entry of the document library, `document-library/<ID>.json`, its ID made from the slug, with the `title`, the `slug`, the `pages` and the `cover` its facts give, the cover's master an original in `media/`, `{ "src": "/media/<name>", "alt" }`; and its original, `documents/<slug>-<first ten hexadecimal digits of its SHA-256>.<type>`, the file's bytes as they are. A post's field of the type `document` and a link in its body to the document's address name it by that ID, as a link to a post does. A post's field of the type `post` names each post it chooses by the post's content file, `{ "file": "<path>" }`, and the seed makes of it the post's ID, as it does of a post list's condition that names a post by its content file. The seed makes an entry of every document, whatever names it, so that a build publishes the one a published post names, and the intake reads its size and hash from the original, not from the facts. A file without a facts file of its type beside it is no document. A copy without Compose copies `documents/` as it is.

Demo content holds a [publishing set](#publishing-sets) as posts whose frontmatter lists the others they are set to be published with under `publishedWith`, each by its file's path in the demo content, such as `articles/the-report.md`, a key no other content file holds. One member that names the others is enough, and posts that name one another, directly or through another, are one set. Compose's seed writes the sets into `publishing-sets.json`, each member by the ID it gives the post's source file, as a save of the members leaves it, and holds the key in no source file; it writes no such file where demo content says no set. Only a post not yet published can be a member, a scheduled post or a draft: a mark on a post the seed makes published is read as none, and so is a path to such a post, or to no post of the demo content, each with a line of the seed's that names the post. A copy without Compose leaves the members out, as it leaves out every scheduled post and draft, and the key out of any post it copies, one filled after the members' moments among them, saying so of each, so the content folder never holds it. It takes the key out of the text, written bare or quoted at the start of a line, with its value, blank lines among it, and leaves the rest of the file as it is; where the key is written otherwise, as inside frontmatter written as one flow mapping, the copy stops, naming the post, and leaves no content folder.

Demo content holds a [coming version](#coming-versions) of one of its posts as a file in the folder beside the post's collection, `<collection>-coming/<name>.md`, on a site in several languages `<collection>-coming/<tag>/<name>.md`, a folder no content folder has: a whole post of its type, written as a content file is, under a name of the writer's choice. It names its post under `versionOf`, by the post's file's path in the demo content, such as `pages/opening-hours.md`. It is a draft where it says `status: draft`, and else scheduled for what it gives under `moment`: a moment, as written, or a span of time, as ISO 8601 writes a duration in whole weeks, days, hours and minutes, `P2W`, `P30D`, `P1DT12H`, `PT20M`, which is counted from the minute the demo content is seeded, so that the moment lies ahead in every copy. `dateByMoment: true` is the source file's own key. Compose's seed makes of it a coming version's source file, `<collection>-coming/<ID>.md`: its `versionOf` the ID the seed gives its post, its `status` `draft` or `scheduled`, its `moment` the moment, its `slug` and `parent` its post's, its `date` its own or else its post's, unless it says `dateByMoment: true`, and the rest as the seed makes a post's. Its ID is made from its post's ID and its own path below its folder, on a site in several languages below its language's folder there, so that it is the same at every seeding, and the files of one coming version in several languages are those of one name that each name their language's file of one post. One written with a moment that has passed is seeded `scheduled` all the same, and goes out at the first build with the warning that says so. The seed stops, naming the file and what is wrong, where a coming version names no post, a path that is no post of the demo content, a post of another type or another language, or a post the seed makes a draft or scheduled, where it is neither a draft nor given a moment, and where its moment is neither a moment nor a span. `publishedWith` is read in no coming version, with a line of the seed's that names it. A copy without Compose leaves every folder of coming versions out of the content folder it fills, whatever the moment, saying so of each file.

In a body, a link to a post or to a term's page is `[text](konzilo:<ID>)`, with `#<anchor>` or not, and `konzilo:<tag>/<ID>` for one in another language. A link to a term leads to its page in the linking post's language, and where the term has no page there, the site shows the link's text alone, with a warning, as for a term without a page. A link to a document is `[text](konzilo:<ID>)` by its entry's ID in the document library, which the same generator makes, so the ID alone tells it from a post's; it takes no `#<anchor>`, and the intake refuses one with an anchor, and one whose entry is gone. A menu entry or a setting that names a document is refused. An image is `![alt](/media/<name>)`, one with a display width `![alt](/media/<name> "width=<pixels>")`, and one with a focal point `![alt](/media/<name> "focus=<x>,<y>")`, after the display width where it has both. A post list names its terms by their IDs. A file named with a leading dot, another kind of file, and a folder no collection names are left alone.

A source file the intake cannot publish is *refused*, and one it publishes otherwise than it holds gets a *warning*. Each is data, in the JSON the intake's command prints: what it is about, the `post` by `id`, `type` and `title`, and its `file`, or the `file` alone; where, the `block` by `path` and `name`, the `field` by `name` and `label`, the label the form shows it by, the core's by language or the site's own, the `entry`, the `setting` and the `line`, each it has; its reason by `name` in the core's catalogues, such as `refusal.image-alt` or `warning.image-narrow`, and the `values` that fill it; and the `reason` and the whole `message` in British English. A value is a text or a number as it is, `{ "name", "values" }` for a text by name of its own, `{ "field" }` for a field's label, the site's own or the core's, one text or texts by language, which names the field as the form shows it, `{ "label" }` for a type's plural or a taxonomy's label, which describes, and so starts with a small letter but in an abbreviation, `{ "moment" }` for a date and time, which each reader shows in its language's form and its own time zone, named, `{ "language" }` for a language by its tag, which each reader names in its language as the editor's switcher of a pane does, `Swedish (Sweden)`, or `{ "and": […] }` or `{ "or": […] }` for a list of values. The editor shows each in its interface language, and the command line and the build log write the British English. A reason the site gives in its own words, from its components' check or an attribute's `refusal`, has no `name`, and its `reason` is those words. A *foreseen refusal*, what would refuse a scheduled post that waits once its moment comes, has the same shape, with `foreseen: true` and `at`, the moment it was reckoned at, or null for a post that waits for triggers nothing known tells the moment of, which is reckoned as the site stands now: the intake's command prints them with `--foresee`, by each waiting post's source file, `{ "foreseen": { "<file>": [ … ] } }`, and writes nothing.

## What is not the format

What the site's design makes of the content files is not the format: the HTML a template wraps a post in, an embed's player and its consent placeholder, the sizes Astro makes of each master, and the colours of a code block. The HTML in this document's examples is what this core's reader renders, shown to say what a shape means. Nor are the site description and the site's own templates and styles part of the format.

## Every element in one file

A page that holds every body element. It names images, so it is read; every block of it but its image and its gallery is in the exact form, and a site built from this document's examples shows each element but the right to object, since that site counts no visits without storage.

````markdown file=pages/a-tour.md tour
---
title: "A tour of every element"
date: 2026-11-03T12:00:00Z
modified: 2026-11-03T12:00:00Z
---

A paragraph with **bold**, _italic_, `inline code`, ~~struck~~ text, H<sub>2</sub>O, E = mc<sup>2</sup>, a formula, $\pi r^2$, 10 kg and a footnote[^1].\
A line break, [a link](https://example.com/), [a page of the site](/pages/about-us/) and <a href="https://example.com/offer" target="_blank" rel="noopener nofollow">a link that opens in a new tab</a>.

## <a id="headings"></a>A heading at level 2

### Level 3

#### Level 4

##### Level 5

###### Level 6

- A bulleted item
  - A nested item
- Another item

1. A numbered item
2. Another one

> A quoted paragraph.
>
> <cite>Someone, _somewhere_</cite>

```
npm test
```

$$
a^2 + b^2 = c^2
$$

| Item | Price |
| --- | ---: |
| Tent | 120 |

<figure>
<table>
<caption>What we packed</caption>
<thead>
<tr><th>Item</th><th style="text-align: right">Price</th></tr>
</thead>
<tbody>
<tr><td>Tent</td><td style="text-align: right">120</td></tr>
</tbody>
<tfoot>
<tr><td>Total</td><td style="text-align: right">120</td></tr>
</tfoot>
</table>
<figcaption>Source: the packing list</figcaption>
</figure>

https://www.youtube.com/watch?v=Kz3pQ8vXw1A

![A lantern on the quay](../media/quay-3f9a1c2b7d.webp)\
The quay _at dusk_

![A red barn](../media/red-barn-faf546aae9.webp)
![A lake at dawn](../media/lake-at-dawn-500a71b248.webp)
A farm in summer

::post-list{type="article" number="3" presentation="rows" group="year"}

::form{name="contact"}

::consent-objection

[^1]: A footnote's text.
````
