# Konzilo's public API

This is what a release of Konzilo is numbered against: what a site's own files and data rely on, what editors and Admins use in the editor, and what a monitor asks a site ([ADR 0011](adr/0011-pin-a-versioned-core-in-each-site-repository.md), [ADR 0112](adr/0112-declare-konzilos-public-api-in-one-list-that-a-test-holds-to-the-code.md)). Each entry says where its detail is. A test, `tests/public-api.test.js`, holds every part the code can list to this document, from the code itself: an option of the Astro integration, a key or a kind of field of the site description, a value or a setting of a design, an entry point, a component or a command of the package, a `konzilo` subcommand or one of its options, a setting Compose reads, and a group or a page of the editor. One without an entry here fails it, naming it, and so does an entry for one that is gone.

## How a release is numbered

- **By Semantic Versioning 2.0.0, as written,** with no rule of Konzilo's own ([semver.org](https://semver.org/spec/v2.0.0.html)). A change to what this document lists that is not backward compatible is a major, and the site's developer checks the site against it. New or changed function that is backward compatible is a minor, so that a site that works with one minor works with every later minor of the same major. Backward compatible bug fixes alone, a security fix among them, are a patch; a fix may be noticed, since it makes something work as intended.
- **Below 1.0.0 nothing is guaranteed,** a patch included, and what would raise the major raises the minor ([the release guide](agents/release.md), step 2).
- **How something looks.** A fix of a visual fault, what was drawn wrong drawn as intended, is a patch. An intended change of how something looks is a major.
- **A deprecation** is a minor, and comes before the removal, which is a major.
- **A raised dependency** is a patch where it fixes a fault, and a minor where it brings new function. One that changes what this document lists, such as a new major of Astro, is numbered by that change.
- **Removing what an editor uses** is a major, as removing what a site's files rely on is.
- **What this document does not list** may change in any release, which is numbered by what the change does to what it lists.

## What a site's own files rely on

### The site description's keys

The keys `site-description.json` takes at its top, which declare the content model ([ADR 0025](adr/0025-declare-the-content-model-in-one-json-site-description.md)).

