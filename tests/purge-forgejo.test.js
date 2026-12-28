// A purge in the site's Forgejo (ADR 0078), step by step, against repositories that stand in for
// Forgejo's: once the source is pushed, each step it takes is recorded, so that a purge stopped or
// broken after that push is finished where it was, rather than refused as though nothing were left
// to purge; the content push is tried again, and a step that fails, the removal of Forgejo's
// archives among them, leaves the purge unfinished rather than done.

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, test } from 'node:test';

import { buildControl } from '../src/build/record.js';
import { progressOf, purgeControl } from '../src/purge/control.js';
import { clonesLeft, forgejoPurge, forgejoSearch } from '../src/purge/forgejo.js';
import { purgeOnRequest } from '../src/purge/program.js';
import { PURGES_BRANCH, PURGES_FILE, purgeRecord } from '../src/purge/record.js';
import { cloned, everyPath, everyText, fileAt, remote } from './lib/repositories.js';

const folders = [];
after(() => {
  for (const folder of folders) rmSync(folder, { recursive: true, force: true });
});
const newFolder = () => {
  const folder = mkdtempSync(join(tmpdir(), `konzilo-purge-forgejo-${process.pid}-`));
  folders.push(folder);
  return folder;
};

const json = (value) => `${JSON.stringify(value, null, 2)}\n`;
const ID = 'aaaaaaaaaaaa';
const PATH = `articles/${ID}.md`;
const REQUEST = { id: 'p-1', path: PATH, collection: 'articles', kind: 'post', by: { login: 'anna', name: 'Anna Admin' }, at: '2026-11-26T10:00:00Z' };

// The site's Forgejo: its source and content repositories, at the paths Forgejo serves them by, a
// post made, published and deleted; and its API, which answers the cron tasks, `failing` the one
// named there with a 500, and holds none of the commits a purge asks about, as once collected.
function site() {
  const forgejo = newFolder();
  mkdirSync(join(forgejo, 'org'));
  const source = remote();
  const content = remote();
  symlinkSync(source.bare, join(forgejo, 'org', 'source.git'));
  symlinkSync(content.bare, join(forgejo, 'org', 'content.git'));
  const kept = source.save({ files: { 'articles/kept.md': '---\ntitle: Kept\n---\n' } });
  content.save({ files: { 'articles/kept.md': 'Kept.\n', '.post-ids.json': json({ posts: { kept: { path: 'articles/kept.md' } } }) }, message: `Publish ${kept.slice(0, 12)}` });
  const made = source.save({ files: { [PATH]: '---\ntitle: The secret\n---\n' } });
  content.save({ files: { 'articles/the-secret.md': 'The secret.\n', '.post-ids.json': json({ posts: { kept: { path: 'articles/kept.md' }, [ID]: { path: 'articles/the-secret.md', address: '/the-secret/' } } }) }, message: `Publish ${made.slice(0, 12)}` });
  const deleted = source.save({ files: { [PATH]: null } });
  content.save({ files: { 'articles/the-secret.md': null, '.post-ids.json': json({ posts: { kept: { path: 'articles/kept.md' }, [ID]: { path: null, address: '/the-secret/' } } }) }, message: `Publish ${deleted.slice(0, 12)}` });
  const asked = [];
  // `lfs`: the LFS objects each repository holds, by their oids, which `gc_lfs` lets go of.
  // `silentFor`: how many questions about a commit are not answered.
  // `held`: whether it holds every commit still, as a ref that reaches them has it do.
  const api = { failing: null, lfs: {}, silentFor: 0, held: false };
  const get = async (url, { method = 'GET', body } = {}) => {
    if (url.includes('.git/info/lfs/objects/batch')) {
      const of = url.slice(forgejo.length + 1, url.indexOf('.git/info/'));
      asked.push(`${method} ${of} LFS`);
      const objects = JSON.parse(body).objects.map(({ oid, size }) => ({ oid, size, ...(api.lfs[of]?.has(oid) ? { actions: { download: {} } } : { error: { code: 404, message: 'Object does not exist' } }) }));
      return { ok: true, status: 200, json: async () => ({ objects }) };
    }
    if (url.endsWith('/admin/cron/gc_lfs')) api.lfs = {};
    // Forgejo here is a folder, which its API's addresses begin with.
    const { pathname } = new URL(url.slice(url.indexOf('/api/v1/')), 'http://forgejo');
    asked.push(`${method} ${pathname}`);
    const answer = (status, body = {}) => ({ ok: status < 400, status, json: async () => body, arrayBuffer: async () => new ArrayBuffer(0), text: async () => JSON.stringify(body) });
    if (pathname.endsWith('/activities/feeds')) return answer(200, []);
    if (pathname.includes('/git/commits/')) {
      const looked = asked.filter((line) => line.includes('/git/commits/')).length;
      if (api.silentFor >= looked) throw new TypeError('fetch failed');
      return answer(api.held ? 200 : 404);
    }
    if (pathname.endsWith('/branches/main')) return answer(200, { name: 'main', protected: false });
    // Forgejo's rule of the source's main, which purge-forced.test.js looks at.
    if (pathname.includes('/branch_protections')) return answer({ GET: 200, POST: 201, DELETE: 204 }[method], []);
    if (pathname.startsWith('/api/v1/admin/cron/')) return answer(pathname.endsWith(`/${api.failing}`) ? 500 : 204);
    throw new Error(`nothing to say of ${method} ${pathname}`);
  };
  return { forgejo, source, content, get, asked, api };
}

