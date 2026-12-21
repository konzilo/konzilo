// A coming version in a publishing set (ADR 0084, ADR 0098): a set names it by its own ID, with new
// posts and with other posts' coming versions, and its members go out together, at the moment the
// last of them is due, or not at all. Its languages form a set by default, as a post's translations do.

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { run, sourcePost, written } from './lib/intake.js';

const site = {
  language: 'en_GB',
  images: { smallestWidth: 400, displayWidth: 1280 },
  types: {
    story: { label: 'Article', plural: 'Articles', collection: 'articles', address: '/{slug}/', elements: ['paragraph'], fields: { date: {}, modified: {} } },
  },
};

const PAGE = 'articles/aaaaaaaaaaaa.md';
const VERSION = 'articles-coming/cccccccccccc.md';
const PRESS = 'articles/pressrelease.md';
const SETS = 'publishing-sets.json';
const PUBLISHED = '2026-10-01T08:00:00Z';
const sets = (...lists) => ({ [SETS]: { sets: lists.map((ids) => ({ members: ids.map((post) => ({ post })) })) } });
const together = sets(['cccccccccccc', 'pressrelease']);

const at = (text) => new Date(text);
const page = (fields = {}, body = 'No offer is open.') => sourcePost({ title: 'The offer', slug: 'offer', status: 'published', date: PUBLISHED, ...fields }, body);
const version = (fields = {}, body = 'The offer is open.') => sourcePost({ title: 'The offer', slug: 'offer', versionOf: 'aaaaaaaaaaaa', date: PUBLISHED, ...fields }, body);
const press = (fields = {}) => sourcePost({ title: 'The press release', slug: 'press', status: 'published', ...fields }, 'Text.');
const frontmatter = (text) => Object.fromEntries(text.split('---\n')[1].trim().split('\n').map((line) => [line.slice(0, line.indexOf(':')), line.slice(line.indexOf(':') + 2)]));
const bodyOf = (text) => text.split('---\n').slice(2).join('---\n').trim();
const stateOf = (result, file) => result.posts.find((one) => one.file === file);

// A history of builds, each at its moment, from the ledger the last left.
function history(onSite, ...steps) {
  let ledger = null;
  return steps.map(([files, now, options = {}]) => {
    const result = run(files, onSite, { ledger, now: at(now), ...options });
    ledger = JSON.parse(written(result)['.post-ids.json']);
    return result;
  });
}