| Key | What it declares | Detail |
|---|---|---|
| `language` | The site's language, a locale such as `en_GB` | [Content format](../content-format.md#the-site-description), [ADR 0041](adr/0041-build-every-release-for-the-public-host-and-declare-the-sites-language.md) |
| `languages` | The site's languages, the main one first | [Several languages](../content-format.md#several-languages), [ADR 0042](adr/0042-publish-a-site-in-several-languages-with-a-prefix-per-language.md) |
| `interfaceLanguage` | The editor's language, apart from the site's | [ADR 0066](adr/0066-translate-the-editors-texts-through-catalogues-in-an-interface-language-of-its-own.md) |
| `timeZone` | The site's time zone, by its IANA name | [Content format](../content-format.md#the-site-description), [ADR 0083](adr/0083-let-a-site-declare-its-time-zone-and-show-and-take-every-date-and-time-in-it.md) |
| `adminPath` | The public site's path to the editor, `/admin` by default, or `false` | [Content format](../content-format.md#the-site-description), [ADR 0093](adr/0093-lead-a-path-on-the-public-site-to-the-editor-admin-by-default.md) |
| `images` | The widths an uploaded image is checked against | [Content format](../content-format.md#the-site-description) |
| `types` | The post types, the built-in ones and the site's own, each with its collection, address, elements and fields | [Content format](../content-format.md#the-site-description), [The built-in types](../content-format.md#the-built-in-types) |
| `taxonomies` | The taxonomies, each with its collection, its parents and its address | [A term](../content-format.md#a-term), [ADR 0038](adr/0038-give-terms-a-description-and-a-parent-and-build-no-archive.md) |
| `presentations` | The ways the design shows a post list, each with its options | [Post lists](../content-format.md#post-lists), [ADR 0039](adr/0039-write-a-post-list-as-a-directive-evaluated-at-every-build.md) |
| `menus` | The places in the design that hold a menu | [A menu](../content-format.md#a-menu), [ADR 0033](adr/0033-keep-menus-settings-and-the-sites-identity-in-files-an-admin-edits.md) |
| `settings` | The site's own settings | [The site settings](../content-format.md#the-site-settings), [ADR 0033](adr/0033-keep-menus-settings-and-the-sites-identity-in-files-an-admin-edits.md) |
| `consent` | The site's departures from the consent rules, and the domain the choice is kept on | [The service registry](../content-format.md#the-service-registry), [ADR 0049](adr/0049-manage-consent-with-konzilos-own-client-from-one-service-registry.md) |
| `security` | The site's opt-ins to its security headers | [ADR 0051](adr/0051-write-security-headers-and-an-enforced-policy-into-each-release.md) |
| `forms` | The site's forms, with their fields and texts | [Forms](../content-format.md#forms), [ADR 0045](adr/0045-let-a-developer-make-each-form-and-an-editor-choose-among-them.md) |
| `datasets` | The datasets, each with its columns, its key and who writes it | [Datasets](../content-format.md#datasets), [ADR 0086](adr/0086-hold-rows-of-structured-data-as-datasets-one-csv-file-each-that-templates-read-and-components-are-handed.md) |
| `sources` | The data sources, each with its module, what it writes and its settings | [Data sources](../content-format.md#data-sources), [ADR 0087](adr/0087-run-a-sites-own-data-sources-in-a-container-of-their-own-and-write-what-each-gives-through-the-intake.md) |
| `search` | The address of the search page | [Content format](../content-format.md#the-site-description), [ADR 0053](adr/0053-search-with-typesense-indexed-from-the-published-files.md) |
| `components` | The site's own components, each by a name that begins with `site-`, with what an editor reads for each of them, for its settings, `label`, and for their values, `valueLabels` | [A site's own components](../content-format.md#a-sites-own-components), [ADR 0060](adr/0060-let-a-site-declare-its-components-and-check-what-they-hold.md) |
| `componentLabels` | The labels the site gives Konzilo's components, their settings and their settings' values, and the texts of their reasons | [Konzilo's components](../content-format.md#konzilos-components) |
| `componentChecks` | The module of the site's own files that checks what its own components hold | [What a component's check gives](../content-format.md#what-a-components-check-gives) |

### The kinds of field

What a type's `fields`, a setting, a form and a dataset may declare, each with the keys it takes as the content format says ([A post's file](../content-format.md#a-posts-file)).

#### A type's fields of the core

A type declares each by its name; the title is every post's and is not declared.

| Field | What it holds | Detail |
|---|---|---|
| `date` | The post's date | [The frontmatter](../content-format.md#the-frontmatter) |
| `modified` | When the post was last changed | [The frontmatter](../content-format.md#the-frontmatter) |
| `excerpt` | A plain text that sums the post up | [The frontmatter](../content-format.md#the-frontmatter) |
| `image` | The post's featured image | [The frontmatter](../content-format.md#the-frontmatter) |
| `breadcrumb`, `eyebrow`, `headline`, `subheadline`, `standfirst`, `teaser` | An article's parts, each falling back by one set of rules | [ADR 0062](adr/0062-give-an-article-its-parts-as-the-cores-fields-and-fall-back-by-one-set-of-rules.md) |
| `seo` | The search and sharing fields | [The frontmatter](../content-format.md#the-frontmatter), [ADR 0046](adr/0046-generate-search-and-sharing-metadata-from-templates-an-admin-edits.md) |

A field that names a taxonomy, `{ "taxonomy": "<name>" }`, holds the post's terms of it ([A term](../content-format.md#a-term)), and every other is a field of the site's own, of a type below.

#### The types of the site's own fields and settings

| Type | What it holds | Detail |
|---|---|---|
| `string` | A text, or a choice among options | [The site settings](../content-format.md#the-site-settings) |
| `number` | A number | [The site settings](../content-format.md#the-site-settings) |
| `integer` | A whole number | [The site settings](../content-format.md#the-site-settings) |
| `boolean` | A yes or a no | [The site settings](../content-format.md#the-site-settings) |
| `date` | A day with no zone | [ADR 0083](adr/0083-let-a-site-declare-its-time-zone-and-show-and-take-every-date-and-time-in-it.md) |
| `moment` | A day and a time of day, in UTC; a post's field alone | [ADR 0083](adr/0083-let-a-site-declare-its-time-zone-and-show-and-take-every-date-and-time-in-it.md) |
| `post` | Posts of the site by their IDs; a setting's, one post with an address | [Posts that choose posts](../content-format.md#posts-that-choose-posts), [ADR 0088](adr/0088-let-a-posts-field-choose-other-posts-by-their-ids.md) |
| `document` | Documents of the document library; a post's field alone | [Documents](../content-format.md#documents), [ADR 0081](adr/0081-keep-documents-in-a-library-and-publish-each-by-what-names-it-at-an-address-that-stays.md) |
| `insert` | A post of a type without an address, which a template places; a setting's alone | [ADR 0082](adr/0082-let-a-setting-choose-an-insert-a-post-of-a-type-without-an-address-that-a-template-places.md) |
| `image` | An image of the image library; a setting's alone | [The site settings](../content-format.md#the-site-settings) |

#### The controls

The `control` a field or a setting of the site's own is shown with in the editor.

| Control | Shows | Detail |
|---|---|---|
| `text`, `textarea` | A text on one line, or on several | [The site settings](../content-format.md#the-site-settings) |
| `select` | A choice among the field's `options` | [Content format](../content-format.md#the-site-description) |
| `country` | A choice of a country, written as its two-letter code | [The site settings](../content-format.md#the-site-settings) |
| `number` | A number or a whole number | [The site settings](../content-format.md#the-site-settings) |
| `toggle` | A yes or a no | [The site settings](../content-format.md#the-site-settings) |
| `date`, `moment` | A day, or a day and a time of day in the site's time zone | [ADR 0083](adr/0083-let-a-site-declare-its-time-zone-and-show-and-take-every-date-and-time-in-it.md) |
| `post`, `document`, `insert`, `image` | The choice of what the type of the same name holds | [The types above](#the-types-of-the-sites-own-fields-and-settings) |

#### A form's fields

| Kind | What a visitor gives | Detail |
|---|---|---|
| `text`, `email`, `tel`, `textarea` | A text, an e-mail address, a telephone number, or a text on several lines | [Forms](../content-format.md#forms), [ADR 0045](adr/0045-let-a-developer-make-each-form-and-an-editor-choose-among-them.md) |
| `select`, `radio`, `checkboxes` | One choice, or several, among the field's options | [Forms](../content-format.md#forms) |
| `checkbox` | A yes or a no | [Forms](../content-format.md#forms) |
| `acceptance` | A box that must be ticked, such as reading the privacy policy | [Forms](../content-format.md#forms) |

#### A dataset's columns

| Type | What a cell holds | Detail |
|---|---|---|
| `string`, `number`, `integer`, `boolean`, `date`, `moment` | As a field of the same type does, written in its CSV file | [Datasets](../content-format.md#datasets) |

### The Astro integration's options

What `konzilo({ … })` in a site's `astro.config.mjs` takes. Each is described above the integration's function, with its default.

| Option | What it takes | Detail |
|---|---|---|
| `directives` | A component for a directive: a component of the site's own, the form, or one of Konzilo's components that the site draws itself | [What a site gives the integration](site-design.md#what-a-site-gives-the-integration), [the integration](../src/astro/index.js) |
| `presentations` | A component for each presentation the site description declares, one of the site's own or in place of Konzilo's | [What a site gives the integration](site-design.md#what-a-site-gives-the-integration) |
| `emptyList` | The site's text for a list that matches nothing | [The integration](../src/astro/index.js), [site-texts.js](../src/astro/site-texts.js) |
| `formTexts` | The site's own texts for its forms | [The integration](../src/astro/index.js), [forms.js](../src/astro/forms.js) |
| `texts` | The site's own texts in each language, over the core's | [The integration](../src/astro/index.js), [site-texts.js](../src/astro/site-texts.js) |
| `searchPage` | The site's search page | [What a site gives the integration](site-design.md#what-a-site-gives-the-integration), [Search](site-design.md#search) |
| `termPage` | The site's page of a term | [What a site gives the integration](site-design.md#what-a-site-gives-the-integration) |
| `bodyStyles` | Stylesheets of the site's own for a body, beside its design's | [What a site gives the integration](site-design.md#what-a-site-gives-the-integration), [ADR 0030](adr/0030-build-the-body-field-on-crepe-with-konzilos-own-nodes.md) |
| `bodyClass` | A class the site's own templates wrap a body in, which its `bodyStyles` are written for | [What a site gives the integration](site-design.md#what-a-site-gives-the-integration) |
| `tokens` | Custom properties of the site's own that hold its theme colours, in place of its design's | [What a site gives the integration](site-design.md#what-a-site-gives-the-integration) |
| `images` | The widths, sizes and ratio the site's own templates draw an image in, by context, in place of its design's | [What a site gives the integration](site-design.md#what-a-site-gives-the-integration), [image-versions.js](../src/astro/image-versions.js) |
| `linkNotes` | Whether a printed page gives its links' addresses as numbered notes | [Printing](site-design.md#printing), [ADR 0085](adr/0085-give-a-printed-pages-links-as-numbered-notes-and-say-which-page-of-a-list-it-holds.md) |

### A design's values

The custom properties a design file gives under `values`, each a CSS value that Konzilo writes into the site's stylesheet as it stands ([ADR 0100](adr/0100-draw-every-sites-components-in-konzilo-and-take-its-look-from-a-design-an-admin-imports.md)). The schema says what each is for. One a design leaves out is the default design's.

| Value | What it is | Detail |
|---|---|---|
| `--kz-<surface>-<role>-<mode>` | A colour on a Surface, in light or dark mode | [The schema](../src/design/schema.json) |
| `--kz-<surface>-opacity-<mode>` | How opaque a Surface's background is over what lies under it | [The schema](../src/design/schema.json) |
| `--kz-shadow-<shadow>-<ground>` | A shadow on a light or a dark ground | [The schema](../src/design/schema.json) |
| `--kz-type-<style>-<part>` | A part of a text style's type | [The schema](../src/design/schema.json) |
| `--kz-type-window`, `--kz-type-base` | What the text styles' sizes are written with | [The schema](../src/design/schema.json) |
| `--kz-typeface-main`, `--kz-typeface-monospace`, `--kz-typeface-heading`, `--kz-typeface-heading-1`, `--kz-typeface-display`, `--kz-typeface-label` | The typefaces | [The schema](../src/design/schema.json) |
| `--kz-space-component-gap`, `--kz-space-column-gap`, `--kz-space-band`, `--kz-space-plate`, `--kz-space-table-cell` | The spaces | [The schema](../src/design/schema.json) |
| `--kz-layout-wide`, `--kz-layout-narrow`, `--kz-layout-aside-min`, `--kz-layout-side-margin` | The widths and margins of the page's layout | [The schema](../src/design/schema.json) |
| `--kz-radius-control`, `--kz-radius-card`, `--kz-frame-width`, `--kz-frame-color-light`, `--kz-frame-color-dark` | The corners, and the line round plates and buttons | [The schema](../src/design/schema.json) |
| `--kz-header-logo-height`, `--kz-page-fill-light`, `--kz-page-fill-dark` | The logo's height, and what the page is filled with | [The schema](../src/design/schema.json) |
| `--kz-duration-feedback`, `--kz-duration-movement`, `--kz-easing-standard` | How long a movement takes, and how it goes | [The schema](../src/design/schema.json) |
| `--kz-theme-primary`, `--kz-theme-base` | The site's colours outside a page, as in a browser's bar | [The schema](../src/design/schema.json) |

### The words in a value's name

| Word | What it is | Detail |
|---|---|---|
| `page`, `raised`, `tint`, `brand`, `inverse`, `accent`, `picture-light`, `picture-dark`, `status-info`, `status-success`, `status-warning`, `status-error`, `tint-secondary`, `brand-secondary`, `accent-secondary`, `tint-tertiary`, `brand-tertiary`, `accent-tertiary` | `<surface>`, a kind of Surface | [The schema](../src/design/schema.json) |
| `background`, `background-alt`, `background-hover`, `text`, `text-muted`, `border`, `border-strong`, `link`, `accent`, `focus`, `info`, `success`, `warning`, `error`, `button-background`, `button-text`, `button-background-hover` | `<role>`, what a colour is for on a Surface | [The schema](../src/design/schema.json) |
| `light`, `dark` | `<mode>`, the page's, or `<ground>`, what a shadow falls on | [The schema](../src/design/schema.json) |
| `header`, `header-panel`, `panel`, `page`, `box`, `box-lifted` | `<shadow>`, whose shadow it is | [The schema](../src/design/schema.json) |
| `body`, `lead`, `small`, `heading-1`, `heading-2`, `heading-3`, `heading-4`, `heading-5`, `heading-6`, `display`, `label`, `mono` | `<style>`, a text style | [The schema](../src/design/schema.json) |
| `size`, `line-height`, `weight`, `letter-spacing`, `features`, `stretch`, `variation` | `<part>`, a part of a text style's type | [The schema](../src/design/schema.json) |

### A design's settings

What a design file gives under `settings`, each by its path. A setting changes the HTML or the behaviour of one of Konzilo's components, and the schema says what each may be. One a design leaves out is the default design's.

| Setting | What it settles | Detail |
|---|---|---|
| `type.body.features-from`, `type.lead.features-from`, `type.small.features-from`, `type.heading-1.features-from`, `type.heading-2.features-from`, `type.heading-3.features-from`, `type.heading-4.features-from`, `type.heading-5.features-from`, `type.heading-6.features-from`, `type.display.features-from`, `type.label.features-from`, `type.mono.features-from` | The width of the window from which a text style has its features | [The schema](../src/design/schema.json) |
| `type.heading-1.color` | The colour of a heading of level 1 | [The schema](../src/design/schema.json) |
| `frame.color` | The colour of the line round plates and buttons | [The schema](../src/design/schema.json) |
| `page.shadow`, `page.edge-line`, `page.band-line` | The page's shadow on the footer, and the lines round it and between its bands | [The schema](../src/design/schema.json) |
| `header.search-surface`, `header.search-blur`, `header.search-heading`, `header.search-links`, `header.search-close`, `header.search-placeholder` | The opened search | [The schema](../src/design/schema.json) |
| `header.arrangement`, `header.attachment`, `header.start`, `header.autohide`, `header.surface`, `header.translucent`, `header.identity`, `header.brand-axis`, `header.slogan-place`, `header.link-menu`, `header.menu-button`, `header.search`, `header.cta`, `header.numbered`, `header.menu-above`, `header.menu-below` | The header, its parts and how they stand | [The schema](../src/design/schema.json) |
| `footer.attachment`, `footer.fill`, `footer.b-align`, `footer.upper.surface`, `footer.upper.cells.a1`, `footer.upper.cells.b1`, `footer.upper.cells.a2`, `footer.upper.cells.b2`, `footer.lower.surface`, `footer.lower.cells.a1`, `footer.lower.cells.b1`, `footer.lower.cells.a2`, `footer.lower.cells.b2`, `footer.horizontal-rules`, `footer.vertical-rule`, `footer.rule-extent` | The footer, its two bands and their cells | [The schema](../src/design/schema.json) |
| `breadcrumbs.show`, `breadcrumbs.separator`, `breadcrumbs.home`, `breadcrumbs.current`, `breadcrumbs.narrow` | The breadcrumbs | [The schema](../src/design/schema.json) |
| `hero.picture`, `hero.surface`, `hero.overlay`, `hero.height`, `hero.place`, `hero.align`, `hero.type`, `hero.h1` | The hero | [The schema](../src/design/schema.json) |
| `tabs.rule-place`, `section.picture-side`, `logos.colors` | The tabs' rule, the side of a section's picture, and the logos' colours | [The schema](../src/design/schema.json) |

### The package's entry points

What a site's templates and code import from `@konzilo/core`, by the package's `exports`. Every name an entry point exports is in the public API, as the comment above it in its file says it.

| Entry point | What it gives | Detail |
|---|---|---|
| `@konzilo/core/astro` | The integration, and the reading of the content folder: the collections, a dataset, a post's body and summary | [astro/index.js](../src/astro/index.js) |
| `@konzilo/core/astro/*.astro` | The components below | [The components](#the-components) |
| `@konzilo/core/article-parts` | An article's parts and what each falls back to | [article-parts.js](../src/format/article-parts.js) |
| `@konzilo/core/astro/breadcrumbs` | A page's breadcrumbs | [breadcrumbs.js](../src/astro/breadcrumbs.js), [Breadcrumbs](site-design.md#breadcrumbs) |
| `@konzilo/core/astro/chosen-posts` | The posts a field of the type `post` chooses | [chosen-posts.js](../src/astro/chosen-posts.js) |
| `@konzilo/core/astro/documents` | A document's facts, a post's documents and a document's size | [documents.js](../src/astro/documents.js) |
| `@konzilo/core/astro/design` | `designPage()`, what a page is, told to the components that draw it; `designedPage()`, the same where a component may stand in a page that has not said it; and `siteFrame()`, the frame every page stands in | [How a page is drawn](site-design.md#how-a-page-is-drawn), [design-page.js](../src/astro/design-page.js) |
| `@konzilo/core/astro/helpers` | The common ways a template works on its data: dates, terms, addresses, links to an address from a field, summaries, the meta line | [helpers.js](../src/astro/helpers.js) |
| `@konzilo/core/astro/images` | The widths and sizes of each image context, for Astro's `<Image>` | [images.js](../src/astro/images.js) |
| `@konzilo/core/astro/post-lists` | A list's posts, a post's related posts, a term's pages and a pager | [post-lists.js](../src/astro/post-lists.js) |
| `@konzilo/core/astro/site-settings` | The site settings and the menus a page shows, in its language | [site-settings.js](../src/astro/site-settings.js) |
| `@konzilo/core/astro/languages` | The languages of a site's pages, the links between them, and the start page's pages | [site-languages.js](../src/astro/site-languages.js) |
| `@konzilo/core/astro/search` | The search page's address and the texts of search | [search.js](../src/astro/search.js) |
| `@konzilo/core/catalogues/*` | The core's texts in each language it has a catalogue for | [ADR 0066](adr/0066-translate-the-editors-texts-through-catalogues-in-an-interface-language-of-its-own.md) |
| `@konzilo/core/consent/*` | The consent's client, its markup, its words and its stylesheet | [Consent](site-design.md#consent), [ADR 0049](adr/0049-manage-consent-with-konzilos-own-client-from-one-service-registry.md) |
| `@konzilo/core/design` | The check of a design file, the design whole, the one a site is drawn in, and the stylesheet a design becomes | [design/index.js](../src/design/index.js), [ADR 0100](adr/0100-draw-every-sites-components-in-konzilo-and-take-its-look-from-a-design-an-admin-imports.md) |
| `@konzilo/core/design/schema.json` | The JSON Schema of a design file | [schema.json](../src/design/schema.json), [A design's values](#a-designs-values), [A design's settings](#a-designs-settings) |
| `@konzilo/core/design/default/*` | The default design: `design.json`, and the logo, the typefaces and their licences by the paths it names them by | [design.json](../src/design/default/design.json) |
| `@konzilo/core/design/surfaces.css` | The stylesheet that makes each kind of Surface of a design's values, the same for every design | [surfaces.css](../src/design/css/surfaces.css) |
| `@konzilo/core/design/draw` | A body, a post list or a page's frame drawn in a design, as HTML with the stylesheet it needs, with no site; `folder` is the address the design's files are served below | [draw.js](../src/design/draw.js), [ADR 0100](adr/0100-draw-every-sites-components-in-konzilo-and-take-its-look-from-a-design-an-admin-imports.md) |
| `@konzilo/core/design/footer-fit.js`, `@konzilo/core/design/scroll-state-polyfill.js`, `@konzilo/core/design/scroll-timeline-polyfill.js` | The scripts a page drawn with no site serves for its frame | [draw.js](../src/design/draw.js) |
| `@konzilo/core/migrations` | The run of a site's migration steps, for its own tests | [testing.js](../src/migrations/testing.js), [A site's migration steps](../site-template/README.md#a-sites-migration-steps) |
| `@konzilo/core/post-lists` | The evaluator of post lists | [post-lists.js](../src/post-lists.js) |
| `@konzilo/core/search` | The search documents, their collection's schema and the search a query runs | [search.js](../src/search.js) |

### The components

Each is `@konzilo/core/astro/<name>`, with the props the comment at its top gives, and draws the markup [the site design contract](site-design.md) describes.

| Component | What a template places it for | Detail |
|---|---|---|
| `Head.astro` | What Konzilo puts in every page's head, in place of a title of the site's own | [Head.astro](../src/astro/Head.astro) |
| `Body.astro` | A post's body, with the site's components and post lists in it | [Body.astro](../src/astro/Body.astro), [The rest of a body](site-design.md#the-rest-of-a-body) |
| `Breadcrumbs.astro` | A page's breadcrumbs on screen | [Breadcrumbs](site-design.md#breadcrumbs) |
| `ConsentBanner.astro` | The consent banner and the preferences dialog, once on every page | [Consent](site-design.md#consent) |
| `ConsentControls.astro` | The consent's controls in the footer | [Consent](site-design.md#consent) |
| `CookieDeclaration.astro` | The cookie declaration, on the cookie policy's page | [The cookie declaration](site-design.md#the-cookie-declaration) |
| `Form.astro` | A form the description declares, by its name | [Forms](site-design.md#forms) |
| `Pager.astro` | The pager of a post list with pages of its own | [The pager](site-design.md#the-pager) |
| `Questions.astro` | Questions and answers a template draws outside a body, for the page's structured data | [Questions.astro](../src/astro/Questions.astro), [ADR 0090](adr/0090-mark-up-author-pages-embedded-videos-and-questions-and-answers-in-the-structured-data.md) |
| `Search.astro` | The search on the search page | [Search](site-design.md#search) |
| `SearchBox.astro` | The search box | [Search](site-design.md#search) |
| `components/Page.astro` | The page's root and its one `<main>` | [Page.astro](../src/astro/components/Page.astro), [How a page is drawn](site-design.md#how-a-page-is-drawn) |
| `components/Header.astro` | The header | [Header.astro](../src/astro/components/Header.astro), [How a page is drawn](site-design.md#how-a-page-is-drawn) |
| `components/Footer.astro` | The footer | [Footer.astro](../src/astro/components/Footer.astro), [How a page is drawn](site-design.md#how-a-page-is-drawn) |
| `components/BodyText.astro` | Running text outside a post's body | [BodyText.astro](../src/astro/components/BodyText.astro), [How a page is drawn](site-design.md#how-a-page-is-drawn) |
| `components/ReadingArea.astro` | Text with something beside it | [ReadingArea.astro](../src/astro/components/ReadingArea.astro), [How a page is drawn](site-design.md#how-a-page-is-drawn) |
| `components/AsideBlock.astro` | What stands beside the text | [AsideBlock.astro](../src/astro/components/AsideBlock.astro), [How a page is drawn](site-design.md#how-a-page-is-drawn) |
| `components/Figure.astro` | A figure of a template's own | [Figure.astro](../src/astro/components/Figure.astro), [How a page is drawn](site-design.md#how-a-page-is-drawn) |
| `components/KeyFigures.astro` | Figures, each with its words | [KeyFigures.astro](../src/astro/components/KeyFigures.astro), [How a page is drawn](site-design.md#how-a-page-is-drawn) |
| `components/Callout.astro` | A callout, by its `status`, its `style` and its `heading` with a `level`, drawn as an editor's is | [Callout.astro](../src/astro/components/Callout.astro), [How a page is drawn](site-design.md#how-a-page-is-drawn) |
| `components/Sidenote.astro` | A sidenote, by its `heading` with a `level`, drawn as an editor's is | [Sidenote.astro](../src/astro/components/Sidenote.astro), [How a page is drawn](site-design.md#how-a-page-is-drawn) |
| `components/VideoPlayer.astro` | A film the site serves itself | [VideoPlayer.astro](../src/astro/components/VideoPlayer.astro), [How a page is drawn](site-design.md#how-a-page-is-drawn) |
| `components/Icon.astro` | An icon of Konzilo's, by its name | [Icon.astro](../src/astro/components/Icon.astro), [How a page is drawn](site-design.md#how-a-page-is-drawn) |
| `page-parts/ArticleOpening.astro` | An article's opening | [ArticleOpening.astro](../src/astro/page-parts/ArticleOpening.astro), [How a page is drawn](site-design.md#how-a-page-is-drawn) |
| `page-parts/ArticleBody.astro` | An article's body, with the menu that follows it | [ArticleBody.astro](../src/astro/page-parts/ArticleBody.astro), [How a page is drawn](site-design.md#how-a-page-is-drawn) |
| `page-parts/RecommendedReading.astro` | The recommended reading under an article | [RecommendedReading.astro](../src/astro/page-parts/RecommendedReading.astro), [How a page is drawn](site-design.md#how-a-page-is-drawn) |
| `page-parts/PageBody.astro` | A page's body, as bands across the page | [PageBody.astro](../src/astro/page-parts/PageBody.astro), [How a page is drawn](site-design.md#how-a-page-is-drawn) |
| `page-parts/TitleBand.astro` | The title of a page without a hero | [TitleBand.astro](../src/astro/page-parts/TitleBand.astro), [How a page is drawn](site-design.md#how-a-page-is-drawn) |
| `page-parts/TermOpening.astro` | The opening of a term's page | [TermOpening.astro](../src/astro/page-parts/TermOpening.astro), [How a page is drawn](site-design.md#how-a-page-is-drawn) |
| `page-parts/Section.astro` | A section of a template's own | [Section.astro](../src/astro/page-parts/Section.astro), [How a page is drawn](site-design.md#how-a-page-is-drawn) |
| `page-parts/CardGrid.astro` | Cards side by side, a template's own and the core's, by the `place` it stands in | [CardGrid.astro](../src/astro/page-parts/CardGrid.astro), [Cards of a template's own](site-design.md#cards-of-a-templates-own) |
| `page-parts/Card.astro` | A card, by its `image`, `eyebrow`, `heading` with a `level` and a `headingId`, `text`, `contacts`, `actions` and `href`, or by a `post` | [Card.astro](../src/astro/page-parts/Card.astro), [Cards of a template's own](site-design.md#cards-of-a-templates-own) |
| `page-parts/Actions.astro` | Links as actions | [Actions.astro](../src/astro/page-parts/Actions.astro), [How a page is drawn](site-design.md#how-a-page-is-drawn) |
| `page-parts/ValueList.astro` | Values under their labels | [ValueList.astro](../src/astro/page-parts/ValueList.astro), [How a page is drawn](site-design.md#how-a-page-is-drawn) |
| `page-parts/SmallPrint.astro` | Small print | [SmallPrint.astro](../src/astro/page-parts/SmallPrint.astro), [How a page is drawn](site-design.md#how-a-page-is-drawn) |
| `presentations/Cards.astro` | A post list as cards | [Cards.astro](../src/astro/presentations/Cards.astro), [How a page is drawn](site-design.md#how-a-page-is-drawn) |
| `presentations/Featured.astro` | A post list with its first post larger | [Featured.astro](../src/astro/presentations/Featured.astro), [How a page is drawn](site-design.md#how-a-page-is-drawn) |
| `presentations/Filtered.astro` | A post list with choices above it | [Filtered.astro](../src/astro/presentations/Filtered.astro), [How a page is drawn](site-design.md#how-a-page-is-drawn) |
| `presentations/Rows.astro` | A post list as rows | [Rows.astro](../src/astro/presentations/Rows.astro), [How a page is drawn](site-design.md#how-a-page-is-drawn) |
| `BlockMark.astro`, `DesignStylesheet.astro`, `FormView.astro`, `InsertPreview.astro` | None: the core places them itself, in a body in the live preview, in a page's head, in a form and in an insert's page in the live preview, and only the markup they draw is relied on | [The live preview](site-design.md#the-live-preview), [Forms](site-design.md#forms) |

### The package's commands

| Command | What it does | Detail |
|---|---|---|
| `konzilo` | Makes a site, runs its local copy and a developer's commands, and moves, restores, starts and updates a site, in its folder | [The konzilo command](#the-konzilo-command) |
| `konzilo-demo-content` | Copies the demo content into a site that has no content, as `konzilo dev`, `konzilo build` and `konzilo run` lay it in the copy they work in | [konzilo-demo-content.js](../bin/konzilo-demo-content.js), [A site's own demo content](../site-template/README.md#a-sites-own-demo-content) |
| `konzilo-intake` | Writes the content folder from a checkout of the source, as the builder does | [konzilo-intake.js](../bin/konzilo-intake.js), [ADR 0027](adr/0027-let-the-intake-read-source-files-and-write-content-files-or-refusals.md) |
| `konzilo-search` | Makes the site's search documents, and indexes them | [konzilo-search.js](../bin/konzilo-search.js), [ADR 0053](adr/0053-search-with-typesense-indexed-from-the-published-files.md) |

### What the core writes, and what it keeps

| What | Detail |
|---|---|
| The markup, the classes, the states and the custom properties of what the core writes, which a design styles, each class and custom property beginning with `kz-` | [The site design contract](site-design.md) |
| The content format: the content files a site's content is kept in, and how its reader reads them | [The content format](../content-format.md) |
| The source files an editor's save writes, which the source repository keeps | [Source files](../content-format.md#source-files) |
| The site's design, in the folder `design/` of the source repository and of the content folder, and the zip a design is imported and exported as | [The site's design](../content-format.md#the-sites-design), [ADR 0100](adr/0100-draw-every-sites-components-in-konzilo-and-take-its-look-from-a-design-an-admin-imports.md) |
| The archive: its file, `<site>-<UTC moment>.konzilo`, `.age` after it where it is locked, its manifest, which names the release a site ran, and its parts | [ADR 0006](adr/0006-move-a-site-with-one-archive.md), [archive/index.js](../src/archive/index.js), [Moving a site](../compose/README.md#moving-a-site) |

### The defaults of what the core writes

A default of a component or a helper is part of the markup a design relies on, since the same content file gives other HTML where it changes.

| Default | Detail |
|---|---|
| The widths, sizes and ratio of each image context, where the site gives none in `images`: the design's | [images.js](../src/design/images.js), [ADR 0022](adr/0022-make-each-images-master-from-its-original-and-write-images-and-galleries-in-markdown.md) |
| The texts the core writes in each language, where the site gives none of its own in `emptyList`, `formTexts` or `texts` | [site-texts.js](../src/astro/site-texts.js), [the catalogues](../src/catalogues/en.json) |
| A printed page's link notes, on | [Printing](site-design.md#printing) |
| The search and sharing metadata's templates, until an Admin changes them | [ADR 0046](adr/0046-generate-search-and-sharing-metadata-from-templates-an-admin-edits.md) |
| Each prop of a component and each argument of a helper that a template may leave out | [The components](#the-components), [The package's entry points](#the-packages-entry-points) |

### The version of Konzilo a site names

| What | Detail |
|---|---|
| A site's `package.json` that lists neither the core's package, `@konzilo/core`, nor Astro, which come from Konzilo's images; one that lists either is refused by a developer's commands and by each program that runs the site's code, naming the line to remove | [A site's release](../site-template/README.md#a-sites-release), [ADR 0011](adr/0011-pin-a-versioned-core-in-each-site-repository.md) |
| The major a site's files are made for, `engines.konzilo` in its `package.json`: `"1"`, or below 1.0.0 the minor, `"0.43"`, of which the launcher runs the newest release, never a pre-release and never one older than the release in use | [Konzilo's command on a computer](../compose/README.md#konzilos-command-on-a-computer), [ADR 0011](adr/0011-pin-a-versioned-core-in-each-site-repository.md) |
| The npm workspaces a site's `package.json` names under `workspaces`: an install runs their scripts, and a start installs again where the source or the `package.json` of one has changed. What a `node_modules`, a `dist/`, a name that begins with a dot or the site's `.gitignore` files name there is no source | [A developer's day](../compose/README.md#a-developers-day), [ADR 0031](adr/0031-show-a-publish-within-a-minute-with-its-status-and-any-refusal.md) |

### The settings Compose reads

What a site's `.env` and a server's `server.env` set, which the core's Compose files read; each with its default where it has one.

| Setting | What it sets | Detail |
|---|---|---|
| `KONZILO_SITE`, `KONZILO_CORE` | The site's name, and where the release's Compose files are, which Konzilo's command names | [The site template's `.env`](../site-template/files/.env), [A developer's day](../compose/README.md#a-developers-day) |
| `KONZILO_PORT_SITE`, `KONZILO_PORT_ADMIN`, `KONZILO_PORT_GIT`, `KONZILO_PORT_PREVIEW`, `KONZILO_PORT_DEV` | A local copy's port of each host, and of a developer's dev server | [The site template's `.env`](../site-template/files/.env), [A developer's day](../compose/README.md#a-developers-day) |
| `KONZILO_LOCAL_HOST`, `KONZILO_WEB_HOSTS` | The name a local copy goes by, and the names the web server answers for | [The name a local copy goes by](../compose/README.md#the-name-a-local-copy-goes-by), [What the web server answers for](../compose/README.md#what-the-web-server-answers-for) |
| `KONZILO_ACCOUNT`, `KONZILO_PEOPLE` | A local copy's people | [A local copy's people](../compose/README.md#a-local-copys-people) |
| `COMPOSE_PROFILES`, `KONZILO_PORT_MAIL` | A local copy's mailbox, and its page's port | [A local copy's mailbox](../compose/README.md#a-local-copys-mailbox) |
| `KONZILO_FORGEJO_MAIL`, `KONZILO_FORGEJO_MAIL_PROTOCOL`, `KONZILO_FORGEJO_MAIL_FROM`, `KONZILO_FORGEJO_SMTP_ADDR`, `KONZILO_FORGEJO_SMTP_PORT`, `KONZILO_FORGEJO_SMTP_USER`, `KONZILO_FORGEJO_SMTP_PASSWORD_FILE` | How Forgejo sends its mail | [What a server sets](../compose/README.md#what-a-server-sets) |
| `KONZILO_SITE_DIR`, `KONZILO_SECRETS`, `KONZILO_CONTAINER_UID` | The site's folder, the folder of the first passwords, and which user of the host the containers' user is | [What a server sets](../compose/README.md#what-a-server-sets) |
| `KONZILO_PERSON_USER`, `KONZILO_SITE_STATE` | On a local copy on Linux whose services read a copy of the site's folder, the user who makes the copy, and how the site's files stand, which Konzilo's command alone sets, at each command: a value given is not kept | [A developer's day](../compose/README.md#a-developers-day) |
| `KONZILO_FEED_PRIVATE_HOSTS`, `KONZILO_SOURCE_PRIVATE_HOSTS` | The private hosts a feed may be read from, and a data source may reach | [What a server sets](../compose/README.md#what-a-server-sets) |
| `KONZILO_SHARE_LINKS`, `KONZILO_SHARE_DAYS_CEILING`, `KONZILO_SHARE_RECORD_DAYS_CEILING` | Which share links the site has, and how long they and their records last at most | [What a server sets](../compose/README.md#what-a-server-sets), [ADR 0032](adr/0032-preview-live-beside-the-form-and-share-a-draft-through-a-secret-link.md) |
| `KONZILO_VIDEO_SERVICES` | Whether a build asks a video's service what it says of the video | [What a server sets](../compose/README.md#what-a-server-sets) |
| `KONZILO_TRIAL_MEMORY` | The most memory an update's trial build may hold, which `konzilo update` alone sets, to what the site gives its `builder`: a value given is not kept | [What a server sets](../compose/README.md#what-a-server-sets) |
| `KONZILO_WEBHOOK_HOST` | The host Forgejo's webhook may reach | [What another arrangement sets](../compose/README.md#what-another-arrangement-sets) |
| `KONZILO_PUBLIC_HOST`, `KONZILO_REDIRECT_HOSTS`, `KONZILO_ADMIN_HOST` | A server's public host, the names that lead to it, and the editor's host | [What a server sets](../compose/README.md#what-a-server-sets) |
| `KONZILO_CERTIFICATE_EMAIL`, `KONZILO_CERTIFICATE_CA`, `KONZILO_CERTIFICATE_ROOTS_FILE` | A server's certificates and the CA they come from | [What a server sets](../compose/README.md#what-a-server-sets) |
| `KONZILO_LAUNCHED` | Whether a server's site is launched on its public host | [What a server sets](../compose/README.md#what-a-server-sets), [ADR 0050](adr/0050-load-a-tag-manager-by-its-container-after-consent-to-statistics.md) |
| `KONZILO_FIRST_ADMIN_USERNAME`, `KONZILO_FIRST_ADMIN_NAME`, `KONZILO_FIRST_ADMIN_EMAIL` | A server's first Admin | [What a server sets](../compose/README.md#what-a-server-sets), [ADR 0007](adr/0007-sign-in-through-the-customers-own-forgejo-with-two-factors-and-close-the-rest-at-the-proxy.md) |
| `KONZILO_BACKUP_1`, `KONZILO_BACKUP_1_LEVEL`, `KONZILO_BACKUP_1_ACCESS_FILE`, `KONZILO_BACKUP_2`, `KONZILO_BACKUP_2_LEVEL`, `KONZILO_BACKUP_2_ACCESS_FILE`, `KONZILO_BACKUP_3`, `KONZILO_BACKUP_3_LEVEL`, `KONZILO_BACKUP_3_ACCESS_FILE` | The backup's destinations, each with its level and what reaches it | [The backup's settings](../compose/README.md#the-backups-settings), [ADR 0099](adr/0099-back-up-a-site-from-within-its-project-to-restic-destinations-at-a-levels-times-and-make-every-later-purge-again-at-a-restore.md) |
| `KONZILO_BACKUP_KEY_FILE`, `KONZILO_BACKUP_SSH_KEY_FILE`, `KONZILO_BACKUP_KNOWN_HOSTS_FILE`, `KONZILO_BACKUP_TIMES`, `KONZILO_BACKUP_KEEP` | The backup's key, its SFTP keys, and the `custom` level's times and counts | [The backup's settings](../compose/README.md#the-backups-settings) |

Compose's own `--project-directory`, `COMPOSE_FILE` and `COMPOSE_ENV_FILES`, which Konzilo's command sets for each Compose command on a site, are relied on too: the site's folder as the project's, from which a relative path in a site's own override is taken; the release's Compose file, the server overlay after it where the site's folder holds `server.env`, a site's own `compose.override.yaml`, and then a server's own files, which its `server.env` names as `COMPOSE_FILE`, and last, on a local copy on Linux for a person of another user ID than 1000 or whose Docker runs rootless, `person.yaml`, which has the services read a copy of the site's folder and of its passwords, an account's own from the folder of the site's passwords alone; and the site's `.env`, its `server.env` after it, and the release's `versions.env` last ([A developer's day](../compose/README.md#a-developers-day), [A site on a server of its own](../compose/README.md#a-site-on-a-server-of-its-own)).

### The konzilo command

What `konzilo` does in a site's folder, and `new-site` where the site's folder goes, each subcommand with its options; `-h` or `--help` prints a usage, and `--version` the core's version. Its exit status is 0 where it did what was asked, 1 where it says in plain words why it will not, and 2 for a request it cannot take; `konzilo update` exits 3 where the new version did not come up and the previous one runs again, and 4 where bringing it back failed too, or waits for a person's word, since something saved could be lost by it, as `konzilo start` does where it brings back an update that did not finish, or where a fault of the server's own ended the update once the site was being switched, and 5 where the new version failed its trial and the site is as it was, and says on its standard output, where it exits 0, `updated` or `up to date` ([konzilo.js](../bin/konzilo.js), [Updating a site on a server](../compose/README.md#updating-a-site-on-a-server)).

| Command | Options | What it does | Detail |
|---|---|---|---|
| `konzilo export` | `--whole`, `--scrubbed`, `--recipient`, `--recipients-file`, `--passphrase`, `--unlocked`, `--site-only`, `--no-visitor-data`, `--release-only` | Writes an archive of the site, the release in use, or both | [Moving a site](../compose/README.md#moving-a-site), [ADR 0006](adr/0006-move-a-site-with-one-archive.md) |
| `konzilo import` | `--replace`, `--identity` | Makes the folder's project the site an archive holds; a server's folder that holds nothing but what `konzilo new-site` made takes the archive's files, and the site keeps its own name | [Moving a site](../compose/README.md#moving-a-site), [ADR 0006](adr/0006-move-a-site-with-one-archive.md) |
| `konzilo restore` | `--destination`, `--replace`, `--key`, `--list` | Makes the folder's project the site a backup holds, taking its files and name as the import does, or lists the snapshots, each with its site where that goes by another name than the folder | [Backing a site up](../compose/README.md#backing-a-site-up), [ADR 0099](adr/0099-back-up-a-site-from-within-its-project-to-restic-destinations-at-a-levels-times-and-make-every-later-purge-again-at-a-restore.md) |
| `konzilo start` | `--key`, `--replace` | Starts a server's site once its images' signatures check, first finishing an update that was stopped where its new version came up, and else bringing the version before it back; `--replace` lets what was saved since the update go where the backup before it must take its place | [A site on a server of its own](../compose/README.md#a-site-on-a-server-of-its-own), [Updating a site on a server](../compose/README.md#updating-a-site-on-a-server) |
| `konzilo update` | `--key`, `--replace`, and at most one of `--release-only`, `--major` and `--repository` | Takes a server's site to the newest release of the major its files name, and to its repository's new commit where it follows one, bringing the files and the release before back together where the new ones do not come up; `--release-only` takes the release alone, `--major` a newer major for a site on the built-in templates with no repository, `--repository` the site's files from a repository named later, and `--replace` meets an update that was stopped as `konzilo start --replace` does | [Updating a site on a server](../compose/README.md#updating-a-site-on-a-server), [ADR 0013](adr/0013-update-a-site-through-its-repository-and-land-a-security-fix-when-the-suites-pass.md) |
| `konzilo auto-update` | | Says what the update timer does on a server, or, with `take`, `tell` or `off`, sets it; with `run`, does once what the timer does every five minutes, exiting 0 whatever came of an update it took, 1 where a setting of the timer's or a fault stops it, and 4 where the site may be down | [The update timer](../compose/README.md#the-update-timer), [ADR 0013](adr/0013-update-a-site-through-its-repository-and-land-a-security-fix-when-the-suites-pass.md) |
| `konzilo first-password` | | Gives a person a first password | [Moving a site](../compose/README.md#moving-a-site) |
| `konzilo design` | | With `import`, gives the site the design in a file; with `export`, writes the site's design as a zip, whose name it says on its standard output; with `previous`, brings back the design before the one the site has | [A site's design](../compose/README.md#a-sites-design), [ADR 0100](adr/0100-draw-every-sites-components-in-konzilo-and-take-its-look-from-a-design-an-admin-imports.md) |
| `konzilo new-site` | `--major` | Makes a site on the built-in templates, a Git repository of one commit whose files name the major of the release in use, or of the newest release of the major given | [A developer's day](../site-template/README.md#a-developers-day), [ADR 0011](adr/0011-pin-a-versioned-core-in-each-site-repository.md) |
| `konzilo eject` | | Writes the built-in templates into the site's folder as its own, and commits them on a server | [The built-in templates](../site-template/README.md#the-built-in-templates), [ADR 0011](adr/0011-pin-a-versioned-core-in-each-site-repository.md) |
| `konzilo up` | Compose's own, such as `--build` | Starts the whole local copy, and says its addresses once its hosts answer | [A developer's day](../compose/README.md#a-developers-day) |
| `konzilo down` | Compose's own, such as `--volumes`, which takes what is saved too | Stops the local copy, keeping what is saved in it | [A developer's day](../compose/README.md#a-developers-day) |
| `konzilo code` | | Prints the second-factor code of the account, or of a person, for the local copy's editor | [A developer's day](../compose/README.md#a-developers-day) |
| `konzilo dev` | Astro's own | Runs Astro's dev server on the site's code in Konzilo's image, at `KONZILO_PORT_DEV`, reloading as the site's files change | [A developer's day](../compose/README.md#a-developers-day) |
| `konzilo build` | Astro's own | Builds the site's pages in Konzilo's image into its `dist/` | [A developer's day](../compose/README.md#a-developers-day) |
| `konzilo run` | | Runs a script of the site's own `package.json` in Konzilo's image, where the core and Astro resolve, giving back what it wrote; where the site has no `content/`, the script finds the demo content there, of which nothing is given back | [A developer's day](../compose/README.md#a-developers-day) |
| `konzilo compose` | | Runs any of Compose's own commands on the local copy, with the release's Compose file and the site's settings | [A developer's day](../compose/README.md#a-developers-day) |

### The install line and the computer's script

| Command | What it does | Detail |
|---|---|---|
| `konzilo-install.sh`, with the options its `--help` prints | Prepares a fresh Ubuntu server and installs a site on it | [Installing a site by one line](../compose/README.md#installing-a-site-by-one-line) |
| `konzilo-computer.sh` | Checks a developer's computer for Docker, running, with Compose v2 (on Linux, for another user ID than 1000 or where Docker runs rootless, 2.24.4 or later), Node, npm and Git, says how to install what is missing, installs none of them, and installs Konzilo's command, the launcher, for the person, without sudo | [Konzilo's command on a computer](../compose/README.md#konzilos-command-on-a-computer) |

### The update timer's settings

What a server's `server.env` sets for the update timer.

| Setting | What it sets | Detail |
|---|---|---|
| `KONZILO_AUTO_UPDATE` | The timer's mode: `take`, which is the default, `tell` or `off` | [The update timer](../compose/README.md#the-update-timer) |
| `KONZILO_AUTO_UPDATE_WINDOW` | The hours in which it takes a minor, `03:00-05:00` by default, in the server's time | [The update timer's settings](../compose/README.md#the-update-timers-settings) |

### The launcher's settings

What a person sets in the environment of Konzilo's command, the launcher, which runs the release a site's folder takes by that release's own command, `konzilo` above.

| Setting | What it sets | Detail |
|---|---|---|
| `KONZILO_RELEASE_ADDRESS` | The release address, by default GitHub's list of Konzilo's releases, and the form another answers in | [Konzilo's command on a computer](../compose/README.md#konzilos-command-on-a-computer), [address.js](../src/launcher/address.js) |
| `KONZILO_STORE` | The release store, by default `${XDG_DATA_HOME:-$HOME/.local/share}/konzilo`, whose layout a script of a site's own may count on as far as the guide gives it | [Where a release's files lie](../compose/README.md#where-a-releases-files-lie), [store.js](../src/launcher/store.js) |
| `KONZILO_CHECKOUT` | A checkout of the core to run in place of any release, for the core's own development | [Konzilo's command on a computer](../compose/README.md#konzilos-command-on-a-computer) |
| `KONZILO_ON_SERVER` | `1` where the command runs on a server, as the install line writes it: outside a site's folder as in one, on Node and npm from each release's image, checking a release's files against `/etc/konzilo/image-signing-key.pub`; a site's folder on a server, one that holds `server.env`, runs so by itself, and its `KONZILO_RELEASE_ADDRESS` is the release address where the environment names none | [Installing a site by one line](../compose/README.md#installing-a-site-by-one-line), [main.js](../src/launcher/main.js) |
| `KONZILO_SIGNING_PUBLIC_KEY` | Another public key than the core's maintainers', which a release's files are checked against | [Konzilo's command on a computer](../compose/README.md#konzilos-command-on-a-computer), [signatures.js](../src/launcher/signatures.js) |

### What the images give a site's own code

| What | Detail |
|---|---|
| Astro, at the version `versions.env` pins as `ASTRO`, which a site's templates are written against | [versions.env](../versions.env), [ADR 0012](adr/0012-pin-the-platform-versions-in-one-file.md) |
| Node, at the release `versions.env` pins as `NODE_RELEASE`, which a site's build, its data sources and its migration steps run in | [versions.env](../versions.env), [ADR 0012](adr/0012-pin-the-platform-versions-in-one-file.md) |
| The core and Astro, which a site's `package.json` lists neither of, for its build, its preview, its data sources and its own scripts, with npm installing only the site's own packages and none that one of them names as a peer | [What runs on demand](../compose/README.md#what-runs-on-demand), [ADR 0011](adr/0011-pin-a-versioned-core-in-each-site-repository.md) |

## What a site's own code adds to the core

Every place the core takes a module, a component or a file of the site's own, so that none is narrowed by accident before extensions by others can hook in.

| What | Where the site gives it | Detail |
|---|---|---|
| A component for a directive: the form's, each of the site's own components', and one of Konzilo's components in place of Konzilo's drawing | `konzilo({ directives })` | [What a site gives the integration](site-design.md#what-a-site-gives-the-integration), [ADR 0019](adr/0019-write-what-is-html-in-kind-as-raw-html-and-a-component-as-a-directive.md) |
| A component for each presentation of the site's own, or in place of Konzilo's | `konzilo({ presentations })` | [Post lists](../content-format.md#post-lists) |
| The search page and the page of a term | `konzilo({ searchPage, termPage })` | [What a site gives the integration](site-design.md#what-a-site-gives-the-integration) |
| Styles of its own for a body, beside its design's | `konzilo({ bodyStyles, bodyClass })` | [What a site gives the integration](site-design.md#what-a-site-gives-the-integration) |
| The start page's route, given its pages by `startPages()` | `src/pages/[...start].astro` | [The start page](../site-template/README.md#the-start-page) |
| The page of an address not found, in each language | `src/pages/404.astro` | [The 404 page](../content-format.md#the-404-page), [ADR 0040](adr/0040-answer-unknown-addresses-with-a-chosen-page-and-count-them-without-the-visitor.md) |
| The content collections, from the core's `collections()` | `src/content.config.mjs` | [The site template's file](../site-template/files/src/content.config.mjs) |
| Components of its own, and the module that checks what they hold | `components` and `componentChecks` in the description | [A site's own components](../content-format.md#a-sites-own-components), [ADR 0060](adr/0060-let-a-site-declare-its-components-and-check-what-they-hold.md) |
| Data sources, each a module the core runs on a schedule | `sources` in the description | [Data sources](../content-format.md#data-sources), [A site's data sources](../site-template/README.md#a-sites-data-sources) |
| Migration steps, each a numbered module | `migrations/` | [A site's migration steps](../site-template/README.md#a-sites-migration-steps), [ADR 0091](adr/0091-bring-a-sites-content-forward-by-numbered-migration-steps-when-its-code-changes-its-shape.md) |
| Demo content of its own | `demo-content/` | [A site's own demo content](../site-template/README.md#a-sites-own-demo-content) |

## What editors and Admins use in the editor

By the names they see, in English and in Swedish, from the catalogues ([en.json](../src/catalogues/en.json), [sv.json](../src/catalogues/sv.json)). A new function is a minor, and removing one a major; a label put in other words removes nothing.

### The groups of collections

The list of what an editor writes, under its headings ([ADR 0092](adr/0092-group-the-editors-navigation-under-headings-drawn-by-the-cores-patch-of-sveltia.md)).

| Group | What it lists | Detail |
|---|---|---|
| *Content*, *Innehåll* (`content`) | The post types with an address | [ADR 0029](adr/0029-configure-sveltia-from-the-description-and-patch-its-npm-build.md) |
| *Inserts*, *Inslag* (`inserts`) | The post types without an address, whose posts a template places | [ADR 0082](adr/0082-let-a-setting-choose-an-insert-a-post-of-a-type-without-an-address-that-a-template-places.md) |
| *Terms*, *Termer* (`terms`) | The taxonomies | [ADR 0038](adr/0038-give-terms-a-description-and-a-parent-and-build-no-archive.md) |
| *Libraries*, *Bibliotek* (`libraries`) | The image library and the document library | [ADR 0063](adr/0063-make-the-image-library-the-one-place-for-images.md), [ADR 0081](adr/0081-keep-documents-in-a-library-and-publish-each-by-what-names-it-at-an-address-that-stays.md) |
| *Settings*, *Inställningar* (`settings`) | The site settings, with Konzilo's own groups of them, and the menus | [ADR 0033](adr/0033-keep-menus-settings-and-the-sites-identity-in-files-an-admin-edits.md) |

### A post's form

| Function | Detail |
|---|---|
| Its fields, in field groups, each with one menu | [ADR 0071](adr/0071-draw-a-posts-form-in-field-groups-each-with-one-menu-and-keep-the-source-flat.md) |
| The body field, as *Text* or as *Structure*, with its block menu, *Choose an image* and *Upload a new image* | [ADR 0030](adr/0030-build-the-body-field-on-crepe-with-konzilos-own-nodes.md), [ADR 0065](adr/0065-let-a-type-edit-its-bodies-as-a-tree-of-their-levels.md), [ADR 0055](adr/0055-choose-images-in-a-body-from-a-library-and-copy-their-texts-into-the-post.md) |
| Its status, *Draft*, *Scheduled* or *Published*, its *Triggers*, and *Save*, with each refusal counted beside it | [ADR 0031](adr/0031-show-a-publish-within-a-minute-with-its-status-and-any-refusal.md), [ADR 0076](adr/0076-let-a-scheduled-post-wait-for-triggers-a-moment-or-another-posts-publishing.md), [ADR 0097](adr/0097-count-a-pages-refusals-beside-save-from-one-list-of-the-open-forms-refusals-and-stop-save-only-for-a-published-or-scheduled-post.md) |
| *Unpublish* and *New coming version* | [ADR 0098](adr/0098-keep-a-coming-version-of-a-published-post-as-a-source-file-of-its-own-which-replaces-its-post-when-it-goes-out.md) |
| Its *Publishing set* | [ADR 0084](adr/0084-publish-posts-in-a-set-together-or-not-at-all-a-posts-translations-by-default.md) |
| The live preview beside it, in a window of its own or off, and its share links | [ADR 0032](adr/0032-preview-live-beside-the-form-and-share-a-draft-through-a-secret-link.md), [ADR 0064](adr/0064-let-the-preview-stand-where-an-editor-wants-it-and-show-a-field-its-block-and-back.md) |
| Its *History*, with *Compare* and *Restore* | [ADR 0074](adr/0074-show-a-forms-revisions-from-the-source-history-compare-any-two-and-restore-one-into-the-form.md) |
| Its lock to the tab that has it open | [ADR 0073](adr/0073-lock-a-form-to-the-tab-that-has-it-open-and-refuse-a-save-older-than-the-latest.md) |
| The preview toolbar on each page of the live preview in a tab of its own | [ADR 0032](adr/0032-preview-live-beside-the-form-and-share-a-draft-through-a-secret-link.md) |

### Konzilo's own pages

The editor's pages of its own, each in its group of the page switcher, and what an editor or an Admin does on each.

| Page | What is done there | Detail |
|---|---|---|
| *Publishing*, *Publicering* (`publishing`) | Sees each build, each post being published, failed or foreseen to be refused, each deleted post that waits to leave the site or stays on it, each backup that failed, each backup destination Konzilo mended, and, for a week, that whoever runs the server moved the site's content back to an earlier save | [ADR 0031](adr/0031-show-a-publish-within-a-minute-with-its-status-and-any-refusal.md), [ADR 0099](adr/0099-back-up-a-site-from-within-its-project-to-restic-destinations-at-a-levels-times-and-make-every-later-purge-again-at-a-restore.md) |
| *Share links*, *Delningslänkar* (`shares`) | Lists the share links, copies one and revokes one | [ADR 0032](adr/0032-preview-live-beside-the-form-and-share-a-draft-through-a-secret-link.md) |
| *Deleted*, *Raderat* (`deleted`) | Finds and reads a deleted post, term or library entry, restores it, or purges it for good | [ADR 0077](adr/0077-find-read-and-restore-a-deleted-post-term-or-image-library-entry-from-the-source-history.md), [ADR 0078](adr/0078-purge-a-deleted-entry-from-both-repositories-histories-and-carry-over-each-rewritten-saves-identity.md) |
| *Submissions*, *Inskick* (`submissions`) | Reads each form's submissions and downloads them as CSV | [ADR 0045](adr/0045-let-a-developer-make-each-form-and-an-editor-choose-among-them.md) |
| *Mail*, *E-post* (`mail`) | Sets how the forms' submissions and personal share links are mailed, and from which address | [ADR 0003](adr/0003-keep-every-service-and-name-of-kntnts-replaceable.md) |
| *Personal data*, *Personuppgifter* (`personal-data`) | Finds a person's submissions by what they wrote, and erases those ticked | [ADR 0045](adr/0045-let-a-developer-make-each-form-and-an-editor-choose-among-them.md) |
| *Redirects*, *Omdirigeringar* (`redirects`) | Adds, finds, orders and removes the redirect rules | [ADR 0036](adr/0036-keep-every-redirect-as-a-rule-and-make-old-addresses-from-what-was-live.md) |
| *Addresses not found*, *Adresser som inte hittades* (`not-found`) | Counts the addresses visitors did not find, and redirects one | [ADR 0040](adr/0040-answer-unknown-addresses-with-a-chosen-page-and-count-them-without-the-visitor.md) |
| *Searches without results*, *Sökningar utan träff* (`searches-without-results`) | Lists the searches that found nothing, and deletes one | [ADR 0053](adr/0053-search-with-typesense-indexed-from-the-published-files.md) |
| *Datasets*, *Datamängder* (`datasets`) | Adds, finds, changes and removes a dataset's rows | [ADR 0086](adr/0086-hold-rows-of-structured-data-as-datasets-one-csv-file-each-that-templates-read-and-components-are-handed.md) |
| *Feeds*, *Flöden* (`feeds`) | Adds and removes the feeds whose items become posts | [ADR 0079](adr/0079-mirror-an-incoming-feeds-items-as-published-posts-that-only-the-feed-reader-changes.md) |
| *Sources*, *Datakällor* (`sources`) | Sets each data source, turns it on or off, and runs it now | [ADR 0087](adr/0087-run-a-sites-own-data-sources-in-a-container-of-their-own-and-write-what-each-gives-through-the-intake.md) |
| *Privacy texts*, *Integritetstexter* (`privacy-texts`) | Copies the suggested texts of the privacy policy and the cookie policy | [ADR 0052](adr/0052-choose-the-legal-pages-render-the-cookie-declaration-and-suggest-privacy-texts.md) |
| *Consent records*, *Samtycken* (`consent-records`) | Finds a visitor's consent records and shows what each was shown | [ADR 0049](adr/0049-manage-consent-with-konzilos-own-client-from-one-service-registry.md) |
| *Policy violations*, *Policyöverträdelser* (`violations`) | Reads what the pages' security policy stopped | [ADR 0051](adr/0051-write-security-headers-and-an-enforced-policy-into-each-release.md) |
| *Purge a passage*, *Rensa textavsnitt* (`purge-passage`) | Finds a passage in every old revision, and purges it for good | [ADR 0078](adr/0078-purge-a-deleted-entry-from-both-repositories-histories-and-carry-over-each-rewritten-saves-identity.md) |
| *Design* (`design`) | Imports a design, exports the site's, brings back the one before, and sees how far the site's is on its way to visitors | [ADR 0100](adr/0100-draw-every-sites-components-in-konzilo-and-take-its-look-from-a-design-an-admin-imports.md) |
| *Users*, *Användare* (`users`) | Adds a colleague with a role, sends a new link, removes an account, gives it a role again or deletes it | [ADR 0008](adr/0008-give-customers-three-roles-admin-editor-and-reviewer.md) |

## What a monitor asks

A site's status address, `/_konzilo/health` on its admin host, which anyone may read by `GET` or `HEAD`: `200` and `ok` where every check holds, and else `503` with the name of each that fails, a line each, as plain text. A monitor may rest on the address, on the two statuses and on the names below. A new check is a minor, and one taken away or given another name a major.

| Check | What has happened where it fails | Detail |
|---|---|---|
| `build-refused` | The last build refused something, or made no release | [Monitoring a site](../compose/README.md#monitoring-a-site), [ADR 0031](adr/0031-show-a-publish-within-a-minute-with-its-status-and-any-refusal.md) |
| `program-down` | A program of the site does not answer | [Monitoring a site](../compose/README.md#monitoring-a-site), [ADR 0003](adr/0003-keep-every-service-and-name-of-kntnts-replaceable.md) |
| `build-late` | A build takes too long to run or to begin, or the site has no release | [Monitoring a site](../compose/README.md#monitoring-a-site), [ADR 0031](adr/0031-show-a-publish-within-a-minute-with-its-status-and-any-refusal.md) |
| `schedule-late` | A scheduled moment passed without a build | [Monitoring a site](../compose/README.md#monitoring-a-site), [ADR 0031](adr/0031-show-a-publish-within-a-minute-with-its-status-and-any-refusal.md) |
| `backup-late` | A backup is overdue for its destination's times | [Monitoring a site](../compose/README.md#monitoring-a-site), [ADR 0099](adr/0099-back-up-a-site-from-within-its-project-to-restic-destinations-at-a-levels-times-and-make-every-later-purge-again-at-a-restore.md) |
| `backup-failed` | The last backup to a destination failed, or none can be made | [Monitoring a site](../compose/README.md#monitoring-a-site), [ADR 0099](adr/0099-back-up-a-site-from-within-its-project-to-restic-destinations-at-a-levels-times-and-make-every-later-purge-again-at-a-restore.md) |

## The built-in templates

The site template's templates, for a site that runs them rather than templates of its own. A change to what they declare that makes a post saved on them invalid is a major, and so is an intended change of how they look; a fix of what they drew wrong is a patch.

| What | Detail |
|---|---|
| Their content model, the site description they declare | [site-description.json](../site-template/files/site-description.json) |
| How they look: their layouts, pages and components, and the default design they are drawn in until the site has another | [The site template's `src/`](../site-template/files/src), [design.json](../src/design/default/design.json), [The site template](../site-template/README.md) |
| The mark of a site that has templates of its own, an Astro configuration in its folder, and `konzilo eject`, which writes the built-in templates out as the site's own | [The built-in templates](../site-template/README.md#the-built-in-templates), [ADR 0011](adr/0011-pin-a-versioned-core-in-each-site-repository.md) |

## What is not in it

- **The core's internals:** every module no entry point exports and every name none exports, the endpoints the core's programs call one another at, the files they keep for themselves, and the volumes' layout.
- **What the images hold beyond what is listed:** Forgejo, Typesense, Caddy, Sveltia, Milkdown, Mailpit, restic and rclone, each at the version `versions.env` pins, which a site's own files do not reach; what an editor meets of them is listed above.
- **The hosting layer,** and what another arrangement gives the core's programs in their own environments, the settings and the folders by which it places them, beside what Compose reads ([What another arrangement sets](../compose/README.md#what-another-arrangement-sets)).
- **The core's own development:** its tests, the gate, the acceptance suite, the server test and its scripts.
