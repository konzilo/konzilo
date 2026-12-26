// The presentations of a post list (src/presentations/): teasers from posts in the shape the Konzilo core hands a
// presentation, `{ entry, url }` with the entry's data as its content collection holds it, the pager written from the
// core's data as its Pager.astro writes it, and a filtered list's rows and keys, with the core's `list` and without it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { pageContext } from '../src/design/render/context.js';
import { filterRowsOf, ownSummary, pagerHtml, presentationHtml, teaserCard, teaserOf, teaserRow, termsOf } from '../src/design/render/teasers.js';
import { render } from './lib/astro-component.js';
import { iconHtml } from '../src/design/directives/icons.js';
import { teaserPictures } from '../src/design/images.js';
import { testDesign } from './lib/design.js';

const ref = (collection, id) => ({ collection, id });
const NAMES = { 'categories/guides': 'Guides', 'categories/news': 'News', 'topics/soil': 'Soil', 'topics/tools': 'Tools', 'topics/water': 'Water', 'authors/a-writer': 'A. Writer' };
// Astro's getEntry() for the terms, and its getImage() for a picture, as the presentation's component hands them.
const getEntry = async ({ collection, id }) => ({ id, collection, data: { name: NAMES[`${collection}/${id}`] } });
const getImage = async ({ src, widths }) => ({ src: `/_astro/${src.name}.webp`, srcSet: { attribute: widths.map((width) => `/_astro/${src.name}-${width}.webp ${width}w`).join(', ') }, attributes: { width: 1200, height: 800 } });
const article = (id, data) => ({ entry: { id, collection: 'articles', data: { title: id, ...data } }, url: `/${id}/` });
const POSTS = [
  article('soil', { headline: 'Know your soil', date: new Date('2026-10-01T08:00:00Z'), excerpt: 'What  lies\nbelow.', category: [ref('categories', 'guides')], topics: [ref('topics', 'soil')], image: { src: { name: 'soil', width: 1200, height: 800 }, alt: 'A spade in soil' } }),
  article('tools', { headline: 'The right tools', date: new Date('2026-09-14T08:00:00Z'), teaser: { text: 'Fewer, better.' }, category: [ref('categories', 'guides')], topics: [ref('topics', 'tools'), ref('topics', 'soil')] }),
  article('water', { headline: 'Water early', standfirst: 'Before the heat.', eyebrow: 'A note', topics: [ref('topics', 'water')] }),
];
const context = (options) => pageContext({ design: testDesign(), title: 'T', warn: () => {}, ...options });

test('a teaser takes the core\'s summary, the category\'s name or else the eyebrow, and the teaser\'s own headline and picture first', async () => {
  assert.equal(ownSummary({ excerpt: '  ', teaser: { text: 'Teaser\n text' }, standfirst: 'Standfirst' }), 'Teaser text');
  assert.equal(ownSummary({ standfirst: 'Standfirst' }), 'Standfirst');
  assert.equal(ownSummary({ description: 'Not a summary' }), '');
  // Its picture in the widths and with the sizes the presentation gives it (test/image-sizes.test.js holds them).
  assert.deepEqual(await teaserOf(POSTS[0], { getEntry, getImage, taxonomies: ['topics'], picture: { widths: [360, 509, 720], sizes: '(min-width: 40rem) 20rem, 100vw' } }), {
    href: '/soil/', headline: 'Know your soil', text: 'What lies below.', label: 'Guides',
    picture: { src: '/_astro/soil.webp', srcset: '/_astro/soil-360.webp 360w, /_astro/soil-509.webp 509w, /_astro/soil-720.webp 720w', sizes: '(min-width: 40rem) 20rem, 100vw', width: 1200, height: 800, alt: 'A spade in soil', loading: 'lazy', decoding: 'async' },
    terms: { topics: ['soil'] },
    // A post that names no document, as the core hands it, or a core that hands none.
    documents: [],
  });
  const water = await teaserOf(POSTS[2], { getEntry });
  assert.deepEqual([water.label, water.text, water.picture], ['A note', 'Before the heat.', null]);
  const own = await teaserOf({ entry: { data: { title: 'T', headline: 'H', teaser: { headline: 'Teaser headline', image: { src: '/public/p.webp', alt: 'P' } } } }, url: null });
  assert.deepEqual([own.headline, own.picture, own.href], ['Teaser headline', { src: '/public/p.webp', alt: 'P' }, null]);
  // The core's `list` names the terms, so no entry is read.
  const listed = await teaserOf(POSTS[0], { list: { terms: { category: [{ id: 'guides', name: 'Our guides', count: 2 }] } } });
  assert.equal(listed.label, 'Our guides');
  // A taxonomy of a site's own, held under another field, is found by its collection.
  assert.deepEqual(termsOf({ data: { region: [ref('regions', 'north')] } }, 'regions'), [ref('regions', 'north')]);
  assert.deepEqual(termsOf({ data: { places: [ref('categories', 'x')] } }, 'category'), [ref('categories', 'x')]);
});

test('a teaser card is a link as a whole on its plate, and without an address an open card', () => {
  const teaser = { href: '/a/', headline: 'A <headline>', text: 'Its text.', label: 'A category', picture: { src: '/a.webp', alt: 'A' }, terms: {} };
  assert.equal(teaserCard(teaser), '<article class="kz-card" data-konzilo-surface="raised"><img class="kz-card-picture" src="/a.webp" alt="A"><p class="kz-card-eyebrow" data-konzilo-type="label">A category</p><h3 class="kz-card-heading" data-konzilo-type="heading-5"><a class="kz-card-link" href="/a/">A &lt;headline&gt;</a></h3><p class="kz-card-text" data-konzilo-type="small">Its text.</p></article>');
  assert.match(teaserCard(teaser, { ground: 'raised', type: 'heading-3' }), /data-konzilo-surface="page".*data-konzilo-type="heading-3"/);
  assert.equal(teaserCard({ ...teaser, href: null, picture: null, label: undefined, text: '' }), '<article class="kz-card"><h3 class="kz-card-heading" data-konzilo-type="heading-5">A &lt;headline&gt;</h3></article>');
});

