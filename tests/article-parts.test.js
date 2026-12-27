// An article's parts: the core's fields for the name in breadcrumbs, the headline in its
// three parts, the standfirst and the teaser, what each falls back to when left empty
// (article-parts.js), the source's three groups of search, sharing and structured data,
// a taxonomy field that takes at most `most` terms, and the head, the summary and search,
// which follow the parts in the built-in article and in a type of the site's own that has
// a teaser.

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { headTags } from '../src/astro/search-and-sharing.js';
import { summary } from '../src/astro/summary.js';
import { fitLength, fitWidth, ownSummary, SEARCH_DESCRIPTION, SEARCH_TITLE, searchDescriptionOf, searchTitleOf, slugFrom, socialDescriptionOf, socialTitleOf, teaserHeadlineOf, teaserImageOf, teaserTextOf, textWidth } from '../src/format/article-parts.js';
import { siteDescription } from '../src/site-description.js';
import { run, sourcePost, written } from './lib/intake.js';

const declared = {
  language: 'sv_SE',
  images: { smallestWidth: 1, displayWidth: 1 },
  types: {
    // The built-in article, which has every part and the taxonomies of its own.
    article: { label: 'Artikel', plural: 'Artiklar', collection: 'articles', address: '/magasin/{slug}/', elements: ['paragraph'] },
    page: { label: 'Sida', plural: 'Sidor', collection: 'pages', address: '/{slug}/', elements: ['paragraph'] },
    canvas: { collection: 'canvases', address: '/landning/{slug}/', elements: ['paragraph'] },
    // A type of the site's own that has a teaser.
    story: { label: 'Reportage', plural: 'Reportage', collection: 'stories', address: '/reportage/{slug}/', elements: ['paragraph'], fields: { date: {}, headline: {}, eyebrow: {}, standfirst: {}, teaser: {}, seo: {} } },
  },
};
const site = siteDescription(declared);
const terms = {
  'categories/aaaaaaaaaaaa.json': { name: 'Brf', slug: 'brf' },
  'categories/bbbbbbbbbbbb.json': { name: 'Handel', slug: 'handel' },
  'topics/cccccccccccc.json': { name: 'Kameror', slug: 'kameror' },
  'authors/dddddddddddd.json': { name: 'Signe Lind', slug: 'signe-lind', description: 'Skriver om teknik.' },
};
const article = (fields, body = 'Brödtext.') => run({ 'articles/111111111111.md': sourcePost({ title: 'Arbetsnamn', slug: 'en-artikel', status: 'published', headline: 'Smarta kameror', ...fields }, body), ...terms }, site);
const fileOf = (result) => written(result)['articles/en-artikel.md'];
const reasons = (result) => result.refusals.map((one) => one.message);

describe('what each part falls back to', () => {
  const data = { title: 'Arbetsnamn', headline: 'Smarta kameror fixar integriteten', eyebrow: 'Analys', standfirst: 'Kameran ser, men den behöver inte se allt.', image: { src: 'main.webp', alt: 'En kamera' } };

  test('the teaser falls back to the eyebrow and the main headline, the standfirst and the main image', () => {
    assert.equal(teaserHeadlineOf(data), 'Analys: Smarta kameror fixar integriteten');
    assert.equal(teaserHeadlineOf({ title: 'Arbetsnamn' }), 'Arbetsnamn');
    assert.equal(teaserTextOf(data), data.standfirst);
    assert.deepEqual(teaserImageOf(data), data.image);
    const own = { ...data, teaser: { headline: 'Egen', text: 'Egen text', image: { src: 'own.webp', alt: 'Egen' } } };
    assert.equal(teaserHeadlineOf(own), 'Egen');
    assert.equal(teaserTextOf(own), 'Egen text');
    assert.deepEqual(teaserImageOf(own), own.teaser.image);
  });

  test('a page\'s and a canvas\'s teaser falls back to what the type has: its title, and no text or image of its own', () => {
    const page = { title: 'Om föreningen' };
    assert.equal(teaserHeadlineOf(page), 'Om föreningen');
    assert.equal(teaserTextOf(page), '');
    assert.equal(teaserImageOf(page), null);
    assert.equal(searchDescriptionOf(page), '');
    const own = { ...page, teaser: { headline: 'Vilka vi är', text: 'En förening vid hamnen.', image: { src: 'own.webp', alt: 'Hamnen' } } };
    assert.deepEqual([teaserHeadlineOf(own), teaserTextOf(own), teaserImageOf(own)], ['Vilka vi är', 'En förening vid hamnen.', own.teaser.image]);
  });

  test('the title tag is the teaser\'s headline cut at a word so that it, the site\'s separator and the site\'s name fit a search result', () => {
    const long = { headline: 'Så skapar säkerhetssystem affärsnytta utöver trygghet för företag och fastighetsägare i hela landet' };
    const tag = searchTitleOf(long, 'Lyktan', '–');
    assert.match(tag, /^Så skapar .*… – Lyktan$/);
    assert.ok(textWidth(tag, SEARCH_TITLE) <= SEARCH_TITLE.width, `${textWidth(tag, SEARCH_TITLE)} px`);
    assert.equal(searchTitleOf({ headline: 'Kort' }, 'Lyktan', '·'), 'Kort · Lyktan');
    assert.equal(searchTitleOf({ headline: 'Kort' }, 'Lyktan', ' | '), 'Kort | Lyktan', 'the separator\'s own spaces as one, as a template writes it');
    assert.equal(searchTitleOf({ headline: 'Kort' }, 'Lyktan', ''), 'Kort Lyktan', 'without a separator, as a template writes {{ sep }} without one');
    assert.equal(searchTitleOf({ headline: 'Kort' }, '', '–'), 'Kort', 'without the site\'s name, no separator');
  });

  test('the meta description and the sharing texts are the teaser\'s, cut to what is shown', () => {
    const text = 'Ord '.repeat(80).trim();
    assert.ok(textWidth(searchDescriptionOf({ standfirst: text }), SEARCH_DESCRIPTION) <= SEARCH_DESCRIPTION.width);
    assert.ok([...socialTitleOf({ headline: text })].length <= 55);
    assert.ok([...socialDescriptionOf({ standfirst: text })].length <= 100);
    assert.equal(fitLength('En kort text', 55), 'En kort text');
    assert.equal(fitWidth('Ordet', 1, SEARCH_TITLE), '…');
  });

  test('a slug is made as WordPress makes one', () => {
    assert.equal(slugFrom('Smarta kameror – fixar integriteten!'), 'smarta-kameror-fixar-integriteten');
    assert.equal(slugFrom('Åre, Ærø & Straße'), 'are-aero-strasse');
  });
});

