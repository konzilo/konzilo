// A coming version of a published post (ADR 0098): a source file of its own, in the folder beside
// its type's collection, which names its post. The intake takes it as it takes a post, by its
// status, its moment or its triggers, and one that is on replaces its post: the post's content file
// is written from it, under the post's ID and in the post's entry of the ledger. It is no post of
// its own.

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { deletion } from '../src/intake/index.js';
import { foresee } from '../src/intake/foresee.js';
import { asFiles, namedImages, run, sourcePost, written } from './lib/intake.js';

const site = {
  language: 'en_GB',
  images: { smallestWidth: 400, displayWidth: 1280 },
  types: {
    story: { label: 'Article', plural: 'Articles', collection: 'articles', address: '/{slug}/', elements: ['paragraph'], fields: { date: {}, modified: {} } },
    page: { label: 'Page', plural: 'Pages', collection: 'pages', hierarchical: true, address: '/pages/{path}/', elements: ['paragraph'] },
    note: { label: 'Note', plural: 'Notes', collection: 'notes', address: '/notes/{slug}/', elements: ['paragraph'], fields: { date: {} } },
  },
};

const POST = 'articles/aaaaaaaaaaaa.md';
const VERSION = 'articles-coming/cccccccccccc.md';
const LATER = 'articles-coming/dddddddddddd.md';
const FILE = 'articles/offer.md';
const PUBLISHED = '2026-10-01T08:00:00Z';

const at = (text) => new Date(text);
const post = (fields = {}, body = 'No offer is open.') => sourcePost({ title: 'The offer', slug: 'offer', status: 'published', date: PUBLISHED, ...fields }, body);
const version = (fields = {}, body = 'The offer is open.') => sourcePost({ title: 'The offer', slug: 'offer', versionOf: 'aaaaaaaaaaaa', date: PUBLISHED, ...fields }, body);
const frontmatter = (text) => Object.fromEntries(text.split('---\n')[1].trim().split('\n').map((line) => [line.slice(0, line.indexOf(':')), line.slice(line.indexOf(':') + 2)]));
const bodyOf = (text) => text.split('---\n').slice(2).join('---\n').trim();
const stateOf = (result, file) => result.posts.find((one) => one.file === file);
const about = (list, file) => list.filter((one) => one.file === file);
// The posts' content files a build writes, by their paths.
const postFiles = (result) => result.files.map(({ path }) => path).filter((path) => path.endsWith('.md'));
// What a build warns of in its posts and their coming versions, beside what it warns of in the site's files.
const warned = (result) => result.warnings.filter(({ post: named }) => named);

// A history of builds, each at its moment, from the ledger the last left.
function history(...steps) {
  let ledger = null;
  return steps.map(([files, now, { site: onSite = site, ...options } = {}]) => {
    const result = run(files, onSite, { ledger, now: at(now), ...options });
    ledger = JSON.parse(written(result)['.post-ids.json']);
    return result;
  });
}

describe('a coming version by its status', () => {
  test('a draft writes nothing, and its post is written from the post\'s own file', () => {
    const [result] = history([{ [POST]: post(), [VERSION]: version({ status: 'draft' }) }, '2026-11-03T12:00:00Z']);
    assert.equal(bodyOf(written(result)[FILE]), 'No offer is open.');
    assert.deepEqual(postFiles(result), [FILE]);
    assert.deepEqual(stateOf(result, VERSION), { file: VERSION, id: 'cccccccccccc', type: 'story', title: 'The offer', state: 'off', status: 'draft', at: null, versionOf: 'aaaaaaaaaaaa', address: null, shown: false });
    assert.equal(stateOf(result, POST).state, 'live');
    assert.deepEqual(result.refusals, []);
    assert.deepEqual(warned(result), []);
  });

  test('a scheduled one waits for its moment, and from it on its post is written from it, with the post\'s ID, address and first moment', () => {
    const files = { [POST]: post(), [VERSION]: version({ status: 'scheduled', moment: '2026-11-10T08:00:00Z' }) };
    const [first, before, after, later] = history(
      [{ [POST]: post() }, '2026-11-03T12:00:00Z'],
      [files, '2026-11-09T12:00:00Z'],
      [files, '2026-11-10T08:00:20Z'],
      [files, '2026-11-12T12:00:00Z'],
    );
    assert.equal(bodyOf(written(before)[FILE]), 'No offer is open.');
    assert.equal(stateOf(before, VERSION).state, 'waiting');
    assert.equal(stateOf(before, VERSION).at, '2026-11-10T08:00:00Z');
    assert.equal(before.next, '2026-11-10T08:00:00Z', 'the clock asks for a build at the version\'s moment');
    assert.equal(bodyOf(written(after)[FILE]), 'The offer is open.');
    assert.deepEqual(postFiles(after), [FILE], 'the version has no file of its own');
    assert.equal(stateOf(after, VERSION).state, 'live');
    assert.equal(stateOf(after, VERSION).out, '2026-11-10T08:00:00Z');
    assert.equal(stateOf(after, POST).state, 'live');
    assert.equal(stateOf(after, POST).address, '/offer/');
    assert.deepEqual(Object.keys(after.ledger.posts), ['aaaaaaaaaaaa'], 'the ledger knows the version as no post');
    assert.equal(after.ledger.posts.aaaaaaaaaaaa.taken, first.ledger.posts.aaaaaaaaaaaa.taken);
    assert.deepEqual(after.ledger.posts.aaaaaaaaaaaa.paths, [FILE]);
    assert.deepEqual(after.refusals, []);
    assert.deepEqual(warned(after), [], 'it waited, so nothing is said');
    assert.equal(written(later)[FILE], written(after)[FILE], 'the same at every later build');
    assert.equal(after.next, null);
  });

  test('a published one replaces its post at the next build', () => {
    const [, result] = history(
      [{ [POST]: post() }, '2026-11-03T12:00:00Z'],
      [{ [POST]: post(), [VERSION]: version({ status: 'published' }) }, '2026-11-04T12:00:00Z'],
    );
    assert.equal(bodyOf(written(result)[FILE]), 'The offer is open.');
    assert.equal(stateOf(result, VERSION).state, 'live');
    assert.equal(stateOf(result, VERSION).out, '2026-11-04T12:00:00Z');
  });
});