test('the pager is the core\'s markup from its data, and none for a list of one page', () => {
  const pager = {
    label: 'Pages',
    items: [{ number: 1, url: '/news/', label: 'Page 1', current: false }, { gap: true }, { number: 4, url: '/news/page/4/', label: 'Page 4', current: true }, { number: 9, url: '/news/page/9/', label: 'Page 9', current: false }],
    previous: { url: '/news/page/3/', label: 'Previous page' },
    next: { url: '/news/page/5/', label: 'Next page' },
  };
  // As Pager.astro writes it, but for the white space between its elements.
  assert.equal(pagerHtml(pager), '<nav class="kz-pager" aria-label="Pages"><ul><li class="kz-pager-previous"><a href="/news/page/3/" rel="prev">Previous page</a></li><li><a href="/news/" aria-label="Page 1">1</a></li><li class="kz-pager-gap" aria-hidden="true">…</li><li><a href="/news/page/4/" aria-label="Page 4" aria-current="page">4</a></li><li><a href="/news/page/9/" aria-label="Page 9">9</a></li><li class="kz-pager-next"><a href="/news/page/5/" rel="next">Next page</a></li></ul></nav>');
  assert.equal(pagerHtml({ ...pager, items: [pager.items[0]] }), '');
  assert.equal(pagerHtml(null), '');
});

test('cards and featured write one root, the mark on it, the pager after the cards, and the list\'s text where nothing matches', async () => {
  const ctx = context();
  const pager = { label: 'Pages', items: [{ number: 1, url: '/', label: 'Page 1', current: true }, { number: 2, url: '/page/2/', label: 'Page 2', current: false }], previous: null, next: { url: '/page/2/', label: 'Next page' } };
  const cards = await presentationHtml('cards', { posts: POSTS, options: {}, empty: 'Nothing yet.', pager, 'data-konzilo-block': '2.1' }, ctx, { getEntry, getImage });
  assert.match(cards, /^<div data-konzilo-block="2\.1" class="kz-post-list" data-konzilo-presentation="cards"><div class="kz-card-grid kz-cards">(<article class="kz-card" data-konzilo-surface="raised">.*?<\/article>){3}<\/div><nav class="kz-pager" aria-label="Pages">.*<\/nav><\/div>$/);
  const featured = await presentationHtml('featured', { posts: POSTS, options: {} }, ctx, { getEntry, getImage });
  assert.match(featured, /^<div class="kz-post-list" data-konzilo-presentation="featured"><div class="kz-featured"><article class="kz-card" data-konzilo-surface="raised"><img class="kz-card-picture" src="\/_astro\/soil\.webp" srcset="[^"]+" sizes="[^"]+"[^>]*><p class="kz-card-eyebrow" data-konzilo-type="label">Guides<\/p><h3 class="kz-card-heading" data-konzilo-type="heading-3">/);
  // The latest post's picture in the widths and sizes of its place in the list, of 3:2, up to 2036 px, its master's
  // 1200 px in place of those wider.
  const [latest] = teaserPictures(ctx.design.resolved, 'featured', POSTS.length, [1.5]);
  assert.deepEqual(latest.widths, [360, 509, 720, 1018, 1440, 2036]);
  assert.ok(featured.includes(`srcset="${[360, 509, 720, 1018, 1200].map((width) => `/_astro/soil-${width}.webp ${width}w`).join(', ')}" sizes="${latest.sizes}"`));
  assert.equal((featured.match(/data-konzilo-type="heading-5"/g) ?? []).length, 2);
  assert.equal(await presentationHtml('filtered', { posts: [], options: {}, empty: 'Nothing yet.', 'data-konzilo-block': '4' }, ctx), '<div data-konzilo-block="4" class="kz-post-list" data-konzilo-presentation="filtered"><p>Nothing yet.</p></div>');
  await assert.rejects(presentationHtml('table', { posts: [] }, ctx), /no presentation table/);
});

test('a presentation given the place its list stands in makes its teasers\' pictures in that place\'s widths and sizes, and given none or one it does not know, in the widest place\'s (issue #47)', async () => {
  const lost = [];
  const ctx = context({ warn: (message) => lost.push(message) });
  const r = ctx.design.resolved;
  // The latest post of `featured` beside a section's photo: drawn at most 36rem wide, so made up to 1440 px, where the
  // widest place a list stands in asks for 2036 px; the master's 1200 px stands in place of the widths above it.
  const pictureOf = (html) => /<img class="kz-card-picture" src="[^"]+" srcset="([^"]+)" sizes="([^"]+)"/.exec(html).slice(1);
  const [beside] = teaserPictures(r, 'featured', POSTS.length, [1.5], { place: 'beside' });
  assert.deepEqual(beside.widths, [360, 509, 720, 1018, 1440]);
  const placed = await presentationHtml('featured', { posts: POSTS, options: {}, place: 'beside' }, ctx, { getEntry, getImage });
  assert.deepEqual(pictureOf(placed), [[360, 509, 720, 1018, 1200].map((width) => `/_astro/soil-${width}.webp ${width}w`).join(', '), beside.sizes]);
  // An item hands the parts a list stands within, and an accordion's answer its accordion's place.
  for (const place of [{ within: ['tabs'] }, { accordion: 'narrow', questions: true }]) {
    const html = await presentationHtml('cards', { posts: POSTS, options: {}, place }, ctx, { getEntry, getImage });
    assert.equal(pictureOf(html)[1], teaserPictures(r, 'cards', POSTS.length, [1.5], { place })[0].sizes, JSON.stringify(place));
  }
  // Given none, the widest place's, as before; given one of a site's own, too, with a warning.
  const [widest] = teaserPictures(r, 'featured', POSTS.length, [1.5]);
  const none = await presentationHtml('featured', { posts: POSTS, options: {} }, ctx, { getEntry, getImage });
  assert.deepEqual(pictureOf(none)[1], widest.sizes);
  assert.deepEqual(lost, []);
  for (const place of ['sidebar', { columns: 2 }, { accordion: 'columns' }, { within: ['sidebar'] }]) {
    assert.equal(await presentationHtml('featured', { posts: POSTS, options: {}, place }, ctx, { getEntry, getImage }), none, JSON.stringify(place));
  }
  assert.equal(lost.length, 4);
  assert.match(lost[0], /^a post list's presentation featured was given the place "sidebar", which is none of this package's: it makes its teasers' pictures for the widest place a list stands in$/);
});