// A content repository that turns every push away, until `open()`.
const refusing = (content) => {
  const hook = join(content.bare, 'hooks', 'pre-receive');
  writeFileSync(hook, '#!/bin/sh\necho no >&2\nexit 1\n');
  chmodSync(hook, 0o755);
  return { open: () => rmSync(hook) };
};

describe('a purge in the site\'s Forgejo', () => {
  const purgeOf = ({ forgejo, get }, { work, control }) => forgejoPurge({ forgejo, repository: 'org/source', token: 't', work, control, get, sleep: async () => {} });
  const parts = () => {
    const folder = newFolder();
    return { work: join(folder, 'work'), control: buildControl(join(folder, 'control')), shared: purgeControl(join(folder, 'purge-control')) };
  };
  const anew = (shared) => progressOf(shared, { id: REQUEST.id, request: REQUEST, steps: [] });
  const kept = (shared) => progressOf(shared, shared.progress());
  const gone = (bare) => {
    const fresh = cloned(bare);
    return !everyPath(fresh).has(PATH) && !everyPath(fresh).has('articles/the-secret.md') && everyText(fresh).every((text) => !/secret/i.test(text));
  };

  test('finishes a purge stopped after the source was pushed, before it said so, rather than refuse it as not found', async () => {
    const one = site();
    const { work, control, shared } = parts();
    // The program stops as it would write that the source is pushed.
    const stopping = { ...shared, writeProgress: (progress) => {
      if (progress.steps.includes('source')) throw new Error('stopped');
      shared.writeProgress(progress);
    } };
    await assert.rejects(purgeOf(one, { work, control })(REQUEST, anew(stopping)), /stopped/);
    assert.deepEqual(shared.progress().steps, ['planned']);
    assert.ok(gone(one.source.bare), 'the source was pushed');
    assert.ok(!gone(one.content.bare), 'the content was not');

    const made = await purgeOf(one, { work, control })(REQUEST, kept(shared));
    assert.deepEqual(made.addresses, ['/the-secret'], 'what it gives once done, as it would have');
    assert.deepEqual(made.renamed, shared.progress().planned.renamed, 'with the new identity of each save it rewrote, as it planned them');
    assert.ok(Object.keys(made.renamed).length > 0);
    assert.ok(gone(one.content.bare), 'the content repository holds none of it now');
    assert.deepEqual(shared.progress().steps, ['planned', 'source', 'content', 'collected', 'archives', 'log']);
    assert.ok(!existsSync(join(work, REQUEST.id)), 'its clones go once it is done');
  });

  test('keeps its clones and what it did where the content push fails, and pushes the content when it is run again', async () => {
    const one = site();
    const { work, control, shared } = parts();
    const shut = refusing(one.content);
    await assert.rejects(purgeOf(one, { work, control })(REQUEST, anew(shared)));
    assert.ok(gone(one.source.bare));
    assert.ok(!gone(one.content.bare));
    assert.deepEqual(shared.progress().steps, ['planned', 'source'], 'unfinished, at the content push');
    assert.ok(existsSync(join(work, REQUEST.id)), 'the content rewritten is kept to push');
    assert.ok(!one.asked.some((line) => line.includes('/admin/cron/')), 'nothing is collected before the content is pushed');

    shut.open();
    await purgeOf(one, { work, control })(REQUEST, kept(shared));
    assert.ok(gone(one.content.bare));
    assert.deepEqual(shared.progress().steps, ['planned', 'source', 'content', 'collected', 'archives', 'log']);
  });

  test('says that Forgejo\'s archives could not be removed, and removes them, not collecting again, when it is run again', async () => {
    const one = site();
    const { work, control, shared } = parts();
    one.api.failing = 'delete_repo_archives';
    await assert.rejects(purgeOf(one, { work, control })(REQUEST, anew(shared)), /500/);
    assert.deepEqual(shared.progress().steps, ['planned', 'source', 'content', 'collected']);
    one.api.failing = null;
    one.asked.length = 0;
    await purgeOf(one, { work, control })(REQUEST, kept(shared));
    assert.deepEqual(one.asked.filter((line) => line.includes('/admin/cron/')), ['POST /api/v1/admin/cron/delete_repo_archives']);
    assert.deepEqual(shared.progress().steps, ['planned', 'source', 'content', 'collected', 'archives', 'log']);
  });

  test('is not made where the content repository cannot be read, rather than told as made while that holds what it was to take', async () => {
    const one = site();
    const { work, control, shared } = parts();
    const at = join(one.forgejo, 'org', 'content.git');
    renameSync(at, `${at}.away`);
    await assert.rejects(purgeOf(one, { work, control })(REQUEST, anew(shared)), /fetch/);
    renameSync(`${at}.away`, at);
    assert.ok(!gone(one.source.bare), 'nothing is pushed');
    assert.equal(shared.progress(), null);
    await purgeOf(one, { work, control })(REQUEST, anew(shared));
    assert.ok(gone(one.source.bare) && gone(one.content.bare));
  });

  test('reads the content repository anew where a save came first, and purges it whole then', async () => {
    const one = site();
    const { work, control, shared } = parts();
    const at = join(one.forgejo, 'org', 'content.git');
    let late = false;
    const get = async (url, options) => {
      if (!late && url.includes('/activities/feeds')) {
        late = true;
        one.source.save({ files: { 'articles/late.md': 'Late.\n' } });
        renameSync(at, `${at}.away`);
      }
      return one.get(url, options);
    };
    await assert.rejects(purgeOf({ ...one, get }, { work, control })(REQUEST, anew(shared)), /fetch/);
    renameSync(`${at}.away`, at);
    assert.ok(!gone(one.source.bare) && !gone(one.content.bare), 'neither, rather than the source alone');
  });

  test('asks again what Forgejo does not answer of what it has let go of, and is done once it does', async () => {
    const one = site();
    const { work, control, shared } = parts();
    one.api.silentFor = 7;
    await purgeOf(one, { work, control })(REQUEST, anew(shared));
    assert.equal(shared.progress().steps.at(-1), 'log');
  });

  test('is unfinished where Forgejo never says what it has let go of, and says why', async () => {
    const one = site();
    const { work, control, shared } = parts();
    one.api.silentFor = Infinity;
    await assert.rejects(purgeOf(one, { work, control })(REQUEST, anew(shared)), /git_gc_repos.*fetch failed/);
    assert.deepEqual(shared.progress().steps, ['planned', 'source', 'content']);
    one.api.silentFor = 0;
    await purgeOf(one, { work, control })(REQUEST, kept(shared));
    assert.equal(shared.progress().steps.at(-1), 'log');
  });

  test('takes nothing of a purge refused before it pushed, and keeps no clone', async () => {
    const one = site();
    const { work, control, shared } = parts();
    await assert.rejects(purgeOf(one, { work, control })({ ...REQUEST, path: 'articles/kept.md' }, progressOf(shared, { id: REQUEST.id, request: { ...REQUEST, path: 'articles/kept.md' }, steps: [] })), /not-deleted/);
    assert.equal(shared.progress(), null);
    assert.ok(!existsSync(join(work, REQUEST.id)));
  });
});

