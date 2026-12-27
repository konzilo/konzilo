// How long a slug and an address may be: a made slug is cut at a word, and one given that is longer refuses its post, or
// the posts that name its term or document, alone. What is online keeps its address.

import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';

import { feedPostFile, freeOf, freeSlug } from '../src/feeds/post.js';
import { madeSlug } from '../src/format/addresses.js';
import { slugFrom } from '../src/format/article-parts.js';
import { sweepUnfinished, writeContent } from '../src/intake/content-folder.js';
import { siteDescription } from '../src/site-description.js';
import { run, sourcePost, written } from './lib/intake.js';

const description = {
  language: 'en_GB',
  images: { smallestWidth: 400, displayWidth: 1280 },
  types: {
    story: { label: 'Story', plural: 'Stories', collection: 'stories', address: '/{slug}/', elements: ['paragraph'], fields: { subjects: { taxonomy: 'subject' } } },
    leaf: { label: 'Leaf', plural: 'Leaves', collection: 'leaves', hierarchical: true, address: '/leaves/{path}/', elements: ['paragraph'] },
    report: { label: 'Report', plural: 'Reports', collection: 'reports', address: '/reports/{slug}/', elements: ['paragraph'], fields: { file: { label: 'File', type: 'document', control: 'document', most: 1 } } },
  },
  taxonomies: { subject: { label: 'Subject', plural: 'Subjects', collection: 'subjects', hierarchical: true, address: '/subjects/{path}/' } },
};
const story = (fields) => sourcePost({ status: 'published', ...fields });
const other = { 'stories/oooooooooooo.md': story({ title: 'Another', slug: 'another' }) };
const told = (result) => result.refusals.map(({ name, file, field, values }) => ({ name, file, ...(field ? { field: field.name } : {}), ...(values?.count ? { count: values.count, most: values.most } : {}) }));

// Forty words of nine letters: 399 characters as a slug.
const WORDS = Array.from({ length: 40 }, () => 'harbouras').join(' ');

describe('a slug made of a long text', () => {
  test('ends after the last whole word that 240 characters hold', () => {
    for (const make of [madeSlug, slugFrom]) {
      const made = make(WORDS);
      assert.equal(made, Array.from({ length: 24 }, () => 'harbouras').join('-'));
      assert.equal(made.length, 239);
    }
  });

  test('is whole up to 240 characters', () => {
    for (const make of [madeSlug, slugFrom]) {
      assert.equal(make('a'.repeat(240)).length, 240);
      assert.equal(make(`${'a'.repeat(200)} ${'b'.repeat(39)}`), `${'a'.repeat(200)}-${'b'.repeat(39)}`);
    }
  });

  test('is cut within a word where the word alone would take most of it away', () => {
    for (const make of [madeSlug, slugFrom]) {
      assert.equal(make('b'.repeat(300)), 'b'.repeat(240));
      assert.equal(make(`A ${'b'.repeat(300)}`), `a-${'b'.repeat(238)}`);
    }
  });

  test('has room for the number that tells it from another', () => {
    const made = slugFrom(WORDS);
    const long = 'c'.repeat(240);
    assert.equal(freeOf(long, new Set([long])), `${'c'.repeat(238)}-2`);
    assert.equal(freeOf(made, new Set([made])), `${Array.from({ length: 23 }, () => 'harbouras').join('-')}-2`);
    const taken = new Set();
    for (let one = 0; one < 120; one += 1) taken.add(freeSlug({ title: WORDS }, taken));
    assert.equal(taken.size, 120);
    assert.ok([...taken].every((slug) => slug.length <= 240));
  });
});

describe('a post', () => {
  test('whose title is long and who has no slug is published at one cut at a word', () => {
    const result = run({ ...other, 'stories/aaaaaaaaaaaa.md': story({ title: WORDS }) }, description);
    assert.deepEqual(told(result), []);
    assert.ok(Object.hasOwn(written(result), `stories/${slugFrom(WORDS)}.md`));
  });

  test('with a slug of more than 240 characters is refused alone, saying how long it is and how long it may be', () => {
    const result = run({ ...other, 'stories/aaaaaaaaaaaa.md': story({ title: 'Long', slug: 'a'.repeat(241) }) }, description);
    assert.deepEqual(told(result), [{ name: 'refusal.slug-long', file: 'stories/aaaaaaaaaaaa.md', field: 'slug', count: 241, most: 240 }]);
    assert.deepEqual(Object.keys(written(result)).filter((path) => path.startsWith('stories/')), ['stories/another.md']);
  });

  test('that is online stays at its address, however long its slug', () => {
    const slug = 'a'.repeat(234);
    const first = run({ 'stories/aaaaaaaaaaaa.md': story({ title: 'a'.repeat(234) }) }, description);
    assert.equal(first.ledger.posts.aaaaaaaaaaaa.address, `/${slug}/`);
    const again = run({ 'stories/aaaaaaaaaaaa.md': story({ title: 'a'.repeat(234) }) }, description, { ledger: first.ledger });
    assert.equal(again.ledger.posts.aaaaaaaaaaaa.address, `/${slug}/`);
  });

  test('below so many others that its address has more than 2,000 characters is refused alone, but where it is online there', () => {
    const slug = (step) => `${step}-${'a'.repeat(200)}`;
    const chain = Object.fromEntries(Array.from({ length: 11 }, (_, step) => [`leaves/page0000000${String(step).padStart(2, '0')}.md`, sourcePost({ title: `Page ${step}`, slug: slug(step), status: 'published', ...(step > 0 ? { parent: `page0000000${String(step - 1).padStart(2, '0')}` } : {}) })]));
    const result = run({ ...other, ...chain }, description);
    assert.deepEqual(told(result).map(({ name, file, most }) => [name, file, most]), [['refusal.address-long', 'leaves/page000000009.md', 2000], ['refusal.parent-refused', 'leaves/page000000010.md', undefined]]);
    const address = `/leaves/${Array.from({ length: 10 }, (_, step) => slug(step)).join('/')}/`;
    const online = run({ ...other, ...chain }, description, { ledger: { ...result.ledger, posts: { ...result.ledger.posts, page000000009: { path: `leaves${address.slice('/leaves'.length, -1)}.md`, address, taken: '2026-01-01T00:00:00Z' } } } });
    assert.deepEqual(told(online).map(({ name, file }) => [name, file]), [['refusal.address-long', 'leaves/page000000010.md']]);
  });
});

