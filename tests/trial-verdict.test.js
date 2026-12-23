// The verdict on an update's trial build (ADR 0013): no worse than the live site's last build, by
// what each build recorded of the posts and the addresses each made. What stands here is each way
// the two may differ, and whether it is the update's.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { lostSince, provenIn, verdictOn, worseSaid } from '../src/trial/verdict.js';

const V1 = '1'.repeat(40);
const V2 = '2'.repeat(40);
const TOO_LONG = { reason: 'the headline is too long', message: 'articles/one.md: the headline is too long' };

const post = (more = {}) => ({ title: 'One', state: 'live', shown: true, version: V1, address: '/articles/one/', refusals: [], ...more });
const refused = (more = {}) => post({ state: 'refused', refusals: [TOO_LONG], ...more });
const posts = (given = {}) => ({ 'articles/one.md': post(), 'articles/two.md': post({ address: '/articles/two/' }), ...given });
const record = (given = {}, more = {}) => ({ reason: null, posts: posts(given), refusals: [], ...more });
const ADDRESSES = ['/', '/articles/', '/articles/one/', '/articles/two/'];

const entries = ({ live = record(), trial = record(), had = ADDRESSES, has = ADDRESSES, led = [], leads = [], answered = [], ...more } = {}) => verdictOn({
  live: { record: live, addresses: had, rules: led },
  trial: { record: trial, addresses: has, rules: leads, answers: (address, query = null) => answered.includes(query === null ? address : `${address}?${query}`), ...more },
});
// As the update's log says it.
const judged = (given) => entries(given).map(worseSaid);

test('passes a build that shows every post and address the live site\'s last build does', () => {
  assert.deepEqual(judged(), []);
  assert.deepEqual(judged({ has: [...ADDRESSES, '/new/'] }), [], 'one more is no worse');
});

test('fails one under which a post the live site published is refused, saying the post and why', () => {
  assert.deepEqual(judged({ trial: record({ 'articles/one.md': refused() }), has: ADDRESSES.filter((one) => one !== '/articles/one/') }), ['articles/one.md, which the live site shows, is refused: the headline is too long'], 'and its address is not told once more');
  // Though the version accepted before stays in its place.
  assert.equal(judged({ trial: record({ 'articles/one.md': refused({ shown: true }) }) }).length, 1);
});

test('fails one that lacks a post the live site shows', () => {
  const { 'articles/one.md': gone, ...rest } = posts();
  assert.deepEqual(judged({ trial: { ...record(), posts: rest } }), ['articles/one.md, which the live site shows, is no longer there']);
  assert.deepEqual(judged({ trial: record({ 'articles/one.md': post({ state: 'waiting', shown: false }) }) }), ['articles/one.md, which the live site shows, is no longer there']);
});

test('passes what the live site\'s last build already refused or lacked', () => {
  const alike = record({ 'articles/one.md': refused({ shown: false }), 'articles/draft.md': post({ state: 'draft', shown: false }) });
  assert.deepEqual(judged({ live: alike, trial: alike, had: ['/'], has: ['/'] }), []);
  // One refused with the version before it still shown, refused alike, which stays shown.
  const kept = record({ 'articles/one.md': refused() });
  assert.deepEqual(judged({ live: kept, trial: kept }), []);
  assert.deepEqual(judged({ live: kept, trial: record({ 'articles/one.md': refused({ shown: false }) }) }), ['articles/one.md, which the live site shows, is no longer there: the headline is too long']);
  // One the last build found gone from the source, which it no longer lists.
  const { 'articles/one.md': gone, ...rest } = posts();
  assert.deepEqual(judged({ live: { ...record(), posts: rest }, trial: { ...record(), posts: rest } }), []);
});

test('fails one that lacks an address the live site answers, but where the trial leads on from it or says that it is gone for good', () => {
  const has = ADDRESSES.filter((one) => one !== '/articles/');
  assert.deepEqual(judged({ has }), ['/articles/, which the live site answers, has no page, and nothing leads on from it']);
  assert.deepEqual(judged({ has, answered: ['/articles/'] }), []);
});

