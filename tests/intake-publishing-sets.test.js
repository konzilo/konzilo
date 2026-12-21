// Publishing sets (ADR 0084): posts set to be published with one another go out together, at the
// moment the last of them is due, each dated by it, or not at all, and each is free of the set once
// out. A post's translations form one by default, which an Editor may uncouple.

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { run, sourcePost, written } from './lib/intake.js';

const site = {
  language: 'en_GB',
  images: { smallestWidth: 400, displayWidth: 1280 },
  types: {
    story: { label: 'Article', plural: 'Articles', collection: 'articles', address: '/{slug}/', elements: ['paragraph'], fields: { date: {} } },
  },
};
const inTwo = { ...site, language: undefined, languages: ['sv_SE', 'en_GB'] };

const REPORT = 'articles/reportreport.md';
const PRESS = 'articles/pressrelease.md';
const OTHER = 'articles/otherotherot.md';
const SETS = 'publishing-sets.json';
const setOf = (...ids) => ({ members: ids.map((post) => ({ post })) });
const sets = (...lists) => ({ [SETS]: { sets: lists.map((ids) => setOf(...ids)) } });
const together = sets(['reportreport', 'pressrelease']);

const at = (text) => new Date(text);
const scheduled = (date, fields = {}) => sourcePost({ title: 'The report', slug: 'report', status: 'scheduled', date, ...fields }, 'Text.');
const published = (fields = {}) => sourcePost({ title: 'The press release', slug: 'press', status: 'published', ...fields }, 'Text.');
const draft = (fields = {}) => sourcePost({ title: 'The press release', slug: 'press', status: 'draft', ...fields }, 'Text.');
const dateIn = (result, path) => /^date: (.*)$/m.exec(written(result)[path] ?? '')?.[1] ?? null;
const stateOf = (result, file) => result.posts.find((one) => one.file === file);

// A history of builds, each at its moment, from the ledger the last left.
function history(onSite, ...steps) {
  let ledger = null;
  return steps.map(([files, now]) => {
    const result = run(files, onSite, { ledger, now: at(now) });
    ledger = result.ledger;
    return result;
  });
}