test('a filtered list\'s rows stand in a fixed order, the page\'s own left out, with topics where none is chosen', () => {
  assert.deepEqual(filterRowsOf('search topics category'), { taxonomies: ['category', 'topics'], search: true });
  assert.deepEqual(filterRowsOf('regions topics search category'), { taxonomies: ['category', 'topics', 'regions'], search: true });
  assert.deepEqual(filterRowsOf(undefined), { taxonomies: ['topics'], search: false });
  assert.deepEqual(filterRowsOf('category topics search', { taxonomy: 'category', term: 'guides' }), { taxonomies: ['topics'], search: true });
  assert.deepEqual(filterRowsOf('search'), { taxonomies: [], search: true });
});

test('a filtered list with the core\'s list: rows of its terms over every page, the count of all, and what a search sends', async () => {
  const list = {
    type: { name: 'article', label: 'Article', plural: 'Articles' },
    total: 17,
    terms: {
      category: [{ id: 'news', name: 'News', count: 3, url: '/category/news/' }, { id: 'guides', name: 'Guides', count: 14, url: '/category/guides/' }],
      topics: [{ id: 'water', name: 'Water', count: 2 }, { id: 'soil', name: 'Soil', count: 9 }, { id: 'tools', name: 'Tools', count: 9 }],
    },
    search: '/search/',
  };
  const html = await presentationHtml('filtered', { posts: POSTS, options: { filters: 'topics search category' }, list }, context(), { getEntry, getImage });
  const form = /<form class="kz-visitor-filters"[^>]*>.*<\/form>/s.exec(html)[0];
  assert.equal(form, [
    '<form class="kz-visitor-filters" role="search" method="get" action="/search/"><input type="hidden" name="type" value="article"><div class="kz-visitor-filter-panel">',
    '<fieldset class="kz-visitor-filter-group"><legend>Category</legend><div class="kz-visitor-filter-toggles">',
    '<label class="kz-pill"><input type="checkbox" name="category" value="guides" aria-controls="posts-1" data-konzilo-match="1-1">Guides</label>',
    '<label class="kz-pill"><input type="checkbox" name="category" value="news" aria-controls="posts-1" data-konzilo-match="1-2">News</label></div></fieldset>',
    '<fieldset class="kz-visitor-filter-group"><legend>Topic</legend><div class="kz-visitor-filter-toggles">',
    '<label class="kz-pill"><input type="checkbox" name="topics" value="soil" aria-controls="posts-1" data-konzilo-match="2-1">Soil</label>',
    '<label class="kz-pill"><input type="checkbox" name="topics" value="tools" aria-controls="posts-1" data-konzilo-match="2-2">Tools</label>',
    '<label class="kz-pill"><input type="checkbox" name="topics" value="water" aria-controls="posts-1" data-konzilo-match="2-3">Water</label></div></fieldset>',
    `<div class="kz-field kz-visitor-filter-search"><label class="kz-field-label" for="posts-1-search">Search</label><div class="kz-visitor-filter-input">${iconHtml('search')}<input class="kz-field-control" id="posts-1-search" name="q" type="search"></div></div>`,
    '<button class="kz-button kz-visitor-filter-submit" type="submit" data-konzilo-variant="outline">Search</button></div>',
    '<p class="kz-visitor-filter-count" data-konzilo-type="small">Showing 3 of 17 articles</p></form>',
  ].join(''));
  const cards = [...html.matchAll(/<article class="kz-card"([^>]*)>/g)].map((match) => match[1]);
  assert.deepEqual(cards, [
    ' data-konzilo-surface="raised" data-konzilo-item data-konzilo-matches="1-1 2-1"',
    ' data-konzilo-surface="raised" data-konzilo-item data-konzilo-matches="1-1 2-1 2-2"',
    ' data-konzilo-surface="raised" data-konzilo-item data-konzilo-matches="2-3"',
  ]);
  assert.match(html, /<div class="kz-card-grid kz-cards" id="posts-1">/);
  // On a category's page its row is left out, and a search keeps to the category.
  const settled = await presentationHtml('filtered', { posts: POSTS, options: { filters: 'category topics search' }, list, settled: { taxonomy: 'category', term: 'guides' } }, context(), { getEntry, getImage });
  assert.match(settled, /<input type="hidden" name="type" value="article"><input type="hidden" name="category" value="guides"><div class="kz-visitor-filter-panel"><fieldset class="kz-visitor-filter-group"><legend>Topic<\/legend>/);
  assert.doesNotMatch(settled, /<legend>Category/);
  // Pills alone: no search, no hidden field, a form to the page itself, an empty action, and "Show".
  const pills = await presentationHtml('filtered', { posts: POSTS, options: {}, list }, context({ words: { show: 'Visa', taxonomies: { topics: 'Ämnen' } } }), { getEntry, getImage });
  assert.match(pills, /<form class="kz-visitor-filters" role="search" method="get" action><div class="kz-visitor-filter-panel"><fieldset class="kz-visitor-filter-group"><legend>Ämnen<\/legend>.*<button[^>]*>Visa<\/button>/);
});

test('a filtered list without the core\'s list does the best its page\'s posts allow', async () => {
  const warned = [];
  const ctx = context({ search: '/search/', types: { articles: { name: 'article', plural: 'Articles' } }, warn: (message) => warned.push(message) });
  const html = await presentationHtml('filtered', { posts: POSTS, options: { filters: 'category topics authors regions search' } }, ctx, { getEntry, getImage });
  // The terms of the posts on the page, the most posts first, then by name, read from their entries.
  assert.match(html, /<legend>Category<\/legend><div class="kz-visitor-filter-toggles"><label class="kz-pill"><input type="checkbox" name="category" value="guides"[^>]*>Guides<\/label><\/div>/);
  assert.match(html, /<legend>Topic<\/legend><div class="kz-visitor-filter-toggles"><label class="kz-pill"><input[^>]*value="soil"[^>]*>Soil<\/label><label class="kz-pill"><input[^>]*value="tools"[^>]*>Tools<\/label><label class="kz-pill"><input[^>]*value="water"[^>]*>Water<\/label>/);
  assert.match(html, /action="\/search\/"><input type="hidden" name="type" value="article">/);
  assert.match(html, /Showing 3 articles<\/p>/);
  // At most three rows of pills, as the stylesheet knows; the fourth is left out, saying so. Authors and regions have none here.
  assert.equal(warned.length, 1);
  assert.match(warned[0], /at most 3 rows of pills/);
  // No search page known: the search row is left out, saying so, and the plural is the site's word.
  const lost = [];
  const plain = await presentationHtml('filtered', { posts: POSTS, options: { filters: 'topics search' } }, context({ warn: (message) => lost.push(message), words: { posts: 'inlägg' } }), { getEntry });
  assert.doesNotMatch(plain, /kz-visitor-filter-search|type="hidden"/);
  assert.match(plain, /Showing 3 inlägg/);
  assert.match(lost[0], /neither the core nor designPage\(Astro, \{ search \}\)/);
  // One post is counted in the singular, by the type's label.
  const one = await presentationHtml('filtered', { posts: POSTS.slice(0, 1), options: {} }, context({ types: { articles: { name: 'article', label: 'Article', plural: 'Articles' } } }), { getEntry });
  assert.match(one, /Showing 1 article<\/p>/);
  assert.match(await presentationHtml('filtered', { posts: POSTS.slice(0, 1), options: {} }, context(), { getEntry }), /Showing 1 post<\/p>/);
});

