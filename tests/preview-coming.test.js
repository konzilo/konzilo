// A coming version in the live preview's runs (ADRs 0032, 0098): the pane beside its form draws
// its post's page from the form, at the post's address, at the moment the version goes out; the
// pane beside the post's own form shows the post as that form holds it; a tab shows a post as the
// coming version that went out last by its moment, and one that is asked for where it is asked
// for; and the timeline and what a page is built from name a post's coming versions.

import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, beforeEach, describe, test } from 'node:test';

import { pathProblem } from '../src/preview/draft.js';
import { previewRunner } from '../src/preview/runner.js';
import { siteDescription } from '../src/site-description.js';
import { namedImages, sourcePost } from './lib/intake.js';

const site = {
  language: 'en_GB',
  images: { smallestWidth: 1, displayWidth: 1 },
  types: {
    story: { label: 'Article', plural: 'Articles', collection: 'articles', address: '/{slug}/', elements: ['paragraph'], fields: { date: {} } },
    insert: { label: 'Insert', plural: 'Inserts', collection: 'inserts', elements: ['paragraph'] },
  },
};
const several = {
  languages: ['sv_SE', 'en_GB'],
  images: { smallestWidth: 1, displayWidth: 1 },
  types: { story: { label: 'Article', plural: 'Articles', collection: 'articles', address: { sv_SE: '/{slug}/', en_GB: '/en/{slug}/' }, elements: ['paragraph'] } },
};

const POST = 'articles/aaaaaaaaaaaa.md';
const VERSION = 'articles-coming/cccccccccccc.md';
const SECOND = 'articles-coming/dddddddddddd.md';
const PAGE = 'articles/offer.md';
const ASKED = '?konzilo-version=articles-coming%2Fcccccccccccc';
const PUBLISHED = '2026-10-01T08:00:00Z';
const AHEAD = '2026-12-24T09:00:00Z';

const fields = (more = {}) => ({ title: 'The offer', slug: 'offer', status: 'published', date: PUBLISHED, ...more });
const post = (more = {}, body = 'No offer is open.') => sourcePost(fields(more), body);
const versionFields = (more = {}) => ({ title: 'The offer', slug: 'offer', versionOf: 'aaaaaaaaaaaa', status: 'draft', date: PUBLISHED, ...more });
const version = (more = {}, body = 'The offer is open.') => sourcePost(versionFields(more), body);

const folders = [];
after(() => {
  for (const folder of folders) rmSync(folder, { recursive: true, force: true });
});

describe('a coming version\'s path', () => {
  test('is a draft\'s where it lies in the folder of a type\'s coming versions, in its language\'s on a site in several', () => {
    const one = siteDescription(site);
    const two = siteDescription(several);
    assert.equal(pathProblem(VERSION, one), null);
    assert.ok(pathProblem('notes-coming/cccccccccccc.md', one));
    assert.ok(pathProblem('articles-coming/sv/cccccccccccc.md', one));
    assert.equal(pathProblem(`articles-coming/${two.languages[0].tag}/cccccccccccc.md`, two), null);
    assert.ok(pathProblem(VERSION, two));
  });
});

