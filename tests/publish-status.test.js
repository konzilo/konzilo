// A post's publish status, by ADR 0031's order, and who pushed what, by Forgejo's own record.

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';

import { addPushers, eventsAfter } from '../src/build/pushers.js';
import { buildOnRequest } from '../src/build/requests.js';
import { buildControl } from '../src/build/record.js';
import { forgejoRoles, UNCONFIRMED_FOR } from '../src/build/roles.js';
import { comingVersionStatus, publishStatus, wentOutAs } from '../src/build/status.js';

const FILE = 'articles/aaaaaaaaaaaa.md';
const REASON = 'the build failed';
const post = (fields) => ({ id: 'aaaaaaaaaaaa', type: 'article', title: 'A post', state: 'live', at: null, address: '/a-post/', shown: true, version: 'v1', refusals: [], warnings: [], ...fields });
const record = ({ posts = { [FILE]: post() }, held = { [FILE]: 'v1' }, reason = null } = {}) => ({ posts, reason, release: held ? { held } : null });

describe('a post\'s publish status', () => {
  test('is failed, with each refusal, when its version is the one refused', () => {
    const refusals = [{ field: 'title', reason: 'give it a title' }];
    const status = publishStatus(record({ posts: { [FILE]: post({ state: 'refused', refusals, version: 'v2' }) } }), FILE, 'v2');
    assert.equal(status.status, 'failed');
    assert.deepEqual(status.refusals, refusals);
    assert.equal(status.stillShown, true);
  });

  test('is live when its version is the one the current release holds, with its warnings', () => {
    const warnings = [{ reason: 'narrow' }];
    const status = publishStatus(record({ posts: { [FILE]: post({ warnings }) } }), FILE, 'v1');
    assert.equal(status.status, 'live');
    assert.deepEqual(status.warnings, warnings);
    assert.equal(status.address, '/a-post/');
    assert.equal(status.title, 'A post');
  });

  test('says the date the post has on the site, as the last build wrote it, whatever version of its file stands now', () => {
    const dated = record({ posts: { [FILE]: post({ date: '2026-11-07T09:00:00Z' }) } });
    assert.equal(publishStatus(dated, FILE, 'v1').date, '2026-11-07T09:00:00Z');
    assert.equal(publishStatus(dated, FILE, 'v2').date, '2026-11-07T09:00:00Z');
    assert.equal(Object.hasOwn(publishStatus(record(), FILE, 'v1'), 'date'), false, 'none for a post the build wrote no content file of');
  });

  test('is live again when a post comes back to the version the release holds', () => {
    const status = publishStatus(record({ posts: { [FILE]: post({ version: 'v2', state: 'refused' }) } }), FILE, 'v1');
    assert.equal(status.status, 'live');
  });

  test('is failed, with the build\'s reason, when the last build made no release and read that version', () => {
    const status = publishStatus(record({ posts: { [FILE]: post({ version: 'v2' }) }, reason: REASON }), FILE, 'v2');
    assert.equal(status.status, 'failed');
    assert.equal(status.reason, REASON);
    assert.equal(status.stillShown, true);
    const fresh = publishStatus(record({ posts: { [FILE]: post({ version: 'v2', shown: false }) }, held: {}, reason: REASON }), FILE, 'v2');
    assert.equal(fresh.status, 'failed');
    assert.equal(fresh.stillShown, false);
  });

  // An intake stopped, or broken, reports nothing, and the record keeps the posts the build
  // before read, with the versions this one read.
  test('is failed, with the build\'s reason, when the last build read that version and its intake reported nothing', () => {
    const status = publishStatus({ ...record({ reason: REASON }), read: { [FILE]: 'v2' } }, FILE, 'v2');
    assert.deepEqual({ status: status.status, reason: status.reason, stillShown: status.stillShown }, { status: 'failed', reason: REASON, stillShown: true });
    assert.equal(publishStatus({ ...record({ reason: REASON }), read: { [FILE]: 'v2' } }, FILE, 'v3').status, 'being-published', 'a version saved since');
    assert.equal(publishStatus({ ...record({ reason: REASON }), read: { [FILE]: 'v1' } }, FILE, 'v1').status, 'live', 'the version the release holds');
  });

  test('is not failed by a build that never read that version', () => {
    const status = publishStatus(record({ posts: { [FILE]: post({ version: 'v2' }) }, reason: REASON }), FILE, 'v3');
    assert.equal(status.status, 'being-published');
  });

  test('is being published when nothing has been recorded of its version, or at all', () => {
    assert.equal(publishStatus(record({ posts: {} }), FILE, 'v2').status, 'being-published');
    assert.equal(publishStatus(record(), FILE, 'v2').status, 'being-published');
    assert.equal(publishStatus(record(), FILE, 'v2').stillShown, true);
    assert.equal(publishStatus(null, FILE, 'v2').status, 'being-published');
    assert.equal(publishStatus(null, FILE, 'v2').stillShown, false);
  });

  test('is a draft or scheduled when that is what the build found', () => {
    const draft = publishStatus(record({ posts: { [FILE]: post({ state: 'off', shown: false, version: 'v2' }) }, held: {} }), FILE, 'v2');
    assert.equal(draft.status, 'draft');
    assert.equal(draft.stillShown, false);
    const waiting = publishStatus(record({ posts: { [FILE]: post({ state: 'waiting', at: '2999-01-01T00:00:00Z', shown: false, version: 'v2' }) }, held: {} }), FILE, 'v2');
    assert.equal(waiting.status, 'scheduled');
    assert.equal(waiting.at, '2999-01-01T00:00:00Z');
    assert.equal(waiting.triggers, undefined, 'a moment alone is its moment');
  });

  test('is scheduled with its triggers, in their rows, and its terms, when it waits for them', () => {
    const triggers = [[{ moment: '2999-01-01T00:00:00Z', happened: false }, { published: [[{ words: 'launch' }]], since: '2026-01-01T00:00:00Z', happened: false }]];
    const waiting = publishStatus(record({ posts: { [FILE]: post({ state: 'waiting', at: null, shown: false, version: 'v2', triggers, terms: ['abc'] }) }, held: {} }), FILE, 'v2');
    assert.deepEqual({ status: waiting.status, at: waiting.at, triggers: waiting.triggers, terms: waiting.terms }, { status: 'scheduled', at: null, triggers, terms: ['abc'] });
  });

  test('is scheduled with each foreseen refusal, when the check of the waiting posts found it would be refused', () => {
    const foreseen = [{ field: 'slug', name: 'refusal.address-held', values: { address: '/a/', holder: 'B' }, reason: 'held', foreseen: true, at: '2999-01-01T00:00:00Z' }];
    const waiting = publishStatus(record({ posts: { [FILE]: post({ state: 'waiting', at: '2999-01-01T00:00:00Z', shown: false, version: 'v2', foreseen }) }, held: {} }), FILE, 'v2');
    assert.deepEqual({ status: waiting.status, at: waiting.at, foreseen: waiting.foreseen }, { status: 'scheduled', at: '2999-01-01T00:00:00Z', foreseen });
    const draft = publishStatus(record({ posts: { [FILE]: post({ state: 'off', shown: false, version: 'v2', foreseen }) }, held: {} }), FILE, 'v2');
    assert.equal(draft.foreseen, undefined, 'only a waiting post is foreseen');
  });

  test('is held back, whatever its own status, naming the member of its publishing set that holds it and why (ADR 0084)', () => {
    const heldBy = { file: 'articles/bbbbbbbbbbbb.md', id: 'bbbbbbbbbbbb', type: 'article', title: 'The press release', why: 'draft', at: null };
    const held = publishStatus(record({ posts: { [FILE]: post({ state: 'held-back', at: null, shown: false, version: 'v2', heldBy }) }, held: {} }), FILE, 'v2');
    assert.deepEqual({ status: held.status, at: held.at, heldBy: held.heldBy, stillShown: held.stillShown }, { status: 'held-back', at: null, heldBy, stillShown: false });
    const failedBuild = publishStatus(record({ posts: { [FILE]: post({ state: 'held-back', at: null, shown: false, version: 'v2', heldBy }) }, held: {}, reason: REASON }), FILE, 'v2');
    assert.equal(failedBuild.status, 'held-back', 'never failed while it is held');
    const foreseen = [{ hold: true, foreseen: true, at: '2999-01-01T00:00:00Z', by: 'The press release', file: 'articles/bbbbbbbbbbbb.md', refusals: [{ name: 'refusal.title-markup', values: {}, reason: 'markup' }] }];
    const ahead = publishStatus(record({ posts: { [FILE]: post({ state: 'held-back', at: '2999-01-01T00:00:00Z', shown: false, version: 'v2', heldBy: { ...heldBy, why: 'moment', at: '2999-01-01T00:00:00Z' }, foreseen }) }, held: {} }), FILE, 'v2');
    assert.deepEqual(ahead.foreseen, foreseen);
  });

  test('stays a draft through a failed build, and is failed only for one the site still shows', () => {
    const draft = publishStatus(record({ posts: { [FILE]: post({ state: 'off', shown: false, version: 'v2' }) }, held: {}, reason: REASON }), FILE, 'v2');
    assert.equal(draft.status, 'draft');
    const held = publishStatus(record({ posts: { [FILE]: post({ state: 'off', version: 'v2' }) }, reason: REASON }), FILE, 'v2');
    assert.equal(held.status, 'failed');
    assert.equal(held.stillShown, true);
  });

  // ADR 0008: a change only an Admin may make, to a legal page, whose pusher the feed has not
  // named yet, which the site waits on with the version last accepted on it.
  test('is being published while a change only an Admin may make waits for the feed to name who pushed it, the last version still shown', () => {
    // The release holds only the posts that went live in it.
    const status = publishStatus(record({ posts: { [FILE]: post({ state: 'unconfirmed', version: 'v2' }) }, held: {} }), FILE, 'v2');
    assert.equal(status.status, 'being-published');
    assert.equal(status.waitsForFeed, true, 'told apart from a build\'s minute');
    assert.equal(status.stillShown, true);
    assert.equal(status.refusals, undefined);
    assert.equal(publishStatus(record({ posts: { [FILE]: post({ state: 'live', version: 'v1' }) } }), FILE, 'v2').waitsForFeed, undefined, 'a version no build has read yet waits for no feed');
  });
});