describe('a coming version in a publishing set with a new post', () => {
  test('goes out with it in the same build, at the later of their moments, and neither before', () => {
    const files = { ...together, [PAGE]: page(), [VERSION]: version({ status: 'scheduled', moment: '2026-11-10T08:00:00Z' }), [PRESS]: press({ status: 'scheduled', date: '2026-11-10T09:00:00Z' }) };
    const [before, between, after] = history(site, [files, '2026-11-09T12:00:00Z'], [files, '2026-11-10T08:30:00Z'], [files, '2026-11-10T09:00:20Z']);
    assert.equal(bodyOf(written(before)['articles/offer.md']), 'No offer is open.');
    assert.equal(bodyOf(written(between)['articles/offer.md']), 'No offer is open.', 'the version waits for the press release');
    assert.equal(written(between)['articles/press.md'], undefined);
    assert.equal(stateOf(between, VERSION).state, 'held-back');
    assert.equal(stateOf(between, VERSION).at, '2026-11-10T09:00:00Z');
    assert.deepEqual(stateOf(between, VERSION).heldBy, { file: PRESS, id: 'pressrelease', type: 'story', title: 'The press release', why: 'moment', at: '2026-11-10T09:00:00Z' });
    assert.equal(between.next, '2026-11-10T09:00:00Z');
    assert.equal(bodyOf(written(after)['articles/offer.md']), 'The offer is open.');
    assert.equal(frontmatter(written(after)['articles/press.md']).date, '2026-11-10T09:00:00Z');
    assert.equal(stateOf(after, VERSION).state, 'live');
    assert.equal(stateOf(after, VERSION).out, '2026-11-10T09:00:00Z', 'the version went out at the set\'s moment');
    assert.equal(frontmatter(written(after)['articles/offer.md']).modified, '2026-11-10T09:00:00Z');
    assert.equal(frontmatter(written(after)['articles/offer.md']).date, PUBLISHED, 'the post keeps its date');
    assert.deepEqual(after.refusals, []);
    assert.deepEqual(after.warnings.filter(({ post }) => post), [], 'both waited, so nothing is said');
  });
  test('one dated after its own moment and no later than the set\'s goes out with the set, and one dated after the set\'s moment is refused at it, and holds the new post back', () => {
    const SET = '2026-11-10T09:00:00Z';
    const files = (date) => ({ ...together, [PAGE]: page(), [VERSION]: version({ status: 'scheduled', moment: '2026-11-10T08:00:00Z', date }), [PRESS]: press({ status: 'scheduled', date: SET }) });
    const [out] = history(site, [files('2026-11-10T08:30:00Z'), '2026-11-10T09:00:20Z']);
    assert.deepEqual(out.refusals, []);
    assert.equal(frontmatter(written(out)['articles/offer.md']).date, '2026-11-10T08:30:00Z');
    const [before, at] = history(site, [files('2026-11-10T09:30:00Z'), '2026-11-10T08:30:00Z'], [files('2026-11-10T09:30:00Z'), '2026-11-10T09:00:20Z']);
    assert.deepEqual(before.refusals, []);
    assert.deepEqual(at.refusals.map(({ file, name, values }) => ({ file, name, moment: values.moment.moment })), [{ file: VERSION, name: 'refusal.version-date-after', moment: SET }]);
    assert.equal(bodyOf(written(at)['articles/offer.md']), 'No offer is open.');
    assert.equal(written(at)['articles/press.md'], undefined, 'the set goes out together or not at all');
    assert.deepEqual([stateOf(at, PRESS).state, stateOf(at, PRESS).heldBy.why, stateOf(at, PRESS).heldBy.file], ['held-back', 'refused', VERSION]);
  });
});

