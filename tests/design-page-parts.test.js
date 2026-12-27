// The page parts a site's templates place (src/design/render/parts.js): the title band and a term's opening, a body as
// bands, an article's opening, body and recommended reading, each drawn from what a template has in hand.
import test from 'node:test';
import assert from 'node:assert/strict';
import { bodyHtml, renderBody, testDesign } from './lib/design.js';
import { render } from './lib/astro-component.js';
import { designPage, pageContext } from '../src/design/render/context.js';
import { actionsList, articleBody, articleOpening, looseSection, metaLineHtml, pageBody, recommendedReading, section, smallPrint, termOpening, titleBand, valueList } from '../src/design/render/parts.js';
import { iconHtml } from '../src/design/directives/icons.js';
import { tableRunsScript, withTableRuns } from '../src/design/render/table-runs.js';

const md = String.raw;
const LEVELS = [{ name: 'Home', href: '/' }, { name: 'Guides', href: '/guides/' }, { name: 'Planning a garden', href: '/guides/planning/', hidden: true }];
// A page's context, with the design's settings and the site's words a test gives.
const context = ({ design, ...options } = {}) => pageContext({ title: 'Planning a garden', breadcrumbs: LEVELS, warn: () => {}, ...options, design: testDesign(design) });
const tight = (html) => html.replace(/>\s+</g, '><').trim();
const house = iconHtml('house', 'kz-breadcrumbs-house').replace(/>\s+</g, '><');
const BREADCRUMBS_HTML = `<nav class="kz-breadcrumbs" aria-label="Breadcrumbs" data-konzilo-type="small" data-konzilo-separator="slash" data-konzilo-home="word" data-konzilo-current="true" data-konzilo-narrow="whole"><ol role="list"><li><a href="/">${house}<span class="kz-breadcrumbs-label">Home</span></a></li><li><span class="kz-breadcrumbs-separator" aria-hidden="true"></span><a href="/guides/"><span class="kz-breadcrumbs-label">Guides</span></a></li><li><span class="kz-breadcrumbs-separator" aria-hidden="true"></span><span aria-current="page">Planning a garden</span></li></ol></nav>`;
// A body as the core's Body draws it, with Konzilo's components.
const drawn = (markdown, ctx = context()) => renderBody(bodyHtml(markdown), ctx);

test('the title band is a section\'s head of its own: the breadcrumbs, an eyebrow, the page\'s title as its H1 and a deck', () => {
  assert.equal(tight(titleBand(context())), `<section class="kz-band kz-section"><div class="kz-band-content"><header class="kz-section-head">${BREADCRUMBS_HTML}<hgroup class="kz-heading-group"><h1 class="kz-heading-group-heading" data-konzilo-type="heading-1">Planning a garden</h1></hgroup></header></div></section>`);
  const own = titleBand(context(), { title: 'Search', eyebrow: 'Find', deck: 'Words across the whole site, its articles, its pages and its people, all in one place.', surface: 'tint', breadcrumbs: false });
  assert.equal(own, '<section class="kz-band kz-section" data-konzilo-surface="tint"><div class="kz-band-content"><header class="kz-section-head"><hgroup class="kz-heading-group"><p class="kz-heading-group-eyebrow" data-konzilo-type="label">Find</p><h1 class="kz-heading-group-heading" data-konzilo-type="heading-1">Search</h1><p class="kz-heading-group-deck" data-konzilo-type="lead" data-konzilo-deck="long">Words across the whole site, its articles, its pages and its people, all in one place.</p></hgroup></header></div></section>');
  assert.doesNotMatch(titleBand(context(), { deck: 'Short.' }), /data-konzilo-deck/);
  assert.throws(() => titleBand(context({ title: undefined })), /designPage\(Astro, \{ title \}\)/);
});

test('a term\'s opening names its taxonomy over its name and takes its description as the deck', () => {
  const term = { id: 'guides', collection: 'categories', data: { name: 'Guides', description: 'How to plan, plant and keep a garden.' } };
  assert.match(termOpening(context(), { term, surface: 'tint' }), /^<section class="kz-band kz-section" data-konzilo-surface="tint">.*<p class="kz-heading-group-eyebrow" data-konzilo-type="label">Category<\/p><h1 class="kz-heading-group-heading" data-konzilo-type="heading-1">Guides<\/h1><p class="kz-heading-group-deck" data-konzilo-type="lead">How to plan, plant and keep a garden\.<\/p>/s);
  assert.match(termOpening(context({ language: 'sv-SE' }), { term: { ...term, collection: 'topics' } }), /data-konzilo-type="label">Ämne</);
  assert.match(termOpening(context(), { term: { ...term, collection: 'regions' } }), /data-konzilo-type="label">Regions</);
  assert.match(termOpening(context(), { term, taxonomy: 'authors', eyebrow: 'Writer' }), /data-konzilo-type="label">Writer</);
});

// An author as the core hands a term's page it, with a portrait: its master as Astro's image import gives it.
const ADA = { id: 'ada-lind', collection: 'authors', data: { name: 'Ada Lind', description: 'Keeps the harbour\'s history.', image: { src: { src: '/_astro/ada.webp', width: 800, height: 1200, format: 'webp' }, alt: 'Ada Lind on the quay', focalPoint: { x: 0.5, y: 0.3 } } } };

