// What the editor asks of the service for a form's revisions (ADR 0074), against a stand-in for its
// fetch: a page at a time, each revision read through the form's own format, with a post's status.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { latestSaveOf, revisionsOf } from '../src/cms/history/client.js';

const FIELDS = [{ name: 'title', widget: 'string' }, { name: 'status', widget: 'select', options: [{ value: 'draft', label: 'Draft' }] }];
// The form's format, as a stand-in: a line `key: value` for each value.
const parse = (text) => Object.fromEntries(text.trim().split('\n').map((line) => line.split(': ')));

test('reads a page of a file\'s revisions, each through the form\'s format, with its status', async () => {
  const asked = [];
  const ask = async (address, init) => {
    asked.push({ address, authorization: init.headers.authorization, cache: init.cache });
    return { ok: true, status: 200, json: async () => ({
      revisions: [
        { commit: 'c2', moment: '2026-11-03T08:00:05Z', account: { login: 'ebba', name: 'Ebba Editor' }, text: 'title: Second\nstatus: draft\n' },
        { commit: 'c1', moment: '2026-11-02T09:00:00Z', account: null, text: null },
      ],
      more: true,
    }) };
  };
  const page = await revisionsOf({ path: 'articles/a b.md', page: 2, fields: FIELDS, parse, credential: () => 'token mine', ask });
  assert.deepEqual(asked, [{ address: '/_konzilo/revisions?path=articles%2Fa+b.md&page=2', authorization: 'token mine', cache: 'no-store' }]);
  assert.deepEqual(page, {
    revisions: [
      { commit: 'c2', moment: '2026-11-03T08:00:05Z', account: { login: 'ebba', name: 'Ebba Editor' }, values: { title: 'Second', status: 'draft' }, status: 'Draft' },
      { commit: 'c1', moment: '2026-11-02T09:00:00Z', account: null, values: null, status: null },
    ],
    more: true,
  });
});

test('throws where the service cannot be asked, or answers otherwise', async () => {
  const args = { path: 'a.md', fields: FIELDS, parse, credential: () => 'token mine' };
  await assert.rejects(revisionsOf({ ...args, ask: async () => ({ ok: false, status: 502, json: async () => ({}) }) }));
  await assert.rejects(revisionsOf({ ...args, ask: async () => { throw new Error('offline'); } }));
  await assert.rejects(revisionsOf({ ...args, credential: () => null, ask: async () => assert.fail('asked') }));
});

test('gives a revision that cannot be read through the format with no values', async () => {
  const ask = async () => ({ ok: true, status: 200, json: async () => ({ revisions: [{ commit: 'c1', moment: 'x', account: null, text: 'broken' }], more: false }) });
  const page = await revisionsOf({ path: 'a.md', fields: FIELDS, parse: () => { throw new Error('no'); }, credential: () => 't', ask });
  assert.equal(page.revisions[0].values, null);
  assert.equal(page.revisions[0].unreadable, true);
});

test('names the latest save of a file by the account that pushed it, and its moment, as the history has them', async () => {
  const asked = [];
  const ask = async (address) => {
    asked.push(address);
    return { ok: true, status: 200, json: async () => ({
      revisions: [
        { commit: 'c2', moment: '2026-11-23T10:00:05Z', account: { login: 'ebba', name: 'Ebba Editor' }, text: 'title: Second\n' },
        { commit: 'c1', moment: '2026-11-22T09:00:00Z', account: null, text: 'title: First\n' },
      ],
      more: false,
    }) };
  };
  assert.deepEqual(await latestSaveOf({ path: 'articles/a.md', credential: () => 'token mine', ask }), { account: { login: 'ebba', name: 'Ebba Editor' }, moment: '2026-11-23T10:00:05Z' });
  assert.deepEqual(asked, ['/_konzilo/revisions?path=articles%2Fa.md&page=1']);
  const unknown = async () => ({ ok: true, status: 200, json: async () => ({ revisions: [{ commit: 'c1', moment: '2026-11-22T09:00:00Z', account: null, text: 'x' }], more: false }) });
  assert.deepEqual(await latestSaveOf({ path: 'a.md', credential: () => 't', ask: unknown }), { account: null, moment: '2026-11-22T09:00:00Z' }, 'the commit\'s own moment, and no account, where Forgejo has no push of it');
  const none = async () => ({ ok: true, status: 200, json: async () => ({ revisions: [], more: false }) });
  assert.equal(await latestSaveOf({ path: 'a.md', credential: () => 't', ask: none }), null);
  assert.equal(await latestSaveOf({ path: 'a.md', credential: () => 't', ask: async () => { throw new Error('offline'); } }), null);
});

// A save of the migrator's is named as what made it, the site's migration steps, in the interface
// language, not by the account's name (ADR 0091).
test('names a save of the migrator\'s as the site\'s migration steps\', in the interface language', async () => {
  const { accountWords, choiceWords, latestWords } = await import('../src/cms/history/words.js');
  const { useInterfaceLanguage } = await import('../src/cms/interface-language.js');
  const migrator = { login: 'migrator', name: 'migrator' };
  try {
    useInterfaceLanguage('en');
    assert.equal(accountWords(migrator), 'by the site’s migration steps');
    assert.match(choiceWords({ moment: '2026-11-03T08:00:05Z', account: migrator }), /by the site’s migration steps$/);
    assert.match(latestWords({ account: migrator, at: '2026-11-03T08:00:05Z' }), /^The latest save, by the site’s migration steps on /);
    assert.equal(accountWords({ login: 'ebba', name: 'Ebba Editor' }), 'by Ebba Editor');
    useInterfaceLanguage('sv');
    assert.equal(accountWords(migrator), 'av webbplatsens migreringssteg');
  } finally {
    useInterfaceLanguage('en');
  }
});