describe('a coming version in a publishing set that is not wholly due', () => {
  test('is held back while the new post is a draft, its post unchanged on the site, and its status names the post that holds it', () => {
    const waiting = { ...together, [PAGE]: page(), [VERSION]: version({ status: 'scheduled', moment: '2026-11-10T08:00:00Z' }), [PRESS]: press({ status: 'draft' }) };
    const ready = { ...waiting, [PRESS]: press({ status: 'scheduled', date: '2026-11-10T10:00:00Z' }) };
    const [held, still, out] = history(site, [waiting, '2026-11-10T09:00:00Z'], [ready, '2026-11-10T09:30:00Z'], [ready, '2026-11-10T10:00:10Z']);
    assert.equal(bodyOf(written(held)['articles/offer.md']), 'No offer is open.');
    assert.deepEqual(stateOf(held, VERSION), {
      file: VERSION,
      id: 'cccccccccccc',
      type: 'story',
      title: 'The offer',
      state: 'held-back',
      status: 'scheduled',
      at: null,
      versionOf: 'aaaaaaaaaaaa',
      heldBy: { file: PRESS, id: 'pressrelease', type: 'story', title: 'The press release', why: 'draft', at: null },
      address: null,
      shown: false,
    });
    assert.equal(stateOf(held, PAGE).state, 'live');
    assert.equal(stateOf(held, PRESS).state, 'off');
    assert.equal(held.next, null);
    assert.deepEqual(held.refusals, []);
    assert.equal(bodyOf(written(still)['articles/offer.md']), 'No offer is open.');
    assert.equal(bodyOf(written(out)['articles/offer.md']), 'The offer is open.');
    assert.equal(stateOf(out, VERSION).out, '2026-11-10T10:00:00Z');
    assert.deepEqual(out.warnings.filter(({ post }) => post), [], 'it waited for its set, so nothing is said of its moment');
  });

  test('holds the new post back while it is a draft itself, named by its post\'s title as a coming version', () => {
    const files = { ...together, [PAGE]: page(), [VERSION]: version({ status: 'draft', title: 'The offer, open' }), [PRESS]: press() };
    const [result] = history(site, [files, '2026-11-10T09:00:00Z']);
    assert.equal(written(result)['articles/press.md'], undefined);
    assert.equal(stateOf(result, PRESS).state, 'held-back');
    assert.deepEqual(stateOf(result, PRESS).heldBy, { file: VERSION, id: 'cccccccccccc', type: 'story', title: 'The offer', why: 'draft', at: null, versionOf: 'aaaaaaaaaaaa' });
    assert.equal(stateOf(result, VERSION).state, 'off');
  });

  test('a coming version the intake refuses as its post holds the set, the post as it was and the new post held back naming it', () => {
    const files = { ...together, [PAGE]: page(), [VERSION]: version({ status: 'published', title: '<b>Refused</b>' }), [PRESS]: press() };
    const [result] = history(site, [files, '2026-11-10T09:00:00Z']);
    assert.equal(bodyOf(written(result)['articles/offer.md']), 'No offer is open.');
    assert.equal(written(result)['articles/press.md'], undefined, 'the press release goes out with the version or not at all');
    assert.deepEqual([...new Set(result.refusals.map(({ file }) => file))], [VERSION]);
    assert.equal(stateOf(result, VERSION).state, 'refused');
    assert.equal(stateOf(result, PRESS).state, 'held-back');
    assert.deepEqual({ file: stateOf(result, PRESS).heldBy.file, why: stateOf(result, PRESS).heldBy.why }, { file: VERSION, why: 'refused' });
  });

  test('a new post refused once the sets were reckoned holds the coming version, whose post stays as it was', () => {
    const files = { ...together, [PAGE]: page(), [VERSION]: version({ status: 'published' }), [PRESS]: press({ title: '<b>Refused</b>' }) };
    const [result] = history(site, [files, '2026-11-10T09:00:00Z']);
    assert.equal(bodyOf(written(result)['articles/offer.md']), 'No offer is open.');
    assert.deepEqual([...new Set(result.refusals.map(({ file }) => file))], [PRESS]);
    assert.equal(stateOf(result, VERSION).state, 'held-back');
    assert.deepEqual({ file: stateOf(result, VERSION).heldBy.file, why: stateOf(result, VERSION).heldBy.why }, { file: PRESS, why: 'refused' });
  });

  test('one set to published is due from the build that first took it, so the set is dated by the scheduled member\'s moment', () => {
    const files = { ...together, [PAGE]: page(), [VERSION]: version({ status: 'published', dateByMoment: true }), [PRESS]: press({ status: 'scheduled', date: '2026-11-10T09:00:00Z' }) };
    const [before, after] = history(site, [files, '2026-11-10T07:00:00Z'], [files, '2026-11-10T09:00:20Z']);
    assert.equal(stateOf(before, VERSION).state, 'held-back');
    assert.equal(stateOf(before, VERSION).status, 'published');
    assert.equal(stateOf(before, VERSION).heldBy.why, 'moment');
    assert.equal(frontmatter(written(after)['articles/press.md']).date, '2026-11-10T09:00:00Z');
    assert.equal(stateOf(after, VERSION).out, '2026-11-10T09:00:00Z');
    assert.equal(frontmatter(written(after)['articles/offer.md']).date, '2026-11-10T09:00:00Z');
  });
});