test('a term\'s opening draws its image as a round portrait over its eyebrow, with its alt text, cropped round its focal point', () => {
  const portrait = { src: '/_astro/ada-192.webp', srcset: '/_astro/ada-96.webp 96w, /_astro/ada-192.webp 192w', sizes: '6rem', width: 192, height: 288, alt: 'Ada Lind on the quay', loading: 'eager', decoding: 'async', 'data-konzilo-focal-y': '30' };
  assert.equal(tight(termOpening(context(), { term: ADA, portrait })), `<section class="kz-band kz-section"><div class="kz-band-content"><header class="kz-section-head">${BREADCRUMBS_HTML}<img class="kz-portrait" data-konzilo-portrait="term" src="/_astro/ada-192.webp" srcset="/_astro/ada-96.webp 96w, /_astro/ada-192.webp 192w" sizes="6rem" width="192" height="288" alt="Ada Lind on the quay" loading="eager" decoding="async" data-konzilo-focal-y="30"><hgroup class="kz-heading-group"><p class="kz-heading-group-eyebrow" data-konzilo-type="label">Author</p><h1 class="kz-heading-group-heading" data-konzilo-type="heading-1">Ada Lind</h1><p class="kz-heading-group-deck" data-konzilo-type="lead">Keeps the harbour's history.</p></hgroup></header></div></section>`);
  // Not made by getImage(), as a template that calls the part itself: the master's address, its alt text and its focal point.
  assert.match(termOpening(context(), { term: ADA }), /<img class="kz-portrait" data-konzilo-portrait="term" src="\/_astro\/ada\.webp" alt="Ada Lind on the quay" loading="eager" decoding="async" data-konzilo-focal-y="30"><hgroup/);
  // A term of any taxonomy with an image is drawn the same; one without draws its heading alone, with no empty frame.
  assert.match(termOpening(context(), { term: { ...ADA, collection: 'regions' } }), /<img class="kz-portrait" data-konzilo-portrait="term"/);
  const plain = { ...ADA, data: { name: 'Ben Holm' } };
  assert.equal(termOpening(context(), { term: plain }), titleBand(context(), { title: 'Ben Holm', eyebrow: 'Author' }));
});

test('a body\'s loose blocks stand in a section of their own, read by the six rules\' groups, and its bands as they are', () => {
  const ctx = context();
  const body = drawn(md`![A shed](/media/shed.webp)

::eyebrow[Tools]

## Everything in one shed

The tools, the seeds and the soil, delivered at once to your door, every spring and every autumn.

:::list{type="actions"}

- **[See what is in it](/plans/)**

:::

Each shed holds what a garden needs.

::eyebrow[Later]

### A later heading

:::section{surface="raised"}

## A band of its own

Words.

:::

Loose again.`, ctx);
  const html = tight(pageBody(body, ctx, { title: false }));
  const [first, second, third] = html.split('</section><section').map((piece, at, all) => (at > 0 ? '<section' : '') + piece + (at < all.length - 1 ? '</section>' : ''));
  assert.equal(first, [
    '<section class="kz-band kz-section"><div class="kz-band-content">',
    '<div class="kz-section-media"><img class="kz-section-picture" src="/media/shed.webp" alt="A shed"></div>',
    '<header class="kz-section-head"><hgroup class="kz-heading-group"><p class="kz-heading-group-eyebrow" data-konzilo-type="label">Tools</p><h2 class="kz-heading-group-heading" id="everything-in-one-shed" data-konzilo-type="heading-2">Everything in one shed</h2><p class="kz-heading-group-deck" data-konzilo-type="lead" data-konzilo-deck="long">The tools, the seeds and the soil, delivered at once to your door, every spring and every autumn.</p></hgroup><ul class="kz-actions" role="list"><li><a class="kz-action" href="/plans/" data-konzilo-main-action>See what is in it</a></li></ul></header>',
    '<div class="kz-section-body kz-body-text"><p>Each shed holds what a garden needs.</p><hgroup class="kz-heading-group"><p class="kz-heading-group-eyebrow" data-konzilo-type="label">Later</p><h3 class="kz-heading-group-heading" id="a-later-heading">A later heading</h3></hgroup></div>',
    '</div></section>',
  ].join(''));
  assert.match(second, /^<section class="kz-band kz-section" data-konzilo-surface="raised">/);
  assert.equal(third, '<section class="kz-band kz-section"><div class="kz-band-content"><div class="kz-section-body kz-body-text"><p>Loose again.</p></div></div></section>');
  // A run of paragraphs only, the head beside them as rule 5 reads it.
  assert.equal(tight(looseSection('<h2 id="a">A</h2>\n<p>One.</p>\n<p>Two.</p>')), '<section class="kz-band kz-section"><div class="kz-band-content"><header class="kz-section-head"><hgroup class="kz-heading-group"><h2 class="kz-heading-group-heading" id="a" data-konzilo-type="heading-2">A</h2></hgroup></header><div class="kz-section-body kz-body-text"><p>One.</p><p>Two.</p></div></div></section>');
});

test('a loose run that begins with a captioned photo keeps the caption under it, as a :::section does', () => {
  // As the core draws it on a page: the image in the lightbox's button, the caption after it, and the dialog after the figure.
  const core = '<figure data-konzilo-block="0"><button class="kz-lightbox-open" type="button" aria-label="Open"><img src="/media/shed.webp" alt="A shed"></button><figcaption>The shed in <em>May</em>.</figcaption></figure><dialog class="kz-modal kz-lightbox" id="kz-modal-1"><ul class="kz-lightbox-strip"><li><figure><img src="/media/shed.webp" alt="A shed"><figcaption>The shed in <em>May</em>.</figcaption></figure></li></ul></dialog>\n<h2 id="a">A</h2>\n<p>One.</p>';
  assert.equal(tight(looseSection(core)), [
    '<section class="kz-band kz-section"><div class="kz-band-content">',
    '<div class="kz-section-media"><figure class="kz-section-figure"><img class="kz-section-picture" src="/media/shed.webp" alt="A shed" data-konzilo-block="0"><figcaption class="kz-section-caption" data-konzilo-type="small">The shed in <em>May</em>.</figcaption></figure></div>',
    '<header class="kz-section-head"><hgroup class="kz-heading-group"><h2 class="kz-heading-group-heading" id="a" data-konzilo-type="heading-2">A</h2></hgroup></header>',
    '<div class="kz-section-body kz-body-text"><p>One.</p></div>',
    '</div></section>',
  ].join(''));
  // The same media as the same blocks in a :::section.
  const markdown = md`![A shed](/media/shed.webp)\
The shed in *May*.

## A

One.`;
  const media = (html) => html.match(/<div class="kz-section-media">.*?<\/div>/s)[0];
  assert.equal(media(tight(pageBody(drawn(markdown), context(), { title: false }))), media(tight(drawn(`:::section\n\n${markdown}\n\n:::`))));
});