test('a list that asked for one post, or found one, draws its teaser across its row in cards and featured, and every other lone teaser keeps its column (issues #17 and #59)', async () => {
  const ctx = context();
  const r = ctx.design.resolved;
  const [soil] = POSTS;
  // The number asked for, from the core's total over every page: one post shown of more it matches was asked for alone.
  for (const name of ['cards', 'featured']) {
    const html = await presentationHtml(name, { posts: [soil], options: {}, list: { total: 3 } }, ctx, { getEntry, getImage });
    const wrapper = name === 'cards' ? '<div class="kz-card-grid kz-cards">' : '<div class="kz-featured">';
    assert.match(html, new RegExp(`^<div class="kz-post-list" data-konzilo-presentation="${name}" data-konzilo-number="1">${wrapper}<article class="kz-card" data-konzilo-surface="raised"><img class="kz-card-picture"[^>]*><div class="kz-card-body"><p class="kz-card-eyebrow" data-konzilo-type="label">Guides</p><h3 class="kz-card-heading" data-konzilo-type="heading-3"><a class="kz-card-link" href="/soil/">Know your soil</a></h3><p class="kz-card-text" data-konzilo-type="small">What lies below.</p></div></article></div></div>$`), name);
    const [one] = teaserPictures(r, name, 1, [1.5], { number: 1 });
    assert.match(html, new RegExp(`sizes="${one.sizes.replace(/[()]/g, '\\$&')}"`), name);
    assert.notEqual(one.sizes, teaserPictures(r, name, 1, [1.5])[0].sizes, name);
  }
  // Where the core hands no number in its list, as a core before Konzilo 0.15.0: a page past the first, as many shown as
  // its number before it.
  const page = (current, next) => ({ label: 'Pages', items: [1, 2, 3].map((number) => ({ number, url: `/${number}/`, label: `Page ${number}`, current: number === current })), previous: null, next: next ? { url: '/next/', label: 'Next' } : null });
  assert.match(await presentationHtml('cards', { posts: [soil], options: {}, list: { total: 3 }, pager: page(3, false) }, ctx, { getEntry, getImage }), /data-konzilo-number="1"/);
  // One post of one, whose number no one can tell, found one and so fills its row (issue #59); and so does a list of one
  // page with no total, whatever it asked for.
  for (const props of [{ list: { total: 1 } }, {}, { options: { number: 1 } }]) {
    assert.match(await presentationHtml('cards', { posts: [soil], options: {}, ...props }, ctx, { getEntry, getImage }), /^<div class="kz-post-list" data-konzilo-presentation="cards" data-konzilo-number="1">/, JSON.stringify(props));
  }
  // Filtered keeps its column; and so does the last page of a list with pages whose number no one can tell.
  for (const props of [{ list: { total: 7 }, pager: page(3, false) }, { pager: page(3, false) }]) {
    const html = await presentationHtml('cards', { posts: [soil], options: {}, ...props }, ctx, { getEntry, getImage });
    assert.match(html, /^<div class="kz-post-list" data-konzilo-presentation="cards"><div class="kz-card-grid kz-cards"><article class="kz-card" data-konzilo-surface="raised"><img class="kz-card-picture"[^>]*><p class="kz-card-eyebrow"[^>]*>Guides<\/p><h3 class="kz-card-heading" data-konzilo-type="heading-5">/, JSON.stringify(props));
    assert.ok(html.includes(`sizes="${teaserPictures(r, 'cards', 1, [1.5])[0].sizes}"`), JSON.stringify(props));
  }
  const filtered = await presentationHtml('filtered', { posts: [soil], options: {}, list: { total: 3 } }, ctx, { getEntry, getImage });
  assert.doesNotMatch(filtered, /data-konzilo-number|kz-card-body/);
});

test('a list draws its teaser across its row where the core\'s list.number says it asked for one post, whatever it matches, or where it found one, and keeps its column on the last page of several (issues #53 and #59)', async () => {
  const ctx = context();
  const [soil] = POSTS;
  const page = (current, next) => ({ label: 'Pages', items: [1, 2, 3].map((number) => ({ number, url: `/${number}/`, label: `Page ${number}`, current: number === current })), previous: null, next: next ? { url: '/next/', label: 'Next' } : null });
  // Asked for one: one post of one, one of many, and the last of three pages, each across its row in cards and featured.
  for (const name of ['cards', 'featured']) for (const props of [{ list: { number: 1, total: 1 } }, { list: { number: 1, total: 5 } }, { list: { number: 1, total: 3 }, pager: page(3, false) }]) {
    const html = await presentationHtml(name, { posts: [soil], options: {}, ...props }, ctx, { getEntry, getImage });
    assert.match(html, new RegExp(`^<div class="kz-post-list" data-konzilo-presentation="${name}" data-konzilo-number="1"><div class="[^"]+"><article class="kz-card" data-konzilo-surface="raised"><img class="kz-card-picture"[^>]*><div class="kz-card-body">`), `${name} ${JSON.stringify(props)}`);
  }
  // Asked for more and found one (issue #59): across its row too, since nothing stands beside it.
  for (const name of ['cards', 'featured']) for (const props of [{ list: { number: 3, total: 1 } }, { list: { number: 10, total: 1 } }]) {
    const html = await presentationHtml(name, { posts: [soil], options: {}, ...props }, ctx, { getEntry, getImage });
    assert.match(html, new RegExp(`^<div class="kz-post-list" data-konzilo-presentation="${name}" data-konzilo-number="1"><div class="[^"]+"><article class="kz-card" data-konzilo-surface="raised"><img class="kz-card-picture"[^>]*><div class="kz-card-body">`), `${name} ${JSON.stringify(props)}`);
  }
  // Asked for more and found more, one of them on the last of several pages, its column, as the cards of the pages before
  // it; and one shown of four by a list that asked for two, where the guess would have said one.
  for (const name of ['cards', 'featured']) for (const props of [{ list: { number: 3, total: 7 }, pager: page(3, false) }, { list: { number: 2, total: 4 } }]) {
    const html = await presentationHtml(name, { posts: [soil], options: {}, ...props }, ctx, { getEntry, getImage });
    assert.match(html, new RegExp(`^<div class="kz-post-list" data-konzilo-presentation="${name}"><div class="[^"]+"><article class="kz-card" data-konzilo-surface="raised"><img class="kz-card-picture"[^>]*><p class="kz-card-eyebrow"`), `${name} ${JSON.stringify(props)}`);
  }
  // Filtered keeps its column though it asked for one.
  assert.doesNotMatch(await presentationHtml('filtered', { posts: [soil], options: {}, list: { number: 1, total: 1 } }, ctx, { getEntry, getImage }), /data-konzilo-number|kz-card-body/);
});