describe('a publishing set of different posts', () => {
  test('goes out in the first build after its last member is due, each member dated by that moment, and neither before', () => {
    const files = { ...together, [REPORT]: scheduled('2026-11-10T08:00:00Z'), [PRESS]: scheduled('2026-11-10T09:00:00Z', { title: 'The press release', slug: 'press' }) };
    const [early, between, after] = history(site, [files, '2026-11-10T07:00:00Z'], [files, '2026-11-10T08:30:00Z'], [files, '2026-11-10T09:00:20Z']);
    assert.equal(dateIn(early, 'articles/report.md'), null);
    assert.equal(dateIn(between, 'articles/report.md'), null, 'the report waits for the press release');
    assert.equal(dateIn(between, 'articles/press.md'), null);
    assert.equal(stateOf(between, REPORT).state, 'held-back');
    assert.equal(stateOf(between, REPORT).at, '2026-11-10T09:00:00Z');
    assert.deepEqual(stateOf(between, REPORT).heldBy, { file: PRESS, id: 'pressrelease', type: 'story', title: 'The press release', why: 'moment', at: '2026-11-10T09:00:00Z' });
    assert.equal(between.next, '2026-11-10T09:00:00Z');
    assert.equal(dateIn(after, 'articles/report.md'), '2026-11-10T09:00:00Z');
    assert.equal(dateIn(after, 'articles/press.md'), '2026-11-10T09:00:00Z');
    assert.deepEqual(after.refusals, []);
    assert.deepEqual(after.warnings.filter(({ post }) => post), [], 'both waited, so nothing is said');
  });

  test('with a member set to published goes out at the moment of the scheduled one, dated by it', () => {
    const files = { ...together, [REPORT]: scheduled('2026-11-10T09:00:00Z'), [PRESS]: published() };
    const [before, after] = history(site, [files, '2026-11-10T07:00:00Z'], [files, '2026-11-10T09:00:20Z']);
    assert.equal(dateIn(before, 'articles/press.md'), null);
    assert.equal(stateOf(before, PRESS).state, 'held-back');
    assert.equal(stateOf(before, PRESS).status, 'published');
    assert.equal(dateIn(after, 'articles/press.md'), '2026-11-10T09:00:00Z');
    assert.equal(dateIn(after, 'articles/report.md'), '2026-11-10T09:00:00Z');
  });

  test('keeps the set\'s date in every later build, and frees each member, whose later change goes out alone', () => {
    const files = { ...together, [REPORT]: scheduled('2026-11-10T09:00:00Z'), [PRESS]: published() };
    const changed = { ...files, [PRESS]: published({ title: 'The press release, corrected' }), [REPORT]: scheduled('2026-11-10T09:00:00Z', { title: '<b>Refused</b>' }) };
    const [, , later] = history(site, [files, '2026-11-10T07:00:00Z'], [files, '2026-11-10T09:00:20Z'], [changed, '2026-11-11T09:00:00Z']);
    assert.match(written(later)['articles/press.md'], /title: "The press release, corrected"/);
    assert.equal(dateIn(later, 'articles/press.md'), '2026-11-10T09:00:00Z');
    assert.equal(stateOf(later, REPORT).state, 'refused');
    assert.equal(stateOf(later, PRESS).state, 'live');
  });

  test('is held by a member still a draft, whose status names it, and goes out at the later moment once it is scheduled', () => {
    const waiting = { ...together, [REPORT]: scheduled('2026-11-10T08:00:00Z'), [PRESS]: draft() };
    const ready = { ...waiting, [PRESS]: scheduled('2026-11-10T10:00:00Z', { title: 'The press release', slug: 'press' }) };
    const [held, still, out] = history(site, [waiting, '2026-11-10T09:00:00Z'], [ready, '2026-11-10T09:30:00Z'], [ready, '2026-11-10T10:00:10Z']);
    assert.equal(dateIn(held, 'articles/report.md'), null);
    assert.equal(stateOf(held, REPORT).state, 'held-back');
    assert.equal(stateOf(held, REPORT).at, null);
    assert.equal(stateOf(held, REPORT).heldBy.why, 'draft');
    assert.equal(stateOf(held, REPORT).heldBy.file, PRESS);
    assert.equal(stateOf(held, PRESS).state, 'off');
    assert.equal(held.next, null);
    assert.equal(dateIn(still, 'articles/report.md'), null);
    assert.equal(dateIn(out, 'articles/report.md'), '2026-11-10T10:00:00Z');
    assert.equal(dateIn(out, 'articles/press.md'), '2026-11-10T10:00:00Z');
  });

  test('is held by a refused member, which alone is refused, the others held back and naming it', () => {
    const result = run({ ...together, [REPORT]: published({ title: 'The report', slug: 'report' }), [PRESS]: published({ title: '<b>Refused</b>' }) }, site);
    assert.equal(written(result)['articles/report.md'], undefined);
    assert.deepEqual([...new Set(result.refusals.map(({ file }) => file))], [PRESS]);
    assert.equal(stateOf(result, REPORT).state, 'held-back');
    assert.equal(stateOf(result, REPORT).heldBy.why, 'refused');
    assert.equal(stateOf(result, REPORT).heldBy.file, PRESS);
    assert.equal(stateOf(result, PRESS).state, 'refused');
  });

  // The press release, new and chosen as a legal page, which an Admin alone may change, by a push
  // Forgejo has not named yet (ADR 0008).
  const legal = { 'settings.json': { legalPages: { privacyPolicy: 'pressrelease' } } };
  const late = { [PRESS]: { by: null, admin: false, unconfirmed: 'b1c2d3' } };

  test('is held by a legal page Forgejo has not yet named an Admin for, as one that waits to be confirmed and none that is refused', () => {
    const files = { ...together, ...legal, [REPORT]: published({ title: 'The report', slug: 'report' }), [PRESS]: published() };
    const result = run(files, site, { changes: late });
    assert.equal(stateOf(result, PRESS).state, 'unconfirmed');
    assert.deepEqual(result.refusals, []);
    assert.deepEqual({ state: stateOf(result, REPORT).state, why: stateOf(result, REPORT).heldBy.why, file: stateOf(result, REPORT).heldBy.file }, { state: 'held-back', why: 'unconfirmed', file: PRESS });
    // Named as an Editor's, or by nobody once the wait is over, it is refused, and holds the set so.
    for (const change of [{ by: 'edith', admin: false }, { by: null, admin: false }]) {
      const refused = run(files, site, { changes: { [PRESS]: change } });
      assert.equal(stateOf(refused, PRESS).state, 'refused');
      assert.equal(stateOf(refused, REPORT).heldBy.why, 'refused');
    }
    const named = run(files, site, { changes: { [PRESS]: { by: 'ada', admin: true } } });
    assert.deepEqual([stateOf(named, REPORT).state, stateOf(named, PRESS).state], ['live', 'live'], 'the set goes out together once an Admin is named');
  });

  test('names a member that needs someone to act before one that waits to be confirmed', () => {
    const files = { ...sets(['reportreport', 'pressrelease', 'otherotherot']), ...legal, [REPORT]: published({ title: 'The report', slug: 'report' }), [PRESS]: published() };
    const drafted = run({ ...files, [OTHER]: draft({ title: 'Other', slug: 'other' }) }, site, { changes: late });
    assert.deepEqual([stateOf(drafted, REPORT).heldBy.why, stateOf(drafted, REPORT).heldBy.file], ['draft', OTHER]);
    const refused = run({ ...files, [OTHER]: published({ title: 'Other', slug: 'other', status: 'soon' }) }, site, { changes: late });
    assert.deepEqual([stateOf(refused, REPORT).heldBy.why, stateOf(refused, REPORT).heldBy.file], ['refused', OTHER]);
  });

  test('two sets that share a post are reckoned as one', () => {
    const result = run({ ...sets(['reportreport', 'pressrelease'], ['pressrelease', 'otherotherot']), [REPORT]: published({ title: 'The report', slug: 'report' }), [PRESS]: published(), [OTHER]: draft({ title: 'Other', slug: 'other' }) }, site);
    assert.equal(stateOf(result, REPORT).state, 'held-back');
    assert.equal(stateOf(result, REPORT).heldBy.file, OTHER);
    assert.equal(stateOf(result, PRESS).state, 'held-back');
  });

  test('outside every set, a post publishes as before, and an ID no post has holds nothing', () => {
    const result = run({ ...sets(['reportreport', 'nonenonenone']), [REPORT]: published({ title: 'The report', slug: 'report' }) }, site);
    assert.equal(stateOf(result, REPORT).state, 'live');
    assert.deepEqual(result.refusals, []);
  });
});

