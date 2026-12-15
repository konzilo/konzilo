// The fields of a post's form that read from the service before they can say what they hold, as
// they are drawn, on a React of a few lines: *Published with* (ADR 0084), *Share links* (ADR 0032)
// and *Publishing* (ADR 0031). Each stands from its first draw in the room it takes once read, with
// a line that says it is reading, its controls switched off, and marked busy; fills in where it
// stands; and, drawn anew for a post it has read, shows what it last read at once and reads again.
// That nothing under them moves in a browser is proved in acceptance/reading-fields.test.js.

import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';

import { useInterfaceLanguage } from '../src/cms/interface-language.js';
import { setReadOnly } from '../src/cms/lock/read-only.js';
import { publishingField } from '../src/cms/publishing/view.js';
import { registerPublishingSets } from '../src/cms/publishing-sets/register.js';
import { PUBLISHED_WITH_WIDGET } from '../src/cms/publishing-sets/widget.js';
import { sharesField } from '../src/cms/shares/field.js';
import { aReact, find, textOf } from './lib/react.js';

const FORGEJO = 'https://git.example.com/api/v1';
const CONFIG = { backend: { api_root: FORGEJO, repo: 'site/source', branch: 'main' } };
const TYPES = [{ name: 'article', label: 'Article' }];

// What the service says of two posts: a draft, and one that has gone out.
const STATUS = {
  posts: [
    { file: 'articles/the-draft.md', status: 'draft', stillShown: false, type: 'article', title: 'The draft' },
    { file: 'articles/the-other.md', status: 'draft', stillShown: false, type: 'article', title: 'The other' },
    { file: 'articles/the-news.md', status: 'live', stillShown: true, type: 'article', title: 'The news', wentOut: true, address: '/articles/the-news/' },
  ],
  others: { refusals: [], warnings: [] },
};

// Who is signed in: someone new at each test, since what a field last read is kept for the one who
// read it, for as long as the editor is open.
let signedIn;
let tests = 0;
const waits = { setTimeout: globalThis.setTimeout, clearTimeout: globalThis.clearTimeout };
beforeEach(() => {
  useInterfaceLanguage('en');
  tests += 1;
  signedIn = `anna-${tests}`;
  globalThis.localStorage = { getItem: () => JSON.stringify({ token: signedIn }) };
});
afterEach(() => {
  setReadOnly(false);
  Object.assign(globalThis, waits);
  delete globalThis.fetch;
  delete globalThis.localStorage;
  delete globalThis.__SVELTIA_CMS_REACT__;
});

// A post's share links as the service gives them where it has none yet: both kinds allowed, three
// days, and mail to send a personal link with.
const NO_SHARES = { shares: [], kinds: ['open', 'personal'], days: 3, personal: true };
const HINT = 'A share link lets someone without an account read this post as it was last saved, with the published site around it, for 3 days, until it is revoked, or until the post is published.';

// The service and Forgejo, which answer nothing until `answer()` is called: the publish status with
// `status`, the file of publishing sets with `sets`, or as a source that holds none, and a post's
// share links with `shares`, or, where that is a number, with that status, 403 as for a legal page
// asked for by an Editor. A link asked for is answered with `made`, { status, body }.
function heldBack({ status = STATUS, sets = null, shares = NO_SHARES, made = { status: 404, body: {} } } = {}) {
  let answer;
  const answered = new Promise((go) => {
    answer = go;
  });
  const json = (body, code = 200) => ({ ok: code < 400, status: code, json: async () => body });
  const file = sets === null ? [] : [{ name: 'publishing-sets.json', type: 'file' }];
  globalThis.fetch = async (address, init) => {
    await answered;
    if (address === '/_konzilo/shares' && init?.method === 'POST') return json(made.body, made.status);
    if (address === '/_konzilo/status') return status === null ? json({}, 502) : json(status);
    if (address.startsWith('/_konzilo/shares?post=')) return typeof shares === 'number' ? json({ adminOnly: shares === 403 }, shares) : json(shares);
    if (address.startsWith(`${FORGEJO}/repos/site/source/contents?`)) return json(file);
    if (address.startsWith(`${FORGEJO}/repos/site/source/contents/publishing-sets.json?`)) return json({ content: Buffer.from(JSON.stringify({ sets: sets.map((members) => ({ members: members.map((post) => ({ post })) })) })).toString('base64'), sha: 'a' });
    return json({}, 404);
  };
  return { answer };
}

