// A key in a source file that nothing declares: the file is published as before without its
// value, which stays in the file, and a warning names the key, once per key, at every build while
// the file holds it. A key the core itself reads is never one.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { run, sourcePost, written } from './lib/intake.js';

const site = {
  language: 'en_GB',
  types: {
    story: {
      label: 'Article',
      plural: 'Articles',
      collection: 'articles',
      address: '/{slug}/',
      elements: ['paragraph'],
      fields: { date: {}, excerpt: {}, mood: { label: 'Mood', type: 'string', control: 'text' }, tags: { taxonomy: 'tag' } },
    },
  },
  taxonomies: { tag: { label: 'Tag', plural: 'Tags', collection: 'tags', address: '/tag/{slug}/' } },
  menus: { main: { label: 'Main' } },
};

const FILE = 'articles/aaaaaaaaaaaa.md';
const article = (fields = {}) => sourcePost({ title: 'An article', slug: 'an-article', status: 'published', ...fields }, 'Text.');
const undeclared = (result) => result.warnings.filter((one) => one.name === 'warning.key-undeclared');

test('a post whose file holds a key nothing declares is published live without it, with a warning naming the key', () => {
  const source = article({ colour: 'red' });
  const result = run({ [FILE]: source }, site);
  assert.deepEqual(result.refusals, []);
  assert.equal(result.posts[0].state, 'live');
  const content = written(result)['articles/an-article.md'];
  assert.doesNotMatch(content, /colour/);
  const [warning, ...more] = undeclared(result);
  assert.deepEqual(more, []);
  assert.equal(warning.file, FILE);
  assert.equal(warning.post.id, 'aaaaaaaaaaaa');
  assert.deepEqual(warning.values, { key: 'colour' });
  assert.match(warning.reason, /‘colour’/);
  assert.match(warning.reason, /kept in the file/);
});

test('a post with two such keys shows two warnings, one per key, in the file\'s order', () => {
  const result = run({ [FILE]: article({ colour: 'red', size: 3 }) }, site);
  assert.deepEqual(undeclared(result).map((one) => one.values.key), ['colour', 'size']);
});

test('a field the site description drops is warned of while a file holds it, and shown again once it is declared again', () => {
  const source = article({ mood: 'calm' });
  const { mood: _, ...fields } = site.types.story.fields;
  const dropped = run({ [FILE]: source }, { ...site, types: { story: { ...site.types.story, fields } } });
  assert.equal(dropped.posts[0].state, 'live');
  assert.doesNotMatch(written(dropped)['articles/an-article.md'], /mood/);
  assert.deepEqual(undeclared(dropped).map((one) => one.values.key), ['mood']);
  const again = run({ [FILE]: source }, site);
  assert.match(written(again)['articles/an-article.md'], /^mood: "calm"$/m);
  assert.deepEqual(undeclared(again), []);
});

test('taking the key out of the file ends the warning at the next build', () => {
  const first = run({ [FILE]: article({ colour: 'red' }) }, site);
  assert.equal(undeclared(first).length, 1);
  const next = run({ [FILE]: article() }, site, { ledger: JSON.parse(written(first)['.post-ids.json']) });
  assert.deepEqual(undeclared(next), []);
});

test('no key the core itself reads from a post\'s file is warned of', () => {
  const several = { ...site, language: undefined, languages: ['en_GB', 'sv_SE'], images: { smallestWidth: 400, displayWidth: 1280 } };
  const guides = { label: 'Guide', plural: 'Guides', collection: 'guides', hierarchical: true, address: '/guides/{path}/', elements: ['paragraph'], fields: { seo: {} } };
  const result = run({
    'articles/en-GB/aaaaaaaaaaaa.md': article({
      date: '2026-11-01T08:00:00Z',
      excerpt: 'An excerpt.',
      mood: 'calm',
      otherAddresses: [{ address: '/old/' }],
      translationKey: 'aaaaaaaaaaaa',
      translationsTogether: false,
      originalAddress: 'https://news.example.com/17',
    }),
    'articles/sv-SE/aaaaaaaaaaaa.md': article({ translationsTogether: false }),
    'articles/en-GB/bbbbbbbbbbbb.md': article({ slug: 'from-a-feed', feed: { item: 'tag:news.example.com,2026:17', version: 'v1' } }),
    'guides/en-GB/pppppppppppp.md': sourcePost({ title: 'Top', slug: 'top', status: 'published', search: { title: 'Top' }, sharing: { title: 'Top' }, structured: { schema: 'WebPage' } }, 'Text.'),
    'guides/en-GB/qqqqqqqqqqqq.md': sourcePost({ title: 'Below', slug: 'below', status: 'published', parent: 'pppppppppppp' }, 'Text.'),
  }, { ...several, types: { ...site.types, guide: guides } });
  assert.deepEqual(result.refusals, []);
  assert.deepEqual(undeclared(result), []);
});

test('a key a type does not read is one nothing declares: a parent outside a hierarchical type, the search and sharing fields\' groups in a type without them', () => {
  const result = run({ [FILE]: article({ parent: 'bbbbbbbbbbbb', search: { title: 'A' } }) }, site);
  assert.deepEqual(undeclared(result).map((one) => one.values.key), ['parent', 'search']);
});