// ---------- rows (issue #12) ----------

test('rows draws each post as Content Row draws it: its label over its headline, which is the row\'s link, its date in the site\'s words and its teaser text, with no picture', async () => {
  const pager = { label: 'Pages', items: [{ number: 1, url: '/', label: 'Page 1', current: true }, { number: 2, url: '/page/2/', label: 'Page 2', current: false }], previous: null, next: { url: '/page/2/', label: 'Next page' } };
  const html = await presentationHtml('rows', { posts: POSTS, options: { pictures: false }, empty: 'Nothing yet.', pager, 'data-konzilo-block': '3' }, context(), { getEntry, getImage });
  const row = (body) => `<li class="kz-content-item"><article class="kz-content-row" data-konzilo-image-ratio="3:2"><div class="kz-content-body">${body}</div></article></li>`;
  const label = (text) => `<p class="kz-content-meta" data-konzilo-type="label" data-konzilo-meta="1" data-konzilo-separator="dot"><span class="kz-content-meta-item">${text}</span></p>`;
  const date = (datetime, text) => `<p class="kz-content-meta" data-konzilo-type="label" data-konzilo-meta="2" data-konzilo-separator="dot"><span class="kz-content-meta-item" data-konzilo-meta-kind="date"><time datetime="${datetime}">${text}</time></span></p>`;
  const heading = (href, text) => `<h3 class="kz-content-heading" data-konzilo-type="heading-5"><a class="kz-content-link" href="${href}">${text}</a></h3>`;
  const text = (words) => `<p class="kz-content-text" data-konzilo-type="small">${words}</p>`;
  assert.equal(html.replace(/<nav class="kz-pager".*<\/nav>/, '<nav/>'), '<div data-konzilo-block="3" class="kz-post-list" data-konzilo-presentation="rows"><ul class="kz-content-items kz-content-rows" role="list">'
    + row(label('Guides') + heading('/soil/', 'Know your soil') + date('2026-10-01T08:00:00.000Z', '1 October 2026') + text('What lies below.'))
    + row(label('Guides') + heading('/tools/', 'The right tools') + date('2026-09-14T08:00:00.000Z', '14 September 2026') + text('Fewer, better.'))
    + row(label('A note') + heading('/water/', 'Water early') + text('Before the heat.'))
    + '</ul><nav/></div>');
  assert.match(html, /<\/ul><nav class="kz-pager" aria-label="Pages">.*<\/nav><\/div>$/);
  // The date in the site's words, which a site gives in its language; and a list that matches nothing, its text.
  const swedish = await presentationHtml('rows', { posts: POSTS.slice(0, 1), options: {} }, context({ words: { date: (day) => new Intl.DateTimeFormat('sv-SE', { dateStyle: 'long', timeZone: 'UTC' }).format(day) } }), { getEntry });
  assert.match(swedish, /<time datetime="2026-10-01T08:00:00.000Z">1 oktober 2026<\/time>/);
  assert.equal(await presentationHtml('rows', { posts: [], options: {}, empty: 'Nothing yet.' }, context()), '<div class="kz-post-list" data-konzilo-presentation="rows"><p>Nothing yet.</p></div>');
});

test('a post with no address is a row without a link, and a list that asked for one post keeps its row', async () => {
  const open = { entry: { id: 'event', collection: 'events', data: { title: 'An open day', date: '2026-11-02T09:00:00Z', image: { src: { name: 'day', width: 1200, height: 800 }, alt: 'A gate' } } }, url: null };
  for (const pictures of [false, true]) {
    const html = await presentationHtml('rows', { posts: [open], options: { pictures }, list: { number: 1, total: 1 } }, context(), { getEntry, getImage });
    assert.doesNotMatch(html, /<a\b|data-konzilo-number/, String(pictures));
    assert.match(html, /<h3 class="kz-content-heading" data-konzilo-type="heading-5">An open day<\/h3><p class="kz-content-meta" data-konzilo-type="label" data-konzilo-meta="2" data-konzilo-separator="dot"><span class="kz-content-meta-item" data-konzilo-meta-kind="date"><time datetime="2026-11-02T09:00:00.000Z">2 November 2026<\/time><\/span><\/p><\/div><\/article>/, String(pictures));
  }
});

test('rows with the option pictures start each row with its teaser picture, small, made in the widths and sizes a row draws it at, and a post without one with Content Row\'s plate', async () => {
  const ctx = context();
  const r = ctx.design.resolved;
  for (const place of [undefined, 'beside']) {
    const html = await presentationHtml('rows', { posts: POSTS, options: { pictures: true }, place }, ctx, { getEntry, getImage });
    const [drawn] = teaserPictures(r, 'rows', POSTS.length, [1.5], { place });
    assert.equal((html.match(/<article class="kz-content-row"/g) ?? []).length, 3);
    // The first post's picture, linked as its heading is, hidden from a screen reader, which reads the heading.
    assert.ok(html.includes(`<article class="kz-content-row" data-konzilo-image-ratio="3:2"><a class="kz-content-picture" href="/soil/" aria-hidden="true" tabindex="-1"><img src="/_astro/soil.webp" srcset="${drawn.widths.map((width) => `/_astro/soil-${width}.webp ${width}w`).join(', ')}" sizes="${drawn.sizes}" width="1200" height="800" alt loading="lazy" decoding="async"></a><div class="kz-content-body"><p class="kz-content-meta"`), String(place));
    // The others have none: Content Row's plate.
    assert.equal((html.match(/<article class="kz-content-row" data-konzilo-image-ratio="3:2"><div class="kz-content-picture" data-konzilo-placeholder aria-hidden="true"><\/div><div class="kz-content-body">/g) ?? []).length, 2, String(place));
  }
  // A picture far smaller than a card's: 14rem at most beside its words.
  const [row] = teaserPictures(r, 'rows', 3, [1.5], { place: 'across' });
  assert.match(row.sizes, /14rem/);
  // Given as text, as a template may hand it.
  assert.match(await presentationHtml('rows', { posts: POSTS, options: { pictures: 'true' } }, ctx, { getEntry, getImage }), /kz-content-picture/);
});

