// A purge of a deleted post, term, image library entry or document library entry (ADR 0078), against two repositories that
// stand in for Forgejo's, the source and the content: afterwards neither, cloned anew, holds any
// revision of it, of its content files or of the rules that led to it; an image library entry's
// original goes unless another entry or a current file names it; each save after the oldest one
// rewritten has a new identity, and the record of purges carries over who pushed it; a save that
// comes while the purge runs makes it start again rather than be lost.

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { describe, test } from 'node:test';

import { purgeEntry, PurgeRefusal } from '../src/purge/entry.js';
import { PURGES_BRANCH, PURGES_FILE, purgeRecord } from '../src/purge/record.js';
import { cloned, cloneOf, everyPath, everyText, fileAt, remote } from './lib/repositories.js';

const json = (value) => `${JSON.stringify(value, null, 2)}\n`;
const pointer = (text) => `version https://git-lfs.github.com/spec/v1\noid sha256:${createHash('sha256').update(text).digest('hex')}\nsize ${text.length}\n`;
const oidOf = (text) => createHash('sha256').update(text).digest('hex');
const ADMIN = { login: 'anna', name: 'Anna Admin' };

describe('a purge of a deleted post', () => {
  const ID = 'aaaaaaaaaaaa';
  const PATH = `articles/${ID}.md`;
  const post = (title, other = []) => `---\ntitle: ${title}\nstatus: published\n${other.length > 0 ? `otherAddresses: ${JSON.stringify(other.map((address) => ({ address, answer: 301 })))}\n` : ''}---\nA story about ${title}.\n`;
  const ledger = (posts) => json({ posts, awaited: {}, terms: {}, files: {}, chosen: { legalPages: [], notFound: null } });
  const entryOf = (path, address, addresses) => ({ path, paths: [path], address, addresses, title: 'x', source: null, published: null, taken: '2026-11-01T08:00:00Z', modified: null, names: {} });
  const rules = (list) => json({ rules: list });

  // The source's history and the content repository's, with who pushed each source commit.
  const sites = () => {
    const source = remote();
    const content = remote();
    const pushers = {};
    const saved = (by, files) => {
      const commit = source.save({ files });
      pushers[commit] = by;
      return commit;
    };
    const published = (commit, files) => content.save({ files, message: `Publish ${commit.slice(0, 12)}` });
    const ebba = { login: 'ebba', name: 'Ebba Editor', at: '2026-11-01T09:00:00Z' };
    const anna = { login: 'anna', name: 'Anna Admin', at: '2026-11-01T09:05:00Z' };
    const first = saved(anna, { 'articles/kept.md': post('Kept'), 'redirects.json': rules([{ from: '/elsewhere/', to: '/kept/', status: 301 }]) });
    published(first, { '.post-ids.json': ledger({ kept: entryOf('articles/kept.md', '/kept/', ['/kept/']) }), 'articles/kept.md': 'Kept.\n', 'redirects.json': rules([{ from: '/elsewhere/', to: '/kept/', status: 301 }]) });
    const made = saved(ebba, { [PATH]: post('The secret', ['/campaign/']) });
    published(made, { '.post-ids.json': ledger({ kept: entryOf('articles/kept.md', '/kept/', ['/kept/']), [ID]: entryOf('articles/the-secret.md', '/the-secret/', ['/the-secret/']) }), 'articles/the-secret.md': 'The secret.\n' });
    const ruled = saved(anna, { 'redirects.json': json({ rules: [{ from: '/another/', to: '/kept/', status: 301 }, { from: '/elsewhere/', to: '/kept/', status: 301 }, { from: '/old-secret/', post: ID, status: 301 }, { from: '/the-secret/', status: 410 }, { from: '/to-secret/', to: '/campaign/', status: 302 }], released: [{ post: ID, address: '/older/' }, { post: 'kept', address: '/older-kept/' }] }) });
    published(ruled, { 'redirects.json': rules([{ from: '/another/', to: '/kept/', status: 301 }, { from: '/elsewhere/', to: '/kept/', status: 301 }, { from: '/the-secret/', status: 410 }]) });
    const moved = saved(ebba, { [PATH]: post('The secret moved') });
    const entry = { ...entryOf('articles/the-secret-moved.md', '/the-secret-moved/', ['/the-secret/', '/the-secret-moved/']), paths: ['articles/the-secret.md', 'articles/the-secret-moved.md'] };
    published(moved, { '.post-ids.json': ledger({ kept: entryOf('articles/kept.md', '/kept/', ['/kept/']), [ID]: entry }), 'articles/the-secret.md': null, 'articles/the-secret-moved.md': 'The secret moved.\n' });
    const changed = saved(ebba, { 'articles/kept.md': post('Kept, changed') });
    published(changed, { 'articles/kept.md': 'Kept, changed.\n' });
    const deleted = saved(ebba, { [PATH]: null });
    published(deleted, { '.post-ids.json': ledger({ kept: entryOf('articles/kept.md', '/kept/', ['/kept/']), [ID]: { ...entry, path: null } }), 'articles/the-secret-moved.md': null });
    return { source, content, pushers, commits: { first, made, ruled, moved, changed, deleted } };
  };

  test('takes it from every revision of both repositories, with its rules, and carries over who pushed each save', async () => {
    const { source, content, pushers, commits } = sites();
    const noted = [];
    const result = await purgeEntry({
      source: cloneOf(source.bare),
      content: cloneOf(content.bare),
      entry: { path: PATH, kind: 'post', collection: 'articles' },
      by: ADMIN,
      at: '2026-11-26T10:00:00Z',
      pushedBy: async (shas) => Object.fromEntries(shas.map((sha) => [sha, pushers[sha] ?? null])),
      noted: async (step, more) => noted.push([step, more]),
    });

    assert.deepEqual([...result.addresses].sort(), ['/campaign', '/the-secret', '/the-secret-moved'], 'the addresses it had, which the counts of addresses not found forget');

    const fresh = cloned(source.bare);
    assert.ok(!everyPath(fresh).has(PATH), 'no source commit holds it');
    assert.ok(everyText(fresh).every((text) => !/secret|campaign/i.test(text)), 'no file of any commit names it, nor any of its addresses');
    for (const commit of fresh('rev-list', 'main').split('\n')) {
      const redirects = fileAt(fresh, commit, 'redirects.json');
      assert.doesNotMatch(redirects ?? '', /secret|campaign/, 'no rule from or to its addresses, nor to it');
    }
    assert.deepEqual(JSON.parse(fileAt(fresh, 'main', 'redirects.json')).rules.map(({ from }) => from), ['/another/', '/elsewhere/'], 'the other rules stay');
    assert.deepEqual(JSON.parse(fileAt(fresh, 'main', 'redirects.json')).released, [{ post: 'kept', address: '/older-kept/' }], 'its removed old addresses go, and the others stay');
    assert.equal(fileAt(fresh, 'main', 'articles/kept.md'), post('Kept, changed').trim());

    const freshContent = cloned(content.bare);
    assert.ok(!everyPath(freshContent).has('articles/the-secret.md'));
    assert.ok(!everyPath(freshContent).has('articles/the-secret-moved.md'));
    for (const commit of freshContent('rev-list', 'main').split('\n')) {
      assert.doesNotMatch(fileAt(freshContent, commit, '.post-ids.json') ?? '', new RegExp(ID));
      assert.doesNotMatch(fileAt(freshContent, commit, 'redirects.json') ?? '', /secret/);
    }

    // Each save before the oldest one rewritten keeps its identity; the content repository's
    // commits name the source commit they publish by its new one.
    const now = fresh('rev-list', '--reverse', 'main').split('\n');
    assert.equal(now[0], commits.first);
    assert.equal(now.length, 3, 'the first save, the rules and the change of the kept post');
    assert.equal(result.source.renamed.get(commits.deleted), now[2]);
    const published = freshContent('log', '--format=%s', 'main').split('\n');
    for (const line of published) {
      const [, prefix] = /^Publish ([0-9a-f]{12})$/.exec(line);
      assert.ok(now.some((commit) => commit.startsWith(prefix)), `${line} names a commit of the source`);
    }

    // Who pushed each save is carried over to its new identity, and the purge is noted, who and
    // when, with nothing of what.
    const record = purgeRecord(fileAt(fresh, PURGES_BRANCH, PURGES_FILE));
    assert.deepEqual(record.purges, [{ at: '2026-11-26T10:00:00Z', by: ADMIN }]);
    assert.deepEqual(record.pushes[now[1]], pushers[commits.ruled]);
    assert.deepEqual(record.pushes[now[2]], pushers[commits.changed]);
    assert.equal(Object.hasOwn(record.pushes, now[0]), false, 'a save that kept its identity keeps it in the feed');
    assert.doesNotMatch(fileAt(fresh, PURGES_BRANCH, PURGES_FILE), new RegExp(ID));

    // What it plans names each save whose identity changed by its new one, and each that went, so
    // that the service carries over what it kept of each (ADR 0074).
    const [, planned] = noted.find(([step]) => step === 'planned');
    assert.deepEqual(planned.renamed, { [commits.made]: null, [commits.ruled]: now[1], [commits.moved]: null, [commits.changed]: now[2], [commits.deleted]: null });
  });

  test('refuses an entry that is not deleted, and one the history no longer holds', async () => {
    const { source, content } = sites();
    const run = (path) => purgeEntry({
      source: cloneOf(source.bare),
      content: cloneOf(content.bare),
      entry: { path, kind: 'post', collection: 'articles' },
      by: ADMIN,
      at: '2026-11-26T10:00:00Z',
      pushedBy: async () => ({}),
    });
    await assert.rejects(run('articles/kept.md'), (error) => error instanceof PurgeRefusal && error.reason === 'not-deleted');
    await assert.rejects(run('articles/never.md'), (error) => error instanceof PurgeRefusal && error.reason === 'not-found');
  });

  test('starts again where a save came while it ran, and loses nothing of that save', async () => {
    const { source, content, pushers } = sites();
    let late = null;
    await purgeEntry({
      source: cloneOf(source.bare),
      content: cloneOf(content.bare),
      entry: { path: PATH, kind: 'post', collection: 'articles' },
      by: ADMIN,
      at: '2026-11-26T10:00:00Z',
      pushedBy: async (shas) => {
        if (late === null) {
          late = source.save({ files: { 'articles/late.md': post('Late') } });
          pushers[late] = { login: 'ebba', name: 'Ebba Editor', at: '2026-11-26T10:00:01Z' };
        }
        return Object.fromEntries(shas.map((sha) => [sha, pushers[sha] ?? null]));
      },
    });
    const fresh = cloned(source.bare);
    assert.equal(fileAt(fresh, 'main', 'articles/late.md'), post('Late').trim());
    assert.ok(!everyPath(fresh).has(PATH));
    const record = purgeRecord(fileAt(fresh, PURGES_BRANCH, PURGES_FILE));
    assert.deepEqual(record.pushes[fresh('rev-parse', 'main')], pushers[late]);
  });
});