// A save of the version writer's, which brings a coming version that went out into its post's own
// file, is named as what made it, a coming version that went out, not by the account's name (ADR 0098).
test('names a save of the version writer\'s as a coming version that went out, in the interface language', async () => {
  const { accountWords, choiceWords, latestWords } = await import('../src/cms/history/words.js');
  const { useInterfaceLanguage } = await import('../src/cms/interface-language.js');
  const { conflictWords } = await import('../src/cms/lock/words.js');
  const writer = { login: 'version-writer', name: 'version-writer' };
  const ask = async () => ({ ok: true, status: 200, json: async () => ({ revisions: [{ commit: 'c2', moment: '2026-11-23T10:00:05Z', account: writer, text: 'x' }], more: false }) });
  try {
    useInterfaceLanguage('en');
    assert.equal(accountWords(writer), 'by a coming version that went out');
    assert.match(choiceWords({ moment: '2026-11-03T08:00:05Z', account: writer }), /by a coming version that went out$/);
    assert.match(latestWords({ account: writer, at: '2026-11-03T08:00:05Z' }), /^The latest save, by a coming version that went out on /);
    const latest = await latestSaveOf({ path: 'articles/a.md', credential: () => 'token mine', ask });
    assert.equal(latest.account.name, 'A coming version that went out');
    assert.match(conflictWords({ type: 'modified', name: latest.account.name, date: latest.moment }).description, /^A coming version that went out saved this entry on 23 November 2026 at .*, after you opened it\.$/);
    useInterfaceLanguage('sv');
    assert.equal(accountWords(writer), 'av en kommande version som gick ut och ersatte inlägget');
    assert.equal((await latestSaveOf({ path: 'articles/a.md', credential: () => 'token mine', ask })).account.name, 'En kommande version som gick ut och ersatte inlägget');
  } finally {
    useInterfaceLanguage('en');
  }
});

// The revision that brought a coming version into its post's file says that a coming version went
// out, when, and who saved the version last, where the service says so of it (ADR 0098).
test('gives a revision what the service says of the version writer\'s save, and words it as a coming version\'s going out', async () => {
  const { choiceWords, whenOf, whenWords, whoWords } = await import('../src/cms/history/words.js');
  const { useInterfaceLanguage } = await import('../src/cms/interface-language.js');
  const writer = { login: 'version-writer', name: 'version-writer' };
  const ask = async () => ({ ok: true, status: 200, json: async () => ({
    revisions: [
      { commit: 'c4', moment: '2026-11-04T08:00:05Z', account: writer, text: 'title: June\nstatus: draft\n', wentOut: { at: '2026-11-04T07:59:30.000Z', by: { login: 'anna', name: 'Anna Admin' } } },
      { commit: 'c3', moment: '2026-11-03T08:00:05Z', account: writer, text: 'title: May\n', wentOut: { at: '2026-11-03T07:59:30.000Z', by: null } },
      { commit: 'c2', moment: '2026-11-02T08:00:05Z', account: writer, text: null, withPost: true },
      { commit: 'c1', moment: '2026-11-01T08:00:05Z', account: { login: 'ebba', name: 'Ebba Editor' }, text: 'title: First\n' },
    ],
    more: false,
  }) });
  const { revisions: [named, unnamed, withPost, plain] } = await revisionsOf({ path: 'articles/a.md', fields: FIELDS, parse, credential: () => 'token mine', ask });
  assert.deepEqual(named.wentOut, { at: '2026-11-04T07:59:30.000Z', by: { login: 'anna', name: 'Anna Admin' } });
  assert.equal(withPost.withPost, true);
  assert.equal(Object.hasOwn(plain, 'wentOut') || Object.hasOwn(plain, 'withPost'), false);
  try {
    useInterfaceLanguage('en');
    assert.match(whenWords(named), /^A coming version went out on 4 November 2026 at /);
    assert.equal(whenOf(named), '2026-11-04T07:59:30.000Z', 'the moment it went out, not the save\'s');
    assert.equal(whoWords(named), 'saved last by Anna Admin');
    assert.equal(whoWords(unnamed), 'saved last by an account Forgejo has no record of');
    assert.match(choiceWords(named), /^A coming version that went out on 4 November 2026 at .*, saved last by Anna Admin$/);
    assert.match(choiceWords(unnamed), /^A coming version that went out on 3 November 2026 at [^,]*$/);
    assert.match(whenWords(withPost), /^Saved on 2 November 2026 at /);
    assert.equal(whoWords(withPost), 'when its post was deleted');
    assert.match(whenWords(plain), /^Saved on 1 November 2026 at /);
    assert.equal(whenOf(plain), '2026-11-01T08:00:05Z');
    assert.equal(whoWords(plain), 'by Ebba Editor');
    useInterfaceLanguage('sv');
    assert.match(whenWords(named), /^En kommande version gick ut och ersatte inlägget 4 november 2026 /);
    assert.equal(whoWords(named), 'senast sparad av Anna Admin');
    assert.equal(whoWords(withPost), 'när dess inlägg raderades');
  } finally {
    useInterfaceLanguage('en');
  }
});
