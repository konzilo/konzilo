// A term's page in each language of a site in several (ADR 0042): the term stays one term, with a
// name and a slug in each language, its slug made from its name there, and its page stands under
// each language's prefix, at its taxonomy's address in that language, while a published post in
// that language holds it, or a term below it.

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { run, sourcePost, written } from './lib/intake.js';

const site = {
  languages: ['sv_SE', 'en_GB'],
  images: { smallestWidth: 400, displayWidth: 1280 },
  types: {
    story: {
      label: 'A',
      plural: 'As',
      collection: 'articles',
      address: { sv_SE: '/artiklar/{slug}/', en_GB: '/articles/{slug}/' },
      elements: ['paragraph'],
      fields: { categories: { taxonomy: 'category' }, topics: { taxonomy: 'topic' } },
    },
    news: {
      label: 'N',
      plural: 'Ns',
      collection: 'news',
      address: '/nytt/{category}/{slug}/',
      elements: ['paragraph'],
      fields: { category: { taxonomy: 'category', most: 1, required: true } },
    },
  },
  taxonomies: {
    category: { label: 'C', plural: 'Cs', collection: 'categories', hierarchical: true, address: { sv_SE: '/kategori/{path}/', en_GB: '/category/{path}/' } },
    topic: { label: 'T', plural: 'Ts', collection: 'topics', address: '/topic/{slug}/' },
  },
};

const story = (fields, body = 'Text.') => sourcePost({ status: 'published', ...fields }, body);

// A Swedish and an English article that hold the category Harbours, below Places, and the topic
// Lamps; and an English article alone that holds the topic Ferries.
const files = {
  'articles/sv-SE/lantern00000.md': story({ title: 'Om lyktorna', slug: 'om-lyktorna', categories: ['harbourharbo'], topics: ['lampslampsla'] }, 'Se [hamnarna](konzilo:harbourharbo).'),
  'articles/en-GB/lantern00000.md': story({ title: 'About the lamps', slug: 'about-the-lamps', categories: ['harbourharbo'], topics: ['lampslampsla'] }, 'See [the harbours](konzilo:harbourharbo) and [ferries](konzilo:ferryferryfe).'),
  'articles/en-GB/ferry0000000.md': story({ title: 'The ferry', slug: 'the-ferry', topics: ['ferryferryfe'] }),
  'categories/sv-SE/placesplaces.json': { name: 'Platser' },
  'categories/en-GB/placesplaces.json': { name: 'Places' },
  'categories/sv-SE/harbourharbo.json': { name: 'Hamnar', parent: 'placesplaces' },
  'categories/en-GB/harbourharbo.json': { name: 'Harbours', parent: 'placesplaces' },
  'topics/sv-SE/lampslampsla.json': { name: 'Lyktor' },
  'topics/en-GB/lampslampsla.json': { name: 'Lamps' },
  'topics/sv-SE/ferryferryfe.json': { name: 'Färjor' },
  'topics/en-GB/ferryferryfe.json': { name: 'Ferries' },
  'settings.json': { title: { sv_SE: 'Lyktan', en_GB: 'The Lantern' } },
};

const pages = (result) => Object.fromEntries(result.termPages.map(({ file, address, title }) => [file, { address, title }]));