// ADR 0098: a coming version's file has a publish status under its own path, as a post's has.
describe('a coming version\'s publish status', () => {
  const COMING = 'articles-coming/cccccccccccc.md';
  const version = (fields) => ({ id: 'cccccccccccc', type: 'article', title: 'The offer, reworked', state: 'off', at: null, versionOf: 'aaaaaaaaaaaa', address: null, shown: false, version: 'v1', refusals: [], warnings: [], ...fields });
  const built = (fields, more = {}) => ({ ...record({ posts: { [FILE]: post(), [COMING]: version(fields) } }), ...more });

  test('is a draft\'s, a scheduled one\'s, a held-back one\'s and a failed one\'s, each with what a post\'s has, and names its post', () => {
    assert.deepEqual(comingVersionStatus(built({}), COMING, 'v1'), { file: COMING, version: 'v1', status: 'draft', stillShown: false, id: 'cccccccccccc', type: 'article', title: 'The offer, reworked', address: null, versionOf: 'aaaaaaaaaaaa' });
    const foreseen = [{ field: 'slug', name: 'refusal.address-held', values: { address: '/a/', holder: 'B' }, reason: 'held', foreseen: true, at: '2999-01-01T00:00:00Z' }];
    const scheduled = comingVersionStatus(built({ state: 'waiting', at: '2999-01-01T00:00:00Z', foreseen }), COMING, 'v1');
    assert.deepEqual({ status: scheduled.status, at: scheduled.at, foreseen: scheduled.foreseen, versionOf: scheduled.versionOf }, { status: 'scheduled', at: '2999-01-01T00:00:00Z', foreseen, versionOf: 'aaaaaaaaaaaa' });
    const heldBy = { file: 'articles/bbbbbbbbbbbb.md', id: 'bbbbbbbbbbbb', type: 'article', title: 'The press release', why: 'draft', at: null };
    const held = comingVersionStatus(built({ state: 'held-back', heldBy }), COMING, 'v1');
    assert.deepEqual({ status: held.status, at: held.at, heldBy: held.heldBy }, { status: 'held-back', at: null, heldBy });
    const refusals = [{ field: 'title', reason: 'give it a title' }];
    const failed = comingVersionStatus(built({ state: 'refused', refusals }), COMING, 'v1');
    assert.deepEqual({ status: failed.status, refusals: failed.refusals, stillShown: failed.stillShown }, { status: 'failed', refusals, stillShown: false });
    assert.equal(comingVersionStatus(built({}), COMING, 'v2').status, 'being-published', 'a version of its file no build has read');
    assert.equal(comingVersionStatus(null, COMING, 'v1').status, 'being-published');
  });

  test('waits for its post while its post is not published, with its own moment where that is still ahead, and its triggers', () => {
    const waiting = comingVersionStatus(built({ state: 'waiting', why: 'post-unpublished', at: '2999-01-01T00:00:00Z' }), COMING, 'v1');
    assert.deepEqual({ status: waiting.status, at: waiting.at, versionOf: waiting.versionOf }, { status: 'waiting-for-post', at: '2999-01-01T00:00:00Z', versionOf: 'aaaaaaaaaaaa' });
    const triggers = [[{ moment: '2999-01-01T00:00:00Z', happened: false }]];
    const due = comingVersionStatus(built({ state: 'waiting', why: 'post-unpublished', at: null, triggers }), COMING, 'v1');
    assert.deepEqual({ status: due.status, at: due.at, triggers: due.triggers }, { status: 'waiting-for-post', at: null, triggers });
  });

  // A draft goes nowhere, but one whose post is not published will wait for it once it is set to
  // go out, as a coming version restored from the Deleted page may (ADR 0098).
  test('is a draft that will wait for its post, while its post is not published, in its language', () => {
    const own = (fields) => ({ ...record({ posts: { [FILE]: post(fields), [COMING]: version({}) } }) });
    for (const fields of [{ state: 'off' }, { state: 'waiting', at: '2999-01-01T00:00:00Z' }, { state: 'refused', refusals: [] }]) {
      const draft = comingVersionStatus(own(fields), COMING, 'v1');
      assert.deepEqual({ status: draft.status, waitsForPost: draft.waitsForPost }, { status: 'draft', waitsForPost: true }, JSON.stringify(fields));
    }
    assert.equal(Object.hasOwn(comingVersionStatus(own({}), COMING, 'v1'), 'waitsForPost'), false, 'not while its post is published');
    const inSwedish = { posts: { 'articles/sv-SE/aaaaaaaaaaaa.md': post({ state: 'off' }), [FILE]: post(), 'articles-coming/sv-SE/cccccccccccc.md': version({}) }, reason: null, release: { held: {} } };
    assert.equal(comingVersionStatus(inSwedish, 'articles-coming/sv-SE/cccccccccccc.md', 'v1').waitsForPost, true);
  });

  test('says that it has no post, where no source file is its post\'s', () => {
    assert.equal(comingVersionStatus(built({ why: 'no-post', versionOf: 'gone00000000' }), COMING, 'v1').status, 'no-post');
  });

  test('has none once it has gone out, since it is its post, until its file is saved again', () => {
    const out = '2026-12-01T08:00:00.000Z';
    assert.equal(comingVersionStatus(built({ state: 'live', out, wentOut: true }, { release: { held: { [FILE]: 'v1', [COMING]: 'v1' } } }), COMING, 'v1'), null);
    assert.equal(comingVersionStatus(built({ state: 'off', why: 'replaced', out, wentOut: true }), COMING, 'v1'), null, 'one a later coming version of its post went out after');
    assert.equal(comingVersionStatus(built({ state: 'live', out, wentOut: true }, { release: { held: { [FILE]: 'v1', [COMING]: 'v1' } } }), COMING, 'v2').status, 'being-published');
    assert.equal(comingVersionStatus(built({ state: 'live', out, wentOut: true }, { reason: REASON }), COMING, 'v1').status, 'failed', 'a build that took it out and made no release');
  });

  test('is its post from the build that takes it out: the record names its post\'s file while its own stands, and after', () => {
    const out = '2026-12-01T08:00:00.000Z';
    assert.equal(wentOutAs(built({ state: 'live', out, wentOut: true }), COMING), FILE);
    assert.equal(wentOutAs(built({ state: 'off', why: 'replaced', out, wentOut: true }), COMING), FILE, 'one a later coming version of its post went out after');
    assert.equal(wentOutAs({ posts: { 'articles/sv-SE/aaaaaaaaaaaa.md': post(), 'articles-coming/sv-SE/cccccccccccc.md': version({ state: 'live', out, wentOut: true }) } }, 'articles-coming/sv-SE/cccccccccccc.md'), 'articles/sv-SE/aaaaaaaaaaaa.md', 'in its language\'s folder');
    assert.equal(wentOutAs(record({ posts: { [FILE]: post({ fromVersion: COMING }) } }), COMING), FILE, 'once its file is brought into its post\'s own');
    for (const fields of [{}, { state: 'waiting', at: '2999-01-01T00:00:00Z' }, { state: 'refused', refusals: [] }, { state: 'waiting', why: 'post-unpublished' }]) assert.equal(wentOutAs(built(fields), COMING), null, JSON.stringify(fields));
    assert.equal(wentOutAs(built({ state: 'live', out, wentOut: true }, { reason: REASON }), COMING), null, 'a build that took it out and made no release, whose site still shows the post as it was');
    assert.equal(wentOutAs(record(), COMING), null, 'a file no build has read');
    assert.equal(wentOutAs(null, COMING), null);
  });
});