// A post's form: its entry, as Sveltia gives it, a new post's with no `id`.
const entryOf = (id, status = 'draft', collection = 'articles') => ({ get: (key) => ({ slug: id, collection, data: { status } })[key] });

// The field *Published with* of a post's form, drawn anew: `draw()` draws it until it holds still.
function publishedWith(id, status) {
  const { react, draw } = aReact();
  globalThis.__SVELTIA_CMS_REACT__ = react;
  const widgets = {};
  registerPublishingSets({ registerFieldType: (name, widget) => { widgets[name] = widget; }, registerEventListener: () => {} }, CONFIG);
  const field = { get: (key) => ({ types: TYPES })[key] };
  const Field = () => react.createElement(widgets[PUBLISHED_WITH_WIDGET], { value: '', onChange: () => {}, entry: entryOf(id, status), field, forID: 'set' });
  return { draw: () => draw(Field) };
}

// The field *Share links* of a post's form, drawn anew.
function shareLinks(id, status, collection) {
  const { react, draw } = aReact();
  globalThis.__SVELTIA_CMS_REACT__ = react;
  const field = { get: () => undefined };
  const Field = () => react.createElement(sharesField(), { entry: entryOf(id, status, collection), field, forID: 'shares' });
  return { draw: () => draw(Field) };
}

// The field *Publishing* of a post's form, on a type of the site's own, drawn anew.
function publishing(id, collection = 'reports') {
  const { react, draw } = aReact();
  globalThis.__SVELTIA_CMS_REACT__ = react;
  const Field = () => react.createElement(publishingField({ site: 'https://www.example.com' }), { entry: entryOf(id, 'draft', collection) });
  return { draw: () => draw(Field) };
}

const rooms = (tree) => find(tree, (element) => element.type === 'p' && element.props.style?.visibility === 'hidden').map(textOf);
const lines = (tree) => find(tree, (element) => element.type === 'p' && element.props.style?.visibility !== 'hidden').map(textOf);
const controls = (tree) => find(tree, (element) => ['select', 'button', 'input'].includes(element.type));
const busy = (tree) => find(tree, (element) => element.props['aria-busy'] !== undefined).map((element) => element.props['aria-busy']);
// What a reading line says, and the words whose room it keeps, where it keeps another line's.
const reading = (tree) => find(tree, (element) => element.props['data-reading'] !== undefined).map((line) => {
  const [room] = find(line, (element) => element.props.style?.visibility === 'hidden');
  const said = find(line, (element) => element.type === 'span' && element.props.style?.visibility !== 'hidden');
  return room ? { says: textOf(said[0]), room: textOf(room) } : { says: textOf(line) };
});
const live = (tree) => find(tree, (element) => element.props.role === 'status' || element.props.role === 'alert' || element.props['aria-live'] !== undefined);