describe('a purge of a deleted image library entry', () => {
  const ENTRY = 'image-library/eeeeeeeeeeee.json';
  test('takes its original, and the masters made of it, unless another entry or a current file names it', async () => {
    const source = remote();
    const content = remote();
    const own = 'the meadow';
    const kept = 'a current post names it';
    const shared = 'another entry names it';
    const first = source.save({ files: {
      [ENTRY]: json({ src: '/media/meadow.jpg', alt: 'A meadow' }),
      'media/meadow.jpg': pointer(own),
      'media/named.jpg': pointer(kept),
      'media/shared.jpg': pointer(shared),
      'image-library/ffffffffffff.json': json({ src: '/media/shared.jpg', alt: 'Shared' }),
      'articles/kept.md': '---\ntitle: Kept\n---\n![A picture](/media/named.jpg)\n',
    } });
    content.save({ files: { [`media/meadow-${oidOf(own).slice(0, 10)}.webp`]: 'master of the meadow', [`media/kept-${oidOf(kept).slice(0, 10)}.webp`]: 'master named' }, message: `Publish ${first.slice(0, 12)}` });
    const second = source.save({ files: { [ENTRY]: json({ src: '/media/named.jpg', alt: 'Named' }) } });
    const third = source.save({ files: { [ENTRY]: json({ src: '/media/shared.jpg', alt: 'Shared' }) } });
    const fourth = source.save({ files: { [ENTRY]: null, 'media/meadow.jpg': null, 'image-library/ffffffffffff.json': null } });
    for (const commit of [second, third, fourth]) content.save({ files: {}, message: `Publish ${commit.slice(0, 12)}` });

    const result = await purgeEntry({
      source: cloneOf(source.bare),
      content: cloneOf(content.bare),
      entry: { path: ENTRY, kind: 'image', collection: 'image-library' },
      by: ADMIN,
      at: '2026-11-26T10:00:00Z',
      pushedBy: async () => ({}),
    });
    const fresh = cloned(source.bare);
    const paths = everyPath(fresh);
    assert.ok(!paths.has(ENTRY));
    assert.ok(!paths.has('media/meadow.jpg'), 'its own original goes');
    assert.ok(paths.has('media/named.jpg'), 'a current file names it');
    assert.ok(paths.has('media/shared.jpg'), 'another entry names it, deleted or not');
    assert.deepEqual(result.sourceObjects, [{ oid: oidOf(own), size: own.length }]);
    const freshContent = cloned(content.bare);
    assert.ok(![...everyPath(freshContent)].some((path) => path.startsWith('media/meadow-')), 'the masters made of it go');
    assert.ok(everyPath(freshContent).has(`media/kept-${oidOf(kept).slice(0, 10)}.webp`));
  });
});