describe('who pushed what', () => {
  const feedEntry = (id, login, after, before = null, op = 'commit_repo') => ({
    id,
    op_type: op,
    act_user: { login },
    content: JSON.stringify({ HeadCommit: { Sha1: after }, CompareURL: before ? `org/source/compare/${before}...${after}` : '', Len: 1, Commits: [] }),
  });
  // A little history: c1 <- c2 <- c3 <- c4.
  const ORDER = ['c1', 'c2', 'c3', 'c4'];
  const commitsOf = async (after, before) => {
    const end = ORDER.indexOf(after);
    if (end === -1) return [];
    return ORDER.slice(before ? ORDER.indexOf(before) + 1 : 0, end + 1).reverse();
  };

  test('goes by the account in the feed, for all a push brought', async () => {
    const found = await addPushers({}, [feedEntry(2, 'anna', 'c3', 'c1'), feedEntry(1, 'konzilo', 'c1')], commitsOf);
    assert.deepEqual(found, { c1: 'konzilo', c2: 'anna', c3: 'anna' });
  });

  test('gives a commit to whoever first brought it, so that pushing it again changes nothing', async () => {
    const found = await addPushers({}, [feedEntry(1, 'editor', 'c2'), feedEntry(2, 'admin', 'c2'), feedEntry(3, 'admin', 'c3', 'c2')], commitsOf);
    assert.equal(found.c1, 'editor');
    assert.equal(found.c2, 'editor');
    assert.equal(found.c3, 'admin');
    assert.deepEqual(await addPushers({ c1: 'first' }, [feedEntry(9, 'second', 'c1')], commitsOf), { c1: 'first' });
  });

  test('reads a new branch\'s comparison of nothing as a push of its whole history', async () => {
    const found = await addPushers({}, [feedEntry(1, 'anna', 'c2', '0'.repeat(40))], commitsOf);
    assert.deepEqual(found, { c1: 'anna', c2: 'anna' });
  });

  test('passes by what is no push, and what it cannot read', async () => {
    const found = await addPushers({}, [
      feedEntry(1, 'anna', 'c1', null, 'create_repo'),
      { id: 2, op_type: 'commit_repo', act_user: { login: 'anna' }, content: '' },
      { id: 3, op_type: 'commit_repo', act_user: { login: 'anna' }, content: 'not json' },
      feedEntry(4, 'anna', 'on-another-branch'),
      { ...feedEntry(5, 'anna', 'c4'), act_user: null },
    ], commitsOf);
    assert.deepEqual(found, {});
  });

  test('asks for page after page of the feed until it knows the rest', async () => {
    const pages = { 1: [{ id: 9 }, { id: 8 }], 2: [{ id: 7 }, { id: 6 }], 3: [{ id: 5 }, { id: 4 }] };
    const asked = [];
    const events = await eventsAfter(6, async (page) => {
      asked.push(page);
      return pages[page] ?? [];
    });
    assert.deepEqual(events.map(({ id }) => id), [9, 8, 7]);
    assert.deepEqual(asked, [1, 2]);
    assert.deepEqual((await eventsAfter(0, async (page) => pages[page] ?? [])).map(({ id }) => id), [9, 8, 7, 6, 5, 4]);
  });

  describe('as asked of Forgejo', () => {
    let folder;

    before(() => {
      folder = mkdtempSync(join(tmpdir(), `konzilo-roles-${process.pid}-`));
    });
    after(() => rmSync(folder, { recursive: true, force: true }));

    const standIn = (feed, reviewers = null) => {
      const seen = [];
      const respond = (body) => ({ ok: true, json: async () => body });
      return {
        seen,
        get: async (url) => {
          seen.push(new URL(url).pathname);
          if (url.includes('/orgs/')) return respond([{ id: 7, name: 'admins' }, { id: 8, name: 'editors' }, ...(reviewers ? [{ id: 9, name: 'reviewers' }] : [])]);
          if (url.includes('/teams/7/members')) return respond([{ login: 'anna' }]);
          if (url.includes('/teams/9/members')) return respond(reviewers);
          if (url.includes('/activities/feeds')) return respond(new URL(url).searchParams.get('page') === '1' ? feed() : []);
          throw new Error(`nothing to say of ${url}`);
        },
      };
    };
    const source = { commitsOf };
    const read = (where, { awaited = [], ...given }) => forgejoRoles({ forgejo: 'http://forgejo', repository: 'org/source', token: 'a-token', instance: 'konzilo', folder: where, ...given }).read({ source, awaited });

    test('writes who the Admins are and who pushed what, and keeps what it has learned', async () => {
      const where = join(folder, 'first');
      const feed = [feedEntry(1, 'konzilo', 'c1')];
      const forgejo = standIn(() => feed);
      const files = await read(where, { get: forgejo.get });
      assert.deepEqual(JSON.parse(readFileSync(files.admins, 'utf8')), ['konzilo', 'anna']);
      assert.deepEqual(JSON.parse(readFileSync(files.pushers, 'utf8')), { c1: 'konzilo' });
      feed.unshift(feedEntry(2, 'anna', 'c2', 'c1'));
      await read(where, { get: forgejo.get });
      assert.deepEqual(JSON.parse(readFileSync(files.pushers, 'utf8')), { c1: 'konzilo', c2: 'anna' });
    });

    test('names who pushed each save a purge rewrote as the record of purges carried it over (ADR 0078)', async () => {
      // The purge's push brought every save after the oldest one rewritten, by the instance's account.
      const files = await read(join(folder, 'purged'), {
        get: standIn(() => [feedEntry(1, 'anna', 'c1'), feedEntry(2, 'konzilo', 'c4', 'c1')]).get,
        carried: async () => ({ c2: { login: 'ebba', name: 'Ebba Editor', at: '2026-11-02T08:00:00Z' }, c3: null }),
      });
      assert.deepEqual(JSON.parse(readFileSync(files.pushers, 'utf8')), { c1: 'anna', c2: 'ebba', c4: 'konzilo' }, 'a save whose account Forgejo had no record of has none');
    });

    test('writes who the Reviewers are, never the account the core pushes with, and none where the site has no such team', async () => {
      const files = await read(join(folder, 'reviewers'), { get: standIn(() => [], [{ login: 'rut' }, { login: 'konzilo' }, { login: 'olle' }]).get });
      assert.deepEqual(JSON.parse(readFileSync(files.reviewers, 'utf8')), ['rut', 'olle']);
      const none = await read(join(folder, 'no-reviewers'), { get: standIn(() => []).get });
      assert.deepEqual(JSON.parse(readFileSync(none.reviewers, 'utf8')), []);
    });

    test('reads every page of the organisation\'s teams and of each team\'s members, as Forgejo lists them a page at a time', async () => {
      const paged = (all, url) => {
        const { searchParams } = new URL(url);
        const limit = Math.min(Number(searchParams.get('limit') ?? 30), 50);
        const page = Number(searchParams.get('page') ?? 1);
        return all.slice((page - 1) * limit, page * limit);
      };
      const teams = [...Array.from({ length: 50 }, (_, at) => ({ id: 100 + at, name: `team-${at}` })), { id: 7, name: 'admins' }, { id: 9, name: 'reviewers' }];
      const admins = [...Array.from({ length: 60 }, (_, at) => ({ login: `admin-${at}` })), { login: 'anna' }];
      const get = async (url) => {
        const respond = (body) => ({ ok: true, json: async () => body });
        if (url.includes('/orgs/')) return respond(paged(teams, url));
        if (url.includes('/teams/7/members')) return respond(paged(admins, url));
        if (url.includes('/teams/9/members')) return respond(paged([{ login: 'rut' }], url));
        if (url.includes('/activities/feeds')) return respond([]);
        throw new Error(`nothing to say of ${url}`);
      };
      const files = await read(join(folder, 'crowded'), { get });
      assert.deepEqual(JSON.parse(readFileSync(files.admins, 'utf8')), ['konzilo', ...admins.map(({ login }) => login)]);
      assert.deepEqual(JSON.parse(readFileSync(files.reviewers, 'utf8')), ['rut']);
    });

    test('waits a moment for a new commit, which Forgejo writes down just after the push', async () => {
      const where = join(folder, 'waits');
      mkdirSync(where);
      const feed = [];
      let slept = 0;
      const files = await read(where, {
        awaited: ['c1'],
        get: standIn(() => feed).get,
        sleep: async () => {
          slept += 1;
          if (slept === 3) feed.push(feedEntry(1, 'anna', 'c1'));
        },
      });
      assert.equal(slept, 3);
      assert.deepEqual(JSON.parse(readFileSync(files.pushers, 'utf8')), { c1: 'anna' });
    });

    test('goes on without a commit that never shows, which is then no Admin\'s', async () => {
      const where = join(folder, 'never');
      let slept = 0;
      const files = await read(where, { awaited: ['c1'], settled: 100, step: 50, get: standIn(() => []).get, sleep: async () => { slept += 1; } });
      assert.equal(slept, 2);
      assert.deepEqual(JSON.parse(readFileSync(files.pushers, 'utf8')), {});
    });

    // A push the feed names late (ADR 0008): past the build's own wait of 15 seconds the builder
    // still waits for it, asking the feed again about every 15 seconds between builds, and asks
    // for one build once the feed names it, or once it has waited ten minutes.
    describe('a push the feed names late', () => {
      const START = Date.parse('2026-12-20T12:00:00Z');
      const at = (ms) => new Date(START + ms).toISOString();
      // A feed that names what `named` holds, and a clock that moves as the builder sleeps.
      const lab = (name) => {
        const where = join(folder, name);
        const clock = { now: START };
        const named = [feedEntry(1, 'konzilo', 'c1')];
        const requests = [];
        const make = () => forgejoRoles({
          forgejo: 'http://forgejo',
          repository: 'org/source',
          token: 'a-token',
          instance: 'konzilo',
          folder: where,
          get: standIn(() => [...named].reverse()).get,
          now: () => new Date(clock.now),
          sleep: async (ms) => {
            clock.now += ms;
          },
        });
        const roles = make();
        return {
          clock,
          named,
          requests,
          roles,
          make,
          recheck: (given = roles) => given.recheck({ source, request: () => requests.push(at(clock.now - START)), warn: () => {} }),
          listed: (files) => JSON.parse(readFileSync(files.unconfirmed, 'utf8')),
        };
      };

      test('waits for it past the build\'s 15 seconds, and names it for the intake as unconfirmed', async () => {
        const { roles, clock, listed } = lab('late-unnamed');
        const files = await roles.read({ source, awaited: ['c2'] });
        assert.equal(clock.now - START, 15_000, 'the build waits its 15 seconds, and no longer');
        assert.deepEqual(listed(files), ['c2']);
        assert.deepEqual(JSON.parse(readFileSync(files.pushers, 'utf8')), { c1: 'konzilo' });
        assert.deepEqual(files.pushes, [{ commit: 'c2', seen: at(0), named: null, waiting: true }]);
      });

      test('asks the feed again about every 15 seconds, asks for one build once it names the push, 40 seconds on, and none for the same push named twice', async () => {
        const { roles, clock, named, requests, recheck, listed } = lab('late-named');
        await roles.read({ source, awaited: ['c2'] });
        const again = recheck();
        assert.equal(again.due(), true, 'it asks at once after the build');
        await again.run();
        assert.equal(again.due(), false);
        clock.now += 14_000;
        assert.equal(again.due(), false);
        clock.now += 1_000;
        assert.equal(again.due(), true);
        await again.run();
        assert.deepEqual(requests, [], 'nothing to build while the feed has not named it');
        clock.now = START + 40_000;
        named.push(feedEntry(2, 'anna', 'c2', 'c1'));
        await again.run();
        assert.deepEqual(requests, [at(40_000)]);
        named.push(feedEntry(3, 'anna', 'c2', 'c1'));
        clock.now += 15_000;
        assert.equal(again.due(), false, 'nothing more waits');
        await again.run();
        assert.deepEqual(requests, [at(40_000)], 'the push named again asks for no build');

        // The build it asked for records the time from the push to its pusher named, and waits on
        // nothing more.
        const files = await roles.read({ source, awaited: [] });
        assert.deepEqual(listed(files), []);
        assert.deepEqual(JSON.parse(readFileSync(files.pushers, 'utf8')), { c1: 'konzilo', c2: 'anna' });
        assert.deepEqual(files.pushes, [{ commit: 'c2', seen: at(0), named: at(40_000), late: true }]);
        assert.equal(recheck().due(), false);
        // A read for another purpose, as a migration step's check, leaves the build its times,
        // until the build says what still waits.
        assert.deepEqual((await roles.read({ source, awaited: [] })).pushes, files.pushes);
        roles.waitOn([]);
        assert.deepEqual((await roles.read({ source, awaited: [] })).pushes, []);
      });

      test('resumes the push it waits for across a restart', async () => {
        const { roles, clock, named, requests, recheck, make } = lab('late-restart');
        await roles.read({ source, awaited: ['c2'] });
        clock.now = START + 60_000;
        named.push(feedEntry(2, 'anna', 'c2', 'c1'));
        const restarted = make();
        const again = recheck(restarted);
        assert.equal(again.due(), true);
        await again.run();
        assert.deepEqual(requests, [at(60_000)]);
        const files = await restarted.read({ source, awaited: [] });
        assert.deepEqual(files.pushes, [{ commit: 'c2', seen: at(0), named: at(60_000), late: true }]);
      });

      test('asks for one build once a push has waited ten minutes unnamed, which is then waited for no more', async () => {
        const { roles, clock, requests, recheck, listed } = lab('late-never');
        await roles.read({ source, awaited: ['c2'] });
        const again = recheck();
        for (clock.now = START + 15_000; clock.now < START + UNCONFIRMED_FOR; clock.now += 15_000) await again.run();
        assert.deepEqual(requests, []);
        clock.now = START + UNCONFIRMED_FOR;
        await again.run();
        assert.deepEqual(requests, [at(UNCONFIRMED_FOR)]);
        assert.equal(again.due(), false);
        const files = await roles.read({ source, awaited: [] });
        assert.deepEqual(listed(files), [], 'the intake then refuses it');
        assert.deepEqual(files.pushes, [{ commit: 'c2', seen: at(0), named: null, over: true }]);
        await again.run();
        assert.deepEqual(requests, [at(UNCONFIRMED_FOR)], 'and nothing asks again');
      });

      test('waits only on the pushes a change waits on, so that a newer push supersedes an older one', async () => {
        const { roles, clock, named, requests, recheck, listed } = lab('late-newer');
        await roles.read({ source, awaited: ['c2'] });
        clock.now += 20_000;
        const files = await roles.read({ source, awaited: ['c3'] });
        assert.deepEqual(listed(files), ['c2', 'c3']);
        roles.waitOn(['c3']);
        named.push(feedEntry(2, 'anna', 'c2', 'c1'));
        const again = recheck();
        await again.run();
        assert.deepEqual(requests, [], 'the older push named asks for no build');
        named.push(feedEntry(3, 'anna', 'c3', 'c2'));
        clock.now += 15_000;
        await again.run();
        assert.equal(requests.length, 1);
      });

      test('keeps a push the feed names before the checkout holds its commit, and learns it once it does', async () => {
        const { clock, named } = lab('late-unfetched');
        const where = join(folder, 'late-unfetched');
        let held = ['c1', 'c2'];
        // A checkout lists no commit of a push it has not fetched.
        const fetched = { commitsOf: async (after, before) => (held.includes(after) ? commitsOf(after, before) : []), holds: async (commit) => held.includes(commit) };
        const roles = forgejoRoles({ forgejo: 'http://forgejo', repository: 'org/source', token: 'a-token', instance: 'konzilo', folder: where, get: standIn(() => [...named].reverse()).get, now: () => new Date(clock.now), sleep: async (ms) => { clock.now += ms; } });
        // The push of c3 comes while a build reads c2, which its checkout holds, and c3 not yet.
        named.push({ ...feedEntry(2, 'anna', 'c2', 'c1'), created: at(0) }, { ...feedEntry(3, 'anna', 'c3', 'c2'), created: at(0) });
        const first = await roles.read({ source: fetched, awaited: ['c2'] });
        assert.deepEqual(JSON.parse(readFileSync(first.pushers, 'utf8')), { c1: 'konzilo', c2: 'anna' });
        held = ['c1', 'c2', 'c3'];
        const second = await roles.read({ source: fetched, awaited: ['c3'] });
        assert.deepEqual(JSON.parse(readFileSync(second.pushers, 'utf8')), { c1: 'konzilo', c2: 'anna', c3: 'anna' });
        assert.equal(clock.now - START, 0, 'and waits for nothing');
      });

      test('takes a push a purge has since rewritten away as read, so that it holds no later push unnamed (ADR 0078)', async () => {
        const { clock, named } = lab('late-purged');
        const where = join(folder, 'late-purged');
        // The purge rewrote c2 as p2, 30 seconds on, and the checkout holds the history it left.
        const history = ['c1', 'p2', 'c3'];
        const rewritten = {
          commitsOf: async (after, before) => (history.includes(after) ? history.slice(before ? history.indexOf(before) + 1 : 0, history.indexOf(after) + 1).reverse() : []),
          holds: async (commit) => history.includes(commit),
        };
        const roles = (purgedAt) => forgejoRoles({ forgejo: 'http://forgejo', repository: 'org/source', token: 'a-token', instance: 'konzilo', folder: join(where, String(purgedAt !== undefined)), get: standIn(() => [...named].reverse()).get, now: () => new Date(clock.now), sleep: async (ms) => { clock.now += ms; }, ...(purgedAt ? { purgedAt } : {}) });
        named.push({ ...feedEntry(2, 'anna', 'c2', 'c1'), created: at(0) }, { ...feedEntry(3, 'konzilo', 'p2', 'c1'), created: at(30_000) }, { ...feedEntry(4, 'anna', 'c3', 'p2'), created: at(60_000) });
        clock.now = START + 70_000;
        const files = await roles(() => at(30_000)).read({ source: rewritten, awaited: ['c3'] });
        assert.equal(JSON.parse(readFileSync(files.pushers, 'utf8')).c3, 'anna');
        assert.equal(clock.now - START, 70_000, 'and waits for nothing');
        // Where no purge was done since, a push the checkout does not hold is read again later.
        const unpurged = await roles(undefined).read({ source: rewritten, awaited: ['c3'] });
        assert.equal(JSON.parse(readFileSync(unpurged.pushers, 'utf8')).c3, undefined);
      });
    });
  });
});