test('a row of rows is Content Row\'s markup, as ContentRow.astro writes it from the same parts', async () => {
  // Astro writes the white space of its template between tags, and an empty alternative as alt="".
  const same = (html) => html.replace(/>\s+</g, '><').replace(/>\s+/g, '>').replace(/\s+</g, '<').replace(/ alt=""/g, ' alt');
  const words = context().words;
  const date = new Date('2026-10-01T08:00:00Z');
  const picture = { src: '/_astro/soil.webp', srcset: '/_astro/soil-360.webp 360w, /_astro/soil-720.webp 720w', sizes: '14rem', width: 1200, height: 800, alt: 'A spade', loading: 'lazy', decoding: 'async' };
  const teaser = { href: '/soil/', headline: 'Know <your> soil', text: 'What lies below.', label: 'Guides', picture, terms: {} };
  const parts = { title: 'Know <your> soil', href: '/soil/', meta1: [{ text: 'Guides' }], meta2: [{ text: '1 October 2026', datetime: date.toISOString(), kind: 'date' }], text: 'What lies below.' };
  // A document's cover, drawn whole (issue #45), linked and not.
  for (const [pictures, given, href] of [[false, picture], [true, picture], [true, null], [true, { ...picture, cover: true }], [true, { ...picture, cover: true }, null]]) {
    const row = teaserRow({ ...teaser, picture: given, ...(href === null ? { href: null } : {}) }, { date, pictures, words });
    if (href === null) {
      assert.match(row, /<div class="kz-content-picture" aria-hidden="true" data-konzilo-cover><img/);
      continue;
    }
    assert.equal(same(row), same(await render('ContentRow', { ...parts, images: pictures, picture: given ?? undefined })), `${pictures} ${!!given}`);
  }  // A post's documents, each a link to its file with its type and size, as Content Summary writes them (issue #45).
  const documents = [{ href: '/documents/a.pdf', title: 'Prospectus <a>', type: 'PDF', size: '2.4\u00a0MB' }, { href: '/documents/b.pdf', title: 'Supplement', type: 'PDF', size: '0.8\u00a0MB' }];
  const row = teaserRow({ ...teaser, documents }, { date, pictures: false, words });
  assert.match(row, /kz-content-documents/);
  assert.equal(same(row), same(await render('ContentRow', { ...parts, images: false, picture, documents })));
});

test('rows without pictures read no post\'s image, whose original Astro\'s build would keep wherever its address is read', async () => {
  let read = 0;
  const image = { alt: 'A spade', get src() { read += 1; return { name: 'soil', width: 1200, height: 800 }; } };
  const post = { entry: { id: 'soil', collection: 'articles', data: { title: 'Soil', image } }, url: '/soil/' };
  await presentationHtml('rows', { posts: [post], options: {} }, context(), { getEntry, getImage });
  assert.equal(read, 0);
  await presentationHtml('rows', { posts: [post], options: { pictures: true } }, context(), { getEntry, getImage });
  assert.ok(read > 0);
});

// ---------- documents in rows (issue #45) ----------

// A report and the documents the core hands with it, as documentOf() gives each: its address, title, type, size, size
// as a visitor reads it, page count and cover.
const cover = (name) => ({ src: { name, width: 800, height: 1131 }, alt: '', widths: [400, 800], sizes: '33vw' });
const documentOf = (slug, title, sizeText, coverOf = null) => ({ address: `/documents/${slug}.pdf`, title, type: 'PDF', size: 1000, sizeText, pages: 12, cover: coverOf });
const report = (id, data, documents, url = `/reports/${id}/`) => ({ entry: { id, collection: 'reports', data: { title: id, ...data } }, url, documents });
const ISSUE = report('share-issue-2026', { headline: 'Share issue 2026', date: new Date('2026-05-04T08:00:00Z'), excerpt: 'New shares.' }, [
  documentOf('prospectus-2026', 'Prospectus', '2.4 MB', cover('prospectus')),
  documentOf('supplement-2026', 'Supplementary <prospectus>', '0.8 MB', cover('supplement')),
]);

test('a post naming two documents is one row, with a link to each file under its teaser text, each with its title, type and size', async () => {
  const html = await presentationHtml('rows', { posts: [ISSUE], options: {} }, context(), { getEntry, getImage });
  assert.equal((html.match(/<article class="kz-content-row"/g) ?? []).length, 1);
  assert.ok(html.includes('<h3 class="kz-content-heading" data-konzilo-type="heading-5"><a class="kz-content-link" href="/reports/share-issue-2026/">Share issue 2026</a></h3>'));
  assert.ok(html.includes('<p class="kz-content-text" data-konzilo-type="small">New shares.</p><ul class="kz-content-documents" data-konzilo-type="small" role="list">'
    + '<li><a class="kz-content-document" href="/documents/prospectus-2026.pdf"><span class="kz-content-document-title">Prospectus</span> <span class="kz-content-file">PDF, 2.4 MB</span></a></li>'
    + '<li><a class="kz-content-document" href="/documents/supplement-2026.pdf"><span class="kz-content-document-title">Supplementary &lt;prospectus&gt;</span> <span class="kz-content-file">PDF, 0.8 MB</span></a></li>'
    + '</ul></div></article>'), html);
});