test('Published with stands as a post published alone while it reads, with its reading line, its picker switched off, and marked busy, and fills in where it stands', async () => {
  const service = heldBack();
  const field = publishedWith('the-draft');

  const first = await field.draw();
  assert.deepEqual(reading(first), [{ says: 'Reading the publishing set…', room: 'This post is published alone.' }]);
  assert.deepEqual(busy(first), ['true']);
  assert.deepEqual(controls(first).map((one) => [one.type, one.props.disabled]), [['select', true], ['button', true]]);
  assert.deepEqual(find(first, (element) => element.type === 'option').map(textOf), ['Choose a post']);
  assert.ok(lines(first).some((line) => line.startsWith('The posts listed go out together with this one')), 'its explanation is there from the first');
  assert.deepEqual(live(first), [], 'the reading line is no live region');

  service.answer();
  const read = await field.draw();
  assert.deepEqual(reading(read), []);
  assert.deepEqual(busy(read), []);
  assert.equal(lines(read)[0], 'This post is published alone.');
  assert.equal(find(read, (element) => element.type === 'select')[0].props.disabled, false);
  assert.deepEqual(find(read, (element) => element.type === 'option').map(textOf), ['Choose a post', 'The other (Article)']);
  assert.deepEqual(live(read), [], 'and its filling in is announced by none');
});

test('Published with of a saved post whose form says published reads in the room of the line a post that has gone out has, and a new post\'s as any other\'s', async () => {
  const FREE = 'This post has gone out, so it is free of every publishing set: its later changes go out alone, and it cannot be published with other posts.';
  const service = heldBack();
  const field = publishedWith('the-news', 'published');

  const first = await field.draw();
  assert.deepEqual(reading(first), [{ says: 'Reading the publishing set…', room: FREE }]);
  assert.deepEqual(busy(first), ['true']);
  assert.deepEqual(controls(first), [], 'it offers nothing');
  assert.equal(find(first, (element) => element.type === 'p').length, 1, 'and holds that line alone');

  service.answer();
  const read = await field.draw();
  assert.deepEqual(lines(read), [FREE]);
  assert.deepEqual(busy(read), []);

  // A new post has never gone out, whatever its form says.
  heldBack();
  const unsaved = await publishedWith('', 'published').draw();
  assert.deepEqual(reading(unsaved), [{ says: 'Reading the publishing set…', room: 'This post is published alone.' }]);
});

test('Published with keeps its picker, switched off, while the form is read-only only until its lock is answered for, and has none in a form that can only be read', async () => {
  // A saved post's form as it opens: read-only until the service has answered for its lock.
  setReadOnly(true, { asked: true });
  heldBack().answer();
  const field = publishedWith('the-draft');
  const opening = await field.draw();
  assert.equal(lines(opening)[0], 'This post is published alone.');
  assert.deepEqual(controls(opening).map((one) => [one.type, one.props.disabled]), [['select', true], ['button', true]]);

  // The tab holds the lock: the picker is on, where it stood.
  setReadOnly(false);
  assert.deepEqual(controls(await field.draw()).map((one) => [one.type, one.props.disabled]), [['select', false], ['button', true]]);

  // Another tab holds it, and this one reads: no picker.
  setReadOnly(true);
  assert.deepEqual(controls(await field.draw()), []);
  heldBack();
  const readOnly = await publishedWith('the-other').draw();
  assert.deepEqual(reading(readOnly), [{ says: 'Reading the publishing set…', room: 'This post is published alone.' }]);
  assert.deepEqual(controls(readOnly), []);
});

test('Published with drawn anew for a post it has read shows what it last read at once, with its picker on, reads again, and takes an answer that differs', async () => {
  heldBack().answer();
  await publishedWith('the-draft').draw();

  // The form drawn anew, as by a choice of where the preview stands, with the service slow.
  const service = heldBack({ sets: [['the-draft', 'the-other']] });
  const field = publishedWith('the-draft');
  const first = await field.draw();
  assert.deepEqual(reading(first), []);
  assert.deepEqual(busy(first), []);
  assert.equal(lines(first)[0], 'This post is published alone.');
  assert.equal(find(first, (element) => element.type === 'select')[0].props.disabled, false);
  assert.deepEqual(find(first, (element) => element.type === 'option').map(textOf), ['Choose a post', 'The other (Article)']);

  service.answer();
  const read = await field.draw();
  assert.deepEqual(find(read, (element) => element.type === 'a').map(textOf), ['The other']);

  // Another post's form has read nothing yet, and neither has the same post's for someone else.
  heldBack();
  assert.equal(reading(await publishedWith('the-other').draw()).length, 1);
  signedIn = 'ebba';
  assert.equal(reading(await publishedWith('the-draft').draw()).length, 1);
});