describe('a purge of a deleted document library entry', () => {
  const ENTRY = 'document-library/gggggggggggg.json';
  const ID = 'gggggggggggg';
  // Each entry the ledger knows, by the hash of its file last accepted and the source that wrote it.
  const entries = { [ID]: { source: 'a'.repeat(64), fromSource: 'exchange' }, kkkkkkkkkkkk: { source: 'b'.repeat(64) } };
  const ledger = (documents, posts = {}) => json({ posts, awaited: {}, terms: {}, files: {}, chosen: { legalPages: [], notFound: null }, documents, entries });
  const facts = (title, bytes, cover) => json({ title, type: 'pdf', size: bytes.length, pages: 2, hash: oidOf(bytes), cover: { src: `../media/${cover}`, alt: '' } });

  test('takes it, every PDF it named, its covers and its published files from both histories, while a post names it, and leaves its addresses answering that it is gone', async () => {
    const source = remote();
    const content = remote();
    const first = '%PDF-1.7 the report, with a mistake';
    const corrected = '%PDF-1.7 the report, corrected';
    const another = '%PDF-1.7 another report that took the slug';
    const firstCover = 'the first page, drawn';
    const correctedCover = 'the corrected first page, drawn';
    const shared = 'a cover from the image library';
    const firstMaster = `media/report-cover-${oidOf(firstCover).slice(0, 10)}.webp`;
    const correctedMaster = `media/report-cover-${oidOf(correctedCover).slice(0, 10)}.webp`;
    const post = '---\ntitle: The press release\nstatus: published\nreport: gggggggggggg\n---\nRead the report.\n';

    // The entry, and another, whose file has the same bytes under another name, and whose cover the
    // image library names; a post that names the entry; a rule of the site's from its address.
    const made = source.save({ files: {
      [ENTRY]: json({ title: 'The annual report', slug: 'report', file: '/documents/report-aaaaaaaaaa.pdf', pages: 2, cover: { src: '/media/report-cover-1.webp', alt: '' } }),
      'documents/report-aaaaaaaaaa.pdf': pointer(first),
      'media/report-cover-1.webp': pointer(firstCover),
      'document-library/kkkkkkkkkkkk.json': json({ title: 'Kept', slug: 'kept', file: '/documents/copy-aaaaaaaaaa.pdf', cover: { src: '/media/shared.webp', alt: '', own: true } }),
      'documents/copy-aaaaaaaaaa.pdf': pointer(first),
      'image-library/iiiiiiiiiiii.json': json({ src: '/media/shared.webp', alt: 'Shared' }),
      'media/shared.webp': pointer(shared),
      'reports/pppppppppppp.md': post,
      'redirects.json': json({ rules: [{ from: '/documents/annual-report.pdf', to: '/reports/', status: 301 }, { from: '/elsewhere/', to: '/reports/', status: 301 }] }),
    } });
    content.save({ files: {
      '.post-ids.json': ledger({ [ID]: { address: '/documents/report.pdf', addresses: ['/documents/report.pdf'] }, kkkkkkkkkkkk: { address: '/documents/kept.pdf', addresses: ['/documents/kept.pdf'] } }),
      'documents/report.pdf': pointer(first),
      'documents/report.json': facts('The annual report', first, `report-cover-${oidOf(firstCover).slice(0, 10)}.webp`),
      [firstMaster]: 'master of the first cover',
      'documents/kept.pdf': pointer(first),
      'documents/kept.json': facts('Kept', first, 'shared.webp'),
      'reports/the-press-release.md': '---\ntitle: The press release\nreport: /documents/report.pdf\n---\n',
      'redirects.json': json({ rules: [{ from: '/elsewhere/', to: '/reports/', status: 301 }] }),
    }, message: `Publish ${made.slice(0, 12)}` });

    // A corrected file, with a new cover and a new slug; the earlier original stays below
    // `documents/`, named by no entry.
    const correct = source.save({ files: {
      [ENTRY]: json({ title: 'The annual report', slug: 'annual-report', file: '/documents/report-bbbbbbbbbb.pdf', pages: 3, cover: { src: '/media/report-cover-2.webp', alt: '' } }),
      'documents/report-bbbbbbbbbb.pdf': pointer(corrected),
      'media/report-cover-2.webp': pointer(correctedCover),
    } });
    content.save({ files: {
      '.post-ids.json': ledger({ [ID]: { address: '/documents/annual-report.pdf', addresses: ['/documents/report.pdf', '/documents/annual-report.pdf'] }, kkkkkkkkkkkk: { address: '/documents/kept.pdf', addresses: ['/documents/kept.pdf'] } }),
      'documents/report.pdf': null,
      'documents/report.json': null,
      [firstMaster]: null,
      'documents/annual-report.pdf': pointer(corrected),
      'documents/annual-report.json': facts('The annual report', corrected, `report-cover-${oidOf(correctedCover).slice(0, 10)}.webp`),
      [correctedMaster]: 'master of the corrected cover',
      'reports/the-press-release.md': '---\ntitle: The press release\nreport: /documents/annual-report.pdf\n---\n',
      'redirects.json': json({ rules: [{ from: '/documents/report.pdf', to: '/documents/annual-report.pdf', status: 301 }, { from: '/elsewhere/', to: '/reports/', status: 301 }] }),
    }, message: `Publish ${correct.slice(0, 12)}` });

    // Deleted with its PDF and its cover, while the post still names it; then another entry takes
    // its first slug.
    const deleted = source.save({ files: { [ENTRY]: null, 'documents/report-bbbbbbbbbb.pdf': null, 'media/report-cover-2.webp': null } });
    content.save({ files: {}, message: `Publish ${deleted.slice(0, 12)}` });
    const other = source.save({ files: { 'document-library/zzzzzzzzzzzz.json': json({ title: 'Another', slug: 'report', file: '/documents/another-cccccccccc.pdf' }), 'documents/another-cccccccccc.pdf': pointer(another) } });
    content.save({ files: {
      '.post-ids.json': ledger({ [ID]: { address: '/documents/annual-report.pdf', addresses: ['/documents/annual-report.pdf'] }, kkkkkkkkkkkk: { address: '/documents/kept.pdf', addresses: ['/documents/kept.pdf'] }, zzzzzzzzzzzz: { address: '/documents/report.pdf', addresses: ['/documents/report.pdf'] } }),
      'documents/report.pdf': pointer(another),
      'documents/report.json': json({ title: 'Another', type: 'pdf', size: another.length, pages: null, hash: oidOf(another), cover: null }),
      'redirects.json': json({ rules: [{ from: '/elsewhere/', to: '/reports/', status: 301 }] }),
    }, message: `Publish ${other.slice(0, 12)}` });

    const result = await purgeEntry({
      source: cloneOf(source.bare),
      content: cloneOf(content.bare),
      entry: { path: ENTRY, kind: 'document', collection: 'document-library' },
      by: ADMIN,
      at: '2026-11-30T10:00:00Z',
      pushedBy: async () => ({}),
    });

    const fresh = cloned(source.bare);
    const paths = everyPath(fresh);
    for (const path of [ENTRY, 'documents/report-aaaaaaaaaa.pdf', 'documents/report-bbbbbbbbbb.pdf', 'media/report-cover-1.webp', 'media/report-cover-2.webp']) assert.ok(!paths.has(path), `no source commit holds ${path}`);
    for (const path of ['documents/copy-aaaaaaaaaa.pdf', 'media/shared.webp', 'document-library/kkkkkkkkkkkk.json', 'documents/another-cccccccccc.pdf']) assert.ok(paths.has(path), `${path} stays`);
    assert.equal(fileAt(fresh, 'main', 'reports/pppppppppppp.md'), post.trim(), 'the post that names it stays as it is');
    assert.deepEqual(JSON.parse(fileAt(fresh, 'main', 'redirects.json')).rules, [{ from: '/elsewhere/', to: '/reports/', status: 301 }], 'a rule of the site\'s from its address goes');

    // Its LFS objects, those no commit of the source names now, and those of the content
    // repository: not the first file, whose bytes another original holds in both.
    const byOid = (list) => [...list].sort((a, b) => (a.oid < b.oid ? -1 : 1));
    assert.deepEqual(byOid(result.sourceObjects), byOid([corrected, firstCover, correctedCover].map((text) => ({ oid: oidOf(text), size: text.length }))));
    assert.deepEqual(result.contentObjects, [{ oid: oidOf(corrected), size: corrected.length }]);

    const freshContent = cloned(content.bare);
    const contentPaths = everyPath(freshContent);
    for (const path of ['documents/annual-report.pdf', 'documents/annual-report.json', firstMaster, correctedMaster]) assert.ok(!contentPaths.has(path), `no content commit holds ${path}`);
    assert.ok(everyText(freshContent).every((text) => !text.includes(oidOf(corrected)) && !/annual report/i.test(text)), 'no content file of any commit holds its corrected file or its facts');
    assert.equal(fileAt(freshContent, 'main', 'documents/report.pdf'), pointer(another).trim(), 'another document that took its slug after it stays');
    assert.ok(fileAt(freshContent, 'main', 'documents/kept.pdf'));

    // Its addresses answer that it is gone: the ledger keeps where it was live, live nowhere now,
    // and a rule that led to it answers so.
    for (const commit of freshContent('rev-list', 'main').split('\n')) {
      const read = JSON.parse(fileAt(freshContent, commit, '.post-ids.json'));
      assert.equal(read.documents[ID].address, null, 'it is live nowhere');
      assert.deepEqual(read.entries, { kkkkkkkkkkkk: entries.kkkkkkkkkkkk }, 'and the ledger knows no entry of its own');
    }
    assert.deepEqual(JSON.parse(fileAt(freshContent, 'main', '.post-ids.json')).documents[ID], { address: null, addresses: ['/documents/annual-report.pdf'] });
    const redirects = freshContent('log', '--format=%H', 'main').split('\n').map((commit) => fileAt(freshContent, commit, 'redirects.json'));
    assert.ok(redirects.every((text) => !text?.includes('/documents/annual-report.pdf')), 'no rule leads to it');
    assert.ok(result.addresses.includes('/documents/annual-report.pdf'));
    assert.ok(!result.addresses.includes('/documents/report.pdf'), 'the address it gave up to the document published there later is that one\'s');
  });

  test('drops rules and counts only at the addresses it was live at, never at a slug it had and never published at, which another document holds', async () => {
    const source = remote();
    const content = remote();
    const rules = (list) => json({ rules: list });
    const pdf = '%PDF-1.7 the quarter';
    const other = '%PDF-1.7 the other quarter';
    const toOther = { from: '/the-quarter/', to: '/documents/q3.pdf', status: 301 };

    // Live at `first`, then at `moved`, by an automatic rule from the first; in between it had the
    // slug `q3` in a save no build published, which another document holds now, with an Admin's
    // rule leading to it.
    const made = source.save({ files: { [ENTRY]: json({ title: 'Quarter', slug: 'first', file: '/documents/q-aaaaaaaaaa.pdf' }), 'documents/q-aaaaaaaaaa.pdf': pointer(pdf) } });
    content.save({ files: { '.post-ids.json': ledger({ [ID]: { address: '/documents/first.pdf', addresses: ['/documents/first.pdf'] } }), 'documents/first.pdf': pointer(pdf) }, message: `Publish ${made.slice(0, 12)}` });
    source.save({ files: { [ENTRY]: json({ title: 'Quarter', slug: 'q3', file: '/documents/q-aaaaaaaaaa.pdf' }) } });
    const moved = source.save({ files: { [ENTRY]: json({ title: 'Quarter', slug: 'moved', file: '/documents/q-aaaaaaaaaa.pdf' }) } });
    content.save({ files: {
      '.post-ids.json': ledger({ [ID]: { address: '/documents/moved.pdf', addresses: ['/documents/first.pdf', '/documents/moved.pdf'] } }),
      'documents/first.pdf': null,
      'documents/moved.pdf': pointer(pdf),
      'redirects.json': rules([{ from: '/documents/first.pdf', to: '/documents/moved.pdf', status: 301 }]),
    }, message: `Publish ${moved.slice(0, 12)}` });
    const deleted = source.save({ files: { [ENTRY]: null, 'documents/q-aaaaaaaaaa.pdf': null } });
    content.save({ files: { 'redirects.json': rules([{ from: '/documents/first.pdf', to: '/documents/moved.pdf', status: 301 }]) }, message: `Publish ${deleted.slice(0, 12)}` });
    const taken = source.save({ files: {
      'document-library/qqqqqqqqqqqq.json': json({ title: 'Q3', slug: 'q3', file: '/documents/o-bbbbbbbbbb.pdf' }),
      'documents/o-bbbbbbbbbb.pdf': pointer(other),
      'redirects.json': rules([toOther]),
    } });
    content.save({ files: {
      '.post-ids.json': ledger({ [ID]: { address: '/documents/moved.pdf', addresses: ['/documents/first.pdf', '/documents/moved.pdf'] }, qqqqqqqqqqqq: { address: '/documents/q3.pdf', addresses: ['/documents/q3.pdf'] } }),
      'documents/q3.pdf': pointer(other),
      'redirects.json': rules([{ from: '/documents/first.pdf', to: '/documents/moved.pdf', status: 301 }, toOther]),
    }, message: `Publish ${taken.slice(0, 12)}` });

    const result = await purgeEntry({
      source: cloneOf(source.bare),
      content: cloneOf(content.bare),
      entry: { path: ENTRY, kind: 'document', collection: 'document-library' },
      by: ADMIN,
      at: '2026-11-30T10:00:00Z',
      pushedBy: async () => ({}),
    });

    assert.deepEqual([...result.addresses].sort(), ['/documents/first.pdf', '/documents/moved.pdf'], 'the counts forget where it was live, and nothing of q3');
    const fresh = cloned(source.bare);
    assert.deepEqual(JSON.parse(fileAt(fresh, 'main', 'redirects.json')).rules, [toOther], 'the Admin\'s rule to the other document stays in the source');
    const freshContent = cloned(content.bare);
    assert.deepEqual(JSON.parse(fileAt(freshContent, 'main', 'redirects.json')).rules, [{ from: '/documents/first.pdf', status: 410 }, toOther], 'the rule from its first address answers that it is gone, and the rule to the other document stays');
    assert.equal(fileAt(freshContent, 'main', 'documents/q3.pdf'), pointer(other).trim());
  });
});