// What stands beside `main` in a repository, as a branch somebody made by Forgejo's API, or the ref
// Forgejo keeps of a pull request.
describe('a purge where something beside main holds what is to go', () => {
  const parts = () => {
    const folder = newFolder();
    return { work: join(folder, 'work'), shared: purgeControl(join(folder, 'purge-control')) };
  };
  const purging = (one, { work }, more = {}) => forgejoPurge({ forgejo: one.forgejo, repository: 'org/source', token: 't', work, get: one.get, sleep: async () => {}, ...more });
  const anew = (shared, request = REQUEST) => progressOf(shared, { id: request.id, request, steps: [] });
  const beside = ({ git }, ref, commit) => git('push', '--quiet', 'origin', `${commit}:${ref}`);
  const made = ({ git }) => git('log', '--format=%H', '--diff-filter=A', '--', PATH);
  const refused = (paths) => (error) => {
    assert.deepEqual([error.reason, error.paths], ['elsewhere', paths]);
    for (const path of paths) assert.ok(error.message.includes(path), error.message);
    return true;
  };

  for (const [what, ref] of [['a branch', 'refs/heads/mine'], ['a pull request', 'refs/pull/1/head'], ['a tag', 'refs/tags/v1']]) {
    test(`is refused before anything is pushed where ${what} reaches it, by its name, and made once that is taken away`, async () => {
      const one = site();
      const { shared, ...rest } = parts();
      beside(one.source, ref, made(one.source));
      const heads = [cloned(one.source.bare)('rev-parse', 'main'), cloned(one.content.bare)('rev-parse', 'main')];
      await assert.rejects(purging(one, rest)(REQUEST, anew(shared)), refused([`source ${ref}`]));
      assert.deepEqual([cloned(one.source.bare)('rev-parse', 'main'), cloned(one.content.bare)('rev-parse', 'main')], heads);
      assert.deepEqual([shared.progress(), readdirSync(rest.work)], [null, []]);
      one.source.git('push', '--quiet', 'origin', `:${ref}`);
      await purging(one, rest)(REQUEST, anew(shared));
      assert.ok(!everyPath(cloned(one.source.bare)).has(PATH));
    });
  }

  test('is refused where a branch of the content repository reaches it', async () => {
    const one = site();
    const { shared, ...rest } = parts();
    beside(one.content, 'refs/heads/kept', one.content.git('log', '--format=%H', '--diff-filter=A', '--', 'articles/the-secret.md'));
    await assert.rejects(purging(one, rest)(REQUEST, anew(shared)), refused(['content refs/heads/kept']));
  });

  test('is made beside a branch that reaches nothing of it', async () => {
    const one = site();
    const { shared, ...rest } = parts();
    beside(one.source, 'refs/heads/older', one.source.git('rev-list', '--max-parents=0', 'main'));
    await purging(one, rest)(REQUEST, anew(shared));
    assert.ok(!everyPath(cloned(one.source.bare)).has(PATH));
  });

  test('is refused of a passage a branch alone still holds, by a save of its own or one main no longer has, and the search names it', async () => {
    const one = site();
    const { shared, ...rest } = parts();
    one.source.git('checkout', '--quiet', '-b', 'mine');
    one.source.save({ files: { 'articles/mine.md': 'Ask Ebba Svensson.\n' } });
    one.source.git('push', '--quiet', 'origin', 'mine');
    const request = { id: 'p-3', passage: 'Ebba Svensson', by: REQUEST.by, at: REQUEST.at };
    await assert.rejects(purging(one, rest)(request, anew(shared, request)), refused(['source refs/heads/mine']));
    const search = (id, passage) => forgejoSearch({ forgejo: one.forgejo, repository: 'org/source', token: 't', work: join(newFolder(), 'work') })({ id, passage });
    const found = await search('s-1', 'Ebba Svensson');
    assert.deepEqual([found.counted, found.elsewhere], [{ files: 0, revisions: 0, messages: 0 }, ['source refs/heads/mine']]);
    assert.deepEqual((await search('s-2', 'nobody at all')).elsewhere, []);
  });

  test('asks Forgejo for the oldest save that held it, which any ref made meanwhile would keep', async () => {
    const one = site();
    const { shared, ...rest } = parts();
    const [first, published] = [made(one.source), one.content.git('log', '--format=%H', '--diff-filter=A', '--', 'articles/the-secret.md')];
    await purging(one, rest)(REQUEST, anew(shared));
    assert.ok(one.asked.includes(`GET /api/v1/repos/org/source/git/commits/${first}`));
    assert.ok(one.asked.includes(`GET /api/v1/repos/org/content/git/commits/${published}`));

    // Also one that held something else beside, which stays under a new identity.
    const [path, beside] = ['articles/cccccccccccc.md', 'articles/dddddddddddd.md'];
    const both = one.source.git('fetch', '--quiet', 'origin') + one.source.git('reset', '--quiet', '--hard', 'origin/main') || one.source.save({ files: { [path]: 'Goes.\n', [beside]: 'Stays.\n' } });
    one.source.save({ files: { [beside]: 'Stays, changed.\n' } });
    one.source.save({ files: { [path]: null } });
    const again = parts();
    const request = { ...REQUEST, id: 'p-4', path };
    await purging(one, again)(request, anew(again.shared, request));
    assert.ok(one.asked.includes(`GET /api/v1/repos/org/source/git/commits/${both}`));
  });

  test('is made again at a restore all the same, which names what still holds it, as nobody can take that away before the site opens', async () => {
    const one = site();
    const { shared, ...rest } = parts();
    beside(one.source, 'refs/heads/mine', made(one.source));
    one.api.held = true;
    const outcome = await purging(one, rest, { again: true })(REQUEST, anew(shared));
    assert.deepEqual(outcome.elsewhere, ['source refs/heads/mine']);
    const fresh = cloned(one.source.bare);
    assert.equal(fresh('log', '--format=%H', 'main', '--', PATH), '');
    assert.deepEqual(one.asked.filter((asked) => asked.includes('/admin/cron/')), ['git_gc_repos', 'delete_repo_archives'].map((name) => `POST /api/v1/admin/cron/${name}`), 'and no clean-up of LFS objects, as none goes');
  });

  test('leaves no clone of a purge that was given up on', () => {
    const work = newFolder();
    for (const name of ['p-1', 'p-2', 'search-s-1']) mkdirSync(join(work, name, 'source.git'), { recursive: true });
    clonesLeft(work)('p-2');
    assert.deepEqual(readdirSync(work), ['p-2']);
    clonesLeft(work)(null);
    assert.deepEqual(readdirSync(work), []);
    clonesLeft(join(work, 'none'))(null);
  });
});

