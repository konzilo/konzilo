// The fields only a coming version's form has (ADR 0098), as they are drawn, on a React of a few
// lines: what says which post the form is a coming version of, above its fields; the post's date,
// which takes nothing while the post is dated by the moment the version goes out, and is given the
// date the post has on the site where the file holds none; the choice itself; and the check at
// Save of a moment another coming version of the same post has.

import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, test } from 'node:test';

import { registerComingVersion } from '../src/cms/coming-version/register.js';
import { DATE_BY_MOMENT_WIDGET, VERSION_DATE_WIDGET, VERSION_OF_WIDGET } from '../src/cms/coming-version/widget.js';
import { useGroups } from '../src/cms/groups/values.js';
import { useInterfaceLanguage } from '../src/cms/interface-language.js';
import { setReadOnly } from '../src/cms/lock/read-only.js';
import { registerPublishingSets } from '../src/cms/publishing-sets/register.js';
import { PUBLISHED_WITH_WIDGET } from '../src/cms/publishing-sets/widget.js';
import { momentInZone } from '../src/trigger-words.js';
import { aReact, find, textOf } from './lib/react.js';

const FORGEJO = 'https://git.example.com/api/v1';
const GROUP = ['status', 'date', 'triggers', 'publishedWith', 'moment', 'dateByMoment'];
const versionFields = [
  { name: 'versionOf', widget: VERSION_OF_WIDGET, collection: 'articles' },
  { name: 'group-status', widget: 'konzilo-group', fields: [{ name: 'status' }, { name: 'moment' }, { name: 'triggers', widget: 'konzilo-triggers', momentIn: 'moment' }, { name: 'dateByMoment' }, { name: 'date' }] },
];
const CONFIG = {
  backend: { api_root: FORGEJO, repo: 'site/source', branch: 'main' },
  collections: [
    { name: 'articles', folder: 'articles', fields: [{ name: 'group-status', widget: 'konzilo-group', fields: [{ name: 'status' }, { name: 'date' }] }] },
    { name: 'articles-coming', folder: 'articles-coming', fields: versionFields },
  ],
};
const IN_TWO = { ...CONFIG, i18n: { locales: ['en-GB', 'sv-SE'], default_locale: 'en-GB' } };

const POST_DATE = '2026-10-01T08:00:00Z';
const MOMENT = '2999-12-01T09:00:00Z';
const STATUS = {
  posts: [
    { file: 'articles/aaaaaaaaaaaa.md', status: 'live', stillShown: true, type: 'article', title: 'The offer', wentOut: true, address: '/the-offer/', date: POST_DATE },
    { file: 'articles/bbbbbbbbbbbb.md', status: 'draft', stillShown: false, type: 'article', title: 'A draft' },
  ],
  others: { refusals: [], warnings: [] },
};

let signedIn;
let tests = 0;
beforeEach(() => {
  useInterfaceLanguage('en');
  useGroups({ 'group-status': GROUP });
  tests += 1;
  signedIn = `anna-${tests}`;
  globalThis.localStorage = { getItem: () => JSON.stringify({ token: signedIn }) };
});
afterEach(() => {
  setReadOnly(false);
  useGroups({});
  delete globalThis.fetch;
  delete globalThis.localStorage;
  delete globalThis.__SVELTIA_CMS_REACT__;
});

const json = (body, code = 200) => ({ ok: code < 400, status: code, json: async () => body });
const fileAnswer = (text) => json({ content: Buffer.from(text).toString('base64') });

// The service and Forgejo: the publish status, `status`, null where the service does not answer,
// held back until `answer()` where `held`; and the source's files, by path, a folder's a list of
// its files' names.
function service({ status = STATUS, files = {}, held = false } = {}) {
  let answer = () => {};
  const answered = held ? new Promise((go) => { answer = go; }) : Promise.resolve();
  const asked = [];
  globalThis.fetch = async (address) => {
    asked.push(address);
    if (address === '/_konzilo/status') {
      await answered;
      return status === null ? json({}, 502) : json(status);
    }
    const found = /\/repos\/site\/source\/contents\/([^?]+)\?/.exec(address);
    const path = found ? decodeURIComponent(found[1]) : null;
    if (path === null || !Object.hasOwn(files, path)) return json({}, 404);
    return Array.isArray(files[path]) ? json(files[path].map((name) => ({ name, type: 'file' }))) : fileAnswer(files[path]);
  };
  return { answer, asked };
}