describe('several coming versions of one post', () => {
  test('of two that are on, the one that went out last is the post, whichever file the intake reads first', () => {
    const early = version({ status: 'scheduled', moment: '2026-11-05T08:00:00Z' }, 'The offer is open.');
    const late = version({ status: 'scheduled', moment: '2026-11-08T08:00:00Z' }, 'The offer has closed.');
    for (const [first, second] of [[VERSION, LATER], [LATER, VERSION]]) {
      const [, result] = history([{ [POST]: post() }, '2026-11-03T12:00:00Z'], [{ [POST]: post(), [first]: early, [second]: late }, '2026-11-09T12:00:00Z']);
      assert.equal(bodyOf(written(result)[FILE]), 'The offer has closed.');
      assert.equal(stateOf(result, second).state, 'live');
      assert.deepEqual({ state: stateOf(result, first).state, why: stateOf(result, first).why, out: stateOf(result, first).out }, { state: 'off', why: 'replaced', out: '2026-11-05T08:00:00Z' });
    }
  });

  test('replace one another in the order of their moments', () => {
    const files = { [POST]: post(), [VERSION]: version({ status: 'scheduled', moment: '2026-11-05T08:00:00Z' }), [LATER]: version({ status: 'scheduled', moment: '2026-11-08T08:00:00Z' }, 'The offer has closed.') };
    const [before, between, after] = history([files, '2026-11-04T12:00:00Z'], [files, '2026-11-06T12:00:00Z'], [files, '2026-11-08T08:00:10Z']);
    assert.deepEqual([before, between, after].map((result) => bodyOf(written(result)[FILE])), ['No offer is open.', 'The offer is open.', 'The offer has closed.']);
    assert.equal(before.next, '2026-11-05T08:00:00Z');
    assert.equal(between.next, '2026-11-08T08:00:00Z');
  });

  test('one published after another went out at its moment is the post, from the build that first took it so', () => {
    const scheduled = version({ status: 'scheduled', moment: '2026-11-05T08:00:00Z' });
    const files = { [POST]: post(), [VERSION]: version({ status: 'published' }, 'The offer has closed.'), [LATER]: scheduled };
    const [, result, later] = history([{ [POST]: post(), [LATER]: scheduled }, '2026-11-06T12:00:00Z'], [files, '2026-11-07T12:00:00Z'], [files, '2026-11-09T12:00:00Z']);
    assert.equal(bodyOf(written(result)[FILE]), 'The offer has closed.');
    assert.equal(stateOf(later, VERSION).out, '2026-11-07T12:00:00Z', 'the ledger keeps the moment a published one went out');
    assert.equal(written(later)[FILE], written(result)[FILE]);
  });
});

describe('a coming version the intake refuses', () => {
  test('leaves its post written from the post\'s own file, and only the version is reported failed', () => {
    const [first, result] = history(
      [{ [POST]: post() }, '2026-11-03T12:00:00Z'],
      [{ [POST]: post(), [VERSION]: version({ status: 'published', title: '' }) }, '2026-11-04T12:00:00Z'],
    );
    assert.equal(written(result)[FILE], written(first)[FILE]);
    assert.equal(stateOf(result, VERSION).state, 'refused');
    assert.equal(stateOf(result, POST).state, 'live');
    assert.deepEqual(result.refusals.map(({ file, name, post: named }) => ({ file, name, id: named.id })), [{ file: VERSION, name: 'refusal.title-empty', id: 'cccccccccccc' }]);
    assert.deepEqual(result.keep, [], 'the post is written, not kept');
    assert.equal(result.ledger.versions, undefined, 'one that did not go out has no moment it went out at');
  });

  test('leaves the post as the coming version before it left it', () => {
    const files = { [POST]: post(), [VERSION]: version({ status: 'scheduled', moment: '2026-11-05T08:00:00Z' }), [LATER]: version({ status: 'scheduled', moment: '2026-11-08T08:00:00Z', title: '' }, 'The offer has closed.') };
    const [result] = history([files, '2026-11-09T12:00:00Z']);
    assert.equal(bodyOf(written(result)[FILE]), 'The offer is open.');
    assert.deepEqual([stateOf(result, VERSION).state, stateOf(result, LATER).state], ['live', 'refused']);
    assert.deepEqual(result.refusals.map(({ file }) => file), [LATER]);
  });

  test('one that would take an address another post is shown at is refused, and its post stays where it is', () => {
    const other = 'articles/bbbbbbbbbbbb.md';
    const held = sourcePost({ title: 'Terms', slug: 'terms', status: 'published', date: PUBLISHED }, 'Text.');
    const [, result] = history(
      [{ [POST]: post(), [other]: held }, '2026-11-03T12:00:00Z'],
      [{ [POST]: post(), [other]: held, [VERSION]: version({ status: 'published', slug: 'terms' }) }, '2026-11-04T12:00:00Z'],
    );
    assert.deepEqual(postFiles(result), [FILE, 'articles/terms.md']);
    assert.equal(bodyOf(written(result)[FILE]), 'No offer is open.');
    assert.deepEqual(result.refusals.map(({ file, name }) => ({ file, name })), [{ file: VERSION, name: 'refusal.address-held' }]);
  });

  test('a scheduled one with no moment, with a moment that is none, or with a moment and triggers, is refused', () => {
    const triggers = [[{ moment: '2026-12-01T00:00:00Z' }], [{ moment: '2026-12-02T00:00:00Z' }]];
    for (const [fields, name, field] of [
      [{ status: 'scheduled' }, 'refusal.scheduled-moment', 'status'],
      [{ status: 'scheduled', moment: 'soon' }, 'refusal.field-moment', 'moment'],
      [{ status: 'scheduled', moment: '2026-12-01T00:00:00Z', triggers }, 'refusal.triggers-moment', 'triggers'],
      [{ status: 'pending' }, 'refusal.version-status', 'status'],
    ]) {
      const [result] = history([{ [POST]: post(), [VERSION]: version(fields) }, '2026-11-03T12:00:00Z']);
      assert.deepEqual(result.refusals.map((one) => ({ file: one.file, name: one.name, field: one.field.name })), [{ file: VERSION, name, field }], name);
      assert.equal(bodyOf(written(result)[FILE]), 'No offer is open.');
    }
  });
});

describe('a coming version that changes the slug', () => {
  test('moves the post\'s address when it goes out, and leaves the old address leading on', () => {
    const files = { [POST]: post(), [VERSION]: version({ status: 'scheduled', moment: '2026-11-10T08:00:00Z', slug: 'open-offer' }) };
    const [before, after] = history([files, '2026-11-09T12:00:00Z'], [files, '2026-11-10T08:00:20Z']);
    assert.deepEqual(postFiles(before), [FILE]);
    assert.deepEqual(postFiles(after), ['articles/open-offer.md']);
    assert.equal(frontmatter(written(after)['articles/open-offer.md']).oldAddresses, '["/offer/"]');
    const entry = after.ledger.posts.aaaaaaaaaaaa;
    assert.deepEqual([entry.address, entry.addresses, entry.paths], ['/open-offer/', ['/offer/', '/open-offer/'], [FILE, 'articles/open-offer.md']]);
    assert.equal(stateOf(after, POST).address, '/open-offer/');
    assert.deepEqual(stateOf(after, POST).oldAddresses, ['/offer/']);
  });
});

