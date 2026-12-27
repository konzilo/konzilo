// A post's source file in the editor's field groups (ADR 0071): read into the groups the form
// shows, and written back with its fields flat, as content-format.md has them, whatever the
// groups.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { cmsConfig } from '../src/cms/config.js';
import { formValues, sourceFormat } from '../src/cms/groups/source.js';
import { siteDescription } from '../src/site-description.js';
import { working } from './lib/worked.js';

const description = siteDescription(JSON.parse(readFileSync(fileURLToPath(new URL('../site-template/files/site-description.json', import.meta.url)), 'utf8')));
const { groups: { 'yaml-frontmatter': groups } } = cmsConfig(description, { forgejo: 'http://git', repository: 'a/b', clientId: 'c', site: 'http://site' }).konzilo;
const format = sourceFormat(groups);

const SOURCE = `---
title: Quiet harbours
slug: quiet-harbours
status: published
date: 2026-03-01T09:00:00.000Z
headline: Quiet harbours and the lantern
topics:
  - 5f2a9c1e0b3d
search:
  noindex: true
---

The harbour at dawn.
`;

// What Sveltia's own formatter is given, which is what the file then holds.
const written = async (data) => {
  let given = null;
  await format.toFile(data, { serialize: async (fields) => { given = fields; return ''; } });
  return given;
};

test('reads a source file into the groups the form shows, with its body below', () => {
  const data = format.fromFile(SOURCE);
  assert.deepEqual(data['group-name'], { title: 'Quiet harbours', slug: 'quiet-harbours' });
  assert.deepEqual(data['group-status'], { status: 'published', date: '2026-03-01T09:00:00.000Z' });
  assert.deepEqual(data['group-headline'], { headline: 'Quiet harbours and the lantern' });
  assert.deepEqual(data['group-terms'], { topics: ['5f2a9c1e0b3d'] });
  assert.deepEqual(data.search, { noindex: true });
  assert.equal(data.body, 'The harbour at dawn.');
  assert.deepEqual(Object.keys(data), ['group-name', 'group-status', 'group-headline', 'group-terms', 'search', 'body'], 'each group in its first field\'s place, and no field twice');
});

test('writes the fields flat, as the groups hold them now, in the form\'s order, and nothing of a group', async () => {
  // As Sveltia gives a post to be written: the form's fields in its order, then the rest, which
  // here are fields of the groups, as a file written otherwise might hold them beside the groups.
  const flat = await written({
    'group-name': { title: 'Calm harbours', breadcrumb: 'Harbours', slug: 'calm-harbours' },
    'group-status': { status: 'published', date: '2026-03-01T09:00:00.000Z' },
    'group-terms': { topics: ['5f2a9c1e0b3d'] },
    'group-headline': { eyebrow: '', headline: 'Calm harbours', subheadline: '' },
    search: { noindex: true },
    body: 'The harbour at dawn.',
    date: '2026-03-01T09:00:00.000Z',
    headline: 'Quiet harbours and the lantern',
    slug: 'quiet-harbours',
    status: 'published',
    title: 'Quiet harbours',
    topics: ['5f2a9c1e0b3d'],
  });
  assert.deepEqual(Object.entries(flat), Object.entries({
    title: 'Calm harbours',
    breadcrumb: 'Harbours',
    slug: 'calm-harbours',
    status: 'published',
    date: '2026-03-01T09:00:00.000Z',
    topics: ['5f2a9c1e0b3d'],
    headline: 'Calm harbours',
    search: { noindex: true },
    body: 'The harbour at dawn.',
  }));
});

test('leaves a field emptied in its group out of the file, as an empty optional field is', async () => {
  const data = format.fromFile(SOURCE);
  data['group-terms'] = {};
  data['group-status'] = { status: 'draft', date: '' };
  const flat = await written(data);
  assert.equal(Object.hasOwn(flat, 'topics'), false);
  assert.equal(Object.hasOwn(flat, 'date'), false);
  assert.equal(flat.status, 'draft');
});

test('reads a file with no front matter as a body alone, and one with a text that is all front matter as no body', () => {
  assert.deepEqual(format.fromFile('Just words.'), { body: 'Just words.' });
  assert.deepEqual(format.fromFile('---\ntitle: Only a title\n---'), { 'group-name': { title: 'Only a title' }, body: undefined });
});

test('a post nobody could write is told as one that cannot be read, in a moment', () => {
  const heavy = {
    'refusal.source-deep': `x: ${'['.repeat(500)}${']'.repeat(500)}`,
    'refusal.source-yaml': `a: &a [${'x, '.repeat(50_000)}]\nb: [${'*a, '.repeat(1000)}]`,
    'refusal.source-key': 'x: { toString: 1 }',
  };
  for (const [name, head] of Object.entries(heavy)) assert.throws(() => format.fromFile(`---\ntitle: A\n${head}\n---\n`), new RegExp(name.replace('.', '\\.')));
  const worked = working();
  format.fromFile(`---\ntitle: A\n${Array.from({ length: 50_000 }, (_, at) => `k${at}: 1`).join('\n')}\n---\n`);
  assert.ok(worked() < 5000);
});