// What the editor registers for a coming version's form, on a React of a few lines: its field
// types by name, with Sveltia's own control of a date and time standing in as an input, and its
// check at Save.
function editor(config = CONFIG) {
  const { react, draw } = aReact();
  globalThis.__SVELTIA_CMS_REACT__ = react;
  const widgets = {};
  const listeners = [];
  const Datetime = (props) => react.createElement('input', { type: 'datetime-local', 'data-sveltia': '', value: props.value ?? '', readOnly: props.readonly === true, onChange: props.onChange });
  registerComingVersion({
    registerFieldType: (name, widget) => { widgets[name] = widget; },
    registerEventListener: (listener) => listeners.push(listener),
    getFieldType: (name) => (name === 'datetime' ? { control: Datetime } : undefined),
  }, config);
  const field = (settings) => ({ get: (key) => settings[key] });
  return {
    drawn: (widget, props) => draw(() => react.createElement(widgets[widget], { forID: 'field', onChange: () => {}, ...props, field: field(props.field ?? {}) })),
    atSave: async (entry) => { for (const { name, handler } of listeners) if (name === 'preSave') await handler({ entry }); },
  };
}

// An entry as Sveltia hands one to a check at Save: its collection, its ID, its path and its data,
// and each other language's data.
const entryOf = ({ id = 'cccccccccccc', collection = 'articles-coming', path = `${collection}/${id}.md`, data, others = {} }) => {
  const held = { collection, slug: id, path, data, i18n: new Map(Object.entries(others).map(([language, one]) => [language, { get: () => one }])) };
  return { get: (key) => held[key] };
};

const lines = (tree) => find(tree, (element) => element.type === 'p').map(textOf);
const links = (tree) => find(tree, (element) => element.type === 'a').map((link) => [textOf(link), link.props.href]);