test('gives each thing that is worse as data, for whoever says it in their own language', () => {
  const one = { file: 'articles/one.md', title: 'One', address: '/articles/one/' };
  assert.deepEqual(entries({ trial: record({ 'articles/one.md': refused() }), has: ['/articles/', '/articles/two/'] }), [{ post: one, refusals: [TOO_LONG] }, { addresses: ['/'], ofContent: ['/'] }]);
  assert.deepEqual(entries({ trial: record({ 'articles/one.md': post({ state: 'waiting', shown: false }) }) }), [{ post: one, missing: true, refusals: [] }]);
  const reason = { name: 'failure.not-built', values: {}, reason: 'the site could not be built' };
  assert.deepEqual(entries({ trial: record({}, { reason }), has: null }), [{ reason }]);
});

// The settings, a menu or the redirects, which are no post's, stay as they were last accepted, and no
// Admin's change of them goes live again.
test('fails one under which a file that is no post\'s is refused, and passes what the live site\'s last build refused too', () => {
  const settings = { file: 'settings.json', setting: 'colours', reason: 'the setting is not one the site has', message: 'settings.json: refused' };
  const menu = { file: 'menus/main.json', entry: 2, reason: 'it leads nowhere', message: 'menus/main.json: refused' };
  const refusing = (...refusals) => record({}, { refusals });
  assert.deepEqual(entries({ trial: refusing(settings, menu, { ...menu, entry: 3 }) }), [{ file: 'settings.json', refusals: [settings] }, { file: 'menus/main.json', refusals: [menu, { ...menu, entry: 3 }] }]);
  assert.deepEqual(judged({ trial: refusing(settings) }), ['settings.json, which the live site takes, is refused: the setting is not one the site has']);
  // Another entry of a file the live site keeps as it was already changes nothing.
  assert.deepEqual(judged({ live: refusing(menu), trial: refusing({ ...menu, entry: 3 }) }), []);
  assert.deepEqual(judged({ live: refusing(settings), trial: refusing() }), []);
  // One refused is told before why no site was made of it.
  const broken = { name: 'failure.not-built', reason: 'the site could not be built' };
  assert.deepEqual(judged({ trial: record({}, { refusals: [settings], reason: broken }), has: null }), ['settings.json, which the live site takes, is refused: the setting is not one the site has', 'the site could not be built']);
});

// The new version tries itself, and the version in use, which may have no words for what it found,
// writes the log.
test('says an entry it does not know as it is', () => {
  assert.equal(worseSaid({ page: '/prices/', weight: 3 }), 'the trial found something worse that this version has no words for: {"page":"/prices/","weight":3}');
});

test('says the first few of many refusals of one file, and how many more there are', () => {
  const refusals = Array.from({ length: 40 }, (_, at) => ({ file: 'datasets/prices.csv', row: at + 1, reason: `row ${at + 1} has no price` }));
  assert.match(worseSaid({ file: 'datasets/prices.csv', refusals }), /^datasets\/prices\.csv, which the live site takes, is refused: row 1 has no price; .*; row 10 has no price; and 30 more$/);
});

test('says what else a trial finds: a source\'s module, the web server\'s rules and a step of the data', () => {
  assert.equal(worseSaid({ source: 'jobs', message: 'it has no read()' }), 'the module of the data source jobs cannot be loaded: it has no read()');
  assert.equal(worseSaid({ rules: 'line 3: unknown directive' }), 'the web server does not take the rules the build wrote: line 3: unknown directive');
  assert.equal(worseSaid({ data: 'forgejo', message: 'no such column' }), 'the step that brings Forgejo\'s data forward failed on a copy of it: no such column');
  assert.equal(worseSaid({ data: 'service', message: 'no such column' }), 'the step that brings the service\'s data forward failed on a copy of it: no such column');
});

test('tells the first few of many addresses, and how many more there are', () => {
  const had = Array.from({ length: 30 }, (_, at) => `/old/${String(at).padStart(2, '0')}/`);
  const [first, ...others] = judged({ had, has: [] });
  assert.equal(others.length, 0);
  assert.match(first, /^30 addresses the live site answers have no page, and nothing leads on from them: \/old\/00\/, .*\/old\/09\/ and 20 more$/);
});

