# What a site's design can count on

Konzilo draws every site with components of its own, in the site's design: the one the site has been given, or else Konzilo's default design (ADR 0100). A site may add styles, components and templates of its own beside them. Whoever draws it, the core owns the markup and the behaviour of what it writes, and this document is what a site's own code can count on. Adding a class is a minor change, and removing or renaming one a major one (ADR 0030).

Every class and every custom property the core writes begins with `kz-`, and so do its cascade layers and animations; a site's own use any other beginning, so that neither ever meets the other's (ADR 0100). The core's data attributes, `data-konzilo-*`, its IDs and its elements have `konzilo` in their names. Where a site's own stylesheets or templates have a class or a custom property by the name it had before, which began with `konzilo-` or `kn-`, `konzilo up`, `konzilo dev`, `konzilo build` and an update name the file, the line and the name to write in its place, and go on.

## How a page is drawn

Every page whose head `Head.astro` writes loads, in this order:

1. The design's stylesheet, which holds each of the design's values as a custom property on `:root`, exactly as the design has it, and the design's typefaces. It is served under a name made from its contents, with the typefaces beside it. Astro's dev server, and so the live preview, gives it within the page instead.
2. Konzilo's own stylesheets, which are the same on every site and take every colour, size and space from those values: they draw the components ([Konzilo's components](#konzilos-components)) and what the core writes in a body.
3. The site's `bodyStyles`, and what its templates import.

Everything in 1 and 2 stands in four cascade layers, in this order: `kz-design`, the design's values and the Surfaces made of them; `kz-base`, the elements themselves and the text styles; `kz-components`, the components; and `kz-core`, what the core writes itself, such as a form and the consent banner. So a rule of the site's own outside a layer wins over them, however simple its selector is. The site takes the design's values as Konzilo does, `color: var(--kz-link)`, `font-family: var(--kz-typeface-heading)`, and then follows the design when it changes. [The public API](public-api.md) lists every such name, the spaces, corners, widths and shadows among them, and [the design file's schema](../src/design/schema.json) says what each is. A value of the site's own has a name of its own: a design that is imported writes no `kz-` property but its own.

A template says what page it draws before it draws anything, and the layout asks for the frame:

```astro
---
import { designPage } from '@konzilo/core/astro/design';
import ArticleBody from '@konzilo/core/astro/page-parts/ArticleBody.astro';
import ArticleOpening from '@konzilo/core/astro/page-parts/ArticleOpening.astro';
import Body from '@konzilo/core/astro/Body.astro';
await designPage(Astro, { entry });
---
<Site entry={entry}>
  <ArticleOpening entry={entry} />
  <ArticleBody><Body post={entry}><Content /></Body></ArticleBody>
</Site>
```

| From `@konzilo/core/astro/design` | What it does |
|---|---|
| `await designPage(Astro, { entry, title, breadcrumbs })` | Tells the components, the presentations and the page's parts what the page shows: `entry`, a post or a term, or null; `title`, the heading of a page without one, or in place of its entry's; `breadcrumbs`, `true` by default for those of the entry, `false` for none, or the levels themselves, each `{ name, href }`. Call it before anything is drawn. A page that draws a body alone may leave it out |
| `await designedPage(Astro)` | What `designPage()` was told, for a component that may stand in a page that has told it nothing |
| `await siteFrame(Astro.url, entry)` | The page's frame, `{ page, header, footer }`, each the props of the component of that name, from the site's settings, its menus and the design. `header` and `footer` are null on a canvas. What an Admin has not filled in is left out |

The frame reads these of the site's own settings and menus, where the site description declares them, as the built-in one does: the texts `slogan`, `headerActionLabel`, `footerText` and `footerNote`, the post `headerActionPage`, and the menus `main` and `social`. A site that declares a menu `search` has its links under the header's search box. The button in the header takes both its words and its page. In `footerText` and `footerNote` a line break is kept, and `[words](address)` is a link. Until an Admin has set a logo, the frame shows a placeholder beside the site's title, and nowhere else: the site's structured data and its icons know nothing of it. A site need not have a title, or not in every language: where it has none, the header and the footer show the logo alone, whatever the design shows of the two, and it is named by its alternative text, or else by the start page's word, *Home*.

| Component, in `@konzilo/core/astro/` | What it draws |
|---|---|
| `components/Page.astro`, `Header.astro`, `Footer.astro` | The frame, with the props `siteFrame()` gives. `Page` holds the page's one `<main>` in its default slot, and the other two in the slots `header` and `footer`; `Footer` takes `ConsentControls` in its slot `consent` |
| `components/BodyText.astro` | Running text outside a post's body, in a body's styles |
| `components/ReadingArea.astro`, `AsideBlock.astro` | Text with something beside it: the text in the default slot, and the slot `aside` |
| `components/Figure.astro`, `KeyFigures.astro`, `Callout.astro`, `Sidenote.astro`, `VideoPlayer.astro`, `Icon.astro` | One thing each, from its props, which its own first lines describe |
| `page-parts/ArticleOpening.astro`, `ArticleBody.astro`, `RecommendedReading.astro` | An article: its opening, its body with the menu that follows it, and the recommended reading under it |
| `page-parts/PageBody.astro`, `TitleBand.astro` | A page: its body as bands across the page, with the page's title first where the body opens with no hero, and that title alone |
| `page-parts/TermOpening.astro` | The opening of a term's page |
| `page-parts/Section.astro`, `Actions.astro`, `ValueList.astro`, `SmallPrint.astro` | What `:::section`, `:::list{type="actions"}`, `:::list{type="values"}` and `::small` draw in a body, from a template |
| `page-parts/CardGrid.astro`, `Card.astro` | Cards of a template's own, beside the core's of a post, in the design's one look of a card ([below](#cards-of-a-templates-own)) |
| `presentations/Cards.astro`, `Featured.astro`, `Filtered.astro`, `Rows.astro` | A post list, as its presentation of that name draws it, with a presentation's props |

A page has one `<h1>`, its title, which `PageBody` sees to. It is the heading of the hero that opens the body, or, where the design's `hero.h1` is `below`, that of the band under it. Where the body opens with anything else, it stands in the title band. A hero's heading is always the page's title, so any other hero has the same words at the level of its place, with the look of a hero's: an `<h2>` in a band of its own, and within another component one level below the heading it stands under. With `title={false}`, as the built-in templates have it on a canvas, there is no title band, and the first hero has the `<h1>` wherever it stands. `ArticleBody` leaves the `<h1>` to the article's opening. A template that draws `<Body>` in neither has an `<h1>` in each hero. No menu of a page's headings lists a hero's, which has no `id`. A hero does not show the breadcrumbs again either: its `::breadcrumbs` draws nothing where the title band, an article's opening or a hero before it has them.

### Cards of a template's own

`CardGrid` and `Card` draw a template's own fields as the core draws a post in a list of cards. The markup is the same, so the cards follow every setting the design has of one, and take the next design with the rest, without a stylesheet of the site's.

```astro
---
import Card from '@konzilo/core/astro/page-parts/Card.astro';
import CardGrid from '@konzilo/core/astro/page-parts/CardGrid.astro';

const { posts, place } = Astro.props;
---
<CardGrid place={place}>
  {posts.map(({ entry: { data } }) => (
    <Card
      image={data.image} eyebrow={data.eyebrow} heading={data.title} text={data.visitors}
      contacts={[
        { address: [data.street, [data.locality, data.postalCode].filter(Boolean).join(' ')] },
        { telephone: data.telephone, note: 'Weekdays 9 to 5' },
        { email: data.email },
      ]}
      actions={[{ label: `Book a visit to ${data.title}`, href: data.booking }]}
    />
  ))}
</CardGrid>
```

- **What is left out or empty is not drawn,** so a card has a picture or none, and a template passes a field without asking whether it is filled in. A text the template puts together from several fields is its own to put together from those that are, as the postal address above is. A card with nothing in it is not drawn, and neither is a grid with no cards.
- **`heading`** is an `<h3>`, or of the `level` it is given, and looks the same at each. It has an id only where `headingId` gives one, since two cards on a page may have the same heading.
- **`text`** is a line, or a list of lines, each a paragraph. A line break within one, as a field shown as a `textarea` may hold, is a space. The slot holds HTML that stands under them.
- **`contacts`** are each a `telephone`, an `email` or an `address`, the last with its line breaks or as a list of its lines. A telephone number and an email address are links by themselves, and `(0)` after a country code is shown but not called. A contact holds one number: a text with more digits than a number has, such as two numbers, is no link. `href` leads a contact somewhere else: a postal address to a map, or a number written as in its own country to `tel:` and the whole number. `note` stands after the contact. On a page written right to left, a number, an email address and each line of a postal address keep the order they are read in.
- **`actions`** are links, the first the main action unless one says `main` itself. Give each words of its own, as above: a visitor who has the links of a page read out hears them without the cards around them.
- **`href`** makes the whole card lead there, by its heading, which it needs, on the ground the design gives such a card. A card that holds another link or control, such as an action, an email address or a button, cannot: there only the heading leads on.
- **`post`**, with the `{ entry, url }` a presentation and `relatedPosts()` have, draws the core's own card of that post. Whatever else is given stands in place of the post's own, so `<Card post={post} />` and a site's own cards share a grid.
- **`place`** on the grid, as a presentation is given it, says where the grid stands, by which its pictures are made in the right widths. Within a `Section` or a `PageBody` it is not needed.

Any other attribute goes on the element, a class among them. A card's ground is the design's, so `Card` takes no `surface`.

## The design an Admin imports