describe('a coming version that went out with a publishing set', () => {
  const files = { ...together, [PAGE]: page(), [VERSION]: version({ status: 'scheduled', moment: '2026-11-10T08:00:00Z', dateByMoment: true }), [PRESS]: press({ status: 'scheduled', date: '2026-11-10T09:00:00Z' }) };

  test('dates its post by the set\'s moment, where the post is dated by the moment the version goes out, and the same in every later build', () => {
    const [, after, later] = history(site, [files, '2026-11-09T12:00:00Z'], [files, '2026-11-10T09:00:20Z'], [files, '2026-11-12T12:00:00Z']);
    for (const result of [after, later]) {
      assert.equal(frontmatter(written(result)['articles/offer.md']).date, '2026-11-10T09:00:00Z');
      assert.equal(frontmatter(written(result)['articles/offer.md']).modified, '2026-11-10T09:00:00Z');
      assert.equal(stateOf(result, VERSION).out, '2026-11-10T09:00:00Z');
    }
    assert.equal(written(later)['articles/offer.md'], written(after)['articles/offer.md']);
  });

  test('is recorded in the ledger with the set\'s moment and its own, as the new post is, each naming the other', () => {
    const [, after] = history(site, [files, '2026-11-09T12:00:00Z'], [files, '2026-11-10T09:00:20Z']);
    assert.deepEqual(after.ledger.versions, {
      'articles-coming/cccccccccccc': { post: 'aaaaaaaaaaaa', awaited: '2026-11-10T08:00:00Z', out: '2026-11-10T09:00:00Z', publishedWith: { posts: ['pressrelease'], at: '2026-11-10T09:00:00Z', own: '2026-11-10T08:00:00Z' } },
    });
    assert.deepEqual(after.ledger.posts.pressrelease.publishedWith, { posts: ['articles-coming/cccccccccccc'], at: '2026-11-10T09:00:00Z', own: '2026-11-10T09:00:00Z' });
    assert.equal(after.ledger.posts.aaaaaaaaaaaa.publishedWith, undefined, 'the post itself went out with no set');
  });

  test('is free of the set, as the new post is, whose later change goes out alone', () => {
    const changed = { ...files, [PRESS]: press({ status: 'scheduled', date: '2026-11-10T09:00:00Z', title: 'The press release, corrected' }), [VERSION]: version({ status: 'draft' }) };
    const [, after, later] = history(site, [files, '2026-11-09T12:00:00Z'], [files, '2026-11-10T09:00:20Z'], [changed, '2026-11-11T09:00:00Z']);
    assert.equal(stateOf(after, VERSION).wentOut, true);
    assert.equal(stateOf(after, PRESS).wentOut, true);
    assert.match(written(later)['articles/press.md'], /title: "The press release, corrected"/);
    assert.equal(stateOf(later, PRESS).state, 'live');
  });
});

describe('a coming version that waits for its post, in a publishing set', () => {
  test('holds the new post back while its post is unpublished, and says itself that it waits for its post', () => {
    const files = { ...together, [PAGE]: page({ status: 'draft' }), [VERSION]: version({ status: 'published' }), [PRESS]: press() };
    const [first, result] = history(site, [{ [PAGE]: page() }, '2026-11-03T12:00:00Z'], [files, '2026-11-10T09:00:00Z']);
    assert.equal(stateOf(first, PAGE).state, 'live');
    assert.equal(written(result)['articles/press.md'], undefined);
    assert.deepEqual({ state: stateOf(result, VERSION).state, why: stateOf(result, VERSION).why }, { state: 'waiting', why: 'post-unpublished' });
    assert.equal(stateOf(result, PRESS).state, 'held-back');
    assert.deepEqual(stateOf(result, PRESS).heldBy, { file: VERSION, id: 'cccccccccccc', type: 'story', title: 'The offer', why: 'post-unpublished', at: null, versionOf: 'aaaaaaaaaaaa' });
  });

  test('waits while another set holds its post back, and holds its own set meanwhile', () => {
    const OTHER = 'articles/otherotherot.md';
    const files = {
      ...sets(['cccccccccccc', 'pressrelease'], ['aaaaaaaaaaaa', 'otherotherot']),
      [PAGE]: page(),
      [OTHER]: press({ status: 'draft', title: 'Other', slug: 'other' }),
      [VERSION]: version({ status: 'published' }),
      [PRESS]: press(),
    };
    const [result] = history(site, [files, '2026-11-10T09:00:00Z']);
    assert.deepEqual(result.files.map(({ path }) => path).filter((path) => path.endsWith('.md')), [], 'nothing goes out');
    assert.equal(stateOf(result, PAGE).state, 'held-back');
    assert.deepEqual({ state: stateOf(result, VERSION).state, why: stateOf(result, VERSION).why }, { state: 'waiting', why: 'post-unpublished' });
    assert.deepEqual({ state: stateOf(result, PRESS).state, why: stateOf(result, PRESS).heldBy.why }, { state: 'held-back', why: 'post-unpublished' });
  });

  test('goes out with its own post where the two are in one set, the post written from it', () => {
    const files = { ...sets(['cccccccccccc', 'aaaaaaaaaaaa']), [PAGE]: page({ status: 'scheduled', date: '2026-11-10T08:00:00Z' }), [VERSION]: version({ status: 'scheduled', moment: '2026-11-10T09:00:00Z' }) };
    const [between, after] = history(site, [files, '2026-11-10T08:30:00Z'], [files, '2026-11-10T09:00:20Z']);
    assert.deepEqual(between.files.map(({ path }) => path).filter((path) => path.endsWith('.md')), []);
    assert.equal(stateOf(between, PAGE).state, 'held-back');
    assert.equal(stateOf(between, PAGE).heldBy.why, 'moment');
    assert.equal(bodyOf(written(after)['articles/offer.md']), 'The offer is open.');
    assert.equal(stateOf(after, VERSION).state, 'live');
  });
});

