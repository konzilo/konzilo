// A share link's run of the intake for a coming version (ADR 0032, ADR 0098): the coming version it
// shares is shown in its post's place, at the post's address, as it is saved, whatever its status
// and moment, and nothing else that is not yet published: no other coming version and no draft.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { run, sourcePost, written } from './lib/intake.js';

const site = {
  language: 'en_GB',
  images: { smallestWidth: 400, displayWidth: 1280 },
  types: {
    story: { label: 'Article', plural: 'Articles', collection: 'articles', address: '/{slug}/', elements: ['paragraph'], fields: { date: {}, modified: {} } },
  },
};

const POST = 'articles/aaaaaaaaaaaa.md';
const VERSION = 'articles-coming/cccccccccccc.md';
const OTHER = 'articles-coming/dddddddddddd.md';
const FILE = 'articles/offer.md';
const PUBLISHED = '2026-10-01T08:00:00Z';
const NOW = '2026-11-03T12:00:00Z';

const post = (fields = {}, body = 'No offer is open.') => sourcePost({ title: 'The offer', slug: 'offer', status: 'published', date: PUBLISHED, ...fields }, body);
const version = (fields = {}, body = 'The offer is open.') => sourcePost({ title: 'The offer', slug: 'offer', versionOf: 'aaaaaaaaaaaa', date: PUBLISHED, ...fields }, body);
const frontmatter = (text) => Object.fromEntries(text.split('---\n')[1].trim().split('\n').map((line) => [line.slice(0, line.indexOf(':')), line.slice(line.indexOf(':') + 2)]));
const bodyOf = (text) => text.split('---\n').slice(2).join('---\n').trim();
const stateOf = (result, file) => result.posts.find((one) => one.file === file);
const postFiles = (result) => result.files.map(({ path }) => path).filter((path) => path.endsWith('.md'));
// A public build, and then a share link's run of `shared` over the same source, from its ledger.
function shared(files, path, options = {}) {
  const built = run(files, site, { now: new Date(NOW), ...options });
  const ledger = JSON.parse(written(built)['.post-ids.json']);
  return { built, result: run(files, site, { now: new Date(NOW), ledger, share: path, ...options }) };
}

test('a share link\'s run writes the post from the coming version it shares, a draft, a scheduled one ahead of its moment or a published one, at the post\'s address', () => {
  for (const fields of [{ status: 'draft' }, { status: 'scheduled', moment: '2026-12-24T08:00:00Z' }, { status: 'published' }, {}]) {
    const { built, result } = shared({ [POST]: post(), [VERSION]: version(fields) }, VERSION);
    if (fields.status !== 'published') assert.equal(bodyOf(written(built)[FILE]), 'No offer is open.', 'the public build shows the post as published');
    assert.deepEqual(result.refusals, []);
    assert.equal(bodyOf(written(result)[FILE]), 'The offer is open.');
    assert.deepEqual(postFiles(result), [FILE], 'in its post\'s place, and nowhere else');
    assert.equal(stateOf(result, VERSION).state, 'live');
    assert.equal(stateOf(result, POST).address, '/offer/');
    assert.equal(stateOf(result, POST).fromVersion, VERSION, 'the post says which coming version it is written from');
  }
});

test('it shows no other coming version of the post that is not out, and no draft', () => {
  const files = {
    [POST]: post(),
    [VERSION]: version({ status: 'draft' }),
    [OTHER]: version({ status: 'scheduled', moment: '2026-12-24T08:00:00Z' }, 'The offer has closed.'),
    'articles/bbbbbbbbbbbb.md': sourcePost({ title: 'A draft', slug: 'a-draft', status: 'draft' }, 'Not yet.'),
  };
  const { result } = shared(files, VERSION);
  assert.deepEqual(result.refusals, []);
  assert.deepEqual(postFiles(result), [FILE]);
  assert.equal(bodyOf(written(result)[FILE]), 'The offer is open.');
  assert.equal(stateOf(result, OTHER).state, 'waiting');
});