A site's design ([ADR 0100](adr/0100-draw-every-sites-components-in-konzilo-and-take-its-look-from-a-design-an-admin-imports.md)) is an Admin's to change, by an import, and lies in the folder `design/` of the source repository and of the content folder ([The site's design](../content-format.md#the-sites-design)), never in the site repository. `siteDesign(root)` of `@konzilo/core/design` gives it to code of the site's own, for the site's folder `root`: every value and setting there is, those the design leaves out from Konzilo's default design; its `assets`; and in `files` where each file they name lies on disk. A site with no design of its own gets the default design, whole.

The site's logo, its logo for dark backgrounds and its icon are the settings', `logo`, `logoDark` and `icon`, wherever they came from, so a page takes them from there and not from the design.

## What a site gives the integration

`konzilo({ … })` in `astro.config.mjs` takes each of these from the site, and needs none of them. Each adds to the site's design, and where both say something, the site wins.

| Option | What it takes |
|---|---|
| `bodyStyles` | Stylesheets of the site's own for a body, which every page loads after Konzilo's, each a path from the site's root (`./…`), or a package's by its name |
| `bodyClass` | A class the site's own templates wrap a body in, which its `bodyStyles` are written for, and which the editor's body field puts on its text beside the design's, `kz-body-text`, so that they match there too; it takes `bodyStyles` |
| `tokens` | `{ colors: { primary, base } }`, a custom property of the site's own that holds a theme colour in place of the design's, `--kz-theme-primary` and `--kz-theme-base`, declared on `:root` or `html` outside any conditional rule, with a colour a build can read: `light-dark()` is not one |
| `presentations` | A component for each presentation the site description declares, a site's own or one in place of Konzilo's by the same name, each a path from the site's root, or a package's by its name |
| `directives` | A component for a directive, in the same way: one of the site's own components, `site-…`, the form, or one of Konzilo's, which the site then draws in its place |
| `searchPage`, `termPage` | A page of the design, in the same way |
| `images` | The widths, sizes and aspect ratio in which the site's own templates draw an image, in place of the design's, by context, `body`, `gallery`, `lightbox`, `hero` and `card`, each `{ widths, sizes, ratio }`: its widths whole numbers of pixels up to 2520, its sizes the text of a `sizes` attribute, and its ratio a width and a height with a colon between, `'16:9'`, which the lightbox takes none of; a context, or a part of one, left out keeps the design's |
| `linkNotes` | Whether a printed page gives the addresses of its main content's links as numbered notes (*Printing*, below): `true` by default, and `false` turns them off in every page, the live preview and share links alike; a paged list's printed line is written either way |

A template renders a body through `Body.astro`, within `PageBody`, `ArticleBody` or `BodyText`, which put it in the design's class for a body, or within an element of its own. The editor's body field shows a body's text in the design, and in the site's `bodyStyles`, under `bodyClass` where it has one (ADR 0030). The field takes the site's styles built as the site's build takes them and confined to its text: the page's root and body there are the text's own element, so custom properties on `:root` reach it; an article's text has the class `kz-article-body` too, by which its headings are a step smaller than a page's, as on its page; a rule that holds only on another page, below `html.dark` say, does not apply; the site's cascade layers keep their order; and an address on another host is left out, since the editor loads nothing from one. What the site leaves to the browser is the browser's there too, but for a list's markers and a table's frame, which the field draws with controls of its own. A layout places `ConsentBanner.astro`, or an embed shows only as its address, which the build warns of.

A site's start route, `src/pages/[...start].astro`, takes its pages from `startPages()`. Where an Admin has chosen a page as the start page, each is given its `entry`, a post of its type, and its `page`, from 1, which the route draws as its type's route draws a post, through `Body.astro`, at `/` and its list's later pages at `/page/<n>/`; where none is chosen, `entry` is null, and the route draws a start page of its own design. The chosen page has no page anywhere else, so a start route that never draws `entry` shows it nowhere.

A setting of the type `insert` chooses an insert, a post of a type without an address, which a template places where its design has it, such as a call to action under every article (ADR 0082). `siteSettings(Astro.url)` from `@konzilo/core/astro/site-settings` gives the setting as `{ title, collection, id }`, the post's title and a reference to its entry, which Astro's `getEntry()` takes as it is, and nothing while none is chosen, the chosen post is not published, or a `settings.json` kept from before the setting's type changed names a post outside that type's collection, which the build warns of; `siteInsert(name, Astro.url)` beside it gives the entry itself, in the page's language, or undefined. The template renders its body through `Body.astro`, in the wrapper and class it gives any body, so that its links, images, lists and components are drawn as in any post: `{entry && <Body post={entry}><Content /></Body>}`, `Content` from Astro's `render(entry)`.

A post's field of the type `post` chooses other posts of the site, such as a case study's industry or a talk's speakers (ADR 0088). The field itself, `entry.data.<field>`, holds each choice as `{ title, url, file }`, the post's title in the page's language, its address below no base, where its type has one, and its content file, one object where the field takes one post at most, else a list in the order chosen, so a link needs nothing more: `{industry && <a href={industry.url}>{industry.title}</a>}`. `chosenPosts(entry, field)` from `@konzilo/core/astro/chosen-posts` gives the chosen posts' entries, each `{ entry, url }`, its address below the site's base, or null for a type without one, in the order chosen, so that a template shows what it needs of each, such as a speaker's name, picture and role, as it shows any post's. A choice without a page is left out of the field before the build reads it, so a template never meets one. The core draws no markup for it.

A type's `elements` in `site-description.json` decides what its body may hold, and so what its block menu offers: a row that is missing is an element the type does not take.

A component a site declares, whose name begins with `site-` (`content-format.md`, *A site's own components*), is drawn by the component the site gives for its directive through `directives`, with its attributes as props, typed, those not given at their defaults, and its body, if it has one, rendered as its default slot and as a tree in the prop `content`, and a container each block of its body as a slot of its own. Without one, it is the core's plain rendering: a `div` with `data-directive="<name>"` and `data-<attribute>` for each attribute with a value, its name in kebab case, holding its body.

Konzilo's components, `hero`, `section` and the rest (`content-format.md`, *Konzilo's components*), are drawn by Konzilo. A site draws one itself by naming it under `directives`, such as `directives: { hero: './src/components/Hero.astro' }`, and its component is given what a site's own is: the same props, the same tree, the same slots, and the same place and mark in the live preview. What the component may hold stays Konzilo's, so every post that holds one is as valid as before, and the component takes no later fix of Konzilo's drawing (ADR 0060, ADR 0100).

A component in the hero's place says that it opens the page by the classes `kz-band` and `kz-hero` on its root. `PageBody` then lets it stand as a band across the page and writes no title band before it, so the component writes the page's `h1` itself, with the page's title from `designedPage()`. Without the classes it stands in the column as any other block, on a page under the title band, which holds the `h1`. The opening of an article, made of the article's fields, is a part of the template's page and not the component.

```astro
---
import { designedPage } from '@konzilo/core/astro/design';
const { content, surface, height, logoColors, ...rest } = Astro.props;
const { title } = await designedPage(Astro);
---
<header class="kz-band kz-hero my-hero" {...rest}><h1>{title}</h1><slot /></header>
```

The tree is a hast `root` of the body as the core renders it, a container's blocks or a leaf's label, with a component within as its plain rendering, holding its own body. No attribute is called `content`, and each component is given a tree of its own, which it may change. A component that lays itself out by what it holds, such as a list whose items begin at its headings, reads the tree, and a simple one places its slot. What a component draws from the tree it draws itself, a component within as its plain rendering and an image without the lightbox the core adds to the slots, so a design that wants them places the slot, or each block's own slot. A component that passes the props it does not take on to its root leaves the tree out of them, since Astro writes an object it is given there as an attribute, `content="[object Object]"`, on the public site too, and the core cannot stop it:

```astro
---
const { content, ...rest } = Astro.props;
---
<section class="…" {...rest}><slot /></section>
```

The rest it passes on holds the live preview's mark, so its root holds that as well.

A container is given each block of its body through a slot of its own as well, beside its default slot: the node at index `i` of `content.children` through the slot named `block-<i>`, drawn as the default slot draws it, a component within by the site's component, a post list by its presentation, a form, an image with its lightbox, and in the live preview the block's mark. A node there that is no block, text of whitespace alone or a comment, takes its index and has no slot, and a leaf, whose label holds no blocks, has none; `Astro.slots.has(name)` says whether a node has one. A component asks for a block by its slot, ``<slot name={`block-${index}`} />`` or `Astro.slots.render()`, in any order and as often as it likes, and a slot it never asks for is not rendered. A block drawn twice is two blocks on the page, each image's dialog with a number of its own. So a component that splits its body into items at its headings finds the headings in the tree and has the core draw each item's blocks:

```astro
---
const { content, ...rest } = Astro.props;
const words = (node) => (node.type === 'text' ? node.value : (node.children ?? []).map(words).join(''));
const items = [];
content.children.forEach((node, index) => {
  if (node.type !== 'element') return;
  if (node.tagName === 'h2') items.push({ title: words(node), slots: [] });
  else items.at(-1)?.slots.push(`block-${index}`);
});
---
<div class="…" {...rest}>
  {items.map(({ title, slots }) => <details name="…"><summary>{title}</summary>{slots.map((name) => <slot name={name} />)}</details>)}
</div>
```

A post list in a component's body is evaluated in its place among the body's lists, in the order they are written, whether the component renders its body, part of it or none of it: the lists written below it leave out its posts even where the component shows none of them. In the tree it stands as its plain rendering, so a design that wants its posts shown places the slot, or the list's own block's slot, which draws the posts the list was given in its place, however many times it is drawn.

A component says where what its slot renders stands by rendering the slot with an argument, `Astro.slots.render(name, [place])`, its default slot or a block's: each post list's presentation and each component that slot renders at its top is given `place`, as given, as the prop `place`, so that a presentation can make its pictures in the widths of the place it stands in, such as a section's column beside its photo. What `place` holds is the design's: the core neither reads nor checks it, and passes nothing on by itself. A component given a place hands it on, or a place of its own, as it renders its own slots, and what its slots render is given only what it says there. A slot rendered with no argument, by `<slot />`, `<slot name="…" />` or `Astro.slots.render(name)`, renders as before and gives no place, and neither does a template's `Body`, which stands in no component, so a presentation given none keeps to the widest place it may stand in:

```astro
---
const { content, place, ...rest } = Astro.props;
const columns = content.children.filter((node) => node.type === 'element').length > 1 ? 2 : 1;
const html = await Astro.slots.render('default', [{ columns }]);
---
<section class="…" {...rest}><Fragment set:html={html} /></section>
```

No attribute of a component is called `place`. A component that passes the props it does not take on to its root leaves `place` out of them, as it does the tree, or Astro writes it there as an attribute. The HTML a component reads from a block's slot, `await Astro.slots.render(name)`, is the block's HTML alone, with nothing of the core's around it, so a component may test, split or regroup it, read its tree with `bodyTree(html)`, or write it into an attribute; rendered with an argument, it is the same HTML, the place handed on within it. The core takes nothing out of what a component renders, so an element of any name the component or a body writes keeps its tags. Each slot is rendered from the same parts whatever place it is given, so a post list in it shows the same posts in any place, and each image's dialog takes its number as it is drawn.

A template is given its post's body as the same tree by `bodyTree(entry)` from `@konzilo/core/astro`, a promise of the tree a component holding the whole body would be given as `content`: each heading with its ID, an image as the page draws it but for the lightbox, a component, a post list and the right to object as their plain rendering, holding their bodies, and in the live preview each block's mark, so that a component's `content` is its part of it. Given HTML in place of the entry, `bodyTree(html)` gives that HTML's tree, read the same way, so a template's own component around `Body` reads the body as the page renders it, each component as the site's component drew it, each post list by its presentation and the right to object as the consent's controls draw it: `const tree = await bodyTree(await Astro.slots.render('default'))`. Each call gives a new tree, which the template may change. A template that draws a block from the tree with its properties keeps the block's mark, so that a click on it in the live preview leads to the block, as on a component that draws its tree. A table of contents, which points at a block rather than draws it, leaves the mark off, since the page shows a block a field asks for at the first element that holds its mark:

```astro
---
import { bodyTree } from '@konzilo/core/astro';
const { entry } = Astro.props;
const tree = await bodyTree(entry);
const words = (node) => (node.type === 'text' ? node.value : (node.children ?? []).map(words).join(''));
const stops = tree.children.filter((node) => node.type === 'element' && node.tagName === 'h2');
---
<nav class="…"><ol>{stops.map((node) => <li><a href={`#${node.properties.id}`}>{words(node)}</a></li>)}</ol></nav>
```

A component with an anchor stands in the tree from the entry as its plain rendering, its anchor among its `data-` properties, `dataAnchor` for an attribute `anchor`, and in the tree of what `Body` rendered as the site's component drew it, such as an `aside` whose `id` is the anchor.

A post list is drawn by the component the site gives for its presentation through `presentations`. It is given `posts`, the posts of the page it shows, each `{ entry, url }`, the post's entry and its address below the site's base, or null for a type without one; `options`, the presentation's options as the list sets them; `empty`, the text for a list that matches nothing; `pager`, the pager's data for a list with pages of its own, else null; and `list`, what the whole list holds over all its pages, after its offset and the posts it leaves out, in the page's language:

```js
{
  type: { name, label, plural },                       // the list's type
  number,                                              // how many posts a page of the list shows
  total,                                               // every post the list matches, over all its pages
  terms: { <taxonomy>: [{ id, name, count, url }] },   // of every post the list matches, most posts first, then by name
  search,                                              // the search page's address in the page's language, or null
}
```

`number` is how many posts one page of the list shows, as its `number` attribute says, or the default, 10, where it leaves it out: the number asked for, not the number found, so that a list with `number="9"` that matches two posts has `number` 9 and `total` 2, and a presentation can tell a list that asked for one post from one that asked for more and found one. `terms` holds every taxonomy the type takes, by its name, and in each the terms those posts hold: a term's ID, its slug; its name; how many of the posts hold it, filed under the term itself, so that a post filed under a term below it counts for that term alone; and its page's address below the site's base, or null for a term without a page, as every term of a taxonomy without an address is. `search` is the search page's address below the site's base, or null on a site without search and for a type whose posts are not in it. So a presentation that filters draws a row of each taxonomy's terms and says *Showing 9 of 17 articles*, the same on every page of its list. Which rows it draws is the site's to say, as an option it declares for the presentation. A taxonomy's key in a query, in a filter's row and on the search page, is its name, `category`, `topics` or `authors`. A template's own list, from `listedPosts()` of `@konzilo/core/astro/post-lists`, has the same as the property `list` of the posts it gives.

Each post a presentation is given holds its documents too, as `documents`: for each field of its type of the type `document`, in the order the type declares them, each document the field names, in the order it lists them, once, an empty list for a post that names none. So does each post a term page, `listedPosts()` and `relatedPosts()` give. Each document is what `documentOf()` gives in the post's language:

```js
{
  address,                     // /documents/<slug>.<type>, below the site's base
  title,                       // in the post's language
  type,                        // the core's word, 'PDF', 'JPEG', 'PNG' or 'WebP'
  size,                        // in bytes
  sizeText,                    // the size in the language's words and decimal mark: '2.4 MB', in Swedish '2,4 MB'
  pages,                       // its page count, or null, as an image's always is
  cover: { src, alt, widths, sizes } | null,   // null for an image, which is a file and never drawn
}
```

A template asks for one document by its address, as a field of the type `document` holds it, with `documentOf(address, Astro.url)` from `@konzilo/core/astro/documents`, which gives the same, in the page's language, or null for an address that is no published document; for a post's, as a presentation is given them, with `documentsOf(entry)`; and for a size as a visitor reads it with `documentSizeText(size, language)`, the language a locale or a language tag, `sv-SE`. A cover is a master with its alt text, empty by default, since the document's title stands beside it, in the widths and sizes of a card, as a teaser's picture is drawn, so `<Image {...document.cover} />` draws it. The site template writes a report's documents as links, each followed by its type and size in `<span class="kz-content-file">`, as the core follows a link to a document in a body (*A link to a document*, below). The type and the size are the same words there: the type the catalogues' word, `PDF`, `JPEG`, `PNG` or `WebP`, and the size by the same formatter, a no-break space before the unit.

A list with `firstPage` is drawn on the first page of its post's list with pages alone: on a later page its presentation is not rendered, and in the live preview it has no block's mark there. A component whose body holds such a list is drawn on every page all the same, without it.

The term page, which `termPages()` of `@konzilo/core/astro/post-lists` gives its paths and props, is given `term`, the term's entry, its image, such as an author's portrait, in `data.image`, `{ src, alt, focalPoint }` as a featured image is, where its taxonomy offers one and the term has one, which the page's head shares as its sharing image; `page`, from 1; `posts`, `pager` and `empty`, as a presentation's; `taxonomy`, `{ name, label }`, the taxonomy's name, its key in a query, and its label in the page's language; `settled`, `{ taxonomy, term }`, the taxonomy's name and the term's slug in the page's language, which the page's list settles; and `list`, what the term's whole list holds, the same on each of its pages, as a presentation's `list` but for `type`, which is null where several types take the taxonomy, and its `number` the number of posts each of the term's pages lists, 10. Its `terms` hold each taxonomy any of those types takes, the settled one among them as any other, so a presentation that filters leaves out the row whose name is `settled.taxonomy`, sends `settled.taxonomy` with `settled.term` along with a search from the page, and says how many posts the term holds by `list.total`, which counts those filed under the terms below it too, as the page lists them and a search within the term finds them, while each of `list.terms`' counts is of the posts filed under that term itself. Its `search` is the search page's address where any of those types' posts are in the search. On a site in several languages the integration gives the term page a route in each language, under its prefix, at the taxonomy's address in that language, and a term has its pages there while a published post in that language holds it: the page lists that language's posts alone, its texts in it, `term` the term's entry in that language, with its description and its image's alt text there, and its head and the language switcher give its pages in the other languages as its alternates, as a post's translations are.

A layout is told which of the core's built-in types a post is, `canvas`, `page` or `article`, by `builtInType(entry)` from `@konzilo/core/astro/helpers`, null for a type of the site's own or a page that shows no post. A canvas is a blank page, which a layout draws without the site's header and footer. A built-in type's fields are the same on every site (`content-format.md`, *The built-in types*), an article's parts and a page's and a canvas's date, name in breadcrumbs and teaser among them, so a design can draw its parts by their names.

An article's byline is told its authors by `authorsOf(entry)` from the helpers, in the order the editor gave them, the first author first: each `{ name, url, slug, entry }`, `url` the author's page below the site's base where the authors taxonomy declares an address, else null, and `entry` its term, in the article's language on a site in several, its biography in `data.description` and its portrait in `data.image`, `{ src, alt, focalPoint }` as a featured image is, where it has one, which the article's structured data names as the author's `image`. A post of a type of the site's own has none.

A post's meta line, the line between its standfirst and its body that shows its byline, its date and its category, is told its pieces by `metaLine(entry, Astro.url)` from the helpers, written by the format an Admin sets for its type in the page's language: each `{ text, variable, url, datetime }`, in the order a visitor reads them, `variable` the variable a piece shows, `authors`, `date`, `modified` or `category`, the comma between two authors among the authors' pieces, and null for the format's own words, `url` an author's or the category's page below the site's base where its taxonomy declares an address, else null, and `datetime` a date's moment for a `<time>`, else null. A variable without a value has dropped out with its words already. None for a type without a format, which is every type but the article until an Admin gives it one, and the canvas always, which is offered none. `ArticleOpening`, `PageBody` and the title band draw them, given as `metaLine`, and `ArticleOpening` asks for them itself where it is not given them.

A post's select, a field of the site's own shown as a `select`, holds the value of the option the editor chose in the post's `data`, which a template compares and filters on, and is told the option's label in the page's language by `optionLabel(entry, field, Astro.url)` from the helpers: the label the site description gives the option in that language, the option itself where it is given as a string, and null where the post holds no value (`content-format.md`, *The site description*). A name that is no select of the post's type stops the build, naming it.

A template that links to an address from a field writes it with `linkAddress()` from the helpers, `<a href={linkAddress(entry.data.booking)}>`: the address without the space around it, and undefined, which leaves the attribute out, where the field is empty or holds an address a browser would run as code, `javascript:…`. No page may have such an address, since no Content Security Policy can allow it: one in a page ends the build, and with it the publishing of the whole site, until the field is changed. The core's own parts, `Card`, `Actions`, `Section`, `Header`, `Footer` and `VideoPlayer` among them, take such an address as none by themselves, and the build's log names the page.

A post's country, a field of the site's own shown as a `country`, holds the country's two-letter code in the post's `data`, `SE`, which a template compares and filters on, and is told the country's name in the page's language by `countryName(entry.data.<field>, Astro.url)` from the helpers, as Intl names it, *Sverige* on a Swedish page and *Sweden* on an English one. The publisher's postal address, on one line, is told by `postalAddress(settings.search.publisher, Astro.url)`, its country named the same way, where the settings hold it as its code; the footer `siteFrame()` fills draws it so.

Questions and answers a template draws outside the body, such as an accordion of a page's own questions below its body, join the page's structured data through `Questions.astro` from `@konzilo/core/astro/Questions.astro`, so that the page holds one `FAQPage` with the body's questions and the template's (ADR 0090). The template, or a component of the site's, places it where it draws them, beside its own markup, which it leaves as it is: `items`, each `{ question, answer }`, the question's plain text and the answer's text or HTML, kept as given, in the order the page shows them; and `beforeBody` where they stand before the page's body. An item whose question is empty is left out, and no items write nothing.

```astro
---
import Questions from '@konzilo/core/astro/Questions.astro';
const { items = [], faq = false } = Astro.props;
---
<div class="…">{items.map(({ question, answer }) => <details><summary>{question}</summary><Fragment set:html={answer} /></details>)}</div>
{faq && <Questions items={items} />}
```

The page node of its structured data is then an `FAQPage` beside its own type, its `mainEntity` holding, after what the page is about, the questions of every `Questions` with `beforeBody` in the order they stand, then the body's, then those of every other `Questions` in the order they stand. A template's questions alone make the page an `FAQPage`; a page with none is as it was. It holds on a site in several languages, and in the live preview as on the built page. A component writes no `FAQPage` of its own beside it.

What `Questions` writes is a mark: a `<script type="application/ld+json">` holding an `FAQPage` of those questions, with the attribute `data-konzilo-questions`, given the value `before-body` for questions before the body. Once the page is drawn, the integration takes every mark out and adds its questions to the page's graph, which it finds by its page node, so that a template's own JSON-LD, wherever it stands, is left as it is; a page without the head's graph keeps one `FAQPage`, in place of its first mark. A design's component that does not depend on the core may write the same mark itself, each question a `Question` with its answer as its `acceptedAnswer`'s `text`, the JSON's `<` written `\u003c` so that no answer ends the script; on a site without Konzilo it is then a plain `FAQPage`:

```html
<script type="application/ld+json" data-konzilo-questions>{"@context":"https://schema.org","@type":"FAQPage","mainEntity":[{"@type":"Question","name":"Is there parking?","acceptedAnswer":{"@type":"Answer","text":"\u003cp>By the harbour.\u003c/p>"}}]}</script>
```

A menu reaches a site's layout as a list of entries, each `{ title, url, items }`, `items` being the entries below it. A design with names of its own takes them through an adapter of its own: the core does not know a design's names.

## Custom properties the core reads

Each has a default, and is for a design to set on the root.

| Property | What it is |
|---|---|
| `--kz-lightbox-overlay` | The overlay behind a lightbox, which lets a little of the page through |
| `--kz-lightbox-text` | The words over it |
| `--kz-lightbox-control` | The background of its buttons |

## Konzilo's components

What Konzilo's components, presentations, page parts, header and footer write, on every site. Each draws itself from the design's values and settings, so a site has no need of these names. They are for a rule of its own that sets one apart, and for a script that looks for one. The attributes are what the component says of itself, `data-konzilo-` before each name below: a rule may read them, and only the core sets them.

These stand on elements of every kind:

| Attribute | What it says |
|---|---|
| `data-konzilo-surface` | The Surface the element is, `page`, `raised`, `inverse`, `tint`, `brand` or `accent`, the last three also with `-secondary` and `-tertiary`, a callout's `status-info`, `status-success`, `status-warning` or `status-error`, or, over a picture, `picture-light` or `picture-dark`. Everything within takes its colours from it: `--kz-background`, `--kz-text`, `--kz-text-muted`, `--kz-link`, `--kz-accent` and `--kz-border` |
| `data-konzilo-type` | The text style the element is set in, `display`, `heading-1` to `heading-6`, `body`, `lead`, `small`, `label` or `mono`, each by its `--kz-type-<style>-size`, `-line-height`, `-weight` and `-letter-spacing` |
| `data-konzilo-beside` | A part of the page's main content that is not the post's own, such as the posts to read next, which the page's Markdown alternate and its printed notes leave out |

### Bands and sections

| Class | On | State |
|---|---|---|
| `.kz-page` | The page's root, holding the header, the page's `<main>` and the footer |  |
| `.kz-page-main` | The page's one `<main>` | `shadow`, `edge-line`: how it meets the footer |
| `.kz-band` | Every part that goes from edge to edge of the window | `surface` |
| `.kz-band-content` | What a band holds, as wide as the design's content |  |
| `.kz-band-picture` | The picture behind a band's text |  |
| `.kz-section` | A `:::section`, a run of blocks between two, and a page's title without a hero | `body`: `columns`; `align`: `center` |
| `.kz-section-head` | A section's eyebrow, heading and deck, and a page's breadcrumbs |  |
| `.kz-section-body` | The rest of a section |  |
| `.kz-section-media`, `.kz-section-picture`, `.kz-section-figure`, `.kz-section-caption`, `.kz-section-badges` | The box of the pictures beside a section's text, a picture in it, its figure and caption where it has one, and a row of small marks |  |
| `.kz-cta-band`, `.kz-cta-band-content`, `.kz-cta-band-text`, `.kz-cta-band-actions` | A `:::section{type="cta"}`, what it holds, and its words and its actions side by side |  |
| `.kz-hero`, `.kz-hero-content`, `.kz-hero-text`, `.kz-hero-media` | A `:::hero` and an article's opening, what it holds, its words, and the box of a picture beside them | `picture`: where the design puts it; `height`, `place`, `align` |
| `.kz-hero-logo` | The logo at the top of a hero |  |
| `.kz-heading-group`, `.kz-heading-group-eyebrow`, `.kz-heading-group-heading`, `.kz-heading-group-subheadline`, `.kz-heading-group-deck` | The `hgroup` of a hero, a section or a title, and its parts | `deck`: `long` for a deck of many words |
| `.kz-one-color` | A logo or a symbol drawn in one colour, as a shape filled with it |  |
| `.kz-skip-link` | The link to the page's main content, seen when it has the focus |  |

### The header

| Class | On | State |
|---|---|---|
| `.kz-header` | The `<header>` | `arrangement`; `attachment`: `sticky`; `start`: `under` the header or `below` it; `autohide`, `translucent`; `header-steps`, and `header-step` where the window is too narrow for all of it |
| `.kz-header-bar`, `.kz-header-inner`, `.kz-header-row`, `.kz-header-group` | The bar, what it holds, its row, and each of the row's groups | `group`: `start`, `middle` or `end` |
| `.kz-header-identity`, `.kz-brand`, `.kz-brand-logo`, `.kz-brand-name`, `.kz-header-slogan` | The link to the start page, and in it the logo, the site's title and its slogan | `slogan-place`; `axis` |
| `.kz-header-link-menu` | The main menu as a row of links |  |
| `.kz-header-control`, `.kz-header-icon-button`, `.kz-header-menu-button`, `.kz-header-menu-word`, `.kz-header-chevron`, `.kz-header-hamburger`, `.kz-header-search-trigger`, `.kz-header-cta` | The buttons: any of them, one of an icon alone, the menu's with its word, its arrow and its three lines, the search's, and the call to action | `trigger`: `menu`, `search` or `language` |
| `.kz-header-panel` | What a button opens | `panel`: `menu`, `search` or `language` |
| `.kz-megamenu`, `.kz-megamenu-inner`, `.kz-megamenu-above`, `.kz-megamenu-columns`, `.kz-megamenu-column`, `.kz-megamenu-heading`, `.kz-megamenu-description`, `.kz-megamenu-links`, `.kz-megamenu-number`, `.kz-megamenu-below` | The menu over the whole window: its panel, what it holds, its columns, and in each a heading, its description and its links |  |
| `.kz-header-moved`, `.kz-header-moved-search`, `.kz-header-moved-languages` | What has moved from a narrow window's header into its menu | `moved`: `search`, `language` or `cta` |
| `.kz-header-search-overlay`, `.kz-header-search-box`, `.kz-header-search-row`, `.kz-header-search-links`, `.kz-header-search-close`, `.kz-header-search-dismiss` | The search over the page: its panel, its box, the row with its field, the links under it, its button to close, and what closes it from outside |  |
| `.kz-search-panel`, `.kz-search-row`, `.kz-search-field`, `.kz-search-links` | A box to search from, its row, its field and the links under it |  |
| `.kz-header-language`, `.kz-header-language-list` | The languages, and the list of them |  |

### The footer

| Class | On | State |
|---|---|---|
| `.kz-footer` | The `<footer>` | `attachment`: `reveal` where the page slides off it; `fit`, where it fits in the window; `rules` |
| `.kz-footer-band` | Each of its two bands | `band`: `upper` or `lower`; `rows` |
| `.kz-footer-cell`, `.kz-footer-box` | A cell of a band, and what it holds | `cell`: `a1`, `a2`, `b1` or `b2` |
| `.kz-footer-rule`, `.kz-footer-vertical-rule` | The lines between cells |  |
| `.kz-footer-logo` | The footer's logo |  |
| `.kz-footer-links`, `.kz-footer-social` | A list of links, and the row of icons |  |
| `.kz-footer-muted` | Quiet text: the footer's text, the publisher's details and the note |  |

### An article and a term

| Class | On | State |
|---|---|---|
| `.kz-article-opening` | An article's opening, a `.kz-hero` too |  |
| `.kz-article-meta`, `.kz-article-line`, `.kz-article-byline`, `.kz-article-date`, `.kz-article-category`, `.kz-article-topics` | Its meta line, a line of it, and its pieces |  |
| `.kz-article-body` | The band of its body |  |
| `.kz-reading-area`, `.kz-reading-area-flow`, `.kz-reading-area-aside` | Text with something beside it, the text, and what stands beside it | `side`: `start` or `end`; `stack`: `before` where the aside comes first in a narrow window |
| `.kz-aside-block` | What the aside holds | `sticky` |
| `.kz-toc`, `.kz-toc-label` | The menu of a page's or an article's headings, and its label | `follow`: it marks the part being read |
| `.kz-question` | A question in an interview |  |
| `.kz-portrait` | A person's round portrait | `portrait`: `term` on a term's page, `byline` before a name |
| `.kz-body-text` | What holds running text: a post's body, in the editor's field too |  |
| `.kz-fact-box`, `.kz-fact-box-label`, `.kz-fact-box-heading` | An `:::aside`, its eyebrow and its heading |  |
| `.kz-callout`, `.kz-callout-heading`, `.kz-callout-icon`, `.kz-callout-title`, `.kz-callout-content` | A `:::callout`, `[role=note]`; what holds its icon and its title, and an eyebrow over the title in a `.kz-heading-group`; its icon, `[role=img]` named by the status where the callout begins with a heading, and else decoration; its title, the heading it begins with at the level it is written on, or else a `p` with the status in the page's language; and its other blocks, left out where there are none | `variant`: its status, `info`, `success`, `warning` or `error`; `style`: `filled` or `outlined`; `surface`: a `status-` where it is filled |
| `.kz-sidenote`, `.kz-sidenote-heading` | A `:::sidenote`, `[role=note]`, and the heading it begins with, at the level it is written on | `surface`: its plate, where it stands in the text |
| `.kz-figure`, `.kz-figure-media`, `.kz-figure-caption` | A figure of a template's own, its picture and its caption |  |
| `.kz-video`, `.kz-video-poster`, `.kz-video-address` | A film, its picture and its address |  |
| `.kz-fine-print` | A `::small` |  |

A sidenote stands beside the text only in the reading area `ArticleBody` draws, `@konzilo/core/astro/page-parts/ArticleBody.astro`, as on the template's articles and reports: there it leaves the text's flow, from the block before it, where the reading column lies to one side and the window has room for two columns, and has no plate. Everywhere else it stands in the text on its plate, so a template with another layout for its articles needs to do nothing for it. In an article that holds a sidenote, the contents list beside the text stands at the top and does not follow the reader, since the two share a column ([ADR 0100](adr/0100-draw-every-sites-components-in-konzilo-and-take-its-look-from-a-design-an-admin-imports.md)).

### Lists drawn in another form

| Class | On | State |
|---|---|---|
| `.kz-actions`, `.kz-action`, `.kz-action-label` | A `:::list{type="actions"}`, each link and its words | `main-action`; `service` for a link with a service's icon |
| `.kz-button`, `.kz-pill` | A button, and a small rounded link or choice | `variant`: `filled` or `outline`; `icon` |
| `.kz-icon` | An icon, an `svg` |  |
| `.kz-value-list`, `.kz-value-list-item`, `.kz-value-list-value` | A `:::list{type="values"}`, each pair and its value |  |
| `.kz-description-list`, `.kz-description-list-item` | A `:::list{type="description"}` and each pair |  |
| `.kz-key-figures`, `.kz-key-figures-item`, `.kz-key-figures-value`, `.kz-key-figures-note` | A `:::list{type="figures"}`, each figure, its number and its note |  |
| `.kz-logos`, `.kz-logos-intro`, `.kz-logos-label`, `.kz-logos-list`, `.kz-logo` | A `:::list{type="logos"}`, the words before it, its label, its list and each logo |  |
| `.kz-timeline`, `.kz-timeline-item`, `.kz-timeline-heading` | `:::cards` with numbers or times as markers, each step and its heading | `numbering`; `marker` |
| `.kz-reasons`, `.kz-reason`, `.kz-reason-heading` | `:::cards` with a sign as marker, each reason and its heading | `sign`: `check`, `cross` or `dash` |
| `.kz-cards`, `.kz-card-grid`, `.kz-cards-intro`, `.kz-cards-label`, `.kz-cards-nav` | `:::cards` and a list of posts as cards, their grid, the words before them, their label, and the `nav` of cards that lead on | `symbol`; `picture`: `behind` |
| `.kz-card`, `.kz-card-picture`, `.kz-card-symbol`, `.kz-card-body`, `.kz-card-eyebrow`, `.kz-card-heading`, `.kz-card-link`, `.kz-card-text`, `.kz-card-contacts`, `.kz-card-contact`, `.kz-card-contact-note`, `.kz-card-arrow` | A card and its parts, among them its contacts: one that is lines of text, as a postal address is, and the note after one | `variant`: `link` or `person`; `surface` |
| `.kz-accordion`, `.kz-accordion-item`, `.kz-accordion-summary`, `.kz-accordion-label`, `.kz-accordion-chevron`, `.kz-accordion-content` | An `:::accordion`, each question, what opens it, its words, its arrow and its answer | `accordion-mode`: `single` or `multiple`; `all-questions` |
| `.kz-tabs`, `.kz-tabs-intro`, `.kz-tabs-label`, `.kz-tabs-item`, `.kz-tabs-tab`, `.kz-tabs-panel`, `.kz-tabs-parts`, `.kz-tabs-text` | `:::tabs`, the words before them, their label, each tab, its button, its panel, and in the panel its parts and its text |  |
| `.kz-choice`, `.kz-choice-label`, `.kz-choice-item`, `.kz-choice-answer`, `.kz-choice-panel` | A `:::choice`, its question, each answer, its button and what it opens |  |
| `.kz-breadcrumbs`, `.kz-breadcrumbs-label`, `.kz-breadcrumbs-house`, `.kz-breadcrumbs-separator` | The breadcrumbs the page's parts draw ([Breadcrumbs](#breadcrumbs)), a level's words, the house of the first and what stands between two | `separator`, `home`, `current`, `narrow` |

### Post lists

| Class | On | State |
|---|---|---|
| `.kz-post-list` | A post list, as any of Konzilo's presentations draws it | `presentation`: `cards`, `featured`, `filtered` or `rows`; `number`: `1` for a list of one post |
| `.kz-featured` | The posts of `featured`, the first larger than the others |  |
| `.kz-content-items`, `.kz-content-rows`, `.kz-content-item`, `.kz-content-group` | The rows of `rows` and `filtered`, each row, and the year above those of a year |  |
| `.kz-content-row`, `.kz-content-picture`, `.kz-content-body`, `.kz-content-heading`, `.kz-content-link`, `.kz-content-text` | A row's post, its picture, its words, its heading, the link in it and its text | `image-ratio` |
| `.kz-content-meta`, `.kz-content-meta-item` | A row's meta line, above its heading and below it, and each piece | `meta`: `1` or `2`; `separator` |
| `.kz-content-documents`, `.kz-content-document`, `.kz-content-document-title` | A post's documents, each of them and its title |  |
| `.kz-visitor-filters`, `.kz-visitor-filter-panel`, `.kz-visitor-filter-group`, `.kz-visitor-filter-toggles`, `.kz-visitor-filter-search`, `.kz-visitor-filter-input`, `.kz-visitor-filter-submit`, `.kz-visitor-filter-count` | The form above `filtered`: its panel, each row of terms and its choices, its search, with its field and its button, and how many posts are shown |  |
| `.kz-field`, `.kz-field-label`, `.kz-field-control` | A field of that form, its label and its control |  |

## Classes of a body and of the core's own parts

A name in angle brackets is filled in by what it stands for. The core's scripts read the `data-konzilo-*` attributes, which a design leaves alone.

### The live preview

In the live preview alone, each block of a body has `data-konzilo-block`, its place among the body's blocks, and a click on it leads to the body field. A block within a directive's body, and a list's item, has its path below it, as `2.1`: a design that renders a component of its own keeps the marks on the blocks it is given, and a level of its own with no element, such as a tab, is found by the first block below it. In a component's tree, each block's element holds its mark as the property `dataKonziloBlock`, so a component that draws the tree's elements with their properties keeps the marks.

A component the site renders, a presentation of a post list among them, is given the mark of its own block too, as the prop `data-konzilo-block`, to place on its root: `<section class="…" data-konzilo-block={Astro.props['data-konzilo-block']}>`. The public site gives it none, and Astro writes no attribute without a value. A component that passes the props it does not take on to its root, the tree in `content` left out, places the mark so. Where a component places the mark on no element, the core puts it on the element the component renders at its top, or on each of those it renders there side by side, a script or a style aside. So nothing stands between a component and the one around it, and a design's child selectors and `:has(> …)` find in the preview what they find on the public site. A component that renders text at its top, no element, or its blocks with nothing around them has its mark on a wrapper at the top of a body, and none within another component's body, where the blocks it holds lead to it.

When a field asks the page to show a block, the page opens the `<details>` the block stands in, scrolls to it and marks it, and sends the event `konzilo-preview-show` from it, bubbling, so that a design's own tab, panel or answer can open to show it: its script listens on the document and opens what holds `event.target`. A design that draws each tab and each answer as a `<details>`, of an exclusive group where one opens at a time, needs no script for this. A click the page makes itself, to open such a tab, is no editor's, and leads nowhere.

| Class | On | State |
|---|---|---|
| `.kz-preview-part` | What holds the mark of a component at the top of a body that renders no element to hold it, with `display: contents` | |

A block the site refuses is drawn where it stands in the live preview, while the rest of the page follows the form, and the core marks it there (ADR 0032): a dashed red line round it, whole while the block selected in the field is that block or stands in it, and one small label that says how many refusals it holds. The block is drawn by the design as it last went through, with the core's layer over it, which blurs it; a block that never went through is an empty paragraph, as the core writes it for the preview alone, which the layer covers with a hatched stand-in 192 pixels high. The marked block is a component, the nearest one the refused block stands in, or, where it stands in none, the block at the top of the body.

A design draws none of this, and need not know of it. The layer is the core's own element, `<konzilo-preview-marks>`, on the root element, after the body, while the page has a block to mark, with its parts in a shadow tree that the site's styles do not reach, and it stands over the page by the block's mark, `data-konzilo-block`, where the block is drawn: no class, attribute or wrapper is put on a component, and the body's children are the page's own, so that a design's selectors find in the preview what they find on the public site, `body > :last-child` and `:nth-child()` among them. Only a rule for the root element's last child, or for every child of it, meets the layer. The one thing the core sets on an element a design styles is the least height of the paragraph that stands in for a block never drawn. A component that draws no element for a block it holds has the mark of that block on the nearest block around it that is drawn. No build of the site has the layer or what stands in: not the public site, and not a share link's.

The live preview draws a page again after each change under a view transition across documents, in a browser that has them, which the core asks for in a sheet of its own, `@view-transition { navigation: auto; }` (ADR 0067). A design's styles meet it in the preview alone: an element a design gives a `view-transition-name` moves from its place on the old page to its place on the new, its `::view-transition-*` rules apply, and a name two elements of one page share skips the transition, so that the page is drawn again as a reload draws it. A design that wants the page simply faded from old to new names nothing in the preview.

A post of a type without an address, an insert, has a page of the live preview's own, which the pane beside its form shows while it is edited: its body alone, through `Body.astro`, in a `<main>` with `bodyClass`, under the body styles every page loads, with the site's components for its directives, and nothing of the site's layout around it (ADR 0082). A design that wants an insert drawn as its template draws it keeps the insert's look in its body styles and components; what its template adds around the body, a band's background say, shows on the pages that place it.

In a tab of its own, the live preview puts its toolbar last in each page's body, as the element `konzilo-preview-toolbar`, fixed over the page wherever its reader drags it (ADR 0032). Its shadow tree holds all of it, so a design's styles reach none of it, and a design gives it nothing; a rule that matches the body's last child, or every child of the body, matches it in that tab alone.

### Images and galleries in a body

| Class | On | State |
|---|---|---|
| `.kz-gallery` | The `figure` of a gallery, holding a `figure` for each image and its own `figcaption` | |

An image is a `figure` with no class of its own, holding its `figcaption` if it has one.

Its `img` has a `srcset` of its versions, each no wider than its master, by their widths in `w`, and the `sizes` of its context, a gallery's for an image in a gallery and else a body's, from `images` or the core's; its `src` is its widest version, whose size its `width` and `height` give. A design that draws a context at another width gives its `sizes` the same breakpoints its CSS uses, so that the two never disagree, and its widths from its own measures, at about each width its sizes can come to at densities 1 and 2. The `srcset` holds the lightbox's widths too, which a browser loads only for the lightbox, but where the context crops the image ([ADR 0022](adr/0022-make-each-images-master-from-its-original-and-write-images-and-galleries-in-markdown.md)).

An image standing alone with a display width of its own, the widest it is meant to be drawn, such as a diagram saved at twice that size, has `width` and `height` at that width, by its master's proportions, where it is narrower than its widest version, and each of its `sizes` no wider, by `min()`: `(min-width: 46rem) min(46rem, 632px), min(100vw, 632px)`; its `srcset` and `src` are as any other's, so a dense screen draws it by its full pixels. A design draws a body's image at most its `width`, `max-width: 100%` and `height: auto`, and never `width: 100%`, which would stretch it; how a figure narrower than its column stands in it, and its caption with it, is the design's. An image in a gallery has no display width.

A context with an aspect ratio of its own has each image of another ratio cropped to it around the image's focal point, or its middle where it has none, every version holding the crop alone, with `width` and `height` in the crop's ratio, so a design draws such an image as it draws any other and gets the ratio it named; an image in that ratio already is not cropped ([`content-format.md`](../content-format.md#focal-point)). The editor shows a frame for each ratio the design names over each image whose focal point is placed, beside the sharing image's, 1.91:1, which it reads from the site's `astro.config.mjs`. Such an image on a page has the versions of its crop alone in its `srcset`, and its lightbox those of the whole image.

A template draws a hero's or a card's image, or any other from a master, in the widths and sizes of its context through `imageVersions()`, which takes the image as its field holds it, so that one cropped to the context's ratio is cropped around its focal point: `<Image src={entry.data.image.src} alt={entry.data.image.alt} {...imageVersions('card', entry.data.image)} />`, with `imageVersions` from `@konzilo/core/astro/images`.

### Tables in a body

| Class | On | State |
|---|---|---|
| `.kz-table` | The `div` each table of a body stands in, simple and structured alike, holding the `table` and nothing else | |
| `.kz-table-figure` | The `figure` a table with a note stands in, holding the table's box and, after it, the note, its `figcaption` | |

The box is the core's, written when a body is rendered, and no content file holds it ([ADR 0021](adr/0021-write-a-simple-table-as-a-pipe-table-and-a-structured-table-as-html.md)). A design sizes and scrolls the box, and leaves the table inside it its table layout: `.kz-table { overflow-x: auto }` lets a wide table scroll in its own box at a phone's width while the page does not, and a rule on `.kz-table > table` lets a narrow one fill its column. A table's caption is its title, the table's own, `.kz-table > table > caption`, inside the box with it, and stands above the table, where the browser puts it; a design keeps it there and gives it no other `caption-side`. A table's note, such as the source of its figures, is the `figcaption` of the figure its content file holds round the table, `.kz-table-figure > figcaption`, after the box, so that a wide table scrolls without it; a design draws it under its table, in a smaller type, as Konzilo does. The box is the block, or the figure where the table has a note: in the live preview its mark stands on the `div`, or on the `figure`, a component's tree holds it as the page does, and the Markdown alternate writes the table alone, and a note as a paragraph after it. In the body field the caption stands above its table as a paragraph of its own, which the site's rules for a `caption` style and no other rule: a `caption` named alone, or after `table` alone or `.kz-table > table`, such as `.body-text table caption`, reaches it, while one after a table named by more, such as `table.wide caption` or a table named inside `:is()`, does not, and nor does a rule on the class the field draws the line with, `kz-table-caption`, which is the field's own and no design's to style. The note stands under its table as a `figcaption` of its own, outside any figure, which the site's rules for `.kz-table-figure > figcaption`, for the `figcaption` of every `figure` and for every `figcaption` style. The core gives the box no `tabindex` and no role, since it cannot know whether a design makes it scroll, and a stop for the keyboard at every table that does not scroll would be one too many.

An aligned cell, `th` or `td`, of a simple or a structured table, has `data-align`, `start`, `center` or `end`, for a column its content file aligns to the left, in the centre or to the right, and no `style`, on the public site, in the live preview and in a component's tree alike ([ADR 0021](adr/0021-write-a-simple-table-as-a-pipe-table-and-a-structured-table-as-html.md)). A cell of a column not aligned has no `data-align`. A design aligns a cell by the attribute, with the logical values, `.kz-table td[data-align="end"] { text-align: end }`, so that on a page read from right to left a column aligned to the right stands on the left, and may give such a column a look of its own, such as tabular figures where it is aligned to the end. A design may count on the attribute, and on no inline style on a table's cell, which its own rules would have to outrank.

### Formulas in a body

| Class | On | State |
|---|---|---|
| `.kz-math` | The `div` each block formula of a body stands in, holding its `math` element, with `display="block"`, and nothing else | |

A formula is MathML, as Temml writes it, which the browser draws with no script, stylesheet or font of the core's: an inline formula is its `math` element in the text, and a block formula's stands in the core's box ([ADR 0075](adr/0075-write-a-formula-as-latex-and-show-it-as-temmls-static-mathml.md)). Inside a `math` element are Temml's own classes, `tml-*`, and the `style` attributes it writes, such as a colour a formula asks for, which a design may style as Temml's stylesheet does, or leave to the browser; the site's security policy allows each `style` it writes. The box is the core's, written when a body is rendered, and no content file holds it. A design sizes and scrolls the box, as a table's: `.kz-math { overflow-x: auto }` lets a wide formula scroll in its own box at a phone's width while the page does not. A design that wants a font for formulas sets it on `math`, such as a math font of its own, `font-family: "Latin Modern Math", math`. The box is the block: in the live preview its mark stands on the `div`, a component's tree holds the `div` as the page does, and the Markdown alternate writes the formula as its LaTeX. The core gives the box no `tabindex` and no role, as it gives a table's none.

### The rest of a body

The rest of a body is plain elements with no class of Konzilo's, as `content-format.md` shows each. Three come from the reader, with marks of their own:

| Element | Marked by |
|---|---|
| A footnote's mark | `sup > a[data-footnote-ref]` |
| The footnotes | `section[data-footnotes]`, its heading for screen readers `.sr-only` |
| A task list | `ul.contains-task-list > li.task-list-item > input[type=checkbox][disabled]` |
| A code block in a language | `pre > code.language-<language>` |

### A link to a document

A link in a body to a document of the document library leads to its address, `/documents/<slug>.<type>`, as a plain `a`, and is followed by a space and the document's type and size, which a visitor reads before opening it. The class is the one the Konzilo Design System's document row uses, so the design draws them alike.

| Class | On | State |
|---|---|---|
| `.kz-content-file` | The `span` right after a link to a document, holding its type and size, `PDF, 2.4 MB`: the type the core's word, the size in decimal units in the page's language's decimal mark, a no-break space before the unit | |

The words come from the document's facts file, `documents/<slug>.json` (`content-format.md`, *Documents*), as the page is rendered, so a corrected file's new size is drawn with no post rewritten, and no content file holds them. A link to a document whose facts file is not there has none. A component's body as a tree, `content`, holds them as well, a text of one space and the `span` after the link, so that a component that draws its items' text from the tree draws them as the body's text has them; a link at the very top of a container's tree, whose blocks' slots are named by their index there, has them only in its slot. The Markdown alternate, a feed's item and a template's `bodyTree(entry)` keep the plain link.

### The lightbox

The core's stylesheet makes it work, and it stands inside a body's wrapper, so a design's rules on `ul`, `li`, `figure`, `figcaption`, `img` or `button` must not reach into it. On a page an image stands in a button: `figure > button.kz-lightbox-open > img`. A closed dialog stands right after each single image's figure, and after a gallery as a whole, and counts as a sibling. Each image in it has the `srcset` it has on the page, or the whole image's where the page's is cropped to its context's ratio, and the lightbox's `sizes` from `images`, `100vw` by default.

| Class | On | State |
|---|---|---|
| `.kz-lightbox-open` | The button around an image on the page | `:focus-visible` |
| `.kz-modal` | The `dialog` all that is shown over a page stands in | `[open]`, `:modal` |
| `.kz-modal-close` | Its button to close | `:focus-visible` |
| `.kz-lightbox` | That dialog when it shows images | `[open]`, `::backdrop` |
| `.kz-lightbox-strip` | The `ul` that holds the images, one to an `li`, and snaps | `:focus-visible` |
| `.kz-lightbox-step` | Both arrow buttons | `:disabled`, at an end |
| `.kz-lightbox-previous`, `.kz-lightbox-next` | Each arrow button | |
| `.kz-lightbox-place` | The words saying which image of how many | |

### Embeds

| Class | On | State |
|---|---|---|
| `.kz-embed` | The panel, a `figure` with `data-embed="<service>"` | Once allowed it holds the player, and after it its link, `.kz-embed-printed-address`, for paper alone (*Printing*, below) |
| `.kz-embed-no-script` | The sentence shown where the script has not run | |
| `.kz-embed-question` | The question asked before consent | |
| `.kz-embed-storage` | What the service may store, where its facts list any, and who receives data about the visit | |
| `.kz-embed-allow` | The button that allows the service | |

### Forms

| Class | On | State |
|---|---|---|
| `.kz-form` | The `form` | `[aria-busy=true]` while it sends |
| `.kz-form-preview` | A note in a preview, where nothing is sent | |
| `.kz-form-fields` | What holds the fields | `[hidden]` once sent |
| `.kz-form-field`, `.kz-form-<kind>` | A field, by its kind, one of `text`, `email`, `tel`, `textarea`, `select`, `radio`, `checkbox`, `checkboxes` and `acceptance`. A control with a problem has `[aria-invalid=true]` | |
| `.kz-form-required` | The mark of a required field | |
| `.kz-form-choice` | One of a field's choices | |
| `.kz-form-help` | A field's help | |
| `.kz-form-problem` | What is wrong with a field | `[hidden]` until then |
| `.kz-form-outcome`, `.kz-form-<outcome>` | What came of sending, by the outcome, one of `sent`, `invalid`, `too-many`, `refused` and `unavailable` | `[hidden]` until then where the script runs, `:target` where it does not |
| `.kz-form-send` | The button, its text the form's own, an editor's where the form allows one, or the site's word for sending; a design that sizes it leaves room for a longer text | |
| `.kz-form-trap` | The field only a robot fills in, which must stay out of sight | |

A field's label is in its `label`, or a group's of choices in its `legend`, before the mark of a required field. A link the label holds, such as an acceptance line's to its policy, is a plain `a` inside it, with no class and no `target`, and one to a path on the site leads below the site's base, as a body's links do, so a design reaches it as `.kz-form-field label a` or `.kz-form-field legend a`. A choice's own label holds none.

### Consent

`ConsentBanner.astro` goes once on a page, and `ConsentControls.astro` in its footer. `links={false}` leaves the policy links out of the controls and `buttons={false}` the buttons, so that each can stand in its own place, and `objection` adds the right to object to counting without storage, as the dialog has it, where the site counts so, for a template such as the privacy policy's to place. An editor places the same in a post's body by `::consent-objection` (`content-format.md`, *The right to object*), which the core draws as `<ConsentControls links={false} buttons={false} objection />` draws it, so a design styles both alike, and which draws nothing where the site does not count so; a site gives no component of its own for it. The banner stays hidden on the privacy policy and the cookie policy, and the footer controls work there. Where an item stored on the page's own host is named, the element marked `data-konzilo-consent-host` holds the host, which the script writes from the page's address. Each component, `CookieDeclaration.astro` too, is a thin wrapper around a pure function of `src/consent/markup.js`, `consentMarkup()`, `consentControlsMarkup()` and `cookieDeclarationMarkup()`, which give the same markup outside Astro.

| Class | On | State |
|---|---|---|
| `.kz-consent` | What holds the banner and the dialog | |
| `.kz-consent-banner` | The banner | `[hidden]` |
| `.kz-consent-notice` | The notice in the banner's place, `[role=status]`, that consent is withdrawn and the page reloads | `[hidden]` until then |
| `.kz-consent-text` | Its text | |
| `.kz-consent-title` | A title | |
| `.kz-consent-buttons` | A row of buttons | |
| `.kz-consent-choice` | Accept and reject | |
| `.kz-consent-secondary` | Any other button | `[hidden]` until the script shows it |
| `.kz-consent-close` | The dialog's button to close | |
| `.kz-consent-dialog` | The `dialog` | `[open]` |
| `.kz-consent-head` | Its head | |
| `.kz-consent-introduction` | Its introduction | |
| `.kz-consent-category` | A category | |
| `.kz-consent-category-name` | Its name | |
| `.kz-consent-description` | Its description | |
| `.kz-consent-count` | How many services it has | |
| `.kz-consent-always` | The words in place of a switch, on a service that is always on | |
| `.kz-consent-row` | A row with a name and a switch | |
| `.kz-consent-switch` | The switch, `input[type=checkbox][role=switch]`, on a category or a service | `:checked`, and `:disabled` on a category that is always on |
| `.kz-consent-services` | The services of a category | |
| `.kz-consent-service` | A service | |
| `.kz-consent-service-name` | Its name | |
| `.kz-consent-facts` | The facts about it | |
| `.kz-consent-objection` | The right to object, `[data-konzilo-consent-objection]`, where the site counts visits without storage before consent: below the statistics category's services, in the cookie declaration, and in the controls, a template's or where a body places it | `[hidden]` while the visitor allows statistics, and until the script shows it |
| `.kz-consent-objection-text` | Its explanation, a paragraph whose link is the words of its text in square brackets | |
| `.kz-consent-objection-objected` | The paragraph shown once the visitor objects, `[data-konzilo-consent-objected]`, with the link that takes the objection back | `[hidden]` until then |
| `.kz-consent-objection-link` | Either link, inline in its sentence: `a[data-konzilo-consent-action=objection]`, which opens the confirmation, and `a[data-konzilo-consent-action=resume]` | `:not([href])`, plain text, on the first once the visitor objects |
| `.kz-consent-confirmation` | The `dialog`, `#konzilo-consent-objection`, that asks the visitor to confirm the objection, with confirm and cancel alike, `.kz-consent-choice` | `[open]` |
| `.kz-consent-policies` | The links to the policies | |
| `.kz-consent-controls` | What `ConsentControls.astro` writes, and what a body's `::consent-objection` writes | |

A link to the privacy policy or the cookie policy is marked `data-konzilo-consent-policy`, `privacy-policy` or `cookie-policy`.

### The consent on a page Konzilo does not build

A site's consent can stand on pages of another system below the same domain, so that one choice holds on both (ADR 0049).

**A page that loads the site's consent script** counts on exactly this:

- The script is at `/_konzilo/consent/<language>.js` on the site's own host, such as `https://www.example.com/_konzilo/consent/en.js`: the language's prefix on a site in several, else its language subtag. The page loads it with `<script src="…" defer>`. Its default stylesheet is beside it, `/_konzilo/consent/consent.css`, which the page may load or replace with its own on the classes above. Both are served with a cache lifetime of five minutes.
- The page's own footer buttons, `<button type="button" data-konzilo-consent-action="change" hidden>` and `data-konzilo-consent-action="withdraw"`, which the script shows.
- An element marked `data-konzilo-consent-declaration` where the cookie declaration goes. Its own content, such as a link to the site's cookie policy, stays where the script does not run, and the declaration takes its place where it does, without a consent ID, since such a page sends no records.
- `<meta name="konzilo-consent" content="legal-page">` in the head of the privacy policy and the cookie policy, where the banner then stays hidden.
- Optionally, the page's own privacy policy and cookie policy, in its head: `<link rel="privacy-policy" href="…">`, the link type registered for a privacy policy ([RFC 6903](https://www.rfc-editor.org/rfc/rfc6903#section-4), in [IANA's registry of link relations](https://www.iana.org/assignments/link-relations/)), and `<link rel="cookie-policy" href="…">`, which no registry has, so it mirrors the other; a validator may call it unregistered. Each may have a `title`. Every link of the consent to that policy, in the banner, the placeholders and the declaration, then leads to the page's own, by its `title` where it has one; without them, the script links to the site's own policies, at the addresses and by the titles it was made with. A link that is not absolute is read against the page's address.
- Optionally, where the site counts visits without storage before consent, the right to object, such as in the page's privacy policy: an empty `<div data-konzilo-consent-objection hidden></div>`, which the script fills as the dialog has it and shows while the visitor does not allow statistics.
- Each embed in the markup of ADR 0024, `<figure class="kz-embed" data-embed="<service>">` holding a link to the content and its player in a `<template>`, which the script makes a placeholder until the visitor allows the service, as on a page of the site.
- The script adds the banner, the notice, the dialogs and the placeholders' templates to the end of the body. It loads nothing else and runs no inline code. Where the site does not answer, the page shows no banner and loads nothing optional.

**The consent signal**, on a page of the site and on such a page alike, is `window.konziloConsent`, there as soon as the deferred script has run, so that a later deferred script reads the stored choice at once: `category(id)` and `service(id)`, whether the visitor allows a category or a service by its id in the registry; `choice()`, the choice that holds, `{ time, revision, categories, services }` with `id` where records are sent, or null; `objected()`, whether the visitor objects to being counted without storage; and `allow(service)`, which allows one service more. The event `konzilo:consent` on `document` comes at every change, of the choice and of the objection, its `detail` `{ choice, how, objected }`, `how` `objection` where the objection changed, `choice` null where none holds.

**Matomo on such a page** is the page's own snippet, in a deferred script after the consent script, and asks for the registry's service of it, `matomo` where the site loads Matomo itself, else the id of the service declared for it:

- Without the departure `statisticsWithoutStorageBeforeConsent`, it loads Matomo only once `konziloConsent.service('matomo')` is true: at once where it is, else at the first `konzilo:consent` that makes it so.
- With it, it counts as a web server's log would until the visitor allows statistics. It queues `requireCookieConsent` before its own snippet's calls, and `setCustomRequestProcessing` with a function that puts each request's `h`, `m` and `s`, the time of day, in the site's time zone, from the clock and `Intl.DateTimeFormat` with that `timeZone`, never the device's own; then `setCookieConsentGiven` and `enableBrowserFeatureDetection` where `konziloConsent.service('matomo')` is true, on every page view, and at each `konzilo:consent` that makes it so, after which the function leaves the time as it is; else `disableBrowserFeatureDetection` and `disablePerformanceTracking`. At a `konzilo:consent` that makes it false it queues `forgetCookieConsentGiven` and `disableBrowserFeatureDetection`. With `privacySignals` `stop` it loads nothing for a browser whose `navigator.globalPrivacyControl` is true or whose `navigator.doNotTrack` or `window.doNotTrack` is `1`.
- With it, too, the visitor may object. Where `konziloConsent.objected()` is true it loads nothing; at a `konzilo:consent` that makes it true it queues `requireConsent`, which holds back every later request and sets no cookie, unlike `forgetConsentGiven` and `optUserOut`, which do. After one that allows its service again, it queues `setConsentGiven`; one that takes the objection back alone counts from the next page view.
- Where the consent script did not run, `window.konziloConsent` is not there, and the snippet counts without storage, or loads nothing without the departure.

**A site that renders the consent itself**, built by other means, copies `src/consent/` from a commit of the core, and the catalogues of `src/catalogues/` beside it, or imports both from the package, `@konzilo/core/consent/…` and `@konzilo/core/catalogues/<language>.json`; the folder imports nothing outside itself. Each markup function takes `{ registry, texts, legalPages, language, catalogues, host, locales }`: the registry in the format of `content-format.md` ("The service registry"), each stored item with its `domain`; the consent texts in the registry's shape, `{ banner, dialog, footer, notice, placeholder, objection }`, with `categories` where the page's names differ, the banner's `text` written from the facts of the services that ask for consent, in the core's words, where they leave it out, and the core's defaults for `objection` where they leave it out, whose `text` and `objected` mark their link by its words in square brackets, `… you have the right to [object].`, the first such words being the link, a text without them taking the link after it in the core's own words; `{ privacyPolicy, cookiePolicy }`, each `{ title, href }` or null; the page's language tag; the core's catalogues by language, `{ en, sv }`, as `src/catalogues/<language>.json` holds them, whose `site.consent.…` texts are the core's own words in the page's language, British English's for a language without a catalogue; its host, or null where the client names it from the page's address; and, optionally, the locale dates, times, numbers and countries are formatted in by the language of the core's words, `{ en, sv }`, `en-GB` and `sv-SE` by default and the language itself for another catalogue, which the build and the browser then both use.

| Module | Exports |
|---|---|
| `markup.js` | `consentMarkup(input, { legalPage })`, `consentControlsMarkup(input, { links, buttons, objection })`, `cookieDeclarationMarkup(input, { level, records })`, each an HTML string; `consentView()`, `declarationView()` and `escape()` |
| `client.js` | `startConsent({ name, months, domain, records, legalPage, statistics, matomo })`, each part on its own too: `consentClient()`, `matomoTracker()`, `cookieDeclaration()`, `embedPanels()`, `datawrapperHeights()`, `placeConsent()` |
| `script.js` | `consentScript(input, { domain, records, statistics, matomo })`, the consent script's source as a string, which a build writes at `consentScriptPath(language)` |
| `registry.js` | `registryRevision({ categories, services, departures })`, `consentScriptPath()`, `CONSENT_SCRIPTS`, `CONSENT_STYLESHEET`, `CONSENT_SCRIPT_LIFETIME`, `CONSENT_STORAGE` and the format's lists, in Node |
| `words.js`, `consent.css` | The core's words, with `LOCALES` and `formatLocale()`, and the default stylesheet |

The client's options: `domain`, the domain the choice is kept on in the cookie `konzilo-consent` for every site below it, or null for the origin's local storage; `records`, the endpoint for consent records, or null, where none is sent and no consent ID is made or shown; `legalPage`, true on the privacy policy or the cookie policy; `statistics`, `{ withoutStorage, privacySignals }`, the departure's; and `matomo`, `{ service, script, endpoint, site, cookieDomain, timeZone }`, for Matomo's own tracker, or none, `timeZone` the site's by its IANA name, UTC where it is left out. Sites that share the choice must show the same consent revision, which one registry serving them all gives.

**The stored item**, in local storage or in the cookie, is JSON: the choice, `{ id, time, revision, categories, services }`, `id` only where records are sent, with `objection` beside it, the time the visitor objected, where they object; or `{ objection }` alone, before any choice. A choice and an objection each hold 12 months from their own time, and the cookie lasts until the later. A kept value without `objection` is a choice as before.

The default stylesheet reads these custom properties, each with a default: `--kz-consent-font`, `--kz-consent-text`, `--kz-consent-muted`, `--kz-consent-accent`, `--kz-consent-rule`, `--kz-consent-background`, `--kz-consent-on-accent`, `--kz-consent-focus`, `--kz-consent-space`, `--kz-consent-radius` and `--kz-consent-target`.

### The cookie declaration

| Class | On | State |
|---|---|---|
| `.kz-declaration` | What holds it | |
| `.kz-declaration-consent` | The visitor's consent | |
| `.kz-declaration-no-script` | Where the script has not run | |
| `.kz-declaration-none` | Where no choice is made | `[hidden]` |
| `.kz-declaration-choice` | The choice made | `[hidden]` |
| `.kz-declaration-services` | The services | |
| `.kz-declaration-revised` | When it was last revised | |
| `.kz-declaration-category` | A category | |
| `.kz-declaration-service` | A service | |
| `.kz-declaration-departures` | What the site does without consent: its departures from the rules on consent | |

### Search

| Class | On | State |
|---|---|---|
| `.kz-search-box` | The box in a page's head | |
| `.kz-search` | The search page's own part | |
| `.kz-search-preview` | A note in a preview | |
| `.kz-search-status` | What is happening | |
| `.kz-search-message` | What it has to say | |
| `.kz-search-results` | The results | |
| `.kz-search-result` | One of them | |
| `.kz-search-about` | What it is | |
| `.kz-search-type` | Its type | |
| `.kz-search-snippet` | What it says | |
| `.kz-search-pages` | Its pages | |

The search page narrows by a type and by terms, as a list's filter sends them: `type`, and each taxonomy by its name, `category`, `topics`, `authors` or a site's own, with each of its terms by its slug, `?type=article&topics=rivers&topics=lakes`. What it narrows by has no class or element of its own: the form holds it in hidden fields, the links to its pages in their addresses, and `.kz-search-status` says it in words, "3 results for ‘lantern’ in Rivers or Lakes and in News", whose texts a site may give its own of as the others' ([ADR 0053](adr/0053-search-with-typesense-indexed-from-the-published-files.md)). A search within a term finds the posts filed under it and under the terms below it, as the term's page lists them.

A template that leads to the search page itself, beside the search box, reaches it through `searchPage(Astro.url)` from `@konzilo/core/astro/search`: `{ address, locale, languageTag, language }`, the search page's address and language in the page's language, after that language's prefix on a site in several languages, where `language` is the locale whose documents it searches and is null on a site in one; or null on a site without search. Unlike the other addresses this document hands a template, `address` is a path from the site's root, not from its base, so a link adds the base, as the search box does, and leads to the search page on a preview too, which is built below a base of its own. A template never reads `search.address` from the site description, which is an object once a site gives it by locale, so that a template follows the core's rule for the address when that rule changes: ``{page && <a href={`${import.meta.env.BASE_URL}${page.address.slice(1)}`}>Search</a>}``, with `const page = searchPage(Astro.url)`.

### The pager

| Class | On | State |
|---|---|---|
| `.kz-pager` | The `nav` | |
| `.kz-pager-previous`, `.kz-pager-next` | An `li` | |
| `.kz-pager-gap` | The gap between pages | |

The current page is a link with `[aria-current=page]`, in an `li` with no class.

The core's own rule hides `.kz-pager` on paper, whoever drew it (*Printing*, below).

### Printing

Each page a build writes, and each the dev server answers, the live preview's among them, holds what paper needs and the screen does not ([ADR 0085](adr/0085-give-a-printed-pages-links-as-numbered-notes-and-say-which-page-of-a-list-it-holds.md)). Its main content is found as its Markdown alternate finds it: the one `<main>`, or the one element marked `data-konzilo-main`. A page with neither, or with two, gets no notes and no line, but the core's rule all the same where it holds a pager or an embed.

Each link of the main content to another page, another site or a file gets a number right after it, and a list of the whole addresses, a number each, closes the main content, after a body's footnotes. One address has one number however often it is linked, in the order it first appears, and one of the site's own is written on the public host. No number for a link in a `nav`, a `dialog`, a `template`, the consent objection, a figure's whole image or a part marked `data-konzilo-beside`, such as the posts to read next, nor in the pager, nor in an inline SVG or MathML; for a link to a place on the same page, such as a footnote's mark and its way back, its path compared without a trailing `index.html` and slash; for a `mailto:` or `tel:` link; or for one whose words are its address, compared once both are resolved, words that start with `/`, `./` or `../` resolved from the page's address, as an embed's are. A page with no link that takes one has no list. A site turns the notes off with `linkNotes: false`.

After each `.kz-pager` in the main content, whoever drew it, `Pager.astro` or a presentation's own markup from `pager`, comes the printed line: which page of how many is printed, and the whole address of the list's first page, in the page's language. A pager is found by its class alone, at any depth, in a `nav` too. It says its page by the element marked `aria-current="page"`, its count by its highest number and its first page by the link numbered 1, or, on the first page, the page's own address. So a presentation's own pager keeps what `pager` gives it:

- `.kz-pager` on its outermost element, which the line follows;
- each page's element, the current page's a link or not, holds its number alone as its text, `2`, and its accessible name, `Page 2`, goes in `aria-label`, not in words inside it, such as a visually hidden `span`;
- the first and the last page always shown, with the link to the first on every page but the first.

A pager that does not say its page, or its first page, has no line, and nor does a list with one page, or without pages.

| Class | On | State |
|---|---|---|
| `.kz-link-note` | The `span` right after the link's `a`, outside it and with no space before it, holding its number, `[1]` | |
| `.kz-link-notes` | The `div` of the list of addresses, last in the main content, holding its heading, then its items in the numbers' order | |
| `.kz-link-notes-heading` | Its heading, a `p`, in the page's language | |
| `.kz-link-notes-item` | One address, a `p` holding its number's `span`, one space and the whole address as text, not a link, with no break written into it, so a long one needs `overflow-wrap: anywhere` to stay within the sheet | |
| `.kz-link-notes-number` | Its number, `[1]`, a `span`, the item's first child | |
| `.kz-printed-page` | The paged list's printed line, a `p` right after the element with `.kz-pager`, its words and the address as text | |
| `.kz-embed-printed-address` | An embed's link, the panel's `a` with its address as its words, which the consent's script keeps right after the player once the service is allowed | |

Each carries `data-konzilo-print`, but for the list's heading, items and numbers inside it, and the Markdown alternate and `llms-full.txt` leave out whatever carries it. The core's own rule hides the numbers, the list, the line and an embed's kept address on screen, and so from assistive technology, and the pager on paper, so a site without a design's styles shows none of them on screen and prints no pager. It is a `<style>` at the end of the head of each page that holds a link's note, a `.kz-pager` or an embed's panel, anywhere on the page, or, where the page's source has no `<head>`, right before the first of them. A page Konzilo does not build hides an embed's kept address with the consent's stylesheet, `consent.css`, or one of its own. How they look on paper is the design's: without its styles they print in the page's text.

A `pre` in a body scrolls on screen, and on paper a line longer than its box goes on in the next line, by the design's stylesheet. A site that gives `pre` a `white-space` or an `overflow` of its own gives it one for paper too.

### Breadcrumbs

They have no class of their own: `nav[aria-label] > ol > li`, the last with `[aria-current=page]`. A design can style them through its own wrapper, or use its own component with `breadcrumbs()`. The first level is the start page, named by the name in breadcrumbs of the page an Admin chose for it where it has one, and the start page has none. Every other level is named by its post's name in breadcrumbs, else by the label of the menu entry that leads to it, else by its title, so a level's text may be a menu's word rather than the heading its page shows.

Whether they end with the page itself is the type's setting, in the group `breadcrumbs`, on by default for a hierarchical type, such as a page, and off for any other, such as an article; a post whose name in breadcrumbs is filled in ends them whatever its type. Ending above the page, `Breadcrumbs` ends at the level above it, each level a link, and shows nothing for a page right under the start page. `breadcrumbs()` still gives the page's own level, last, with `hidden: true`, so that a design whose narrow form counts on that level can keep it in its markup and hide it, and the structured data always holds it. So by default a page at the root, such as a cookie policy, shows the start page and itself, and an article ends above itself.