test('a body that opens with no hero has the title band first, and one that opens with a hero has none', () => {
  const ctx = context();
  assert.match(tight(pageBody(drawn('Words.'), ctx)), new RegExp(`^<section class="kz-band kz-section"><div class="kz-band-content"><header class="kz-section-head">.*<h1 class="kz-heading-group-heading" data-konzilo-type="heading-1">Planning a garden</h1></hgroup></header></div></section><section class="kz-band kz-section"><div class="kz-band-content"><div class="kz-section-body kz-body-text"><p>Words.</p>`, 's'));
  const hero = pageBody(drawn(md`:::hero

Words.

:::`, ctx), ctx);
  assert.match(hero, /^<section class="kz-band kz-hero"/);
  assert.equal((hero.match(/<h1/g) ?? []).length, 1);
  assert.equal(tight(pageBody('', ctx)), tight(titleBand(ctx)), 'an empty body has its title alone');
  // In the live preview, the blocks keep their marks inside the section around them.
  const preview = pageBody(renderBody(bodyHtml('Words.\n\n![A shed](/media/shed.webp)', { preview: true }), ctx), ctx, { title: false });
  assert.match(preview, /<p data-konzilo-block="0">Words\.<\/p>/);
  assert.match(preview, /<figure data-konzilo-block="1">/);
});

test('where the design puts the H1 under the hero, the band after it holds the H1 and the breadcrumbs, or a title band does', () => {
  const ctx = context({ design: { hero: { h1: 'below', picture: 'none' } } });
  const html = tight(pageBody(drawn(md`::::hero

::breadcrumbs

::eyebrow[A guide]

Start small.

::::

:::section

## Our plans

Words.

:::`, ctx), ctx));
  assert.match(html, /^<section class="kz-band kz-hero"[^>]*><div class="kz-band-content kz-hero-content"><div class="kz-hero-text"><div class="kz-heading-group"><p class="kz-heading-group-eyebrow" data-konzilo-type="label">A guide<\/p><p class="kz-heading-group-heading"/);
  assert.doesNotMatch(html.slice(0, html.indexOf('</section>')), /kz-breadcrumbs/, 'the breadcrumbs leave the hero');
  assert.match(html, new RegExp(`<header class="kz-section-head">${BREADCRUMBS_HTML.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}<hgroup class="kz-heading-group"><h1 class="kz-heading-group-heading" data-konzilo-type="heading-1" id="our-plans">Our plans</h1></hgroup></header>`));
  assert.equal((html.match(/<h1/g) ?? []).length, 1);
  // With no heading after the hero, a title band stands between them.
  const bare = tight(pageBody(drawn(md`::::hero

Start small.

::::

Words.`, ctx), ctx));
  assert.match(bare, /<\/section><section class="kz-band kz-section"><div class="kz-band-content"><header class="kz-section-head"><nav class="kz-breadcrumbs".*<h1 class="kz-heading-group-heading" data-konzilo-type="heading-1">Planning a garden<\/h1>.*<\/section><section class="kz-band kz-section"><div class="kz-band-content"><div class="kz-section-body kz-body-text"><p>Words\.<\/p>/s);
  // A call to action's heading calls for an action and names no page, so a title band stands before it too,
  // at whatever level the heading is written.
  for (const level of [2, 4]) {
    const cta = tight(pageBody(drawn(md`::::hero

Start small.

::::

::::section{type="cta"}

${'#'.repeat(level)} Ready for the first bed?

:::list{type="actions"}

- [Book a visit](/contact/)

:::

::::`, ctx), ctx));
    assert.match(cta, new RegExp(`</section><section class="kz-band kz-section"><div class="kz-band-content"><header class="kz-section-head"><nav class="kz-breadcrumbs".*<h1 class="kz-heading-group-heading" data-konzilo-type="heading-1">Planning a garden</h1>.*</section><section class="kz-band kz-cta-band">.*<h${level} class="kz-heading-group-heading" data-konzilo-type="heading-3"[^>]*>Ready for the first bed\\?</h${level}>`, 's'));
    assert.equal((cta.match(/<h1/g) ?? []).length, 1);
  }
});

// The headings of a page, each its level and its words, in order.
const outline = (html) => [...html.matchAll(/<h([1-6])\b[^>]*>(.*?)<\/h\1>/gs)].map(([, level, words]) => `${level} ${words.replace(/<[^>]*>/g, '').trim()}`);
const HERO = ':::hero\n\nStart small.\n\n:::';

test('a page has one H1, its title: a hero that does not open the body, or is not the first, has its heading at the level of its place', () => {
  const TITLE = 'Planning a garden';
  const page = (body, { h1 = 'hero', ...options } = {}) => {
    const ctx = context({ design: { hero: { h1, picture: 'none', type: 'display' } } });
    return pageBody(drawn(body, ctx), ctx, options);
  };
  const levels = (...given) => outline(page(...given));
  const SECTION = ':::section\n\n## Our plans\n\nWords.\n\n:::';
  // Where the title stands in the hero.
  assert.deepEqual(levels(`${HERO}\n\nWords.`), [`1 ${TITLE}`]);
  assert.deepEqual(levels(`Words.\n\n${HERO}`), [`1 ${TITLE}`, `2 ${TITLE}`], 'after a paragraph');
  assert.deepEqual(levels(`${HERO}\n\n${SECTION}\n\n${HERO}`), [`1 ${TITLE}`, '2 Our plans', `2 ${TITLE}`], 'a second hero');
  // Where it stands under the hero that opens the body.
  assert.deepEqual(levels(`${HERO}\n\n${SECTION}`, { h1: 'below' }), ['1 Our plans']);
  assert.deepEqual(levels(`Words.\n\n${HERO}\n\n${SECTION}`, { h1: 'below' }), [`1 ${TITLE}`, `2 ${TITLE}`, '2 Our plans'], 'after a paragraph, the title in a band of its own');
  assert.deepEqual(levels(`${HERO}\n\n${HERO}\n\n${SECTION}`, { h1: 'below' }), [`1 ${TITLE}`, `2 ${TITLE}`, '2 Our plans'], 'a second hero, the title in a band between them');
  // A template that leaves the title out, as a canvas's does: the first hero has it, wherever it stands.
  for (const h1 of ['hero', 'below']) assert.deepEqual(levels(`Words.\n\n${HERO}\n\nWords.\n\n${HERO}`, { title: false, h1 }), [`1 ${TITLE}`, `2 ${TITLE}`], h1);
  // Within a part, a level below the heading it stands under.
  const nested = `::::section\n\n## Our plans\n\n### The beds\n\n${HERO}\n\n${HERO}\n\n::::`;
  for (const h1 of ['hero', 'below']) assert.deepEqual(levels(nested, { h1 }), [`1 ${TITLE}`, '2 Our plans', '3 The beds', `4 ${TITLE}`, `4 ${TITLE}`], h1);
  // Its look stays the hero's, and its markup is the same wherever the title stands.
  const later = page(`Words.\n\n${HERO}`);
  assert.match(later, /<hgroup class="kz-heading-group"><h2 class="kz-heading-group-heading" data-konzilo-type="display">Planning a garden<\/h2><p class="kz-heading-group-deck"/);
  assert.equal(page(`Words.\n\n${HERO}`, { h1: 'below' }), later);
  // A canvas whose one hero stands within a part has its H1 there.
  assert.deepEqual(levels(`::::section\n\nWords.\n\n${HERO}\n\n::::`, { title: false }), [`1 ${TITLE}`]);
  // In the live preview, the hero and each block in it keep their marks.
  const ctx = context();
  const marks = (html) => [...html.matchAll(/data-konzilo-block="([\d.]+)"/g)].map(([, mark]) => mark);
  const preview = renderBody(bodyHtml(`Words.\n\n${HERO.replace('\n\n', '\n\n::eyebrow[A guide]\n\n')}`, { preview: true }), ctx);
  assert.deepEqual(marks(preview), ['0', '1', '1.0', '1.1']);
  assert.deepEqual(marks(pageBody(preview, ctx)), marks(preview));
});

