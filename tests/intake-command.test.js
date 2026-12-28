// konzilo-intake, the command: it reads a checkout, and writes the content folder.

import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, truncateSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { sourcePost } from './lib/intake.js';
import { checkoutHistory } from '../src/intake/checkout-history.js';
import { sharp } from './lib/images.js';

const core = fileURLToPath(new URL('../', import.meta.url));
const command = join(core, 'bin/konzilo-intake.js');
const description = {
  language: 'en_GB',
  images: { smallestWidth: 10, displayWidth: 10 },
  taxonomies: { tag: { label: 'Tag', plural: 'Tags', collection: 'tags' } },
  types: { story: { label: 'Article', plural: 'Articles', collection: 'articles', address: '/{slug}/', elements: ['paragraph', 'image'], fields: { tags: { taxonomy: 'tag' }, image: {} } } },
  menus: { main: { label: 'Main' } },
};
const post = (slug, fields = {}, body = 'Text.') => sourcePost({ title: slug, slug, status: 'published', ...fields }, body);

describe('konzilo-intake', () => {
  let folder;
  let count = 0;

  before(() => {
    folder = mkdtempSync(join(tmpdir(), `konzilo-intake-${process.pid}-`));
  });
  after(() => rmSync(folder, { recursive: true, force: true }));

  const put = (root, files) => {
    for (const [path, contents] of Object.entries(files)) {
      mkdirSync(dirname(join(root, path)), { recursive: true });
      writeFileSync(join(root, path), contents);
    }
  };

  // A new site: its description, an empty content folder and a checkout of these files.
  const newSite = (files = {}) => {
    const root = join(folder, `site-${(count += 1)}`);
    const site = { root, checkout: join(root, 'source'), content: join(root, 'content') };
    mkdirSync(site.content, { recursive: true });
    mkdirSync(site.checkout, { recursive: true });
    writeFileSync(join(root, 'site-description.json'), JSON.stringify(description));
    put(site.checkout, files);
    return site;
  };

  const intake = ({ root, checkout, env: given = {} }, ...args) => {
    const env = { ...process.env };
    delete env.KONZILO_CONTENT;
    delete env.KONZILO_ADMIN_ORIGIN;
    delete env.KONZILO_ORIGIN;
    Object.assign(env, given);
    const roles = args.includes('--admins') ? ['--pushers', join(root, 'pushers.json'), '--reviewers', join(root, 'reviewers.json')] : args.includes('--bare') ? [] : ['--no-roles'];
    const result = spawnSync(process.execPath, [command, checkout, ...roles, ...args.filter((arg) => arg !== '--bare')], { cwd: root, env, encoding: 'utf8' });
    return { ...result, report: result.status === 0 || result.status === 3 ? JSON.parse(result.stdout) : null };
  };

  const listing = (root) => (existsSync(root) ? readdirSync(root, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile()).map((entry) => relative(root, join(entry.parentPath, entry.name))).sort() : []);

  test('writes the content folder, and reports what it did', async () => {
    const photo = await sharp({ create: { width: 40, height: 30, channels: 3, background: '#a33' } }).jpeg().toBuffer();
    const site = newSite({
      'articles/aaaaaaaaaaaa.md': post('first', { tags: ['tagtagtagtag'], image: { src: '/media/photo.jpg', alt: 'A photo' } }),
      'tags/tagtagtagtag.json': '{"name":"A tag"}',
      'media/photo.jpg': photo,
    });
    const { status, stderr, report } = intake(site);
    assert.equal(status, 0, stderr);
    assert.deepEqual(report.refusals, []);
    const files = listing(site.content);
    assert.ok(files.includes('articles/first.md'));
    assert.ok(files.includes('tags/a-tag.json'));
    assert.ok(files.includes('settings.json') && files.includes('consent.json') && files.includes('redirects.json') && files.includes('menus/main.json') && files.includes('.post-ids.json'));
    const master = files.find((path) => path.startsWith('media/'));
    assert.match(master, /^media\/photo-[0-9a-f]{10}\.webp$/);
    assert.equal((await sharp(readFileSync(join(site.content, master))).metadata()).format, 'webp');
    assert.deepEqual(report.written.sort(), files);
  });

  test('puts a master right that is not whole, as where the server lost its power', async () => {
    const photo = await sharp({ create: { width: 40, height: 30, channels: 3, background: '#a33' } }).jpeg().toBuffer();
    const site = newSite({ 'articles/aaaaaaaaaaaa.md': post('first', { image: { src: '/media/photo.jpg', alt: 'A photo' } }), 'media/photo.jpg': photo });
    intake(site);
    const master = listing(site.content).find((path) => path.startsWith('media/'));
    const whole = readFileSync(join(site.content, master));
    put(site.content, { [master]: '' });
    assert.deepEqual(intake(site).report.written, [master]);
    assert.deepEqual(readFileSync(join(site.content, master)), whole);
  });

  // One file must never keep the rest of the site from being published.
  test('refuses the post alone whose image\'s file was cut short, and one known to take too much, and publishes the others', async () => {
    const image = (background) => sharp({ create: { width: 400, height: 300, channels: 3, background } }).jpeg().toBuffer();
    const [whole, cut, heavy] = await Promise.all(['#a33', '#3a3', '#33a'].map(image));
    const withImage = (slug, name) => post(slug, { image: { src: `/media/${name}`, alt: 'A photo' } });
    const site = newSite({
      'articles/aaaaaaaaaaaa.md': withImage('first', 'whole.jpg'),
      'articles/bbbbbbbbbbbb.md': withImage('second', 'cut.jpg'),
      'articles/cccccccccccc.md': withImage('third', 'heavy.jpg'),
      'media/whole.jpg': whole,
      'media/cut.jpg': cut.subarray(0, cut.length - 400),
      'media/heavy.jpg': heavy,
    });
    const known = join(site.root, 'heavy.json');
    const { version } = JSON.parse(readFileSync(join(core, 'package.json'), 'utf8'));
    writeFileSync(known, JSON.stringify({ release: version, originals: { [createHash('sha256').update(heavy).digest('hex')]: { name: 'refusal.image-heavy', values: {} } } }));
    const { status, stderr, report } = intake(site, '--heavy', known);
    assert.equal(status, 0, stderr);
    assert.deepEqual(report.refusals.map(({ file, name, values }) => [file, values?.why?.name ?? name]).sort(), [['articles/bbbbbbbbbbbb.md', 'refusal.image-broken'], ['articles/cccccccccccc.md', 'refusal.image-heavy']]);
    assert.deepEqual(listing(join(site.content, 'articles')), ['first.md']);
    assert.equal(listing(join(site.content, 'media')).length, 1);
  });

  // The host the site is built for serves its own pages, which no service an Admin declares may
  // name, as the Services form refuses it at Save.
  test('refuses a service that names the host the site is built for, as KONZILO_ORIGIN names it', () => {
    const service = { id: 'pixel', name: 'Pixel', category: 'marketing', provider: { name: 'P Inc', country: 'IE', privacyPolicy: 'https://p.example.com/privacy' }, purpose: 'Counts visits.', hosts: { images: ['https://www.example.com'] } };
    const files = { 'articles/aaaaaaaaaaaa.md': post('first'), 'services.json': JSON.stringify({ services: [service] }) };
    const refused = intake({ ...newSite(files), env: { KONZILO_ORIGIN: 'https://www.example.com' } }).report.refusals;
    assert.deepEqual(refused.map(({ file, setting, name }) => ({ file, setting, name })), [{ file: 'services.json', setting: 'pixel.hosts.images.1', name: 'refusal.service-host-site' }]);
    assert.deepEqual(intake({ ...newSite(files), env: { KONZILO_ORIGIN: 'https://news.example.org' } }).report.refusals, []);
  });

  // A share link's build (ADR 0032): the one post it shares, as saved, whatever its moment.
  test('--share writes the post it names now, beside what is published, and no other draft', () => {
    const site = newSite({
      'articles/aaaaaaaaaaaa.md': post('first'),
      'articles/bbbbbbbbbbbb.md': post('shared', { status: 'scheduled', date: '2099-01-01T08:00:00Z' }),
      'articles/cccccccccccc.md': post('other', { status: 'draft' }),
    });
    const { status, stderr, report } = intake(site, '--share', 'articles/bbbbbbbbbbbb.md');
    assert.equal(status, 0, stderr);
    assert.deepEqual(listing(join(site.content, 'articles')), ['first.md', 'shared.md']);
    assert.equal(report.posts.find(({ file }) => file === 'articles/bbbbbbbbbbbb.md').address, '/shared/');
  });

  test('--foresee writes nothing, and reports what would refuse each waiting post at its moment', () => {
    const site = newSite({
      'articles/aaaaaaaaaaaa.md': post('first'),
      'articles/bbbbbbbbbbbb.md': post('later', { status: 'scheduled', date: '2099-01-01T08:00:00Z', title: '<b>Later</b>' }),
    });
    assert.equal(intake(site, '--now', '2026-11-03T12:00:00Z').status, 0);
    const before = listing(site.content).map((path) => [path, readFileSync(join(site.content, path), 'utf8')]);
    const { status, stderr, report } = intake(site, '--now', '2026-11-03T12:00:00Z', '--foresee');
    assert.equal(status, 0, stderr);
    assert.deepEqual(listing(site.content).map((path) => [path, readFileSync(join(site.content, path), 'utf8')]), before);
    assert.deepEqual(Object.keys(report.foreseen), ['articles/bbbbbbbbbbbb.md']);
    assert.deepEqual(report.foreseen['articles/bbbbbbbbbbbb.md'].map(({ name, foreseen, at }) => ({ name, foreseen, at })), [{ name: 'refusal.title-markup', foreseen: true, at: '2099-01-01T08:00:00Z' }]);
  });

  test('a second run changes nothing, and leaves alone what is not its own', () => {
    const site = newSite({ 'articles/aaaaaaaaaaaa.md': post('first') });
    intake(site);
    put(site.content, { '.keep': 'mine', 'notes/readme.txt': 'mine', 'articles/notes.txt': 'mine', 'media/readme.txt': 'mine' });
    const { report } = intake(site);
    assert.deepEqual(report.written, []);
    assert.deepEqual(report.removed, []);
    for (const path of ['.keep', 'notes/readme.txt', 'articles/notes.txt', 'media/readme.txt']) assert.ok(existsSync(join(site.content, path)), path);
  });

  test('a post that moves leaves no file behind, and a folder it empties goes', () => {
    const site = newSite({ 'articles/aaaaaaaaaaaa.md': post('first'), 'articles/bbbbbbbbbbbb.md': post('second') });
    intake(site);
    put(site.checkout, { 'articles/aaaaaaaaaaaa.md': post('moved') });
    const { report } = intake(site);
    assert.deepEqual(report.removed, ['articles/first.md']);
    assert.ok(existsSync(join(site.content, 'articles/moved.md')));
    assert.match(readFileSync(join(site.content, 'articles/moved.md'), 'utf8'), /oldAddresses: \["\/first\/"\]/);
  });

  test('takes off what no post names now: a post\'s file, a term\'s and a master', async () => {
    const photo = await sharp({ create: { width: 40, height: 30, channels: 3, background: '#a33' } }).jpeg().toBuffer();
    const site = newSite({
      'articles/aaaaaaaaaaaa.md': post('first', { tags: ['tagtagtagtag'], image: { src: '/media/photo.jpg', alt: 'A photo' } }),
      'articles/bbbbbbbbbbbb.md': post('second'),
      'articles/cccccccccccc.md': post('third'),
      'tags/tagtagtagtag.json': '{"name":"A tag"}',
      'media/photo.jpg': photo,
    });
    intake(site);
    put(site.content, { 'articles/stray.md': 'another tool wrote this' });
    put(site.checkout, { 'articles/aaaaaaaaaaaa.md': post('first') });
    const { report } = intake(site);
    assert.deepEqual(report.removed.map((path) => path.replace(/-[0-9a-f]{10}/, '')), ['articles/stray.md', 'media/photo.webp', 'tags/a-tag.json']);
  });

  // A document as the build's checkout has it: its original a Git LFS pointer, and the object it
  // names fetched into the checkout's own store (source-checkout.js).
  describe('a document', () => {
    const reports = { ...description, types: { ...description.types, report: { label: 'Report', plural: 'Reports', collection: 'reports', address: '/reports/{slug}/', elements: ['paragraph'], fields: { file: { label: 'File', type: 'document', control: 'document', most: 1 } } } } };
    const pdf = (text) => Buffer.from(`%PDF-1.7\n${text}\n%%EOF\n`);
    const oid = (bytes) => createHash('sha256').update(bytes).digest('hex');
    const pointer = (bytes) => `version https://git-lfs.github.com/spec/v1\noid sha256:${oid(bytes)}\nsize ${bytes.length}\n`;
    const stored = (bytes) => ({ [`.git/lfs/objects/${oid(bytes).slice(0, 2)}/${oid(bytes).slice(2, 4)}/${oid(bytes)}`]: bytes });
    const entry = (more = {}) => JSON.stringify({ title: 'Annual report', slug: 'annual-report', file: '/documents/annual-report-0123456789.pdf', pages: 2, ...more });
    const report = (fields = {}) => sourcePost({ title: 'The report', slug: 'the-report', status: 'published', file: 'd0c000000001', ...fields });
    const reportSite = (files) => {
      const site = newSite(files);
      writeFileSync(join(site.root, 'site-description.json'), JSON.stringify(reports));
      return site;
    };

    test('is published from the object its pointer names, and a second run leaves its bytes alone', () => {
      const bytes = pdf('the report');
      const site = reportSite({ 'document-library/d0c000000001.json': entry(), 'documents/annual-report-0123456789.pdf': pointer(bytes), ...stored(bytes), 'reports/aaaaaaaaaaaa.md': report() });
      const first = intake(site);
      assert.equal(first.status, 0, first.stderr);
      assert.deepEqual(first.report.refusals, []);
      assert.ok(readFileSync(join(site.content, 'documents/annual-report.pdf')).equals(bytes));
      assert.equal(JSON.parse(readFileSync(join(site.content, 'documents/annual-report.json'), 'utf8')).hash, oid(bytes));
      assert.match(readFileSync(join(site.content, 'reports/the-report.md'), 'utf8'), /^file: "\/documents\/annual-report\.pdf"$/m);
      assert.deepEqual(intake(site).report.written, []);
    });

    test('a corrected file is written again at its address, and one nothing names any longer goes', () => {
      const [before, after] = [pdf('the report'), pdf('the corrected report')];
      const site = reportSite({ 'document-library/d0c000000001.json': entry(), 'documents/annual-report-0123456789.pdf': pointer(before), ...stored(before), 'reports/aaaaaaaaaaaa.md': report() });
      intake(site);
      put(site.checkout, { 'document-library/d0c000000001.json': entry({ file: '/documents/annual-report-9876543210.pdf' }), 'documents/annual-report-9876543210.pdf': pointer(after), ...stored(after) });
      const corrected = intake(site).report;
      // The ledger remembers the entry's file last accepted.
      assert.deepEqual(corrected.written.sort(), ['.post-ids.json', 'documents/annual-report.json', 'documents/annual-report.pdf'], 'and no post\'s file');
      assert.ok(readFileSync(join(site.content, 'documents/annual-report.pdf')).equals(after));
      put(site.checkout, { 'reports/aaaaaaaaaaaa.md': report({ file: '' }) });
      const gone = intake(site).report;
      assert.deepEqual(gone.removed, ['documents/annual-report.json', 'documents/annual-report.pdf']);
      assert.equal(existsSync(join(site.content, 'documents')), false);
    });

    test('whose object the checkout does not hold is refused as a pointer the build could not fetch', () => {
      const bytes = pdf('the report');
      const site = reportSite({ 'document-library/d0c000000001.json': entry(), 'documents/annual-report-0123456789.pdf': pointer(bytes), 'reports/aaaaaaaaaaaa.md': report() });
      const { report: result } = intake(site);
      assert.deepEqual(result.refusals.map(({ name, field }) => [name, field.name]), [['refusal.document-pointer', 'file']]);
    });

    // A checkout as Git has it: its HEAD holds each original's pointer, whatever its working tree
    // holds, as after a checkout that smudged the file to its bytes.
    const committed = (site) => {
      const git = (...args) => execFileSync('git', args, { cwd: site.checkout, stdio: 'pipe' });
      git('init', '--quiet', '--initial-branch=main');
      git('add', '--all', '--', '.', ':!.git');
      git('-c', 'user.name=Someone', '-c', 'user.email=someone@example.com', 'commit', '--quiet', '--message=A save');
    };

    test('in a checkout, is known by the pointer Git holds at its HEAD, never by the bytes its working tree holds', () => {
      const bytes = pdf('the report');
      const site = reportSite({ 'document-library/d0c000000001.json': entry(), 'documents/annual-report-0123456789.pdf': pointer(bytes), ...stored(bytes), 'reports/aaaaaaaaaaaa.md': report() });
      committed(site);
      put(site.checkout, { 'documents/annual-report-0123456789.pdf': pdf('what a smudge left, which no build reads') });
      const { status, stderr, report: result } = intake(site);
      assert.equal(status, 0, stderr);
      assert.deepEqual(result.refusals, []);
      assert.equal(JSON.parse(readFileSync(join(site.content, 'documents/annual-report.json'), 'utf8')).hash, oid(bytes));
      assert.ok(readFileSync(join(site.content, 'documents/annual-report.pdf')).equals(bytes));
    });

    test('in a checkout, kept by Git as its bytes and not in Git LFS, is refused', () => {
      const site = reportSite({ 'document-library/d0c000000001.json': entry(), 'documents/annual-report-0123456789.pdf': pdf('the report'), 'reports/aaaaaaaaaaaa.md': report() });
      committed(site);
      const { report: result } = intake(site);
      assert.deepEqual(result.refusals.map(({ name, field }) => [name, field.name]), [['refusal.document-plain', 'file']]);
      assert.equal(existsSync(join(site.content, 'documents')), false);
    });

    test('kept as its bytes, as in a developer\'s own folder, is read as it is', () => {
      const bytes = pdf('the report');
      const site = reportSite({ 'document-library/d0c000000001.json': entry(), 'documents/annual-report-0123456789.pdf': bytes, 'reports/aaaaaaaaaaaa.md': report() });
      const { report: result } = intake(site);
      assert.deepEqual(result.refusals, []);
      assert.equal(JSON.parse(readFileSync(join(site.content, 'documents/annual-report.json'), 'utf8')).size, bytes.length);
    });
  });

  // The start page an Admin chooses is the post's file at the content folder's root, which
  // goes back to its collection's folder when the choice does, and counts as a post's file.
  test('moves the start page\'s file to the root and back, and counts it among the posts\' files', () => {
    const site = newSite({ 'articles/aaaaaaaaaaaa.md': post('first'), 'articles/bbbbbbbbbbbb.md': post('second'), 'settings.json': '{"startPage":{"page":"aaaaaaaaaaaa"}}' });
    const chosen = intake(site);
    assert.deepEqual(chosen.report.refusals, []);
    assert.ok(existsSync(join(site.content, 'start.story.md')));
    assert.equal(existsSync(join(site.content, 'articles/first.md')), false);
    put(site.checkout, { 'settings.json': '{}' });
    const back = intake(site);
    assert.deepEqual(back.report.removed, ['start.story.md']);
    assert.ok(existsSync(join(site.content, 'articles/first.md')));
    put(site.checkout, { 'settings.json': '{"startPage":{"page":"aaaaaaaaaaaa"}}' });
    intake(site);
    rmSync(join(site.checkout, 'articles/aaaaaaaaaaaa.md'));
    rmSync(join(site.checkout, 'articles/bbbbbbbbbbbb.md'));
    const stopped = intake(site);
    assert.equal(stopped.status, 3, 'the start page is one of the two posts the run would take off');
    assert.deepEqual(stopped.report.stopped.paths, ['articles/second.md', 'start.story.md']);
  });

  test('a refused post keeps its file, and the command goes on', () => {
    const site = newSite({ 'articles/aaaaaaaaaaaa.md': post('first'), 'articles/bbbbbbbbbbbb.md': post('second') });
    intake(site);
    const before = readFileSync(join(site.content, 'articles/first.md'), 'utf8');
    put(site.checkout, { 'articles/aaaaaaaaaaaa.md': post('renamed', {}, '# Not allowed') });
    const { status, report } = intake(site);
    assert.equal(status, 0);
    assert.equal(report.refusals[0].block.name, 'heading');
    assert.equal(readFileSync(join(site.content, 'articles/first.md'), 'utf8'), before);
    assert.equal(existsSync(join(site.content, 'articles/renamed.md')), false);
  });

  test('exits 3 when the guard stops it, having written and removed nothing, and goes on with its code', () => {
    const site = newSite({ 'articles/aaaaaaaaaaaa.md': post('first'), 'articles/bbbbbbbbbbbb.md': post('second'), 'articles/cccccccccccc.md': post('third') });
    intake(site);
    const before = listing(site.content);
    const ledger = readFileSync(join(site.content, '.post-ids.json'), 'utf8');
    rmSync(join(site.checkout, 'articles'), { recursive: true });
    const stopped = intake(site);
    assert.equal(stopped.status, 3);
    assert.equal(stopped.report.stopped.count, 3);
    assert.equal(stopped.report.stopped.reason, 'the build would remove 3 of the site’s 3 posts, so it waits until the deletion is confirmed');
    assert.match(stopped.report.stopped.code, /^[0-9a-f]{8}$/);
    assert.deepEqual(listing(site.content), before);
    assert.equal(readFileSync(join(site.content, '.post-ids.json'), 'utf8'), ledger);
    assert.equal(intake(site, '--confirm', 'deadbeef').status, 3);
    const confirmed = intake(site, '--confirm', stopped.report.stopped.code);
    assert.equal(confirmed.status, 0, confirmed.stderr);
    assert.deepEqual(confirmed.report.removed, ['articles/first.md', 'articles/second.md', 'articles/third.md']);
  });

  test('exits 3 when a run would take most of a dataset\'s rows off it, naming the dataset, and goes on with its code', () => {
    const site = newSite({ 'datasets/share-price.csv': 'date,close,_status\n2026-01-01,1,published\n2026-01-02,2,published\n2026-01-03,3,published\n2026-01-04,4,published\n2026-01-05,5,published\n' });
    const prices = { label: 'Share prices', columns: [{ name: 'date', type: 'date', required: true, label: 'Date' }, { name: 'close', type: 'number', required: true, label: 'Close' }], key: 'date' };
    writeFileSync(join(site.root, 'site-description.json'), JSON.stringify({ ...description, datasets: { 'share-price': prices } }));
    assert.equal(intake(site).status, 0);
    const before = readFileSync(join(site.content, 'datasets/share-price.csv'), 'utf8');
    put(site.checkout, { 'datasets/share-price.csv': 'date,close,_status\n2026-01-04,4,published\n2026-01-05,5,published\n' });
    const stopped = intake(site);
    assert.equal(stopped.status, 3);
    assert.deepEqual(stopped.report.stopped.datasets, [{ name: 'share-price', label: 'Share prices', file: 'datasets/share-price.csv', count: 3, total: 5, rows: ['2026-01-01', '2026-01-02', '2026-01-03'] }]);
    assert.equal(stopped.report.stopped.reason, 'the build would remove 3 of the 5 rows of the dataset ‘Share prices’, so it waits until the deletion is confirmed');
    assert.equal(readFileSync(join(site.content, 'datasets/share-price.csv'), 'utf8'), before);
    const confirmed = intake(site, '--confirm', stopped.report.stopped.code);
    assert.equal(confirmed.status, 0, confirmed.stderr);
    assert.equal(readFileSync(join(site.content, 'datasets/share-price.csv'), 'utf8'), 'date,close\n2026-01-04,4\n2026-01-05,5\n');
  });

  // The builder reads the report through a pipe, which holds less than a report of a large site.
  test('exits 3 only once a report of more than a pipe holds has been taken whole', () => {
    const long = `The longest title ${'of all '.repeat(12_000)}`.trim();
    const site = newSite({ 'articles/aaaaaaaaaaaa.md': post('first'), 'articles/bbbbbbbbbbbb.md': post('second'), 'articles/cccccccccccc.md': post('third', { title: long }) });
    intake(site);
    rmSync(join(site.checkout, 'articles/aaaaaaaaaaaa.md'));
    rmSync(join(site.checkout, 'articles/bbbbbbbbbbbb.md'));
    const stopped = intake(site);
    assert.equal(stopped.status, 3);
    assert.ok(stopped.stdout.length > 80_000, `a report of ${stopped.stdout.length} characters`);
    assert.ok(stopped.report.posts.some(({ title }) => title === long));
  });

  test('exits 1 when the check itself breaks, with nothing written', () => {
    const site = newSite({ 'articles/aaaaaaaaaaaa.md': post('first') });
    writeFileSync(join(site.content, '.post-ids.json'), '{ not json');
    const { status, stderr } = intake(site);
    assert.equal(status, 1);
    assert.match(stderr, /nothing was written/);
    assert.deepEqual(listing(site.content), ['.post-ids.json']);
  });

  test('refuses a file whose reading breaks alone, and says which it was and why where the log reads it', () => {
    const site = newSite({ 'articles/aaaaaaaaaaaa.md': post('first'), 'articles/bbbbbbbbbbbb.md': post('second', {}, 'This breaks.') });
    // A fault of Konzilo's own, which nothing a file holds is known to bring about.
    const breaks = 'const { replace } = String.prototype; String.prototype.replace = function (...given) { if (this.includes("This breaks.")) throw new TypeError("a reading broke"); return replace.apply(this, given); };';
    const { status, stderr, report } = intake({ ...site, env: { NODE_OPTIONS: `--import=data:text/javascript,${encodeURIComponent(breaks)}` } });
    assert.equal(status, 0);
    assert.deepEqual(report.refusals.map(({ file, name }) => [file, name]), [['articles/bbbbbbbbbbbb.md', 'refusal.source-broke']]);
    assert.deepEqual(listing(site.content).filter((path) => path.startsWith('articles/')), ['articles/first.md']);
    assert.match(stderr, /articles\/bbbbbbbbbbbb\.md could not be read, and is refused alone: TypeError: a reading broke\n\s+at /);
  });

  test('exits 1 for a site description the checker refuses', () => {
    const site = newSite();
    writeFileSync(join(site.root, 'site-description.json'), '{ "types": {} }');
    assert.equal(intake(site).status, 1);
  });

  test('exits 2 for a wrong call', () => {
    const { status, stderr } = spawnSync(process.execPath, [command], { encoding: 'utf8' });
    assert.equal(status, 2);
    assert.match(stderr, /usage/);
  });

  test('exits 2 when it is not told how to hold roles, and writes nothing', () => {
    const site = newSite({ 'articles/aaaaaaaaaaaa.md': post('first') });
    const { status, stderr } = intake(site, '--bare');
    assert.equal(status, 2);
    assert.match(stderr, /--no-roles/);
    assert.deepEqual(listing(site.content), []);
    const admins = join(site.root, 'admins.json');
    writeFileSync(admins, '[]');
    assert.equal(intake(site, '--admins', admins, '--no-roles').status, 2);
    const asked = spawnSync(process.execPath, [command, site.checkout, '--admins', admins], { cwd: site.root, encoding: 'utf8' });
    assert.equal(asked.status, 2, 'a list of Admins says nothing without who pushed what');
    writeFileSync(join(site.root, 'pushers.json'), '{}');
    const noReviewers = spawnSync(process.execPath, [command, site.checkout, '--admins', admins, '--pushers', join(site.root, 'pushers.json')], { cwd: site.root, encoding: 'utf8' });
    assert.equal(noReviewers.status, 2, 'nor without who the Reviewers are');
    assert.match(noReviewers.stderr, /--reviewers/);
    assert.deepEqual(listing(site.content), []);
  });

  // A checkout with Git history: `commit` adds what is there as pushed by this person, whose
  // commit may say it is someone else's, and `unseen` as pushed by nobody the host names.
  const inGit = (site) => {
    const env = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_SYSTEM: '/dev/null' };
    const git = (...args) => execFileSync('git', args, { cwd: site.checkout, stdio: ['ignore', 'pipe', 'ignore'], env, encoding: 'utf8' });
    git('init', '--quiet');
    const admins = join(site.root, 'admins.json');
    writeFileSync(admins, '["admin"]');
    writeFileSync(join(site.root, 'reviewers.json'), '["reviewer"]');
    const pushers = {};
    const made = (address, message = 'A change') => {
      git('add', '--all');
      git('-c', 'user.name=Someone', '-c', `user.email=${address}`, 'commit', '--quiet', `--message=${message}`);
      return git('rev-parse', 'HEAD').trim();
    };
    const write = () => writeFileSync(join(site.root, 'pushers.json'), JSON.stringify(pushers));
    write();
    return {
      git,
      admins,
      commit: (who, { address = `${who}@example.com`, message } = {}) => {
        pushers[made(address, message)] = who;
        write();
      },
      unseen: () => made('admin@example.com'),
    };
  };

  test('a file moved away by a non-Admin is theirs, also where Git would see a rename', () => {
    const settings = '{"title":"A long enough title for Git to call a move of this file a rename"}\n';
    const site = newSite({ 'settings.json': settings, 'articles/aaaaaaaaaaaa.md': post('first') });
    const { git, admins, commit } = inGit(site);
    commit('admin');
    assert.deepEqual(intake(site, '--admins', admins).report.refusals, []);
    git('mv', 'settings.json', 'elsewhere.json');
    commit('editor');
    const { report } = intake(site, '--admins', admins);
    assert.equal(report.refusals[0].file, 'settings.json');
    assert.match(report.refusals[0].reason, /^editor is no Admin/);
  });

  test('a file longer than a text can be is refused by its name, and keeps nothing else back', () => {
    const long = ['articles/bbbbbbbbbbbb.md', 'document-library/d0c000000001.json', 'menus/main.json', 'notes.txt'];
    const site = newSite({ 'articles/aaaaaaaaaaaa.md': post('first'), ...Object.fromEntries(long.map((path) => [path, ''])) });
    for (const path of long) truncateSync(join(site.checkout, path), 600_000_000);
    const { status, stderr, report } = intake(site);
    assert.equal(status, 0, stderr);
    assert.deepEqual(report.refusals.map(({ file, name }) => [file, name]).sort(), [['articles/bbbbbbbbbbbb.md', 'refusal.source-large'], ['menus/main.json', 'refusal.file-large']]);
    assert.ok(existsSync(join(site.content, 'articles/first.md')));
  });

  test('what somebody pushed that no checkout holds is refused by its name, and what speaks to Git is told of', () => {
    const site = newSite({ 'articles/aaaaaaaaaaaa.md': post('first'), '.lfsconfig': '[lfs]\n', 'menus/.gitmodules': 'no settings here' });
    const { admins, commit, git } = inGit(site);
    commit('admin');
    const long = `articles/${'n'.repeat(300)}.md`;
    git('update-index', '--add', '--cacheinfo', `100644,${git('hash-object', '-w', 'articles/aaaaaaaaaaaa.md').trim()},${long}`);
    git('-c', 'user.name=Someone', '-c', 'user.email=editor@example.com', 'commit', '--quiet', '--message=A change');
    const { status, stderr, report } = intake(site, '--admins', admins);
    assert.equal(status, 0, stderr);
    assert.deepEqual(report.refusals.map(({ file, name, values }) => [file, name, values]), [[long, 'refusal.file-name-long', { most: { number: 255 } }]]);
    assert.deepEqual(report.warnings.map(({ file, name }) => [file, name]), [['.lfsconfig', 'warning.git-settings'], ['settings.json', 'warning.publisher-missing']]);
    assert.ok(existsSync(join(site.content, 'articles/first.md')));
  });

  // Git writes such a path between quotation marks, with its letters as numbers, unless it is asked not to.
  test('a file is whoever changed it\'s whatever letters and marks its path has', () => {
    const picture = (color) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10" fill="${color}"/></svg>`;
    const paths = ['media/båten.svg', 'media/the "boat".svg', 'media/the\tboat\nagain.svg'];
    const site = newSite({ 'settings.json': JSON.stringify({ logo: { src: `/${paths[0]}`, alt: 'A logo' } }), ...Object.fromEntries(paths.map((path) => [path, picture('navy')])), 'articles/aaaaaaaaaaaa.md': post('first') });
    const { admins, commit } = inGit(site);
    commit('admin');
    assert.deepEqual(intake(site, '--admins', admins).report.refusals, []);
    put(site.checkout, Object.fromEntries(paths.map((path) => [path, picture('crimson')])));
    commit('reviewer');
    const { report } = intake(site, '--admins', admins);
    assert.match(report.refusals.map(({ reason }) => reason).join('\n'), /reviewer is a Reviewer/);
    const history = checkoutHistory(site.checkout);
    for (const path of paths) assert.deepEqual(history.from(history.commits[0].sha, [path]).get(path), [history.commits[0].sha], path);
  });

  test('a legal page a non-Admin deleted stays on the site, in Git\'s own words', () => {
    const settings = '{"legalPages":{"privacyPolicy":"aaaaaaaaaaaa"}}\n';
    const site = newSite({ 'settings.json': settings, 'articles/aaaaaaaaaaaa.md': post('privacy'), 'articles/bbbbbbbbbbbb.md': post('other') });
    const { git, admins, commit } = inGit(site);
    commit('admin');
    assert.deepEqual(intake(site, '--admins', admins).report.refusals, []);
    assert.ok(existsSync(join(site.content, 'articles/privacy.md')));
    git('rm', '--quiet', 'articles/aaaaaaaaaaaa.md');
    commit('editor');
    const { status, report } = intake(site, '--admins', admins);
    assert.equal(status, 0);
    assert.match(report.refusals[0].reason, /^editor is no Admin, and only an Admin may take a post chosen as a legal page off the site/);
    assert.deepEqual(report.removed, []);
    assert.ok(existsSync(join(site.content, 'articles/privacy.md')));
  });

  test('the logo stays on disk while the settings that name it are refused', () => {
    const logo = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10"/></svg>';
    const site = newSite({ 'settings.json': '{"logo":{"src":"/media/logo.svg","alt":"A logo"}}', 'media/logo.svg': logo, 'articles/aaaaaaaaaaaa.md': post('first') });
    const { report } = intake(site);
    assert.deepEqual(report.refusals, []);
    const master = report.written.find((path) => path.startsWith('media/'));
    assert.ok(master);
    put(site.checkout, { 'settings.json': '{ not json' });
    const second = intake(site);
    assert.equal(second.status, 0);
    assert.deepEqual(second.report.removed, []);
    assert.ok(existsSync(join(site.content, master)));
    assert.match(readFileSync(join(site.content, 'settings.json'), 'utf8'), /logo/);
  });

  test('stops at a shallow clone, which cannot say who changed what', () => {
    const whole = newSite({ 'articles/aaaaaaaaaaaa.md': post('first') });
    const { admins, commit } = inGit(whole);
    commit('admin');
    put(whole.checkout, { 'articles/bbbbbbbbbbbb.md': post('second') });
    commit('admin');
    const site = newSite();
    writeFileSync(join(site.root, 'pushers.json'), '{}');
    writeFileSync(join(site.root, 'reviewers.json'), '[]');
    rmSync(site.checkout, { recursive: true });
    execFileSync('git', ['clone', '--quiet', '--depth=1', `file://${whole.checkout}`, site.checkout], { stdio: 'ignore', env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_SYSTEM: '/dev/null' } });
    const { status, stderr } = intake(site, '--admins', admins);
    assert.equal(status, 1);
    assert.match(stderr, /shallow clone/);
    assert.deepEqual(listing(site.content), []);
  });

  test('reads who pushed the last change to each file, against the list of Admins', () => {
    const site = newSite({ 'menus/main.json': '{"items":[]}', 'articles/aaaaaaaaaaaa.md': post('first') });
    const { admins, commit } = inGit(site);
    commit('admin');
    assert.deepEqual(intake(site, '--admins', admins).report.refusals, []);
    put(site.checkout, { 'menus/main.json': '{"items":[{"title":"Mine","url":"/"}]}' });
    commit('editor');
    const { report } = intake(site, '--admins', admins);
    assert.equal(report.refusals[0].file, 'menus/main.json');
    assert.match(report.refusals[0].reason, /^editor is no Admin/);
    assert.equal(readFileSync(join(site.content, 'menus/main.json'), 'utf8'), '{\n  "items": []\n}\n');
  });

  test('refuses whatever a Reviewer pushed, a post, its deletion or a menu, and keeps what was published', () => {
    const site = newSite({ 'menus/main.json': '{"items":[]}', 'articles/aaaaaaaaaaaa.md': post('first'), 'articles/bbbbbbbbbbbb.md': post('second') });
    const { git, admins, commit } = inGit(site);
    commit('admin');
    assert.deepEqual(intake(site, '--admins', admins).report.refusals, []);
    put(site.checkout, { 'articles/aaaaaaaaaaaa.md': post('first', {}, 'Theirs.'), 'articles/cccccccccccc.md': post('third'), 'menus/main.json': '{"items":[{"title":"Mine","url":"/"}]}' });
    git('rm', '--quiet', 'articles/bbbbbbbbbbbb.md');
    commit('reviewer', { address: 'editor@example.com' });
    const { status, report } = intake(site, '--admins', admins);
    assert.equal(status, 0);
    assert.deepEqual(report.refusals.map((one) => [one.file, one.reason.split(',')[0]]), [
      ['menus/main.json', 'reviewer is a Reviewer'],
      ['articles/aaaaaaaaaaaa.md', 'reviewer is a Reviewer'],
      ['articles/bbbbbbbbbbbb.md', 'reviewer is a Reviewer'],
      ['articles/cccccccccccc.md', 'reviewer is a Reviewer'],
    ]);
    assert.doesNotMatch(readFileSync(join(site.content, 'articles/first.md'), 'utf8'), /Theirs/);
    assert.ok(existsSync(join(site.content, 'articles/second.md')));
    assert.ok(!existsSync(join(site.content, 'articles/third.md')));
    assert.deepEqual(report.removed, []);
    // An Editor who makes the change makes it theirs.
    put(site.checkout, { 'articles/aaaaaaaaaaaa.md': post('first', {}, 'Mine.') });
    commit('editor');
    const later = intake(site, '--admins', admins).report;
    assert.ok(!later.refusals.some((one) => one.file === 'articles/aaaaaaaaaaaa.md'));
    assert.match(readFileSync(join(site.content, 'articles/first.md'), 'utf8'), /Mine\./);
  });

  // A feed removed releases its posts in one commit of the feed reader's, and an Admin may change
  // one before the next build, so that the last change is the Admin's (ADR 0079).
  test('takes a change to a feed\'s post the feed reader released before it, and refuses one to a post still the feed\'s', () => {
    const harbour = (body, feed) => post('harbour', { title: 'Harbour opens', feed }, body);
    const quay = (body) => post('quay', { title: 'Quay closes', feed: { item: 'release-2', version: 'v1' } }, body);
    const site = newSite({ 'articles/aaaaaaaaaaaa.md': harbour('Text.', { item: 'release-1', version: 'v1' }), 'articles/bbbbbbbbbbbb.md': quay('Text.') });
    const { admins, commit } = inGit(site);
    commit('feed-reader');
    assert.deepEqual(intake(site, '--admins', admins).report.refusals, []);
    put(site.checkout, { 'articles/aaaaaaaaaaaa.md': harbour('Text.') });
    commit('feed-reader');
    put(site.checkout, { 'articles/aaaaaaaaaaaa.md': harbour('Changed by an Admin.'), 'articles/bbbbbbbbbbbb.md': quay('Changed by an Admin.') });
    commit('admin');
    const { report } = intake(site, '--admins', admins);
    assert.deepEqual(report.refusals.map(({ file, name }) => [file, name]), [['articles/bbbbbbbbbbbb.md', 'refusal.feed-post']]);
    assert.match(readFileSync(join(site.content, 'articles/harbour.md'), 'utf8'), /Changed by an Admin\./);
    assert.doesNotMatch(readFileSync(join(site.content, 'articles/quay.md'), 'utf8'), /Changed by an Admin\./);
  });

  // A migration step's save is no change of its own: what it changed counts as changed by whoever
  // changed it before, so that it rewrites an Admin's file, a feed's post and a Reviewer's held
  // change alike as they stood (ADR 0091).
  // An Admin's save of a design marks its folder, `design/saved.json`, with the commit it was made on, and
  // Git names no file in a commit that left the file as another had pushed it (ADR 0100).
  test('takes a design as the Admin\'s who saved it whole, though another pushed the same files, or took them away, before', () => {
    const design = (color) => JSON.stringify({ konzilo: '0.45', values: { '--kz-page-background-light': color } });
    const drawn = (site) => (existsSync(join(site.content, 'design/design.json')) ? /teal|plum/.exec(readFileSync(join(site.content, 'design/design.json'), 'utf8'))[0] : null);
    const site = newSite({ 'articles/aaaaaaaaaaaa.md': post('first'), 'design/design.json': design('teal'), 'design/saved.json': '{"on":"1"}' });
    const { git, admins, commit, unseen } = inGit(site);
    const onNow = () => ({ 'design/saved.json': JSON.stringify({ on: git('rev-parse', 'HEAD').trim() }) });
    const refused = () => intake(site, '--admins', admins).report.refusals.map(({ file, name }) => [file, name]);
    const theirs = [['design/design.json', 'refusal.admin-file']];
    commit('admin');
    assert.deepEqual([refused(), drawn(site)], [[], 'teal']);
    put(site.checkout, { 'design/design.json': design('plum') });
    commit('editor');
    assert.deepEqual([refused(), drawn(site)], [theirs, 'teal']);
    // The mark is an Admin's alone to make: another's vouches for nothing.
    put(site.checkout, onNow());
    commit('editor');
    assert.deepEqual([refused(), drawn(site)], [theirs, 'teal']);
    put(site.checkout, onNow());
    commit('admin');
    assert.deepEqual([refused(), drawn(site)], [[], 'plum']);
    // Nor for what is pushed after it.
    put(site.checkout, { 'design/design.json': design('teal') });
    commit('editor');
    assert.deepEqual([refused(), drawn(site)], [theirs, 'plum']);
    rmSync(join(site.checkout, 'design'), { recursive: true });
    commit('editor');
    assert.deepEqual([refused(), drawn(site)], [theirs, 'plum']);
    put(site.checkout, onNow());
    const commitNow = unseen();
    writeFileSync(join(site.root, 'unconfirmed.json'), JSON.stringify([commitNow]));
    const waiting = intake(site, '--admins', admins, '--unconfirmed', join(site.root, 'unconfirmed.json')).report;
    assert.deepEqual([waiting.refusals, waiting.unconfirmed, drawn(site)], [[], [{ file: 'design/design.json', commit: commitNow }], 'plum'], 'one whose pusher is not named yet is waited for');
    put(site.checkout, onNow());
    commit('admin');
    assert.deepEqual([refused(), drawn(site)], [[], null]);
  });

  test('counts a migration step\'s save as made by whoever changed each file before it', () => {
    const quay = (body) => post('quay', { title: 'Quay closes', feed: { item: 'release-2', version: 'v1' } }, body);
    const site = newSite({ 'menus/main.json': '{"items":[]}', 'articles/aaaaaaaaaaaa.md': quay('Text.'), 'articles/bbbbbbbbbbbb.md': post('second') });
    const { admins, commit } = inGit(site);
    commit('admin');
    put(site.checkout, { 'articles/aaaaaaaaaaaa.md': quay('From the feed.') });
    commit('feed-reader');
    put(site.checkout, { 'articles/bbbbbbbbbbbb.md': post('second', {}, 'Held.') });
    commit('reviewer');
    assert.deepEqual(intake(site, '--admins', admins).report.refusals.map(({ file }) => file), ['articles/bbbbbbbbbbbb.md']);
    put(site.checkout, { 'menus/main.json': '{"items":[{"title":"Home","url":"/"}]}', 'articles/aaaaaaaaaaaa.md': quay('Brought forward.'), 'articles/bbbbbbbbbbbb.md': post('second', {}, 'Held, brought forward.'), 'migrations.json': '{"step":1}\n' });
    commit('migrator');
    const { report } = intake(site, '--admins', admins);
    assert.deepEqual(report.refusals.map(({ file, reason }) => [file, reason.split(',')[0]]), [['articles/bbbbbbbbbbbb.md', 'reviewer is a Reviewer']]);
    assert.match(readFileSync(join(site.content, 'menus/main.json'), 'utf8'), /Home/);
    assert.match(readFileSync(join(site.content, 'articles/quay.md'), 'utf8'), /Brought forward\./);
  });

  // The role check where a step rewrote a Reviewer's change held back: still the Reviewer's, held
  // back, and the content file the last build accepted kept as it was (ADR 0008, ADR 0091).
  test('holds back a Reviewer\'s change a migration step rewrote, and keeps the content file accepted before it', () => {
    const site = newSite({ 'menus/main.json': '{"items":[]}', 'articles/aaaaaaaaaaaa.md': post('accepted', {}, 'Accepted.') });
    const { admins, commit } = inGit(site);
    commit('admin');
    assert.deepEqual(intake(site, '--admins', admins).report.refusals, []);
    put(site.checkout, { 'articles/aaaaaaaaaaaa.md': post('accepted', {}, 'Held.') });
    commit('reviewer');
    assert.deepEqual(intake(site, '--admins', admins).report.refusals.map(({ file }) => file), ['articles/aaaaaaaaaaaa.md']);
    put(site.checkout, { 'articles/aaaaaaaaaaaa.md': post('accepted', { standfirst: 'Brought forward.' }, 'Held.'), 'migrations.json': '{"step":1}\n' });
    commit('migrator');
    const { report } = intake(site, '--admins', admins);
    assert.deepEqual(report.refusals.map(({ file, reason }) => [file, reason.split(',')[0]]), [['articles/aaaaaaaaaaaa.md', 'reviewer is a Reviewer']]);
    const published = readFileSync(join(site.content, 'articles/accepted.md'), 'utf8');
    assert.match(published, /Accepted\./);
    assert.doesNotMatch(published, /Held\.|Brought forward\./);
  });

  // The version writer's save of a post's file brings a coming version that went out into it, and
  // is a save by the account that saved the coming version last, which its message names: a legal
  // page whose coming version an Admin saved stays an Admin's, and what another account could not
  // have saved gains nothing by it (ADR 0098).
  test('counts the version writer\'s save of a post\'s file as made by the account its message says saved the coming version last', () => {
    const settings = '{"legalPages":{"privacyPolicy":"aaaaaaaaaaaa"}}\n';
    const page = 'articles/aaaaaaaaaaaa.md';
    const other = 'articles/bbbbbbbbbbbb.md';
    const site = newSite({ 'settings.json': settings, [page]: post('privacy'), [other]: post('other') });
    const { admins, commit } = inGit(site);
    commit('admin');
    assert.deepEqual(intake(site, '--admins', admins).report.refusals, []);
    const said = (...lines) => `Bring a coming version that went out into its post\n\n${lines.join('\n')}`;
    const wentOut = (file, by) => `${file}: articles-coming/cccccccccccc.md went out at 2026-11-10T08:00:00Z${by ? `, saved last by ${by}` : ''}`;
    const refusals = () => intake(site, '--admins', admins).report.refusals.map(({ file, reason }) => [file, reason.split(',')[0]]);

    put(site.checkout, { [page]: post('privacy', {}, 'An Admin\'s coming version.'), [other]: post('other', {}, 'A Reviewer\'s coming version.') });
    commit('version-writer', { message: said(wentOut(page, 'admin'), wentOut(other, 'reviewer')) });
    assert.deepEqual(refusals(), [[other, 'reviewer is a Reviewer']]);
    assert.match(readFileSync(join(site.content, 'articles/privacy.md'), 'utf8'), /An Admin's coming version\./);

    // A step's save after it is no change of its own, so the file is still the named account's.
    put(site.checkout, { [page]: post('privacy', { standfirst: 'Brought forward.' }, 'An Admin\'s coming version.'), 'migrations.json': '{"step":1}\n' });
    commit('migrator');
    assert.deepEqual(refusals(), [[other, 'reviewer is a Reviewer']]);

    put(site.checkout, { [page]: post('privacy', {}, 'An Editor\'s.') });
    commit('version-writer', { message: said(wentOut(page, 'editor')) });
    assert.deepEqual(refusals(), [[page, 'editor is no Admin'], [other, 'reviewer is a Reviewer']]);

    put(site.checkout, { [page]: post('privacy', {}, 'Nobody\'s.') });
    commit('version-writer', { message: said(wentOut(page, null)) });
    assert.deepEqual(refusals(), [[page, 'it could not be confirmed that an Admin saved this change'], [other, 'reviewer is a Reviewer']]);

    put(site.checkout, { [page]: post('privacy', {}, 'Said of another file.') });
    commit('version-writer', { message: said(wentOut('articles/dddddddddddd.md', 'admin')) });
    assert.deepEqual(refusals(), [[page, 'version-writer is no Admin'], [other, 'reviewer is a Reviewer']]);
    assert.match(readFileSync(join(site.content, 'articles/privacy.md'), 'utf8'), /An Admin's coming version\./, 'the page stays as an Admin last left it');
  });

  test('believes nothing a commit says of who made it', () => {
    const site = newSite({ 'menus/main.json': '{"items":[]}' });
    const { admins, commit } = inGit(site);
    commit('admin');
    put(site.checkout, { 'menus/main.json': '{"items":[{"title":"Mine","url":"/"}]}' });
    commit('editor', { address: 'admin@example.com' });
    const { report } = intake(site, '--admins', admins);
    assert.match(report.refusals[0].reason, /^editor is no Admin/);
    put(site.checkout, { 'menus/main.json': '{"items":[{"title":"Theirs","url":"/"}]}' });
    commit('admin', { address: 'editor@example.com' });
    assert.deepEqual(intake(site, '--admins', admins).report.refusals, [], 'and an Admin is an Admin, whatever the commit says');
  });

  test('holds a commit nobody is known to have pushed to no Admin\'s rights', () => {
    const site = newSite({ 'menus/main.json': '{"items":[]}' });
    const { admins, commit, unseen } = inGit(site);
    commit('admin');
    put(site.checkout, { 'menus/main.json': '{"items":[{"title":"Mine","url":"/"}]}' });
    unseen();
    const { report } = intake(site, '--admins', admins);
    assert.equal(report.refusals[0].file, 'menus/main.json');
    assert.match(report.refusals[0].reason, /^it could not be confirmed that an Admin saved this change/);
  });

  // A push Forgejo's feed has not named yet, which the builder still waits for (ADR 0008).
  test('holds a change only an Admin may make, whose pusher the host has not named yet, at its last accepted version, and refuses nothing for it', () => {
    const settings = '{"title":"First","legalPages":{"privacyPolicy":"aaaaaaaaaaaa"}}\n';
    const site = newSite({ 'settings.json': settings, 'menus/main.json': '{"items":[]}', 'articles/aaaaaaaaaaaa.md': post('privacy'), 'articles/bbbbbbbbbbbb.md': post('other') });
    const { admins, commit, unseen } = inGit(site);
    commit('admin');
    assert.deepEqual(intake(site, '--admins', admins).report.refusals, []);
    put(site.checkout, { 'settings.json': '{"title":"Second","legalPages":{"privacyPolicy":"aaaaaaaaaaaa"}}\n', 'menus/main.json': '{"items":[{"title":"Mine","url":"/"}]}', 'articles/aaaaaaaaaaaa.md': post('privacy', {}, 'Changed.'), 'articles/bbbbbbbbbbbb.md': post('other', {}, 'Changed too.') });
    const waited = unseen();
    const unconfirmed = join(site.root, 'unconfirmed.json');
    writeFileSync(unconfirmed, JSON.stringify([waited]));

    const { status, report } = intake(site, '--admins', admins, '--unconfirmed', unconfirmed);
    assert.equal(status, 0);
    assert.deepEqual(report.refusals, []);
    assert.deepEqual(report.unconfirmed, [
      { file: 'menus/main.json', commit: waited },
      { file: 'settings.json', commit: waited },
      { file: 'articles/aaaaaaaaaaaa.md', commit: waited, post: true },
    ]);
    const states = Object.fromEntries(report.posts.map(({ file, state }) => [file, state]));
    assert.deepEqual(states, { 'articles/aaaaaaaaaaaa.md': 'unconfirmed', 'articles/bbbbbbbbbbbb.md': 'live' }, 'a post anyone may change goes live at once');
    assert.match(readFileSync(join(site.content, 'settings.json'), 'utf8'), /"First"/);
    assert.equal(readFileSync(join(site.content, 'menus/main.json'), 'utf8'), '{\n  "items": []\n}\n');
    assert.doesNotMatch(readFileSync(join(site.content, 'articles/privacy.md'), 'utf8'), /Changed\./);
    assert.match(readFileSync(join(site.content, 'articles/other.md'), 'utf8'), /Changed too\./);

    // The same push, no longer waited for, is refused in words of its own.
    const later = intake(site, '--admins', admins).report;
    assert.deepEqual(later.unconfirmed, []);
    assert.deepEqual(later.refusals.map(({ file, name }) => [file, name]), [
      ['menus/main.json', 'refusal.pusher-unconfirmed'],
      ['settings.json', 'refusal.pusher-unconfirmed'],
      ['articles/aaaaaaaaaaaa.md', 'refusal.pusher-unconfirmed'],
    ]);
  });

  test('takes --unconfirmed only beside who pushed what', () => {
    const site = newSite({ 'articles/aaaaaaaaaaaa.md': post('first') });
    writeFileSync(join(site.root, 'unconfirmed.json'), '[]');
    assert.equal(intake(site, '--unconfirmed', join(site.root, 'unconfirmed.json')).status, 2);
  });

  test('says what became of each post', () => {
    const site = newSite({
      'articles/aaaaaaaaaaaa.md': post('first'),
      'articles/bbbbbbbbbbbb.md': post('second', { status: 'draft' }),
      'articles/cccccccccccc.md': post('third', { status: 'scheduled', date: '2999-01-01T10:00:00Z' }),
      'articles/dddddddddddd.md': post('fourth', { tags: ['nosuchtermxxx'] }),
    });
    const { report } = intake(site);
    const by = Object.fromEntries(report.posts.map((one) => [one.file, one]));
    assert.deepEqual(by['articles/aaaaaaaaaaaa.md'], { file: 'articles/aaaaaaaaaaaa.md', id: 'aaaaaaaaaaaa', type: 'story', title: 'first', state: 'live', status: 'published', at: null, wentOut: true, address: '/first/', shown: true });
    assert.equal(by['articles/bbbbbbbbbbbb.md'].state, 'off');
    assert.equal(by['articles/bbbbbbbbbbbb.md'].status, 'draft');
    assert.equal(by['articles/bbbbbbbbbbbb.md'].shown, false);
    assert.equal(by['articles/cccccccccccc.md'].state, 'waiting');
    assert.equal(by['articles/cccccccccccc.md'].at, '2999-01-01T10:00:00Z');
    assert.equal(by['articles/dddddddddddd.md'].state, 'refused');
    assert.equal(report.next, '2999-01-01T10:00:00Z');
  });

  // As a site that makes its demo content through the intake does, to have a file for a post
  // dated ahead, which demo content holds as a scheduled post (ADR 0025).
  test('takes the moment it is told for now, and writes a post dated before it', () => {
    const site = newSite({ 'articles/aaaaaaaaaaaa.md': post('later', { date: '2999-01-01T10:00:00Z' }) });
    const { status, stderr, report } = intake(site, '--now', '2999-01-02T00:00:00Z');
    assert.equal(status, 0, stderr);
    assert.deepEqual(report.warnings.filter((one) => one.post), []);
    assert.equal(report.posts[0].state, 'live');
    assert.ok(existsSync(join(site.content, 'articles/later.md')));
  });

  // The moment the command runs at, given, so that a site that makes its
  // content files with it makes the same bytes on any day: the registry's
  // `revised` among them, and which posts wait.
  test('runs at the moment it is given, and writes the same bytes each time it is given it', () => {
    const files = {
      'articles/aaaaaaaaaaaa.md': post('first', { date: '2025-12-01T10:00:00Z' }),
      'articles/bbbbbbbbbbbb.md': post('second', { status: 'scheduled', date: '2026-02-01T10:00:00Z' }),
    };
    const one = newSite(files);
    const other = newSite(files);
    const ran = [one, other].map((site) => intake(site, '--now', '2026-01-15T08:00:00Z'));
    for (const { status, stderr } of ran) assert.equal(status, 0, stderr);

    assert.equal(JSON.parse(readFileSync(join(one.content, 'consent.json'), 'utf8')).revised, '2026-01-15');
    assert.equal(ran[0].report.next, '2026-02-01T10:00:00Z');
    assert.deepEqual(listing(other.content), listing(one.content));
    for (const path of listing(one.content)) assert.ok(readFileSync(join(other.content, path)).equals(readFileSync(join(one.content, path))), path);
  });

  test('exits 2 for a --granted file that holds no yeses of their shape, and writes nothing', () => {
    const site = newSite({ 'articles/aaaaaaaaaaaa.md': post('first') });
    const granted = join(site.root, 'granted.json');
    for (const text of ['[{ "posts": "aaaaaaaaaaaa" }]', '[{ "dated": "aaaaaaaaaaaa" }]', '[{ "posts": [], "rows": { "share-price": [1] } }]', '[null]', '{ "posts": ["aaaaaaaaaaaa"] }', 'no JSON']) {
      writeFileSync(granted, text);
      const { status, stderr } = intake(site, '--granted', granted);
      assert.equal(status, 2, text);
      assert.match(stderr, /holds no yeses/);
    }
    assert.equal(intake(site, '--granted', join(site.root, 'missing.json')).status, 2);
    assert.deepEqual(listing(site.content), []);
    writeFileSync(granted, '[{ "posts": ["aaaaaaaaaaaa"] }]');
    assert.equal(intake(site, '--granted', granted).status, 0, 'one with a part left out is a yes to nothing of it');
  });

  test('exits 2 for a moment it cannot read', () => {
    const site = newSite({ 'articles/aaaaaaaaaaaa.md': post('first') });
    const { status, stderr } = intake(site, '--now', 'tomorrow');
    assert.equal(status, 2);
    assert.match(stderr, /usage/);
    assert.deepEqual(listing(site.content), []);
  });

  test('takes the content folder from where it is told', () => {
    const site = newSite({ 'articles/aaaaaaaaaaaa.md': post('first') });
    const { status, stderr } = intake(site, '--content', 'elsewhere', '--site', site.root);
    assert.equal(status, 0, stderr);
    assert.ok(existsSync(join(site.root, 'elsewhere/articles/first.md')));
  });
});

test('runs where Astro is not installed, as the builder has it', () => {
  const seen = new Set();
  const bare = new Set();
  const visit = (file) => {
    if (seen.has(file)) return;
    seen.add(file);
    const text = readFileSync(file, 'utf8');
    for (const [, specifier] of text.matchAll(/^\s*(?:import|export)\b[^'"\n]*?from\s+['"]([^'"]+)['"]/gm)) {
      if (specifier.startsWith('.')) {
        if (specifier.endsWith('.js')) visit(resolve(dirname(file), specifier));
      } else bare.add(specifier.split('/').slice(0, specifier.startsWith('@') ? 2 : 1).join('/'));
    }
  };
  visit(command);
  assert.deepEqual([...bare].filter((name) => !name.startsWith('node:')).sort(), ['satteri', 'sax', 'sharp', 'svgo', 'temml', 'yaml']);
});