describe('a publishing set with a legal page\'s coming version', () => {
  test('is held by it, as one that waits to be confirmed, while Forgejo has not yet named an Admin for it', () => {
    const files = { ...together, 'settings.json': { legalPages: { privacyPolicy: 'aaaaaaaaaaaa' } }, [PAGE]: page(), [VERSION]: version({ status: 'published' }), [PRESS]: press() };
    const result = run(files, site, { changes: { [VERSION]: { by: null, admin: false, unconfirmed: 'b1c2d3' } } });
    assert.equal(stateOf(result, VERSION).state, 'unconfirmed');
    assert.deepEqual([stateOf(result, PRESS).state, stateOf(result, PRESS).heldBy.why, stateOf(result, PRESS).heldBy.file], ['held-back', 'unconfirmed', VERSION]);
    const refused = run(files, site, { changes: { [VERSION]: { by: 'edith', admin: false } } });
    assert.equal(stateOf(refused, PRESS).heldBy.why, 'refused');
  });
});

describe('a publishing set of coming versions', () => {
  const TERMS = 'articles/bbbbbbbbbbbb.md';
  const TERMS_VERSION = 'articles-coming/dddddddddddd.md';
  const terms = (fields = {}, body = 'The old terms.') => sourcePost({ title: 'Terms', slug: 'terms', status: 'published', date: PUBLISHED, ...fields }, body);

  test('of two posts go out together, at the later of their moments, each post dated as its version says', () => {
    const files = {
      ...sets(['cccccccccccc', 'dddddddddddd']),
      [PAGE]: page(),
      [TERMS]: terms(),
      [VERSION]: version({ status: 'scheduled', moment: '2026-11-10T08:00:00Z' }),
      [TERMS_VERSION]: terms({ status: 'scheduled', versionOf: 'bbbbbbbbbbbb', moment: '2026-11-10T09:00:00Z' }, 'The new terms.'),
    };
    const [between, after] = history(site, [files, '2026-11-10T08:30:00Z'], [files, '2026-11-10T09:00:20Z']);
    assert.equal(bodyOf(written(between)['articles/offer.md']), 'No offer is open.');
    assert.equal(bodyOf(written(between)['articles/terms.md']), 'The old terms.');
    assert.equal(stateOf(between, VERSION).heldBy.file, TERMS_VERSION);
    assert.equal(stateOf(between, VERSION).heldBy.title, 'Terms');
    assert.equal(stateOf(between, TERMS_VERSION).state, 'waiting');
    assert.equal(bodyOf(written(after)['articles/offer.md']), 'The offer is open.');
    assert.equal(bodyOf(written(after)['articles/terms.md']), 'The new terms.');
    assert.deepEqual([stateOf(after, VERSION).out, stateOf(after, TERMS_VERSION).out], ['2026-11-10T09:00:00Z', '2026-11-10T09:00:00Z']);
  });

  test('a coming version whose post has no source file is no member, and holds nothing', () => {
    const files = { ...together, [VERSION]: version({ status: 'draft' }), [PRESS]: press() };
    const [result] = history(site, [files, '2026-11-10T09:00:00Z']);
    assert.equal(stateOf(result, PRESS).state, 'live');
    assert.deepEqual({ state: stateOf(result, VERSION).state, why: stateOf(result, VERSION).why }, { state: 'off', why: 'no-post' });
  });
});