// A list whose page size or whose posts change has fewer pages, which is no page lost.
test('passes a list that has become shorter, while its first page is there', () => {
  const had = [...ADDRESSES, '/articles/page/2/', '/articles/page/3/'];
  assert.deepEqual(judged({ had, has: [...ADDRESSES, '/articles/page/2/'] }), []);
  assert.deepEqual(judged({ had, has: ['/', '/articles/one/', '/articles/two/'] }), ['/articles/, which the live site answers, has no page, and nothing leads on from it'], 'and its later pages are not told beside it');
});

// A reader's program asks for a page's Markdown, and a page that is gone is told of by itself.
test('fails one that lacks a page\'s Markdown, but where the page is gone too', () => {
  const had = [...ADDRESSES, '/articles/one.md', '/articles.md', '/files/notes.md', '/index.md'];
  assert.deepEqual(judged({ had, has: [...ADDRESSES, '/articles.md', '/files/notes.md'] }), ['2 addresses the live site answers have no page, and nothing leads on from them: /articles/one.md and /index.md']);
  assert.deepEqual(judged({ had, has: ['/', '/articles/one/', '/articles/two/', '/articles/one.md', '/files/notes.md', '/index.md'] }), ['/articles/, which the live site answers, has no page, and nothing leads on from it']);
  assert.deepEqual(judged({ had, has: had.filter((one) => one !== '/files/notes.md') }), ['/files/notes.md, which the live site answers, has no page, and nothing leads on from it'], 'a download of no page\'s');
});

const leading = (from, to = '/articles/two/', status = '301') => ({ from, to, status });

test('fails one that no longer leads on from an address the live site does', () => {
  const led = [leading('/old/'), leading('/p?id=12'), leading('/caf%C3%A9/'), { from: '/gone/', status: '410' }, { from: '/never/', status: '404' }];
  assert.deepEqual(judged({ led, answered: ['/old/', '/p?id=12', '/caf%C3%A9/'] }), []);
  assert.deepEqual(judged({ led }), ['3 addresses the live site answers have no page, and nothing leads on from them: /old/, /p?id=12 and /caf%C3%A9/'], 'one that is gone for good is no address to lose');
  // A page there instead is an answer, with the last slash or without.
  assert.deepEqual(judged({ led: [leading('/old/'), leading('/caf%C3%A9/'), leading('/campaign')], has: [...ADDRESSES, '/old/', '/café/', '/campaign/'] }), []);
  // One whose own post is told of already, or is a list's own first page.
  assert.deepEqual(judged({ led: [leading('/old/', '/articles/one/')], trial: record({ 'articles/one.md': refused() }) }), ['articles/one.md, which the live site shows, is refused: the headline is too long']);
  assert.deepEqual(judged({ led: [leading('/articles/page/1/', '/articles/')] }), []);
  // One an Admin may have taken away since.
  const live = record({}, { reason: BROKEN, source: S2, release: inUse() });
  assert.deepEqual(judged({ live, trial: record({}, { source: S2 }), led }), []);
});

// Where the version in use makes no site to compare with, the update holds a new version to these
// alone (src/update/trial.js): a template may have made any other by the clock.
test('names which of the lost addresses the site\'s content gives, a post\'s own page among them, and no other', () => {
  const had = [...ADDRESSES, '/articles/two.md', '/calendar/december/', '/calendar/january.md', '/calendar/january/', '/documents/', '/documents/prices.pdf', '/feed/', '/sitemap.xml', '/topics/new/'];
  const trial = record({}, { terms: { 'topics/new.json': '/topics/new/' } });
  const led = [
    leading('/old/', '/articles/two/#prices'), leading('/shop/', 'https://shop.example.org/'), leading('^/blog/(.*)$', '/articles/$1'),
    // One that led to the page the clock took goes with it.
    leading('/advent/', '/calendar/december/'),
  ];
  const [lost, ...others] = entries({ live: trial, trial, had, has: ['/articles/', '/articles/two/', '/calendar/january/'], led });
  assert.deepEqual(others, []);
  assert.deepEqual(lost.ofContent, ['/', '/articles/one/', '/articles/two.md', '/documents/prices.pdf', '/sitemap.xml', '/topics/new/', '/old/', '/shop/', '^/blog/(.*)$']);
  assert.deepEqual(lost.addresses.filter((address) => !lost.ofContent.includes(address)), ['/calendar/december/', '/calendar/january.md', '/documents/', '/feed/', '/advent/']);
  assert.deepEqual(entries({ had: [...ADDRESSES, '/calendar/december/'] }), [{ addresses: ['/calendar/december/'], ofContent: [] }]);
  // A command that knows no such name says the same of the entry.
  assert.equal(worseSaid(lost), worseSaid({ addresses: lost.addresses }));
});