describe('a term\'s page in each language', () => {
  const result = run(files, site);

  test('stands under each language\'s prefix, at its taxonomy\'s address there and its slug made from its name there', () => {
    assert.deepEqual(result.refusals, []);
    assert.deepEqual(result.warnings, []);
    assert.deepEqual(pages(result)['categories/sv-SE/harbourharbo.json'], { address: '/sv/kategori/platser/hamnar/', title: 'Hamnar' });
    assert.deepEqual(pages(result)['categories/en-GB/harbourharbo.json'], { address: '/en/category/places/harbours/', title: 'Harbours' });
    assert.deepEqual(pages(result)['topics/sv-SE/lampslampsla.json'], { address: '/sv/topic/lyktor/', title: 'Lyktor' });
    assert.deepEqual(pages(result)['topics/en-GB/lampslampsla.json'], { address: '/en/topic/lamps/', title: 'Lamps' });
  });

  test('has no page, and no file, in a language no published post holds it in', () => {
    assert.deepEqual(pages(result)['topics/en-GB/ferryferryfe.json'], { address: '/en/topic/ferries/', title: 'Ferries' });
    assert.equal(pages(result)['topics/sv-SE/ferryferryfe.json'], undefined);
    assert.equal(Object.keys(written(result)).some((path) => path.startsWith('topics/sv-SE/farjor') || path.startsWith('topics/sv-SE/ferries')), false);
  });

  test('has its file in each language named by its slug there, its parent by its parent\'s, tied by a key they share', () => {
    const swedish = JSON.parse(written(result)['categories/sv-SE/hamnar.json']);
    const english = JSON.parse(written(result)['categories/en-GB/harbours.json']);
    assert.equal(swedish.name, 'Hamnar');
    assert.equal(swedish.parent, 'sv-SE/platser');
    assert.equal(english.parent, 'en-GB/places');
    assert.match(swedish.translationKey, /^[0-9a-f]{16}$/);
    assert.equal(english.translationKey, swedish.translationKey);
    assert.notEqual(JSON.parse(written(result)['categories/sv-SE/platser.json']).translationKey, swedish.translationKey);
    assert.deepEqual(Object.keys(swedish), ['name', 'parent', 'translationKey']);
  });

  test('is named by a post in its language by its slug there', () => {
    assert.match(written(result)['articles/sv-SE/om-lyktorna.md'], /\ncategories: \["sv-SE\/hamnar"\]\ntopics: \["sv-SE\/lyktor"\]\n/);
    assert.match(written(result)['articles/en-GB/about-the-lamps.md'], /\ncategories: \["en-GB\/harbours"\]\ntopics: \["en-GB\/lamps"\]\n/);
  });

  test('is where an internal link to it leads, in the linking post\'s language, and a link to it in a language where it has none is its text', () => {
    assert.match(written(result)['articles/sv-SE/om-lyktorna.md'], /\[hamnarna\]\(\/sv\/kategori\/platser\/hamnar\/\)/);
    assert.match(written(result)['articles/en-GB/about-the-lamps.md'], /\[the harbours\]\(\/en\/category\/places\/harbours\/\) and \[ferries\]\(\/en\/topic\/ferries\/\)/);
    const linked = run({ ...files, 'articles/sv-SE/lantern00000.md': story({ title: 'Om lyktorna', slug: 'om-lyktorna', categories: ['harbourharbo'] }, 'Se [färjorna](konzilo:ferryferryfe).') }, site);
    assert.match(written(linked)['articles/sv-SE/om-lyktorna.md'], /\nSe färjorna\.\n/);
    assert.deepEqual(linked.warnings.map(({ name }) => name), ['warning.link-no-page']);
  });

  test('keeps the slug its files hold, a slug of its own in each language', () => {
    const kept = run({
      ...files,
      'categories/sv-SE/harbourharbo.json': { name: 'Hamnar', slug: 'harbours', parent: 'placesplaces' },
      'categories/en-GB/harbourharbo.json': { name: 'Harbours', slug: 'harbours', parent: 'placesplaces' },
    }, site);
    assert.equal(pages(kept)['categories/sv-SE/harbourharbo.json'].address, '/sv/kategori/platser/harbours/');
    assert.ok(written(kept)['categories/sv-SE/harbours.json']);
  });

  test('has the main language\'s slug, and its name, with a warning, where its name lacks a translation', () => {
    const lacking = run({ ...files, 'topics/en-GB/lampslampsla.json': {} }, site);
    assert.deepEqual(lacking.refusals, []);
    assert.equal(pages(lacking)['topics/en-GB/lampslampsla.json'].address, '/en/topic/lyktor/');
    assert.equal(JSON.parse(written(lacking)['topics/en-GB/lyktor.json']).name, 'Lyktor');
    assert.deepEqual(lacking.warnings.map(({ name, reason }) => [name, reason]), [['warning.term-translation', 'the term ‘Lyktor’ has no name in English (UK), so it shows the main language’s']]);
  });

  test('has a slug of its own within its language, and two terms with one there refuse the posts that hold the later', () => {
    const twice = run({
      ...files,
      'topics/sv-SE/othersothers.json': { name: 'Lyktor' },
      'topics/en-GB/othersothers.json': { name: 'Others' },
      'articles/sv-SE/others000000.md': story({ title: 'Annat', slug: 'annat', topics: ['othersothers'] }),
      'articles/en-GB/others000000.md': story({ title: 'Other', slug: 'other', topics: ['othersothers'] }),
    }, site);
    assert.deepEqual(twice.refusals.map(({ name, file }) => [name, file]), [['refusal.term-slug-twice', 'articles/sv-SE/others000000.md']]);
    assert.match(twice.refusals[0].reason, /has the slug ‘lyktor’,/);
    assert.equal(pages(twice)['topics/sv-SE/lampslampsla.json'].address, '/sv/topic/lyktor/');
  });

  test('keeps the key a term\'s source files give', () => {
    const keyed = run({
      ...files,
      'topics/sv-SE/lampslampsla.json': { name: 'Lyktor', translationKey: '0123456789abcdef' },
      'topics/en-GB/lampslampsla.json': { name: 'Lamps', translationKey: '0123456789abcdef' },
    }, site);
    assert.deepEqual(keyed.warnings, []);
    assert.equal(JSON.parse(written(keyed)['topics/en-GB/lamps.json']).translationKey, '0123456789abcdef');
  });

  test('gives a post\'s address that holds it its path in the post\'s language', () => {
    const news = run({
      ...files,
      'news/sv-SE/quayquayquay.md': story({ title: 'Kajen', slug: 'kajen', category: 'harbourharbo' }),
      'news/en-GB/quayquayquay.md': story({ title: 'The quay', slug: 'the-quay', category: 'harbourharbo' }),
    }, site);
    assert.deepEqual(news.refusals, []);
    const addresses = Object.fromEntries(news.posts.map(({ file, address }) => [file, address]));
    assert.equal(addresses['news/sv-SE/quayquayquay.md'], '/sv/nytt/platser/hamnar/kajen/');
    assert.equal(addresses['news/en-GB/quayquayquay.md'], '/en/nytt/places/harbours/the-quay/');
  });

  test('moves with a changed slug, its page and the addresses of the posts that hold it in that language, leaving redirects', () => {
    const before = run({ ...files, 'news/sv-SE/quayquayquay.md': story({ title: 'Kajen', slug: 'kajen', category: 'harbourharbo' }) }, site);
    const after = run({
      ...files,
      'categories/sv-SE/harbourharbo.json': { name: 'Hamnarna', parent: 'placesplaces' },
      'news/sv-SE/quayquayquay.md': story({ title: 'Kajen', slug: 'kajen', category: 'harbourharbo' }),
    }, site, { ledger: before.ledger });
    assert.deepEqual(after.refusals, []);
    assert.equal(pages(after)['categories/sv-SE/harbourharbo.json'].address, '/sv/kategori/platser/hamnarna/');
    assert.equal(pages(after)['categories/en-GB/harbourharbo.json'].address, '/en/category/places/harbours/');
    const rules = JSON.parse(written(after)['redirects.json']).rules;
    assert.deepEqual(rules, [{ from: '/sv/kategori/platser/hamnar/', to: '/sv/kategori/platser/hamnarna/', status: 301 }]);
    assert.match(written(after)['news/sv-SE/kajen.md'], /\noldAddresses: \["\/nytt\/platser\/hamnarna\/kajen\/","\/sv\/nytt\/platser\/hamnar\/kajen\/"\]\n/);
  });
});

describe('a term\'s page on a site in one language', () => {
  test('is where it was, its file without a key', () => {
    const one = { ...site, languages: undefined, language: 'sv_SE', types: { story: { ...site.types.story, address: '/artiklar/{slug}/' } }, taxonomies: { ...site.taxonomies, category: { ...site.taxonomies.category, address: '/kategori/{path}/' } } };
    const result = run({
      'articles/lantern00000.md': story({ title: 'Om lyktorna', slug: 'om-lyktorna', categories: ['harbourharbo'] }),
      'categories/placesplaces.json': { name: 'Platser' },
      'categories/harbourharbo.json': { name: 'Hamnar', parent: 'placesplaces' },
    }, one);
    assert.deepEqual(result.refusals, []);
    assert.deepEqual(pages(result)['categories/harbourharbo.json'], { address: '/kategori/platser/hamnar/', title: 'Hamnar' });
    assert.equal(written(result)['categories/hamnar.json'], '{\n  "name": "Hamnar",\n  "parent": "platser"\n}\n');
  });
});