describe('a post\'s translations', () => {
  const SV = 'articles/sv-SE/reportreport.md';
  const EN = 'articles/en-GB/reportreport.md';
  const report = (fields = {}) => published({ title: 'The report', slug: 'report', ...fields });

  test('that share one status and date go out with that date, as before', () => {
    const files = { [SV]: scheduled('2026-11-10T08:00:00Z', { title: 'Rapporten', slug: 'rapporten' }), [EN]: scheduled('2026-11-10T08:00:00Z') };
    const [, out] = history(inTwo, [files, '2026-11-10T07:00:00Z'], [files, '2026-11-10T08:00:30Z']);
    assert.equal(dateIn(out, 'articles/sv-SE/rapporten.md'), '2026-11-10T08:00:00Z');
    assert.equal(dateIn(out, 'articles/en-GB/report.md'), '2026-11-10T08:00:00Z');
    assert.deepEqual(out.warnings.filter(({ post }) => post), []);
  });

  test('go out together by default, a refused translation holding the other, which goes alone once they are uncoupled', () => {
    const coupled = run({ [SV]: report({ title: '<b>Rapporten</b>', slug: 'rapporten' }), [EN]: report() }, inTwo);
    assert.equal(stateOf(coupled, EN).state, 'held-back');
    assert.deepEqual(stateOf(coupled, EN).heldBy, { file: SV, id: 'reportreport', type: 'story', title: '<b>Rapporten</b>', why: 'refused', at: null, translation: true });
    assert.deepEqual([...new Set(coupled.refusals.map(({ file }) => file))], [SV]);
    const apart = run({ [SV]: report({ title: '<b>Rapporten</b>', slug: 'rapporten', translationsTogether: false }), [EN]: report({ translationsTogether: false }) }, inTwo);
    assert.equal(stateOf(apart, EN).state, 'live');
  });

  test('are held by one still a draft, unless they are uncoupled', () => {
    const coupled = run({ [SV]: draft({ title: 'Rapporten', slug: 'rapporten' }), [EN]: report() }, inTwo);
    assert.equal(stateOf(coupled, EN).state, 'held-back');
    assert.equal(stateOf(coupled, EN).heldBy.why, 'draft');
    assert.equal(stateOf(coupled, EN).heldBy.translation, true);
    const apart = run({ [SV]: draft({ title: 'Rapporten', slug: 'rapporten', translationsTogether: false }), [EN]: report({ translationsTogether: false }) }, inTwo);
    assert.equal(stateOf(apart, EN).state, 'live');
  });

  test('a translation added to a post already out holds nothing', () => {
    const [, later] = history(inTwo, [{ [EN]: report() }, '2026-11-10T07:00:00Z'], [{ [EN]: report({ title: 'The report, revised' }), [SV]: report({ title: '<b>Rapporten</b>', slug: 'rapporten' }) }, '2026-11-11T07:00:00Z']);
    assert.equal(stateOf(later, EN).state, 'live');
    assert.match(written(later)['articles/en-GB/report.md'], /The report, revised/);
    assert.equal(stateOf(later, SV).state, 'refused');
  });

  test('on a site in one language, a stored choice is ignored', () => {
    const result = run({ [REPORT]: report({ translationsTogether: false }) }, site);
    assert.equal(stateOf(result, REPORT).state, 'live');
    assert.deepEqual(result.refusals, []);
  });
});