describe('a post outside a publishing set that waits for a member\'s publishing', () => {
  const WAITER = 'articles/waiterwaiter.md';
  const waiter = sourcePost({ title: 'The follow-up', slug: 'follow-up', status: 'scheduled', triggers: [[{ published: [[{ words: 'press release' }]], since: '2026-11-01T10:00:00Z' }]] }, 'Text.');

  test('waits for the whole set, a coming version among it, and goes out dated by its moment', () => {
    const files = { ...together, [PAGE]: page(), [VERSION]: version({ status: 'scheduled', moment: '2026-11-10T09:00:00Z' }), [PRESS]: press({ status: 'scheduled', date: '2026-11-10T08:00:00Z' }), [WAITER]: waiter };
    const [between, after] = history(site, [files, '2026-11-10T08:30:00Z'], [files, '2026-11-10T09:00:20Z']);
    assert.equal(written(between)['articles/follow-up.md'], undefined);
    assert.equal(stateOf(between, WAITER).at, '2026-11-10T09:00:00Z');
    assert.equal(frontmatter(written(after)['articles/follow-up.md']).date, '2026-11-10T09:00:00Z');
  });

  test('waits with no moment while the coming version among the set is a draft', () => {
    const files = { ...together, [PAGE]: page(), [VERSION]: version({ status: 'draft' }), [PRESS]: press({ status: 'scheduled', date: '2026-11-10T08:00:00Z' }), [WAITER]: waiter };
    const [result] = history(site, [files, '2026-11-10T08:30:00Z']);
    assert.equal(written(result)['articles/follow-up.md'], undefined);
    assert.deepEqual({ state: stateOf(result, WAITER).state, at: stateOf(result, WAITER).at }, { state: 'waiting', at: null });
  });
});