describe('a term', () => {
  const files = (topic, more = {}) => ({ ...other, 'subjects/tttttttttttt.json': topic, 'stories/aaaaaaaaaaaa.md': story({ title: 'A', slug: 'a', subjects: ['tttttttttttt'] }), ...more });

  test('with a long name and no slug has one cut at a word', () => {
    const result = run(files({ name: WORDS }), description);
    assert.deepEqual(told(result), []);
    assert.ok(Object.hasOwn(written(result), `subjects/${slugFrom(WORDS)}.json`));
  });

  test('with a slug of more than 240 characters refuses the posts that name it alone', () => {
    const result = run(files({ name: 'Long', slug: 'a'.repeat(241) }), description);
    assert.deepEqual(told(result), [{ name: 'refusal.term-slug-long', file: 'stories/aaaaaaaaaaaa.md', field: 'subjects', count: 241, most: 240 }]);
    assert.ok(Object.hasOwn(written(result), 'stories/another.md'));
  });
});

describe('a document', () => {
  test('with a slug of more than 240 characters refuses the posts that name it alone', () => {
    const entry = { title: 'Annual report', slug: 'a'.repeat(241), file: '/documents/annual-report.pdf', pages: 1 };
    const result = run({ ...other, 'document-library/d0c000000001.json': entry, 'reports/aaaaaaaaaaaa.md': sourcePost({ title: 'A report', slug: 'a-report', status: 'published', file: 'd0c000000001' }) }, description);
    assert.deepEqual(told(result), [{ name: 'refusal.document-slug-long', file: 'reports/aaaaaaaaaaaa.md', field: 'file', count: 241, most: 240 }]);
    assert.ok(Object.hasOwn(written(result), 'stories/another.md'));
  });
});

test('a file with the longest name a slug gives is written, and one left unfinished is swept', () => {
  const content = mkdtempSync(join(tmpdir(), `konzilo-slug-${process.pid}-`));
  try {
    const slug = 'a'.repeat(240);
    const result = run({ 'subjects/tttttttttttt.json': { name: 'T', slug }, 'stories/aaaaaaaaaaaa.md': story({ title: 'A', slug, subjects: ['tttttttttttt'] }) }, description);
    writeContent(content, siteDescription(description), result);
    assert.ok(existsSync(join(content, 'stories', `${slug}.md`)));
    assert.ok(existsSync(join(content, 'subjects', `${slug}.json`)));
    assert.deepEqual(readdirSync(join(content, 'stories')), [`${slug}.md`]);
    sweepUnfinished(content);
    assert.deepEqual(readdirSync(join(content, 'subjects')), [`${slug}.json`]);
  } finally {
    rmSync(content, { recursive: true, force: true });
  }
});

test('a feed\'s item with a long title is a post at a slug cut at a word', () => {
  const type = siteDescription(description).types.story;
  const file = feedPostFile({ id: '1', title: WORDS, link: null, text: '<p>A</p>', date: null }, { site: siteDescription(description), type, seen: '2026-11-03T12:00:00Z', now: '2026-11-03T12:00:00Z' });
  assert.equal(file.slug, slugFrom(WORDS));
  const kept = feedPostFile({ id: '1', title: 'Shorter now', link: null, text: '<p>A</p>', date: null }, { site: siteDescription(description), type, seen: '2026-11-03T12:00:00Z', now: '2026-11-03T12:00:00Z', slug: WORDS.replaceAll(' ', '-') });
  assert.equal(kept.slug, slugFrom(WORDS), 'one kept from before there was a limit, which no post went out with, is cut too');
});

test('a name in the site description that a file or a folder has holds at most 240 characters', () => {
  const long = `a${'b'.repeat(240)}`;
  const problems = (change) => {
    try {
      siteDescription({ ...description, ...change });
      return '';
    } catch (error) {
      return error.message;
    }
  };
  const types = (more) => ({ types: { ...description.types, story: { ...description.types.story, ...more } } });
  for (const [what, change] of [
    ['datasets', { datasets: { [long]: { label: 'D', columns: [{ name: 'a', label: 'A', type: 'string' }] } } }],
    ['menus', { menus: { [long]: { label: 'M' } } }],
    ['forms', { forms: { [long]: { label: 'F', fields: [{ name: 'a', label: 'A', kind: 'text' }] } } }],
    ['types.story.collection', types({ collection: long })],
    ['types.story.address', types({ address: `/${long}/{slug}/` })],
    ['types.story.feed', types({ feed: `/${long}/` })],
    ['taxonomies.subject.address', { taxonomies: { subject: { ...description.taxonomies.subject, address: `/${long}/{path}/` } } }],
    ['search.address', { search: { address: `/${long}/` } }],
  ]) {
    assert.match(problems(change), new RegExp(`${what}.*at most 240 characters`), what);
  }
});
