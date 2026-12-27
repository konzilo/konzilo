// A share link's build in the builder (ADR 0032): each open link the service names is built at its
// post's latest saved version, as the last public build read it, again when the post is saved, and
// removed once the link has ended; a start with new code removes every share's build; one that
// fails is tried again at the post's next save, and stops nothing else.

import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, beforeEach, describe, test } from 'node:test';

import { shareBuilds } from '../src/build/shares.js';

const ONE = 'AAAAAAAAAAAAAAAAAAAAAA';
const TWO = 'BBBBBBBBBBBBBBBBBBBBBB';
const DRAFT = 'articles/a1b2c3d4e5f6.md';
const OTHER = 'articles/b1b2c3d4e5f6.md';

describe('share links\' builds', () => {
  let root;
  let folder;
  let requests;
  let record;
  let made;
  let failing;
  let clock;
  let warned;
  let work;

  before(() => {
    root = mkdtempSync(join(tmpdir(), `konzilo-share-builds-${process.pid}-`));
  });
  after(() => rmSync(root, { recursive: true, force: true }));
  beforeEach(() => {
    const own = mkdtempSync(join(root, 'run-'));
    folder = join(own, 'share-releases');
    requests = join(own, 'control', 'shares.json');
    mkdirSync(join(own, 'control'));
    record = { posts: { [DRAFT]: { version: 'v1' }, [OTHER]: { version: 'w1' } } };
    made = [];
    failing = false;
    clock = 0;
    warned = [];
    work = [join(own, 'site', 'share-content'), join(own, 'site', 'share-dist'), join(own, 'site', 'node_modules', '.astro-share')];
  });

  const ask = (...shares) => writeFileSync(requests, JSON.stringify(shares));
  const builds = ({ code = 'code-1', documents = null } = {}) => shareBuilds({
    requests,
    folder,
    code,
    record: () => record,
    work,
    make: async ({ id, path }) => {
      made.push([id, path]);
      // What a share's build leaves where it is made: the post's text, among the rest.
      for (const one of work) {
        mkdirSync(one, { recursive: true });
        writeFileSync(join(one, 'the-draft.md'), 'The draft\'s words.');
      }
      if (failing) throw new Error(`Astro could not build ${path}, as ${path.split('/')[1].replace('.md', '')} broke`);
      const pages = join(root, `dist-${made.length}`);
      mkdirSync(join(pages, 'a-draft'), { recursive: true });
      writeFileSync(join(pages, 'a-draft', 'index.html'), `<h1>${record.posts[path].version}</h1>`);
      return { pages, headers: [['Content-Security-Policy', "default-src 'self'"]], address: '/a-draft/', ...(documents ? { documents } : {}) };
    },
    now: () => new Date(Date.UTC(2026, 10, 30, 10, 0, (clock += 1))),
    warn: (line) => warned.push(line),
  });
  const failedOf = () => (existsSync(join(folder, 'failed.json')) ? JSON.parse(readFileSync(join(folder, 'failed.json'), 'utf8')) : {});
  const builtOf = (id) => JSON.parse(readFileSync(join(folder, id, 'built.json'), 'utf8'));
  const page = (id) => readFileSync(join(folder, id, 'pages', 'a-draft', 'index.html'), 'utf8');
  const runAll = async (shares) => {
    for (let share = shares.due(); share !== null; share = shares.due()) await shares.build(share);
  };

  test('builds each open link at its post\'s version, with what the service serves it by', async () => {
    const shares = builds();
    assert.equal(shares.due(), null, 'nothing asked, nothing due');
    ask({ id: ONE, path: DRAFT }, { id: TWO, path: OTHER });
    assert.deepEqual(shares.due(), { id: ONE, path: DRAFT, version: 'v1' });
    await runAll(shares);
    assert.deepEqual(made, [[ONE, DRAFT], [TWO, OTHER]]);
    assert.deepEqual(builtOf(ONE), { path: DRAFT, version: 'v1', code: 'code-1', address: '/a-draft/', headers: [['Content-Security-Policy', "default-src 'self'"]], documents: [] });
    assert.equal(page(ONE), '<h1>v1</h1>');
    assert.equal(shares.due(), null);
  });

  test('names the documents its post names beside its pages, which the service serves with their headers', async () => {
    const documents = [{ address: '/documents/annual-report.pdf', name: 'annual-report.pdf', hash: 'a'.repeat(64) }];
    const shares = builds({ documents });
    ask({ id: ONE, path: DRAFT });
    await runAll(shares);
    assert.deepEqual(builtOf(ONE).documents, documents);
  });

  test('builds a link again once its post is saved, in place of the build before', async () => {
    const shares = builds();
    ask({ id: ONE, path: DRAFT });
    await runAll(shares);
    record = { posts: { [DRAFT]: { version: 'v2' } } };
    assert.deepEqual(shares.due(), { id: ONE, path: DRAFT, version: 'v2' });
    await runAll(shares);
    assert.equal(page(ONE), '<h1>v2</h1>');
    assert.equal(readdirSync(join(folder, 'builds')).length, 1, 'the build before is gone');
  });

  test('removes the build of a link that has ended', async () => {
    const shares = builds();
    ask({ id: ONE, path: DRAFT }, { id: TWO, path: OTHER });
    await runAll(shares);
    ask({ id: TWO, path: OTHER });
    assert.equal(shares.due(), null);
    assert.equal(existsSync(join(folder, ONE)), false);
    assert.equal(readdirSync(join(folder, 'builds')).length, 1);
  });

  test('a start with new code removes every share\'s build, which is then made again', async () => {
    ask({ id: ONE, path: DRAFT });
    await runAll(builds());
    const again = builds({ code: 'code-2' });
    // What a share's build stopped halfway left.
    for (const one of work) mkdirSync(one, { recursive: true });
    again.start();
    assert.equal(existsSync(join(folder, ONE)), false);
    assert.deepEqual(work.filter((one) => existsSync(one)), []);
    assert.deepEqual(again.due(), { id: ONE, path: DRAFT, version: 'v1' });
  });

  test('waits for a post the last public build has not read', () => {
    ask({ id: ONE, path: 'articles/f0f0f0f0f0f0.md' });
    assert.equal(builds().due(), null);
  });

  test('a build that fails stops nothing, and is tried again at its post\'s next save', async () => {
    const shares = builds();
    ask({ id: ONE, path: DRAFT });
    failing = true;
    await shares.build(shares.due());
    assert.equal(existsSync(join(folder, ONE)), false);
    assert.equal(shares.due(), null);
    assert.deepEqual(warned, ['A share link\'s build failed, and is tried again at its post\'s next save: Astro could not build the post, as the post broke'], 'the log says why, naming no post');
    assert.deepEqual(failedOf(), { [ONE]: 'v1' }, 'and says which, for the post\'s form');
    record = { posts: { [DRAFT]: { version: 'v2' } } };
    failing = false;
    await runAll(shares);
    assert.equal(page(ONE), '<h1>v2</h1>');
    assert.deepEqual(failedOf(), {});
  });

  test('a link whose build failed is no longer said to have failed once it has ended, or after a purge', async () => {
    const shares = builds();
    ask({ id: ONE, path: DRAFT }, { id: TWO, path: OTHER });
    failing = true;
    await shares.build(shares.due());
    await shares.build(shares.due());
    assert.deepEqual(failedOf(), { [ONE]: 'v1', [TWO]: 'w1' });
    ask({ id: TWO, path: OTHER });
    shares.due();
    assert.deepEqual(failedOf(), { [TWO]: 'w1' });
    shares.forget();
    assert.deepEqual(failedOf(), {});
  });

  test('what a share\'s build was made in goes once it is done, once it failed, and once a link ends', async () => {
    const shares = builds();
    ask({ id: ONE, path: DRAFT });
    await runAll(shares);
    assert.equal(page(ONE), '<h1>v1</h1>');
    assert.deepEqual(work.filter((one) => existsSync(one)), [], 'after a build that is done');
    record = { posts: { [DRAFT]: { version: 'v2' } } };
    failing = true;
    await shares.build(shares.due());
    assert.deepEqual(work.filter((one) => existsSync(one)), [], 'after one that failed');
    for (const one of work) mkdirSync(one, { recursive: true });
    ask();
    assert.equal(shares.due(), null);
    assert.deepEqual(work.filter((one) => existsSync(one)), [], 'after its link ended');
  });

  test('after a purge, every share\'s build goes, and what they were made in, and each is made anew (ADR 0078)', async () => {
    const shares = builds();
    ask({ id: ONE, path: DRAFT }, { id: TWO, path: OTHER });
    await runAll(shares);
    for (const one of work) mkdirSync(one, { recursive: true });
    shares.forget();
    assert.equal(existsSync(join(folder, ONE)), false);
    assert.equal(existsSync(join(folder, TWO)), false);
    assert.deepEqual(readdirSync(join(folder, 'builds')), [], 'no build is left to serve');
    assert.deepEqual(work.filter((one) => existsSync(one)), []);
    assert.deepEqual(shares.due(), { id: ONE, path: DRAFT, version: 'v1' }, 'though nothing was saved');
  });
});

test('the builder takes what it shares with the service from a module of their own, and loads nothing of the service', () => {
  const folder = new URL('../src/build/', import.meta.url);
  for (const file of readdirSync(folder).filter((name) => name.endsWith('.js'))) {
    assert.doesNotMatch(readFileSync(new URL(file, folder), 'utf8'), /from '\.\.\/service\//, file);
  }
});