test('Share links stands as a post with no links yet while it reads, with its reading line where its hint will be, its controls switched off, and marked busy, and fills in where it stands', async () => {
  const service = heldBack();
  const field = shareLinks('the-draft');

  const first = await field.draw();
  assert.deepEqual(reading(first), [{ says: 'Reading the share links…', room: HINT }]);
  assert.deepEqual(rooms(first), ['No share links yet.'], 'the room of the line that says it has none');
  assert.deepEqual(busy(first), ['true']);
  assert.deepEqual(controls(first).map((one) => [one.props.type, one.props.disabled, textOf(one)]), [['radio', true, ''], ['radio', true, ''], ['button', true, 'Make a share link']]);
  assert.deepEqual(live(first), []);

  service.answer();
  const read = await field.draw();
  assert.deepEqual(reading(read), []);
  assert.deepEqual(rooms(read), []);
  assert.deepEqual(busy(read), []);
  assert.deepEqual(lines(read), [HINT, 'No share links yet.']);
  assert.deepEqual(controls(read).map((one) => [one.props.type, one.props.disabled, textOf(one)]), [['radio', false, ''], ['radio', false, ''], ['button', false, 'Make a share link']]);
  assert.deepEqual(live(read), []);
});

test('Share links drawn anew for a post it has read shows what it last read at once, with its controls on, reads again, and takes an answer that differs', async () => {
  heldBack().answer();
  await shareLinks('the-draft').draw();

  const link = { id: 'a-link', kind: 'open', state: 'open', endsAt: '2026-12-18T09:00:00Z', madeBy: 'anna', madeAt: '2026-12-15T09:00:00Z', language: null, buildFailed: false };
  const service = heldBack({ shares: { ...NO_SHARES, shares: [link], days: 5 } });
  const field = shareLinks('the-draft');
  const first = await field.draw();
  assert.deepEqual(reading(first), []);
  assert.deepEqual(busy(first), []);
  assert.deepEqual(lines(first), [HINT, 'No share links yet.']);
  assert.deepEqual(controls(first).map((one) => one.props.disabled), [false, false, false]);

  service.answer();
  const read = await field.draw();
  assert.deepEqual(lines(read), [HINT.replace('3 days', '5 days')]);
  assert.equal(find(read, (element) => element.props['data-share'] === 'open').length, 1);

  // Another post's form has read nothing yet, and neither has the same post's for someone else.
  heldBack();
  assert.equal(reading(await shareLinks('the-other').draw()).length, 1);
  signedIn = 'ebba';
  assert.equal(reading(await shareLinks('the-draft').draw()).length, 1);
});

test('Share links that cannot be read says so where it stood reading, and is busy no more', async () => {
  const service = heldBack({ shares: 502 });
  const field = shareLinks('the-draft');
  assert.equal(reading(await field.draw()).length, 1);
  service.answer();
  const read = await field.draw();
  assert.deepEqual(reading(read), []);
  assert.deepEqual(rooms(read), []);
  assert.deepEqual(busy(read), []);
  assert.deepEqual(find(read, (element) => element.props.role === 'alert').map(textOf), ['The share links could not be read or changed just now. Try again in a moment.']);

  // A failure is nothing read: the form drawn anew reads as at first.
  heldBack();
  assert.equal(reading(await shareLinks('the-draft').draw()).length, 1);
});