describe('a publishing set on a site in two languages', () => {
  const A_SV = 'articles/sv-SE/reportreport.md';
  const A_EN = 'articles/en-GB/reportreport.md';
  const B_SV = 'articles/sv-SE/pressrelease.md';
  const B_EN = 'articles/en-GB/pressrelease.md';
  // Each post in both languages, the English press release still a draft, each post coupled or not.
  const files = (a, b) => ({
    ...together,
    [A_SV]: published({ title: 'Rapporten', slug: 'rapporten', translationsTogether: a }),
    [A_EN]: published({ title: 'The report', slug: 'report', translationsTogether: a }),
    [B_SV]: published({ title: 'Pressmeddelandet', slug: 'pressmeddelandet', translationsTogether: b }),
    [B_EN]: draft({ translationsTogether: b }),
  });
  const states = (result) => [A_SV, A_EN, B_SV].map((file) => stateOf(result, file).state);

  test('ties them language by language: all four with both coupled, all four with one, and two language pairs with neither', () => {
    assert.deepEqual(states(run(files(undefined, undefined), inTwo)), ['held-back', 'held-back', 'held-back']);
    assert.deepEqual(states(run(files(undefined, false), inTwo)), ['held-back', 'held-back', 'held-back']);
    assert.deepEqual(states(run(files(false, undefined), inTwo)), ['held-back', 'held-back', 'held-back']);
    assert.deepEqual(states(run(files(false, false), inTwo)), ['live', 'held-back', 'live']);
  });

  test('that went out ties no translation added later, which goes by its own post alone', () => {
    const out = { ...together, [A_SV]: published({ title: 'Rapporten', slug: 'rapporten' }), [B_SV]: published({ title: 'Pressmeddelandet', slug: 'pressmeddelandet' }) };
    const added = { ...out, [A_EN]: published({ title: 'The report', slug: 'report' }), [B_EN]: draft() };
    const [went, later] = history(inTwo, [out, '2026-11-10T07:00:00Z'], [added, '2026-11-11T07:00:00Z']);
    assert.equal(stateOf(went, A_SV).state, 'live');
    assert.equal(stateOf(later, A_EN).state, 'live');
    assert.equal(stateOf(later, B_EN).state, 'off');
  });

  test('a translation with no partner in the other post\'s languages goes by its own post\'s coupling', () => {
    const lone = (a) => ({
      ...together,
      [A_SV]: published({ title: 'Rapporten', slug: 'rapporten', translationsTogether: a }),
      [A_EN]: published({ title: 'The report', slug: 'report', translationsTogether: a }),
      [B_SV]: draft({ title: 'Pressmeddelandet', slug: 'pressmeddelandet' }),
    });
    assert.equal(stateOf(run(lone(false), inTwo), A_EN).state, 'live');
    assert.equal(stateOf(run(lone(false), inTwo), A_SV).state, 'held-back');
    assert.equal(stateOf(run(lone(undefined), inTwo), A_EN).state, 'held-back');
  });
});