describe('what says that a form is a coming version\'s', () => {
  const noticeOf = (value, props = {}) => ({ value, field: { collection: 'articles' }, entry: entryOf({ data: {} }), ...props });

  test('names the post by its title, which leads to the post\'s form, and says what visitors read meanwhile', async () => {
    service();
    const tree = await editor().drawn(VERSION_OF_WIDGET, noticeOf('aaaaaaaaaaaa'));
    assert.deepEqual(lines(tree), ['This is a coming version of ‘The offer’.', 'Visitors read the post as it is published until this version goes out.']);
    assert.deepEqual(links(tree), [['The offer', '#/collections/articles/entries/aaaaaaaaaaaa']]);
    assert.deepEqual(find(tree, (element) => element.props['aria-busy'] !== undefined), []);
  });

  test('stands from its first drawing in the room it takes once it has read, saying that it reads, and marked busy', async () => {
    const held = service({ held: true });
    const { drawn } = editor();
    const reading = await drawn(VERSION_OF_WIDGET, noticeOf('aaaaaaaaaaaa'));
    assert.deepEqual(lines(reading), ['Reading which post this is a coming version of…', 'Visitors read the post as it is published until this version goes out.']);
    assert.deepEqual(find(reading, (element) => element.props['aria-busy'] !== undefined).map((element) => element.props['aria-busy']), ['true']);
    held.answer();
    assert.equal(lines(await drawn(VERSION_OF_WIDGET, noticeOf('aaaaaaaaaaaa')))[0], 'This is a coming version of ‘The offer’.');
  });

  test('drawn anew for a post it has read, names it at once', async () => {
    service();
    await editor().drawn(VERSION_OF_WIDGET, noticeOf('aaaaaaaaaaaa'));
    service({ held: true });
    assert.equal(lines(await editor().drawn(VERSION_OF_WIDGET, noticeOf('aaaaaaaaaaaa')))[0], 'This is a coming version of ‘The offer’.');
  });

  // A coming version restored from the Deleted page, whose post is a draft, waits for it once it
  // is set to go out (ADR 0098).
  test('says that it goes out only once its post is published, where its post is not', async () => {
    for (const status of ['draft', 'scheduled', 'held-back']) {
      service({ status: { ...STATUS, posts: STATUS.posts.map((one) => (one.file === 'articles/aaaaaaaaaaaa.md' ? { ...one, status } : one)) } });
      const tree = await editor().drawn(VERSION_OF_WIDGET, noticeOf('aaaaaaaaaaaa'));
      assert.deepEqual(lines(tree), ['This is a coming version of ‘The offer’.', 'Its post is not published, so this version goes out only once the post is.'], status);
    }
    useInterfaceLanguage('sv');
    assert.deepEqual(lines(await editor().drawn(VERSION_OF_WIDGET, noticeOf('aaaaaaaaaaaa')))[1], 'Dess inlägg är inte publicerat, så den här versionen går ut först när inlägget har publicerats.');
  });

  test('says that its post is no more where the source holds no such post, and that it then never goes out', async () => {
    service();
    assert.deepEqual(lines(await editor().drawn(VERSION_OF_WIDGET, noticeOf('zzzzzzzzzzzz'))), ['The post this is a coming version of is no longer there, so this version never goes out.']);
    assert.deepEqual(lines(await editor().drawn(VERSION_OF_WIDGET, noticeOf(''))), ['The post this is a coming version of is no longer there, so this version never goes out.']);
  });

  test('says of one that has gone out that it is now the post, which leads to the post\'s form, and nothing of what visitors read until it goes out', async () => {
    service();
    setReadOnly(true, { why: 'wentOut' });
    const tree = await editor().drawn(VERSION_OF_WIDGET, noticeOf('aaaaaaaaaaaa'));
    assert.deepEqual(lines(tree), ['This coming version has gone out and is now the post ‘The offer’.']);
    assert.deepEqual(links(tree), [['The offer', '#/collections/articles/entries/aaaaaaaaaaaa']]);
    service({ status: null });
    const unread = await editor().drawn(VERSION_OF_WIDGET, noticeOf('aaaaaaaaaaaa'));
    assert.deepEqual([lines(unread), links(unread)], [['This coming version has gone out and is now the post.'], []], 'where the post\'s title cannot be read');
    useInterfaceLanguage('sv');
    service();
    assert.deepEqual(lines(await editor().drawn(VERSION_OF_WIDGET, noticeOf('aaaaaaaaaaaa'))), ['Den här kommande versionen har gått ut och är nu inlägget ”The offer”.']);
  });

  test('says that it is a coming version, without the post\'s title, where the service cannot be read', async () => {
    service({ status: null });
    const tree = await editor().drawn(VERSION_OF_WIDGET, noticeOf('aaaaaaaaaaaa'));
    assert.deepEqual(lines(tree), ['This is a coming version of a post whose title cannot be read just now.', 'Visitors read the post as it is published until this version goes out.']);
    assert.deepEqual(links(tree), []);
  });
});