test('Share links of a legal page says to an Editor that they are an Admin\'s once it has read, and at once in a form drawn anew', async () => {
  const ADMINS = 'Only an Admin can share a legal page.';
  const service = heldBack({ shares: 403 });
  const field = shareLinks('the-draft');
  assert.equal(reading(await field.draw()).length, 1);
  service.answer();
  const read = await field.draw();
  assert.deepEqual([lines(read), busy(read), controls(read)], [[ADMINS], [], []]);

  heldBack({ shares: 403 });
  const anew = await shareLinks('the-draft').draw();
  assert.deepEqual([lines(anew), busy(anew), controls(anew)], [[ADMINS], [], []]);
});

test('Share links of a new post and of a published one wait for no reading', async () => {
  heldBack();
  for (const [field, line] of [[shareLinks(''), 'Save the post before you share it.'], [shareLinks('the-news', 'published'), 'A published post is shared by its address on the site.']]) {
    const tree = await field.draw();
    assert.deepEqual(lines(tree), [line]);
    assert.deepEqual([reading(tree), busy(tree), rooms(tree)], [[], [], []]);
  }
});

// A coming version is shared until it goes out, whatever its status (ADR 0098).
test('Share links in a coming version\'s form stands whatever the version\'s status, keeps the room of a coming version\'s hint while it reads, and says what its link shows', async () => {
  const VERSION_HINT = 'A share link lets someone without an account read this coming version as it was last saved, in its post’s place on the published site, for 3 days, until it is revoked, or until the version goes out.';
  for (const status of ['draft', 'published']) {
    const service = heldBack();
    const field = shareLinks(`the-version-${status}`, status, 'articles-coming');
    const first = await field.draw();
    assert.deepEqual(reading(first), [{ says: 'Reading the share links…', room: VERSION_HINT }]);
    assert.deepEqual(busy(first), ['true']);
    service.answer();
    const read = await field.draw();
    assert.deepEqual(lines(read), [VERSION_HINT, 'No share links yet.']);
    assert.deepEqual(controls(read).filter((one) => one.type === 'button').map((one) => [one.props.disabled, textOf(one)]), [[false, 'Make a share link']]);
  }
  heldBack();
  assert.deepEqual(lines(await shareLinks('', 'draft', 'articles-coming').draw()), ['Save the coming version before you share it.']);
});

test('Share links in a coming version\'s form says of an ended link that the version went out, and of one not built that it is built at the version\'s next save', async () => {
  const link = { id: 'a-link', kind: 'open', state: 'open', path: 'articles-coming/the-version.md', endsAt: '2026-12-18T09:00:00Z', madeBy: 'anna', madeAt: '2026-12-15T09:00:00Z', language: null, buildFailed: true };
  const out = { ...link, id: 'another', state: 'published', buildFailed: false, publishedAt: '2026-12-16T09:00:00Z' };
  heldBack({ shares: { ...NO_SHARES, shares: [link, out] } }).answer();
  const field = shareLinks('the-version', 'scheduled', 'articles-coming');
  await field.draw();
  const read = await field.draw();
  const rows = find(read, (element) => element.type === 'li' && element.props['data-share'] !== undefined).map(textOf);
  assert.equal(rows.length, 2);
  assert.match(rows[0], /Its page could not be built, and is built again when the coming version is next saved\./);
  assert.match(rows[1], /^Ended when the version went out/);
});

test('Share links says why no link was made: in a coming version\'s form that its post is not published, that its post is gone or that it has gone out, and in any form that the address is none', async () => {
  const refused = async (collection, body, status = 409) => {
    heldBack({ made: { status, body } }).answer();
    const field = shareLinks(`the-one-${JSON.stringify(body)}`, 'draft', collection);
    await field.draw();
    const [make] = controls(await field.draw()).filter((one) => one.type === 'button');
    await make.props.onClick();
    return find(await field.draw(), (element) => element.props.role === 'alert').map(textOf);
  };
  assert.deepEqual(await refused('articles-coming', { postUnpublished: true }), ['A share link shows a coming version in its post’s place on the site, so this one cannot be shared while its post is not published.']);
  assert.deepEqual(await refused('articles-coming', { noPost: true }), ['Its post is no longer there, so this coming version cannot be shared.']);
  assert.deepEqual(await refused('articles-coming', { published: true }), ['This coming version has gone out, so it is shared by its post’s address on the site.']);
  assert.deepEqual(await refused('articles', { published: true }), ['A published post is shared by its address on the site.']);
  assert.deepEqual(await refused('articles', { address: 'not-email' }, 400), ['Type one e-mail address for the personal link.']);
  assert.deepEqual(await refused('articles', { kindOff: true }), ['This server does not allow that kind of share link.']);
});