describe('triggers inside a publishing set', () => {
  const SAVED = '2026-11-01T10:00:00Z';
  const waitsFor = (words, fields = {}) => sourcePost({ title: 'The press release', slug: 'press', status: 'scheduled', triggers: [[{ published: [[{ words }]], since: SAVED }]], ...fields }, 'Text.');

  test('a member whose trigger is another member\'s publishing goes out with the set in one build', () => {
    const files = { ...together, [REPORT]: scheduled('2026-11-10T09:00:00Z'), [PRESS]: waitsFor('report') };
    const [before, out] = history(site, [files, '2026-11-10T07:00:00Z'], [files, '2026-11-10T09:00:10Z']);
    assert.equal(stateOf(before, PRESS).state, 'waiting');
    assert.equal(stateOf(before, PRESS).at, '2026-11-10T09:00:00Z');
    assert.equal(dateIn(out, 'articles/report.md'), '2026-11-10T09:00:00Z');
    assert.equal(dateIn(out, 'articles/press.md'), '2026-11-10T09:00:00Z');
  });

  test('a set whose triggers can never hold together waits', () => {
    const files = { ...together, [REPORT]: waitsFor('press', { title: 'The report', slug: 'report' }), [PRESS]: waitsFor('report') };
    const result = run(files, site, { now: at('2026-11-10T09:00:00Z') });
    assert.equal(stateOf(result, REPORT).state, 'waiting');
    assert.equal(stateOf(result, PRESS).state, 'waiting');
    assert.equal(result.next, null);
  });

  test('a post outside the set that waits for a held member\'s publishing waits too', () => {
    const files = { ...together, [REPORT]: published({ title: 'The report', slug: 'report' }), [PRESS]: draft(), [OTHER]: waitsFor('report', { title: 'Other', slug: 'other' }) };
    const result = run(files, site, { now: at('2026-11-10T09:00:00Z') });
    assert.equal(stateOf(result, REPORT).state, 'held-back');
    assert.equal(stateOf(result, OTHER).state, 'waiting');
  });
});