describe('a coming version in two languages', () => {
  const inTwo = { ...site, language: undefined, languages: ['en_GB', 'sv_SE'] };
  const EN = 'articles/en-GB/aaaaaaaaaaaa.md';
  const SV = 'articles/sv-SE/aaaaaaaaaaaa.md';
  const VERSION_EN = 'articles-coming/en-GB/cccccccccccc.md';
  const VERSION_SV = 'articles-coming/sv-SE/cccccccccccc.md';
  const svPage = sourcePost({ title: 'Erbjudandet', slug: 'erbjudandet', status: 'published', date: PUBLISHED }, 'Inget erbjudande är öppet.');
  const svVersion = (fields) => sourcePost({ title: 'Erbjudandet', slug: 'erbjudandet', versionOf: 'aaaaaaaaaaaa', date: PUBLISHED, ...fields }, 'Erbjudandet är öppet.');
  const bodies = (result) => [bodyOf(written(result)['articles/en-GB/offer.md']), bodyOf(written(result)['articles/sv-SE/erbjudandet.md'])];
  const scheduledAt = (en, sv, more = {}) => ({ [EN]: page(), [SV]: svPage, [VERSION_EN]: version({ status: 'scheduled', moment: en, ...more }), [VERSION_SV]: svVersion({ status: 'scheduled', moment: sv, ...more }) });

  test('goes out in both at once, at the later of their moments', () => {
    const files = scheduledAt('2026-11-10T08:00:00Z', '2026-11-10T09:00:00Z');
    const [between, after] = history(inTwo, [files, '2026-11-10T08:30:00Z'], [files, '2026-11-10T09:00:20Z']);
    assert.deepEqual(bodies(between), ['No offer is open.', 'Inget erbjudande är öppet.']);
    assert.equal(stateOf(between, VERSION_EN).state, 'held-back');
    assert.deepEqual(stateOf(between, VERSION_EN).heldBy, { file: VERSION_SV, id: 'cccccccccccc', type: 'story', title: 'Erbjudandet', why: 'moment', at: '2026-11-10T09:00:00Z', versionOf: 'aaaaaaaaaaaa', translation: true });
    assert.deepEqual(bodies(after), ['The offer is open.', 'Erbjudandet är öppet.']);
    assert.deepEqual([stateOf(after, VERSION_EN).out, stateOf(after, VERSION_SV).out], ['2026-11-10T09:00:00Z', '2026-11-10T09:00:00Z']);
  });

  test('with the translations uncoupled goes out in each at its own moment', () => {
    const files = scheduledAt('2026-11-10T08:00:00Z', '2026-11-10T09:00:00Z', { translationsTogether: false });
    const [between, after] = history(inTwo, [files, '2026-11-10T08:30:00Z'], [files, '2026-11-10T09:00:20Z']);
    assert.deepEqual(bodies(between), ['The offer is open.', 'Inget erbjudande är öppet.']);
    assert.deepEqual(bodies(after), ['The offer is open.', 'Erbjudandet är öppet.']);
    assert.deepEqual([stateOf(after, VERSION_EN).out, stateOf(after, VERSION_SV).out], ['2026-11-10T08:00:00Z', '2026-11-10T09:00:00Z']);
  });

  test('is held in one language by a draft in the other, and is tied to no translation of its post', () => {
    const files = { [EN]: page(), [SV]: svPage, [VERSION_EN]: version({ status: 'published' }), [VERSION_SV]: svVersion({ status: 'draft' }) };
    const [result] = history(inTwo, [files, '2026-11-10T08:30:00Z']);
    assert.deepEqual(bodies(result), ['No offer is open.', 'Inget erbjudande är öppet.']);
    assert.deepEqual({ state: stateOf(result, VERSION_EN).state, why: stateOf(result, VERSION_EN).heldBy.why, translation: stateOf(result, VERSION_EN).heldBy.translation }, { state: 'held-back', why: 'draft', translation: true });
    assert.deepEqual([stateOf(result, EN).state, stateOf(result, SV).state], ['live', 'live']);
  });

  test('in a set with a new post is tied to it language by language, all four going out at once', () => {
    const PRESS_EN = 'articles/en-GB/pressrelease.md';
    const PRESS_SV = 'articles/sv-SE/pressrelease.md';
    const files = {
      ...together,
      ...scheduledAt('2026-11-10T08:00:00Z', '2026-11-10T08:00:00Z'),
      [PRESS_EN]: press(),
      [PRESS_SV]: press({ title: 'Pressmeddelandet', slug: 'pressmeddelandet', status: 'scheduled', date: '2026-11-10T09:00:00Z' }),
    };
    const [between, after] = history(inTwo, [files, '2026-11-10T08:30:00Z'], [files, '2026-11-10T09:00:20Z']);
    assert.deepEqual(bodies(between), ['No offer is open.', 'Inget erbjudande är öppet.']);
    assert.deepEqual(between.files.map(({ path }) => path).filter((path) => path.includes('press')), []);
    assert.deepEqual(bodies(after), ['The offer is open.', 'Erbjudandet är öppet.']);
    assert.deepEqual(after.files.map(({ path }) => path).filter((path) => path.includes('press')), ['articles/en-GB/press.md', 'articles/sv-SE/pressmeddelandet.md']);
  });
});
