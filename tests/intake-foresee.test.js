// A waiting post checked at every build (ADR 0031): each scheduled post that waits is run through
// the intake as it would be at its moment, against the site as it will stand then, with every post
// out by then, and what would refuse it is said before the moment, flagged as foreseen.

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { useInterfaceLanguage } from '../src/cms/interface-language.js';
import { statusWords } from '../src/cms/publishing/status.js';
import { foresee } from '../src/intake/foresee.js';
import { asFiles, namedImages, NOW, run, sourcePost } from './lib/intake.js';

const site = {
  language: 'en_GB',
  images: { smallestWidth: 400, displayWidth: 1280 },
  types: {
    story: { label: 'Article', plural: 'Articles', collection: 'articles', address: '/{slug}/', elements: ['paragraph', 'form'], fields: { date: {} } },
    page: { label: 'Page', plural: 'Pages', collection: 'pages', hierarchical: true, address: '/pages/{path}/', elements: ['paragraph'] },
  },
  forms: { contact: { label: 'Contact us', fields: [{ name: 'email', label: 'Email', kind: 'email', required: true }] } },
};

const SOON = '2026-11-10T08:00:00Z';
const LATER = '2026-11-20T08:00:00Z';
const SAVED = '2026-11-01T10:00:00Z';
const scheduled = (date, fields = {}, body = 'Text.') => sourcePost({ title: 'A scheduled post', slug: 'the-news', status: 'scheduled', date, ...fields }, body);
const published = (fields = {}, body = 'Text.') => sourcePost({ title: 'A published post', slug: 'published', status: 'published', ...fields }, body);
const waitsFor = (words) => sourcePost({ title: 'A post that waits', slug: 'waits', status: 'scheduled', triggers: [[{ published: [[{ words }]], since: SAVED }]] }, '::form{name="order"}');

// The ledger the build left that read `files` at NOW, which the check goes on from.
const builtFrom = (files) => run(files, site).ledger;

// What the check foresees, by each post's source file, of the site as the build left it.
const foreseen = (files) => foresee({ files: asFiles(files), site, now: NOW, ledger: builtFrom(files), images: namedImages() });
const summary = (refusals = []) => refusals.map(({ field = null, block = null, name, foreseen: flag, at }) => ({ field: field?.name ?? null, block: block?.name ?? null, name, foreseen: flag, at }));

describe('a waiting post checked before its moment', () => {
  test('is told the address an earlier scheduled post will hold by then, and the earlier post is told nothing', () => {
    const later = 'articles/aaaaaaaaaaaa.md';
    const earlier = 'articles/zzzzzzzzzzzz.md';
    const found = foreseen({ [later]: scheduled(LATER, { title: 'The later one' }), [earlier]: scheduled(SOON, { title: 'The earlier one' }) });
    assert.deepEqual(Object.keys(found), [later]);
    assert.deepEqual(summary(found[later]), [{ field: 'slug', block: null, name: 'refusal.address-held', foreseen: true, at: LATER }]);
    assert.equal(found[later][0].values.address, '/the-news/');
    assert.equal(found[later][0].values.holder, 'The earlier one');
  });

  test('whose parent is refused is told so, by its field', () => {
    const found = foreseen({
      'pages/cccccccccccc.md': scheduled(SOON, { slug: 'below', parent: 'dddddddddddd' }),
      'pages/dddddddddddd.md': published({ title: '<b>Refused</b>', slug: 'above' }),
    });
    assert.deepEqual(summary(found['pages/cccccccccccc.md']), [{ field: 'parent', block: null, name: 'refusal.parent-refused', foreseen: true, at: SOON }]);
  });

  test('that names a form the site does not declare is told so, by its block', () => {
    const found = foreseen({ 'articles/aaaaaaaaaaaa.md': scheduled(SOON, {}, '::form{name="order"}') });
    assert.deepEqual(summary(found['articles/aaaaaaaaaaaa.md']), [{ field: null, block: 'form', name: 'refusal.form-name', foreseen: true, at: SOON }]);
  });

  test('that would pass at its moment is told nothing, nor is a post on the site now', () => {
    const found = foreseen({ 'articles/aaaaaaaaaaaa.md': scheduled(SOON), 'articles/bbbbbbbbbbbb.md': published({ title: '<b>Refused now</b>' }) });
    assert.deepEqual(found, {});
  });

  test('that waits for triggers the timeline places is checked at the moment it places them', () => {
    const found = foreseen({ 'articles/aaaaaaaaaaaa.md': waitsFor('launch'), 'articles/bbbbbbbbbbbb.md': scheduled(SOON, { title: 'The launch', slug: 'launch' }) });
    assert.deepEqual(summary(found['articles/aaaaaaaaaaaa.md']), [{ field: null, block: 'form', name: 'refusal.form-name', foreseen: true, at: SOON }]);
  });

  test('that waits for triggers nothing known tells the moment of is checked as the site stands now', () => {
    const found = foreseen({ 'articles/aaaaaaaaaaaa.md': waitsFor('launch') });
    assert.deepEqual(summary(found['articles/aaaaaaaaaaaa.md']), [{ field: null, block: 'form', name: 'refusal.form-name', foreseen: true, at: null }]);
  });

  test('in a publishing set is checked at the set\'s moment, and a member foreseen refused shows on every other as a foreseen hold (ADR 0084)', () => {
    const early = 'articles/aaaaaaaaaaaa.md';
    const late = 'articles/bbbbbbbbbbbb.md';
    const found = foreseen({
      'publishing-sets.json': { sets: [{ members: [{ post: 'aaaaaaaaaaaa' }, { post: 'bbbbbbbbbbbb' }] }] },
      [early]: scheduled(SOON, { title: 'The report', slug: 'report' }),
      [late]: scheduled(LATER, { title: 'The press release', slug: 'press' }, '::form{name="order"}'),
    });
    assert.deepEqual(summary(found[late]), [{ field: null, block: 'form', name: 'refusal.form-name', foreseen: true, at: LATER }]);
    assert.equal(found[early].length, 1);
    const [hold] = found[early];
    assert.deepEqual({ hold: hold.hold, foreseen: hold.foreseen, at: hold.at, holder: hold.holder }, { hold: true, foreseen: true, at: LATER, holder: { file: late, title: 'The press release' } });
    assert.deepEqual(hold.refusals.map(({ name }) => name), ['refusal.form-name']);
  });

  test('refused for a reason its site\'s check gives by name is told it in the interface language, as is the member it holds back', () => {
    const texts = { short: 'Empty section', what: { en: 'The section holds nothing.', sv: 'Sektionen är tom.' }, how: { en: 'Add a block.', sv: 'Lägg till ett block.' } };
    const withSection = {
      ...site,
      components: { 'site-section': { label: 'Section', form: 'container', body: 'blocks', reasons: { 'empty-section': texts } } },
      types: { ...site.types, story: { ...site.types.story, elements: ['paragraph', 'site-section'] } },
    };
    // The site's check as the intake is handed it (intake/component-checks.js).
    const components = (name, attributes, blocks) => (name === 'site-section' && blocks.length === 0 ? [{ name: 'empty-section', values: {}, texts }] : []);
    const early = 'articles/aaaaaaaaaaaa.md';
    const late = 'articles/bbbbbbbbbbbb.md';
    const files = {
      'publishing-sets.json': { sets: [{ members: [{ post: 'aaaaaaaaaaaa' }, { post: 'bbbbbbbbbbbb' }] }] },
      [early]: scheduled(SOON, { title: 'The report', slug: 'report' }),
      [late]: scheduled(LATER, { title: 'The press release', slug: 'press' }, ':::site-section\n:::'),
    };
    const found = foresee({ files: asFiles(files), site: withSection, now: NOW, ledger: run(files, withSection, { components }).ledger, images: namedImages(), components });
    const answered = JSON.parse(JSON.stringify(found));
    try {
      useInterfaceLanguage('sv');
      assert.deepEqual(statusWords({ status: 'scheduled', at: LATER, foreseen: answered[late] }).details, ['block 1 (site-section): Sektionen är tom. Lägg till ett block.']);
      assert.deepEqual(statusWords({ status: 'held-back', at: LATER, heldBy: { why: 'moment', title: 'The press release', at: LATER }, foreseen: answered[early] }).details, ['block 1 (site-section): Sektionen är tom. Lägg till ett block.']);
    } finally {
      useInterfaceLanguage('en');
    }
  });

  test('is never a draft, with a moment or without', () => {
    const draft = (date) => sourcePost({ title: 'A draft', slug: 'draft', status: 'draft', date }, '::form{name="order"}');
    assert.deepEqual(foreseen({ 'articles/aaaaaaaaaaaa.md': draft(SOON), 'articles/bbbbbbbbbbbb.md': draft(undefined) }), {});
  });
});