describe('the date in a coming version\'s form', () => {
  const dateOf = (value, values, more = {}) => {
    const changes = [];
    return { changes, props: { value, onChange: (next) => changes.push(next), field: { collection: 'articles', label: 'Date' }, entry: entryOf({ data: { versionOf: 'aaaaaaaaaaaa' } }), group: { values: { status: 'draft', date: value, ...values }, change: () => {} }, ...more } };
  };
  const inputs = (tree) => find(tree, (element) => element.type === 'input');

  test('is the post\'s date, written by hand in Sveltia\'s own control of a date and time', async () => {
    service();
    const { props, changes } = dateOf('2026-03-03T08:00:00Z', {});
    const tree = await editor().drawn(VERSION_DATE_WIDGET, props);
    const [input] = inputs(tree);
    assert.equal(input.props.value, '2026-03-03T08:00:00Z');
    assert.equal(input.props.readOnly, false);
    assert.deepEqual(lines(tree), []);
    input.props.onChange('2026-11-01T00:00:00Z');
    assert.deepEqual(changes, ['2026-11-01T00:00:00Z']);
  });

  test('takes nothing, shows none and says that the date is set when the version goes out, while the post is dated by that moment', async () => {
    service();
    const { props, changes } = dateOf('', { dateByMoment: true });
    const tree = await editor().drawn(VERSION_DATE_WIDGET, props);
    const [input] = inputs(tree);
    assert.equal(input.props.value, '');
    assert.equal(input.props.readOnly, true);
    assert.deepEqual(lines(tree), ['The date is set when this version goes out.']);
    assert.deepEqual(changes, [], 'and it is given no date from its post');
    // A screen reader meets the note with the field, in a group named by the field's label.
    const [group] = find(tree, (element) => element.props.className === 'konzilo-version-date');
    const [note] = find(tree, (element) => element.type === 'p');
    assert.deepEqual([group.props.role, group.props['aria-labelledby'], group.props['aria-describedby']], ['group', 'field-label', note.props.id]);
  });

  test('is given the date the post has on the site where the form holds none', async () => {
    service();
    const { props, changes } = dateOf('', {});
    await editor().drawn(VERSION_DATE_WIDGET, props);
    assert.deepEqual(changes, [POST_DATE]);
  });

  // Sveltia may draw a form anew from its file while the form's lock is asked for, and what the
  // field was given then goes.
  test('is given the date again at its next drawing while the form still holds none', async () => {
    service();
    const { props, changes } = dateOf('', {});
    const { drawn } = editor();
    await drawn(VERSION_DATE_WIDGET, props);
    await drawn(VERSION_DATE_WIDGET, props);
    assert.deepEqual(changes, [POST_DATE, POST_DATE]);
    await drawn(VERSION_DATE_WIDGET, { ...props, value: POST_DATE });
    assert.deepEqual(changes, [POST_DATE, POST_DATE], 'and no more once it holds it');
  });

  test('is left empty where the service says no date of the post, and in a form that is read-only', async () => {
    service({ status: { ...STATUS, posts: STATUS.posts.map(({ date, ...one }) => one) } });
    const undated = dateOf('', {});
    await editor().drawn(VERSION_DATE_WIDGET, undated.props);
    assert.deepEqual(undated.changes, []);
    service();
    setReadOnly(true);
    const readOnly = dateOf('', {});
    await editor().drawn(VERSION_DATE_WIDGET, readOnly.props);
    assert.deepEqual(readOnly.changes, []);
  });
});

describe('the choice to date the post by the moment the version goes out', () => {
  const choiceOf = (value, more = {}) => {
    const changes = [];
    return { changes, props: { value, field: { label: 'Date the post by the moment this version goes out' }, group: { values: { dateByMoment: value, date: POST_DATE }, change: (patch) => changes.push(patch) }, ...more } };
  };
  const box = (tree) => find(tree, (element) => element.type === 'input' && element.props.type === 'checkbox')[0];

  test('is a checkbox named by its own words, off at first', async () => {
    const { props } = choiceOf('');
    const tree = await editor().drawn(DATE_BY_MOMENT_WIDGET, props);
    assert.equal(box(tree).props.checked, false);
    const [label] = find(tree, (element) => element.type === 'label');
    assert.equal(textOf(label), 'Date the post by the moment this version goes out');
    assert.equal(label.props.htmlFor, box(tree).props.id);
  });

  test('turned on, holds the choice and empties the date; turned off, holds nothing', async () => {
    const off = choiceOf('');
    box(await editor().drawn(DATE_BY_MOMENT_WIDGET, off.props)).props.onChange({ target: { checked: true } });
    assert.deepEqual(off.changes, [{ dateByMoment: true, date: '' }]);
    const on = choiceOf(true);
    const tree = await editor().drawn(DATE_BY_MOMENT_WIDGET, on.props);
    assert.equal(box(tree).props.checked, true);
    box(tree).props.onChange({ target: { checked: false } });
    assert.deepEqual(on.changes, [{ dateByMoment: '' }]);
  });

  test('is switched off in a form that is read-only', async () => {
    setReadOnly(true);
    assert.equal(box(await editor().drawn(DATE_BY_MOMENT_WIDGET, choiceOf('').props)).props.disabled, true);
  });
});

