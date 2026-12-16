// The save that writes *published* for a post that went out (ADR 0098), through the intake: the
// form of such a post holds the status published from the moment it has read that the post is
// live, and its next save writes that. A post that went out by its triggers holds no date in its
// file, and the site dated it by the moment they came to hold, so that save writes that date with
// the status and takes the triggers out: the build of the save then writes the same content file
// at the same address as the build before it.

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { frontMatterOf } from '../src/cms/groups/source.js';
import { wentOutValues } from '../src/cms/post-status/model.js';
import { run, sourcePost, written } from './lib/intake.js';

const site = {
  language: 'en_GB',
  images: { smallestWidth: 400, displayWidth: 1280 },
  types: { story: { label: 'Article', plural: 'Articles', collection: 'articles', address: '/{year}/{slug}/', elements: ['paragraph'], fields: { date: {}, modified: {} } } },
};
const WAITER = 'articles/aaaaaaaaaaaa.md';
const LAUNCH = 'articles/bbbbbbbbbbbb.md';
const WAITS_TOO = 'articles/cccccccccccc.md';
const at = (text) => new Date(text);
// A source file's fields, without its body.
const fieldsOf = (file) => {
  const { body: _body, ...fields } = frontMatterOf(file);
  return fields;
};
const stateOf = (result, file) => result.posts.find((one) => one.file === file);

// A status group's values as Sveltia holds them in a form, flat, from what a source file holds,
// and a source file's fields from them.
const STATUS_KEYS = ['status', 'date', 'triggers'];
function flat(value, path, into = {}) {
  if (Array.isArray(value)) value.forEach((one, index) => flat(one, `${path}.${index}`, into));
  else if (value !== null && typeof value === 'object') for (const [key, one] of Object.entries(value)) flat(one, `${path}.${key}`, into);
  else into[path] = value;
  return into;
}
const inForm = (fields) => Object.fromEntries(STATUS_KEYS.filter((key) => fields[key] !== undefined).flatMap((key) => Object.entries(flat(fields[key], `group-status.${key}`))));
function fromForm(values) {
  const fields = {};
  for (const [path, value] of Object.entries(values)) {
    const keys = path.split('.').slice(1);
    let within = fields;
    keys.forEach((key, index) => {
      if (index === keys.length - 1) within[key] = value;
      else within = (within[key] ??= /^\d+$/.test(keys[index + 1]) ? [] : {});
    });
  }
  return fields;
}

// The file as the form's save writes it once the post went out: what the form holds from then on,
// by the date the publish status tells of the post, with the rest of the file as it was.
function savedFromForm(file, { date }) {
  const fields = fieldsOf(file);
  const held = fromForm(wentOutValues(inForm(fields), date));
  const rest = Object.fromEntries(Object.entries(fields).filter(([key]) => !STATUS_KEYS.includes(key)));
  return sourcePost({ ...rest, ...held }, 'Text.');
}

describe('the save that writes published for a post that went out', () => {
  // A moment long passed, or the publishing of a story: read first when the moment had passed, the
  // post went out at once, dated by its moment.
  const triggers = [[{ moment: '2026-11-21T08:00:00Z' }, { published: [[{ type: 'story' }]], since: '2026-11-20T10:00:00Z' }]];
  const waiter = sourcePost({ title: 'The waiting post', slug: 'waiting', status: 'scheduled', triggers }, 'Text.');
  // Another post, which waits for the publishing of the first by its title.
  const waitsToo = sourcePost({ title: 'The sequel', slug: 'sequel', status: 'scheduled', triggers: [[{ published: [[{ words: 'waiting' }]], since: '2026-12-30T10:00:00Z' }]] }, 'Text.');

  test('leaves the content file and the address of a post that went out by its triggers as they were', () => {
    const out = run({ [WAITER]: waiter }, site, { now: at('2027-01-02T08:00:00Z') });
    const before = run({ [WAITER]: waiter }, site, { ledger: out.ledger, now: at('2027-01-03T08:00:00Z') });
    assert.equal(stateOf(before, WAITER).state, 'live');
    assert.equal(stateOf(before, WAITER).date, '2026-11-21T08:00:00Z', 'the publish status tells the date the site gave it');
    assert.equal(stateOf(before, WAITER).address, '/2026/waiting/');

    const saved = savedFromForm(waiter, { date: stateOf(before, WAITER).date });
    assert.deepEqual(fieldsOf(saved), { title: 'The waiting post', slug: 'waiting', status: 'published', date: '2026-11-21T08:00:00Z' }, 'the status, the date it went out by, and no triggers');
    const after = run({ [WAITER]: saved }, site, { ledger: before.ledger, now: at('2027-01-04T08:00:00Z') });
    assert.equal(stateOf(after, WAITER).state, 'live');
    assert.equal(stateOf(after, WAITER).address, '/2026/waiting/');
    assert.equal(written(after)['articles/waiting.md'], written(before)['articles/waiting.md']);
    assert.deepEqual(after.refusals, []);
    assert.deepEqual(after.ledger.posts.aaaaaaaaaaaa.addresses, ['/2026/waiting/'], 'no old address is left behind');
  });

  test('leaves a post that waits for its publishing as it stood', () => {
    const files = { [WAITER]: waiter, [WAITS_TOO]: waitsToo };
    const out = run({ [WAITER]: waiter }, site, { now: at('2027-01-02T08:00:00Z') });
    const before = run(files, site, { ledger: out.ledger, now: at('2027-01-03T08:00:00Z') });
    const saved = savedFromForm(waiter, { date: stateOf(before, WAITER).date });
    const after = run({ ...files, [WAITER]: saved }, site, { ledger: before.ledger, now: at('2027-01-04T08:00:00Z') });
    assert.equal(stateOf(before, WAITS_TOO).state, 'waiting');
    assert.equal(stateOf(after, WAITS_TOO).state, 'waiting', 'the save is no publishing');
  });

  test('leaves the file of a post that went out at a moment alone with its date, and writes the status', () => {
    const scheduled = sourcePost({ title: 'The launch', slug: 'launch', status: 'scheduled', date: '2026-11-21T08:00:00Z' }, 'Text.');
    const waited = run({ [LAUNCH]: scheduled }, site, { now: at('2026-11-20T08:00:00Z') });
    const before = run({ [LAUNCH]: scheduled }, site, { ledger: waited.ledger, now: at('2026-11-22T08:00:00Z') });
    const saved = savedFromForm(scheduled, { date: stateOf(before, LAUNCH).date });
    assert.deepEqual(fieldsOf(saved), { title: 'The launch', slug: 'launch', status: 'published', date: '2026-11-21T08:00:00Z' });
    const after = run({ [LAUNCH]: saved }, site, { ledger: before.ledger, now: at('2026-11-23T08:00:00Z') });
    assert.equal(written(after)['articles/launch.md'], written(before)['articles/launch.md']);
    assert.equal(stateOf(after, LAUNCH).address, stateOf(before, LAUNCH).address);
  });
});