describe('a waiting coming version checked before its moment (ADR 0098)', () => {
  const page = 'articles/aaaaaaaaaaaa.md';
  const version = 'articles-coming/cccccccccccc.md';
  const press = 'articles/bbbbbbbbbbbb.md';
  const together = { 'publishing-sets.json': { sets: [{ members: [{ post: 'cccccccccccc' }, { post: 'bbbbbbbbbbbb' }] }] } };
  const coming = (fields = {}, body = 'Text.') => sourcePost({ title: 'The offer', slug: 'offer', status: 'scheduled', versionOf: 'aaaaaaaaaaaa', ...fields }, body);
  const thePage = published({ title: 'The offer', slug: 'offer' });

  test('is told what would refuse it at its moment, with its post replaced by it, under its own path, and its post is told nothing', () => {
    const found = foreseen({ [page]: thePage, [version]: coming({ moment: SOON }, '::form{name="order"}') });
    assert.deepEqual(Object.keys(found), [version]);
    assert.deepEqual(summary(found[version]), [{ field: null, block: 'form', name: 'refusal.form-name', foreseen: true, at: SOON }]);
  });

  test('in a publishing set is checked at the set\'s moment, and is told of the new post that would be refused then', () => {
    const found = foreseen({ ...together, [page]: thePage, [version]: coming({ moment: SOON }), [press]: scheduled(LATER, { title: 'The press release', slug: 'press' }, '::form{name="order"}') });
    assert.deepEqual(Object.keys(found).sort(), [press, version].sort());
    const [hold] = found[version];
    assert.deepEqual({ hold: hold.hold, foreseen: hold.foreseen, at: hold.at, holder: hold.holder }, { hold: true, foreseen: true, at: LATER, holder: { file: press, title: 'The press release' } });
    assert.deepEqual(hold.refusals.map(({ name }) => name), ['refusal.form-name']);
  });

  test('that would be refused at its set\'s moment shows on the new post as a foreseen hold, named by its post\'s title as a coming version', () => {
    const found = foreseen({ ...together, [page]: thePage, [version]: coming({ moment: LATER, title: 'The offer, open' }, '::form{name="order"}'), [press]: scheduled(SOON, { title: 'The press release', slug: 'press' }) });
    assert.deepEqual(summary(found[version]), [{ field: null, block: 'form', name: 'refusal.form-name', foreseen: true, at: LATER }]);
    const [hold] = found[press];
    assert.deepEqual({ hold: hold.hold, at: hold.at, holder: hold.holder }, { hold: true, at: LATER, holder: { file: version, title: 'The offer', versionOf: 'aaaaaaaaaaaa' } });
    assert.equal(found[page], undefined);
  });
});