describe('a purge of a deleted term', () => {
  const TERM = 'topics/dddddddddddd.json';
  test('takes its file and its page\'s file, but not another term\'s that took its slug after it', async () => {
    const source = remote();
    const content = remote();
    const ledger = (terms) => json({ posts: {}, awaited: {}, terms, files: {}, chosen: { legalPages: [], notFound: null } });
    const made = source.save({ files: { [TERM]: json({ name: 'Meadows', description: 'A secret meadow.' }) } });
    content.save({ files: { 'topics/meadows.json': json({ name: 'Meadows', description: 'A secret meadow.' }), '.post-ids.json': ledger({ dddddddddddd: { address: '/topics/meadows/', addresses: ['/topics/meadows/'] } }) }, message: `Publish ${made.slice(0, 12)}` });
    const deleted = source.save({ files: { [TERM]: null } });
    content.save({ files: { 'topics/meadows.json': null }, message: `Publish ${deleted.slice(0, 12)}` });
    const other = source.save({ files: { 'topics/ffffffffffff.json': json({ name: 'Meadows', description: 'Another.' }) } });
    content.save({ files: { 'topics/meadows.json': json({ name: 'Meadows', description: 'Another.' }), '.post-ids.json': ledger({ dddddddddddd: { address: '/topics/meadows/', addresses: ['/topics/meadows/'] }, ffffffffffff: { address: '/topics/meadows/', addresses: ['/topics/meadows/'] } }) }, message: `Publish ${other.slice(0, 12)}` });

    await purgeEntry({
      source: cloneOf(source.bare),
      content: cloneOf(content.bare),
      entry: { path: TERM, kind: 'term', collection: 'topics' },
      by: ADMIN,
      at: '2026-11-26T10:00:00Z',
      pushedBy: async () => ({}),
    });
    const fresh = cloned(source.bare);
    assert.ok(!everyPath(fresh).has(TERM));
    const freshContent = cloned(content.bare);
    assert.ok(everyText(freshContent).every((text) => !/secret|dddddddddddd/.test(text)), 'no content file names it');
    assert.equal(fileAt(freshContent, 'main', 'topics/meadows.json'), json({ name: 'Meadows', description: 'Another.' }).trim());
  });
});

