// How a post stands in its form (ADR 0098), as its two fields are drawn, on a React of a few
// lines: the status, Sveltia's select for a post that is a draft or that waits, and for one that
// stands published one line that says so with its acts under it, which follow the form's lock; a
// post that went out at its moment, which holds the status published from then on; and the list of
// the post's coming versions, which keeps its room while it reads.

import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { afterEach, beforeEach, describe, test } from 'node:test';

import { useInterfaceLanguage } from '../src/cms/interface-language.js';
import { setReadOnly } from '../src/cms/lock/read-only.js';
import { aReact, find, textOf } from './lib/react.js';

// The fields bring their style sheet, which the editor's build takes and Node cannot: here it is
// nothing.
registerHooks({
  load: (url, context, next) => (url.endsWith('.css') ? { format: 'module', source: '', shortCircuit: true } : next(url, context)),
});
const { registerPostStatus } = await import('../src/cms/post-status/register.js');
const { publishedInForm } = await import('../src/cms/post-status/standing.js');

const STATUS = 'group-status.status';
const POST = 'aaaaaaaaaaaa';
const OPTIONS = [{ value: 'draft', label: 'Draft' }, { value: 'scheduled', label: 'Scheduled' }, { value: 'published', label: 'Published' }];
const statusField = { name: 'status', label: 'Status', widget: 'konzilo-status', options: OPTIONS, versions: 'articles-coming', address: true };
const CONFIG = {
  backend: { api_root: 'https://git.example.com/api/v1', repo: 'site/source', branch: 'main' },
  collections: [
    { name: 'articles', folder: 'articles', fields: [{ name: 'group-status', widget: 'konzilo-group', fields: [statusField] }, { name: 'konzilo-coming-versions', widget: 'konzilo-coming-versions', posts: 'articles', versions: 'articles-coming' }] },
    { name: 'articles-coming', folder: 'articles-coming', fields: [{ name: 'versionOf' }, { name: 'group-status', widget: 'konzilo-group', fields: [statusField] }] },
  ],
};
const PASSED = '2026-10-01T08:00:00Z';
const AHEAD = '2999-01-01T08:00:00Z';
const liveStatus = (status = 'live') => ({ posts: [{ file: `articles/${POST}.md`, status, title: 'The offer' }], coming: [], others: { refusals: [], warnings: [] } });
const version = (id, status, more = {}) => ({ id, collection: 'articles-coming', languages: [{ language: null, file: `articles-coming/${id}.md`, status, moment: null, saved: null, ...more }] });

const waits = { setTimeout: globalThis.setTimeout, clearTimeout: globalThis.clearTimeout };
let tests = 0;
beforeEach(() => {
  useInterfaceLanguage('en');
  tests += 1;
  const signedIn = `ebba-${tests}`;
  globalThis.localStorage = { getItem: () => JSON.stringify({ token: signedIn }) };
  // The list asks again in a while, which a drawing once has no while for.
  Object.assign(globalThis, { setTimeout: () => null, clearTimeout: () => {} });
});
afterEach(() => {
  Object.assign(globalThis, waits);
  setReadOnly(false);
  for (const name of ['fetch', 'localStorage', '__SVELTIA_CMS_REACT__', 'konziloForms', 'konziloSveltia', 'konziloNewForm']) delete globalThis[name];
});

const json = (body, code = 200) => ({ ok: code < 400, status: code, json: async () => body });

// The service: how publishing stands, `status`, and the post's coming versions, `versions`, each
// null where the service does not answer, and held back until `answer()` where `held`.
function service({ status = liveStatus(), versions = [], held = false } = {}) {
  let answer = () => {};
  const answered = held ? new Promise((go) => { answer = go; }) : Promise.resolve();
  const asked = [];
  globalThis.fetch = async (address) => {
    asked.push(address);
    await answered;
    if (address === '/_konzilo/status') return status === null ? json({}, 502) : json(status);
    if (address.startsWith('/_konzilo/coming-versions?')) return versions === null ? json({}, 502) : json({ versions });
    return json({}, 404);
  };
  return { answer, asked };
}