describe('a coming version in the runs', () => {
  let content;
  let files;
  let moment;
  let head;

  const runner = (described = site) => previewRunner({
    site: described,
    content,
    now: () => new Date(moment),
    images: async () => namedImages(),
    source: { refresh: async () => {}, head: () => head, files: () => Object.entries(files).map(([path, contents]) => ({ path, contents })), originals: () => [] },
  });
  const read = (path) => readFileSync(join(content, path), 'utf8');

  beforeEach(() => {
    content = realpathSync(mkdtempSync(join(tmpdir(), `konzilo-preview-coming-${process.pid}-`)));
    folders.push(content);
    files = { [POST]: post(), [VERSION]: version() };
    moment = '2026-11-03T12:00:00Z';
    head = 'a-commit';
  });

  test('a tab at now shows the post as it is published, and no draft coming version', async () => {
    const preview = runner();
    await preview.show(null);
    assert.match(read(PAGE), /No offer is open\./);
  });

  test('the pane beside a draft coming version\'s form draws its post\'s page from the form, at the post\'s address, now', async () => {
    const preview = runner();
    const shown = await preview.take({ path: VERSION, fields: versionFields({ body: 'The offer opens on Monday.' }) });
    assert.deepEqual(shown, { address: `/offer/${ASKED}`, refusals: [], moment: null });
    await preview.show(null, VERSION);
    assert.ok(preview.shows(null, VERSION));
    assert.equal(preview.shows(null), false);
    assert.match(read(PAGE), /The offer opens on Monday\./);
    // A tab at now shows the post as published all the while.
    await preview.show(null);
    assert.match(read(PAGE), /No offer is open\./);
  });

  test('a coming version never saved is drawn from its form too', async () => {
    delete files[VERSION];
    const preview = runner();
    const shown = await preview.take({ path: VERSION, fields: versionFields({ body: 'A new version.' }) });
    assert.equal(shown.address, `/offer/${ASKED}`);
    await preview.show(null, VERSION);
    assert.match(read(PAGE), /A new version\./);
  });

  test('the pane beside a scheduled coming version\'s form shows its post\'s page at the version\'s moment, with what else is out by then', async () => {
    files['articles/bbbbbbbbbbbb.md'] = sourcePost({ title: 'Before it', slug: 'before', status: 'scheduled', date: '2026-12-01T09:00:00Z' }, 'Words.');
    const preview = runner();
    const shown = await preview.take({ path: VERSION, fields: versionFields({ status: 'scheduled', moment: AHEAD, body: 'The offer is open.' }) });
    assert.deepEqual(shown, { address: `/offer/${ASKED}`, refusals: [], moment: AHEAD });
    await preview.show(AHEAD, VERSION);
    assert.match(read(PAGE), /The offer is open\./);
    assert.match(read('articles/before.md'), /Words\./);
  });

  test('the pane beside a coming version\'s form shows it whatever other coming version goes out at the same moment', async () => {
    files[SECOND] = version({ status: 'scheduled', moment: AHEAD }, 'The offer has closed.');
    const preview = runner();
    const shown = await preview.take({ path: VERSION, fields: versionFields({ status: 'scheduled', moment: AHEAD, body: 'The offer is open.' }) });
    await preview.show(shown.moment, VERSION);
    assert.match(read(PAGE), /The offer is open\./);
  });

  test('a refused coming version says why, by its field, under the post\'s page as it is', async () => {
    const preview = runner();
    const shown = await preview.take({ path: VERSION, fields: versionFields({ title: '', body: 'Words.' }) });
    assert.equal(shown.address, `/offer/${ASKED}`);
    assert.equal(shown.refusals.length, 1);
    assert.equal(shown.refusals[0].field.name, 'title');
    await preview.show(null, VERSION);
    assert.match(read(PAGE), /No offer is open\./);
  });

  test('the pane beside the post\'s own form shows the post as the form holds it, and no coming version in its place', async () => {
    files[VERSION] = version({ status: 'published' });
    const preview = runner();
    await preview.show(null);
    assert.match(read(PAGE), /The offer is open\./, 'a tab shows the coming version that has gone out');
    const shown = await preview.take({ path: POST, fields: fields({ body: 'An urgent change.' }) });
    assert.deepEqual(shown, { address: '/offer/?konzilo-version=articles%2Faaaaaaaaaaaa', refusals: [], moment: null });
    await preview.show(null, POST);
    assert.match(read(PAGE), /An urgent change\./);
  });

  test('the pane beside the form of a post no coming version has replaced asks for nothing', async () => {
    const preview = runner();
    assert.deepEqual(await preview.take({ path: POST, fields: fields({ body: 'A change.' }) }), { address: '/offer/', refusals: [], moment: null });
  });

  test('a tab shows a post, at a moment, as the coming version that has gone out last by then', async () => {
    files[VERSION] = version({ status: 'scheduled', moment: AHEAD });
    files[SECOND] = version({ status: 'scheduled', moment: '2026-12-31T09:00:00Z' }, 'The offer has closed.');
    const preview = runner();
    await preview.show(null);
    assert.match(read(PAGE), /No offer is open\./);
    await preview.show(AHEAD);
    assert.match(read(PAGE), /The offer is open\./);
    await preview.show('2026-12-31T09:00:00Z');
    assert.match(read(PAGE), /The offer has closed\./);
  });

  test('the timeline names a scheduled coming version\'s moment by its post\'s title, and one that waits for triggers nothing tells the moment of stands with the posts that wait so', async () => {
    files[VERSION] = version({ title: 'The offer, open', status: 'scheduled', moment: AHEAD });
    files[SECOND] = version({ status: 'scheduled', triggers: [[{ published: [[{ words: 'press release' }]], since: '2026-11-01T00:00:00Z' }]] });
    const preview = runner();
    await preview.refresh();
    assert.deepEqual(preview.timeline(), [
      { at: null, posts: [] },
      { at: AHEAD, posts: [{ title: 'The offer', file: VERSION, versionOf: 'aaaaaaaaaaaa' }] },
    ]);
    const waiting = preview.waiting();
    assert.deepEqual(waiting.map(({ title, file, versionOf }) => ({ title, file, versionOf })), [{ title: 'The offer', file: SECOND, versionOf: 'aaaaaaaaaaaa' }]);
    assert.equal(waiting[0].triggers.length, 1);
  });

  test('says of a post\'s page that the post has coming versions, a scheduled one by its moment first and a draft last, and which of them the page is shown with', async () => {
    files[SECOND] = version({ title: 'The offer, open', status: 'scheduled', moment: AHEAD });
    const preview = runner();
    await preview.refresh();
    const listed = [
      { file: SECOND, title: 'The offer, open', status: 'scheduled', at: AHEAD, shown: false },
      { file: VERSION, title: 'The offer', status: 'draft', at: null, shown: false },
    ];
    assert.deepEqual(preview.at('/offer/'), { kind: 'post', file: POST, title: 'The offer', status: 'published', at: null, refusals: [], coming: listed });
    await preview.prepare(AHEAD);
    assert.deepEqual(preview.at('/offer/', AHEAD).coming.map(({ shown }) => shown), [true, false]);
    await preview.prepare(null, VERSION);
    assert.deepEqual(preview.at('/offer/', null, VERSION).coming.map(({ shown }) => shown), [false, true]);
    assert.deepEqual(preview.at('/offer/').coming.map(({ shown }) => shown), [false, false], 'and a second draft is on nowhere');
  });

  test('says of a coming version its publishing set holds back which member holds it, as of a post', async () => {
    files[VERSION] = version({ status: 'scheduled', moment: AHEAD });
    files['articles/bbbbbbbbbbbb.md'] = sourcePost({ title: 'The press release', slug: 'press', status: 'draft', date: PUBLISHED }, 'Words.');
    files['publishing-sets.json'] = JSON.stringify({ sets: [{ members: [{ post: 'cccccccccccc' }, { post: 'bbbbbbbbbbbb' }] }] });
    const preview = runner();
    await preview.refresh();
    const [listed] = preview.at('/offer/').coming;
    assert.deepEqual(listed.heldBy && { file: listed.heldBy.file, title: listed.heldBy.title, why: listed.heldBy.why }, { file: 'articles/bbbbbbbbbbbb.md', title: 'The press release', why: 'draft' });
  });

  // A form of a coming version that was open as it went out holds a draft the preview took, of a
  // version that is now its post (ADR 0098).
  test('lets go of a coming version\'s draft once its file is saved anew, as by its going out, so that a tab at now shows the post as the version that went out, and lists it no more', async () => {
    const preview = runner();
    await preview.take({ path: VERSION, fields: versionFields({ body: 'The offer, as the open form holds it.' }) });
    files[VERSION] = version({ status: 'published' });
    head = 'another-commit';
    await preview.refresh();
    await preview.show(null);
    assert.match(read(PAGE), /The offer is open\./, 'the version as it went out, not the draft of it');
    assert.equal(Object.hasOwn(preview.at('/offer/'), 'coming'), false);
  });

  test('keeps a coming version\'s draft over its file while that file is as it was when the draft was taken', async () => {
    const preview = runner();
    await preview.take({ path: VERSION, fields: versionFields({ status: 'published', body: 'The offer, as the open form holds it.' }) });
    files[POST] = post({}, 'Another save of the post.');
    head = 'another-commit';
    await preview.refresh();
    await preview.show(null);
    assert.match(read(PAGE), /The offer, as the open form holds it\./);
  });

  test('lists no coming version that has gone out now, which is the post: its page is then the post\'s own, and one still to come stays listed', async () => {
    files[VERSION] = version({ status: 'published' });
    files[SECOND] = version({ title: 'The offer, closed', status: 'scheduled', moment: AHEAD });
    const preview = runner();
    await preview.show(null);
    assert.match(read(PAGE), /The offer is open\./, 'the page is drawn from the one that has gone out');
    assert.deepEqual(preview.at('/offer/'), { kind: 'post', file: POST, title: 'The offer', status: 'published', at: null, refusals: [], coming: [{ file: SECOND, title: 'The offer, closed', status: 'scheduled', at: AHEAD, shown: false }] });
    await preview.prepare(AHEAD);
    assert.deepEqual(preview.at('/offer/', AHEAD).coming.map(({ file, shown }) => [file, shown]), [[SECOND, true]]);
    delete files[SECOND];
    const alone = runner();
    await alone.refresh();
    assert.equal(Object.hasOwn(alone.at('/offer/'), 'coming'), false, 'a post with none left to come has none');
  });

  test('a saved coming version that is refused where it is asked for is told on its post\'s page, and nowhere else', async () => {
    files[VERSION] = version({ title: '' });
    const preview = runner();
    await preview.prepare(null, VERSION);
    const about = preview.at('/offer/', null, VERSION);
    assert.equal(about.title, 'The offer');
    assert.equal(about.refusals.length, 1);
    assert.equal(about.refusals[0].field.name, 'title');
    assert.deepEqual(about.coming.map(({ shown }) => shown), [true]);
    assert.deepEqual(preview.at('/offer/').refusals, []);
  });

  test('takes a file asked for to one it holds, a post\'s or a coming version\'s, and anything else to none', async () => {
    const preview = runner();
    assert.equal(preview.coming('articles-coming/cccccccccccc'), null, 'before anything is read');
    await preview.refresh();
    assert.equal(preview.coming('articles-coming/cccccccccccc'), VERSION);
    assert.equal(preview.coming('articles/aaaaaaaaaaaa'), POST);
    for (const asked of ['articles-coming/none', 'settings', '../articles/aaaaaaaaaaaa', '', null, undefined]) assert.equal(preview.coming(asked), null, String(asked));
  });

  test('gives a saved coming version\'s page: its post\'s, with the version, at the moment it goes out', async () => {
    files[SECOND] = version({ slug: 'the-offer-is-open', status: 'scheduled', moment: AHEAD });
    const preview = runner();
    assert.deepEqual(await preview.postPage(VERSION), { address: `/offer/${ASKED}`, moment: null, title: 'The offer', refusals: [] });
    assert.deepEqual(await preview.postPage(SECOND), { address: '/the-offer-is-open/?konzilo-version=articles-coming%2Fdddddddddddd', moment: AHEAD, title: 'The offer', refusals: [] });
    files[VERSION] = version({ versionOf: 'none' });
    assert.equal((await runner().postPage(VERSION)).address, null);
  });

  test('a coming version whose post is gone is asked for as nothing: no page of its own, in the pane and in a tab, and every other page as it is', async () => {
    files['articles/bbbbbbbbbbbb.md'] = sourcePost(fields({ title: 'Another', slug: 'another' }), 'Another page.');
    const before = runner();
    await before.show(null);
    assert.equal((await before.postPage(VERSION)).address, `/offer/${ASKED}`);
    // The post is deleted, and its coming version restored from the Deleted page, which stays. The
    // content folder's ledger remembers the post, and its address.
    delete files[POST];
    for (const fields of [{}, { status: 'scheduled', moment: AHEAD }, { status: 'published' }]) {
      files[VERSION] = version(fields);
      const preview = runner();
      await preview.refresh();
      assert.equal(preview.coming('articles-coming/cccccccccccc'), VERSION, 'the file is one the preview holds');
      assert.deepEqual(await preview.postPage(VERSION), { address: null, moment: null, title: 'The offer', refusals: [] }, 'which the gate answers as a post the preview does not hold');
      assert.deepEqual(await preview.take({ path: VERSION, fields: versionFields({ ...fields, body: 'The offer opens on Monday.' }) }), { address: null, refusals: [], moment: null });
      await preview.show(null, VERSION);
      assert.equal(existsSync(join(content, PAGE)), false, 'its post has no page');
      assert.equal(preview.at('/offer/', null, VERSION), null);
      assert.equal(preview.notFoundAt('/offer/', null, VERSION), null);
      assert.match(read('articles/another.md'), /Another page\./);
      assert.equal(preview.at('/another/', null, VERSION).file, 'articles/bbbbbbbbbbbb.md');
      assert.deepEqual(preview.timeline().map(({ at }) => at), [null], 'and it stands at no moment of the timeline');
      assert.deepEqual(preview.waiting(), []);
    }
  });

  test('gives the pane the preview\'s own page of a post of a type without an address for its coming version', async () => {
    files = { 'inserts/aaaaaaaaaaaa.md': sourcePost({ title: 'A note', slug: 'a-note', status: 'published' }, 'Words.') };
    const preview = runner();
    const shown = await preview.take({ path: 'inserts-coming/cccccccccccc.md', fields: { title: 'A note', slug: 'a-note', versionOf: 'aaaaaaaaaaaa', status: 'draft', body: 'New words.' } });
    assert.equal(shown.address, '/_konzilo/preview/insert/inserts/a-note/?konzilo-version=inserts-coming%2Fcccccccccccc');
    await preview.show(null, 'inserts-coming/cccccccccccc.md');
    assert.match(read('inserts/a-note.md'), /New words\./);
  });

  test('the page in the pane beside its form is known by the version, with the moment the version goes out as its draft now stands', async () => {
    const preview = runner();
    for (const at of [AHEAD, '2027-06-01T09:00:00Z', '2026-11-20T09:00:00Z']) {
      await preview.take({ path: VERSION, fields: versionFields({ status: 'scheduled', moment: at, body: 'The offer is open.' }) });
      assert.deepEqual(await preview.pane('/offer/', AHEAD, VERSION), { moment: at, coming: VERSION, staying: null }, at);
    }
    assert.equal(await preview.pane('/offer/', AHEAD), null, 'the post itself is in no pane');
    assert.equal(await preview.pane('/offer/', AHEAD, 'articles-coming/nowhere.md'), null);
  });

  test('the page in the pane beside the post\'s own form is the post as the form holds it, also where the moment it is moved to has a coming version out', async () => {
    files[VERSION] = version({ status: 'scheduled', moment: AHEAD }, 'The offer is open.');
    const preview = runner();
    const fields = { title: 'The offer', slug: 'offer', status: 'scheduled', body: 'No offer yet.' };
    files[POST] = post({ status: 'scheduled', date: '2026-11-20T09:00:00Z' });
    assert.equal((await preview.take({ path: POST, fields: { ...fields, date: '2026-11-20T09:00:00Z' } })).address, '/offer/');
    await preview.take({ path: POST, fields: { ...fields, date: '2027-06-01T09:00:00Z' } });
    assert.deepEqual(await preview.pane('/offer/', '2026-11-20T09:00:00Z'), { moment: '2027-06-01T09:00:00Z', coming: POST, staying: null });
  });

  test('a coming version whose post the preview alone shows waits for its post\'s moment where that is later', async () => {
    files[POST] = post({ status: 'scheduled', date: AHEAD });
    const preview = runner();
    const shown = await preview.take({ path: VERSION, fields: versionFields({ body: 'The offer is open.' }) });
    assert.deepEqual(shown, { address: `/offer/${ASKED}`, refusals: [], moment: AHEAD });
  });
});
