// A live preview's runs: the source as it stands and the drafts someone looks at, into a
// content folder, and what comes back to the pane.

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs, { closeSync, existsSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { after, before, beforeEach, describe, test } from 'node:test';

import { parse } from 'yaml';

import { runnerStandIn } from '../acceptance/lib/runner.js';
import { keyOfPath } from '../src/format/write.js';
import { heavyOriginals } from '../src/intake/heavy-originals.js';
import { imagesFrom } from '../src/intake/images.js';
import { draftFile, pathProblem, unsavedImage } from '../src/preview/draft.js';
import { STAND_IN } from '../src/preview/refused-draft.js';
import { firstRun, previewRunner } from '../src/preview/runner.js';
import { gitSource } from '../src/preview/source.js';
import { siteDescription } from '../src/site-description.js';
import { sharp, shortHash } from './lib/images.js';
import { namedImages, run, sourcePost, written } from './lib/intake.js';

const site = {
  language: 'en_GB',
  images: { smallestWidth: 1, displayWidth: 1 },
  types: {
    post: { label: 'Page', plural: 'Pages', collection: 'pages', hierarchical: true, address: '/pages/{path}/', elements: ['paragraph'], fields: { image: {} } },
    note: { label: 'Note', plural: 'Notes', collection: 'notes', elements: ['paragraph'] },
  },
};
const several = {
  languages: ['sv_SE', 'en_GB'],
  images: { smallestWidth: 1, displayWidth: 1 },
  types: { page: { label: 'Page', plural: 'Pages', collection: 'pages', address: { sv_SE: '/{slug}/', en_GB: '/en/{slug}/' }, elements: ['paragraph'] } },
};

const folders = [];
const makeFolder = () => {
  const folder = realpathSync(mkdtempSync(join(tmpdir(), `konzilo-preview-${process.pid}-`)));
  folders.push(folder);
  return folder;
};
after(() => {
  for (const folder of folders) rmSync(folder, { recursive: true, force: true });
});

describe('a draft\'s file', () => {
  test('leaves out what a form holds empty, as a save does', () => {
    const file = draftFile({ title: 'A title', slug: '', parent: null, seo: { search: { title: '' }, advanced: { noindex: false } }, tags: [], body: 'Some words.' });
    assert.equal(file, '---\ntitle: A title\nseo:\n  advanced:\n    noindex: false\n---\n\nSome words.\n');
  });

  test('has nothing to say of a form with nothing in it', () => {
    assert.equal(draftFile({}), '---\n---\n\n');
  });

  test('is read back with the same words, whatever they hold', () => {
    const title = 'Quotes: "a", a colon, # and\na line';
    assert.equal(parse(/^---\n([\s\S]*)---\n/.exec(draftFile({ title }))[1]).title, title);
  });
});

describe('a draft\'s path', () => {
  const one = siteDescription(site);
  const two = siteDescription(several);

  test('is a post\'s file in the folder of a type, with pages or without, whose posts the preview draws alone', () => {
    assert.equal(pathProblem('pages/abc-1.md', one), null);
    assert.equal(pathProblem('notes/abc.md', one), null);
    assert.equal(pathProblem('sv/abc.md', one) === null, false);
    for (const path of ['pages/abc.txt', 'pages/.abc.md', 'pages/a/abc.md', '../pages/abc.md', 'pages/../../abc.md', 'settings.json', '', null, 42]) {
      assert.ok(pathProblem(path, one), String(path));
    }
  });

  test('is in its language\'s folder on a site in several', () => {
    assert.equal(pathProblem(`pages/${two.languages[0].tag}/abc.md`, two), null);
    assert.ok(pathProblem('pages/abc.md', two));
    assert.ok(pathProblem('pages/fi/abc.md', two));
  });

  test('gives its key in the ledger', () => {
    assert.equal(keyOfPath('pages/abc.md'), 'abc');
    assert.equal(keyOfPath('pages/sv/abc.md'), 'sv/abc');
  });
});

describe('an unsaved image', () => {
  test('has a plain name below media/, and comes as base64', () => {
    assert.deepEqual(unsavedImage({ name: 'a-1.png', data: Buffer.from('hello').toString('base64') }), { path: 'media/a-1.png', contents: Buffer.from('hello') });
    for (const name of ['../a.png', '.a.png', 'a/b.png', '', undefined]) assert.ok(unsavedImage({ name, data: 'x' }).reason, String(name));
    assert.ok(unsavedImage({ name: 'a.png' }).reason);
  });
});

describe('the runs', () => {
  let content;
  let files;
  let refreshes;
  let imageRuns;
  let moment;

  const runner = (described = site) => previewRunner({
    site: described,
    content,
    now: () => new Date(moment),
    images: async (originals) => {
      imageRuns.push(originals.map(({ path }) => path));
      return namedImages();
    },
    source: {
      refresh: async () => {
        refreshes += 1;
      },
      head: () => 'a-commit',
      files: () => Object.entries(files).map(([path, contents]) => ({ path, contents })),
      originals: () => [],
    },
  });
  const read = (path) => readFileSync(join(content, path), 'utf8');

  beforeEach(() => {
    content = makeFolder();
    files = { 'pages/live.md': sourcePost({ title: 'Live', status: 'published' }, 'Words.') };
    refreshes = 0;
    imageRuns = [];
    moment = '2026-11-03T12:00:00Z';
  });

  // The acceptance suites run the real gate before a runner of their own, in which the gate must
  // find everything it asks of the real one, or a page it is asked for is never answered.
  test('is what the acceptance suites\' stand-in stands in for, call by call', () => {
    const calls = (one) => Object.fromEntries(Object.entries(one).map(([name, value]) => [name, typeof value]));
    assert.deepEqual(calls(runnerStandIn()), calls(runner()));
  });

  test('shows now every saved post that is out by now, a draft without a moment too, and nothing ahead', async () => {
    files['pages/waiting.md'] = sourcePost({ title: 'Waiting', status: 'draft' }, 'Words.');
    files['pages/ahead.md'] = sourcePost({ title: 'Ahead', status: 'scheduled', date: '2026-12-24T09:00:00Z' }, 'Words.');
    files['pages/later.md'] = sourcePost({ title: 'Later', status: 'draft', date: '2026-12-31T09:00:00Z' }, 'Words.');
    files['pages/plain.md'] = sourcePost({ title: 'Plain' }, 'Words.');
    const preview = runner();
    assert.deepEqual(await preview.show(null), { changed: true });
    for (const path of ['pages/live.md', 'pages/waiting.md', 'pages/plain.md']) assert.ok(existsSync(join(content, path)), path);
    for (const path of ['pages/ahead.md', 'pages/later.md']) assert.equal(existsSync(join(content, path)), false, path);
  });

  // The timeline (ADR 0032): now, then each later moment at which something goes out.
  test('gives the timeline, now and each later moment with what goes out then, and shows the site at any of them', async () => {
    files['pages/ahead.md'] = sourcePost({ title: 'Ahead', status: 'scheduled', date: '2026-12-24T09:00:00Z' }, 'Words.');
    files['pages/also.md'] = sourcePost({ title: 'Also ahead', status: 'published', date: '2026-12-24T09:00:00Z' }, 'Words.');
    files['pages/later.md'] = sourcePost({ title: 'Later', status: 'draft', date: '2026-12-31T09:00:00Z' }, 'Words.');
    files['pages/passed.md'] = sourcePost({ title: 'Passed', status: 'draft', date: '2026-11-01T09:00:00Z' }, 'Words.');
    const preview = runner();
    await preview.refresh();
    assert.deepEqual(preview.timeline(), [
      { at: null, posts: [] },
      { at: '2026-12-24T09:00:00Z', posts: [{ title: 'Ahead', file: 'pages/ahead.md' }, { title: 'Also ahead', file: 'pages/also.md' }] },
      { at: '2026-12-31T09:00:00Z', posts: [{ title: 'Later', file: 'pages/later.md' }] },
    ]);
    await preview.show('2026-12-24T09:00:00Z');
    for (const path of ['pages/live.md', 'pages/passed.md', 'pages/ahead.md', 'pages/also-ahead.md']) assert.ok(existsSync(join(content, path)), path);
    assert.equal(existsSync(join(content, 'pages/later.md')), false);
    assert.ok(preview.shows('2026-12-24T09:00:00Z'));
    assert.equal(preview.shows(null), false);
    await preview.show('2026-12-31T09:00:00Z');
    assert.ok(existsSync(join(content, 'pages/later.md')));
    await preview.show(null);
    for (const path of ['pages/ahead.md', 'pages/later.md']) assert.equal(existsSync(join(content, path)), false, path);
    assert.ok(preview.shows(null));
  });

  // A row of a dataset editors write has a post's states, and the preview shows it at its moment,
  // a draft row as it shows a draft post (ADR 0076, ADR 0032).
  test('puts a dataset\'s rows on the timeline at their moments, and shows each only from its moment', async () => {
    const figures = { label: 'Key figures', columns: [{ name: 'quarter', type: 'string', required: true, label: 'Quarter' }, { name: 'sales', type: 'number', required: true, label: 'Sales' }], key: 'quarter' };
    files['pages/ahead.md'] = sourcePost({ title: 'Ahead', status: 'scheduled', date: '2026-12-24T09:00:00Z' }, 'Words.');
    files['datasets/figures.csv'] = 'quarter,sales,_status,_date\n2026-Q1,10,published,\n2026-Q2,11,draft,\n2026-Q3,12,scheduled,2026-12-24T09:00:00Z\n2026-Q4,13,draft,2026-12-31T09:00:00Z\n';
    const preview = runner({ ...site, datasets: { figures } });
    await preview.refresh();
    assert.deepEqual(preview.timeline(), [
      { at: null, posts: [] },
      { at: '2026-12-24T09:00:00Z', posts: [{ title: 'Ahead', file: 'pages/ahead.md' }], datasets: [{ name: 'figures', label: 'Key figures', rows: 1 }] },
      { at: '2026-12-31T09:00:00Z', posts: [], datasets: [{ name: 'figures', label: 'Key figures', rows: 1 }] },
    ]);
    await preview.show(null);
    assert.equal(read('datasets/figures.csv'), 'quarter,sales\n2026-Q1,10\n2026-Q2,11\n');
    await preview.show('2026-12-24T09:00:00Z');
    assert.equal(read('datasets/figures.csv'), 'quarter,sales\n2026-Q1,10\n2026-Q2,11\n2026-Q3,12\n');
    await preview.show('2026-12-31T09:00:00Z');
    assert.equal(read('datasets/figures.csv'), 'quarter,sales\n2026-Q1,10\n2026-Q2,11\n2026-Q3,12\n2026-Q4,13\n');
  });

  // A post that waits for another's publishing, by the same rules as the intake (ADR 0076).
  describe('a post that waits for triggers', () => {
    const waitsFor = (words, extra = []) => [[...extra, { published: [[{ words }]], since: '2026-11-01T00:00:00Z' }]];
    const waiter = (title, triggers) => sourcePost({ title, status: 'scheduled', triggers }, 'Words.');

    test('goes out on the timeline when the post it waits for does, a chain of them too, and shows there', async () => {
      files['pages/b.md'] = sourcePost({ title: 'Bridge opening', status: 'scheduled', date: '2026-11-06T12:00:00Z' }, 'Words.');
      files['pages/a.md'] = waiter('After the bridge', waitsFor('bridge'));
      files['pages/c.md'] = waiter('Chained', waitsFor('after'));
      const preview = runner();
      await preview.refresh();
      assert.deepEqual(preview.timeline(), [
        { at: null, posts: [] },
        { at: '2026-11-06T12:00:00Z', posts: [{ title: 'After the bridge', file: 'pages/a.md' }, { title: 'Bridge opening', file: 'pages/b.md' }, { title: 'Chained', file: 'pages/c.md' }] },
      ]);
      assert.deepEqual(preview.waiting(), []);
      await preview.show(null);
      for (const path of ['pages/after-the-bridge.md', 'pages/bridge-opening.md', 'pages/chained.md']) assert.equal(existsSync(join(content, path)), false, path);
      assert.equal(preview.moment('2026-11-07T12:00:00Z'), '2026-11-06T12:00:00Z', 'four days ahead stands at the bridge\'s moment');
      await preview.show('2026-11-06T12:00:00Z');
      for (const path of ['pages/after-the-bridge.md', 'pages/bridge-opening.md', 'pages/chained.md']) assert.ok(existsSync(join(content, path)), path);
      assert.deepEqual(preview.at('/pages/after-the-bridge/', '2026-11-06T12:00:00Z'), { kind: 'post', file: 'pages/a.md', title: 'After the bridge', status: 'scheduled', at: '2026-11-06T12:00:00Z', refusals: [] });
    });

    test('with a moment of its own among its triggers, is placed at it, what the timeline does not know of taken as on time', async () => {
      files['pages/a.md'] = waiter('Assumed', [[{ moment: '2026-11-10T09:00:00Z' }], ...waitsFor('nobody')]);
      const preview = runner();
      await preview.refresh();
      assert.deepEqual(preview.timeline(), [{ at: null, posts: [] }, { at: '2026-11-10T09:00:00Z', posts: [{ title: 'Assumed', file: 'pages/a.md', assumed: true }] }]);
      await preview.show('2026-11-10T09:00:00Z');
      assert.ok(existsSync(join(content, 'pages/assumed.md')));
      assert.equal(preview.at('/pages/assumed/', '2026-11-10T09:00:00Z').assumed, true);
    });

    test('with none, is not on the timeline, but listed as waiting with what it waits for, and shown as a draft is', async () => {
      files['pages/a.md'] = waiter('Unknown', [[{ moment: '2026-11-01T09:00:00Z' }], ...waitsFor('nobody')]);
      const preview = runner();
      await preview.refresh();
      assert.deepEqual(preview.timeline(), [{ at: null, posts: [] }]);
      assert.deepEqual(preview.waiting(), [{ title: 'Unknown', file: 'pages/a.md', triggers: [[{ moment: '2026-11-01T09:00:00Z', happened: true }], [{ published: [[{ words: 'nobody' }]], since: '2026-11-01T00:00:00Z', happened: false }]] }]);
      await preview.show(null);
      assert.ok(existsSync(join(content, 'pages/unknown.md')));
      assert.deepEqual(preview.at('/pages/unknown/'), { kind: 'post', file: 'pages/a.md', title: 'Unknown', status: 'scheduled', at: null, refusals: [] });
    });
  });

  test('takes a moment asked for to the one on the timeline the site then stands at, and one passed to now', async () => {
    files['pages/ahead.md'] = sourcePost({ title: 'Ahead', status: 'scheduled', date: '2026-12-24T09:00:00Z' }, 'Words.');
    const preview = runner();
    await preview.refresh();
    assert.equal(preview.moment('2026-12-24T09:00:00Z'), '2026-12-24T09:00:00Z');
    assert.equal(preview.moment('2027-06-01T00:00:00Z'), '2026-12-24T09:00:00Z');
    assert.equal(preview.moment('2026-12-01T00:00:00Z'), null);
    assert.equal(preview.moment('2026-01-01T00:00:00Z'), null);
    for (const asked of [null, undefined, 'now', 'not a moment', 42]) assert.equal(preview.moment(asked), null, String(asked));
  });

  test('says a moment\'s version, which changes only where what it shows does', async () => {
    files['pages/ahead.md'] = sourcePost({ title: 'Ahead', status: 'scheduled', date: '2026-12-24T09:00:00Z' }, 'Words.');
    const preview = runner();
    const now = await preview.prepare(null);
    const then = await preview.prepare('2026-12-24T09:00:00Z');
    assert.equal(typeof now, 'string');
    assert.notEqual(now, then);
    assert.equal(preview.version(null), now);
    // A draft with a moment after both changes neither.
    await preview.take({ path: 'pages/far.md', fields: { title: 'Far', status: 'draft', date: '2027-01-01T00:00:00Z' } });
    assert.equal(await preview.prepare(null), now);
    assert.equal(await preview.prepare('2026-12-24T09:00:00Z'), then);
    // A draft without one changes both.
    await preview.take({ path: 'pages/near.md', fields: { title: 'Near' } });
    assert.notEqual(await preview.prepare(null), now);
    assert.notEqual(await preview.prepare('2026-12-24T09:00:00Z'), then);
  });

  test('a saved post it refuses leaves the rest standing, and is known by where its page would be', async () => {
    files['pages/broken.md'] = sourcePost({ title: 'A <b>bold</b> title', slug: 'broken', status: 'draft' }, 'Words.');
    files['pages/waiting.md'] = sourcePost({ title: 'Waiting', status: 'draft' }, 'Words.');
    const preview = runner();
    await preview.show(null);
    assert.ok(existsSync(join(content, 'pages/live.md')));
    assert.ok(existsSync(join(content, 'pages/waiting.md')));
    assert.equal(existsSync(join(content, 'pages/broken.md')), false);
    for (const path of ['/pages/broken/', '/pages/broken']) {
      const about = preview.at(path);
      assert.equal(about?.file, 'pages/broken.md', path);
      assert.equal(about.title, 'A <b>bold</b> title');
      assert.deepEqual(about.refusals.map(({ field, name }) => [field?.name, name]), [['title', 'refusal.title-markup']]);
    }
    assert.deepEqual(preview.at('/pages/waiting/'), { kind: 'post', file: 'pages/waiting.md', title: 'Waiting', status: 'draft', at: null, refusals: [] });
    assert.equal(preview.at('/pages/nowhere/'), null);
  });

  // What the toolbar in a tab of its own says of a page, and where it leads (ADR 0032).
  // A publishing set, by the same rules as the intake (ADR 0084).
  describe('a publishing set', () => {
    const together = (...ids) => JSON.stringify({ sets: [{ members: ids.map((post) => ({ post })) }] });

    test('shows each member on the timeline at the set\'s moment, and nowhere before', async () => {
      files['publishing-sets.json'] = together('reportreport', 'pressrelease');
      files['pages/reportreport.md'] = sourcePost({ title: 'The report', status: 'scheduled', date: '2026-11-10T08:00:00Z' }, 'Words.');
      files['pages/pressrelease.md'] = sourcePost({ title: 'The press release', status: 'published' }, 'Words.');
      files['pages/otherotherot.md'] = sourcePost({ title: 'Later', status: 'scheduled', date: '2026-11-10T09:00:00Z' }, 'Words.');
      const preview = runner();
      await preview.refresh();
      assert.deepEqual(preview.timeline(), [
        { at: null, posts: [] },
        { at: '2026-11-10T08:00:00Z', posts: [{ title: 'The press release', file: 'pages/pressrelease.md' }, { title: 'The report', file: 'pages/reportreport.md' }] },
        { at: '2026-11-10T09:00:00Z', posts: [{ title: 'Later', file: 'pages/otherotherot.md' }] },
      ]);
      await preview.show(null);
      assert.equal(existsSync(join(content, 'pages/the-press-release.md')), false);
      await preview.show('2026-11-10T08:00:00Z');
      for (const path of ['pages/the-press-release.md', 'pages/the-report.md']) assert.ok(existsSync(join(content, path)), path);
      assert.deepEqual(preview.at('/pages/the-press-release/', '2026-11-10T08:00:00Z'), { kind: 'post', file: 'pages/pressrelease.md', title: 'The press release', status: 'scheduled', at: '2026-11-10T08:00:00Z', refusals: [] });
    });

    test('knows a member a draft holds back by the member that holds it, which the toolbar names', async () => {
      files['publishing-sets.json'] = together('reportreport', 'pressrelease');
      files['pages/reportreport.md'] = sourcePost({ title: 'The report', status: 'draft' }, 'Words.');
      files['pages/pressrelease.md'] = sourcePost({ title: 'The press release', status: 'published' }, 'Words.');
      const preview = runner();
      await preview.refresh();
      assert.deepEqual(preview.timeline(), [{ at: null, posts: [] }]);
      assert.deepEqual(preview.at('/pages/the-press-release/'), { kind: 'post', file: 'pages/pressrelease.md', title: 'The press release', status: 'published', at: null, refusals: [], heldBy: { file: 'pages/reportreport.md', id: 'reportreport', type: 'post', title: 'The report', why: 'draft', at: null } });
    });
  });

  test('knows each page by what it is built from, a post with its status and the moment it waits for, or a term, its later pages too', async () => {
    const described = {
      ...site,
      types: { ...site.types, post: { ...site.types.post, fields: { image: {}, topics: { taxonomy: 'topic' } } } },
      taxonomies: { topic: { label: 'Topic', plural: 'Topics', collection: 'topics', address: '/topics/{slug}/' } },
    };
    files['pages/waiting.md'] = sourcePost({ title: 'Waiting', status: 'draft', topics: ['tttttttttttt'] }, 'Words.');
    files['pages/ahead.md'] = sourcePost({ title: 'Ahead', status: 'scheduled', date: '2026-12-24T09:00:00Z' }, 'Words.');
    files['pages/passed.md'] = sourcePost({ title: 'Passed', status: 'scheduled', date: '2026-11-01T08:00:00Z' }, 'Words.');
    files['topics/tttttttttttt.json'] = JSON.stringify({ name: 'Harbours', slug: 'harbours' });
    const preview = runner(described);
    await preview.refresh();
    assert.deepEqual(preview.at('/pages/live/'), { kind: 'post', file: 'pages/live.md', title: 'Live', status: 'published', at: null, refusals: [] });
    assert.deepEqual(preview.at('/pages/waiting/'), { kind: 'post', file: 'pages/waiting.md', title: 'Waiting', status: 'draft', at: null, refusals: [] });
    // A post ahead has no page now, and at its moment is still scheduled, for it is not out yet.
    assert.equal(preview.at('/pages/ahead/'), null);
    await preview.prepare('2026-12-24T09:00:00Z');
    assert.deepEqual(preview.at('/pages/ahead/', '2026-12-24T09:00:00Z'), { kind: 'post', file: 'pages/ahead.md', title: 'Ahead', status: 'scheduled', at: '2026-12-24T09:00:00Z', refusals: [] });
    assert.deepEqual(preview.at('/pages/live/', '2026-12-24T09:00:00Z')?.status, 'published');
    assert.deepEqual(preview.at('/pages/passed/'), { kind: 'post', file: 'pages/passed.md', title: 'Passed', status: 'published', at: null, refusals: [] });
    assert.deepEqual(preview.at('/topics/harbours/'), { kind: 'term', file: 'topics/tttttttttttt.json', title: 'Harbours', refusals: [] });
    // A list's later pages are its post's, or its term's.
    assert.equal(preview.at('/pages/live/page/2/')?.file, 'pages/live.md');
    assert.equal(preview.at('/topics/harbours/page/3/')?.file, 'topics/tttttttttttt.json');
    assert.equal(preview.at('/pages/nowhere/page/2/'), null);
    assert.equal(preview.at('/'), null);
  });

  // The start page an Admin chose is the post's page, at /, which the toolbar leads to the post's
  // form from, its list's later pages too, and so is a draft chosen, as the preview shows it.
  test('knows the start page by the post an Admin chose for it, whatever its status, its later pages too', async () => {
    files['pages/front.md'] = sourcePost({ title: 'Front', slug: 'front', status: 'draft' }, 'Words.');
    files['settings.json'] = JSON.stringify({ startPage: { page: 'front' } });
    const preview = runner();
    await preview.show(null);
    const chosen = { kind: 'post', file: 'pages/front.md', title: 'Front', status: 'draft', at: null, refusals: [] };
    assert.deepEqual(preview.at('/'), chosen);
    assert.deepEqual(preview.at('/page/2/'), chosen);
    assert.equal(preview.at('/pages/front/'), null);
    assert.ok(existsSync(join(content, 'start.post.md')));
  });

  // The pane beside the chosen page's form shows the page where the site has it, at /.
  test('gives the pane the start page\'s address for the form of the post an Admin chose for it', async () => {
    files['pages/front.md'] = sourcePost({ title: 'Front', slug: 'front', status: 'published' }, 'Words.');
    files['settings.json'] = JSON.stringify({ startPage: { page: 'front' } });
    const shown = await runner().take({ path: 'pages/front.md', fields: { title: 'Front', slug: 'front', body: 'Other words.' } });
    assert.deepEqual(shown, { address: '/', refusals: [], moment: null });
  });

  // A post of a type without an address, an insert, has a page of the preview's own, its body
  // drawn by the site's design, which the pane shows while it is edited (ADR 0082).
  test('gives the pane a page of the preview\'s own for a post of a type without an address, which the toolbar knows it by', async () => {
    const preview = runner();
    const shown = await preview.take({ path: 'notes/new-note.md', fields: { title: 'Join us', body: 'Words of mine.' } });
    assert.deepEqual(shown, { address: '/_konzilo/preview/insert/notes/join-us/', refusals: [], moment: null });
    await preview.show(null);
    assert.match(read('notes/join-us.md'), /Words of mine\./);
    assert.deepEqual(preview.at('/_konzilo/preview/insert/notes/join-us/'), { kind: 'post', file: 'notes/new-note.md', title: 'Join us', status: 'draft', at: null, refusals: [] });
  });

  // The editor's link to the live preview leads from a saved post's form to its page, whether or
  // not the pane beside the form has shown it (ADR 0032).
  test('gives a saved post\'s page at the moment it goes out, where it would be for one it refuses, and none for a post it does not hold', async () => {
    files['pages/ahead.md'] = sourcePost({ title: 'Ahead', status: 'scheduled', date: '2026-12-24T09:00:00Z' }, 'Words.');
    files['pages/broken.md'] = sourcePost({ title: 'A <b>bold</b> title', slug: 'broken', status: 'draft' }, 'Words.');
    files['notes/a-note.md'] = sourcePost({ title: 'Join us', status: 'published' }, 'Words.');
    const preview = runner();
    await preview.refresh();
    assert.deepEqual(await preview.postPage('pages/live.md'), { address: '/pages/live/', moment: null, title: 'Live', refusals: [] });
    assert.deepEqual(await preview.postPage('pages/ahead.md'), { address: '/pages/ahead/', moment: '2026-12-24T09:00:00Z', title: 'Ahead', refusals: [] });
    const refused = await preview.postPage('pages/broken.md');
    assert.equal(refused.address, '/pages/broken/');
    assert.deepEqual(refused.refusals.map(({ field, name }) => [field?.name, name]), [['title', 'refusal.title-markup']]);
    assert.equal((await preview.postPage('notes/a-note.md')).address, '/_konzilo/preview/insert/notes/join-us/');
    assert.equal(await preview.postPage('pages/nowhere.md'), null);
  });

  test('gives a saved post\'s page in the language asked for where it is written in it, else in the main language', async () => {
    const two = siteDescription(several);
    const [main, other] = two.languages.map(({ tag }) => tag);
    files = {
      [`pages/${main}/both.md`]: sourcePost({ title: 'Båda', slug: 'bada', status: 'published' }, 'Ord.'),
      [`pages/${other}/both.md`]: sourcePost({ title: 'Both', slug: 'both', status: 'published' }, 'Words.'),
      [`pages/${main}/alone.md`]: sourcePost({ title: 'Ensam', slug: 'ensam', status: 'published' }, 'Ord.'),
    };
    const preview = runner(several);
    await preview.refresh();
    assert.match((await preview.postPage(`pages/${other}/both.md`)).address, /\/both\/$/);
    assert.match((await preview.postPage(`pages/${main}/both.md`)).address, /\/bada\/$/);
    assert.match((await preview.postPage(`pages/${other}/alone.md`)).address, /\/ensam\/$/);
  });

  // The 404 page is built from the one post an Admin chose for it, which the toolbar leads to.
  test('knows the 404 page by the post an Admin chose for it, whatever its status, in each language, and none where none is chosen', async () => {
    files['pages/gone.md'] = sourcePost({ title: 'Not here', slug: 'gone', status: 'draft' }, 'Words.');
    files['settings.json'] = JSON.stringify({ notFound: { page: 'gone' } });
    const preview = runner();
    await preview.refresh();
    const chosen = { kind: 'post', file: 'pages/gone.md', title: 'Not here', status: 'draft', at: null, refusals: [] };
    assert.deepEqual(preview.notFoundAt('/pages/nowhere/'), chosen);
    assert.deepEqual(preview.notFoundAt('/'), chosen);
    delete files['settings.json'];
    const none = runner();
    await none.refresh();
    assert.equal(none.notFoundAt('/pages/nowhere/'), null);

    const translated = makeFolder();
    content = translated;
    files = {
      'pages/sv-SE/gone.md': sourcePost({ title: 'Inte här', slug: 'borta', status: 'published' }, 'Ord.'),
      'pages/en-GB/gone.md': sourcePost({ title: 'Not here', slug: 'gone', status: 'draft' }, 'Words.'),
      'settings.json': JSON.stringify({ notFound: { page: 'gone' } }),
    };
    const inTwo = runner(several);
    await inTwo.refresh();
    assert.equal(inTwo.notFoundAt('/sv/nowhere/')?.file, 'pages/sv-SE/gone.md');
    assert.equal(inTwo.notFoundAt('/nowhere/')?.file, 'pages/sv-SE/gone.md', 'below no prefix, the main language\'s');
    assert.equal(inTwo.notFoundAt('/en/nowhere/')?.file, 'pages/en-GB/gone.md');
  });

  test('brings a save in at the next refresh, and reads the source again only once it or a draft has changed', async () => {
    let head = 1;
    let reads = 0;
    const preview = previewRunner({
      site,
      content,
      now: () => new Date(moment),
      images: async () => namedImages(),
      source: {
        refresh: async () => {},
        head: () => `commit-${head}`,
        files: () => {
          reads += 1;
          return Object.entries(files).map(([path, contents]) => ({ path, contents }));
        },
        originals: () => [],
      },
    });
    await preview.refresh();
    await preview.refresh();
    assert.equal(reads, 1);
    files['pages/saved.md'] = sourcePost({ title: 'Saved', status: 'draft' }, 'Words.');
    head = 2;
    await preview.refresh();
    assert.equal(reads, 2);
    await preview.show(null);
    assert.ok(existsSync(join(content, 'pages/saved.md')));
    await preview.take({ path: 'pages/one.md', fields: { title: 'One' } });
    await preview.refresh();
    assert.equal(reads, 3);
    moment = '2026-11-03T12:16:00Z';
    await preview.refresh();
    assert.equal(reads, 4);
    await preview.show(null);
    assert.equal(existsSync(join(content, 'pages/one.md')), false, 'a draft left for a while goes');
  });

  test('a saved draft whose check breaks leaves the rest of the preview as it was before every draft was shown', async () => {
    files['pages/odd.md'] = sourcePost({ title: 'Odd', status: 'draft', image: { src: '/media/breaks.png', alt: 'A picture' } }, 'Words.');
    const warned = [];
    const preview = previewRunner({
      site,
      content,
      now: () => new Date(moment),
      warn: (line) => warned.push(line),
      images: async () => {
        const named = namedImages();
        return (path) => {
          if (path.includes('breaks')) throw new Error('the check broke');
          return named(path);
        };
      },
      source: {
        refresh: async () => {},
        head: () => 'a-commit',
        files: () => Object.entries(files).map(([path, contents]) => ({ path, contents })),
        originals: () => [{ path: 'media/breaks.png', contents: () => Buffer.from('') }],
      },
    });
    const shown = await preview.take({ path: 'pages/one.md', fields: { title: 'One' } });
    assert.deepEqual(shown, { address: '/pages/one/', refusals: [], moment: null });
    await preview.show(null);
    assert.ok(existsSync(join(content, 'pages/live.md')));
    assert.equal(existsSync(join(content, 'pages/odd.md')), false);
    assert.equal(warned.filter((line) => /pages\/odd\.md could not be read, .* the check broke/.test(line)).length, 1, warned.join('\n'));
  });

  test('a draft nested deeper than any site reads is refused at its block, its last good page stays, and nothing breaks', async () => {
    const warned = [];
    const preview = previewRunner({ site, content, now: () => new Date(moment), warn: (line) => warned.push(line), images: async () => namedImages(), source: { refresh: async () => {}, head: () => 'a-commit', files: () => Object.entries(files).map(([path, contents]) => ({ path, contents })), originals: () => [] } });
    const path = 'pages/one.md';
    assert.deepEqual((await preview.take({ path, fields: { title: 'One', body: 'Words.' } })).refusals, []);
    await preview.show(null);
    const shown = await preview.take({ path, fields: { title: 'One', body: `First.\n\n${'> '.repeat(1200)}Deep` } });
    assert.deepEqual(shown.refusals.map(({ name, block }) => [name, block.path]), [['refusal.body-deep', '2']]);
    await preview.show(null);
    assert.match(read(path), /Words\./);
    assert.ok(existsSync(join(content, 'pages/live.md')));
    assert.ok(!warned.some((line) => /could not be read|every saved post/.test(line)), warned.join('\n'));
  });

  test('a draft gets a page and an address, and its source file need not exist', async () => {
    const preview = runner();
    const shown = await preview.take({ path: 'pages/new-one.md', fields: { title: 'New one', body: 'Words of mine.' } });
    assert.deepEqual(shown, { address: '/pages/new-one/', refusals: [], moment: null });
    await preview.show(null);
    assert.match(read('pages/new-one.md'), /Words of mine\./);
  });

  // The pane shows the moment just after the post being edited goes out (ADR 0032).
  test('gives the pane the moment a draft goes out, now for one out already or without one, and follows it as it changes', async () => {
    files['pages/ahead.md'] = sourcePost({ title: 'Ahead', status: 'scheduled', date: '2026-12-24T09:00:00Z' }, 'Words.');
    const preview = runner();
    assert.deepEqual(await preview.take({ path: 'pages/ahead.md', fields: { title: 'Ahead', status: 'scheduled', date: '2026-12-24T09:00:00Z' } }), { address: '/pages/ahead/', refusals: [], moment: '2026-12-24T09:00:00Z' });
    assert.equal((await preview.take({ path: 'pages/ahead.md', fields: { title: 'Ahead', status: 'scheduled', date: '2027-02-01T10:00:00Z' } })).moment, '2027-02-01T10:00:00Z');
    assert.deepEqual(preview.timeline().map(({ at }) => at), [null, '2027-02-01T10:00:00Z'], 'the unsaved moment, in place of the saved one');
    assert.equal((await preview.take({ path: 'pages/ahead.md', fields: { title: 'Ahead', status: 'draft' } })).moment, null);
    assert.equal((await preview.take({ path: 'pages/live.md', fields: { title: 'Live', status: 'published', date: '2026-10-01T10:00:00Z' } })).moment, null);
    // What cannot be published is said as the post is checked at its own moment, where it has no
    // page yet: the last good one, the draft's, stays.
    const refused = await preview.take({ path: 'pages/ahead.md', fields: { title: '', status: 'scheduled', date: '2026-12-24T09:00:00Z' } });
    assert.deepEqual([refused.address, refused.moment, refused.due], ['/pages/ahead/', null, '2026-12-24T09:00:00Z']);
    assert.ok(refused.refusals.some(({ field }) => field?.name === 'title'), JSON.stringify(refused.refusals));
  });

  // The dev server has the page in the pane drawn again before the pane hears of its draft's new
  // moment, at the address of the moment the draft has left (ADR 0032).
  describe('the page in a pane', () => {
    const CHRISTMAS = '2026-12-24T09:00:00Z';
    const LATER = '2027-02-01T10:00:00Z';
    const ahead = (more = {}) => ({ path: 'pages/ahead.md', fields: { title: 'Ahead', status: 'scheduled', date: CHRISTMAS, ...more } });
    const at = (moment, staying = null) => ({ moment, coming: null, staying });
    // The content folder made to show what the frame of the pane whose address names `moment` is
    // shown.
    const showInFrame = async (preview, address, moment, file = null) => {
      const scene = await preview.pane(address, moment, file);
      return preview.show(scene.moment, scene.coming, scene.staying);
    };
    const REFUSED = { title: 'A <b>bold</b> title', slug: 'ahead' };

    test('is known by the address and the moment it was given, with the moment its post goes out as its draft now stands', async () => {
      const preview = runner();
      assert.equal(await preview.pane('/pages/ahead/', CHRISTMAS), null, 'no draft has a page there yet');
      let given = CHRISTMAS;
      await preview.take(ahead());
      assert.deepEqual(await preview.pane('/pages/ahead/', CHRISTMAS), at(CHRISTMAS));
      for (const date of [LATER, '2026-11-20T10:00:00Z']) {
        await preview.take(ahead({ date }));
        assert.deepEqual(await preview.pane('/pages/ahead/', given), at(date), date);
        given = date;
      }
      await preview.take(ahead({ status: 'draft', date: undefined }));
      assert.deepEqual(await preview.pane('/pages/ahead/', given), at(null), 'a draft without a moment shows from now');
      assert.deepEqual(await preview.pane('/pages/ahead/page/2/', given), at(null), 'a list\'s later page is its post\'s');
      assert.equal(await preview.pane('/pages/ahead/', '2031-01-01T09:00:00Z'), null, 'a moment no pane was given');
      assert.equal(await preview.pane('/pages/live/', null), null, 'a page no pane shows');
    });

    test('is known no more by an address its draft has left', async () => {
      const preview = runner();
      await preview.take(ahead());
      await preview.take(ahead({ slug: 'further-ahead' }));
      assert.equal(await preview.pane('/pages/ahead/', CHRISTMAS), null);
      assert.deepEqual(await preview.pane('/pages/further-ahead/', CHRISTMAS), at(CHRISTMAS));
    });

    test('is each form\'s own where two posts have one address at different moments, whichever was changed last', async () => {
      const preview = runner();
      const other = (more = {}) => ({ path: 'pages/other.md', fields: { title: 'Ahead', status: 'draft', ...more } });
      assert.deepEqual(await preview.take(ahead()), { address: '/pages/ahead/', refusals: [], moment: CHRISTMAS });
      assert.deepEqual(await preview.take(other()), { address: '/pages/ahead/', refusals: [], moment: null });
      for (const change of [null, ahead({ body: 'Changed.' }), other({ body: 'Changed.' })]) {
        if (change) await preview.take(change);
        assert.deepEqual(await preview.pane('/pages/ahead/', CHRISTMAS), at(CHRISTMAS), 'the scheduled post\'s');
        assert.deepEqual(await preview.pane('/pages/ahead/', null), at(null), 'the draft\'s');
      }
      await preview.take(ahead({ date: LATER }));
      assert.deepEqual(await preview.pane('/pages/ahead/', CHRISTMAS), at(LATER), 'the scheduled post\'s, moved');
      assert.deepEqual(await preview.pane('/pages/ahead/', null), at(null), 'the draft\'s, which has not moved');
    });

    test('is of the post last given its address and moment, where another had them before', async () => {
      const preview = runner();
      await preview.take(ahead());
      await preview.take(ahead({ date: LATER }));
      await preview.take({ path: 'pages/after.md', fields: { title: 'After', slug: 'ahead', status: 'scheduled', date: CHRISTMAS } });
      await preview.take({ path: 'pages/after.md', fields: { title: 'After', slug: 'ahead', status: 'scheduled', date: '2027-05-01T09:00:00Z' } });
      assert.deepEqual(await preview.pane('/pages/ahead/', CHRISTMAS), at('2027-05-01T09:00:00Z'));
      assert.deepEqual(await preview.pane('/pages/ahead/', LATER), at(LATER));
    });

    test('is forgotten once a thousand others have been given since', async () => {
      const preview = runner();
      await preview.take(ahead());
      const given = (minute) => new Date(Date.UTC(2028, 0, 1, 0, minute)).toISOString().replace('.000Z', 'Z');
      for (let minute = 0; minute < 1000; minute += 1) await preview.take({ path: 'pages/typed.md', fields: { title: 'Typed', status: 'scheduled', date: given(minute) } });
      assert.equal(await preview.pane('/pages/ahead/', CHRISTMAS), null);
      assert.deepEqual(await preview.pane('/pages/typed/', given(0)), at(given(999)));
    });

    test('follows its publishing set\'s moment, whichever member has moved it', async () => {
      files['publishing-sets.json'] = JSON.stringify({ sets: [{ members: [{ post: 'ahead' }, { post: 'beside' }] }] });
      files['pages/beside.md'] = sourcePost({ title: 'Beside', status: 'scheduled', date: '2027-01-10T09:00:00Z' }, 'Words.');
      const preview = runner();
      assert.equal((await preview.take(ahead())).moment, '2027-01-10T09:00:00Z');
      await preview.take({ path: 'pages/beside.md', fields: { title: 'Beside', status: 'scheduled', date: '2027-03-01T09:00:00Z' } });
      assert.deepEqual(await preview.pane('/pages/ahead/', '2027-01-10T09:00:00Z'), at('2027-03-01T09:00:00Z'));
    });

    // Clearing the date is a step on the way to another, and the post is out at no other moment.
    test('stays as it was last good, at its moment, while its draft is refused and has no page at the one it names', async () => {
      const preview = runner();
      await preview.take(ahead({ body: 'Good words.' }));
      const refused = {
        'its date cleared': [ahead({ date: undefined, body: 'Later words.' }), null],
        'its title refused, and moved later': [ahead({ title: 'A <b>bold</b> title', slug: 'ahead', date: LATER }), LATER],
        'its title refused, and a draft': [ahead({ title: 'A <b>bold</b> title', slug: 'ahead', status: 'draft', date: undefined }), null],
      };
      for (const [what, [draft, due]] of Object.entries(refused)) {
        const answered = await preview.take(draft);
        assert.ok(answered.refusals.length > 0, what);
        assert.deepEqual([answered.address, answered.moment, answered.due], ['/pages/ahead/', CHRISTMAS, due], what);
        assert.deepEqual(await preview.pane('/pages/ahead/', CHRISTMAS), at(CHRISTMAS, 'pages/ahead.md'), what);
        // Another form's draft has every moment run again.
        await preview.take({ path: 'pages/beside.md', fields: { title: `Beside, ${what}`, status: 'draft' } });
        await showInFrame(preview, '/pages/ahead/', CHRISTMAS);
        assert.match(read('pages/ahead.md'), /Good words\./, what);
        await preview.show(null);
        assert.equal(existsSync(join(content, 'pages/ahead.md')), false, `${what}, and nowhere else`);
      }
      const moved = await preview.take(ahead({ date: LATER, body: 'Better words.' }));
      assert.deepEqual(moved, { address: '/pages/ahead/', refusals: [], moment: LATER });
      assert.deepEqual(await preview.pane('/pages/ahead/', CHRISTMAS), at(LATER));
      await preview.show(LATER);
      assert.match(read('pages/ahead.md'), /Better words\./);
    });

    test('stays while the draft of a post that is out is refused and scheduled', async () => {
      const preview = runner();
      await preview.show(null);
      await preview.take({ path: 'pages/live.md', fields: { title: 'Live', status: 'published', body: 'Good words.' } });
      await preview.show(null);
      const { address, moment, refusals } = await preview.take({ path: 'pages/live.md', fields: { title: 'A <b>bold</b> title', slug: 'live', status: 'scheduled', date: LATER } });
      assert.deepEqual([address, refusals.length > 0], ['/pages/live/', true]);
      await showInFrame(preview, address, moment);
      assert.match(read('pages/live.md'), /Good words\./);
    });

    // A tab says why a refused draft has no page (ADR 0032): the page that stays is the pane's alone.
    test('stays in its pane alone: a tab is told that the draft is refused, and the timeline has the moment it names', async () => {
      const refusedAt = (preview, moment) => preview.at('/pages/ahead/', moment)?.refusals.length > 0;
      const preview = runner();
      await preview.take(ahead({ status: 'draft', date: undefined, body: 'Good words.' }));
      const { address, moment, due } = await preview.take(ahead({ ...REFUSED, date: LATER }));
      assert.deepEqual([address, moment, due], ['/pages/ahead/', null, LATER]);
      assert.deepEqual(preview.timeline().map(({ at: one }) => one), [null, LATER]);
      await preview.prepare(LATER);
      assert.equal(refusedAt(preview, LATER), true, 'at the moment the link leads to');
      await preview.show(null);
      assert.equal(existsSync(join(content, 'pages/ahead.md')), false, 'and now has no page of it');
      await showInFrame(preview, address, moment);
      assert.match(read('pages/ahead.md'), /Good words\./, 'but in the pane');
    });

    test('stays in its pane alone where another post goes out at the moment it had', async () => {
      files['pages/beside.md'] = sourcePost({ title: 'Beside', status: 'scheduled', date: CHRISTMAS }, 'Words.');
      const preview = runner();
      await preview.take(ahead({ body: 'Good words.' }));
      const { address, moment } = await preview.take(ahead({ date: undefined }));
      assert.deepEqual([address, moment], ['/pages/ahead/', CHRISTMAS]);
      await preview.prepare(CHRISTMAS);
      assert.ok(preview.at('/pages/ahead/', CHRISTMAS)?.refusals.length > 0, 'a tab at that moment');
      await showInFrame(preview, address, moment);
      assert.match(read('pages/ahead.md'), /Good words\./);
    });

    // Two forms may be open with one address and one moment, as where one post is given what another
    // has just let go of, whose last good page stays there. The address of the one that comes to it
    // names its own post's file, as a coming version's does.
    test('is each form\'s own where another has a page at its address and moment, whichever was answered last', async () => {
      const preview = runner();
      const other = (more = {}) => ({ path: 'pages/other.md', fields: { title: 'Ahead', status: 'scheduled', date: CHRISTMAS, body: 'Other words.', ...more } });
      const NAMED = '/pages/ahead/?konzilo-version=pages%2Fother';
      const shownIn = async (file) => {
        await showInFrame(preview, '/pages/ahead/', CHRISTMAS, file);
        return read('pages/ahead.md').trim().split('\n').at(-1);
      };
      const both = async () => [await shownIn(null), await shownIn('pages/other.md')];
      await preview.take(ahead({ body: 'Good words.' }));
      await preview.take(ahead({ date: undefined }));
      assert.deepEqual(await preview.take(other()), { address: NAMED, refusals: [], moment: CHRISTMAS });
      assert.deepEqual(await both(), ['Good words.', 'Other words.']);

      const again = await preview.take(ahead({ date: undefined, body: 'Later words.' }));
      assert.deepEqual([again.address, again.moment], ['/pages/ahead/', CHRISTMAS]);
      assert.deepEqual(await both(), ['Good words.', 'Other words.']);

      // Its own last good page stays at its own address in turn.
      const cleared = await preview.take(other({ date: undefined, body: 'Unseen words.' }));
      assert.deepEqual([cleared.address, cleared.moment], [NAMED, CHRISTMAS]);
      assert.deepEqual(await both(), ['Good words.', 'Other words.']);

      // The one that had it first goes elsewhere, and the other has the address to itself.
      await preview.take(ahead({ date: LATER }));
      assert.equal((await preview.take(other({ body: 'Last words.' }))).address, '/pages/ahead/');
      assert.equal(await shownIn(null), 'Last words.');
    });

    test('may be at the address of one whose last good page stays, whatever else goes out at that moment', async () => {
      files['pages/beside.md'] = sourcePost({ title: 'Beside', status: 'scheduled', date: CHRISTMAS }, 'Words.');
      const preview = runner();
      await preview.take(ahead({ body: 'Good words.' }));
      await preview.take(ahead({ date: undefined }));
      const { address, refusals } = await preview.take({ path: 'pages/other.md', fields: { title: 'Ahead', status: 'scheduled', date: CHRISTMAS, body: 'Other words.' } });
      assert.deepEqual([address, refusals], ['/pages/ahead/?konzilo-version=pages%2Fother', []]);
      await showInFrame(preview, '/pages/ahead/', CHRISTMAS);
      assert.match(read('pages/ahead.md'), /Good words\./);
      await showInFrame(preview, '/pages/ahead/', CHRISTMAS, 'pages/other.md');
      assert.match(read('pages/ahead.md'), /Other words\./);
    });

    test('has its address to itself again once the other form\'s draft is no longer kept', async () => {
      const preview = runner();
      await preview.take(ahead());
      await preview.take(ahead({ date: undefined }));
      moment = new Date(new Date(moment).getTime() + 16 * 60 * 1000).toISOString();
      const { address } = await preview.take({ path: 'pages/other.md', fields: { title: 'Ahead', status: 'scheduled', date: CHRISTMAS } });
      assert.equal(address, '/pages/ahead/');
    });

    test('stays while its draft is refused at the same moment, whatever moment is shown in between', async () => {
      const preview = runner();
      await preview.take(ahead({ body: 'Good words.' }));
      await preview.show(CHRISTMAS);
      const { address, moment, refusals } = await preview.take(ahead({ title: 'A <b>bold</b> title', slug: 'ahead' }));
      assert.deepEqual([address, moment, refusals.length > 0], ['/pages/ahead/', CHRISTMAS, true]);
      await preview.show(null);
      await preview.show(CHRISTMAS);
      assert.match(read('pages/ahead.md'), /Good words\./);
    });

    // The gate keeps a page it has drawn by its run's version, so two that differ have one each.
    test('is the last good one, not one before it, where its draft is refused, right, and refused again', async () => {
      for (const [when, given, shownAt] of [['scheduled', {}, CHRISTMAS], ['now', { status: 'draft', date: undefined }, null]]) {
        const preview = runner();
        const versions = [];
        for (const words of ['First words.', 'Second words.']) {
          await preview.take(ahead({ ...given, body: words }));
          await showInFrame(preview, '/pages/ahead/', shownAt);
          await preview.take(ahead({ ...given, ...REFUSED, body: words }));
          versions.push(await preview.prepare(shownAt));
          await preview.show(shownAt === null ? CHRISTMAS : null);
          await showInFrame(preview, '/pages/ahead/', shownAt);
          assert.match(read('pages/ahead.md'), new RegExp(words), when);
        }
        assert.notEqual(versions[0], versions[1], when);
      }
    });

    // A page in the pane is drawn again where the preview shows another version than it was drawn
    // from (ADR 0032), which one that shows the same files is not.
    test('is of the version it was while its draft is refused, whatever moment is shown in between, with its image, and of another once its words are', async () => {
      const preview = runner();
      const image = { image: { src: '/media/one.png', alt: 'A picture' } };
      const images = [{ name: 'one.png', data: Buffer.from('one').toString('base64') }];
      await preview.take({ ...ahead({ ...image, body: 'Good words.' }), images });
      const good = await preview.prepare(CHRISTMAS);
      for (const between of [null, CHRISTMAS]) {
        await preview.take({ ...ahead({ ...image, ...REFUSED, body: 'Later words.' }), images });
        await preview.show(between);
        assert.equal(await preview.prepare(CHRISTMAS), good, String(between));
      }
      await preview.take({ ...ahead({ ...image, body: 'Later words.' }), images });
      assert.notEqual(await preview.prepare(CHRISTMAS), good);
    });

    // What a form holds of an image not saved yet comes with each draft, and with no other.
    test('keeps the unsaved images it shows once its form has them no more, the latest forms\' up to a bound', async () => {
      const image = (name, bytes = 1) => ({ name, data: Buffer.alloc(bytes, name).toString('base64') });
      const showing = (name) => ({ image: { src: `/media/${name}`, alt: 'A picture' } });
      const preview = runner();
      await preview.take({ ...ahead(showing('one.png')), images: [image('one.png')] });
      await preview.take({ ...ahead({ ...showing('one.png'), date: undefined }), images: [image('one.png')] });
      await preview.take({ ...ahead({ ...showing('two.png'), date: undefined }), images: [image('two.png')] });
      assert.deepEqual(imageRuns.at(-1).toSorted(), ['media/one.png', 'media/two.png']);
      await preview.take({ ...ahead({ ...showing('two.png'), date: LATER }), images: [image('two.png')] });
      await preview.take(ahead({ date: LATER }));
      assert.equal(imageRuns.at(-1).includes('media/one.png'), false, 'let go once the draft has gone through');

      // Three forms, each with a photograph of 30 MB taken out while its date is cleared.
      const forms = ['first', 'second', 'third'].map((name) => (fields) => ({ path: `pages/${name}.md`, fields: { title: name, status: 'scheduled', date: CHRISTMAS, ...fields } }));
      for (const [at, form] of forms.entries()) {
        moment = `2026-11-03T12:0${at + 1}:00Z`;
        const { name } = image(`${at}.png`);
        const images = [image(name, 30 * 1024 * 1024)];
        await preview.take({ ...form(showing(name)), images });
        await preview.take({ ...form({ ...showing(name), date: undefined }), images });
        await preview.take(form({ date: undefined }));
      }
      assert.deepEqual(imageRuns.at(-1).toSorted(), ['media/1.png', 'media/2.png']);
    });

    test('is none where its draft has been refused from the first', async () => {
      const preview = runner();
      const { address, moment, refusals } = await preview.take(ahead({ title: 'A <b>bold</b> title', slug: 'ahead' }));
      assert.deepEqual([address, moment, refusals.length > 0], [null, CHRISTMAS, true]);
      assert.equal(await preview.pane('/pages/ahead/', CHRISTMAS), null);
    });
  });

  test('a draft stands in for its saved file, whatever its status', async () => {
    const preview = runner();
    const shown = await preview.take({ path: 'pages/live.md', fields: { title: 'Live', status: 'draft', body: 'Other words.' } });
    assert.equal(shown.refusals.length, 0);
    await preview.show(null);
    assert.match(read('pages/live.md'), /Other words\./);
  });

  test('a refused draft says why, by its field, and its last good page stands', async () => {
    const preview = runner();
    await preview.take({ path: 'pages/new-one.md', fields: { title: 'New one', body: 'Words of mine.' } });
    await preview.show(null);
    const before = read('pages/new-one.md');
    const shown = await preview.take({ path: 'pages/new-one.md', fields: { slug: 'new-one', body: 'Other words.' } });
    assert.ok(shown.refusals.some(({ field, reason }) => field.name === 'title' && /title/.test(reason)), JSON.stringify(shown));
    assert.equal(shown.address, '/pages/new-one/');
    // By its name and values, which the pane shows in the interface language.
    const title = shown.refusals.find(({ field }) => field.name === 'title');
    assert.deepEqual({ name: title.name, values: title.values }, { name: 'refusal.title-empty', values: {} });
    assert.equal(shown.marked, undefined);
    await preview.show(null);
    assert.equal(read('pages/new-one.md'), before);
    assert.equal(preview.at('/pages/new-one/').marked, undefined);
  });

  // A draft whose every refusal stands on a block of its body is drawn all the same, each such
  // block stood in for, so that its page follows the form (ADR 0032).
  describe('a draft refused for blocks of its body alone', () => {
    const section = { label: 'Section', form: 'container', body: 'blocks', attributes: { surface: { type: 'string', label: 'Surface', values: ['page', 'raised'], default: 'page' } } };
    const described = { ...site, components: { 'site-section': section }, types: { ...site.types, post: { ...site.types.post, elements: ['paragraph', 'heading', 'site-section'] } } };
    const path = 'pages/new-one.md';
    const bodyOf = (file) => file.split('---\n')[2].trim();

    test('is drawn with a stand-in where a refused component stands that never went through, and says which block the page marks', async () => {
      const preview = runner(described);
      const shown = await preview.take({ path, fields: { title: 'New one', body: 'Words.\n\n:::site-section{surface="dark"}\n\nMore.\n\n:::\n\nLast words.' } });
      assert.deepEqual(shown.refusals.map(({ block, line, name }) => [block.path, line, name]), [['2', 3, 'refusal.directive-value']]);
      assert.deepEqual(shown.marked, [{ path: '2', count: 1, before: false }]);
      assert.equal(shown.address, '/pages/new-one/');
      await preview.show(null);
      assert.equal(bodyOf(read(path)), `Words.\n\n${STAND_IN}\n\nLast words.`);
      assert.deepEqual(preview.at('/pages/new-one/'), { kind: 'post', file: path, title: 'New one', status: 'draft', at: null, refusals: [], marked: [{ path: '2', count: 1, before: false }] });
    });

    test('is drawn with a refused component as it last went through, while the rest of the page follows the form', async () => {
      const preview = runner(described);
      assert.equal((await preview.take({ path, fields: { title: 'New one', body: 'Words.\n\n:::site-section{surface="raised"}\n\nMore.\n\n:::' } })).marked, undefined);
      const shown = await preview.take({ path, fields: { title: 'New one', body: 'Other words.\n\n:::site-section{surface="dark"}\n\nMore, and more.\n\n:::' } });
      assert.deepEqual(shown.marked, [{ path: '2', count: 1, before: true }]);
      await preview.show(null);
      assert.equal(bodyOf(read(path)), 'Other words.\n\n:::site-section{surface="raised"}\n\nMore.\n\n:::');
      // And still, as the form goes on.
      const next = await preview.take({ path, fields: { title: 'New one', body: 'Words again.\n\n:::site-section{surface="dark"}\n\nMore, and more.\n\n:::' } });
      assert.deepEqual(next.marked, [{ path: '2', count: 1, before: true }]);
      await preview.show(null);
      assert.equal(bodyOf(read(path)), 'Words again.\n\n:::site-section{surface="raised"}\n\nMore.\n\n:::');
      // Put right, it is drawn as written, and nothing is marked.
      const right = await preview.take({ path, fields: { title: 'New one', body: 'Words again.\n\n:::site-section\n\nMore, and more.\n\n:::' } });
      assert.deepEqual([right.refusals, right.marked], [[], undefined]);
      assert.equal(preview.at('/pages/new-one/').marked, undefined);
    });

    test('draws each refused component as itself last looked, wherever it is moved while the form is open', async () => {
      const preview = runner(described);
      const part = (words, surface) => `:::site-section{surface="${surface}"}\n\n${words}\n\n:::`;
      const take = (...parts) => preview.take({ path, fields: { title: 'New one', body: parts.join('\n\n') } });
      await take(part('First.', 'raised'), part('Second.', 'page'));
      await take(part('First.', 'dark'), part('Second.', 'page'));
      assert.deepEqual((await take(part('First.', 'dark'), part('Second.', 'dim'))).marked, [{ path: '1', count: 1, before: true }, { path: '2', count: 1, before: true }]);
      // Changed places, each is drawn as itself, and never as the other last looked.
      const swapped = await take(part('Second.', 'dim'), part('First.', 'dark'));
      assert.deepEqual(swapped.marked, [{ path: '1', count: 1, before: true }, { path: '2', count: 1, before: true }]);
      await preview.show(null);
      // As the content folder holds them, a setting at its default left out.
      const second = ':::site-section\n\nSecond.\n\n:::';
      assert.equal(bodyOf(read(path)), [second, part('First.', 'raised')].join('\n\n'));
      // And back, with its last look still.
      assert.deepEqual((await take(part('First.', 'dark'), part('Second.', 'dim'))).marked, [{ path: '1', count: 1, before: true }, { path: '2', count: 1, before: true }]);
      await preview.show(null);
      assert.equal(bodyOf(read(path)), [part('First.', 'raised'), second].join('\n\n'));
    });

    // The dev server draws a page again only where the content folder changes, so the blocks to
    // mark reach the page by the answer too, which the pane tells it.
    test('answers with the blocks to mark where a draft changes only within a marked block, which leaves the content folder as it is', async () => {
      const preview = runner(described);
      const take = (setting) => preview.take({ path, fields: { title: 'New one', body: `:::site-section${setting}\n\nMore.\n\n:::\n\nLast words.` } });
      await take('{surface="raised"}');
      await preview.show(null);
      const steps = [];
      for (const setting of ['{surface="dark"}', '{surface="dark" mood="odd"}', '{surface="dark"}', '{surface="raised"}']) {
        const { marked, refusals } = await take(setting);
        steps.push([marked ?? null, refusals.length, (await preview.show(null)).changed, preview.at('/pages/new-one/').marked ?? null]);
      }
      const one = [{ path: '1', count: 1, before: true }];
      const two = [{ path: '1', count: 2, before: true }];
      assert.deepEqual(steps, [[one, 1, false, one], [two, 2, false, two], [one, 1, false, one], [null, 0, false, null]]);
    });

    test('remembers how a component last looked only while its form has been open', async () => {
      const preview = runner(described);
      await preview.take({ path, fields: { title: 'New one', body: ':::site-section{surface="raised"}\n\nMore.\n\n:::' } });
      const again = await preview.take({ path, opened: true, fields: { title: 'New one', body: ':::site-section{surface="dark"}\n\nMore.\n\n:::' } });
      assert.deepEqual(again.marked, [{ path: '1', count: 1, before: false }]);
    });

    test('marks the component a refused block stands in, and the outer of two', async () => {
      const preview = runner(described);
      const within = await preview.take({ path, fields: { title: 'New one', body: 'Words.\n\n:::site-section\n\nMore.\n\n# Deep\n\n:::' } });
      assert.deepEqual(within.refusals.map(({ block }) => block.path), ['2.2']);
      assert.deepEqual(within.marked, [{ path: '2', count: 1, before: false }]);
      const both = await preview.take({ path, fields: { title: 'New one', body: '# High\n\n::::site-section\n\n:::site-section{surface="dark"}\n:::\n\n# Deep\n\n::::' } });
      assert.deepEqual(both.refusals.map(({ block }) => block.path), ['1', '2.1', '2.2']);
      assert.deepEqual(both.marked, [{ path: '1', count: 1, before: false }, { path: '2', count: 2, before: false }]);
      assert.equal(both.marked.reduce((sum, { count }) => sum + count, 0), both.refusals.length);
    });

    test('is not drawn with a field\'s refusal beside them, and its last good page stands', async () => {
      const preview = runner(described);
      await preview.take({ path, fields: { title: 'New one', body: 'Words.' } });
      await preview.show(null);
      const before = read(path);
      const shown = await preview.take({ path, fields: { slug: 'new-one', body: 'Words.\n\n:::site-section{surface="dark"}\n:::' } });
      assert.deepEqual(shown.refusals.map(({ field, block }) => field?.name ?? block.path), ['title', '2']);
      assert.equal(shown.marked, undefined);
      assert.equal(shown.onPage, undefined, 'its last good page marks none');
      await preview.show(null);
      assert.equal(read(path), before);
      assert.equal(preview.at('/pages/new-one/').refusals.length, 2);
      assert.equal(preview.at('/pages/new-one/').marked, undefined);
    });

    test('is not drawn where drawing it breaks, which is told of, and stands refused as written', async () => {
      const warned = [];
      const preview = previewRunner({
        site: described,
        content,
        now: () => new Date(moment),
        images: async () => namedImages(),
        source: { refresh: async () => {}, head: () => 'a-commit', files: () => [], originals: () => [] },
        // A check of the site's own that breaks on what stands in for a block.
        components: (name, values, blocks) => {
          if (JSON.stringify(blocks).includes(STAND_IN)) throw new Error('the check broke');
          return [];
        },
        warn: (message) => warned.push(message),
      });
      await preview.take({ path, fields: { title: 'New one', body: 'Words.' } });
      await preview.show(null);
      const before = read(path);
      const shown = await preview.take({ path, fields: { title: 'New one', body: '::::site-section\n\n:::site-section{surface="dark"}\n:::\n\n::::' } });
      assert.deepEqual(shown.refusals.map(({ block }) => block.path), ['1.1']);
      assert.equal(shown.marked, undefined);
      assert.ok(warned.some((message) => /could not draw .* the check broke/.test(message)), JSON.stringify(warned));
      await preview.show(null);
      assert.equal(read(path), before);
    });

    // What stands in for a refused block is the live preview's alone: the build and a share link's
    // build read the source as it is saved, and refuse the post.
    test('is refused by a build of the same source, and by a share link\'s, with nothing stood in for', async () => {
      const source = { [path]: sourcePost({ title: 'New one', status: 'published' }, 'Words.\n\n:::site-section{surface="dark"}\n\nMore.\n\n:::') };
      for (const options of [{}, { share: path }]) {
        const result = run(source, described, options);
        assert.deepEqual(result.posts.map(({ file, state }) => [file, state]), [[path, 'refused']], JSON.stringify(options));
        assert.deepEqual(result.refusals.map(({ block }) => block?.path), ['2']);
        assert.equal(written(result)[path], undefined);
        assert.equal(Object.values(written(result)).some((contents) => String(contents).includes(STAND_IN)), false);
      }
    });

    test('keeps the marks of its last good page, one drawn with refused blocks, for as long as that page stands', async () => {
      const preview = runner(described);
      const drawn = await preview.take({ path, fields: { title: 'New one', body: 'Words.\n\n:::site-section{surface="dark"}\n:::' } });
      await preview.show(null);
      const before = read(path);
      const shown = await preview.take({ path, fields: { slug: 'new-one', body: 'Other words.\n\n:::site-section{surface="dark"}\n:::' } });
      assert.equal(shown.marked, undefined, 'the pane is told of none, and says the page is the last good one');
      assert.deepEqual(shown.onPage, drawn.marked, 'and of the blocks the page that stands marks');
      assert.equal(drawn.onPage, undefined, 'which are the draft\'s own where it is drawn');
      await preview.show(null);
      assert.equal(read(path), before);
      assert.deepEqual(preview.at('/pages/new-one/').marked, drawn.marked);
      // Drawn again, it is marked as it is drawn.
      const again = await preview.take({ path, fields: { title: 'New one', body: 'Other words.' } });
      assert.equal(again.marked, undefined);
      assert.equal(again.onPage, undefined);
      assert.equal(preview.at('/pages/new-one/').marked, undefined);
    });

    test('is not drawn where the type takes no stand-in, and its last good page stands', async () => {
      const strict = { ...described, types: { ...described.types, post: { ...described.types.post, elements: ['heading', 'site-section'] } } };
      const preview = runner(strict);
      await preview.take({ path, fields: { title: 'New one', body: '## A heading' } });
      await preview.show(null);
      const before = read(path);
      const shown = await preview.take({ path, fields: { title: 'New one', body: '## A heading\n\n:::site-section{surface="dark"}\n:::' } });
      assert.deepEqual(shown.refusals.map(({ block }) => block.path), ['2']);
      assert.equal(shown.marked, undefined);
      await preview.show(null);
      assert.equal(read(path), before);
    });
  });

  // What the body check gave of a refusal reaches the pane whole: the block it stands on, the
  // setting it is about, where that is written, counted in the body as the form holds it, whatever
  // the draft's other fields take of lines, and what would put it right.
  test('a refused draft keeps what the body check gave: its block, its setting with where it is written in the body, and its acts', async () => {
    const section = { label: 'Section', form: 'container', body: 'blocks', attributes: { surface: { type: 'string', label: 'Surface', values: ['page', 'raised'], default: 'page' } } };
    const described = { ...site, components: { 'site-section': section }, types: { ...site.types, post: { ...site.types.post, elements: ['paragraph', 'heading', 'site-section'], fields: { excerpt: {} } } } };
    const preview = runner(described);
    const fields = { title: 'New one', excerpt: 'Its excerpt,\non two lines.\n' };
    const setting = await preview.take({ path: 'pages/new-one.md', fields: { ...fields, body: 'Words.\n\n:::site-section{surface="dark"}\n\nMore.\n\n:::' } });
    assert.deepEqual(setting.refusals, [{
      field: null,
      block: { path: '2', name: 'site-section' },
      line: 3,
      attribute: 'surface',
      written: { line: 3, column: 17, length: 14 },
      acts: [{ act: 'set', path: '2', attribute: 'surface', value: 'page' }, { act: 'set', path: '2', attribute: 'surface', value: 'raised' }, { act: 'unset', path: '2', attribute: 'surface' }],
      name: 'refusal.directive-value',
      values: { attribute: 'surface', value: 'dark' },
      reason: 'the site cannot publish the setting ‘surface’ with the value ‘dark’; choose another',
    }]);
    const within = await preview.take({ path: 'pages/new-one.md', fields: { ...fields, body: 'Words.\n\n:::site-section\n\nMore.\n\n# Deep\n\n:::' } });
    assert.deepEqual(within.refusals.map(({ block, line, acts, name }) => ({ block, line, acts, name })), [
      { block: { path: '2.2', name: 'heading' }, line: 7, acts: [{ act: 'level', path: '2.2', level: 2 }], name: 'refusal.heading-level' },
    ]);
    assert.deepEqual(JSON.parse(JSON.stringify(setting)), setting, 'it travels as JSON');
  });

  test('tells a draft nothing of another post\'s refusal', async () => {
    files['pages/broken.md'] = sourcePost({ title: '', status: 'published' }, 'Words.');
    const shown = await runner().take({ path: 'pages/new-one.md', fields: { title: 'New one' } });
    assert.deepEqual(shown.refusals, []);
  });

  test('two people\'s drafts stay side by side, until one has been left for a while', async () => {
    const preview = runner();
    await preview.take({ path: 'pages/one.md', fields: { title: 'One' } });
    await preview.take({ path: 'pages/two.md', fields: { title: 'Two' } });
    await preview.show(null);
    assert.ok(existsSync(join(content, 'pages/one.md')));
    assert.ok(existsSync(join(content, 'pages/two.md')));
    moment = '2026-11-03T12:16:00Z';
    await preview.take({ path: 'pages/two.md', fields: { title: 'Two' } });
    await preview.show(null);
    assert.equal(existsSync(join(content, 'pages/one.md')), false);
    assert.ok(existsSync(join(content, 'pages/two.md')));
  });

  test('leaves a file that has not changed alone', async () => {
    const preview = runner();
    await preview.take({ path: 'pages/one.md', fields: { title: 'One' } });
    await preview.show(null);
    const before = read('pages/live.md');
    await preview.take({ path: 'pages/one.md', fields: { title: 'One again' } });
    assert.deepEqual(await preview.show(null), { changed: true });
    assert.equal(read('pages/live.md'), before);
    assert.deepEqual(await preview.show(null), { changed: false }, 'nothing new to write');
  });

  test('asks the source each run, one run at a time', async () => {
    const preview = runner();
    const both = await Promise.all([
      preview.take({ path: 'pages/one.md', fields: { title: 'One' } }),
      preview.take({ path: 'pages/two.md', fields: { title: 'Two' } }),
    ]);
    assert.deepEqual(both.map(({ address }) => address), ['/pages/one/', '/pages/two/']);
    assert.equal(refreshes, 2);
  });

  test('a run that breaks leaves the next one able to go', async () => {
    const preview = runner();
    const { files: real } = { files };
    files = null;
    await assert.rejects(preview.take({ path: 'pages/one.md', fields: { title: 'One' } }));
    files = real;
    assert.equal((await preview.take({ path: 'pages/one.md', fields: { title: 'One' } })).address, '/pages/one/');
  });

  test('reads what originals are once per commit, and again for an unsaved image', async () => {
    const preview = runner();
    await preview.take({ path: 'pages/one.md', fields: { title: 'One' } });
    await preview.take({ path: 'pages/one.md', fields: { title: 'One again' } });
    assert.equal(imageRuns.length, 1);
    await preview.take({ path: 'pages/one.md', fields: { title: 'One', image: { src: '/media/new.png', alt: 'A picture' } }, images: [{ name: 'new.png', data: Buffer.from('bytes').toString('base64') }] });
    assert.equal(imageRuns.length, 2);
    assert.deepEqual(imageRuns[1], ['media/new.png']);
  });

  test('looks again at once for an image a draft names and the checkout does not hold, as one just uploaded', async () => {
    const asked = [];
    let originals = [];
    const preview = previewRunner({
      site,
      content,
      now: () => new Date(moment),
      images: async () => namedImages(),
      source: {
        refresh: async ({ within } = {}) => {
          asked.push(within);
          if (within !== undefined) originals = [{ path: 'media/new-one.webp', contents: () => Buffer.from('') }];
        },
        head: () => 'a-commit',
        files: () => [],
        originals: () => originals,
      },
    });
    await preview.take({ path: 'pages/one.md', fields: { title: 'One', body: 'Words.' } });
    assert.deepEqual(asked, [undefined], 'nothing named, nothing to look for');
    asked.length = 0;
    await preview.take({ path: 'pages/one.md', fields: { title: 'One', body: '![A](/media/new-one.webp)' } });
    assert.deepEqual(asked, [undefined, 0], 'however lately the source was asked');
    asked.length = 0;
    await preview.take({ path: 'pages/one.md', fields: { title: 'One', body: '![A](/media/new-one.webp)\\\nA caption' } });
    assert.deepEqual(asked, [undefined], 'and once it is here, nothing more');
  });

  test('reads no original nothing names', async () => {
    const preview = previewRunner({
      site,
      content,
      now: () => new Date(moment),
      images: async (originals) => {
        imageRuns.push(originals.map(({ path }) => path));
        return namedImages();
      },
      source: {
        refresh: async () => {},
        head: () => 'a-commit',
        files: () => [{ path: 'image-library/a.json', contents: '{"src":"/media/waiting.webp","alt":"A"}' }],
        originals: () => [{ path: 'media/waiting.webp', contents: () => Buffer.from('') }, { path: 'media/used.webp', contents: () => Buffer.from('') }],
      },
    });
    await preview.take({ path: 'pages/one.md', fields: { title: 'One', body: '![A](/media/used.webp)' } });
    assert.deepEqual(imageRuns, [['media/used.webp']]);
  });

  // The preview's service makes its first run as it starts, before anyone looks, so that the first
  // form opened waits for its dev server alone (ADR 0032).
  test('makes its first run over the site as the service starts, which a draft taken meanwhile waits for rather than making again', async () => {
    const preview = runner();
    const told = [];
    const first = firstRun(preview, { told: (line) => told.push(line), warn: (line) => told.push(line) });
    const draft = preview.take({ path: 'pages/one.md', fields: { title: 'One' } });
    await first;
    assert.match(read('pages/live.md'), /title: "Live"/);
    assert.equal((await draft).address, '/pages/one/');
    assert.equal(imageRuns.length, 1, 'the originals are read once');
    assert.deepEqual(await preview.show(null), { changed: true }, 'the draft goes in after the first run');
    assert.equal(told.length, 1);
    assert.match(told[0], /^The preview made its first run over the site in \d+\.\d s\.$/);
  });

  test('tells of a first run that breaks, which the next one shown makes again', async () => {
    const preview = runner();
    const real = files;
    files = null;
    const warned = [];
    await firstRun(preview, { told: () => assert.fail('nothing to tell of'), warn: (line) => warned.push(line) });
    assert.equal(warned.length, 1);
    assert.match(warned[0], /^The preview could not make its first run over the site, and makes it when someone looks: /);
    files = real;
    await preview.show(null);
    assert.match(read('pages/live.md'), /title: "Live"/);
  });

  test('checks what it is given before anything runs', () => {
    const preview = runner();
    assert.equal(preview.problem({ path: 'pages/one.md', fields: {} }), null);
    assert.ok(preview.problem({ path: '../one.md', fields: {} }));
    assert.ok(preview.problem({ path: 'pages/one.md' }));
    assert.ok(preview.problem({ path: 'pages/one.md', fields: [] }));
    assert.ok(preview.problem({ path: 'pages/one.md', fields: {}, images: 'no' }));
    assert.ok(preview.problem({ path: 'pages/one.md', fields: {}, images: [{ name: '../x', data: '' }] }));
    assert.ok(preview.problem());
  });
});

describe('an unsaved image, through the real seam', () => {
  const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M/wHwAEBgIApD5fRAAAAABJRU5ErkJggg==', 'base64');
  const SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><script>alert(1)</script></svg>';
  const sourceOf = () => ({ refresh: async () => {}, head: () => 'a-commit', files: () => [], originals: () => [] });
  const fields = (src) => ({ title: 'One', image: { src, alt: 'A picture' }, body: 'Words.' });

  test('gets a master, in the preview\'s own folder', async () => {
    const content = makeFolder();
    const preview = previewRunner({ site, content, source: sourceOf() });
    const shown = await preview.take({ path: 'pages/one.md', fields: fields('/media/new.png'), images: [{ name: 'new.png', data: PNG.toString('base64') }] });
    assert.deepEqual(shown.refusals, []);
    await preview.show(null);
    const page = readFileSync(join(content, 'pages/one.md'), 'utf8');
    const master = /media\/([\w-]+-[0-9a-f]{10}\.webp)/.exec(page)?.[1];
    assert.ok(master, page);
    assert.ok(existsSync(join(content, 'media', master)));
  });

  // Astro's dev server may still be drawing a page from the entry as it was, and a picture gone
  // from under it breaks that page, which its error overlay then shows over the pane.
  test('stays in the content folder once a draft names it no more, as long as the preview runs', async () => {
    const content = makeFolder();
    const preview = previewRunner({ site, content, source: sourceOf() });
    await preview.take({ path: 'pages/one.md', fields: fields('/media/new.png'), images: [{ name: 'new.png', data: PNG.toString('base64') }] });
    await preview.show(null);
    const master = /media\/([\w-]+-[0-9a-f]{10}\.webp)/.exec(readFileSync(join(content, 'pages/one.md'), 'utf8'))[1];
    await preview.take({ path: 'pages/one.md', fields: { title: 'One', body: 'Words.' } });
    assert.deepEqual(await preview.show(null), { changed: true });
    assert.doesNotMatch(readFileSync(join(content, 'pages/one.md'), 'utf8'), /media\//);
    assert.ok(existsSync(join(content, 'media', master)), 'the picture stays');
  });

  // A form that is refused, such as one whose date is cleared, keeps its last good page, whatever
  // is done to its image meanwhile.
  test('stays on the last good page of a refused draft that has it no more', async () => {
    const DATE = '2099-03-01T09:00:00Z';
    const other = (await sharp({ create: { width: 60, height: 40, channels: 3, background: '#a33' } }).png().toBuffer()).toString('base64');
    for (const [what, more, images] of [['taken out', {}, []], ['changed', { image: { src: '/media/other.png', alt: 'Another' } }, [{ name: 'other.png', data: other }]]]) {
      const content = makeFolder();
      const preview = previewRunner({ site, content, source: sourceOf() });
      const path = 'pages/one.md';
      const first = { ...fields('/media/new.png'), status: 'scheduled' };
      const given = [{ name: 'new.png', data: PNG.toString('base64') }];
      await preview.take({ path, fields: { ...first, date: DATE }, images: given });
      await preview.take({ path, fields: first, images: given });
      const { image: _image, ...without } = first;
      const { address, moment, due } = await preview.take({ path, fields: { ...without, ...more }, images });
      assert.deepEqual([address, moment, due], ['/pages/one/', DATE, null], what);
      const scene = await preview.pane(address, moment);
      await preview.show(scene.moment, scene.coming, scene.staying);
      assert.match(readFileSync(join(content, 'pages/one.md'), 'utf8'), /media\/new-[0-9a-f]{10}\.webp/, what);
    }
  });

  test('an SVG with a script is refused here as at a save', async () => {
    const content = makeFolder();
    const preview = previewRunner({ site, content, source: sourceOf() });
    const shown = await preview.take({ path: 'pages/one.md', fields: fields('/media/new.svg'), images: [{ name: 'new.svg', data: Buffer.from(SVG).toString('base64') }] });
    assert.ok(shown.refusals.length > 0, JSON.stringify(shown));
    assert.ok(shown.refusals.some(({ reason }) => /script/i.test(reason)), JSON.stringify(shown));
  });
});

// One file must never keep an editor from the preview of the rest.
describe('an original no master can be made of', () => {
  test('is refused alone, cut short or known to take too much, and the site is shown without it', async () => {
    const content = makeFolder();
    const picture = (background) => sharp({ create: { width: 400, height: 300, channels: 3, background } }).jpeg().toBuffer();
    const [whole, cut, heavy] = await Promise.all(['#a33', '#3a3', '#33a'].map(picture));
    const originals = { whole, cut: cut.subarray(0, cut.length - 400), heavy };
    const known = join(makeFolder(), 'heavy.json');
    heavyOriginals(known).note(createHash('sha256').update(heavy).digest('hex'), { name: 'refusal.image-heavy', values: {} });
    const page = (stem) => ({ path: `pages/${stem}.md`, contents: sourcePost({ title: stem, status: 'published', image: { src: `/media/${stem}.jpg`, alt: 'A picture' } }, 'Words.') });
    const preview = previewRunner({ site, content, heavy: known, source: {
      refresh: async () => {},
      head: () => 'a-commit',
      files: () => ['whole', 'cut', 'heavy'].map(page),
      originals: () => Object.entries(originals).map(([stem, bytes]) => ({ path: `media/${stem}.jpg`, contents: () => bytes })),
    } });
    await preview.show(null);
    assert.deepEqual(readdirSync(join(content, 'pages')), ['whole.md']);
    const { refusals } = await preview.take({ path: 'pages/one.md', fields: { title: 'One', image: { src: '/media/heavy.jpg', alt: 'A picture' } } });
    assert.ok(refusals.some(({ reason }) => /takes more memory or time than the site has/.test(reason)), JSON.stringify(refusals));
  });
});

// The masters of a run stopped before its end, as the container is by a new release or a server that
// starts anew: a site with a thousand photographs waits minutes for them (ADR 0032).
describe('a run stopped before every master is made', () => {
  const STEMS = ['one', 'two', 'three', 'four'];
  const pictures = new Map();
  before(async () => {
    for (const [at, stem] of STEMS.entries()) pictures.set(stem, await sharp({ create: { width: 40 + at, height: 30, channels: 3, background: '#a33' } }).png().toBuffer());
  });
  const nameOf = (stem) => `${stem}-${shortHash(pictures.get(stem))}.webp`;
  const page = (stem) => [`pages/${stem}.md`, sourcePost({ title: stem, status: 'published', image: { src: `/media/${stem}.png`, alt: 'A picture' } }, 'Words.')];
  const inMedia = (content) => (existsSync(join(content, 'media')) ? readdirSync(join(content, 'media')).sort() : []);

  // A preview over `content` whose source holds `files` and the originals of `stems`, which makes
  // one master at a time, and notes in `making` each original as its master is made. `stopsAt`: the
  // stem whose master, once made, ends the run before it is kept.
  const previewOver = (content, { files = Object.fromEntries(STEMS.map(page)), making = [], stopsAt = null } = {}) => previewRunner({
    site,
    content,
    source: {
      refresh: async () => {},
      head: () => 'a-commit',
      files: () => Object.entries(files).map(([path, contents]) => ({ path, contents })),
      originals: () => [...pictures].map(([stem, bytes]) => ({ path: `media/${stem}.png`, contents: () => bytes })),
    },
    images: (originals, masters, { made, ...options }) => imagesFrom(originals, masters, { ...options, atOnce: 1, made: (one) => {
      if (one.path === `media/${stopsAt}.png`) throw new Error('stopped here');
      making.push(one.path);
      return made?.(one);
    } }),
  });

  test('leaves those it made, and the next run makes the rest alone', async () => {
    const content = makeFolder();
    await assert.rejects(previewOver(content, { stopsAt: 'three' }).show(null), /stopped here/);
    assert.deepEqual(inMedia(content), [nameOf('one'), nameOf('two')].sort());
    const making = [];
    await previewOver(content, { making }).show(null);
    assert.deepEqual(making, ['media/three.png', 'media/four.png']);
    assert.deepEqual(inMedia(content), STEMS.map(nameOf).sort());
  });

  // A program killed as it writes leaves the file it had begun, by whatever name it began it.
  test('takes no master half written for one that is made, and leaves nothing of it', async () => {
    const content = makeFolder();
    const whole = await sharp(pictures.get('three')).webp({ quality: 90 }).toBuffer();
    mkdirSync(join(content, 'media'));
    mkdirSync(join(content, 'pages'));
    writeFileSync(join(content, `media/.${nameOf('three')}.0123456789ab.tmp`), whole.subarray(0, whole.length / 2));
    writeFileSync(join(content, 'pages/.three.md.ba9876543210.tmp'), '---\ntitle: ');
    const making = [];
    await previewOver(content, { making }).show(null);
    assert.deepEqual(making, STEMS.map((stem) => `media/${stem}.png`), 'each is made');
    assert.deepEqual(readdirSync(join(content, 'media')).sort(), STEMS.map(nameOf).sort());
    assert.deepEqual(readdirSync(join(content, 'pages')).sort(), STEMS.map((stem) => `${stem}.md`).sort());
    assert.equal((await sharp(readFileSync(join(content, 'media', nameOf('three')))).stats()).isOpaque, true, 'and whole');
  });

  // A server that lost its power as a master was written may have left it under its own name, empty
  // or cut, where nothing had put it on the disk first. The logo's master is one the run writes with
  // the content files, and not as it is made.
  const withLogo = { ...Object.fromEntries(STEMS.map(page)), 'settings.json': JSON.stringify({ title: 'A site', logo: { src: '/media/one.png', alt: 'A logo' } }) };
  const logo = () => `logo-${shortHash(pictures.get('one'))}.webp`;

  test('makes a master again that stands there empty or cut, puts it in its place whole, and goes on', async () => {
    const content = makeFolder();
    await previewOver(content, { files: withLogo }).show(null);
    const names = [...STEMS.map(nameOf), logo()].sort();
    assert.deepEqual(inMedia(content), names);
    const whole = new Map(names.map((name) => [name, readFileSync(join(content, 'media', name))]));
    for (const cut of [(bytes) => bytes.subarray(0, 0), (bytes) => bytes.subarray(0, bytes.length >> 1), (bytes) => bytes.subarray(0, -1)]) {
      for (const [name, bytes] of whole) writeFileSync(join(content, 'media', name), cut(bytes));
      // Whoever opened a file goes on with it as it was, since another is put in its place, whole.
      const open = names.map((name) => [name, openSync(join(content, 'media', name), 'r')]);
      const making = [];
      await previewOver(content, { files: withLogo, making }).show(null);
      assert.deepEqual(making, STEMS.map((stem) => `media/${stem}.png`), 'each is made again, once');
      for (const [name, file] of open) {
        assert.ok(readFileSync(join(content, 'media', name)).equals(whole.get(name)), `${name} is whole`);
        assert.ok(readFileSync(file).equals(cut(whole.get(name))), `${name} was never written over`);
        closeSync(file);
      }
    }
    const making = [];
    await previewOver(content, { files: withLogo, making }).show(null);
    assert.deepEqual(making, [], 'and stays');
  });

  test('has the disk hold each master whole before it has its name, whichever run writes it', async (t) => {
    const flushed = new Map();
    const { writeFileSync: write, renameSync: rename } = fs;
    t.after(() => {
      Object.assign(fs, { writeFileSync: write, renameSync: rename });
      syncBuiltinESMExports();
    });
    fs.writeFileSync = (path, bytes, options) => {
      flushed.set(path, options?.flush === true);
      return write(path, bytes, options);
    };
    const named = new Map();
    fs.renameSync = (from, to) => {
      named.set(basename(to), flushed.get(from));
      return rename(from, to);
    };
    syncBuiltinESMExports();
    const content = makeFolder();
    const ahead = sourcePost({ title: 'four', status: 'scheduled', date: '2099-03-01T09:00:00Z', image: { src: '/media/four.png', alt: 'A picture' } }, 'Words.');
    const preview = previewOver(content, { files: { ...withLogo, 'pages/four.md': ahead } });
    await preview.show(null);
    await preview.show('2099-03-01T09:00:00Z');
    const names = [...STEMS.map(nameOf), logo()].sort();
    assert.deepEqual(inMedia(content), names);
    assert.deepEqual(Object.fromEntries(names.map((name) => [name, named.get(name)])), Object.fromEntries(names.map((name) => [name, true])));
  });

  test('keeps no master that no post names once the next run is over', async () => {
    const content = makeFolder();
    await assert.rejects(previewOver(content, { stopsAt: 'three' }).show(null), /stopped here/);
    // Its post left the site meanwhile.
    const files = Object.fromEntries(STEMS.filter((stem) => stem !== 'one').map(page));
    await previewOver(content, { files }).show(null);
    assert.deepEqual(inMedia(content), STEMS.filter((stem) => stem !== 'one').map(nameOf).sort());
  });
});

// A post's field of the type `post` in the preview (ADR 0088): a draft's choice is written into the
// content folder as the intake writes it for the build, the chosen post's title, address and content
// file, and follows a draft of the chosen post, as the build follows a save of it.
describe('a post a draft chooses', () => {
  const studies = {
    language: 'en_GB',
    images: { smallestWidth: 1, displayWidth: 1 },
    types: {
      study: { label: 'Case study', plural: 'Case studies', collection: 'studies', address: '/cases/{slug}/', elements: ['paragraph'], fields: { industry: { label: 'Industry', type: 'post', control: 'post', postTypes: ['industry'], most: 1 } } },
      industry: { label: 'Industry', plural: 'Industries', collection: 'industries', address: '/industries/{slug}/', elements: ['paragraph'] },
    },
  };
  const ENERGY = 'aaaaaaaaaaa1';
  const saved = { [`industries/${ENERGY}.md`]: sourcePost({ title: 'Energy', slug: 'energy', status: 'published' }, 'Text.') };
  const study = { title: 'Wind at sea', slug: 'wind', status: 'published', industry: ENERGY, body: 'Text.' };
  const industryOf = (content) => {
    const line = readFileSync(join(content, 'studies/wind.md'), 'utf8').split('\n').find((one) => one.startsWith('industry: '));
    return line === undefined ? undefined : JSON.parse(line.slice('industry: '.length));
  };
  const sourceOf = (held) => {
    let refreshes = 0;
    const source = {
      refresh: async (options) => {
        refreshes += 1;
        source.refreshed?.(options);
      },
      head: () => 'a-commit',
      files: () => Object.entries(held).map(([path, contents]) => ({ path, contents })),
      originals: () => [],
    };
    return { source, refreshes: () => refreshes };
  };

  test('is written into the content folder as the intake writes it for the build', async () => {
    const content = makeFolder();
    const preview = previewRunner({ site: studies, content, source: sourceOf(saved).source, now: () => new Date('2026-11-03T12:00:00Z') });
    const shown = await preview.take({ path: 'studies/cccccccccccc.md', fields: study });
    assert.deepEqual(shown.refusals, []);
    await preview.show(null);
    const built = written(run({ ...saved, 'studies/cccccccccccc.md': sourcePost({ ...study, body: undefined }, 'Text.') }, studies));
    assert.deepEqual(industryOf(content), { title: 'Energy', url: '/industries/energy/', file: 'industries/energy.md' });
    assert.equal(readFileSync(join(content, 'studies/wind.md'), 'utf8').split('\n').find((one) => one.startsWith('industry: ')), built['studies/wind.md'].split('\n').find((one) => one.startsWith('industry: ')));
  });

  test('follows a draft that renames the chosen post and changes its slug', async () => {
    const content = makeFolder();
    const preview = previewRunner({ site: studies, content, source: sourceOf(saved).source, now: () => new Date('2026-11-03T12:00:00Z') });
    await preview.take({ path: 'studies/cccccccccccc.md', fields: study });
    await preview.take({ path: `industries/${ENERGY}.md`, fields: { title: 'Wind power', slug: 'wind-power', status: 'published', body: 'Text.' } });
    await preview.show(null);
    assert.deepEqual(industryOf(content), { title: 'Wind power', url: '/industries/wind-power/', file: 'industries/wind-power.md' });
  });

  test('just created, and not in the checkout yet, has the source asked again at once', async () => {
    const content = makeFolder();
    const held = {};
    const { source, refreshes } = sourceOf(held);
    source.refreshed = (options) => {
      if (options?.within !== undefined) Object.assign(held, saved);
    };
    const preview = previewRunner({ site: studies, content, source, now: () => new Date('2026-11-03T12:00:00Z') });
    const shown = await preview.take({ path: 'studies/cccccccccccc.md', fields: study });
    assert.deepEqual(shown.refusals, []);
    assert.equal(refreshes(), 2);
    await preview.show(null);
    assert.deepEqual(industryOf(content), { title: 'Energy', url: '/industries/energy/', file: 'industries/energy.md' });
  });
});

describe('the site\'s design', () => {
  const design = (value) => ({ hashes: new Map(), files: new Map([['design/design.json', Buffer.from(`{"values":"${value}"}`)]]), refusals: [] });

  test('is shown as the source holds it, read once for each commit', async () => {
    const content = makeFolder();
    let head = 'a-commit';
    let reads = 0;
    const source = {
      refresh: async () => {},
      head: () => head,
      files: () => [],
      originals: () => [],
      design: async () => {
        reads += 1;
        return design(head);
      },
    };
    const runner = previewRunner({ site, source, content });
    const shown = () => readFileSync(join(content, 'design/design.json'), 'utf8');
    await runner.show(null);
    assert.equal(shown(), '{"values":"a-commit"}');
    await runner.refresh();
    await runner.show(null);
    assert.equal(reads, 1);
    head = 'another';
    await runner.refresh();
    await runner.show(null);
    assert.equal(shown(), '{"values":"another"}');
    assert.equal(reads, 2);
  });
});

describe('the source, as Git gives it', () => {
  // `fetched(args)`: what a command does to the checkout, as Git LFS's fetch puts objects in its
  // store. `says(args)`: what Git says, where it is another than a commit. `get`: what asks Forgejo.
  const made = ({ fails = () => false, moment = { now: 0 }, fetched = () => {}, says = () => undefined, get } = {}) => {
    const calls = [];
    const folder = makeFolder();
    const source = gitSource({
      remote: 'http://forgejo:3000/a/source.git',
      user: 'preview-reader',
      token: 'a-token',
      folder,
      home: join(folder, '.home'),
      now: () => moment.now,
      warn: () => {},
      get,
      command: async (command, args, options) => {
        calls.push({ command, args, options });
        if (args[0] === 'init') mkdirSync(join(folder, '.git'));
        if (fails(args)) throw new Error(`${args[0]} failed`);
        fetched(args, folder);
        return { stdout: says(args) ?? 'a-commit\n' };
      },
    });
    return { source, calls, folder };
  };

  test('never writes its credential where Git keeps settings, or names it on a command line', async () => {
    const { source, calls } = made();
    await source.refresh();
    for (const { args, options } of calls) {
      assert.doesNotMatch(args.join(' '), /a-token/);
      const settings = Array.from({ length: Number(options.env.GIT_CONFIG_COUNT) }, (_, at) => [options.env[`GIT_CONFIG_KEY_${at}`], options.env[`GIT_CONFIG_VALUE_${at}`]]);
      assert.deepEqual(settings.filter(([, value]) => /Authorization/.test(value)), [['http.http://forgejo:3000/a/source.git.extraHeader', `Authorization: Basic ${Buffer.from('preview-reader:a-token').toString('base64')}`]]);
      assert.equal(options.env.GIT_TERMINAL_PROMPT, '0');
    }
    assert.ok(calls.some(({ args }) => args.join(' ') === 'remote add origin http://forgejo:3000/a/source.git'));
    assert.equal(source.head(), 'a-commit');
  });

  test('asks seldom, while a draft\'s runs come often', async () => {
    const moment = { now: 0 };
    const { source, calls } = made({ moment });
    await source.refresh();
    const fetches = () => calls.filter(({ args }) => args[0] === 'fetch').length;
    moment.now = 5000;
    await source.refresh();
    assert.equal(fetches(), 1);
    moment.now = 11_000;
    await source.refresh();
    assert.equal(fetches(), 2);
  });

  // An upload to the library is committed before the draft that names it is sent, so a checkout
  // brought up to date a moment before that commit is not too old by the clock, and lacks it.
  test('is asked anew for an image a draft names that the checkout does not hold, however lately it was asked', async () => {
    const moment = { now: 0 };
    let uploaded = false;
    const fetched = (args, folder) => {
      if (args[0] !== 'reset' || !uploaded) return;
      mkdirSync(join(folder, 'media'), { recursive: true });
      writeFileSync(join(folder, 'media/new-one.webp'), 'bytes');
    };
    const { source, calls } = made({ moment, fetched });
    const preview = previewRunner({
      site: { ...site, types: { post: { ...site.types.post, elements: ['paragraph', 'image'] } } },
      content: makeFolder(),
      now: () => new Date('2026-11-03T12:00:00Z'),
      images: async (originals) => {
        const held = new Set(originals.map(({ path }) => path));
        return (path) => (held.has(path) ? namedImages()(path) : null);
      },
      source,
    });
    await preview.take({ path: 'pages/one.md', fields: { title: 'One', status: 'published', body: 'Words.' } });
    uploaded = true;
    moment.now = 400;
    const shown = await preview.take({ path: 'pages/one.md', fields: { title: 'One', status: 'published', body: '![A](/media/new-one.webp)' } });
    assert.deepEqual(shown.refusals, []);
    assert.equal(calls.filter(({ args }) => args[0] === 'fetch').length, 2);
  });

  test('goes on with what it has when Forgejo does not answer, and asks again', async () => {
    let down = false;
    const { source, calls } = made({ fails: (args) => down && args[0] === 'fetch' });
    await source.refresh();
    down = true;
    await source.refresh();
    await source.refresh();
    assert.equal(source.head(), 'a-commit');
    assert.ok(calls.filter(({ args }) => args[0] === 'fetch').length >= 1);
  });

  test('says so when it has nothing to go on with', async () => {
    const { source } = made({ fails: (args) => args[0] === 'fetch' });
    await assert.rejects(source.refresh(), /fetch failed/);
  });

  test('fetches no document\'s original as it is brought up to date, and an image\'s object where Forgejo has it', async () => {
    const pointer = (digit) => `version https://git-lfs.github.com/spec/v1\noid sha256:${digit.repeat(64)}\nsize 1234\n`;
    const files = { 'documents/annual-0123456789.pdf': pointer('a'), 'media/photo.webp': pointer('b') };
    const asked = [];
    const get = async (address, { body }) => {
      asked.push([address, JSON.parse(body).objects]);
      return Response.json({ objects: JSON.parse(body).objects.map((object) => ({ ...object, actions: { download: {} } })) });
    };
    const { source, calls } = made({
      get,
      says: (args) => (args[0] === 'ls-tree' ? Object.keys(files).map((path) => `100644 blob ${'0'.repeat(40)} 130\t${path}\0`).join('') : undefined),
      fetched: (args, folder) => {
        if (args[0] === 'reset') {
          for (const [path, contents] of Object.entries(files)) {
            mkdirSync(dirname(join(folder, path)), { recursive: true });
            writeFileSync(join(folder, path), contents);
          }
        }
        if (args[0] === 'lfs' && args[1] === 'fetch') {
          mkdirSync(join(folder, '.git/lfs/objects/bb/bb'), { recursive: true });
          writeFileSync(join(folder, '.git/lfs/objects/bb/bb', 'b'.repeat(64)), 'the photo');
        }
      },
    });
    await source.refresh();
    assert.deepEqual(asked, [['http://forgejo:3000/a/source.git/info/lfs/objects/batch', [{ oid: 'b'.repeat(64), size: 1234 }]]]);
    assert.deepEqual(calls.filter(({ args }) => args[0] === 'lfs' && args[1] === 'fetch').map(({ args }) => args.join(' ')), ['lfs fetch --include= --exclude=documents/** origin']);
    assert.deepEqual(source.originals().map(({ path, contents }) => [path, contents().toString()]), [['media/photo.webp', 'the photo']]);
  });

  test('fetches the object of each original asked for that the checkout does not hold, and gives what each is', async () => {
    const oids = { annual: 'a'.repeat(64), annex: 'b'.repeat(64), other: 'c'.repeat(64) };
    const pathOf = (name) => `documents/${name}-0123456789.pdf`;
    const objectOf = (oid) => `.git/lfs/objects/${oid.slice(0, 2)}/${oid.slice(2, 4)}/${oid}`;
    const fetched = (args, folder) => {
      if (args[0] !== 'lfs' || args[1] !== 'fetch') return;
      for (const path of args[2].slice('--include='.length).split(',')) {
        const oid = oids[/documents\/(\w+)-/.exec(path)[1]];
        mkdirSync(dirname(join(folder, objectOf(oid))), { recursive: true });
        writeFileSync(join(folder, objectOf(oid)), '%PDF-1.7\n');
      }
    };
    const { source, calls, folder } = made({ fetched });
    await source.refresh();
    mkdirSync(join(folder, 'documents'));
    for (const [name, oid] of Object.entries(oids)) writeFileSync(join(folder, pathOf(name)), `version https://git-lfs.github.com/spec/v1\noid sha256:${oid}\nsize 1234\n`);
    mkdirSync(dirname(join(folder, objectOf(oids.other))), { recursive: true });
    writeFileSync(join(folder, objectOf(oids.other)), '%PDF-1.7\n');
    const fetches = () => calls.filter(({ args }) => args[0] === 'lfs' && args[1] === 'fetch').map(({ args }) => args.join(' '));
    const documents = await source.documents([pathOf('annex'), pathOf('annual'), pathOf('other')]);
    assert.deepEqual(fetches(), ['lfs fetch --include=documents/annex-0123456789.pdf,documents/annual-0123456789.pdf --exclude= origin'], 'and not the one the checkout holds');
    assert.deepEqual({ hash: documents(pathOf('annual')).hash, size: documents(pathOf('annual')).size, head: String(documents(pathOf('annual')).head()) }, { hash: oids.annual, size: 1234, head: '%PDF-1.7\n' });
    await source.documents([pathOf('annex'), pathOf('annual')]);
    assert.equal(fetches().length, 1, 'what was fetched is held');
  });

  test('reads the checkout, with originals apart, and nothing of Git\'s', async () => {
    const { source, folder } = made();
    mkdirSync(join(folder, 'pages'));
    mkdirSync(join(folder, 'media'));
    writeFileSync(join(folder, 'pages/a.md'), 'a page');
    writeFileSync(join(folder, 'settings.json'), '{}');
    writeFileSync(join(folder, 'media/a.png'), 'bytes');
    writeFileSync(join(folder, '.gitattributes'), 'x');
    assert.deepEqual(source.files().map(({ path }) => path).sort(), ['pages/a.md', 'settings.json']);
    assert.deepEqual(source.originals().map(({ path }) => path), ['media/a.png']);
    assert.equal(source.originals()[0].contents().toString(), 'bytes');
  });
});

describe('a document a draft or a scheduled post names', () => {
  const reports = {
    language: 'en_GB',
    images: { smallestWidth: 1, displayWidth: 1 },
    types: {
      report: { label: 'Report', plural: 'Reports', collection: 'reports', address: '/reports/{slug}/', elements: ['paragraph'], fields: { date: {}, file: { label: 'File', type: 'document', control: 'document', most: 1 } } },
    },
  };
  const PDF = Buffer.from('%PDF-1.7\nthe annual report\n%%EOF\n');
  const ORIGINAL = 'documents/annual-report-0123456789.pdf';
  const entry = `${JSON.stringify({ title: 'Annual report', slug: 'annual-report', file: `/${ORIGINAL}`, pages: 4 })}\n`;
  const original = { hash: 'a'.repeat(64), size: PDF.length, head: () => PDF, contents: () => PDF };

  // A source whose checkout holds what `held` holds, and fetches the objects of the originals it
  // is asked for.
  const sourceOf = (held) => {
    const asked = [];
    let refreshes = 0;
    const source = {
      refresh: async () => {
        refreshes += 1;
      },
      head: () => 'a-commit',
      files: () => Object.entries(held).map(([path, contents]) => ({ path, contents })),
      originals: () => [],
      documents: async (paths) => {
        asked.push(paths);
        return (path) => (path === ORIGINAL && held['document-library/d0c000000001.json'] ? original : null);
      },
    };
    return { source, asked, refreshes: () => refreshes };
  };

  test('is written into the preview\'s content folder for a draft that names it, its object fetched for the draft', async () => {
    const content = makeFolder();
    const { source, asked } = sourceOf({ 'document-library/d0c000000001.json': entry });
    const preview = previewRunner({ site: reports, content, source, now: () => new Date('2026-11-03T12:00:00Z') });
    const shown = await preview.take({ path: 'reports/aaaaaaaaaaaa.md', fields: { title: 'A report', file: 'd0c000000001', body: 'Words.' } });
    assert.deepEqual(shown.refusals, []);
    await preview.show(null);
    assert.deepEqual(readFileSync(join(content, 'documents/annual-report.pdf')), PDF);
    assert.equal(JSON.parse(readFileSync(join(content, 'documents/annual-report.json'), 'utf8')).hash, 'a'.repeat(64));
    assert.deepEqual(asked.at(-1), [ORIGINAL], 'its object is asked for');
  });

  test('is there at the moment a scheduled post goes out, and not before', async () => {
    const content = makeFolder();
    const { source } = sourceOf({
      'document-library/d0c000000001.json': entry,
      'reports/aaaaaaaaaaaa.md': sourcePost({ title: 'A report', status: 'scheduled', date: '2026-12-24T09:00:00Z', file: 'd0c000000001' }, 'Words.'),
    });
    const preview = previewRunner({ site: reports, content, source, now: () => new Date('2026-11-03T12:00:00Z') });
    await preview.refresh();
    await preview.show(null);
    assert.equal(existsSync(join(content, 'documents/annual-report.pdf')), false);
    await preview.show('2026-12-24T09:00:00Z');
    assert.deepEqual(readFileSync(join(content, 'documents/annual-report.pdf')), PDF);
    await preview.show(null);
    assert.equal(existsSync(join(content, 'documents/annual-report.pdf')), false);
  });

  test('just uploaded, and not in the checkout yet, has the source asked again at once', async () => {
    const content = makeFolder();
    const held = {};
    const { source, refreshes } = sourceOf(held);
    const refresh = source.refresh;
    source.refresh = async (options) => {
      await refresh(options);
      if (options?.within !== undefined) held['document-library/d0c000000001.json'] = entry;
    };
    const preview = previewRunner({ site: reports, content, source, now: () => new Date('2026-11-03T12:00:00Z') });
    const shown = await preview.take({ path: 'reports/aaaaaaaaaaaa.md', fields: { title: 'A report', file: 'd0c000000001', body: 'Words.' } });
    assert.deepEqual(shown.refusals, []);
    assert.equal(refreshes(), 2);
  });

  test('just uploaded and linked from the body has the source asked again at once too', async () => {
    const content = makeFolder();
    const held = {};
    const { source, refreshes } = sourceOf(held);
    const refresh = source.refresh;
    source.refresh = async (options) => {
      await refresh(options);
      if (options?.within !== undefined) held['document-library/d0c000000001.json'] = entry;
    };
    const preview = previewRunner({ site: reports, content, source, now: () => new Date('2026-11-03T12:00:00Z') });
    const shown = await preview.take({ path: 'reports/aaaaaaaaaaaa.md', fields: { title: 'A report', body: 'Read [the report](konzilo:d0c000000001).' } });
    assert.deepEqual(shown.refusals, []);
    assert.equal(refreshes(), 2);
  });

  test('an ID that names nothing has the source asked again once, and not at every keystroke', async () => {
    const content = makeFolder();
    const { source, refreshes } = sourceOf({});
    const preview = previewRunner({ site: reports, content, source, now: () => new Date('2026-11-03T12:00:00Z') });
    await preview.take({ path: 'reports/aaaaaaaaaaaa.md', fields: { title: 'A report', file: 'd0c00000000f', body: 'W' } });
    await preview.take({ path: 'reports/aaaaaaaaaaaa.md', fields: { title: 'A report', file: 'd0c00000000f', body: 'Wo' } });
    await preview.take({ path: 'reports/aaaaaaaaaaaa.md', fields: { title: 'A report', file: 'd0c00000000f', body: 'Words' } });
    assert.equal(refreshes(), 3 + 1);
  });

  test('an ID asked for in vain is asked for again once a refresh brings commits, as an upload whose commit came late is', async () => {
    const content = makeFolder();
    const held = {};
    const { source, refreshes } = sourceOf(held);
    let head = 'a-commit';
    source.head = () => head;
    const take = (body) => preview.take({ path: 'reports/aaaaaaaaaaaa.md', fields: { title: 'A report', file: 'd0c000000001', body } });
    const preview = previewRunner({ site: reports, content, source, now: () => new Date('2026-11-03T12:00:00Z') });
    await take('W');
    await take('Wo');
    assert.equal(refreshes(), 2 + 1, 'asked for once at this head');
    head = 'another-commit';
    await take('Wor');
    assert.equal(refreshes(), 3 + 2, 'asked for again once at the new head');
    await take('Word');
    assert.equal(refreshes(), 4 + 2, 'and not again while the head stays');
    held['document-library/d0c000000001.json'] = entry;
    head = 'the-upload';
    const shown = await take('Words');
    assert.deepEqual(shown.refusals, []);
    assert.equal(refreshes(), 5 + 2, 'what is found is not asked for');
  });

  test('a line in a code block names nothing, and has nothing asked again', async () => {
    const content = makeFolder();
    const { source, refreshes } = sourceOf({});
    const preview = previewRunner({ site: reports, content, source, now: () => new Date('2026-11-03T12:00:00Z') });
    await preview.take({ path: 'reports/aaaaaaaaaaaa.md', fields: { title: 'A report', body: '```\n[the report](konzilo:d0c00000000f)\n```' } });
    assert.equal(refreshes(), 1);
  });
});