test('shows the rest of the editor a post\'s values flat, as they are now', () => {
  const data = format.fromFile(SOURCE);
  data['group-name'] = { title: 'Calm harbours', breadcrumb: '', slug: 'calm-harbours' };
  const values = formValues(data, groups);
  assert.equal(values.title, 'Calm harbours');
  assert.equal(values.breadcrumb, '');
  assert.equal(values.headline, 'Quiet harbours and the lantern');
  assert.equal(Object.keys(values).some((key) => key.startsWith('group-')), false);
});

// A site's own fields on a built-in type are a group of their own in the form. The built-in types'
// files are read in one format and a type of the site's own's in another, so a field of that name
// on a type of the site's own stays where it is (ADR 0071).
test('reads a site\'s own fields into their group in an article\'s file, leaves a field of that name in a file of the site\'s own type where it is, and writes both flat', async () => {
  const declared = JSON.parse(readFileSync(fileURLToPath(new URL('../site-template/files/site-description.json', import.meta.url)), 'utf8'));
  declared.types.article.fields = { rating: { label: 'Rating', type: 'integer', control: 'number' } };
  declared.types.review = { label: 'Review', plural: 'Reviews', collection: 'reviews', address: '/reviews/{slug}/', elements: ['paragraph'], fields: { rating: { label: 'Stars', type: 'integer', control: 'number' }, verdict: { label: 'Verdict', type: 'string', control: 'text' } } };
  const made = cmsConfig(siteDescription(declared), { forgejo: 'http://git', repository: 'a/b', clientId: 'c', site: 'http://site' });
  const formatOf = (collection) => sourceFormat(made.konzilo.groups[made.collections.find((one) => one.name === collection).format]);
  const written = async (format, data) => {
    let given = null;
    await format.toFile(data, { serialize: async (fields) => { given = fields; return ''; } });
    return given;
  };

  const article = formatOf('articles').fromFile(SOURCE.replace('headline:', 'rating: 4\nheadline:'));
  assert.deepEqual(article['group-own'], { rating: 4 });
  assert.equal(Object.hasOwn(article, 'rating'), false);
  const fromArticle = await written(formatOf('articles'), { ...article, 'group-own': { rating: 5 } });
  assert.equal(fromArticle.rating, 5);
  assert.equal(Object.hasOwn(fromArticle, 'group-own'), false);

  const review = formatOf('reviews').fromFile('---\ntitle: A fair\nslug: a-fair\nstatus: draft\nrating: 4\nverdict: Worth the trip\n---\n\nThe fair.\n');
  assert.equal(review.rating, 4);
  assert.equal(Object.hasOwn(review, 'group-own'), false);
  assert.deepEqual(review['group-name'], { title: 'A fair', slug: 'a-fair' });
  const fromReview = await written(formatOf('reviews'), { ...review, rating: 5 });
  assert.deepEqual([fromReview.rating, fromReview.title, fromReview.verdict], [5, 'A fair', 'Worth the trip']);
});

// Only the feed reader writes what marks a post made from a feed, whose form the editor never
// saves; a copy of one saved in the editor is a post like any other, its original's address kept
// (ADR 0079).
test('writes no mark of a post made from a feed, and keeps the address of the original', async () => {
  const data = format.fromFile(`---\ntitle: From a feed\nstatus: published\noriginalAddress: "https://news.example.com/1"\nfeed: {"item":"release-1","version":"v"}\n---\n\nText.\n`);
  const given = await written(data);
  assert.equal(given.feed, undefined);
  assert.equal(given.originalAddress, 'https://news.example.com/1');
});

// Only a data source's account writes what marks a post made from a source; a copy of one saved in
// the editor, or the post itself once its source is taken out of the site description, is a post
// like any other (ADR 0079).
test('writes no mark of a post made from a data source', async () => {
  const data = format.fromFile(`---\ntitle: From a source\nstatus: published\nsource: {"name":"exchange","item":"release-17","version":"v"}\n---\n\nText.\n`);
  const given = await written(data);
  assert.equal(given.source, undefined);
  assert.equal(given.title, 'From a source');
});

// What the field of a post's publishing set picks is saved to a file of its own, never to the post's
// (ADR 0084).
test('writes nothing of what a post\'s publishing set field picks', async () => {
  const data = format.fromFile('---\ntitle: The report\nstatus: draft\n---\n\nText.\n');
  const given = await written({ ...data, 'group-status': { ...data['group-status'], publishedWith: { added: ['pressrelease'], removed: [] } } });
  assert.equal(given.publishedWith, undefined);
  assert.equal(given.status, 'draft');
});