describe('a coming version whose post is not published', () => {
  test('waits for its post while the post is a draft, whatever its own status, and writes nothing at its moment', () => {
    const scheduled = version({ status: 'scheduled', moment: '2026-11-10T08:00:00Z' });
    const published = version({ status: 'published' }, 'The offer has closed.');
    const off = { [POST]: post({ status: 'draft' }), [VERSION]: scheduled, [LATER]: published };
    const [, before, at, back] = history(
      [{ [POST]: post() }, '2026-11-03T12:00:00Z'],
      [off, '2026-11-09T12:00:00Z'],
      [off, '2026-11-10T08:00:20Z'],
      [{ ...off, [POST]: post(), [LATER]: version({ status: 'draft' }) }, '2026-11-12T12:00:00Z'],
    );
    assert.deepEqual(postFiles(before), []);
    assert.deepEqual({ state: stateOf(before, VERSION).state, why: stateOf(before, VERSION).why, at: stateOf(before, VERSION).at }, { state: 'waiting', why: 'post-unpublished', at: '2026-11-10T08:00:00Z' });
    assert.deepEqual({ state: stateOf(before, LATER).state, why: stateOf(before, LATER).why, at: stateOf(before, LATER).at }, { state: 'waiting', why: 'post-unpublished', at: null });
    assert.deepEqual(postFiles(at), [], 'nothing is written at its moment');
    assert.deepEqual({ state: stateOf(at, VERSION).state, why: stateOf(at, VERSION).why, at: stateOf(at, VERSION).at }, { state: 'waiting', why: 'post-unpublished', at: null });
    assert.equal(stateOf(at, VERSION).out, undefined);
    assert.equal(bodyOf(written(back)[FILE]), 'The offer is open.', 'it goes out once its post is published again');
    assert.deepEqual(warned(back), [], 'it was seen waiting, so nothing is said');
  });

  test('waits for its post while the post waits for its own moment', () => {
    const files = { [POST]: post({ status: 'scheduled', date: '2026-11-20T08:00:00Z' }), [VERSION]: version({ status: 'published' }) };
    const [before, after] = history([files, '2026-11-09T12:00:00Z'], [files, '2026-11-20T08:00:20Z']);
    assert.deepEqual(postFiles(before), []);
    assert.deepEqual({ state: stateOf(before, VERSION).state, why: stateOf(before, VERSION).why }, { state: 'waiting', why: 'post-unpublished' });
    assert.equal(bodyOf(written(after)[FILE]), 'The offer is open.');
  });

  test('a draft of a post that is a draft is off, as any draft is', () => {
    const [result] = history([{ [POST]: post({ status: 'draft' }), [VERSION]: version({ status: 'draft' }) }, '2026-11-03T12:00:00Z']);
    assert.deepEqual({ state: stateOf(result, VERSION).state, why: stateOf(result, VERSION).why }, { state: 'off', why: undefined });
  });

  test('one whose post has no source file is off, and reported as having no post', () => {
    for (const fields of [{ versionOf: 'eeeeeeeeeeee' }, { versionOf: undefined }, { versionOf: 'bbbbbbbbbbbb' }]) {
      const [result] = history([{ [POST]: post(), 'notes/bbbbbbbbbbbb.md': sourcePost({ title: 'A note', status: 'published' }, 'Text.'), [VERSION]: version({ status: 'published', ...fields }) }, '2026-11-03T12:00:00Z']);
      assert.deepEqual({ state: stateOf(result, VERSION).state, why: stateOf(result, VERSION).why, versionOf: stateOf(result, VERSION).versionOf }, { state: 'off', why: 'no-post', versionOf: fields.versionOf ?? null });
      assert.equal(bodyOf(written(result)[FILE]), 'No offer is open.');
      assert.deepEqual(result.refusals, []);
    }
  });

  test('one that names a post made from a feed is refused, whatever its status', () => {
    const fed = post({ feed: { item: 'tag:example.com,2026:17', version: 'abc' } });
    const [result] = history([{ [POST]: fed, [VERSION]: version({ status: 'draft' }) }, '2026-11-03T12:00:00Z']);
    assert.deepEqual(result.refusals.map(({ file, name, values }) => ({ file, name, values })), [{ file: VERSION, name: 'refusal.version-post-made', values: { title: 'The offer' } }]);
    assert.equal(stateOf(result, VERSION).state, 'refused');
    assert.equal(stateOf(result, POST).state, 'live');
  });
});