describe('the check at Save of a coming version scheduled for a moment', () => {
  const other = '---\nversionOf: aaaaaaaaaaaa\ntitle: The offer, opened\nstatus: scheduled\nmoment: 2999-12-01T09:00:00Z\n---\n';
  const refusalOf = async (run) => {
    try {
      await run();
      return null;
    } catch (error) {
      return error.message;
    }
  };
  const scheduled = { versionOf: 'aaaaaaaaaaaa', 'group-status': { status: 'scheduled', moment: MOMENT } };

  test('stops one at a moment another coming version of the same post has, naming the other', async () => {
    service({ files: { 'articles-coming': ['cccccccccccc.md', 'dddddddddddd.md'], 'articles-coming/dddddddddddd.md': other, 'articles-coming/cccccccccccc.md': other } });
    const refusal = await refusalOf(() => editor().atSave(entryOf({ data: scheduled })));
    assert.equal(refusal, '‘The offer, opened’, another coming version of this post, is scheduled for the same moment, and only one of them can replace the post then. Change the moment of one of them.');
  });

  test('lets through one at a moment of its own, a draft, one that waits for triggers, and a post', async () => {
    const files = { 'articles-coming': ['dddddddddddd.md'], 'articles-coming/dddddddddddd.md': other };
    const { asked } = service({ files });
    const { atSave } = editor();
    assert.equal(await refusalOf(() => atSave(entryOf({ data: { ...scheduled, 'group-status': { status: 'scheduled', moment: '2999-12-02T09:00:00Z' } } }))), null);
    const before = asked.length;
    assert.equal(await refusalOf(() => atSave(entryOf({ data: { ...scheduled, 'group-status': { status: 'draft', moment: MOMENT } } }))), null);
    assert.equal(await refusalOf(() => atSave(entryOf({ data: { ...scheduled, 'group-status': { status: 'scheduled', moment: '', triggers: [[{ moment: MOMENT }, { published: [[{ type: 'article' }]] }]] } } }))), null);
    assert.equal(await refusalOf(() => atSave(entryOf({ collection: 'articles', id: 'aaaaaaaaaaaa', data: { 'group-status': { status: 'scheduled', date: MOMENT } } }))), null);
    assert.equal(asked.length, before, 'none of which asks the source for anything');
  });

  test('on a site in several languages holds each language against the coming versions in its own, and names the language', async () => {
    const files = { 'articles-coming/sv-SE': ['dddddddddddd.md'], 'articles-coming/sv-SE/dddddddddddd.md': other.replace('The offer, opened', 'Erbjudandet, öppnat'), 'articles-coming/en-GB': [] };
    service({ files });
    const entry = entryOf({ path: 'articles-coming/en-GB/cccccccccccc.md', data: scheduled, others: { 'sv-SE': scheduled } });
    const refusal = await refusalOf(() => editor(IN_TWO).atSave(entry));
    assert.equal(refusal, 'Swedish (Sweden): ‘Erbjudandet, öppnat’, another coming version of this post, is scheduled for the same moment, and only one of them can replace the post then. Change the moment of one of them.');
  });

  // The intake refuses a coming version dated after the moment it goes out, at that moment, since
  // its post would be published with a date ahead and leave the site until then (ADR 0098): the
  // form stops it at Save where it knows that moment, naming the two fields that disagree.
  const at = (moment) => momentInZone('en-GB')(moment);
  const AFTER = '2999-12-02T09:00:00Z';
  test('stops one scheduled for a moment whose date lies after that moment, naming the date and the moment', async () => {
    service({ files: { 'articles-coming': [] } });
    const late = { versionOf: 'aaaaaaaaaaaa', 'group-status': { status: 'scheduled', moment: MOMENT, date: AFTER } };
    assert.equal(await refusalOf(() => editor().atSave(entryOf({ data: late }))), `‘Date’ says ${at(AFTER)}, which lies after ‘Moment’, ${at(MOMENT)}, when this version goes out, and its post would leave the site until that date. Give it a date no later than the moment, or date the post by the moment this version goes out.`);
    const atTheMoment = { versionOf: 'aaaaaaaaaaaa', 'group-status': { status: 'scheduled', moment: MOMENT, date: '2999-12-01T09:00:00.000Z' } };
    assert.equal(await refusalOf(() => editor().atSave(entryOf({ data: atTheMoment }))), null, 'a date at the moment is taken');
  });

  test('stops one set to published whose date lies ahead, naming the date and the status', async () => {
    service({ files: { 'articles-coming': [] } });
    const ahead = { versionOf: 'aaaaaaaaaaaa', 'group-status': { status: 'published', date: AFTER } };
    assert.equal(await refusalOf(() => editor().atSave(entryOf({ data: ahead }))), `‘Date’ says ${at(AFTER)}, which lies ahead, while ‘Status’ says Published, and this version goes out at the next build: its post would leave the site until that date. Give it a date no later than now, or date the post by the moment this version goes out.`);
    const before = { versionOf: 'aaaaaaaaaaaa', 'group-status': { status: 'published', date: POST_DATE } };
    assert.equal(await refusalOf(() => editor().atSave(entryOf({ data: before }))), null);
  });

  test('lets through a draft, one that dates its post by the moment it goes out, one that waits for triggers and one with no date', async () => {
    service({ files: { 'articles-coming': [] } });
    const triggers = [[{ moment: MOMENT }, { published: [[{ words: 'launch' }]], since: POST_DATE }]];
    for (const values of [
      { status: 'draft', date: AFTER },
      { status: 'scheduled', moment: MOMENT, dateByMoment: true, date: AFTER },
      { status: 'published', dateByMoment: true, date: AFTER },
      { status: 'scheduled', triggers, date: AFTER },
      { status: 'scheduled', moment: MOMENT },
    ]) assert.equal(await refusalOf(() => editor().atSave(entryOf({ data: { versionOf: 'aaaaaaaaaaaa', 'group-status': values } }))), null, JSON.stringify(values));
  });

  test('names the language whose date lies after its moment, on a site in two', async () => {
    service({ files: { 'articles-coming/en-GB': [], 'articles-coming/sv-SE': [] } });
    const late = { versionOf: 'aaaaaaaaaaaa', 'group-status': { status: 'scheduled', moment: MOMENT, date: AFTER } };
    const refusal = await refusalOf(() => editor(IN_TWO).atSave(entryOf({ path: 'articles-coming/en-GB/cccccccccccc.md', data: scheduled, others: { 'sv-SE': late } })));
    assert.match(refusal, /^Swedish \(Sweden\): ‘Date’ says /);
  });

  test('lets the save through where the source cannot be read, since the build takes the later file of the two', async () => {
    service();
    globalThis.fetch = async () => json({}, 500);
    assert.equal(await refusalOf(() => editor().atSave(entryOf({ data: scheduled }))), null);
  });
});