test('a term\'s file with a key nothing declares is published without it, with a warning naming the file and the key', () => {
  const result = run({ [FILE]: article({ tags: ['tttttttttttt'] }), 'tags/tttttttttttt.json': { name: 'Harbour', slug: 'harbour', description: 'Boats.', colour: 'blue', parent: 'ssssssssssss' } }, site);
  assert.deepEqual(result.refusals, []);
  assert.equal(written(result)['tags/harbour.json'], `${JSON.stringify({ name: 'Harbour', description: 'Boats.' }, null, 2)}\n`);
  assert.deepEqual(undeclared(result).map(({ file, post, values }) => ({ file, post, values })), [
    { file: 'tags/tttttttttttt.json', post: undefined, values: { key: 'colour' } },
    { file: 'tags/tttttttttttt.json', post: undefined, values: { key: 'parent' } },
  ]);
});

test('a menu\'s file, and an entry in it, with a key nothing declares is published without it, with a warning naming the file, the entry and the key', () => {
  const menu = { items: [{ title: 'Home', url: '/', icon: 'house', items: [{ title: 'News', url: '/news/', icon: 'paper' }] }], colour: 'blue' };
  const result = run({ 'menus/main.json': menu }, site);
  assert.deepEqual(result.refusals, []);
  assert.deepEqual(JSON.parse(written(result)['menus/main.json']), { items: [{ title: 'Home', url: '/', items: [{ title: 'News', url: '/news/' }] }] });
  assert.deepEqual(undeclared(result).map(({ file, entry, values }) => ({ file, entry, values })), [
    { file: 'menus/main.json', entry: undefined, values: { key: 'colour' } },
    { file: 'menus/main.json', entry: '1', values: { key: 'icon' } },
    { file: 'menus/main.json', entry: '1.1', values: { key: 'icon' } },
  ]);
});

test('redirects.json with a key beside its rules and their released addresses, and a rule with one, publishes as before without it, with a warning naming the file, the entry and the key', () => {
  const result = run({ 'redirects.json': { rules: [{ from: '/old/', to: '/new/', status: 301, note: 'moved' }], released: [], owner: 'Kim' } }, site);
  assert.deepEqual(result.refusals, []);
  assert.deepEqual(JSON.parse(written(result)['redirects.json']), { rules: [{ from: '/old/', to: '/new/', status: 301 }] });
  assert.deepEqual(undeclared(result).map(({ file, entry, values }) => ({ file, entry, values })), [
    { file: 'redirects.json', entry: undefined, values: { key: 'owner' } },
    { file: 'redirects.json', entry: '1', values: { key: 'note' } },
  ]);
});

test('redirects.json given as a bare list of rules warns of a rule\'s key nothing declares, and publishes the rule without it', () => {
  const result = run({ 'redirects.json': [{ from: '/old/', to: '/new/', status: 301, note: 'moved' }] }, site);
  assert.deepEqual(result.refusals, []);
  assert.deepEqual(JSON.parse(written(result)['redirects.json']), { rules: [{ from: '/old/', to: '/new/', status: 301 }] });
  assert.deepEqual(undeclared(result).map(({ file, entry, values }) => ({ file, entry, values })), [{ file: 'redirects.json', entry: '1', values: { key: 'note' } }]);
});

test('services.json with a key beside its services publishes as before without it, with a warning naming the file and the key; a service\'s own other key is still refused', () => {
  const service = { id: 'pixel', name: 'Pixel', category: 'marketing', provider: { name: 'P Inc', country: 'IE', privacyPolicy: 'https://p.example.com/privacy' }, purpose: 'Counts visits.', storage: [], hosts: { images: ['https://pixel.example.com'] } };
  const result = run({ 'services.json': { services: [service], owner: 'Kim' } }, site);
  assert.deepEqual(result.refusals, []);
  assert.ok(result.files.some(({ path, contents }) => path === 'consent.json' && contents.includes('pixel.example.com')));
  assert.deepEqual(undeclared(result).map(({ file, values }) => ({ file, values })), [{ file: 'services.json', values: { key: 'owner' } }]);
  const refused = run({ 'services.json': { services: [{ ...service, colour: 'red' }] } }, site);
  assert.deepEqual(refused.refusals.map((one) => one.name), ['refusal.service-part']);
  assert.deepEqual(undeclared(refused), []);
});

test('settings.json with a key nothing declares, at its top, in a group, a group\'s part or its part per type, publishes as before without it, with a warning naming the file, the setting and the key', () => {
  const declaring = { ...site, settings: { seats: { label: 'Seats', type: 'integer', control: 'number' } } };
  const settings = { title: 'The Lantern', seats: 40, colour: 'blue', search: { separator: '|', shade: 'dark', publisher: { name: 'Lantern AB', motto: 'Light' }, types: { story: { schema: 'NewsArticle', tone: 'calm' }, poem: {} } } };
  const result = run({ 'settings.json': settings }, declaring);
  assert.deepEqual(result.refusals, []);
  const published = JSON.parse(written(result)['settings.json']);
  assert.equal(published.seats, 40);
  assert.equal(published.search.separator, '|');
  assert.equal(published.colour, undefined);
  assert.equal(published.search.shade, undefined);
  assert.deepEqual(undeclared(result).map(({ file, setting, values }) => ({ file, setting, values })), [
    { file: 'settings.json', setting: undefined, values: { key: 'colour' } },
    { file: 'settings.json', setting: 'search', values: { key: 'shade' } },
    { file: 'settings.json', setting: 'search.publisher', values: { key: 'motto' } },
    { file: 'settings.json', setting: 'search.types', values: { key: 'poem' } },
    { file: 'settings.json', setting: 'search.types.story', values: { key: 'tone' } },
  ]);
});