// A saved post's form as Sveltia holds it: the entry its file was read into, with the status and
// the date the file holds, and the draft opened from it; a new post's where `saved` is null.
function formOf({ saved = 'published', date = PASSED, collection = 'articles', id = POST } = {}) {
  const held = saved === null ? null : { [STATUS]: saved, 'group-status.date': date, 'group-name.title': 'The offer' };
  const entry = held === null ? null : { id: `${collection}/${id}`, slug: id, locales: { _default: { path: `${collection}/${id}.md`, content: { ...held } } } };
  const draft = held === null
    ? { isNew: true, collectionName: collection, currentValues: { _default: { [STATUS]: 'draft' } }, originalValues: { _default: { [STATUS]: 'draft' } } }
    : { collectionName: collection, originalEntry: entry, currentValues: { _default: { ...held } }, originalValues: { _default: { ...held } } };
  globalThis.konziloForms = { storeAt: () => ({ current: draft }) };
  globalThis.konziloSveltia = { entries: () => (entry ? [entry] : []), modified: () => false };
  const entryMap = { get: (key) => ({ collection, slug: held === null ? undefined : id, data: { status: draft.currentValues._default[STATUS], title: 'The offer', versionOf: collection === 'articles-coming' ? POST : undefined } })[key] };
  return { draft, entry: entryMap };
}

// The form of a saved post in more than one language, each with the status its file holds, by its tag
// in `saved`.
function translatedForm(saved) {
  const held = (status) => ({ [STATUS]: status, 'group-status.date': PASSED, 'group-name.title': 'The offer' });
  const each = (make) => Object.fromEntries(Object.entries(saved).map(([language, status]) => [language, make(status, language)]));
  const entry = { id: `articles/${POST}`, slug: POST, locales: each((status, language) => ({ path: `articles/${language}/${POST}.md`, content: held(status) })) };
  const draft = { collectionName: 'articles', originalEntry: entry, currentValues: each(held), originalValues: each(held) };
  globalThis.konziloForms = { storeAt: () => ({ current: draft }) };
  globalThis.konziloSveltia = { entries: () => [entry], modified: () => false };
  return { draft, entry: { get: (key) => ({ collection: 'articles', slug: POST, data: { title: 'The offer' } })[key] } };
}

// What the editor registers, on a React of a few lines, with Sveltia's own select standing in.
// `pane`: the language of the form's pane that is shown, on a site in several, by which a field
// tells it from where it is drawn.
function editor({ pane = null } = {}) {
  const { react, draw } = aReact();
  if (pane) {
    const inPane = { closest: () => ({ dataset: { locale: pane } }), querySelector: () => null };
    const { useRef } = react;
    react.useRef = (first) => useRef(first === null ? inPane : first);
  }
  globalThis.__SVELTIA_CMS_REACT__ = react;
  const widgets = {};
  const listeners = [];
  const Select = (props) => react.createElement('select', { 'data-sveltia': '', value: props.value }, props.field.get('options').map((one) => react.createElement('option', { key: one.value, value: one.value }, one.label)));
  registerPostStatus({
    registerFieldType: (name, widget) => { widgets[name] = widget; },
    registerEventListener: (listener) => { listeners.push(listener); },
    getFieldType: (name) => (name === 'select' ? { control: Select } : undefined),
  }, pane ? { ...CONFIG, i18n: { locales: ['sv', 'en'] } } : CONFIG, { lock: { beforeSave: async () => null } });
  const field = (settings) => ({ get: (key) => settings[key] });
  return {
    status: ({ entry, draft }) => draw(() => react.createElement(widgets['konzilo-status'], { value: draft.currentValues[pane ?? '_default'][STATUS], onChange: () => {}, field: field(statusField), forID: 'status', entry, keyPath: STATUS })),
    list: ({ entry }) => draw(() => react.createElement(widgets['konzilo-coming-versions'], { field: field({ label: 'Coming versions', posts: 'articles', versions: 'articles-coming' }), forID: 'list', entry })),
    // The checks at Save, of an entry as Sveltia hands one to `preSave`, on a site in one language.
    atSave: async ({ collection = 'articles', id = POST, data }) => {
      const entry = { get: (key) => ({ collection, slug: id, path: `${collection}/${id}.md`, data })[key] };
      for (const { name, handler } of listeners) if (name === 'preSave') await handler({ entry });
    },
  };
}

const selects = (tree) => find(tree, (element) => element.type === 'select');
const acts = (tree) => find(tree, (element) => element.type === 'button').map((button) => [textOf(button), button.props.disabled === true]);
const lines = (tree) => find(tree, (element) => element.type === 'p').map(textOf);