// A coming version is a member of a publishing set by its own ID, and is named among the members,
// and among what may be picked, by its post's title, as one.
describe('the field Published with', () => {
  const STANDING = {
    posts: [
      ...STATUS.posts,
      { file: 'articles/dddddddddddd.md', status: 'draft', stillShown: false, type: 'article', title: 'The press release' },
      { file: 'articles-coming/cccccccccccc.md', status: 'draft', stillShown: false, type: 'article', title: 'The offer, opened', versionOf: 'aaaaaaaaaaaa' },
      { file: 'pages-coming/eeeeeeeeeeee.md', status: 'draft', stillShown: false, type: 'page', title: 'Terms, as they will read', versionOf: 'ffffffffffff' },
      { file: 'pages/ffffffffffff.md', status: 'live', stillShown: true, type: 'page', title: 'Terms', wentOut: true },
    ],
    others: { refusals: [], warnings: [] },
  };
  const sets = (...members) => JSON.stringify({ sets: [{ members: members.map((post) => ({ post })) }] });

  function publishedWith(id, collection) {
    const { react, draw } = aReact();
    globalThis.__SVELTIA_CMS_REACT__ = react;
    const widgets = {};
    const listeners = [];
    registerPublishingSets({ registerFieldType: (name, widget) => { widgets[name] = widget; }, registerEventListener: (listener) => listeners.push(listener) }, CONFIG);
    const field = { get: (key) => ({ types: [{ name: 'article', label: 'Article' }, { name: 'page', label: 'Page' }] })[key] };
    const entry = (data = {}) => entryOf({ id, collection, data });
    return {
      draw: (data = { status: 'draft' }) => draw(() => react.createElement(widgets[PUBLISHED_WITH_WIDGET], { value: '', onChange: () => {}, entry: entry(data), field, forID: 'set' })),
      atSave: async (data) => { for (const { name, handler } of listeners) if (name === 'preSave') await handler({ entry: entry(data) }); },
    };
  }
  const withSets = (file) => ({ '': [{ name: 'publishing-sets.json' }], 'publishing-sets.json': file });
  // The service, and Forgejo with the file of publishing sets.
  function standing(file, status = STANDING) {
    const held = withSets(file);
    globalThis.fetch = async (address) => {
      if (address === '/_konzilo/status') return json(status);
      if (address.startsWith(`${FORGEJO}/repos/site/source/contents?`)) return json([{ name: 'publishing-sets.json', type: 'file' }]);
      if (address.startsWith(`${FORGEJO}/repos/site/source/contents/publishing-sets.json?`)) return json({ content: Buffer.from(held['publishing-sets.json']).toString('base64'), sha: 'a' });
      return json({}, 404);
    };
  }

  test('offers a coming version what it offers a post that has not gone out, with other posts\' coming versions named by their posts', async () => {
    standing(sets());
    const tree = await publishedWith('cccccccccccc', 'articles-coming').draw();
    const options = find(tree, (element) => element.type === 'option').map(textOf);
    assert.deepEqual(options, ['Choose a post', 'A draft (Article)', 'Coming version of ‘Terms’ (Page)', 'The press release (Article)']);
  });

  // A post's form that says published has most often gone out, and is then offered nothing; a
  // coming version's has not, since one that has gone out is its post, whose form is locked: while
  // the field reads, Published chosen in its form moves nothing.
  test('stands while it reads in a coming version\'s form set to published as in its draft\'s, and in a post\'s as in one that has gone out', async () => {
    globalThis.fetch = () => new Promise(() => {});
    const drawn = async (collection, status) => {
      const tree = await publishedWith('cccccccccccc', collection).draw({ 'group-status': { status } });
      return { selects: find(tree, (element) => element.type === 'select').length, lines: lines(tree) };
    };
    const draft = await drawn('articles-coming', 'draft');
    assert.equal(draft.selects, 1, 'its picker, switched off');
    assert.deepEqual(await drawn('articles-coming', 'published'), draft);
    assert.equal((await drawn('articles', 'published')).selects, 0);
  });

  test('names a coming version among a post\'s set by its post\'s title, as one, leading to its own form', async () => {
    standing(sets('dddddddddddd', 'cccccccccccc', 'bbbbbbbbbbbb'));
    const tree = await publishedWith('dddddddddddd', 'articles').draw();
    assert.deepEqual(links(tree), [['A draft', '#/collections/articles/entries/bbbbbbbbbbbb'], ['Coming version of ‘The offer’', '#/collections/articles-coming/entries/cccccccccccc']]);
    const taking = find(tree, (element) => element.type === 'button' && element.props['aria-label']).map((button) => button.props['aria-label']);
    assert.deepEqual(taking, ['Take ‘A draft’ out of the publishing set', 'Take a coming version of ‘The offer’ out of the publishing set']);
  });

  // A legal page's coming version is an Admin's alone (ADR 0098), which the service marks for an
  // Editor, as it answers the lock of its form.
  const LEGAL = { ...STANDING, coming: [{ file: 'pages-coming/gggggggggggg.md', status: 'draft', stillShown: false, type: 'page', title: 'Privacy', versionOf: 'hhhhhhhhhhhh', adminOnly: true }] };
  const refusalAtSave = async (field, data) => {
    try {
      await field.atSave(data);
      return null;
    } catch (error) {
      return error.message;
    }
  };

  test('offers an Editor no coming version of a legal page', async () => {
    standing(sets(), LEGAL);
    const tree = await publishedWith('dddddddddddd', 'articles').draw();
    assert.deepEqual(find(tree, (element) => element.type === 'option').map(textOf), ['Choose a post', 'A draft (Article)', 'Coming version of ‘Terms’ (Page)', 'Coming version of ‘The offer’ (Article)']);
  });

  test('shows an Editor a publishing set that holds a coming version of a legal page with nothing to change it by, and says why', async () => {
    standing(sets('dddddddddddd', 'gggggggggggg', 'bbbbbbbbbbbb'), LEGAL);
    const tree = await publishedWith('dddddddddddd', 'articles').draw();
    assert.deepEqual(links(tree), [['A draft', '#/collections/articles/entries/bbbbbbbbbbbb'], ['Coming version of ‘Privacy’', '#/collections/pages-coming/entries/gggggggggggg']]);
    assert.deepEqual(find(tree, (element) => ['button', 'select'].includes(element.type)), [], 'no button to take one out, and nothing to pick among');
    assert.ok(lines(tree).includes('This publishing set holds a coming version of a legal page, so only an Admin can change it.'));
  });

  test('stops an Editor\'s save that changes a publishing set with a coming version of a legal page in it, or picks one', async () => {
    const words = 'This publishing set holds a coming version of a legal page, so only an Admin can change it.';
    standing(sets('dddddddddddd', 'gggggggggggg', 'bbbbbbbbbbbb'), LEGAL);
    const member = publishedWith('dddddddddddd', 'articles');
    assert.equal(await refusalAtSave(member, { 'group-status': { status: 'draft', publishedWith: { added: [], removed: ['bbbbbbbbbbbb'] } } }), words);
    assert.equal(await refusalAtSave(member, { 'group-status': { status: 'draft', publishedWith: { added: ['cccccccccccc'], removed: [] } } }), words);
    assert.equal(await refusalAtSave(member, { 'group-status': { status: 'draft' } }), null, 'a save that leaves the set as it is goes through');
    standing(sets(), LEGAL);
    const alone = publishedWith('dddddddddddd', 'articles');
    assert.equal(await refusalAtSave(alone, { 'group-status': { status: 'draft', publishedWith: { added: ['gggggggggggg'], removed: [] } } }), words);
    assert.equal(await refusalAtSave(alone, { 'group-status': { status: 'draft', publishedWith: { added: ['bbbbbbbbbbbb'], removed: [] } } }), null);
    // An Admin, whom the service marks none for, changes it as any set.
    standing(sets('dddddddddddd', 'gggggggggggg'), { ...LEGAL, coming: LEGAL.coming.map(({ adminOnly, ...one }) => one) });
    assert.equal(await refusalAtSave(publishedWith('dddddddddddd', 'articles'), { 'group-status': { status: 'draft', publishedWith: { added: [], removed: ['gggggggggggg'] } } }), null);
  });

  // As the service answers it (ADR 0098): a coming version among `coming`, by its post's title,
  // and once it has gone out, in no list but `wentOut` while its file stands, and in none once the
  // builder's save has removed it.
  const PICKED = { file: 'articles-coming/cccccccccccc.md', status: 'draft', stillShown: false, id: 'cccccccccccc', type: 'article', title: 'The offer', versionOf: 'aaaaaaaaaaaa' };
  const BEFORE = { ...STANDING, posts: STANDING.posts.filter(({ versionOf }) => !versionOf), coming: [PICKED] };
  const OUT = { ...BEFORE, coming: [], wentOut: [{ file: PICKED.file, status: 'went-out', post: 'articles/aaaaaaaaaaaa.md' }] };
  const BROUGHT_IN = { ...BEFORE, coming: [] };
  const picking = (one) => ({ 'group-status': { status: 'draft', publishedWith: { added: [one], removed: [] } } });

  test('stops a save that picks a coming version gone out meanwhile, naming it by its post, while its file stands and once it is brought into its post', async () => {
    standing(sets(), BEFORE);
    const member = publishedWith('dddddddddddd', 'articles');
    await member.draw();
    standing(sets(), OUT);
    assert.equal(await refusalAtSave(member, picking('cccccccccccc')), 'A coming version of ‘The offer’ has gone out already, so it cannot be published with this post. Take it out of the publishing set.');
    standing(sets(), BROUGHT_IN);
    assert.equal(await refusalAtSave(member, picking('cccccccccccc')), 'A coming version of ‘The offer’ has gone out or been deleted since it was picked, so it cannot be published with this post. Take it out of the publishing set.');
  });

  test('stops a save that picks a post deleted meanwhile, naming it as the field showed it, and lets a save through where the service does not answer', async () => {
    standing(sets(), BEFORE);
    const member = publishedWith('dddddddddddd', 'articles');
    await member.draw();
    standing(sets(), { ...BEFORE, posts: BEFORE.posts.filter(({ file }) => file !== 'articles/bbbbbbbbbbbb.md') });
    assert.equal(await refusalAtSave(member, picking('bbbbbbbbbbbb')), '‘A draft’ has been deleted since it was picked, so it cannot be published with this post. Take it out of the publishing set.');
    globalThis.fetch = async () => json({}, 502);
    assert.equal(await refusalAtSave(member, picking('bbbbbbbbbbbb')), null);
  });

  test('lets a save through that picks a post or a coming version the service knows and that has not gone out', async () => {
    standing(sets(), BEFORE);
    const member = publishedWith('dddddddddddd', 'articles');
    assert.equal(await refusalAtSave(member, picking('cccccccccccc')), null);
    assert.equal(await refusalAtSave(member, picking('bbbbbbbbbbbb')), null);
  });
});