describe('a post outside a publishing set that waits for a member\'s publishing', () => {
  const SAVED = '2026-11-01T10:00:00Z';
  const waitsFor = (words, fields) => sourcePost({ status: 'scheduled', triggers: [[{ published: [[{ words }]], since: SAVED }]], ...fields }, 'Text.');
  const press = (date) => scheduled(date, { title: 'The press release', slug: 'press' });

  test('sees the member published at the set\'s moment, waits for it, and goes out dated by it', () => {
    const files = { ...together, [REPORT]: scheduled('2026-11-10T08:00:00Z'), [PRESS]: press('2026-11-10T10:00:00Z'), [OTHER]: waitsFor('report', { title: 'Other', slug: 'other' }) };
    const [early, between, out] = history(site, [files, '2026-11-10T07:00:00Z'], [files, '2026-11-10T08:30:00Z'], [files, '2026-11-10T10:00:10Z']);
    assert.equal(stateOf(early, OTHER).at, '2026-11-10T10:00:00Z');
    assert.equal(stateOf(between, OTHER).state, 'waiting');
    assert.equal(stateOf(between, OTHER).at, '2026-11-10T10:00:00Z');
    assert.equal(stateOf(between, OTHER).untimed, undefined);
    assert.equal(between.next, '2026-11-10T10:00:00Z');
    assert.equal(dateIn(out, 'articles/report.md'), '2026-11-10T10:00:00Z');
    assert.equal(dateIn(out, 'articles/other.md'), '2026-11-10T10:00:00Z', 'never before the report it waited for');
  });

  test('takes nothing from a chain inside the set, which waits for its last member\'s moment and goes out whole', () => {
    const A = 'articles/aaaaaaaaaaaa.md';
    const B = 'articles/bbbbbbbbbbbb.md';
    const C = 'articles/cccccccccccc.md';
    const D = 'articles/dddddddddddd.md';
    const files = {
      ...sets(['aaaaaaaaaaaa', 'bbbbbbbbbbbb', 'cccccccccccc']),
      [A]: scheduled('2026-11-10T09:00:00Z', { title: 'Alpha', slug: 'alpha' }),
      [B]: waitsFor('alpha', { title: 'Beta', slug: 'beta' }),
      [C]: scheduled('2026-11-10T10:00:00Z', { title: 'Gamma', slug: 'gamma' }),
      [D]: waitsFor('alpha', { title: 'Delta', slug: 'delta' }),
    };
    const [between, out] = history(site, [files, '2026-11-10T09:30:00Z'], [files, '2026-11-10T10:00:10Z']);
    for (const file of [A, B]) {
      assert.equal(stateOf(between, file).state, 'held-back', file);
      assert.equal(stateOf(between, file).heldBy.file, C, file);
      assert.equal(stateOf(between, file).heldBy.why, 'moment', file);
    }
    assert.equal(stateOf(between, D).state, 'waiting');
    assert.equal(stateOf(between, D).at, '2026-11-10T10:00:00Z');
    assert.equal(between.next, '2026-11-10T10:00:00Z');
    for (const path of ['articles/alpha.md', 'articles/beta.md', 'articles/gamma.md', 'articles/delta.md']) assert.equal(dateIn(out, path), '2026-11-10T10:00:00Z', path);
  });
});

describe('a post that went out with a publishing set', () => {
  test('taken off the site and published again goes out alone, free of every set', () => {
    const out = { ...together, [REPORT]: published({ title: 'The report', slug: 'report' }), [PRESS]: published() };
    const off = { ...out, [REPORT]: draft({ title: 'The report', slug: 'report' }) };
    const again = { ...sets(['reportreport', 'pressrelease', 'otherotherot']), [REPORT]: published({ title: 'The report', slug: 'report' }), [PRESS]: published(), [OTHER]: draft({ title: 'Other', slug: 'other' }) };
    const [, , last] = history(site, [out, '2026-11-10T07:00:00Z'], [off, '2026-11-11T07:00:00Z'], [again, '2026-11-12T07:00:00Z']);
    assert.equal(stateOf(last, REPORT).state, 'live');
    assert.equal(stateOf(last, REPORT).wentOut, true);
  });

  test('a deleted member leaves the set, and the rest go out', () => {
    const [, gone] = history(site, [{ ...together, [REPORT]: published({ title: 'The report', slug: 'report' }), [PRESS]: draft() }, '2026-11-10T07:00:00Z'], [{ ...together, [REPORT]: published({ title: 'The report', slug: 'report' }) }, '2026-11-11T07:00:00Z']);
    assert.equal(stateOf(gone, REPORT).state, 'live');
  });

  test('is recorded in the ledger with the set\'s moment', () => {
    const files = { ...together, [REPORT]: scheduled('2026-11-10T09:00:00Z'), [PRESS]: published() };
    const [, out] = history(site, [files, '2026-11-10T07:00:00Z'], [files, '2026-11-10T09:00:20Z']);
    assert.deepEqual(out.ledger.posts.pressrelease.publishedWith, { posts: ['reportreport'], at: '2026-11-10T09:00:00Z', own: '2026-11-10T07:00:00Z' });
    assert.deepEqual(out.ledger.posts.reportreport.publishedWith, { posts: ['pressrelease'], at: '2026-11-10T09:00:00Z', own: '2026-11-10T09:00:00Z' });
  });

  test('names the set\'s other members in the ledger sorted by key, whatever folders their files are in', () => {
    const twoTypes = { ...site, types: { ...site.types, leaflet: { label: 'Leaflet', plural: 'Leaflets', collection: 'pages', address: '/leaflets/{slug}/', elements: ['paragraph'], fields: { date: {} } } } };
    const post = (title, slug) => published({ title, slug });
    const files = { ...sets(['mmmmmmmmmmmm', 'zzzzzzzzzzzz', 'aaaaaaaaaaaa']), 'articles/mmmmmmmmmmmm.md': post('M', 'm'), 'articles/zzzzzzzzzzzz.md': post('Z', 'z'), 'pages/aaaaaaaaaaaa.md': post('A', 'a') };
    const result = run(files, twoTypes);
    assert.deepEqual(result.ledger.posts.mmmmmmmmmmmm.publishedWith.posts, ['aaaaaaaaaaaa', 'zzzzzzzzzzzz']);
  });
});