// Another form of the same pattern cannot be told from another pattern, but one fewer can.
test('fails one with fewer patterns that lead on than the live site has, and passes one that writes them another way', () => {
  const led = [leading('^/news/([0-9]+)$', '/articles/$1/'), leading('^/blog/(.*)$', '/articles/$1')];
  assert.deepEqual(judged({ led, leads: led }), []);
  assert.deepEqual(judged({ led, leads: [leading('^/news/(\\d+)$', '/articles/$1/'), led[1]] }), []);
  assert.deepEqual(judged({ led, leads: [led[1]] }), ['^/news/([0-9]+)$, which the live site answers, has no page, and nothing leads on from it']);
});

test('fails one that made no site, with its reason, but where the live site\'s last build failed for the same', () => {
  const broken = { name: 'failure.not-built', reason: 'the site could not be built' };
  assert.deepEqual(judged({ trial: record({}, { reason: broken }), has: null }), ['the site could not be built']);
  assert.deepEqual(judged({ live: record({}, { reason: broken }), trial: record({}, { reason: broken }), has: null }), []);
  const other = { name: 'failure.check-broke', reason: 'the check broke' };
  assert.deepEqual(judged({ live: record({}, { reason: other }), trial: record({}, { reason: broken }), has: null }), ['the site could not be built']);
  // Its detail counts too: another step of the same kind is another failure.
  const step = (name) => ({ name: 'failure.migration-step', values: { step: name }, reason: `the step ${name} failed` });
  assert.deepEqual(judged({ live: record({}, { reason: step('1') }), trial: record({}, { reason: step('2') }), has: null }), ['the step 2 failed']);
  // And a post it refused is told beside it.
  assert.equal(judged({ live: record({}, { reason: broken }), trial: record({ 'articles/one.md': refused() }, { reason: broken }), has: null }).length, 1);
});

// A new version may word a failure anew, in its own texts or in what a program it brings says.
test('takes a build that made no site for the same named failure as the same, whatever words tell it', () => {
  const broken = (reason) => record({}, { reason: { name: 'failure.not-built', values: {}, reason } });
  assert.deepEqual(judged({ live: broken('the site could not be built'), trial: broken('Astro could not build the site'), has: null }), []);
  const step = (values, reason) => record({}, { reason: { name: 'failure.migration-step', values, reason } });
  const failed = { step: '2-prices', file: 'articles/one.md', message: 'Cannot read properties of undefined' };
  assert.deepEqual(judged({ live: step(failed, 'as before'), trial: step({ message: 'undefined is not an object', file: 'articles/one.md', step: '2-prices' }, 'in other words'), has: null }), []);
  assert.deepEqual(judged({ live: step(failed, 'as before'), trial: step({ ...failed, file: 'articles/two.md' }, 'at another file'), has: null }), ['at another file']);
  // One with no name has its words alone to be known by.
  const unnamed = (reason) => record({}, { reason: { name: null, reason } });
  assert.deepEqual(judged({ live: unnamed('no room'), trial: unnamed('no room'), has: null }), []);
  assert.deepEqual(judged({ live: unnamed('no room'), trial: unnamed('no light'), has: null }), ['no light']);
});

// The live site's last build may have made no site, while the release in use is of a source before the
// one it read. What a person has taken away since is no loss, and the new version may be what mends
// the build.
const BROKEN = { name: 'failure.not-built', values: {}, reason: 'the site could not be built' };
const CHECK = { name: 'failure.check-broke', values: {}, reason: 'the check broke' };
const S1 = 'a'.repeat(40);
const S2 = 'b'.repeat(40);
const inUse = (more = {}) => ({ name: 'r1', source: S1, held: { 'articles/one.md': V1, 'articles/two.md': V1 }, ...more });
const without = (file, given = posts()) => Object.fromEntries(Object.entries(given).filter(([one]) => one !== file));