describe('a purge of a document in the site\'s Forgejo', () => {
  test('has Forgejo let go of its LFS objects in both repositories, and is done only once neither holds them', async () => {
    const one = site();
    const pdf = '%PDF-1.7 the report';
    const oid = createHash('sha256').update(pdf).digest('hex');
    const pointer = `version https://git-lfs.github.com/spec/v1\noid sha256:${oid}\nsize ${pdf.length}\n`;
    const entry = 'document-library/gggggggggggg.json';
    const made = one.source.save({ files: { [entry]: json({ title: 'The report', slug: 'report', file: '/documents/report-0123456789.pdf' }), 'documents/report-0123456789.pdf': pointer } });
    one.content.save({ files: { 'documents/report.pdf': pointer, 'documents/report.json': json({ title: 'The report', type: 'pdf', size: pdf.length, pages: null, hash: oid, cover: null }), '.post-ids.json': json({ posts: { kept: { path: 'articles/kept.md' } }, documents: { gggggggggggg: { address: '/documents/report.pdf', addresses: ['/documents/report.pdf'] } } }) }, message: `Publish ${made.slice(0, 12)}` });
    const deleted = one.source.save({ files: { [entry]: null, 'documents/report-0123456789.pdf': null } });
    one.content.save({ files: {}, message: `Publish ${deleted.slice(0, 12)}` });
    one.api.lfs = { 'org/source': new Set([oid]), 'org/content': new Set([oid]) };

    const folder = newFolder();
    const shared = purgeControl(join(folder, 'purge-control'));
    const request = { ...REQUEST, path: entry, collection: 'document-library', kind: 'document' };
    const result = await forgejoPurge({ forgejo: one.forgejo, repository: 'org/source', token: 't', work: join(folder, 'work'), control: buildControl(join(folder, 'control')), get: one.get, sleep: async () => {} })(request, progressOf(shared, { id: request.id, request, steps: [] }));
    assert.deepEqual(result.sourceObjects, [{ oid, size: pdf.length }]);
    assert.deepEqual(result.contentObjects, [{ oid, size: pdf.length }]);
    assert.ok(one.asked.includes('POST /api/v1/admin/cron/gc_lfs'));
    assert.ok(one.asked.includes('POST org/source LFS') && one.asked.includes('POST org/content LFS'), 'it asks both repositories whether they hold the objects');
    assert.equal(one.asked.lastIndexOf('POST org/content LFS') > one.asked.indexOf('POST /api/v1/admin/cron/gc_lfs'), true, 'until the content repository holds them no more');
    assert.deepEqual(shared.progress().steps, ['planned', 'source', 'content', 'collected', 'archives', 'log']);
    const fresh = cloned(one.content.bare);
    assert.ok(!everyPath(fresh).has('documents/report.pdf'));
  });
});