describe('a purge of a deleted post on a site in several languages', () => {
  const rules = (list) => json({ rules: list });
  const post = (title) => `---\ntitle: ${title}\n---\nText.\n`;
  // The post `aaaaaaaaaaaa` in English and Swedish, with a rule to each translation by its key, and
  // one by its bare ID, which leads to the first translation there is; the English one deleted,
  // and the Swedish one too where `both`.
  const purgedRules = async ({ both }) => {
    const source = remote();
    const content = remote();
    source.save({ files: { 'articles/en/aaaaaaaaaaaa.md': post('Secret'), 'articles/sv/aaaaaaaaaaaa.md': post('Hemlig') } });
    source.save({ files: { 'redirects.json': rules([{ from: '/one/', post: 'en/aaaaaaaaaaaa', status: 301 }, { from: '/two/', post: 'aaaaaaaaaaaa', status: 301 }, { from: '/three/', post: 'sv/aaaaaaaaaaaa', status: 301 }]) } });
    source.save({ files: { 'articles/en/aaaaaaaaaaaa.md': null, ...(both ? { 'articles/sv/aaaaaaaaaaaa.md': null } : {}) } });
    await purgeEntry({
      source: cloneOf(source.bare),
      content: cloneOf(content.bare),
      entry: { path: 'articles/en/aaaaaaaaaaaa.md', kind: 'post', collection: 'articles' },
      by: ADMIN,
      at: '2026-11-26T10:00:00Z',
      pushedBy: async () => ({}),
    });
    return JSON.parse(fileAt(cloned(source.bare), 'main', 'redirects.json')).rules.map(({ from }) => from);
  };

  test('takes the rule to the translation purged, and keeps the one by its bare ID while another translation stands', async () => {
    assert.deepEqual(await purgedRules({ both: false }), ['/two/', '/three/']);
  });

  test('takes the rule by its bare ID once no translation stands', async () => {
    assert.deepEqual(await purgedRules({ both: true }), ['/three/']);
  });
});