test('it lets out no coming version of a post that is a draft, which a live preview shows as published, and a draft post that is shared is shown with none of its own', () => {
  const DRAFT = 'articles/bbbbbbbbbbbb.md';
  const PASSED = 'articles-coming/eeeeeeeeeeee.md';
  const SET_OUT = 'articles-coming/ffffffffffff.md';
  const ELSEWHERE = 'articles-coming/cdcdcdcdcdcd.md';
  const ofDraft = (fields, body) => sourcePost({ title: 'A draft', slug: 'a-draft', versionOf: 'bbbbbbbbbbbb', ...fields }, body);
  const files = {
    [POST]: post(),
    [VERSION]: version({ status: 'draft' }),
    [DRAFT]: sourcePost({ title: 'A draft', slug: 'a-draft', status: 'draft' }, 'Not yet.'),
    [PASSED]: ofDraft({ status: 'scheduled', moment: '2026-11-01T08:00:00Z' }, 'Its moment has come.'),
    [SET_OUT]: ofDraft({ status: 'published' }, 'Set to published.'),
    'articles/abababababab.md': sourcePost({ title: 'Another', slug: 'another', status: 'published', date: PUBLISHED }, 'Another page.'),
    [ELSEWHERE]: sourcePost({ title: 'Another', slug: 'another', versionOf: 'abababababab', status: 'draft', date: PUBLISHED }, 'Another page, rewritten.'),
  };
  // A live preview shows the draft post as published, and so as the coming version that went out last.
  const previewed = run(files, site, { now: new Date(NOW), preview: Object.keys(files) });
  assert.equal(bodyOf(written(previewed)['articles/a-draft.md']), 'Set to published.');
  // A share link's run of another post's coming version shows nothing of the draft post.
  const { result } = shared(files, VERSION);
  assert.deepEqual(result.refusals, []);
  assert.deepEqual(postFiles(result).sort(), ['articles/another.md', FILE]);
  assert.equal(bodyOf(written(result)[FILE]), 'The offer is open.');
  assert.equal(bodyOf(written(result)['articles/another.md']), 'Another page.', 'and no draft coming version of another post');
  assert.equal(stateOf(result, ELSEWHERE).state, 'off');
  for (const file of [PASSED, SET_OUT]) assert.deepEqual({ state: stateOf(result, file).state, why: stateOf(result, file).why }, { state: 'waiting', why: 'post-unpublished' }, file);
  // And a share link's run of the draft post itself shows the post as it is saved.
  const own = shared(files, DRAFT).result;
  assert.deepEqual(own.refusals, []);
  assert.equal(bodyOf(written(own)['articles/a-draft.md']), 'Not yet.');
  assert.equal(Object.hasOwn(stateOf(own, DRAFT), 'fromVersion'), false);
  for (const file of [PASSED, SET_OUT]) assert.deepEqual({ state: stateOf(own, file).state, why: stateOf(own, file).why }, { state: 'waiting', why: 'post-unpublished' }, file);
  assert.equal(bodyOf(written(own)[FILE]), 'No offer is open.', 'and no draft coming version of a published post');
});

test('it is the post in the share\'s run whatever other coming version of the post has gone out', () => {
  const files = {
    [POST]: post(),
    [VERSION]: version({ status: 'draft' }),
    [OTHER]: version({ status: 'published' }, 'The offer has closed.'),
  };
  const { built, result } = shared(files, VERSION);
  assert.equal(bodyOf(written(built)[FILE]), 'The offer has closed.');
  assert.equal(bodyOf(written(result)[FILE]), 'The offer is open.');
  // Whichever file sorts last, should both go out at one moment.
  const swapped = shared({ [POST]: post(), [OTHER]: version({ status: 'draft' }), [VERSION]: version({ status: 'published' }, 'The offer has closed.') }, OTHER);
  assert.equal(bodyOf(written(swapped.result)[FILE]), 'The offer is open.');
});

test('a post the shared coming version dates by its moment is shown with the date it will have: the moment it waits for, or now for a draft', () => {
  const scheduled = shared({ [POST]: post(), [VERSION]: version({ status: 'scheduled', moment: '2026-12-24T08:00:00Z', dateByMoment: true, date: undefined }) }, VERSION);
  assert.equal(frontmatter(written(scheduled.result)[FILE]).date, '2026-12-24T08:00:00Z');
  const draft = shared({ [POST]: post(), [VERSION]: version({ status: 'draft', dateByMoment: true, date: undefined }) }, VERSION);
  assert.equal(frontmatter(written(draft.result)[FILE]).date, NOW);
  const kept = shared({ [POST]: post(), [VERSION]: version({ status: 'scheduled', moment: '2026-12-24T08:00:00Z' }) }, VERSION);
  assert.equal(frontmatter(written(kept.result)[FILE]).date, PUBLISHED, 'and else with the date the version holds');
});