test('passes a post taken away since the release in use, and its address, where the live site\'s builds have failed since', () => {
  // The last build read the source without the post, and its design broke.
  const live = record({}, { reason: BROKEN, source: S2, release: inUse(), posts: without('articles/one.md') });
  const trial = record({}, { source: S2, posts: without('articles/one.md') });
  const has = ADDRESSES.filter((one) => one !== '/articles/one/');
  assert.deepEqual(judged({ live, trial, has, versions: { 'articles/two.md': V1 } }), []);
  assert.deepEqual(judged({ live: { ...live, source: undefined, release: undefined }, trial, has }), [], 'nor where nothing says which source the release is of');
  // The last build's check broke, so that its record is of the source before it.
  const unread = record({}, { reason: CHECK, source: S2, release: inUse() });
  assert.deepEqual(judged({ live: unread, trial, has, versions: { 'articles/two.md': V1 } }), []);
  const draft = record({ 'articles/one.md': post({ state: 'off', shown: false, version: V2 }) }, { source: S2 });
  assert.deepEqual(judged({ live: unread, trial: draft, has, versions: { 'articles/one.md': V2, 'articles/two.md': V1 } }), [], 'or made a draft');
});

// A builder killed in the middle of each build, as where the memory runs out, records nothing, while
// the source it left is newer than its last record.
test('passes a post taken away since a last build that went well, where the source read is another', () => {
  const live = record({}, { source: S1, release: inUse(), terms: { 'topics/old.json': '/topics/old/' } });
  const trial = record({}, { source: S2, posts: without('articles/one.md'), terms: {} });
  assert.deepEqual(judged({ live, trial, had: [...ADDRESSES, '/topics/old/'], has: ADDRESSES.filter((one) => one !== '/articles/one/'), versions: { 'articles/two.md': V1 } }), []);
});

test('fails one that lacks a post nobody has changed, though the live site\'s builds have failed since', () => {
  const live = record({}, { reason: CHECK, source: S2, release: inUse() });
  const versions = { 'articles/one.md': V1, 'articles/two.md': V1 };
  assert.deepEqual(judged({ live, trial: record({ 'articles/one.md': post({ state: 'off', shown: false }) }, { source: S2 }), versions }), ['articles/one.md, which the live site shows, is no longer there']);
  assert.deepEqual(judged({ live, trial: record({}, { source: S2, posts: without('articles/one.md') }), versions }), ['articles/one.md, which the live site shows, is no longer there']);
});

// A save since, such as a rule at the post's own address, may be why it is refused, and visitors keep
// the version accepted last.
test('passes a refusal the live site\'s last build did not come to, and fails one it would have made', () => {
  const versions = { 'articles/one.md': V1, 'articles/two.md': V1 };
  const settings = { file: 'settings.json', setting: 'colours', reason: 'the setting is not one the site has' };
  const trial = record({ 'articles/one.md': refused() }, { source: S2, refusals: [settings] });
  const failed = (reason, more = {}) => record({}, { reason, source: S2, release: inUse(), ...more });
  const both = ['articles/one.md, which the live site shows, is refused: the headline is too long', 'settings.json, which the live site takes, is refused: the setting is not one the site has'];
  assert.deepEqual(judged({ live: failed(CHECK), trial, versions }), []);
  const long = { name: 'failure.took-too-long', values: {}, reason: 'the build took too long' };
  assert.deepEqual(judged({ live: failed(long, { read: versions }), trial, versions }), []);
  assert.deepEqual(judged({ live: failed(long), trial, versions }), both, 'as where its design took too long');
  assert.deepEqual(judged({ live: failed(BROKEN), trial, versions }), both);
  assert.deepEqual(judged({ live: failed({ name: 'failure.stopped-rows', values: {}, reason: 'the guard stopped it' }, { stopped: { code: 'x' } }), trial, versions }), both);
  // Nobody has saved since the release in use.
  assert.deepEqual(judged({ live: failed(CHECK, { release: inUse({ source: S2 }) }), trial, versions }), both);
});

