// The fields of a post's form that read from the service before they can say what they hold, as
// they are drawn, on a React of a few lines: *Published with* (ADR 0084), *Share links* (ADR 0032)
// and *Publishing* (ADR 0031). Each stands from its first draw in the room it takes once read, with
// a line that says it is reading, its controls switched off, and marked busy; fills in where it
// stands; and, drawn anew for a post it has read, shows what it last read at once and reads again.
// That nothing under them moves in a browser is proved in acceptance/reading-fields.test.js.

import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';

import { useInterfaceLanguage } from '../src/cms/interface-language.js';
import { registerPublishingSets } from '../src/cms/publishing-sets/register.js';
import { PUBLISHED_WITH_WIDGET } from '../src/cms/publishing-sets/widget.js';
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
beforeEach(() => {
  useInterfaceLanguage('en');
  tests += 1;
  signedIn = `anna-${tests}`;
  globalThis.localStorage = { getItem: () => JSON.stringify({ token: signedIn }) };
});
afterEach(() => {
  delete globalThis.fetch;
  delete globalThis.localStorage;
  delete globalThis.__SVELTIA_CMS_REACT__;
});

// The service and Forgejo, which answer nothing until `answer()` is called: the publish status with
// `status`, and the file of publishing sets with `sets`, or as a source that holds none.
function heldBack({ status = STATUS, sets = null } = {}) {
  let answer;
  const answered = new Promise((go) => {
    answer = go;
  });
  const json = (body, code = 200) => ({ ok: code < 400, status: code, json: async () => body });
  const file = sets === null ? [] : [{ name: 'publishing-sets.json', type: 'file' }];
  globalThis.fetch = async (address) => {
    await answered;
    if (address === '/_konzilo/status') return status === null ? json({}, 502) : json(status);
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