// A passage old versions of what was published hold, and no revision of the source: what a purge
// that never reached the content repository left.
const LEFT = 'Ebba Svensson, 070-123 45 67';
const leftInContent = ({ content }) => {
  content.save({ files: { 'articles/late.md': `Ask ${LEFT}.\n` } });
  content.save({ files: { 'articles/late.md': 'Ask the office.\n' } });
};

describe('a purge of a passage that old versions of what was published alone hold', () => {
  const asked = { id: 'p-2', passage: LEFT, by: REQUEST.by, at: REQUEST.at };
  // The purge's program, as it runs until it has nothing asked of it, over the site `one`.
  const begun = (one) => {
    const folder = newFolder();
    const control = buildControl(join(folder, 'control'));
    const shared = purgeControl(join(folder, 'purge-control'));
    control.writeRecord({ at: '2026-11-26T09:00:00.000Z', outcome: 'live' });
    const made = [];
    const run = (request) => {
      shared.askPurge(request);
      const purge = forgejoPurge({ forgejo: one.forgejo, repository: 'org/source', token: 't', work: join(folder, 'work'), control, get: one.get, sleep: async () => {} });
      return purgeOnRequest({ control, purgeControl: shared, purge, made: (done) => made.push(done), sleep: async () => {}, going: () => shared.purgeRequest() !== null, warn: () => {} });
    };
    return { control, shared, made, run };
  };
  const holdsLeft = ({ content }) => everyText(cloned(content.bare)).some((text) => text.includes(LEFT));

  test('is made with nothing to change in the source, has Forgejo let go of what went, and is recorded and handed to the backups as any other', async () => {
    const one = site();
    leftInContent(one);
    const before = [cloned(one.source.bare)('rev-parse', 'main'), cloned(one.content.bare)('rev-parse', 'main')];
    const { control, shared, made, run } = begun(one);
    await run(asked);
    const { at, ...state } = shared.purgeState();
    assert.ok(at);
    assert.deepEqual(state, { id: 'p-2', state: 'done', changed: { files: 0, revisions: 0, messages: 0, published: 1 } });
    assert.equal(cloned(one.source.bare)('rev-parse', 'main'), before[0]);
    assert.ok(!holdsLeft(one));
    assert.ok(one.asked.includes(`GET /api/v1/repos/org/content/git/commits/${before[1]}`), 'the content\'s old head is asked for until it is gone');
    assert.ok(!one.asked.some((line) => line.includes('/org/source/git/commits/')), 'the source\'s, which stands, is not');
    assert.deepEqual(purgeRecord(fileAt(cloned(one.source.bare), PURGES_BRANCH, PURGES_FILE)).purges, [{ at: REQUEST.at, by: REQUEST.by }]);
    assert.deepEqual(made.map(({ done, ...rest }) => [typeof done, rest]), [['string', { id: 'p-2', at: REQUEST.at, by: REQUEST.by, request: asked }]]);
    assert.ok(control.requested(), 'a build is asked for');
    assert.equal(control.buildsHeldBy(), null, 'the builds go on');
  });

  test('is unfinished where the content is not pushed, and finished when an Admin asks', async () => {
    const one = site();
    leftInContent(one);
    const { shared, made, run } = begun(one);
    const shut = refusing(one.content);
    await run(asked);
    assert.equal(shared.purgeState().state, 'unfinished');
    assert.ok(holdsLeft(one));
    assert.deepEqual(made, []);
    shut.open();
    await run({ id: 'p-2', finish: true });
    assert.deepEqual([shared.purgeState().state, shared.purgeState().changed], ['done', { files: 0, revisions: 0, messages: 0, published: 1 }]);
    assert.ok(!holdsLeft(one));
    assert.deepEqual(made.map(({ request }) => request), [asked]);
  });
});