// Who pushed a change, which its author's role may forbid, comes to be known with time.
test('passes a refusal of what the live site\'s last build had not confirmed', () => {
  const live = record({ 'articles/one.md': post({ state: 'unconfirmed' }) }, { unconfirmed: [{ file: 'articles/one.md' }, { file: 'settings.json' }] });
  const settings = { file: 'settings.json', reason: 'only an Admin may change it' };
  assert.deepEqual(judged({ live, trial: record({ 'articles/one.md': refused() }, { refusals: [settings] }) }), []);
  assert.deepEqual(judged({ live, trial: record({}, { posts: without('articles/one.md') }) }), ['articles/one.md, which the live site shows, is no longer there']);
});

test('fails one without a page of what the trial itself says is there, though the content is not what the release in use shows', () => {
  const live = record({}, { reason: BROKEN, source: S2, release: inUse(), terms: { 'topics/old.json': '/topics/old/' } });
  const trial = record({}, { source: S2, terms: { 'topics/new.json': '/topics/new/' } });
  const had = [...ADDRESSES, '/topics/old/', '/topics/new/'];
  assert.deepEqual(judged({ live, trial, had, has: [...ADDRESSES, '/topics/new/'] }), [], 'a term no post has any more');
  assert.deepEqual(judged({ live, trial, had, has: ['/articles/one/'] }), ['3 addresses the live site answers have no page, and nothing leads on from them: /, /articles/two/ and /topics/new/']);
  assert.deepEqual(judged({ live, trial, had, has: ['/articles/one/'], answered: ['/', '/articles/two/', '/topics/new/'] }), []);
  // The page for addresses not found is made of a post, which has no page at its own address then.
  const chosen = record({ 'articles/two.md': post({ id: 'two', address: '/articles/two/' }) }, { source: S2 });
  assert.deepEqual(judged({ live, trial: chosen, has: ADDRESSES.filter((one) => one !== '/articles/two/'), notFound: 'two' }), []);
});

// The clock, which lets a scheduled post or a coming version out between the live site's last build and
// the trial, may take a term's last post with it, and with it the term's page, or a document's last use.
test('passes a term\'s page and a document that what has gone out since took away', () => {
  const live = record({ 'articles/three.md': post({ state: 'waiting', shown: false, address: null }) }, { source: S1, release: inUse(), terms: { 'topics/old.json': '/topics/old/' } });
  const trial = record({ 'articles/three.md': post({ address: '/articles/three/' }) }, { source: S1, terms: {} });
  const had = [...ADDRESSES, '/documents/prices.pdf', '/feed/', '/topics/old/', '/topics/old/feed/'];
  assert.deepEqual(judged({ live, trial, had, has: [...ADDRESSES, '/feed/'] }), []);
  assert.deepEqual(judged({ live, trial, had }), ['/feed/, which the live site answers, has no page, and nothing leads on from it']);
  assert.deepEqual(judged({ live, trial: { ...trial, terms: live.terms }, had: [...ADDRESSES, '/topics/old/'] }), ['/topics/old/, which the live site answers, has no page, and nothing leads on from it'], 'the trial says that the term has a page');
  assert.deepEqual(judged({ live, trial: record({}, { source: S1, terms: {} }), had, has: [...ADDRESSES, '/feed/'] }), ['3 addresses the live site answers have no page, and nothing leads on from them: /documents/prices.pdf, /topics/old/ and /topics/old/feed/'], 'nothing has gone out');
});

// A refused post stays in its last version, which a design that asks for more of it cannot build.
test('names each post it refused before why it made no site, and none as missing, since it made no page', () => {
  const broken = { name: 'failure.not-built', reason: 'the site could not be built' };
  const { 'articles/two.md': gone, ...rest } = posts();
  assert.deepEqual(judged({ trial: { ...record(), reason: broken, posts: { ...rest, 'articles/one.md': refused() } }, has: null }), [
    'articles/one.md, which the live site shows, is refused: the headline is too long',
    'the site could not be built',
  ]);
});

test('passes anything on a site that has had no build', () => {
  assert.deepEqual(verdictOn({ live: { record: null, addresses: [] }, trial: { record: record(), addresses: [], answers: () => false } }), []);
});