test('a hero shows no breadcrumbs of its own where the page has them above it: in the title band, an article\'s opening or a hero before it', () => {
  const OWN = ':::hero\n\n::breadcrumbs\n\nStart small.\n\n:::';
  const page = (body, { h1 = 'hero', ...options } = {}) => {
    const ctx = context({ design: { hero: { h1, picture: 'none' } } });
    return tight(pageBody(drawn(body, ctx), ctx, options));
  };
  // Where each stands: in a band's head or in a hero.
  const places = (html) => [...html.matchAll(/(kz-section-head|kz-hero-text)"><nav class="kz-breadcrumbs"/g)].map(([, place]) => place);
  const shown = (html) => html.split('<nav class="kz-breadcrumbs"').length - 1;
  for (const [body, options, place] of [
    [`${OWN}\n\nWords.`, {}, 'kz-hero-text'],
    [`Words.\n\n${OWN}`, {}, 'kz-section-head'],
    [`${OWN}\n\n${OWN}`, {}, 'kz-hero-text'],
    [`${OWN}\n\n${OWN}`, { h1: 'below' }, 'kz-section-head'],
    // A template that leaves the title band out, as a canvas's does.
    [`Words.\n\n${OWN}\n\n${OWN}`, { title: false }, 'kz-hero-text'],
  ]) {
    const html = page(body, options);
    assert.equal(shown(html), 1, `${body} ${JSON.stringify(options)}`);
    assert.deepEqual(places(html), [place], `${body} ${JSON.stringify(options)}`);
  }
  assert.equal(shown(articleBody(drawn(`Words.\n\n${OWN}`), context())), 0, 'the article\'s opening has them');
  // Written anywhere else, such as in a page that shows what each component is, they stand where they are written.
  assert.equal(shown(page(`Words.\n\n:::section\n\n## The breadcrumbs\n\n::breadcrumbs\n\n:::\n\n${OWN}`)), 2);
  // A page with none of its own has none.
  const none = context({ breadcrumbs: [] });
  assert.doesNotMatch(pageBody(drawn(`Words.\n\n${OWN}`, none), none), /kz-breadcrumbs/);
});

test('a hero in an article\'s body has its heading below the headline, and the following menu does not list it', () => {
  const html = articleBody(drawn(`## The soil\n\nWords.\n\n${HERO}\n\n## The beds\n\nWords.`), context());
  assert.deepEqual(outline(html), ['2 The soil', '2 Planning a garden', '2 The beds']);
  assert.deepEqual([...html.matchAll(/<li><a href="([^"]*)">/g)].map(([, href]) => href), ['#the-soil', '#the-beds']);
});

test('the meta line is the core\'s pieces: a byline of the authors, the date as a time, the category as a link, and the topics as pills', () => {
  const pieces = [
    { text: 'By ', variable: null, url: null, datetime: null },
    { text: 'A. Writer', variable: 'authors', url: '/author/a-writer/', datetime: null },
    { text: ', ', variable: 'authors', url: null, datetime: null },
    { text: 'B. Writer', variable: 'authors', url: null, datetime: null },
    { text: ' • Published ', variable: null, url: null, datetime: null },
    { text: '10 October 2026', variable: 'date', url: null, datetime: '2026-10-10T08:00:00.000Z' },
    { text: ' in ', variable: null, url: null, datetime: null },
    { text: 'Guides', variable: 'category', url: '/category/guides/', datetime: null },
  ];
  assert.equal(metaLineHtml(pieces, [{ name: 'Soil', url: '/topic/soil/' }, { name: 'Tools' }]),
    '<p class="kz-article-meta" data-konzilo-type="small"><span class="kz-article-line">By <span class="kz-article-byline"><a href="/author/a-writer/">A. Writer</a>, B. Writer</span> • Published <time class="kz-article-date" datetime="2026-10-10T08:00:00.000Z">10 October 2026</time> in <a class="kz-article-category" href="/category/guides/">Guides</a></span><span class="kz-article-topics"><a class="kz-pill" href="/topic/soil/">Soil</a><span class="kz-pill">Tools</span></span></p>');
  assert.equal(metaLineHtml([{ text: 'Guides', variable: 'category', url: null, datetime: null }], []), '<p class="kz-article-meta" data-konzilo-type="small"><span class="kz-article-line"><span class="kz-article-category">Guides</span></span></p>');
  assert.equal(metaLineHtml([], []), '');
  assert.equal(metaLineHtml([], [{ name: 'Soil', url: '/topic/soil/' }]), '<p class="kz-article-meta" data-konzilo-type="small"><span class="kz-article-topics"><a class="kz-pill" href="/topic/soil/">Soil</a></span></p>');
});

test('an article\'s byline draws a small round portrait before each author that has one, in the byline\'s order, its wording and its • as without', () => {
  const pieces = [
    { text: 'By ', variable: null, url: null, datetime: null },
    { text: 'Ben Holm', variable: 'authors', url: '/author/ben-holm/', datetime: null },
    { text: ', ', variable: 'authors', url: null, datetime: null },
    { text: 'Ada Lind', variable: 'authors', url: null, datetime: null },
    { text: ' • Published ', variable: null, url: null, datetime: null },
    { text: '10 October 2026', variable: 'date', url: null, datetime: '2026-10-10T08:00:00.000Z' },
  ];
  const ada = { src: '/_astro/ada-45.webp', srcset: '/_astro/ada-32.webp 32w, /_astro/ada-45.webp 45w', sizes: '1.5rem', width: 45, height: 68, alt: 'Ada Lind on the quay', loading: 'eager', decoding: 'async', 'data-konzilo-focal-y': '30' };
  const ben = { src: '/_astro/ben-45.webp', sizes: '2.25rem', alt: 'Ben Holm', loading: 'eager', decoding: 'async' };
  // Two authors, the second with a portrait: only hers, before her name; its alt text empty, since her name follows it.
  assert.equal(metaLineHtml(pieces, [], [{ name: 'Ben Holm', portrait: null }, { name: 'Ada Lind', portrait: ada }]),
    '<p class="kz-article-meta" data-konzilo-type="small"><span class="kz-article-line">By <span class="kz-article-byline"><a href="/author/ben-holm/">Ben Holm</a>, <img class="kz-portrait" data-konzilo-portrait="byline" src="/_astro/ada-45.webp" srcset="/_astro/ada-32.webp 32w, /_astro/ada-45.webp 45w" sizes="1.5rem" width="45" height="68" alt loading="eager" decoding="async" data-konzilo-focal-y="30">Ada Lind</span> • Published <time class="kz-article-date" datetime="2026-10-10T08:00:00.000Z">10 October 2026</time></span></p>');
  // Both: each in its own place, an author with a page has it inside the link, so the picture leads there too.
  const both = metaLineHtml(pieces, [], [{ name: 'Ben Holm', portrait: ben }, { name: 'Ada Lind', portrait: ada }]);
  assert.match(both, /<a href="\/author\/ben-holm\/"><img class="kz-portrait" data-konzilo-portrait="byline" src="\/_astro\/ben-45\.webp" sizes="2\.25rem" alt loading="eager" decoding="async">Ben Holm<\/a>, <img [^>]*src="\/_astro\/ada-45\.webp"[^>]*>Ada Lind<\/span>/);
  // Without portraits, or authors not given, the names alone.
  const before = metaLineHtml(pieces, []);
  assert.equal(metaLineHtml(pieces, [], [{ name: 'Ben Holm', portrait: null }, { name: 'Ada Lind', portrait: null }]), before);
  assert.doesNotMatch(before, /<img/);
  // The article's opening hands its authors on to its meta line.
  assert.equal(articleOpening(context(), { data: { headline: 'Know your soil' }, metaLine: pieces, authors: [{ name: 'Ada Lind', portrait: ada }] }).match(/<img class="kz-portrait"[^>]*>/g).length, 1);
  assert.equal(articleOpening(context(), { data: { headline: 'Know your soil' }, metaLine: pieces }), articleOpening(context(), { data: { headline: 'Know your soil' }, metaLine: pieces, authors: [] }));
});

test('an article\'s opening is a Hero of its main image, its headline in three parts, its standfirst and its meta line', () => {
  const data = { headline: 'Know your soil', subheadline: 'What lies below', standfirst: 'Dig first, plant later.' };
  const picture = { src: '/_astro/soil.webp', srcset: '/_astro/soil-800.webp 800w', sizes: '100vw', width: 1600, height: 1000, alt: 'A spade in soil' };
  const beside = tight(articleOpening(context({ design: { hero: { picture: 'end', surface: 'none' } } }), { data, eyebrow: 'Guides', picture, metaLine: [{ text: 'Guides', variable: 'category', url: '/category/guides/', datetime: null }], topics: [], after: '<p class="kz-fine-print" data-konzilo-type="small">A note.</p>' }));
  assert.equal(beside, [
    '<section class="kz-band kz-hero kz-article-opening" data-konzilo-picture="end" data-konzilo-height="two-thirds" data-konzilo-place="bottom"><div class="kz-band-content kz-hero-content"><div class="kz-hero-text">',
    BREADCRUMBS_HTML,
    '<hgroup class="kz-heading-group"><p class="kz-heading-group-eyebrow" data-konzilo-type="label">Guides</p><h1 class="kz-heading-group-heading" data-konzilo-type="heading-1">Know your soil</h1><p class="kz-heading-group-subheadline">What lies below</p><p class="kz-heading-group-deck" data-konzilo-type="lead">Dig first, plant later.</p></hgroup>',
    '<p class="kz-article-meta" data-konzilo-type="small"><span class="kz-article-line"><a class="kz-article-category" href="/category/guides/">Guides</a></span></p>',
    '<p class="kz-fine-print" data-konzilo-type="small">A note.</p>',
    '</div><div class="kz-hero-media"><img src="/_astro/soil.webp" srcset="/_astro/soil-800.webp 800w" sizes="100vw" width="1600" height="1000" alt="A spade in soil" loading="eager"></div></div></section>',
  ].join(''));
  // Its own eyebrow wins over the category; behind the text, the picture is the band's, after its content.
  const behind = articleOpening(context({ design: { hero: { picture: 'behind', overlay: 'dark' } } }), { data: { ...data, eyebrow: 'Interview' }, eyebrow: 'Guides', picture });
  assert.match(behind, /^<section class="kz-band kz-hero kz-article-opening" data-konzilo-surface="picture-dark"[^>]*>/);
  assert.doesNotMatch(behind, /\sstyle=/);
  assert.match(behind, /<\/div><\/div><img class="kz-band-picture" src="\/_astro\/soil\.webp" srcset="\/_astro\/soil-800\.webp 800w" sizes="100vw" width="1600" height="1000" alt="A spade in soil" loading="eager"><\/section>$/);
  assert.match(behind, /data-konzilo-type="label">Interview</);
  assert.doesNotMatch(behind, /kz-hero-media|kz-article-meta/);
  // Without a picture, on the Surface the template gives, or the design's own; the title where there is no headline.
  assert.match(articleOpening(context({ design: { hero: { surface: 'raised' } } }), { data: { title: 'A vacancy' }, surface: 'tint' }), /^<section class="kz-band kz-hero kz-article-opening" data-konzilo-surface="tint".*<h1 class="kz-heading-group-heading" data-konzilo-type="heading-1">A vacancy<\/h1>/s);
  // The hero's height is room for a picture, or for a ground the band shows. With neither, it would be a gap that looks
  // as if something were missing, so the opening is as tall as its words.
  const plain = articleOpening(context({ design: { hero: { surface: 'none' } } }), { data: { headline: 'Know your soil' } });
  assert.match(plain, /^<section class="kz-band kz-hero kz-article-opening"><div/);
  assert.match(articleOpening(context({ design: { hero: { surface: 'none' } } }), { data: { headline: 'Know your soil' }, surface: 'tint' }), /^<section [^>]*data-konzilo-surface="tint" data-konzilo-height="two-thirds" data-konzilo-place="bottom">/);
});

test('an article\'s body has its following menu of crossheads and fact boxes beside it, and its interview\'s questions marked', () => {
  const ctx = context();
  const body = drawn(md`The lede.

## <a id="a-crosshead"></a>A crosshead

**What did you find?**

That the **soil** was dry.

:::aside{anchor="in-short"}

### In short

- Water early.

:::

## Another crosshead`, ctx);
  const html = tight(articleBody(body, ctx));
  assert.equal(html, [
    '<section class="kz-band kz-article-body"><div class="kz-band-content"><div class="kz-reading-area" data-konzilo-side="start" data-konzilo-stack="before">',
    '<div class="kz-reading-area-aside"><aside class="kz-aside-block" data-konzilo-sticky="true"><nav class="kz-toc" aria-labelledby="article-menu-1" data-konzilo-type="small" data-konzilo-follow><p class="kz-toc-label" id="article-menu-1" data-konzilo-type="heading-6">In this article</p><ol role="list"><li><a href="#a-crosshead">A crosshead</a></li><li><a href="#in-short">In short</a></li><li><a href="#another-crosshead">Another crosshead</a></li></ol></nav></aside></div>',
    '<div class="kz-reading-area-flow kz-body-text"><p>The lede.</p><h2 id="a-crosshead">A crosshead</h2><p class="kz-question"><strong>What did you find?</strong></p><p>That the <strong>soil</strong> was dry.</p><aside class="kz-fact-box" id="in-short" data-konzilo-surface="tint"><h3 class="kz-fact-box-heading" data-konzilo-type="heading-5">In short</h3><ul><li>Water early.</li></ul></aside><h2 id="another-crosshead">Another crosshead</h2></div>',
    '</div></div></section>',
  ].join(''));
  // Fewer than two stops make no menu; a type's own Aside stands in its place; the menu's label is the site's word.
  assert.doesNotMatch(articleBody(drawn('## One\n\nWords.', ctx), ctx), /kz-reading-area-aside/);
  assert.match(articleBody(body, ctx, { aside: '<aside class="kz-aside-block">Facts</aside>' }), /<div class="kz-reading-area-aside"><aside class="kz-aside-block">Facts<\/aside><\/div>/);
  assert.match(articleBody(body, context({ language: 'sv-SE' })), />I den här artikeln</);
  assert.doesNotMatch(articleBody(body, ctx, { menu: false }), /kz-toc/);
});

test('the recommended reading is a section of teasers under a heading and a lone main action, on its Surface, and nothing without teasers', () => {
  const teasers = [{ href: '/a/', headline: 'One', text: 'Its text.', label: 'Guides', picture: null, terms: {} }];
  assert.equal(tight(recommendedReading(context(), { teasers, more: { label: 'More articles', href: '/articles/' }, surface: 'raised' })), [
    '<section class="kz-band kz-section" data-konzilo-surface="raised" data-konzilo-beside><div class="kz-band-content"><header class="kz-section-head"><hgroup class="kz-heading-group"><h2 class="kz-heading-group-heading" data-konzilo-type="heading-2">Recommended reading</h2></hgroup></header>',
    '<div class="kz-section-body kz-body-text"><div class="kz-card-grid kz-cards"><article class="kz-card" data-konzilo-surface="page"><p class="kz-card-eyebrow" data-konzilo-type="label">Guides</p><h3 class="kz-card-heading" data-konzilo-type="heading-5"><a class="kz-card-link" href="/a/">One</a></h3><p class="kz-card-text" data-konzilo-type="small">Its text.</p></article></div>',
    '<ul class="kz-actions" role="list"><li><a class="kz-action" href="/articles/" data-konzilo-main-action>More articles</a></li></ul></div></div></section>',
  ].join(''));
  assert.match(recommendedReading(context({ texts: { recommendedReading: 'Läs mer' } }), { teasers }), /<h2[^>]*>Läs mer<\/h2>.*<article class="kz-card" data-konzilo-surface="raised">/s);
  assert.equal(recommendedReading(context(), { teasers: [] }), '');
});

test('the parts\' components draw what the parts draw, from the page\'s context and their slots', async () => {
  const locals = {};
  designPage({ locals }, { design: testDesign(), title: 'Planning a garden', breadcrumbs: LEVELS });
  assert.match(await render('page-parts/TitleBand', { eyebrow: 'Find' }, undefined, { locals }), /<p class="kz-heading-group-eyebrow" data-konzilo-type="label">Find<\/p><h1 class="kz-heading-group-heading" data-konzilo-type="heading-1">Planning a garden<\/h1>/);
  const term = { id: 'guides', collection: 'categories', data: { name: 'Guides' } };
  assert.match(await render('page-parts/TermOpening', { term }, undefined, { locals }), /<\/nav><hgroup class="kz-heading-group"><p class="kz-heading-group-eyebrow" data-konzilo-type="label">Category<\/p><h1[^>]*>Guides<\/h1>/);
  // An author's portrait, made by getImage() in the widths and sizes of its box, with its alt text.
  const author = { ...ADA, data: { ...ADA.data, image: { ...ADA.data.image, src: { name: 'ada', width: 800, height: 1200 } } } };
  assert.match(await render('page-parts/TermOpening', { term: author }, undefined, { locals }), /<\/nav><img class="kz-portrait" data-konzilo-portrait="term" src="\/_astro\/ada\.webp" srcset="\/_astro\/ada_\d+\.webp \d+w(, \/_astro\/ada_\d+\.webp \d+w)*" sizes="6rem" width="\d+" height="\d+" alt="Ada Lind on the quay" loading="eager" decoding="async" data-konzilo-focal-y="30"><hgroup/);
  assert.match(tight(await render('page-parts/PageBody', {}, { default: '<p>Words.</p>' }, { locals })), /<h1[^>]*>Planning a garden<\/h1>.*<div class="kz-section-body kz-body-text"><p>Words\.<\/p><\/div>/s);
  assert.match(await render('page-parts/ArticleBody', { menu: false }, { default: '<p><strong>Why?</strong></p>' }, { locals }), /<p class="kz-question"><strong>Why\?<\/strong><\/p>/);
  await assert.rejects(render('page-parts/TitleBand', {}, undefined, { locals: {} }), /designPage/);
});

// What the same Markdown in a body draws, for a part a template writes to be held to.
const asBody = (markdown) => tight(drawn(markdown));

test('a section a template writes is what the same :::section in a body is: a band that closes a page, its deck with a link and two actions in its head', () => {
  const written = section({
    surface: 'tint', heading: 'Find out what your garden can do',
    deck: 'A gardener visits and, within two weeks, <a href="/guides/">writes it down</a>.',
    actions: [{ label: 'Book a visit', href: '/visit/' }, { label: 'Ask for a reference', href: '/contact/' }],
  });
  assert.equal(tight(written), asBody(md`::::section{surface="tint"}

## Find out what your garden can do

A gardener visits and, within two weeks, [writes it down](/guides/).

:::list{type="actions"}

- **[Book a visit](/visit/)**
- [Ask for a reference](/contact/)

:::

::::`));
});

test('a section a template writes reads its deck and body together: before a form the deck stands in the body, and an anchor wins over its heading\'s id', () => {
  const form = '<form class="kz-form" data-name="newsletter"></form>';
  const written = section({ surface: 'tint', anchor: 'newsletter', heading: 'Newsletter', deck: 'One e-mail a month.', body: `${form}\n${smallPrint('Read <a href="/privacy/">how we keep it</a>.')}` });
  assert.equal(tight(written), asBody(md`::::section{surface="tint" anchor="newsletter"}

## <a id="newsletter"></a>Newsletter

One e-mail a month.

::form{name="newsletter"}

::small[Read [how we keep it](/privacy/).]

::::`));
  assert.match(written, /^<section class="kz-band kz-section" id="newsletter" data-konzilo-surface="tint">.*<h2 class="kz-heading-group-heading" data-konzilo-type="heading-2">Newsletter<\/h2>.*<div class="kz-section-body kz-body-text"><p>One e-mail a month\.<\/p><form/s);
});

test('a section a template writes is centred by align="center", as a :::section is, and keeps the start edge by default', async () => {
  const form = '<form class="kz-form" data-name="newsletter"></form>';
  const written = section({ surface: 'tint', align: 'center', heading: 'Newsletter', deck: 'One e-mail a month.', body: form });
  assert.equal(tight(written), asBody(md`::::section{surface="tint" align="center"}

## Newsletter

One e-mail a month.

::form{name="newsletter"}

::::`));
  for (const align of [undefined, 'start']) assert.doesNotMatch(section({ align, heading: 'Newsletter', body: form }), /data-konzilo-align/);
  const locals = {};
  designPage({ locals }, { design: testDesign(), title: 'Search', breadcrumbs: LEVELS });
  assert.match(await render('page-parts/Section', { align: 'center', heading: 'Find out more' }, undefined, { locals }), /^<section class="kz-band kz-section" data-konzilo-align="center">/);
});

test('a section a template writes holds what its slot holds as its body, a list its presentation draws and a lone action after it', () => {
  const list = '<div class="test-post-list" data-presentation="rows"></div>';
  const written = section({ surface: 'raised', heading: 'Other vacancies', body: `${list}\n${actionsList([{ label: 'All vacancies', href: '/careers/#open' }])}` });
  assert.equal(tight(written), asBody(md`::::section{surface="raised"}

## Other vacancies

::post-list{type="job" presentation="rows"}

:::list{type="actions"}

- **[All vacancies](/careers/#open)**

:::

::::`));
  // An eyebrow, a heading at the level the template gives, and no heading: then eyebrows and the deck are the body's.
  assert.match(section({ eyebrow: 'Careers', heading: 'Join us', level: 3 }), /<hgroup class="kz-heading-group"><p class="kz-heading-group-eyebrow" data-konzilo-type="label">Careers<\/p><h3 class="kz-heading-group-heading" data-konzilo-type="heading-2" id="join-us">Join us<\/h3><\/hgroup>/);
  assert.equal(tight(section({ eyebrow: 'Careers', deck: 'Words.' })), '<section class="kz-band kz-section"><div class="kz-band-content"><div class="kz-section-body kz-body-text"><p data-konzilo-type="label">Careers</p><p>Words.</p></div></div></section>');
  assert.match(section({ heading: 'Join us', headingId: 'join' }), /id="join"/);
});

test('a list of values and a list of actions a template writes are what :::list draws, and nothing where there is nothing', () => {
  assert.equal(valueList([{ label: 'Office', value: 'Leeds' }, { label: 'Write', value: '<a href="mailto:jobs@gardens.example">jobs@gardens.example</a>' }, { label: 'Team', value: '' }, { label: 'Start', value: '<time datetime="2027-01-04">4 January 2027</time>' }]),
    asBody(md`:::list{type="values"}

- Office
  - Leeds
- Write
  - [jobs@gardens.example](mailto:jobs@gardens.example)
- Start
  - <time datetime="2027-01-04">4 January 2027</time>

:::`));
  assert.equal(tight(actionsList([{ label: 'How to apply', href: '#how-to-apply' }, { label: 'LinkedIn', href: 'https://www.linkedin.com/company/example' }, { label: 'No address' }])),
    asBody(md`:::list{type="actions"}

- **[How to apply](#how-to-apply)**
- [LinkedIn](https://www.linkedin.com/company/example)

:::`));
  assert.match(actionsList([{ label: 'One', href: '/1/' }, { label: 'Two', href: '/2/', main: true }]), /<a class="kz-action" href="\/1\/">One<\/a>.*<a class="kz-action" href="\/2\/" data-konzilo-main-action>Two<\/a>/);
  assert.match(valueList([{ label: 'A', value: '1' }], { label: 'Facts' }), /^<p data-konzilo-type="label">Facts<\/p><dl class="kz-value-list">/);
  assert.equal(valueList([{ label: 'Team', value: undefined }]), '');
  assert.equal(actionsList([]), '');
  assert.equal(smallPrint('A note.'), asBody('::small[A note.]'));
  assert.equal(smallPrint('  '), '');
});

test('the title band takes what its slot holds as its body, as the search page holds the core\'s search', () => {
  assert.equal(tight(titleBand(context(), { title: 'Search', breadcrumbs: false, body: '<div class="kz-reading-area" data-konzilo-side="end"><div class="kz-reading-area-flow"><div class="kz-search"></div></div></div>' })),
    '<section class="kz-band kz-section"><div class="kz-band-content"><header class="kz-section-head"><hgroup class="kz-heading-group"><h1 class="kz-heading-group-heading" data-konzilo-type="heading-1">Search</h1></hgroup></header><div class="kz-section-body kz-body-text"><div class="kz-reading-area" data-konzilo-side="end"><div class="kz-reading-area-flow"><div class="kz-search"></div></div></div></div></div></section>');
});

test('the section parts\' components draw what the parts draw, from their props and slots', async () => {
  const locals = {};
  designPage({ locals }, { design: testDesign(), title: 'Search', breadcrumbs: LEVELS });
  const band = tight(await render('page-parts/Section', { surface: 'tint', heading: 'Find out more', actions: [{ label: 'Book a visit', href: '/visit/' }] }, { deck: 'See <a href="/guides/">our guides</a>.' }, { locals }));
  assert.equal(band, tight(section({ surface: 'tint', heading: 'Find out more', deck: 'See <a href="/guides/">our guides</a>.', actions: [{ label: 'Book a visit', href: '/visit/' }] })));
  // A deck with nothing but paragraphs after the heading is none, by the section's rules, so it stands in the body.
  assert.match(tight(await render('page-parts/Section', { heading: 'Plain', deck: 'Words & more.' }, undefined, { locals })), /<div class="kz-section-body kz-body-text"><p>Words &amp; more\.<\/p><\/div>/);
  assert.match(tight(await render('page-parts/Section', { heading: 'Body' }, { default: '<p>One.</p><p>Two.</p>' }, { locals })), /<div class="kz-section-body kz-body-text"><p>One\.<\/p><p>Two\.<\/p><\/div>/);
  assert.equal((await render('page-parts/ValueList', { items: [{ label: 'Office', value: 'Leeds' }] }, undefined, { locals })).trim(), valueList([{ label: 'Office', value: 'Leeds' }]));
  assert.equal((await render('page-parts/Actions', { links: [{ label: 'Go', href: '/go/' }] }, undefined, { locals })).trim(), actionsList([{ label: 'Go', href: '/go/' }]));
  assert.equal((await render('page-parts/SmallPrint', {}, { default: 'A note.' }, { locals })).trim(), smallPrint('A note.'));
  assert.match(tight(await render('page-parts/TitleBand', {}, { default: '<p>Under it.</p>' }, { locals })), /<h1[^>]*>Search<\/h1><\/hgroup><\/header><div class="kz-section-body kz-body-text"><p>Under it\.<\/p><\/div>/);
});

test('a body with two or more tables with a head row writes the script that lines up their runs once, right after the last table\'s box, outside the core\'s box', () => {
  const box = (head) => `<div class="kz-table"><table><caption>Prices</caption>${head ? '<thead><tr><th>Item</th><th>Price</th></tr></thead>' : ''}<tbody><tr><td>Stool</td><td>90</td></tr></tbody></table></div>`;
  const scripts = (html) => [...html.matchAll(/<script data-konzilo-table-runs>([^]*?)<\/script>/g)];
  const two = `<h2 id="stools">Stools</h2>${box(true)}<h2 id="chairs">Chairs</h2>${box(true)}<p>After.</p>`;
  for (const [part, html] of Object.entries({
    'a page': pageBody(two, context(), { title: false }),
    'an article': articleBody(two, context()),
    'a section': section({ heading: 'Furniture', body: two }),
  })) {
    const found = scripts(html);
    assert.equal(found.length, 1, `${part}: one script`);
    // The core's box holds its table and nothing else (the core's docs/site-design.md, Tables in a body).
    assert.match(html, /<\/table><\/div><script data-konzilo-table-runs>[^]*?<\/script><p>After\.<\/p>/, `${part}: right after the last table's box`);
    assert.doesNotMatch(html, /<div class="kz-table">(?:(?!<\/div>)[^])*<script/, `${part}: no script in a box`);
  }
  // A table with a note: after the figure, which holds the box and its note and nothing else.
  const noted = `<figure class="kz-table-figure">${box(true)}<figcaption>From the list.</figcaption></figure>`;
  assert.match(pageBody(`${box(true)}${noted}<p>After.</p>`, context(), { title: false }), /<figcaption>From the list\.<\/figcaption><\/figure><script data-konzilo-table-runs>[^]*?<\/script><p>After\.<\/p>/);
  assert.equal(scripts(pageBody(section({ heading: 'Furniture', body: two }), context(), { title: false })).length, 1, 'a section in a page writes it once');
  assert.equal(scripts(pageBody(`<h2>One</h2>${box(true)}<p>Words.</p>`, context(), { title: false })).length, 0, 'a table alone writes none');
  assert.equal(scripts(pageBody(`${box(true)}${box(false)}`, context(), { title: false })).length, 0, 'nor one with a head row and one without');
});

test('a body whose part holds the script already still gets it after its last table where a later run follows', () => {
  const box = '<div class="kz-table"><table><thead><tr><th>Item</th><th>Price</th></tr></thead><tbody><tr><td>Stool</td><td>90</td></tr></tbody></table></div>';
  const ends = (html) => /<\/table><\/div><script data-konzilo-table-runs>[^]*?<\/script>(?:\s*<\/div>)*\s*(?:<\/section>\s*)*$/.test(html.trim());
  // A section that wrote it for its own run, and a run of tables after that section.
  const afterSection = pageBody(`${section({ heading: 'One', body: `${box}${box}` })}<h2>Two</h2>${box}${box}`, context(), { title: false });
  assert.equal([...afterSection.matchAll(/data-konzilo-table-runs/g)].length, 2, 'the section\'s, and one after the later run');
  assert.ok(ends(afterSection), 'after the later run');
  // Written again, the same body takes no second script.
  const once = withTableRuns(`${box}${box}`);
  assert.equal(withTableRuns(once), once);
});
