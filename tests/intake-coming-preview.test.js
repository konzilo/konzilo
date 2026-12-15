// A coming version in a live preview's run of the intake (ADRs 0032, 0098): a tab shows a post, at
// the moment it shows, as the coming version that went out last by then, a draft post's too, and
// one coming version, or a post's own file, is the post where it is asked for, `coming`, whatever
// its own status and moment. A draft coming version is on nowhere else.

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { foresee } from '../src/intake/foresee.js';
import { asFiles, namedImages, run, sourcePost, written } from './lib/intake.js';

const site = {
  language: 'en_GB',
  images: { smallestWidth: 400, displayWidth: 1280 },
  types: {
    story: { label: 'Article', plural: 'Articles', collection: 'articles', address: '/{slug}/', elements: ['paragraph'], fields: { date: {}, modified: {} } },
  },
};

const POST = 'articles/aaaaaaaaaaaa.md';
const VERSION = 'articles-coming/cccccccccccc.md';
const SECOND = 'articles-coming/dddddddddddd.md';
const FILE = 'articles/offer.md';
const PUBLISHED = '2026-10-01T08:00:00Z';
const NOW = new Date('2026-11-03T12:00:00Z');
const AHEAD = '2026-11-10T08:00:00Z';

const post = (fields = {}, body = 'No offer is open.') => sourcePost({ title: 'The offer', slug: 'offer', status: 'published', date: PUBLISHED, ...fields }, body);
const version = (fields = {}, body = 'The offer is open.') => sourcePost({ title: 'The offer', slug: 'offer', versionOf: 'aaaaaaaaaaaa', date: PUBLISHED, ...fields }, body);
const bodyOf = (text) => text.split('---\n').slice(2).join('---\n').trim();
const stateOf = (result, file) => result.posts.find((one) => one.file === file);
// A live preview's run: every saved file is shown, as the preview's runner asks for it.
const preview = (files, options = {}) => run(files, site, { now: NOW, preview: Object.keys(files), ...options });

describe('a coming version that is asked for', () => {
  const files = { [POST]: post(), [VERSION]: version({ status: 'draft' }), [SECOND]: version({ status: 'draft' }, 'The offer has closed.') };

  test('a draft is on nowhere it is not asked for', () => {
    const result = preview(files);
    assert.equal(bodyOf(written(result)[FILE]), 'No offer is open.');
    assert.equal(stateOf(result, VERSION).state, 'off');
    assert.equal(stateOf(result, SECOND).state, 'off');
  });

  test('a draft that is asked for is its post, at the post\'s address, and no other draft is', () => {
    const result = preview(files, { coming: VERSION });
    assert.deepEqual(result.refusals, []);
    assert.equal(bodyOf(written(result)[FILE]), 'The offer is open.');
    assert.equal(stateOf(result, VERSION).state, 'live');
    assert.equal(stateOf(result, SECOND).state, 'off');
    assert.equal(stateOf(result, POST).address, '/offer/');
    assert.deepEqual(Object.keys(result.ledger.posts), ['aaaaaaaaaaaa']);
  });

  test('one scheduled for a moment ahead is its post now where it is asked for', () => {
    const result = preview({ [POST]: post(), [VERSION]: version({ status: 'scheduled', moment: AHEAD }) }, { coming: VERSION });
    assert.equal(bodyOf(written(result)[FILE]), 'The offer is open.');
    assert.equal(stateOf(result, VERSION).state, 'live');
  });

  test('it is its post over one that went out by itself', () => {
    const result = preview({ [POST]: post(), [VERSION]: version({ status: 'draft' }), [SECOND]: version({ status: 'published' }, 'The offer has closed.') }, { coming: VERSION });
    assert.equal(bodyOf(written(result)[FILE]), 'The offer is open.');
    assert.equal(stateOf(result, VERSION).state, 'live');
  });

  test('what refuses it is told under its own path, and its post is left as it is', () => {
    const result = preview({ [POST]: post(), [VERSION]: version({ status: 'draft', title: '' }) }, { coming: VERSION });
    assert.ok(result.refusals.some((one) => one.file === VERSION && one.field?.name === 'title'), JSON.stringify(result.refusals));
    assert.equal(stateOf(result, VERSION).state, 'refused');
    assert.equal(bodyOf(written(result)[FILE]), 'No offer is open.');
  });

  test('a post\'s own file that is asked for is the post, whatever coming version has gone out', () => {
    const out = { [POST]: post(), [VERSION]: version({ status: 'published' }) };
    assert.equal(bodyOf(written(preview(out))[FILE]), 'The offer is open.');
    const result = preview(out, { coming: POST });
    assert.equal(bodyOf(written(result)[FILE]), 'No offer is open.');
    assert.notEqual(stateOf(result, VERSION).state, 'live');
    assert.deepEqual(result.refusals, []);
  });

  test('a build for the public site asks for none, and a draft stays off there', () => {
    const result = run(files, site, { now: NOW });
    assert.equal(bodyOf(written(result)[FILE]), 'No offer is open.');
  });
});