describe('the moment and the date', () => {
  const MOMENT = '2026-11-10T08:00:00Z';
  const dates = (result) => { const { date, modified } = frontmatter(written(result)[FILE]); return { date, modified }; };

  test('with the date key off the post keeps the version\'s date, and its last change is the moment the version went out', () => {
    const files = { [POST]: post(), [VERSION]: version({ status: 'scheduled', moment: MOMENT }) };
    const [before, after, later] = history([files, '2026-11-09T12:00:00Z'], [files, '2026-11-10T08:00:20Z'], [files, '2026-11-12T12:00:00Z']);
    assert.deepEqual(dates(before), { date: PUBLISHED, modified: PUBLISHED });
    assert.deepEqual(dates(after), { date: PUBLISHED, modified: MOMENT });
    assert.deepEqual(dates(later), { date: PUBLISHED, modified: MOMENT });
  });

  test('a date written by hand in the version is the post\'s, whatever its moment', () => {
    const files = { [POST]: post(), [VERSION]: version({ status: 'scheduled', moment: MOMENT, date: '2026-11-01T00:00:00Z' }) };
    const [, after] = history([files, '2026-11-09T12:00:00Z'], [files, '2026-11-10T08:00:20Z']);
    assert.deepEqual(dates(after), { date: '2026-11-01T00:00:00Z', modified: MOMENT });
  });

  test('a date that lies ahead keeps no coming version waiting, since its moment is another key, and one dated after the moment it goes out is refused at that moment, its post as it was', () => {
    const refused = (result) => about(result.refusals, VERSION).map(({ name, field, values }) => ({ name, field: field.name, values }));
    const files = { [POST]: post(), [VERSION]: version({ status: 'scheduled', moment: MOMENT, date: '2026-11-10T08:00:01Z' }) };
    const [before, after] = history([files, '2026-11-09T12:00:00Z'], [files, '2026-11-12T12:00:00Z']);
    assert.deepEqual([stateOf(before, VERSION).state, stateOf(before, VERSION).at], ['waiting', MOMENT]);
    assert.deepEqual(before.refusals, [], 'nothing is refused before its moment');
    assert.equal(stateOf(after, VERSION).state, 'refused');
    assert.deepEqual(refused(after), [{ name: 'refusal.version-date-after', field: 'date', values: { date: { moment: '2026-11-10T08:00:01Z' }, moment: { moment: MOMENT } } }]);
    assert.equal(stateOf(after, POST).state, 'live');
    assert.equal(written(after)[FILE], written(before)[FILE]);
    assert.equal(after.ledger.versions['articles-coming/cccccccccccc'].out, undefined, 'it did not go out');

    const [atOnce] = history([{ [POST]: post(), [VERSION]: version({ status: 'published', date: '2027-01-01T00:00:00Z' }) }, '2026-11-09T12:00:00Z']);
    assert.deepEqual(refused(atOnce).map(({ name, values }) => ({ name, moment: values.moment.moment })), [{ name: 'refusal.version-date-after', moment: '2026-11-09T12:00:00Z' }], 'one published at once, by the build that would take it');
    assert.deepEqual(dates(atOnce), { date: PUBLISHED, modified: PUBLISHED });
  });

  test('a date at the moment a coming version goes out is the post\'s, and one that dates its post by that moment holds no date that counts', () => {
    const [same] = history([{ [POST]: post(), [VERSION]: version({ status: 'scheduled', moment: MOMENT, date: MOMENT }) }, '2026-11-12T12:00:00Z']);
    assert.deepEqual(same.refusals, []);
    assert.deepEqual(dates(same), { date: MOMENT, modified: MOMENT });
    const [dated] = history([{ [POST]: post(), [VERSION]: version({ status: 'scheduled', moment: MOMENT, date: '2027-01-01T00:00:00Z', dateByMoment: true }) }, '2026-11-12T12:00:00Z']);
    assert.deepEqual(dated.refusals, []);
    assert.deepEqual(dates(dated), { date: MOMENT, modified: MOMENT });
  });

  test('a coming version that goes out by its triggers dated after the moment they came to hold is refused then', () => {
    const note = 'notes/bbbbbbbbbbbb.md';
    const triggers = [[{ published: [[{ type: 'note' }]], since: '2026-11-05T00:00:00Z' }]];
    const waits = { [POST]: post(), [VERSION]: version({ status: 'scheduled', triggers, date: '2026-11-08T00:00:00Z' }) };
    const out = { ...waits, [note]: sourcePost({ title: 'A note', slug: 'a-note', status: 'published' }, 'Text.') };
    const [before, after] = history([waits, '2026-11-06T12:00:00Z'], [out, '2026-11-07T10:00:00Z']);
    assert.equal(stateOf(before, VERSION).state, 'waiting');
    assert.deepEqual(about(after.refusals, VERSION).map(({ name, values }) => ({ name, moment: values.moment.moment })), [{ name: 'refusal.version-date-after', moment: '2026-11-07T10:00:00Z' }]);
    assert.equal(bodyOf(written(after)[FILE]), 'No offer is open.');
  });

  test('the check of the posts that wait foresees a date after the moment a coming version goes out', () => {
    const files = { [POST]: post(), [VERSION]: version({ status: 'scheduled', moment: MOMENT, date: '2026-12-01T00:00:00Z' }) };
    const now = new Date('2026-11-03T12:00:00Z');
    const built = run(files, site, { now });
    assert.deepEqual(built.refusals, []);
    const found = foresee({ files: asFiles(files), site, now, ledger: built.ledger, images: namedImages() });
    assert.deepEqual(Object.keys(found), [VERSION]);
    assert.deepEqual(found[VERSION].map(({ name, foreseen, at }) => ({ name, foreseen, at })), [{ name: 'refusal.version-date-after', foreseen: true, at: MOMENT }]);
  });

  test('with the date key on the post is dated by the moment the version went out, and the same at every later build', () => {
    const files = { [POST]: post(), [VERSION]: version({ status: 'scheduled', moment: MOMENT, dateByMoment: true }) };
    const [before, after, later] = history([files, '2026-11-09T12:00:00Z'], [files, '2026-11-10T08:00:20Z'], [files, '2026-11-12T12:00:00Z']);
    assert.deepEqual(dates(before), { date: PUBLISHED, modified: PUBLISHED });
    assert.deepEqual(dates(after), { date: MOMENT, modified: MOMENT });
    assert.equal(written(later)[FILE], written(after)[FILE]);
  });

  test('with the date key on a published version dates the post by the build that first took it, and the same at every later build', () => {
    const files = { [POST]: post(), [VERSION]: version({ status: 'published', dateByMoment: true }) };
    const [, after, later] = history([{ [POST]: post() }, '2026-11-03T12:00:00Z'], [files, '2026-11-04T09:30:00Z'], [files, '2026-11-12T12:00:00Z']);
    assert.deepEqual(dates(after), { date: '2026-11-04T09:30:00Z', modified: '2026-11-04T09:30:00Z' });
    assert.equal(written(later)[FILE], written(after)[FILE]);
  });

  test('with the date key on a version that goes out by a trigger dates the post by the moment its triggers came to hold', () => {
    const note = 'notes/bbbbbbbbbbbb.md';
    const triggers = [[{ published: [[{ type: 'note' }]], since: '2026-11-05T00:00:00Z' }]];
    const waits = { [POST]: post(), [VERSION]: version({ status: 'scheduled', triggers, dateByMoment: true }) };
    const out = { ...waits, [note]: sourcePost({ title: 'A note', slug: 'a-note', status: 'published' }, 'Text.') };
    const [before, after, later] = history([waits, '2026-11-06T12:00:00Z'], [out, '2026-11-07T10:00:00Z'], [waits, '2026-11-12T12:00:00Z']);
    assert.deepEqual({ state: stateOf(before, VERSION).state, at: stateOf(before, VERSION).at, untimed: stateOf(before, VERSION).untimed }, { state: 'waiting', at: null, untimed: true });
    assert.deepEqual(dates(after), { date: '2026-11-07T10:00:00Z', modified: '2026-11-07T10:00:00Z' });
    assert.deepEqual(stateOf(after, VERSION).triggers, [[{ published: [[{ type: 'note', label: 'Note' }]], since: '2026-11-05T00:00:00Z', happened: true, by: 'A note' }]]);
    assert.deepEqual(dates(later), dates(after), 'it stays out, by the ledger, whatever becomes of what released it');
    assert.deepEqual(warned(after), []);
  });

  // A coming version's form fills its date from this.
  test('the report says the date each post has on the site, which a post that went out by a trigger has from the ledger and not from its file', () => {
    const note = 'notes/bbbbbbbbbbbb.md';
    const triggers = [[{ published: [[{ type: 'note' }]], since: '2026-11-05T00:00:00Z' }]];
    const waits = { [POST]: post({ status: 'scheduled', date: undefined, triggers }) };
    const out = { ...waits, [note]: sourcePost({ title: 'A note', slug: 'a-note', status: 'published', date: '2026-11-07T09:00:00Z' }, 'Text.') };
    const [before, after, later] = history([waits, '2026-11-06T12:00:00Z'], [out, '2026-11-07T10:00:00Z'], [out, '2026-11-12T12:00:00Z']);
    assert.equal(stateOf(before, POST).date, undefined, 'a post that waits has none yet');
    // The note went out at its date, which is the moment the post's trigger came to hold.
    assert.equal(frontmatter(written(after)[FILE]).date, '2026-11-07T09:00:00Z');
    assert.equal(stateOf(after, POST).date, '2026-11-07T09:00:00Z');
    assert.equal(stateOf(later, POST).date, '2026-11-07T09:00:00Z');
    assert.equal(stateOf(later, note).date, '2026-11-07T09:00:00Z', 'and a post dated by its file, its file\'s');
    // A coming version with no date of its own leaves the post dated as it was, and is reported with
    // the date its post keeps, which the save that brings it into the post's own file writes.
    const dated = { ...out, [VERSION]: version({ status: 'published', date: stateOf(later, POST).date }) };
    const bare = { ...out, [VERSION]: version({ status: 'published', date: undefined }) };
    assert.equal(frontmatter(written(run(dated, site, { ledger: later.ledger, now: at('2026-11-13T12:00:00Z') }))[FILE]).date, '2026-11-07T09:00:00Z');
    const kept = run(bare, site, { ledger: later.ledger, now: at('2026-11-13T12:00:00Z') });
    assert.equal(frontmatter(written(kept)[FILE]).date, '2026-11-07T09:00:00Z', 'the moment its triggers came to hold, and not the build that first took the post');
    assert.equal(stateOf(kept, VERSION).postDate, '2026-11-07T09:00:00Z');
    const withDate = stateOf(run(dated, site, { ledger: later.ledger, now: at('2026-11-13T12:00:00Z') }), VERSION);
    assert.deepEqual([withDate.date, withDate.postDate], [undefined, undefined], 'a coming version that holds a date is reported with none');
  });

  test('a coming version with no date leaves its post dated as it was: by its own file\'s date, by the build that first took a post with none, and by the moment of the publishing set it went out with', () => {
    const bare = version({ status: 'published', date: undefined });
    const [, dated] = history([{ [POST]: post() }, '2026-11-03T12:00:00Z'], [{ [POST]: post(), [VERSION]: bare }, '2026-11-04T12:00:00Z']);
    assert.deepEqual(dates(dated), { date: PUBLISHED, modified: '2026-11-04T12:00:00Z' });
    assert.equal(stateOf(dated, VERSION).postDate, PUBLISHED);
    assert.equal(dated.ledger.posts.aaaaaaaaaaaa.versionDate, undefined, 'its date is the one it had');

    const [, undated] = history([{ [POST]: post({ date: undefined }) }, '2026-11-03T12:00:00Z'], [{ [POST]: post({ date: undefined }), [VERSION]: bare }, '2026-11-04T12:00:00Z']);
    assert.deepEqual(dates(undated), { date: '2026-11-03T12:00:00Z', modified: '2026-11-04T12:00:00Z' });
    assert.equal(stateOf(undated, VERSION).postDate, '2026-11-03T12:00:00Z');

    const press = 'articles/pressrelease.md';
    const together = { 'publishing-sets.json': { sets: [{ members: [{ post: 'aaaaaaaaaaaa' }, { post: 'pressrelease' }] }] }, [POST]: post({ status: 'scheduled' }), [press]: sourcePost({ title: 'The press release', slug: 'press', status: 'scheduled', date: '2026-11-02T09:00:00Z' }, 'Text.') };
    const [, withSet] = history([together, '2026-11-03T12:00:00Z'], [{ ...together, [VERSION]: bare }, '2026-11-04T12:00:00Z']);
    assert.deepEqual(dates(withSet), { date: '2026-11-02T09:00:00Z', modified: '2026-11-04T12:00:00Z' });
    assert.equal(stateOf(withSet, VERSION).postDate, '2026-11-02T09:00:00Z');
  });

  test('a version\'s trigger is not met by the publishing of its own post', () => {
    const triggers = [[{ published: [[{ type: 'story' }]], since: '2026-09-01T00:00:00Z' }]];
    const [result] = history([{ [POST]: post(), [VERSION]: version({ status: 'scheduled', triggers }) }, '2026-11-06T12:00:00Z']);
    assert.equal(stateOf(result, VERSION).state, 'waiting');
    assert.equal(bodyOf(written(result)[FILE]), 'No offer is open.');
  });

  test('one whose moment had passed when the site first read it goes out at once, as from that moment, and says so under its own path', () => {
    const [, result] = history([{ [POST]: post() }, '2026-11-03T12:00:00Z'], [{ [POST]: post(), [VERSION]: version({ status: 'scheduled', moment: '2026-11-02T08:00:00Z', dateByMoment: true }) }, '2026-11-04T12:00:00Z']);
    assert.deepEqual(dates(result), { date: '2026-11-02T08:00:00Z', modified: '2026-11-02T08:00:00Z' });
    assert.deepEqual(warned(result).map(({ file, name, field, values, post: named }) => ({ file, name, field: field.name, values, id: named.id })), [{ file: VERSION, name: 'warning.version-passed', field: 'moment', values: { moment: { moment: '2026-11-02T08:00:00Z' } }, id: 'cccccccccccc' }]);
  });

  test('once the version\'s content is the post\'s own file\'s, and its file is gone, the build writes the same bytes', () => {
    const files = { [POST]: post(), [VERSION]: version({ status: 'scheduled', moment: MOMENT, dateByMoment: true, slug: 'open-offer' }) };
    const brought = { [POST]: sourcePost({ title: 'The offer', slug: 'open-offer', status: 'published', date: MOMENT }, 'The offer is open.') };
    const [, out, after] = history([files, '2026-11-09T12:00:00Z'], [files, '2026-11-10T08:00:20Z'], [brought, '2026-11-10T08:01:00Z']);
    assert.equal(written(after)['articles/open-offer.md'], written(out)['articles/open-offer.md']);
    assert.equal(after.ledger.versions, undefined, 'the ledger keeps nothing of a coming version whose file is gone');
  });
});