describe('the status of a post in its form', () => {
  test('is one line that says published, with New coming version and Unpublish under it, and no select, where its file says published', async () => {
    service();
    const tree = await editor().status(formOf({ saved: 'published' }));
    assert.deepEqual(selects(tree), []);
    assert.deepEqual(lines(tree), ['Published']);
    assert.deepEqual(acts(tree), [['New coming version', false], ['Unpublish', false]]);
    const [group] = find(tree, (element) => element.props.role === 'group');
    assert.equal(group.props['aria-labelledby'], 'status-label', 'the line and its acts are a group named by the status\'s label');
    assert.equal(typeof group.props['aria-describedby'], 'string');
    const [line] = find(tree, (element) => element.type === 'p' && element.props.id === group.props['aria-describedby']);
    assert.equal(textOf(line), 'Published', 'and described by the line, which a screen reader then says as the group is reached');
  });

  test('says it in the interface language', async () => {
    useInterfaceLanguage('sv');
    service();
    assert.deepEqual(acts(await editor().status(formOf({ saved: 'published' }))), [['Ny kommande version', false], ['Avpublicera', false]]);
  });

  test('is the select with its three choices where its file says a draft, and for a post never saved, with no act', async () => {
    service();
    for (const saved of ['draft', null]) {
      const tree = await editor().status(formOf({ saved }));
      assert.equal(selects(tree).length, 1, String(saved));
      assert.deepEqual(find(selects(tree)[0], (element) => element.type === 'option').map(textOf), ['Draft', 'Scheduled', 'Published']);
      assert.deepEqual(acts(tree), []);
    }
  });

  test('goes by what the file holds, so a draft whose form holds published, unsaved, keeps its choices', async () => {
    service();
    const form = formOf({ saved: 'draft' });
    form.draft.currentValues._default[STATUS] = 'published';
    assert.equal(selects(await editor().status(form)).length, 1);
    assert.equal(publishedInForm(null), false);
  });

  test('keeps the select for a scheduled post that waits, and asks the service how it stands', async () => {
    const { asked } = service({ status: liveStatus('scheduled') });
    const tree = await editor().status(formOf({ saved: 'scheduled', date: AHEAD }));
    assert.equal(selects(tree).length, 1);
    assert.deepEqual(asked, ['/_konzilo/status']);
  });

  test('asks the service nothing of a post whose file says published or a draft', async () => {
    const { asked } = service();
    await editor().status(formOf({ saved: 'published' }));
    await editor().status(formOf({ saved: 'draft' }));
    assert.deepEqual(asked, []);
  });
});

describe('a post that went out at its moment', () => {
  test('shows the line, and holds the status published in its form from then on, with nothing counted as changed', async () => {
    service({ status: liveStatus('live') });
    const form = formOf({ saved: 'scheduled' });
    const tree = await editor().status(form);
    assert.deepEqual(selects(tree), []);
    assert.deepEqual(lines(tree), ['Published']);
    assert.deepEqual(acts(tree), [['New coming version', false], ['Unpublish', false]]);
    assert.equal(form.draft.currentValues._default[STATUS], 'published', 'its next save writes the status published');
    assert.equal(form.draft.originalValues._default[STATUS], 'published', 'and the form holds no unsaved change for it');
    assert.equal(publishedInForm(null), true, 'a check at Save takes it as published');
  });

  test('holds, where it went out by its triggers, the date the site gave it and no triggers, in what it was opened with too, so that its next save leaves its date and its address', async () => {
    service({ status: { ...liveStatus('live'), posts: [{ ...liveStatus('live').posts[0], date: '2026-11-21T08:00:00Z' }] } });
    const form = formOf({ saved: 'scheduled', date: '' });
    const triggers = { 'group-status.triggers.0.0.published.0.0.type': 'article', 'group-status.triggers.0.0.since': '2026-11-20T10:00:00Z' };
    for (const held of [form.draft.currentValues._default, form.draft.originalValues._default, form.draft.originalEntry.locales._default.content]) Object.assign(held, triggers);
    const tree = await editor().status(form);
    assert.deepEqual(lines(tree), ['Published']);
    for (const held of [form.draft.currentValues._default, form.draft.originalValues._default]) {
      assert.deepEqual(held, { [STATUS]: 'published', 'group-status.date': '2026-11-21T08:00:00Z', 'group-name.title': 'The offer' });
    }
  });

  test('stands in the room of the line, saying that it reads, with its acts switched off, until the service has said', async () => {
    const { answer } = service({ status: liveStatus('live'), held: true });
    const form = formOf({ saved: 'scheduled' });
    const drawn = editor();
    const reading = await drawn.status(form);
    assert.deepEqual(selects(reading), []);
    const [line] = find(reading, (element) => 'data-reading' in element.props);
    assert.match(textOf(line), /Reading how publishing stands…/);
    assert.match(textOf(line), /Published/, 'in the room of the line it will show');
    assert.deepEqual(acts(reading), [['New coming version', true], ['Unpublish', true]]);
    assert.equal(find(reading, (element) => element.props['aria-busy'] === 'true').length, 1);
    assert.equal(form.draft.currentValues._default[STATUS], 'scheduled');
    answer();
    const read = await drawn.status(form);
    assert.deepEqual(lines(read), ['Published']);
    assert.deepEqual(acts(read), [['New coming version', false], ['Unpublish', false]]);
  });

  test('keeps its select where the site refused it at its moment, and where the service cannot be read', async () => {
    for (const status of [liveStatus('failed'), null]) {
      service({ status });
      const form = formOf({ saved: 'scheduled' });
      assert.equal(selects(await editor().status(form)).length, 1);
      assert.equal(form.draft.currentValues._default[STATUS], 'scheduled');
      assert.equal(publishedInForm(null), false);
    }
  });
});