describe('a coming version of a post the preview alone shows', () => {
  const files = { [POST]: post({ status: 'draft' }), [VERSION]: version({ status: 'scheduled', moment: AHEAD }) };

  test('waits for its moment, and from it on the post is shown as it', () => {
    const before = preview(files);
    assert.equal(bodyOf(written(before)[FILE]), 'No offer is open.');
    assert.equal(stateOf(before, VERSION).state, 'waiting');
    assert.equal(stateOf(before, VERSION).at, AHEAD);
    const after = preview(files, { now: new Date(AHEAD), ledger: before.ledger });
    assert.deepEqual(after.refusals, []);
    assert.equal(bodyOf(written(after)[FILE]), 'The offer is open.');
    assert.equal(stateOf(after, VERSION).state, 'live');
  });

  test('a draft that is asked for is the post there too', () => {
    const result = preview({ [POST]: post({ status: 'draft' }), [VERSION]: version({ status: 'draft' }) }, { coming: VERSION });
    assert.equal(bodyOf(written(result)[FILE]), 'The offer is open.');
  });

  test('a share link\'s build shows the post it shares as it is saved, and no coming version in its place', () => {
    const result = run({ [POST]: post({ status: 'draft' }), [VERSION]: version({ status: 'published' }) }, site, { now: NOW, share: POST });
    assert.equal(bodyOf(written(result)[FILE]), 'No offer is open.');
    assert.equal(stateOf(result, VERSION).why, 'post-unpublished');
  });
});

// A share link's build of a coming version asks for it as a live preview does, by the one rule of
// the intake (ADRs 0032, 0098): what a share link's run shares is asked for as its post.
describe('a coming version asked for by a live preview and one a share link\'s run shares', () => {
  const frontmatter = (text) => Object.fromEntries(text.split('---\n')[1].trim().split('\n').map((line) => [line.slice(0, line.indexOf(':')), line.slice(line.indexOf(':') + 2)]));
  const triggers = [[{ published: [[{ type: 'story' }]], since: '2026-11-05T00:00:00Z' }]];
  const asked = (files) => preview(files, { coming: VERSION });
  const shared = (files) => run(files, site, { now: NOW, share: VERSION });

  test('are their posts alike, whatever their status, over one that went out by itself', () => {
    for (const fields of [{ status: 'draft' }, { status: 'scheduled', moment: AHEAD }, { status: 'scheduled', triggers }, { status: 'published' }]) {
      const files = { [POST]: post(), [VERSION]: version(fields), [SECOND]: version({ status: 'published' }, 'The offer has closed.') };
      for (const result of [asked(files), shared(files)]) {
        assert.deepEqual(result.refusals, [], JSON.stringify(fields));
        assert.equal(bodyOf(written(result)[FILE]), 'The offer is open.', JSON.stringify(fields));
        assert.equal(stateOf(result, VERSION).state, 'live');
        assert.equal(stateOf(result, POST).fromVersion, VERSION);
        assert.deepEqual({ state: stateOf(result, SECOND).state, why: stateOf(result, SECOND).why }, { state: 'off', why: 'replaced' });
      }
    }
  });

  test('wait for a post that is not on, and say so', () => {
    const files = { [POST]: post({ status: 'draft' }), [VERSION]: version({ status: 'draft' }) };
    for (const result of [run(files, site, { now: NOW, preview: [VERSION], coming: VERSION }), shared(files)]) {
      assert.equal(written(result)[FILE], undefined);
      assert.deepEqual({ state: stateOf(result, VERSION).state, why: stateOf(result, VERSION).why }, { state: 'waiting', why: 'post-unpublished' });
    }
  });

  test('are asked for as nothing where the site refuses them, or they name no post', () => {
    for (const result of [asked({ [POST]: post(), [VERSION]: version({ status: 'draft', title: '' }) }), shared({ [POST]: post(), [VERSION]: version({ status: 'draft', title: '' }) })]) {
      assert.equal(stateOf(result, VERSION).state, 'refused');
      assert.equal(bodyOf(written(result)[FILE]), 'No offer is open.');
    }
    for (const result of [asked({ [VERSION]: version({ status: 'published' }) }), shared({ [VERSION]: version({ status: 'published' }) })]) {
      assert.deepEqual({ state: stateOf(result, VERSION).state, why: stateOf(result, VERSION).why }, { state: 'off', why: 'no-post' });
      assert.equal(written(result)[FILE], undefined);
    }
  });

  test('differ in one thing: the preview\'s is its post from the moment the run stands at, and the share\'s from the moment it waits for', () => {
    const files = { [POST]: post(), [VERSION]: version({ status: 'scheduled', moment: AHEAD, dateByMoment: true, date: undefined }) };
    assert.equal(frontmatter(written(asked(files))[FILE]).date, '2026-11-03T12:00:00Z');
    assert.equal(frontmatter(written(shared(files))[FILE]).date, AHEAD);
    // At the version's moment, where the pane and the toolbar's entry show it, the two agree.
    assert.equal(frontmatter(written(preview(files, { now: new Date(AHEAD), coming: VERSION }))[FILE]).date, AHEAD);
  });
});

describe('the check ahead of a coming version that waits for triggers nothing tells the moment of', () => {
  // An article published from a day ahead on, which nothing scheduled is.
  const triggers = [[{ published: [[{ type: 'story' }]], since: '2026-11-05T00:00:00Z' }]];
  const files = (fields = {}) => ({ [POST]: post(), [VERSION]: version({ status: 'scheduled', triggers, ...fields }) });
  const options = (given) => ({ files: asFiles(given), site, now: NOW, images: namedImages() });

  test('says what would refuse it as the site stands now, under its own path', () => {
    const found = foresee(options(files({ title: '' })));
    assert.deepEqual(Object.keys(found), [VERSION]);
    assert.ok(found[VERSION].every((one) => one.foreseen === true && one.at === null));
    assert.ok(found[VERSION].some((one) => one.field?.name === 'title'), JSON.stringify(found));
  });

  test('says nothing of one nothing would refuse', () => {
    assert.deepEqual(foresee(options(files())), {});
  });
});