describe('the ledger', () => {
  test('keeps what a scheduled coming version waits for, and the moment it went out, by its file\'s path, and the post\'s own file\'s hash in the post\'s entry', () => {
    const files = { [POST]: post(), [VERSION]: version({ status: 'scheduled', moment: '2026-11-10T08:00:00Z' }) };
    const [alone, before, after] = history([{ [POST]: post() }, '2026-11-03T12:00:00Z'], [files, '2026-11-09T12:00:00Z'], [files, '2026-11-10T08:00:20Z']);
    assert.deepEqual(before.ledger.versions, { 'articles-coming/cccccccccccc': { post: 'aaaaaaaaaaaa', awaited: '2026-11-10T08:00:00Z' } });
    assert.deepEqual(after.ledger.versions, { 'articles-coming/cccccccccccc': { post: 'aaaaaaaaaaaa', awaited: '2026-11-10T08:00:00Z', out: '2026-11-10T08:00:00Z' } });
    const { published, modified, ...rest } = after.ledger.posts.aaaaaaaaaaaa;
    const { published: _published, modified: _modified, ...was } = alone.ledger.posts.aaaaaaaaaaaa;
    assert.deepEqual(rest, was, 'the post\'s entry is the post\'s, with its own file\'s hash');
    assert.notEqual(published, _published);
  });

  test('keeps the date a coming version gave its post with the date the post had before', () => {
    const files = { [POST]: post(), [VERSION]: version({ status: 'scheduled', moment: '2026-11-10T08:00:00Z', dateByMoment: true }) };
    const [result] = history([files, '2026-11-10T08:00:20Z']);
    assert.deepEqual(result.ledger.posts.aaaaaaaaaaaa.versionDate, { at: '2026-11-10T08:00:00Z', before: PUBLISHED });
  });
});