test('counts a post lost at the switch only where the version the trial proved is refused, not one saved after its copy', () => {
  const proven = provenIn(record({ 'articles/three.md': refused() }, { source: 'a'.repeat(40) }));
  assert.deepEqual(proven, { source: 'a'.repeat(40), reason: null, posts: { 'articles/one.md': V1, 'articles/two.md': V1 } });
  assert.deepEqual(lostSince(proven, record()), []);
  assert.deepEqual(lostSince(proven, record({ 'articles/one.md': refused() })), ['articles/one.md is refused: the headline is too long']);
  assert.deepEqual(lostSince(proven, record({ 'articles/one.md': refused({ version: V2 }) })), []);
  // One an editor has since taken away, or a post that was refused before too.
  const { 'articles/one.md': gone, ...rest } = posts();
  assert.deepEqual(lostSince(proven, { ...record(), posts: rest }), []);
  assert.deepEqual(lostSince(proven, record({ 'articles/three.md': refused() })), []);
  assert.deepEqual(lostSince(proven, null), []);
});

test('counts a post that is gone, and a build that makes no site, only where the first build built what the trial did', () => {
  const at = (source, more = {}) => ({ ...record({}, more), source });
  const [here, later] = ['a'.repeat(40), 'b'.repeat(40)];
  const proven = provenIn(at(here));
  const { 'articles/one.md': gone, ...rest } = posts();
  assert.deepEqual(lostSince(proven, { ...at(here), posts: rest }), ['articles/one.md is no longer there']);
  assert.deepEqual(lostSince(proven, { ...at(later), posts: rest }), []);
  const reason = { name: 'failure.not-built', values: {}, reason: 'the site could not be built' };
  assert.deepEqual(lostSince(proven, at(here, { reason })), ['the first build made no site: the site could not be built']);
  assert.deepEqual(lostSince(proven, at(later, { reason })), []);
  assert.deepEqual(lostSince(provenIn(at(here, { reason })), at(here, { reason })), [], 'as the live site\'s builds ended before');
});

// The first build saves what the migration steps changed, which the trial wrote into its copy alone,
// so that the same content is of another commit and at other versions.
test('knows a post the migration steps changed by the version they left it at, and the source with their save as the trial\'s', () => {
  const proven = provenIn(record({}, { source: S1 }), { 'articles/one.md': V2, 'migrations.json': V2 });
  assert.deepEqual(proven, { source: S1, reason: null, posts: { 'articles/one.md': V2, 'articles/two.md': V1 }, steps: { 'articles/one.md': V2, 'migrations.json': V2 } });
  const after = (more = {}, given = {}) => record({ 'articles/one.md': post({ version: V2 }), ...given }, { source: S2, ...more });
  assert.deepEqual(lostSince(proven, after(), { same: true }), []);
  assert.deepEqual(lostSince(proven, after({}, { 'articles/one.md': refused({ version: V2 }) })), ['articles/one.md is refused: the headline is too long']);
  assert.deepEqual(lostSince(proven, { ...after(), posts: without('articles/two.md') }, { same: true }), ['articles/two.md is no longer there']);
  assert.deepEqual(lostSince(proven, after({ reason: BROKEN }), { same: true }), ['the first build made no site: the site could not be built']);
});

test('counts a first build that made no site for a reason no save can be, though someone has saved since the trial', () => {
  const proven = provenIn(record({}, { source: S1 }));
  const failed = (name, more = {}) => lostSince(proven, record({}, { source: S2, reason: { name, values: {}, reason: name }, ...more }));
  for (const name of ['failure.took-too-long', 'failure.check-broke', 'failure.not-read', 'failure.migration-step', 'failure.migration-refused']) assert.deepEqual(failed(name), [`the first build made no site: ${name}`]);
  for (const name of ['failure.not-built', 'failure.not-released', 'failure.stopped-rows']) assert.deepEqual(failed(name), [], name);
  // The live site's builds ended so before the update too.
  const alike = { name: 'failure.took-too-long', values: {}, reason: 'the build took too long' };
  assert.deepEqual(lostSince(provenIn(record({}, { source: S1, reason: alike })), record({}, { source: S2, reason: alike })), []);
});