describe('a publishing set on a type whose address holds its date', () => {
  const dated = { ...site, timeZone: 'Europe/Stockholm', types: { story: { ...site.types.story, address: '/news/{year}/{month}/{day}/{slug}/' } } };
  const addressOf = (result, key) => result.ledger.posts[key]?.address ?? null;

  test('keeps a member at the address of the set\'s moment in every later build, as its date', () => {
    const held = { ...together, [REPORT]: published({ title: 'The report', slug: 'report' }), [PRESS]: draft() };
    const out = { ...held, [PRESS]: published() };
    const corrected = { ...out, [REPORT]: published({ title: 'The report, corrected', slug: 'report' }) };
    const [, went, later] = history(dated, [held, '2026-12-01T09:00:00Z'], [out, '2026-12-05T09:00:00Z'], [corrected, '2026-12-06T09:00:00Z']);
    assert.equal(addressOf(went, 'reportreport'), '/news/2026/12/05/report/');
    assert.equal(dateIn(later, 'articles/report.md'), '2026-12-05T09:00:00Z');
    assert.match(written(later)['articles/report.md'], /The report, corrected/);
    assert.equal(addressOf(later, 'reportreport'), '/news/2026/12/05/report/', 'it stays where the set put it');
    assert.deepEqual(later.refusals, []);
  });
});

describe('the file of publishing sets', () => {
  test('that cannot be read is refused, and the sets last taken stand', () => {
    const files = { ...together, [REPORT]: published({ title: 'The report', slug: 'report' }), [PRESS]: draft() };
    const [, broken] = history(site, [files, '2026-11-10T07:00:00Z'], [{ ...files, [SETS]: { sets: 'none' } }, '2026-11-11T07:00:00Z']);
    assert.deepEqual(broken.refusals.map(({ file, name }) => ({ file, name })), [{ file: SETS, name: 'refusal.publishing-sets' }]);
    assert.equal(stateOf(broken, REPORT).state, 'held-back');
  });

  test('a Reviewer changed is refused, and the sets last taken stand', () => {
    const files = { ...together, [REPORT]: published({ title: 'The report', slug: 'report' }), [PRESS]: draft() };
    let ledger = run(files, site).ledger;
    const result = run({ ...files, [SETS]: { sets: [] } }, site, { ledger, changes: { [SETS]: { by: 'Rita', reviewer: true } } });
    assert.deepEqual(result.refusals.map(({ file, name }) => ({ file, name })), [{ file: SETS, name: 'refusal.reviewer' }]);
    assert.equal(stateOf(result, REPORT).state, 'held-back');
    ledger = result.ledger;
    assert.deepEqual(ledger.sets, [['pressrelease', 'reportreport']]);
  });
});