test('with pictures, a post without a teaser picture takes its first document\'s cover, whole at its own proportions, and a post with neither the plate', async () => {
  const ctx = context();
  const r = ctx.design.resolved;
  const pictured = report('annual-report', { headline: 'Annual report', date: new Date('2026-03-01T08:00:00Z'), image: { src: { name: 'harbour', width: 1200, height: 800 }, alt: 'A harbour' } }, [documentOf('annual-2025', 'Annual report 2025', '4.1 MB', cover('annual'))]);
  const bare = report('notice', { headline: 'A notice', date: new Date('2026-02-01T08:00:00Z') }, [documentOf('notice', 'Notice', '0.1 MB')]);
  const open = report('closed-issue', { headline: 'A closed issue', date: new Date('2025-11-01T08:00:00Z') }, [documentOf('closed', 'Prospectus', '1.0 MB', cover('closed'))], null);
  for (const place of [undefined, 'narrow']) {
    const html = await presentationHtml('rows', { posts: [ISSUE, pictured, bare, open], options: { pictures: true }, place }, ctx, { getEntry, getImage });
    const [photo] = teaserPictures(r, 'rows', 1, [1.5], { place });
    const [drawn] = teaserPictures(r, 'rows', 1, [800 / 1131], { place, covers: [true] });
    // The cover is as wide as a row's picture is beside its words, and not as wide as the row on a phone, where a photo stacks.
    assert.notEqual(drawn.sizes, photo.sizes);
    const srcset = (name, widths) => widths.map((width) => `/_astro/${name}-${width}.webp ${width}w`).join(', ');
    // The first document's cover, not the second's, linked as the headline is and marked as a cover.
    assert.ok(html.includes(`<article class="kz-content-row" data-konzilo-image-ratio="3:2"><a class="kz-content-picture" href="/reports/share-issue-2026/" aria-hidden="true" tabindex="-1" data-konzilo-cover><img src="/_astro/prospectus.webp" srcset="${srcset('prospectus', drawn.widths)}" sizes="${drawn.sizes}" width="1200" height="800" alt loading="lazy" decoding="async"></a>`), String(place));
    assert.doesNotMatch(html, /supplement\.webp/);
    // A teaser picture of its own wins over a cover, cropped as any row's picture.
    assert.ok(html.includes(`<a class="kz-content-picture" href="/reports/annual-report/" aria-hidden="true" tabindex="-1"><img src="/_astro/harbour.webp" srcset="${srcset('harbour', photo.widths)}" sizes="${photo.sizes}"`), String(place));
    // Neither: the plate; and a post with no address has its cover in a div and a headline with no link.
    assert.match(html, /<article class="kz-content-row" data-konzilo-image-ratio="3:2"><div class="kz-content-picture" data-konzilo-placeholder aria-hidden="true"><\/div><div class="kz-content-body"><h3 class="kz-content-heading" data-konzilo-type="heading-5"><a class="kz-content-link" href="\/reports\/notice\/">A notice<\/a>/);
    assert.match(html, /<div class="kz-content-picture" aria-hidden="true" data-konzilo-cover><img src="\/_astro\/closed\.webp"[^>]*><\/div><div class="kz-content-body"><h3 class="kz-content-heading" data-konzilo-type="heading-5">A closed issue<\/h3>/);
    assert.match(html, /A closed issue<\/h3>.*<a class="kz-content-document" href="\/documents\/closed\.pdf">/);
  }
  // Without pictures no cover is read, as no teaser picture is.
  let read = 0;
  const counted = report('counted', { headline: 'Counted' }, [{ ...documentOf('counted', 'Counted', '1 MB'), cover: { alt: '', get src() { read += 1; return { name: 'counted', width: 800, height: 1131 }; } } }]);
  assert.doesNotMatch(await presentationHtml('rows', { posts: [counted], options: {} }, ctx, { getEntry, getImage }), /<img/);
  assert.equal(read, 0);
});

test('group="year" groups the rows under Content Row\'s group label by the year of each post\'s date, in the order the list hands them', async () => {
  const dated = (id, date) => report(id, { headline: id, date: new Date(date) }, []);
  const posts = [dated('may', '2026-05-04T08:00:00Z'), dated('january', '2026-01-01T00:30:00Z'), dated('december', '2025-12-31T23:30:00Z'), dated('march', '2024-03-01T08:00:00Z'), report('undated', { headline: 'undated' }, [])];
  const warned = [];
  const html = await presentationHtml('rows', { posts, options: { group: 'year' } }, context({ warn: (message) => warned.push(message) }), { getEntry });
  const label = (year) => `<li class="kz-content-group" data-konzilo-content-group="${year}" data-konzilo-type="small"><span>${year}</span></li>`;
  const items = html.match(/<li class="kz-content-(?:group|item)"[^>]*>(?:<span>\d+<\/span>|<article.*?<h3[^>]*><a[^>]*>(\w+))/g).map((one) => (/<span>(\d+)/.exec(one) ?? /(\w+)$/.exec(one))[1]);
  // The year in UTC, as the core writes a post's date; a post with no date, which the core's posts all have, starts no
  // label of its own.
  assert.deepEqual(items, ['2026', 'may', 'january', '2025', 'december', '2024', 'march', 'undated']);
  assert.ok(html.startsWith(`<div class="kz-post-list" data-konzilo-presentation="rows"><ul class="kz-content-items kz-content-rows" role="list">${label(2026)}<li class="kz-content-item">`));
  assert.deepEqual(warned, []);
  // Off by default; and a value of another kind is drawn ungrouped, saying so.
  assert.doesNotMatch(await presentationHtml('rows', { posts, options: {} }, context(), { getEntry }), /kz-content-group/);
  assert.doesNotMatch(await presentationHtml('rows', { posts, options: { group: 'month' } }, context({ warn: (message) => warned.push(message) }), { getEntry }), /kz-content-group/);
  assert.match(warned[0], /by year, and it was given group="month"/);
});