describe('a coming version is no post of its own', () => {
  test('an internal link to its ID is taken as one to an unknown post is', () => {
    const linking = (id) => sourcePost({ title: 'A note', slug: 'a-note', status: 'published', date: PUBLISHED }, `Read [the offer](konzilo:${id}).`);
    const files = { [POST]: post(), [VERSION]: version({ status: 'published' }) };
    const [toVersion] = history([{ ...files, 'notes/bbbbbbbbbbbb.md': linking('cccccccccccc') }, '2026-11-03T12:00:00Z']);
    const [toNothing] = history([{ ...files, 'notes/bbbbbbbbbbbb.md': linking('eeeeeeeeeeee') }, '2026-11-03T12:00:00Z']);
    assert.equal(written(toVersion)['notes/a-note.md'], written(toNothing)['notes/a-note.md']);
    assert.deepEqual(toVersion.warnings.map(({ name }) => name).filter((name) => name.includes('link')), ['warning.link-gone']);
    assert.deepEqual(toVersion.refusals, toNothing.refusals);
  });

  test('a link to its post leads to the post as the version left it', () => {
    const linking = sourcePost({ title: 'A note', slug: 'a-note', status: 'published', date: PUBLISHED }, 'Read [the offer](konzilo:aaaaaaaaaaaa).');
    const [result] = history([{ [POST]: post(), [VERSION]: version({ status: 'published', slug: 'open-offer' }), 'notes/bbbbbbbbbbbb.md': linking }, '2026-11-03T12:00:00Z']);
    assert.equal(bodyOf(written(result)['notes/a-note.md']), 'Read [the offer](/open-offer/).');
  });

  test('it claims no address, so another post may be at the one its slug gives while it waits', () => {
    const other = sourcePost({ title: 'Open offer', slug: 'open-offer', status: 'published', date: PUBLISHED }, 'Text.');
    const [result] = history([{ [POST]: post(), 'articles/bbbbbbbbbbbb.md': other, [VERSION]: version({ status: 'scheduled', moment: '2026-12-01T00:00:00Z', slug: 'open-offer' }) }, '2026-11-03T12:00:00Z']);
    assert.deepEqual(result.refusals, []);
    assert.deepEqual(postFiles(result), [FILE, 'articles/open-offer.md']);
  });

  test('its going out is no publishing that another post\'s trigger waits for, neither when it goes out nor once its content is the post\'s own file\'s', () => {
    const waiter = 'articles/bbbbbbbbbbbb.md';
    const waits = sourcePost({ title: 'The waiting post', slug: 'waiting', status: 'scheduled', triggers: [[{ published: [[{ type: 'story' }]], since: '2026-11-05T00:00:00Z' }]] }, 'Text.');
    const MOMENT = '2026-11-10T08:00:00Z';
    const files = { [POST]: post(), [waiter]: waits, [VERSION]: version({ status: 'scheduled', moment: MOMENT, dateByMoment: true }) };
    const brought = { [POST]: post({ date: MOMENT }, 'The offer is open.'), [waiter]: waits };
    const [before, out, after, later] = history([files, '2026-11-09T12:00:00Z'], [files, '2026-11-10T08:00:20Z'], [brought, '2026-11-10T08:01:00Z'], [brought, '2026-11-12T12:00:00Z']);
    for (const result of [before, out, after, later]) {
      assert.equal(stateOf(result, waiter).state, 'waiting');
      assert.deepEqual(postFiles(result), [FILE]);
    }
    assert.equal(frontmatter(written(later)[FILE]).date, MOMENT, 'the post is dated by the moment all the same');
    const [, , published] = history([files, '2026-11-09T12:00:00Z'], [files, '2026-11-10T08:00:20Z'], [{ ...brought, [POST]: post({ date: '2026-11-11T08:00:00Z' }, 'The offer is open.') }, '2026-11-11T08:01:00Z']);
    assert.equal(stateOf(published, waiter).state, 'live', 'a date an editor gives the post after that is a publishing, as it is of any post');
  });
  test('what its post is, for another post\'s trigger, is what the post is written from: a title its coming version gives it lets the waiting post out in the build the version goes out in, at the post\'s own publishing, and the same once its content is the post\'s own file\'s', () => {
    const waiter = 'articles/bbbbbbbbbbbb.md';
    const waits = sourcePost({ title: 'The waiting post', slug: 'waiting', status: 'scheduled', triggers: [[{ published: [[{ words: 'open' }]], since: '2026-09-01T00:00:00Z' }]] }, 'Text.');
    const MOMENT = '2026-11-10T08:00:00Z';
    const files = { [POST]: post(), [waiter]: waits, [VERSION]: version({ status: 'scheduled', moment: MOMENT, title: 'The open offer' }) };
    const brought = { [POST]: post({ title: 'The open offer' }, 'The offer is open.'), [waiter]: waits };
    const [before, out, after] = history([files, '2026-11-09T12:00:00Z'], [files, '2026-11-10T08:00:20Z'], [brought, '2026-11-10T08:01:00Z']);
    assert.deepEqual([before, out, after].map((result) => stateOf(result, waiter).state), ['waiting', 'live', 'live']);
    assert.equal(frontmatter(written(out)['articles/waiting.md']).date, PUBLISHED, 'it went out by the post\'s publishing, which the version\'s going out is none of');
    assert.deepEqual(stateOf(out, waiter).triggers[0][0].by, 'The open offer');
    assert.deepEqual(written(after), { ...written(out), '.post-ids.json': written(after)['.post-ids.json'] });
    assert.deepEqual(warned(out), []);
  });

  test('a title its coming version takes from its post keeps the waiting post waiting, and one that waits for a coming version\'s post goes out in the same build as that version', () => {
    const waiter = 'articles/bbbbbbbbbbbb.md';
    const trigger = (words) => [[{ published: [[{ words }]], since: '2026-09-01T00:00:00Z' }]];
    const [taken] = history([{ [POST]: post(), [waiter]: sourcePost({ title: 'The waiting post', slug: 'waiting', status: 'scheduled', triggers: trigger('offer') }, 'Text.') , [VERSION]: version({ status: 'published', title: 'The sale' }) }, '2026-11-09T12:00:00Z']);
    assert.equal(stateOf(taken, waiter).state, 'waiting', 'the post is written with a title that no longer holds the word');
    // A coming version of the waiting post's own waits for the title the first gives its post.
    const second = 'articles-coming/eeeeeeeeeeee.md';
    const chained = { [POST]: post(), [waiter]: sourcePost({ title: 'Terms', slug: 'terms', status: 'published', date: PUBLISHED }, 'Old terms.'), [VERSION]: version({ status: 'published', title: 'The open offer' }), [second]: sourcePost({ title: 'Terms', slug: 'terms', versionOf: 'bbbbbbbbbbbb', date: PUBLISHED, status: 'scheduled', triggers: trigger('open') }, 'New terms.') };
    const [result] = history([chained, '2026-11-09T12:00:00Z']);
    assert.deepEqual([stateOf(result, VERSION).state, stateOf(result, second).state], ['live', 'live']);
    assert.equal(bodyOf(written(result)['articles/terms.md']), 'New terms.');
  });

  test('a date its coming version writes by hand is no publishing for another post\'s trigger, neither when it goes out nor once its content is the post\'s own file\'s, and the ledger keeps the date the post had before', () => {
    const waiter = 'articles/bbbbbbbbbbbb.md';
    const waits = sourcePost({ title: 'The waiting post', slug: 'waiting', status: 'scheduled', triggers: [[{ published: [[{ type: 'story' }]], since: '2026-11-05T00:00:00Z' }]] }, 'Text.');
    const MOMENT = '2026-11-10T08:00:00Z';
    const HAND = '2026-11-08T00:00:00Z';
    const files = { [POST]: post(), [waiter]: waits, [VERSION]: version({ status: 'scheduled', moment: MOMENT, date: HAND }) };
    const brought = { [POST]: post({ date: HAND }, 'The offer is open.'), [waiter]: waits };
    const results = history([files, '2026-11-09T12:00:00Z'], [files, '2026-11-10T08:00:20Z'], [brought, '2026-11-10T08:01:00Z'], [brought, '2026-11-12T12:00:00Z']);
    assert.deepEqual(results.map((result) => stateOf(result, waiter).state), ['waiting', 'waiting', 'waiting', 'waiting']);
    assert.deepEqual(results.slice(1).map((result) => result.ledger.posts.aaaaaaaaaaaa.versionDate), Array(3).fill({ at: HAND, before: PUBLISHED }));
    assert.equal(frontmatter(written(results[3])[FILE]).date, HAND, 'the post has the date all the same');
  });
});

