// What copying from another language's form writes into a form, on a site in several languages
// (ADR 0064): the fields that hold a post's words and pictures, the core's own among them, from the
// values Sveltia holds of each language, flat; only those empty in the form copied into unless the
// editor asks to write over the others; never a field the same in every language, nor an address.

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { cmsConfig } from '../src/cms/config.js';
import { applyCopy, copyPlan } from '../src/cms/copy/plan.js';
import { twoLanguages } from './lib/two-languages.js';

const config = cmsConfig(twoLanguages(), { forgejo: 'http://localhost:1', repository: 'a/b', clientId: 'c', site: 'http://localhost:2' });
const fields = config.collections.find((one) => one.name === 'articles').fields;

// The English article as Sveltia holds its values, flat.
const ENGLISH = Object.freeze({
  'group-name.title': 'Lamps on the quay',
  'group-name.breadcrumb': '',
  'group-name.slug': 'lamps-on-the-quay',
  'group-status.status': 'published',
  'group-status.date': '2026-10-20T08:00:00Z',
  'group-set.translationsTogether': true,
  'image.src': '../../media/lamps-on-the-quay-737b017c8a.webp',
  'image.alt': 'A row of lamps along a quay at dusk',
  'group-terms.authors.0': 'en-GB/mira-lund',
  'group-terms.category': 'en-GB/harbours',
  'group-headline.eyebrow': '',
  'group-headline.headline': 'Lamps on the quay',
  'group-headline.subheadline': '',
  standfirst: 'Every lamp on the quay is lit by hand at dusk.',
  body: 'Every lamp on the quay is lit by hand at dusk.\n\n![A lamp](/media/lamp.webp)\n\nAlong [the harbours](/en/category/harbours/).',
  'teaser.headline': 'Lit by hand',
  'teaser.text': 'Every lamp on the quay, at dusk.',
  'search.canonical': '/en/lamps/',
  'search.noindex': true,
  'otherAddresses.0.address': '/lamps/',
  'otherAddresses.0.answer': 301,
});

// A Swedish translation just turned on: its status a draft, and nothing written.
const fresh = () => ({ 'group-name.title': '', 'group-name.slug': '', 'group-status.status': 'draft', body: '' });

const keys = (plan) => plan.map((unit) => unit.key);

describe('copying from another language', () => {
  test('copies a whole post\'s words and pictures, the core\'s own fields among them, into an empty translation', () => {
    const plan = copyPlan({ fields, source: ENGLISH, target: fresh() });
    assert.deepEqual(keys(plan), ['group-name.title', 'image', 'group-headline.headline', 'standfirst', 'body', 'teaser.headline', 'teaser.text']);
    assert.equal(plan.some((unit) => unit.over), false);
  });

  test('leaves the slug, which follows the title, the status and its moment, and every address', () => {
    const plan = copyPlan({ fields, source: ENGLISH, target: fresh() });
    for (const left of ['group-name.slug', 'group-status.status', 'group-status.date', 'search.canonical', 'search.noindex', 'otherAddresses']) {
      assert.equal(keys(plan).includes(left), false, left);
    }
  });

  // A term's slug is its own in each language, made from its name there (ADR 0042).
  test('copies a term\'s name and description, and leaves its slug, which follows its name', () => {
    const terms = config.collections.find((one) => one.name === 'categories').fields;
    const plan = copyPlan({ fields: terms, source: { name: 'Harbours', slug: 'harbours', description: 'Where the boats rest.' }, target: { name: '', slug: '' } });
    assert.deepEqual(keys(plan), ['name', 'description']);
  });

  test('never offers a field the same in every language', () => {
    for (const keyPath of ['group-set', 'group-terms']) assert.deepEqual(copyPlan({ fields, source: ENGLISH, target: fresh(), keyPath }), []);
  });

  test('copies one field, or one group, alone', () => {
    assert.deepEqual(keys(copyPlan({ fields, source: ENGLISH, target: fresh(), keyPath: 'body' })), ['body']);
    assert.deepEqual(keys(copyPlan({ fields, source: ENGLISH, target: fresh(), keyPath: 'group-headline' })), ['group-headline.headline']);
    assert.deepEqual(keys(copyPlan({ fields, source: ENGLISH, target: fresh(), keyPath: 'image' })), ['image']);
  });

  test('marks a field that holds something of its own as written over, and one that holds the same as nothing to do', () => {
    const target = { ...fresh(), 'group-headline.headline': 'Lyktorna på kajen', standfirst: ENGLISH.standfirst };
    const plan = copyPlan({ fields, source: ENGLISH, target });
    assert.deepEqual(plan.filter((unit) => unit.over).map((unit) => unit.label), ['Main headline']);
    assert.equal(keys(plan).includes('standfirst'), false);
  });

  test('names each field by its label, a field within another by both', () => {
    const plan = copyPlan({ fields, source: { 'sharing.title': 'Lamps' }, target: {} });
    assert.deepEqual(plan.map((unit) => unit.label), ['Sharing: Title']);
  });

  test('writes the fields it is given, an image with its alt text, and leaves nothing of what they held', () => {
    const target = { ...fresh(), 'image.src': '../../media/other.webp', 'image.alt': 'En annan', 'image.focalPoint.x': 0.2 };
    const plan = copyPlan({ fields, source: ENGLISH, target, keyPath: 'image' });
    applyCopy(target, plan);
    assert.equal(target['image.src'], ENGLISH['image.src']);
    assert.equal(target['image.alt'], ENGLISH['image.alt']);
    assert.equal('image.focalPoint.x' in target, false);
    assert.equal(target['group-status.status'], 'draft');
  });

  test('gives a body as it was, its blocks, images and links', () => {
    const target = fresh();
    applyCopy(target, copyPlan({ fields, source: ENGLISH, target, keyPath: 'body' }));
    assert.equal(target.body, ENGLISH.body);
  });
});