test('group="year" takes each post\'s year in the site\'s time zone, which a template gives designPage()', async () => {
  const dated = (id, date) => report(id, { headline: id, date: new Date(date) }, []);
  const labels = (html) => [...html.matchAll(/data-konzilo-content-group="(\d+)"/g)].map(([, year]) => year);
  const items = (html) => html.match(/<li class="kz-content-(?:group|item)"[^>]*>(?:<span>\d+<\/span>|<article.*?<h3[^>]*><a[^>]*>(\w+))/g).map((one) => (/<span>(\d+)/.exec(one) ?? /(\w+)$/.exec(one))[1]);
  // 00:30 on 1 January 2027 in Stockholm: in 2027 there, in 2026 in UTC.
  const posts = [dated('new', '2027-01-01T08:00:00Z'), dated('midnight', '2026-12-31T23:30:00Z'), dated('autumn', '2026-11-04T23:30:00Z')];
  const warned = [];
  const zoned = await presentationHtml('rows', { posts, options: { group: 'year' } }, context({ timeZone: 'Europe/Stockholm', warn: (message) => warned.push(message) }), { getEntry });
  assert.deepEqual(items(zoned), ['2027', 'new', 'midnight', '2026', 'autumn']);
  assert.deepEqual(items(await presentationHtml('rows', { posts, options: { group: 'year' } }, context(), { getEntry })), ['2027', 'new', '2026', 'midnight', 'autumn']);
  // Whether the years stand together is reckoned in the zone too: by UTC this list is 2026, 2027, 2026, in Stockholm 2027
  // throughout, so it is grouped there and not in UTC.
  const byTitle = [dated('alpha', '2026-12-31T23:30:00Z'), dated('beta', '2027-03-01T08:00:00Z'), dated('gamma', '2026-12-31T23:45:00Z')];
  assert.deepEqual(labels(await presentationHtml('rows', { posts: byTitle, options: { group: 'year' } }, context({ timeZone: 'Europe/Stockholm', warn: (message) => warned.push(message) }), { getEntry })), ['2027']);
  assert.deepEqual(warned, []);
  assert.deepEqual(labels(await presentationHtml('rows', { posts: byTitle, options: { group: 'year' } }, context(), { getEntry })), []);
});

test('group="year": a post with no date between two of one year leaves one label for that year', async () => {
  const posts = [report('a', { headline: 'a', date: new Date('2025-06-01T08:00:00Z') }, []), report('b', { headline: 'b' }, []), report('c', { headline: 'c', date: new Date('2025-02-01T08:00:00Z') }, [])];
  const html = await presentationHtml('rows', { posts, options: { group: 'year' } }, context(), { getEntry });
  assert.equal((html.match(/class="kz-content-group"/g) ?? []).length, 1);
});

test('group="year" groups only a list whose years each stand together, as a list by date, either way; one ordered otherwise is drawn ungrouped, saying so', async () => {
  const dated = (id, date) => report(id, { headline: id, date: new Date(date) }, []);
  const labels = (html) => [...html.matchAll(/data-konzilo-content-group="(\d+)"/g)].map(([, year]) => year);
  // Oldest first, by date ascending: its years in that order.
  const oldest = [dated('a', '2024-01-01T08:00:00Z'), dated('b', '2025-03-01T08:00:00Z'), dated('c', '2025-04-01T08:00:00Z')];
  assert.deepEqual(labels(await presentationHtml('rows', { posts: oldest, options: { group: 'year' } }, context(), { getEntry })), ['2024', '2025']);
  // By title: 2026, 2025, 2026, so a year would stand twice.
  const warned = [];
  const byTitle = [dated('alpha', '2026-05-01T08:00:00Z'), dated('beta', '2025-05-01T08:00:00Z'), dated('gamma', '2026-01-01T08:00:00Z')];
  const html = await presentationHtml('rows', { posts: byTitle, options: { group: 'year' } }, context({ warn: (message) => warned.push(message) }), { getEntry });
  assert.deepEqual(labels(html), []);
  assert.equal((html.match(/<article class="kz-content-row"/g) ?? []).length, 3);
  assert.match(warned[0], /group="year".*ordered by date/);
});

test('a row\'s date is in the page\'s language, which a template gives designPage(), and words.date still overrides it', async () => {
  const post = [report('a', { headline: 'a', date: new Date('2026-10-05T08:00:00Z') }, [])];
  const time = (html) => /<time [^>]*>([^<]+)<\/time>/.exec(html)[1];
  assert.equal(time(await presentationHtml('rows', { posts: post, options: {} }, context({ language: 'sv-SE' }), { getEntry })), '5 oktober 2026');
  assert.equal(time(await presentationHtml('rows', { posts: post, options: {} }, context({ language: 'de' }), { getEntry })), '5. Oktober 2026');
  // British English where it gives none, as before.
  assert.equal(time(await presentationHtml('rows', { posts: post, options: {} }, context(), { getEntry })), '5 October 2026');
  assert.equal(time(await presentationHtml('rows', { posts: post, options: {} }, context({ language: 'sv-SE', words: { date: () => 'i höstas' } }), { getEntry })), 'i höstas');
  // A language no Intl knows stops the build, naming it.
  assert.throws(() => context({ language: 'not a tag' }), /designPage\(\) takes the page's language as a language tag/);
});

test('a row\'s date is the day in the site\'s time zone, which a template gives designPage(), and in UTC where it gives none', async () => {
  const post = [report('a', { headline: 'a', date: new Date('2026-11-04T23:30:00Z') }, [])];
  const time = (html) => /<time datetime="([^"]+)">([^<]+)<\/time>/.exec(html).slice(1);
  // 00:30 on 5 November in Stockholm: its day there, the moment itself still in UTC.
  assert.deepEqual(time(await presentationHtml('rows', { posts: post, options: {} }, context({ timeZone: 'Europe/Stockholm' }), { getEntry })), ['2026-11-04T23:30:00.000Z', '5 November 2026']);
  assert.deepEqual(time(await presentationHtml('rows', { posts: post, options: {} }, context({ language: 'sv-SE', timeZone: 'Europe/Stockholm' }), { getEntry })), ['2026-11-04T23:30:00.000Z', '5 november 2026']);
  // In UTC where it gives none, as before.
  assert.deepEqual(time(await presentationHtml('rows', { posts: post, options: {} }, context(), { getEntry })), ['2026-11-04T23:30:00.000Z', '4 November 2026']);
  assert.deepEqual(time(await presentationHtml('rows', { posts: post, options: {} }, context({ language: 'sv-SE' }), { getEntry })), ['2026-11-04T23:30:00.000Z', '4 november 2026']);
  // A site's own words.date still writes it.
  assert.equal(time(await presentationHtml('rows', { posts: post, options: {} }, context({ timeZone: 'Europe/Stockholm', words: { date: () => 'i höstas' } }), { getEntry }))[1], 'i höstas');
  // A zone no Intl knows stops the build, naming it.
  assert.throws(() => context({ timeZone: 'Europe/Nowhere' }), /designPage\(\) takes the site's time zone by its IANA name, such as Europe\/Stockholm, .*not "Europe\/Nowhere"/);
});