describe('a search for a passage in the site\'s Forgejo', () => {
  test('names the files of the content repository\'s head that hold it, beside every revision of the source that does', async () => {
    const one = site();
    const found = await forgejoSearch({ forgejo: one.forgejo, repository: 'org/source', token: 't', work: join(newFolder(), 'work') })({ id: 's-1', passage: 'Kept' });
    assert.deepEqual(found.files.map(({ path, current }) => [path, current]), [['articles/kept.md', true]]);
    assert.ok(found.published.includes('articles/kept.md'));
    const none = await forgejoSearch({ forgejo: one.forgejo, repository: 'org/source', token: 't', work: join(newFolder(), 'work') })({ id: 's-2', passage: 'The secret' });
    assert.deepEqual(none.published, [], 'the published files hold no deleted post');
  });

  test('names the files whose old versions still hold it where the source holds it nowhere, and says nothing of them where it does', async () => {
    const one = site();
    leftInContent(one);
    const search = (id, passage) => forgejoSearch({ forgejo: one.forgejo, repository: 'org/source', token: 't', work: join(newFolder(), 'work') })({ id, passage });
    const left = await search('s-5', LEFT);
    assert.deepEqual([left.counted, left.published, left.publishedBefore], [{ files: 0, revisions: 0, messages: 0 }, [], { paths: ['articles/late.md'], count: 1 }]);
    assert.deepEqual((await search('s-6', 'nobody at all')).publishedBefore, { paths: [], count: 0 });
    assert.equal((await search('s-7', 'The secret')).publishedBefore, undefined, 'its old revisions show it');
    assert.equal((await search('s-8', 'Kept')).publishedBefore, undefined);
  });

  test('finds nothing left in old versions of what was published where that has one version alone', async () => {
    const one = site();
    const at = join(one.forgejo, 'org', 'content.git');
    rmSync(at);
    const content = remote();
    content.save({ files: { 'articles/kept.md': 'Kept.\n' } });
    symlinkSync(content.bare, at);
    const found = await forgejoSearch({ forgejo: one.forgejo, repository: 'org/source', token: 't', work: join(newFolder(), 'work') })({ id: 's-9', passage: LEFT });
    assert.deepEqual(found.publishedBefore, { paths: [], count: 0 });
  });

  test('breaks where the content repository cannot be read, rather than say that nothing published holds it; and finds nothing published before the first build', async () => {
    const one = site();
    const at = join(one.forgejo, 'org', 'content.git');
    const search = (id) => forgejoSearch({ forgejo: one.forgejo, repository: 'org/source', token: 't', work: join(newFolder(), 'work') })({ id, passage: 'Kept' });
    renameSync(at, `${at}.away`);
    await assert.rejects(search('s-3'));
    symlinkSync(remote().bare, at);
    assert.deepEqual((await search('s-4')).published, []);
  });
});