// *Clear All* and *Restore Default* in Sveltia's menu of the form give the status group a value of its
// own, whole, `''` or its default, a draft's, in the place of its fields, and the group's own menu
// gives the status alone one. The form of a post that stands published draws no choice of a
// status, so nobody could put it back, and a default saved would take the post off the site, unasked.
describe('the form of a post that stands published, once its fields are cleared or given their defaults', () => {
  const RESETS = {
    'Clear All': (held) => { delete held[STATUS]; delete held['group-status.date']; held['group-status'] = ''; },
    'Restore Default of the form': (held) => { delete held[STATUS]; delete held['group-status.date']; held['group-status'] = { status: 'draft' }; },
    'Clear in the group\'s menu': (held) => { held[STATUS] = ''; held['group-status.date'] = ''; },
    'Restore Default in the group\'s menu': (held) => { held[STATUS] = 'draft'; held['group-status.date'] = ''; },
  };

  test('holds the status published, as its line says, and nothing over it that would be saved in its place', async () => {
    for (const [menu, reset] of Object.entries(RESETS)) {
      service();
      const form = formOf({ saved: 'published' });
      reset(form.draft.currentValues._default);
      const tree = await editor().status(form);
      assert.deepEqual(lines(tree), ['Published'], menu);
      const { [STATUS]: status, 'group-status': whole } = form.draft.currentValues._default;
      assert.deepEqual([status, whole], ['published', undefined], menu);
    }
  });

  test('keeps the rest of what was cleared as it was cleared', async () => {
    service();
    const form = formOf({ saved: 'published' });
    Object.assign(form.draft.currentValues._default, { [STATUS]: '', 'group-status.date': '', 'group-name.title': '' });
    await editor().status(form);
    assert.deepEqual(form.draft.currentValues._default, { [STATUS]: 'published', 'group-status.date': '', 'group-name.title': '' });
    assert.equal(form.draft.originalValues._default['group-name.title'], 'The offer', 'what it was opened with stands, so that Sveltia tells it as changed');
  });

  test('holds it for a post that went out at its moment too, and for no post that is a draft or that waits', async () => {
    for (const saved of ['draft', 'scheduled', null]) {
      service({ status: liveStatus('waiting') });
      const form = formOf({ saved });
      form.draft.currentValues._default[STATUS] = '';
      await editor().status(form);
      assert.equal(form.draft.currentValues._default[STATUS], '', String(saved));
    }
    service({ status: liveStatus('live') });
    const out = formOf({ saved: 'scheduled' });
    out.draft.currentValues._default[STATUS] = '';
    await editor().status(out);
    assert.equal(out.draft.currentValues._default[STATUS], 'published');
  });

  test('holds it for each translation that is out, whichever language the form shows, one that went out at its moment among them', async () => {
    // The menu of the form clears every language, and a field is drawn in the pane that is shown.
    const status = { ...liveStatus(), posts: ['sv', 'en'].map((language) => ({ file: `articles/${language}/${POST}.md`, status: 'live', title: 'The offer' })) };
    for (const [menu, reset] of Object.entries(RESETS)) {
      for (const pane of ['sv', 'en']) {
        service({ status });
        const form = translatedForm({ sv: 'published', en: 'scheduled' });
        const drawn = editor({ pane });
        await drawn.status(form);
        for (const held of Object.values(form.draft.currentValues)) reset(held);
        await drawn.status(form);
        assert.deepEqual(Object.values(form.draft.currentValues).map((held) => held[STATUS]), ['published', 'published'], `${menu}, with ${pane} shown`);
      }
    }
  });

  test('and leaves a translation that is not out as it was cleared', async () => {
    service({ status: { ...liveStatus(), posts: [{ file: `articles/sv/${POST}.md`, status: 'live', title: 'The offer' }, { file: `articles/en/${POST}.md`, status: 'scheduled', title: 'The offer' }] } });
    const form = translatedForm({ sv: 'published', en: 'scheduled' });
    for (const held of Object.values(form.draft.currentValues)) held[STATUS] = 'draft';
    await editor({ pane: 'sv' }).status(form);
    assert.deepEqual(Object.values(form.draft.currentValues).map((held) => held[STATUS]), ['published', 'draft']);
  });
});