describe('the intake', () => {
  test('writes every part of the built-in article in its order, the teaser with its image as a master, and its terms', () => {
    const result = article({
      date: '2026-10-01T08:00:00Z',
      image: { src: '/media/huvud.png', alt: 'En kamera' },
      breadcrumb: 'Kameror',
      eyebrow: 'Analys',
      subheadline: 'Och gör det bra',
      standfirst: 'Kameran ser.',
      authors: ['dddddddddddd'],
      category: 'aaaaaaaaaaaa',
      topics: ['cccccccccccc'],
      teaser: { image: { src: '/media/puff.png', alt: 'En puff' }, headline: 'Puffens rubrik', text: '' },
      search: { title: 'Egen titel' },
    });
    assert.deepEqual(reasons(result), []);
    assert.match(fileOf(result), /^---\ntitle: "Arbetsnamn"\ndate: 2026-10-01T08:00:00Z\nmodified: 2026-10-01T08:00:00Z\nimage: \{"src":"\.\.\/media\/huvud-[0-9a-f]{10}\.webp","alt":"En kamera"\}\nbreadcrumb: "Kameror"\neyebrow: "Analys"\nheadline: "Smarta kameror"\nsubheadline: "Och gör det bra"\nstandfirst: "Kameran ser\."\nauthors: \["signe-lind"\]\ncategory: \["brf"\]\ntopics: \["kameror"\]\nteaser: \{"image":\{"src":"\.\.\/media\/puff-[0-9a-f]{10}\.webp","alt":"En puff"\},"headline":"Puffens rubrik"\}\nseo: \{"title":"Egen titel"\}\n---\n/);
    assert.equal(written(result)['authors/signe-lind.json'], '{\n  "name": "Signe Lind",\n  "description": "Skriver om teknik."\n}\n');
    assert.ok(written(result)['categories/brf.json']);
    assert.ok(written(result)['topics/kameror.json']);
  });

  test('writes the teaser\'s image with its focal point, and refuses one that is no point, naming the teaser\'s image', () => {
    const held = article({ teaser: { image: { src: '/media/puff.png', alt: 'En puff', focalPoint: { x: 0.75, y: 0.5 } } } });
    assert.deepEqual(reasons(held), []);
    assert.match(fileOf(held), /\nteaser: \{"image":\{"src":"\.\.\/media\/puff-[0-9a-f]{10}\.webp","alt":"En puff","focalPoint":\{"x":0\.75,"y":0\.5\}\}\}\n/);
    const wrong = article({ teaser: { image: { src: '/media/puff.png', alt: 'En puff', focalPoint: { x: 0.75 } } } });
    assert.deepEqual(wrong.refusals.map(({ name, field }) => [name, field?.name]), [['refusal.focal-point', 'teaser.image']]);
  });

  test('refuses a main headline left empty, a part holding HTML and a teaser image without its alt text', () => {
    assert.ok(reasons(article({ headline: '' })).some((one) => /without the field Main headline/.test(one)));
    assert.ok(reasons(article({ eyebrow: 'An <em>eyebrow</em>' })).some((one) => /the field Eyebrow holding HTML/.test(one)));
    assert.ok(reasons(article({ teaser: { image: { src: '/media/puff.png' } } })).some((one) => /without alt text/.test(one)));
  });

  test('takes a category of one term as a text or a list, and refuses more than the field takes', () => {
    assert.match(fileOf(article({ category: 'bbbbbbbbbbbb' })), /^category: \["handel"\]$/m);
    assert.match(fileOf(article({ category: ['bbbbbbbbbbbb'] })), /^category: \["handel"\]$/m);
    assert.ok(reasons(article({ category: ['aaaaaaaaaaaa', 'bbbbbbbbbbbb'] })).some((one) => /takes at most 1 of its categories/.test(one)));
  });

  test('writes search, sharing and structured data from the source\'s three groups into one map', () => {
    const result = article({
      search: { title: 'Egen titel', noindex: true },
      sharing: { image: { src: '/media/del.png', alt: 'Delad' }, description: 'Delas så' },
      structured: { schema: 'NewsArticle' },
    });
    assert.deepEqual(reasons(result), []);
    assert.match(fileOf(result), /^seo: \{"title":"Egen titel","socialDescription":"Delas så","socialImage":"\.\.\/media\/del-[0-9a-f]{10}\.webp","socialImageAlt":"Delad","schema":"NewsArticle","noindex":true\}$/m);
  });

  // A post's structured data type is one its type offers; one it does not offer, which an
  // earlier list may have allowed, is left out, with a warning, for its type's own.
  test('leaves out a structured data type the post\'s type does not offer, with a warning, and writes the rest', () => {
    const result = article({ search: { title: 'Egen titel' }, structured: { schema: 'AboutPage' } });
    assert.deepEqual(reasons(result), []);
    assert.match(fileOf(result), /^seo: \{"title":"Egen titel"\}$/m);
    const posts = (one) => one.warnings.filter(({ post }) => post);
    assert.deepEqual(posts(result).map(({ field, reason }) => [field.name, reason]), [
      ['structured.schema', 'artiklar cannot have ‘AboutPage’ as their structured data type, so it is left out and their default applies; choose one of ‘Article’, ‘BlogPosting’ or ‘NewsArticle’'],
    ]);
    const alone = article({ structured: { schema: 'WebPage' } });
    assert.equal(/^seo:/m.test(fileOf(alone)), false);
    assert.equal(posts(alone).length, 1);
    assert.deepEqual(reasons(article({ structured: { schema: 'Happening' } })).length, 1, 'and refuses one the core does not know');
  });

  test('refuses the single map the groups replaced', () => {
    assert.ok(reasons(article({ seo: { search: { title: 'Gammal' } } })).some((one) => /cannot read the search and sharing fields/.test(one)));
  });

  test('refuses a site\'s own field named as one of the groups', () => {
    assert.throws(() => siteDescription({ ...declared, types: { page: { ...declared.types.page, fields: { search: { label: 'Sök', type: 'string', control: 'text' } } } } }), /keeps a group of the search and sharing fields under this name/);
    assert.throws(() => siteDescription({ ...declared, types: { page: { ...declared.types.page, fields: { category: { taxonomy: 'category', most: 0 } } } } }), /most: must be a whole number from 1/);
  });
});