test('Share links in the form of a coming version that has gone out says that it is shared by its post\'s address, and makes none', async () => {
  heldBack().answer();
  setReadOnly(true, { why: 'wentOut' });
  const field = shareLinks('the-version', 'published', 'articles-coming');
  await field.draw();
  const read = await field.draw();
  assert.deepEqual(lines(read), ['This coming version has gone out, so it is shared by its post’s address on the site.']);
  assert.deepEqual(controls(read), []);
});

// A report's status as the service gives it, with the article's, which is another form's.
const reportStatus = (status) => ({ ...STATUS, posts: [...STATUS.posts, { file: 'reports/the-report.md', status, stillShown: false, type: 'report', title: 'The report', ...(status === 'live' ? { address: '/reports/the-report/', wentOut: true } : {}) }] });

test('Publishing stands in one line while it reads, which says it is reading, marked busy, and fills in where it stands', async () => {
  // The field asks again in a while, which a drawing has no while for.
  Object.assign(globalThis, { setTimeout: () => null, clearTimeout: () => {} });
  const service = heldBack({ status: reportStatus('draft') });
  const field = publishing('the-report');

  const first = await field.draw();
  assert.deepEqual(reading(first), [{ says: 'Reading how publishing stands…' }]);
  assert.deepEqual(lines(first), ['Reading how publishing stands…']);
  assert.deepEqual(busy(first), ['true']);
  assert.deepEqual(live(first), [], 'the reading line is no live region');

  service.answer();
  const read = await field.draw();
  assert.deepEqual(reading(read), []);
  assert.deepEqual(lines(read), ['A draft, which is not on the site.']);
  assert.deepEqual(busy(read), []);

  // A coming version that has gone out, whose file still stands, is the post.
  heldBack({ status: { ...STATUS, coming: [], wentOut: [{ file: 'reports-coming/the-version.md', status: 'went-out', post: 'reports/the-report.md' }] } }).answer();
  const out = publishing('the-version', 'reports-coming');
  await out.draw();
  assert.deepEqual(lines(await out.draw()), ['Has gone out, and is now the post.']);

  // A new post has nothing to read.
  heldBack();
  const unsaved = await publishing('').draw();
  assert.deepEqual([lines(unsaved), reading(unsaved), busy(unsaved)], [['Not saved yet.'], [], []]);
});

test('Publishing drawn anew for a post it has read shows what it last read at once, reads again, and takes an answer that differs', async () => {
  Object.assign(globalThis, { setTimeout: () => null, clearTimeout: () => {} });
  heldBack({ status: reportStatus('draft') }).answer();
  await publishing('the-report').draw();

  const service = heldBack({ status: reportStatus('live') });
  const field = publishing('the-report');
  const first = await field.draw();
  assert.deepEqual([lines(first), reading(first), busy(first)], [['A draft, which is not on the site.'], [], []]);

  service.answer();
  assert.deepEqual(lines(await field.draw()), ['Live on the site. Show the page (opens in a new tab)']);

  // Another post's form has read nothing yet, and neither has the same post's for someone else.
  heldBack();
  assert.equal(reading(await publishing('another-report').draw()).length, 1);
  signedIn = 'ebba';
  assert.equal(reading(await publishing('the-report').draw()).length, 1);
});