// A published post dated ahead leaves the site until its date (ADR 0031), which a save from its
// form must not do with no question: the form offers the status no choice that would say so.
describe('a Save of a post that stands published', () => {
  const stopped = async (drawn, data, of = {}) => {
    try {
      await drawn.atSave({ data, ...of });
      return null;
    } catch (error) {
      return { reason: error.message, above: globalThis.__KONZILO_REFUSAL_WORDS__?.(error.message) };
    }
  };

  test('is stopped where its date lies ahead, in words that say the page would leave the site until then and name New coming version', async () => {
    service();
    const drawn = editor();
    await drawn.status(formOf({ saved: 'published' }));
    const refusal = await stopped(drawn, { status: 'published', date: AHEAD, title: 'The offer' });
    assert.match(refusal.reason, /^The post is published, but its date, 1 January 2999 at .+, lies ahead, so the page would leave the site until then\. To have the page change on a later day, choose ‘New coming version’\. Otherwise give it a date that has passed\.$/);
    assert.equal(refusal.above, 'Saved like this, the page would leave the site, so nothing has been saved. Your text is still here. What to change:');
  });

  test('goes through where its date has passed, and where it has none', async () => {
    service();
    const drawn = editor();
    await drawn.status(formOf({ saved: 'published' }));
    assert.equal(await stopped(drawn, { status: 'published', date: PASSED }), null);
    assert.equal(await stopped(drawn, { status: 'published' }), null);
  });

  test('is stopped for a post that went out at its moment, whose form holds the status published', async () => {
    service({ status: liveStatus('live') });
    const drawn = editor();
    await drawn.status(formOf({ saved: 'scheduled' }));
    assert.notEqual(await stopped(drawn, { status: 'published', date: AHEAD }), null);
  });

  test('is left to the status\'s own checks for a draft that is to be published and for a scheduled post, and to a coming version\'s for one', async () => {
    service();
    const drawn = editor();
    await drawn.status(formOf({ saved: 'draft' }));
    assert.equal(await stopped(drawn, { status: 'published', date: AHEAD }), null, 'a new post dated ahead waits for its date, as it always has');
    await drawn.status(formOf({ saved: 'scheduled', date: AHEAD }));
    assert.equal(await stopped(drawn, { status: 'scheduled', date: AHEAD }), null);
    await drawn.status(formOf({ saved: 'published', collection: 'articles-coming', id: 'cccccccccccc' }));
    assert.equal(await stopped(drawn, { status: 'published', date: AHEAD, versionOf: POST }, { collection: 'articles-coming', id: 'cccccccccccc' }), null);
  });
});