describe('what shows an article, and a post of the site\'s own type that has a teaser', () => {
  const entry = {
    id: 'en-artikel',
    collection: 'articles',
    body: 'Brödtext som inte syns.',
    data: { title: 'Arbetsnamn', date: new Date('2026-10-01T08:00:00Z'), headline: 'Smarta kameror', eyebrow: 'Analys', standfirst: 'Kameran ser, men inte allt.' },
  };
  const tagsOf = (one, seo = {}) => headTags(
    { entry: { ...one, data: { ...one.data, seo } }, path: '/magasin/en-artikel/', settings: { title: 'Lyktan', search: { separator: '–', types: { article: { title: '{{ post.title }} {{ sep }} {{ site.title }}', description: 'Mallen', schema: 'Article' } } } }, site, origin: 'https://www.example.com', locale: 'sv_SE', languageTag: 'sv-SE' },
    { getImage: () => assert.fail('no image to make'), getEntries: async () => [] },
  );
  const value = (tags, name) => {
    const found = tags.find(({ tag, attributes }) => (name === 'title' ? tag === 'title' : Object.values(attributes ?? {}).includes(name)));
    return name === 'title' ? found?.text : found?.attributes.content ?? found?.attributes.href;
  };

  test('says in its head what its teaser shows, before the type\'s templates, and its own where it gives them', async () => {
    const tags = await tagsOf(entry);
    assert.equal(value(tags, 'title'), 'Analys: Smarta kameror – Lyktan');
    assert.equal(value(tags, 'description'), 'Kameran ser, men inte allt.');
    assert.equal(value(tags, 'og:title'), 'Analys: Smarta kameror');
    assert.equal(value(tags, 'canonical'), 'https://www.example.com/magasin/en-artikel/');
    const graph = JSON.parse(tags.at(-1).text)['@graph'];
    assert.equal(graph.find((node) => node['@type'] === 'Article').headline, 'Smarta kameror');
    const own = await tagsOf(entry, { title: 'Egen' });
    assert.equal(value(own, 'title'), 'Egen');
  });

  test('says the same in the head of a post of the site\'s own type that has a teaser', async () => {
    const story = { ...entry, id: 'ett-reportage', collection: 'stories' };
    const tags = await headTags(
      { entry: story, path: '/reportage/ett-reportage/', settings: { title: 'Lyktan', search: { separator: '–', types: { story: { title: 'Mallen', description: 'Mallen' } } } }, site, origin: 'https://www.example.com', locale: 'sv_SE', languageTag: 'sv-SE' },
      { getImage: () => assert.fail('no image to make'), getEntries: async () => [] },
    );
    assert.equal(value(tags, 'title'), 'Analys: Smarta kameror – Lyktan');
    assert.equal(value(tags, 'description'), 'Kameran ser, men inte allt.');
    assert.equal(value(tags, 'canonical'), 'https://www.example.com/reportage/ett-reportage/');
  });

  // A page and a canvas have a teaser, which falls back to the title alone, and leave what it
  // has no text for to their type's templates, by default the start of the body.
  test('says in a page\'s and a canvas\'s head what its teaser shows, its title where it has none of its own, and the type\'s template where it has no text', async () => {
    const shown = async (collection, teaser) => headTags(
      { entry: { id: 'om-oss', collection, body: 'Vi är en förening vid hamnen.', data: { title: 'Om oss', date: new Date('2026-10-01T08:00:00Z'), modified: new Date('2026-10-02T08:00:00Z'), ...(teaser ? { teaser } : {}) } }, path: '/om-oss/', settings: { title: 'Lyktan', search: { separator: '–', types: { page: { title: 'Mallen', description: 'Mallens text', socialTitle: 'Mallen', socialDescription: 'Mallens text' }, canvas: { title: 'Mallen', description: '{{ post.auto_description }}' } } } }, site, origin: 'https://www.example.com', locale: 'sv_SE', languageTag: 'sv-SE' },
      { getImage: () => assert.fail('no image to make'), getEntries: async () => [] },
    );
    const page = await shown('pages');
    assert.equal(value(page, 'title'), 'Om oss – Lyktan');
    assert.equal(value(page, 'og:title'), 'Om oss');
    assert.equal(value(page, 'description'), 'Mallens text');
    assert.equal(value(page, 'og:description'), 'Mallens text');
    const webpage = JSON.parse(page.at(-1).text)['@graph'].find((node) => node['@type'] === 'WebPage');
    assert.deepEqual([webpage.datePublished, webpage.dateModified], ['2026-10-01T08:00:00Z', '2026-10-02T08:00:00Z'], 'its date and last change in its structured data');
    const own = await shown('pages', { headline: 'Vilka vi är', text: 'En förening sedan 1902.' });
    assert.equal(value(own, 'title'), 'Vilka vi är – Lyktan');
    assert.equal(value(own, 'description'), 'En förening sedan 1902.');
    assert.equal(value(own, 'og:title'), 'Vilka vi är');
    const canvas = await shown('canvases');
    assert.equal(value(canvas, 'title'), 'Om oss – Lyktan');
    assert.equal(value(canvas, 'description'), 'Vi är en förening vid hamnen.', 'the start of its body, by the template\'s default');
  });

  test('summarises it by its excerpt, else its teaser\'s text, else its standfirst', () => {
    assert.equal(summary(entry), 'Kameran ser, men inte allt.');
    assert.equal(ownSummary({ ...entry.data, teaser: { text: 'Puffen' } }), 'Puffen');
    assert.equal(ownSummary({ excerpt: 'Utdraget', teaser: { text: 'Puffen' } }), 'Utdraget');
    assert.equal(ownSummary({ excerpt: '  ', teaser: { text: 'Puffen\n på två  rader' }, standfirst: 'Ingressen' }), 'Puffen på två rader', 'an empty one gives way, and its lines are one');
    assert.equal(ownSummary({}), '');
  });
});