describe('who pushed a coming version', () => {
  test('a Reviewer\'s is refused, whatever its status, and the post is as it was', () => {
    const [result] = history([{ [POST]: post(), [VERSION]: version({ status: 'published' }) }, '2026-11-03T12:00:00Z', { changes: { [VERSION]: { by: 'rita', admin: false, reviewer: true } } }]);
    assert.deepEqual(result.refusals.map(({ file, name }) => ({ file, name })), [{ file: VERSION, name: 'refusal.reviewer' }]);
    assert.equal(bodyOf(written(result)[FILE]), 'No offer is open.');
  });

  test('a data source\'s account writes none', () => {
    const [result] = history([{ [POST]: post(), [VERSION]: version({ status: 'published' }) }, '2026-11-03T12:00:00Z', { changes: { [VERSION]: { by: 'source-wire', admin: false } } }]);
    assert.deepEqual(result.refusals.map(({ file, name }) => ({ file, name })), [{ file: VERSION, name: 'refusal.source-account' }]);
  });

  test('a coming version of a legal page pushed by an Editor is refused, and the page is unchanged, while an Admin\'s goes out', () => {
    const legal = { 'settings.json': { legalPages: { privacyPolicy: 'aaaaaaaaaaaa' } }, [POST]: post(), [VERSION]: version({ status: 'published' }) };
    const [first, byEditor, byAdmin] = history(
      [{ 'settings.json': legal['settings.json'], [POST]: post() }, '2026-11-03T12:00:00Z'],
      [legal, '2026-11-04T12:00:00Z', { changes: { [VERSION]: { by: 'edith', admin: false } } }],
      [legal, '2026-11-05T12:00:00Z', { changes: { [VERSION]: { by: 'ada', admin: true } } }],
    );
    assert.equal(written(byEditor)[FILE], written(first)[FILE]);
    assert.deepEqual(byEditor.refusals.map(({ file, name, values }) => ({ file, name, values })), [{ file: VERSION, name: 'refusal.admin-legal-version', values: { by: 'edith' } }]);
    assert.equal(stateOf(byEditor, POST).state, 'live');
    assert.equal(bodyOf(written(byAdmin)[FILE]), 'The offer is open.');
    assert.deepEqual(byAdmin.refusals, []);
  });

  // ADR 0008: a push whose pusher Forgejo's feed has not named yet, which the builder waits for.
  test('a coming version of a legal page whose pusher is not named yet waits, the page unchanged, and refuses nothing', () => {
    const legal = { 'settings.json': { legalPages: { privacyPolicy: 'aaaaaaaaaaaa' } }, [POST]: post(), [VERSION]: version({ status: 'published' }) };
    const [first, waiting, unnamed] = history(
      [{ 'settings.json': legal['settings.json'], [POST]: post() }, '2026-11-03T12:00:00Z'],
      [legal, '2026-11-04T12:00:00Z', { changes: { [VERSION]: { by: null, admin: false, unconfirmed: 'c2' } } }],
      [legal, '2026-11-04T12:10:00Z', { changes: { [VERSION]: { by: null, admin: false } } }],
    );
    assert.equal(written(waiting)[FILE], written(first)[FILE]);
    assert.deepEqual(waiting.refusals, []);
    assert.deepEqual(waiting.unconfirmed, [{ file: VERSION, commit: 'c2', post: true }]);
    assert.equal(stateOf(waiting, VERSION).state, 'unconfirmed');
    assert.equal(stateOf(waiting, POST).state, 'live');
    assert.deepEqual(unnamed.refusals.map(({ file, name }) => ({ file, name })), [{ file: VERSION, name: 'refusal.pusher-unconfirmed' }]);
    assert.deepEqual(unnamed.unconfirmed, []);
  });

  test('a post\'s own file an Editor saved stays accepted while an Admin\'s coming version of the legal page is the post', () => {
    const legal = { 'settings.json': { legalPages: { privacyPolicy: 'aaaaaaaaaaaa' } }, [POST]: post(), [VERSION]: version({ status: 'published' }) };
    const changes = { [POST]: { by: 'edith', admin: false }, [VERSION]: { by: 'ada', admin: true } };
    const [, out, later] = history([{ [POST]: post() }, '2026-11-03T12:00:00Z'], [legal, '2026-11-04T12:00:00Z', { changes }], [legal, '2026-11-05T12:00:00Z', { changes }]);
    assert.deepEqual([out.refusals, later.refusals], [[], []]);
    assert.equal(written(later)[FILE], written(out)[FILE]);
  });
});