describe('the acts of a published post, by the form\'s lock', () => {
  const drawnAs = async (why, asked = false) => {
    service();
    const form = formOf({ saved: 'published' });
    setReadOnly(true, { asked, why });
    return editor().status(form);
  };

  test('stand switched off while the form\'s lock is asked for, so that nothing moves when it is answered', async () => {
    assert.deepEqual(acts(await drawnAs('checking', true)), [['New coming version', true], ['Unpublish', true]]);
  });

  test('are none in the form of a post made from a feed or from a data source, and in a form of an Admin\'s alone, which keep the line', async () => {
    for (const why of ['fromFeed', 'fromSource', 'adminOnly']) {
      const tree = await drawnAs(why);
      assert.deepEqual(lines(tree), ['Published'], why);
      assert.deepEqual(acts(tree), [], why);
    }
  });

  test('are none in a legal page\'s own form for anyone but an Admin, whether the tab holds the form or reads it, and the line stays', async () => {
    for (const [readOnly, why] of [[false, 'editing'], [true, 'reading'], [true, 'asking']]) {
      service();
      const form = formOf({ saved: 'published' });
      setReadOnly(readOnly, { why, adminsPage: true });
      const tree = await editor().status(form);
      assert.deepEqual(lines(tree), ['Published'], why);
      assert.deepEqual(acts(tree), [], why);
    }
  });

  test('are New coming version alone in a form that is read because another tab holds it', async () => {
    assert.deepEqual(acts(await drawnAs('reading')), [['New coming version', false]]);
  });

  test('are none in a form that can no longer be saved', async () => {
    for (const why of ['takenOver', 'staleBackup', 'shut']) assert.deepEqual(acts(await drawnAs(why)), [], why);
  });
});

// An act that asks the service before its question shows that it is working, and an act under way
// holds both acts, marked so for a screen reader and left where the keyboard has them, so that the
// focus stays on the act that was pressed.
describe('an act under way', () => {
  const button = (tree, act) => find(tree, (element) => element.type === 'button' && element.props['data-act'] === act)[0];

  test('shows that it is working while it reads, and holds both acts, still reached by the keyboard', async () => {
    service({ held: true });
    const form = formOf({ saved: 'published' });
    const drawn = editor();
    void button(await drawn.status(form), 'new-version').props.onClick();
    const working = await drawn.status(form);
    assert.deepEqual(['new-version', 'unpublish'].map((act) => {
      const { props } = button(working, act);
      return [act, props['aria-disabled'], props['aria-busy'], props.disabled];
    }), [['new-version', 'true', 'true', false], ['unpublish', 'true', undefined, false]]);
  });
});

describe('the status of a coming version in its form', () => {
  test('is the select with its three choices, with New coming version under it, whatever its own status', async () => {
    service();
    for (const saved of ['draft', 'scheduled', 'published']) {
      const tree = await editor().status(formOf({ saved, collection: 'articles-coming', id: 'cccccccccccc' }));
      assert.equal(selects(tree).length, 1, saved);
      assert.deepEqual(acts(tree), [['New coming version', false]], saved);
    }
  });

  test('has no act before its first save, and none in a form of an Admin\'s alone', async () => {
    service();
    assert.deepEqual(acts(await editor().status(formOf({ saved: null, collection: 'articles-coming' }))), []);
    const form = formOf({ saved: 'draft', collection: 'articles-coming', id: 'cccccccccccc' });
    setReadOnly(true, { why: 'adminOnly' });
    assert.deepEqual(acts(await editor().status(form)), []);
  });

  test('is told to no check at Save as a published post\'s form', async () => {
    service();
    await editor().status(formOf({ saved: 'published', collection: 'articles-coming', id: 'cccccccccccc' }));
    assert.equal(publishedInForm(null), false);
  });
});