test('a coming version that waits for triggers is shown as any other', () => {
  const files = {
    [POST]: post(),
    [VERSION]: version({ status: 'scheduled', triggers: [[{ published: [[{ type: 'story' }]], since: '2026-11-05T00:00:00Z' }]] }),
    'articles/bbbbbbbbbbbb.md': sourcePost({ title: 'A draft', slug: 'a-draft', status: 'draft' }, 'Not yet.'),
  };
  const { built, result } = shared(files, VERSION);
  assert.equal(stateOf(built, VERSION).state, 'waiting');
  assert.deepEqual(result.refusals, []);
  assert.equal(bodyOf(written(result)[FILE]), 'The offer is open.');
  assert.deepEqual(postFiles(result), [FILE]);
});

test('a coming version whose post is not published is shown nowhere, and one with no post neither', () => {
  const unpublished = shared({ [POST]: post({ status: 'draft' }), [VERSION]: version({ status: 'draft' }) }, VERSION);
  assert.deepEqual(postFiles(unpublished.result), []);
  assert.deepEqual({ state: stateOf(unpublished.result, VERSION).state, why: stateOf(unpublished.result, VERSION).why }, { state: 'waiting', why: 'post-unpublished' });
  assert.equal(unpublished.result.posts.some((one) => one.fromVersion), false);
  const alone = shared({ [VERSION]: version({ status: 'draft' }) }, VERSION);
  assert.deepEqual(postFiles(alone.result), []);
  assert.equal(stateOf(alone.result, VERSION).why, 'no-post');
});

test('a shared coming version the site refuses leaves the post as it is published, and is reported as refused', () => {
  const { result } = shared({ [POST]: post(), [VERSION]: version({ status: 'draft', title: '<b>The offer</b>' }) }, VERSION);
  assert.equal(bodyOf(written(result)[FILE]), 'No offer is open.');
  assert.equal(stateOf(result, VERSION).state, 'refused');
  assert.equal(stateOf(result, POST).fromVersion, undefined);
});

test('on a site in two languages the shared file alone replaces its post, whatever holds it to its other language, which stays as published', () => {
  const two = { ...site, language: undefined, languages: ['en_GB', 'sv_SE'] };
  const files = {
    'articles/en-GB/aaaaaaaaaaaa.md': post(),
    'articles/sv-SE/aaaaaaaaaaaa.md': post({ title: 'Erbjudandet', slug: 'erbjudandet' }, 'Inget erbjudande är öppet.'),
    'articles-coming/en-GB/cccccccccccc.md': version({ status: 'draft' }),
    'articles-coming/sv-SE/cccccccccccc.md': version({ status: 'published', title: 'Erbjudandet', slug: 'erbjudandet' }, 'Erbjudandet är öppet.'),
  };
  const { built, result } = shared(files, 'articles-coming/sv-SE/cccccccccccc.md', { site: two });
  assert.equal(stateOf(built, 'articles-coming/sv-SE/cccccccccccc.md').state, 'held-back', 'on the public site it waits for its other language, which is a draft');
  assert.deepEqual(result.refusals, []);
  assert.equal(bodyOf(written(result)['articles/en-GB/offer.md']), 'No offer is open.');
  assert.equal(bodyOf(written(result)['articles/sv-SE/erbjudandet.md']), 'Erbjudandet är öppet.');
  assert.equal(stateOf(result, 'articles-coming/sv-SE/cccccccccccc.md').state, 'live');
  assert.equal(stateOf(result, 'articles-coming/en-GB/cccccccccccc.md').state, 'off');
});

test('a public build says which coming version a post is written from, and which one was brought into its own file', () => {
  const out = run({ [POST]: post(), [VERSION]: version({ status: 'published' }) }, site, { now: new Date(NOW) });
  assert.equal(stateOf(out, POST).fromVersion, VERSION);
  const waiting = run({ [POST]: post(), [VERSION]: version({ status: 'draft' }) }, site, { now: new Date(NOW) });
  assert.equal(Object.hasOwn(stateOf(waiting, POST), 'fromVersion'), false);
  // Once the version writer's save has brought it in, the file's last change names it.
  const ledger = JSON.parse(written(out)['.post-ids.json']);
  const saved = run({ [POST]: post({}, 'The offer is open.') }, site, { now: new Date('2026-11-03T12:01:00Z'), ledger, changes: { [POST]: { by: 'ebba', admin: false, reviewer: false, feedReader: false, versionFile: VERSION } } });
  assert.equal(stateOf(saved, POST).fromVersion, VERSION);
  const later = run({ [POST]: post({}, 'Changed since.') }, site, { now: new Date('2026-11-03T12:02:00Z'), ledger, changes: { [POST]: { by: 'ebba', admin: false, reviewer: false, feedReader: false } } });
  assert.equal(Object.hasOwn(stateOf(later, POST), 'fromVersion'), false);
});