describe('on a site in several languages', () => {
  const inTwo = { ...site, language: undefined, languages: ['en_GB', 'sv_SE'] };
  const EN = 'articles/en-GB/aaaaaaaaaaaa.md';
  const SV = 'articles/sv-SE/aaaaaaaaaaaa.md';
  const VERSION_EN = 'articles-coming/en-GB/cccccccccccc.md';
  const VERSION_SV = 'articles-coming/sv-SE/cccccccccccc.md';
  const svPost = sourcePost({ title: 'Erbjudandet', slug: 'erbjudandet', status: 'published', date: PUBLISHED }, 'Inget erbjudande är öppet.');
  const svVersion = (fields) => sourcePost({ title: 'Erbjudandet', slug: 'erbjudandet', versionOf: 'aaaaaaaaaaaa', date: PUBLISHED, ...fields }, 'Erbjudandet är öppet.');

  test('a coming version\'s file of one language, uncoupled from the others, replaces the post\'s file of that language alone', () => {
    const files = { [EN]: post(), [SV]: svPost, [VERSION_EN]: version({ status: 'draft', translationsTogether: false }), [VERSION_SV]: svVersion({ status: 'published', translationsTogether: false }) };
    const [result] = history([files, '2026-11-03T12:00:00Z', { site: inTwo }]);
    assert.equal(bodyOf(written(result)['articles/en-GB/offer.md']), 'No offer is open.');
    assert.equal(bodyOf(written(result)['articles/sv-SE/erbjudandet.md']), 'Erbjudandet är öppet.');
    assert.deepEqual([stateOf(result, VERSION_EN).state, stateOf(result, VERSION_SV).state], ['off', 'live']);
    assert.deepEqual(Object.keys(result.ledger.posts), ['en-GB/aaaaaaaaaaaa', 'sv-SE/aaaaaaaaaaaa']);
    assert.deepEqual(result.ledger.versions, { 'articles-coming/sv-SE/cccccccccccc': { post: 'sv-SE/aaaaaaaaaaaa', out: '2026-11-03T12:00:00Z' } });
    assert.equal(frontmatter(written(result)['articles/sv-SE/erbjudandet.md']).translationKey, frontmatter(written(result)['articles/en-GB/offer.md']).translationKey, 'the two are still each other\'s translations');
    assert.deepEqual(result.refusals, []);
  });

  test('a coming version in the folder of a language its post has no file in has no post', () => {
    const [result] = history([{ [EN]: post(), [VERSION_SV]: svVersion({ status: 'published' }) }, '2026-11-03T12:00:00Z', { site: inTwo }]);
    assert.deepEqual({ state: stateOf(result, VERSION_SV).state, why: stateOf(result, VERSION_SV).why }, { state: 'off', why: 'no-post' });
  });
});

describe('a coming version beside what else a post may be', () => {
  test('one that names a post made from a data source is refused', () => {
    const sourced = { ...site, sources: { wire: { label: 'News wire', module: 'sources/wire.js', types: ['story'], every: 15, staleAfter: 60 } } };
    const made = post({ source: { name: 'wire', item: 'release-17', version: 'v1' } });
    const [result] = history([{ [POST]: made, [VERSION]: version({ status: 'published' }) }, '2026-11-03T12:00:00Z', { site: sourced }]);
    assert.deepEqual(result.refusals.map(({ file, name }) => ({ file, name })), [{ file: VERSION, name: 'refusal.version-post-made' }]);
    assert.equal(bodyOf(written(result)[FILE]), 'No offer is open.');
  });

  test('what marks a post as a feed\'s is read in no coming version, so that none makes its post the feed\'s', () => {
    const [result] = history([{ [POST]: post(), [VERSION]: version({ status: 'published', feed: { item: 'tag:example.com,2026:17', version: 'abc' } }) }, '2026-11-03T12:00:00Z']);
    assert.equal(bodyOf(written(result)[FILE]), 'The offer is open.');
    assert.equal(result.ledger.posts.aaaaaaaaaaaa.fromFeed, undefined);
  });

  test('a coming version of a post whose own file a Reviewer changed waits for its post', () => {
    const [, result] = history(
      [{ [POST]: post() }, '2026-11-03T12:00:00Z'],
      [{ [POST]: post({}, 'A Reviewer wrote this.'), [VERSION]: version({ status: 'published' }) }, '2026-11-04T12:00:00Z', { changes: { [POST]: { by: 'rita', admin: false, reviewer: true } } }],
    );
    assert.deepEqual({ state: stateOf(result, VERSION).state, why: stateOf(result, VERSION).why }, { state: 'waiting', why: 'post-unpublished' });
    assert.deepEqual(result.refusals.map(({ file, name }) => ({ file, name })), [{ file: POST, name: 'refusal.reviewer' }]);
    assert.deepEqual(result.keep, [FILE]);
  });

  test('a coming version of the start page an Admin chose is written as the start page', () => {
    const files = { 'settings.json': { startPage: { page: 'aaaaaaaaaaaa' } }, [POST]: post(), [VERSION]: version({ status: 'published' }) };
    const [result] = history([files, '2026-11-03T12:00:00Z']);
    const start = result.files.find(({ path, contents }) => path.endsWith('.md') && typeof contents === 'string' && contents.includes('The offer is open.'));
    assert.ok(start && start.path !== FILE, JSON.stringify(postFiles(result)));
    assert.deepEqual(result.refusals, []);
    assert.equal(stateOf(result, VERSION).state, 'live');
  });

  test('a page\'s coming version that changes its slug moves its children with it', () => {
    const parent = 'pages/aaaaaaaaaaaa.md';
    const child = 'pages/bbbbbbbbbbbb.md';
    const files = {
      [parent]: sourcePost({ title: 'About', slug: 'about', status: 'published' }, 'Text.'),
      [child]: sourcePost({ title: 'Team', slug: 'team', status: 'published', parent: 'aaaaaaaaaaaa' }, 'Text.'),
    };
    const coming = sourcePost({ title: 'About us', slug: 'about-us', status: 'published', versionOf: 'aaaaaaaaaaaa' }, 'Text.');
    const [, result] = history([files, '2026-11-03T12:00:00Z'], [{ ...files, 'pages-coming/cccccccccccc.md': coming }, '2026-11-04T12:00:00Z']);
    assert.deepEqual(postFiles(result), ['pages/about-us.md', 'pages/about-us/team.md']);
    assert.equal(frontmatter(written(result)['pages/about-us/team.md']).oldAddresses, '["/pages/about/team/"]');
    assert.deepEqual(result.refusals, []);
  });

  test('the mass-deletion guard counts no coming version, neither while it waits nor when its file is gone', () => {
    const files = { [POST]: post(), 'articles/bbbbbbbbbbbb.md': sourcePost({ title: 'Terms', slug: 'terms', status: 'published' }, 'Text.') };
    const [first, , gone] = history(
      [{ ...files, [VERSION]: version({ status: 'draft' }), [LATER]: version({ status: 'draft' }), 'articles-coming/eeeeeeeeeeee.md': version({ status: 'draft' }) }, '2026-11-03T12:00:00Z'],
      [{ ...files, [VERSION]: version({ status: 'published' }) }, '2026-11-04T12:00:00Z'],
      [files, '2026-11-05T12:00:00Z'],
    );
    const present = postFiles(first);
    assert.deepEqual(present, [FILE, 'articles/terms.md']);
    assert.deepEqual({ stop: deletion(present, gone).stop, count: deletion(present, gone).count, total: deletion(present, gone).total }, { stop: false, count: 0, total: 2 });
  });

  test('the check of the posts that wait says what would refuse a scheduled coming version at its moment, under its own path', () => {
    const files = { [POST]: post(), [VERSION]: version({ status: 'scheduled', moment: '2026-11-10T08:00:00Z', title: '' }) };
    const now = new Date('2026-11-03T12:00:00Z');
    const built = run(files, site, { now });
    assert.deepEqual(built.refusals, [], 'nothing is refused while it waits');
    const found = foresee({ files: asFiles(files), site, now, ledger: built.ledger, images: namedImages() });
    assert.deepEqual(Object.keys(found), [VERSION]);
    assert.deepEqual(found[VERSION].map(({ name, foreseen, at }) => ({ name, foreseen, at })), [{ name: 'refusal.title-empty', foreseen: true, at: '2026-11-10T08:00:00Z' }]);
  });
});