describe('the build request', () => {
  let folder;

  before(() => {
    folder = mkdtempSync(join(tmpdir(), `konzilo-requests-${process.pid}-`));
  });
  after(() => rmSync(folder, { recursive: true, force: true }));

  // Builds on request until there is no more to do, and says how many it made.
  const buildsFor = async (control, during = () => {}) => {
    let builds = 0;
    let going = true;
    await buildOnRequest({
      control,
      build: async () => {
        builds += 1;
        during(builds);
      },
      sleep: async () => {
        going = false;
      },
      going: () => going,
    });
    return builds;
  };

  test('many before a build are one', async () => {
    const control = buildControl(join(folder, 'many'));
    control.request();
    control.request();
    assert.equal(await buildsFor(control), 1);
    assert.equal(control.requested(), false);
  });

  test('many during a build give one more, and only one', async () => {
    const control = buildControl(join(folder, 'during'));
    control.request();
    assert.equal(await buildsFor(control, (build) => {
      if (build === 1) {
        control.request();
        control.request();
      }
    }), 2);
  });

  test('nothing is built without one', async () => {
    assert.equal(await buildsFor(buildControl(join(folder, 'none'))), 0);
  });

  test('nothing is built while a purge holds the builds back, and a build says it runs while it does (ADR 0078)', async () => {
    const control = buildControl(join(folder, 'held'));
    control.request();
    control.holdBuilds();
    assert.equal(await buildsFor(control), 0);
    assert.equal(control.requested(), true, 'the request waits for the purge');
    control.releaseBuilds();
    let seen = null;
    assert.equal(await buildsFor(control, () => {
      seen = control.isBuilding();
    }), 1);
    assert.equal(seen, true);
    assert.equal(control.isBuilding(), false);
  });

  // A share link's build (ADR 0032): one at a time, after any public build that waits, and none
  // while a purge holds the builds back.
  test('builds each share that is due, one at a time and after a public build that waits', async () => {
    const control = buildControl(join(folder, 'shares'));
    const due = ['one', 'two'];
    const made = [];
    let going = true;
    control.request();
    await buildOnRequest({
      control,
      build: async () => made.push('public'),
      shares: {
        due: () => due[0] ?? null,
        build: async (share) => {
          made.push(share);
          due.shift();
          if (share === 'one') control.request();
          assert.equal(control.isBuilding(), true);
        },
      },
      sleep: async () => {
        going = false;
      },
      going: () => going,
    });
    assert.deepEqual(made, ['public', 'one', 'public', 'two']);
    assert.equal(control.isBuilding(), false);

    control.holdBuilds();
    due.push('three');
    going = true;
    await buildOnRequest({ control, build: async () => {}, shares: { due: () => due[0] ?? null, build: async (share) => made.push(share) }, sleep: async () => { going = false; }, going: () => going });
    assert.deepEqual(made, ['public', 'one', 'public', 'two'], 'nothing while a purge holds the builds back');
  });

  // The check of the waiting posts (ADR 0031): between public builds, after the share links' builds
  // that are due, saying it builds, so that a purge waits for it; a public build that waits first,
  // and none while a purge holds the builds back.
  test('checks the waiting posts between public builds, after a public build that waits and the shares that are due', async () => {
    const control = buildControl(join(folder, 'check'));
    const made = [];
    let checks = 1;
    let going = true;
    control.request();
    const shares = ['one'];
    await buildOnRequest({
      control,
      build: async () => made.push('public'),
      shares: { due: () => shares[0] ?? null, build: async (share) => made.push(shares.shift()) },
      check: {
        due: () => checks > 0,
        run: async () => {
          assert.equal(control.isBuilding(), true);
          made.push('check');
          checks -= 1;
          if (made.length < 4) {
            control.request();
            checks += 1;
          }
        },
      },
      sleep: async () => {
        going = false;
      },
      going: () => going,
    });
    assert.deepEqual(made, ['public', 'one', 'check', 'public', 'check']);
    assert.equal(control.isBuilding(), false);

    control.holdBuilds();
    going = true;
    checks = 1;
    await buildOnRequest({ control, build: async () => {}, check: { due: () => checks > 0, run: async () => made.push('held') }, sleep: async () => { going = false; }, going: () => going });
    assert.equal(made.includes('held'), false, 'nothing while a purge holds the builds back');
  });

  // Asking the feed again about a push waited for (ADR 0008): between builds, after everything else
  // that is due, and a build it asks for comes next.
  test('asks the feed again about a push waited for once nothing else is due, and builds what that asks for', async () => {
    const control = buildControl(join(folder, 'recheck'));
    const made = [];
    let rechecks = 2;
    let going = true;
    control.request();
    await buildOnRequest({
      control,
      build: async () => made.push('public'),
      check: { due: () => made.length === 1, run: async () => made.push('check') },
      recheck: {
        due: () => rechecks > 0,
        run: async () => {
          assert.equal(control.isBuilding(), true);
          made.push('recheck');
          rechecks -= 1;
          if (rechecks === 0) control.request();
        },
      },
      sleep: async () => {
        if (rechecks === 0 && !control.requested()) going = false;
      },
      going: () => going,
    });
    assert.deepEqual(made, ['public', 'check', 'recheck', 'recheck', 'public']);

    control.holdBuilds();
    going = true;
    rechecks = 1;
    await buildOnRequest({ control, build: async () => {}, recheck: { due: () => rechecks > 0, run: async () => made.push('held') }, sleep: async () => { going = false; }, going: () => going });
    assert.equal(made.includes('held'), false, 'nothing while a purge holds the builds back');
  });

  test('a build that throws is not the end of the builder\'s world, if the caller says so', async () => {
    const control = buildControl(join(folder, 'throws'));
    control.request();
    await assert.rejects(buildOnRequest({ control, build: async () => { throw new Error('no'); }, sleep: async () => {} }), /no/);
    assert.equal(control.requested(), false, 'it has taken its request');
    assert.equal(control.isBuilding(), false, 'and says it builds no more');
  });
});