describe('the list of a post\'s coming versions', () => {
  const rows = (tree) => find(tree, (element) => element.type === 'li').map((row) => {
    const [link] = find(row, (element) => element.type === 'a');
    const [saved] = find(row, (element) => element.type === 'span');
    return [textOf(link), link.props.href, saved ? textOf(saved) : null];
  });

  test('says in a line that a published post has none', async () => {
    const { asked } = service({ versions: [] });
    const tree = await editor().list(formOf({ saved: 'published' }));
    assert.deepEqual(lines(tree), ['This post has no coming version.']);
    assert.deepEqual(asked, [`/_konzilo/coming-versions?collection=articles&post=${POST}`]);
  });

  test('lists each with how it stands, its own title and its moment where it has them, who saved it last, and a link to its form, in the order the service gives', async () => {
    service({
      versions: [
        version('v1', 'scheduled', { moment: '2031-03-01T08:00:00Z', at: '2031-03-01T08:00:00Z', saved: { moment: '2026-12-14T15:10:00Z', account: { login: 'anna', name: 'Anna Admin' } } }),
        version('v2', 'waiting-for-post', { saved: { moment: '2026-12-14T15:10:00Z', account: null } }),
        version('v3', 'draft', { ownTitle: 'The offer, rewritten' }),
      ],
    });
    const tree = await editor().list(formOf({ saved: 'published' }));
    const listed = rows(tree);
    assert.deepEqual(listed.map(([, href]) => href), ['#/collections/articles-coming/entries/v1', '#/collections/articles-coming/entries/v2', '#/collections/articles-coming/entries/v3']);
    assert.match(listed[0][0], /^Scheduled, .*2031/);
    assert.match(listed[0][2], /^Last saved .*2026.* by Anna Admin\.$/);
    assert.equal(listed[1][0], 'Waits for its post');
    assert.match(listed[1][2], /^Last saved .*2026.*\.$/);
    assert.doesNotMatch(listed[1][2], / by /);
    assert.deepEqual(listed[2].slice(0, 1).concat(listed[2][2]), ['Draft: ‘The offer, rewritten’', null], 'by its own title where it has one, as two drafts may stand alike');
    const [list] = find(tree, (element) => element.type === 'ul');
    assert.equal(list.props['aria-label'], 'Coming versions');
    assert.equal(list.props.role, 'list', 'a list for a screen reader too, whose style takes its marks away');
    const [first] = find(tree, (element) => element.type === 'li');
    assert.match(textOf(first), /^Scheduled, .*2031 at \d{2}:\d{2} \S+\. Last saved .*2026 at \d{2}:\d{2} \S+ by Anna Admin\.$/, 'the link and who saved it last parted by a full stop, each moment naming its time zone');
  });

  test('says in words that a scheduled one will be refused', async () => {
    service({ versions: [version('v1', 'scheduled', { foreseen: [{ at: '2031-03-01T08:00:00Z', reason: 'no' }] })] });
    assert.equal(rows(await editor().list(formOf({ saved: 'published' })))[0][0], 'Scheduled, will be refused');
  });

  test('stands in the room of the line of none while it reads, saying that it reads, and marked busy', async () => {
    const { answer } = service({ versions: [], held: true });
    const form = formOf({ saved: 'published' });
    const drawn = editor();
    const reading = await drawn.list(form);
    const [line] = find(reading, (element) => 'data-reading' in element.props);
    assert.match(textOf(line), /Reading the coming versions…/);
    assert.match(textOf(line), /This post has no coming version\./);
    assert.equal(find(reading, (element) => element.props['aria-busy'] === 'true').length, 1);
    answer();
    const read = await drawn.list(form);
    assert.deepEqual(lines(read), ['This post has no coming version.']);
    assert.equal(find(read, (element) => element.props['aria-busy'] === 'true').length, 0);
  });

  test('shows at once what the form last read, in a form drawn anew', async () => {
    service({ versions: [version('v3', 'draft')] });
    const form = formOf({ saved: 'published' });
    await editor().list(form);
    service({ versions: [version('v3', 'draft')], held: true });
    assert.deepEqual(rows(await editor().list(form)).map(([words]) => words), ['Draft']);
  });

  test('says that it cannot read them where the service does not answer', async () => {
    service({ versions: null });
    assert.deepEqual(lines(await editor().list(formOf({ saved: 'published' }))), ['Cannot read the coming versions just now.']);
  });

  test('draws nothing for a post that is not published and has none, and for a post never saved, which it asks nothing of', async () => {
    service({ versions: [] });
    const draft = await editor().list(formOf({ saved: 'draft' }));
    assert.deepEqual(find(draft, (element) => element.props.className === 'konzilo-coming-versions'), []);
    const { asked } = service();
    const fresh = await editor().list(formOf({ saved: null }));
    assert.deepEqual(find(fresh, (element) => element.props.className === 'konzilo-coming-versions'), []);
    assert.deepEqual(asked, []);
  });

  test('lists the coming versions of a post that is unpublished, which wait for it', async () => {
    service({ versions: [version('v2', 'waiting-for-post')] });
    assert.deepEqual(rows(await editor().list(formOf({ saved: 'draft' }))).map(([words]) => words), ['Waits for its post']);
  });

  test('lists them for a post that went out at its moment', async () => {
    service({ status: liveStatus('live'), versions: [] });
    assert.deepEqual(lines(await editor().list(formOf({ saved: 'scheduled' }))), ['This post has no coming version.']);
  });
});
