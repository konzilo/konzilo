// What the *Deleted* page asks of the service about an Admin's purge (ADR 0078), against a stand-in
// for its fetch: whether the one asking is an Admin, who may purge, how a purge stands, with who
// has which form open, and the purges made before; a purge asked for by the entry's path and the
// course chosen; and one that waits stopped.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { collectionFor, collectionMark } from '../src/backup/marks.js';
import { purgeService } from '../src/cms/deleted/purge.js';
import { failedWords, PurgeStanding, standingWords, standsNow, holderWords } from '../src/cms/deleted/purge-dialog.js';
import { useInterfaceLanguage } from '../src/cms/interface-language.js';
import { PURGE_WAITS_FOR } from '../src/cms/purge-waits.js';
import { heldUpBy } from '../src/purge/waits.js';
import { aReact, find, textOf } from './lib/react.js';

const answer = (status, body) => ({ status, ok: status < 400, json: async () => body });

test('tells an Admin how a purge stands, and an Editor nothing but that it is for Admins', async () => {
  const asked = [];
  const answers = [
    answer(200, { purge: null, purges: [{ at: '2026-11-26T10:00:00Z', by: { login: 'anna', name: 'Anna' } }], open: [] }),
    answer(403, {}),
    answer(502, {}),
    // A page the web server gives where the service is not reached.
    { status: 200, ok: true, json: async () => { throw new SyntaxError('not JSON'); } },
  ];
  const service = purgeService({ credential: () => 'token mine', ask: async (address, init) => {
    asked.push({ address, method: init.method ?? 'GET', authorization: init.headers.authorization, cache: init.cache });
    return answers.shift();
  } });
  assert.deepEqual(await service.status(), { admin: true, purge: null, purges: [{ at: '2026-11-26T10:00:00Z', by: { login: 'anna', name: 'Anna' } }], open: [], ended: [] });
  assert.deepEqual(await service.status(), { admin: false });
  assert.equal(await service.status(), null);
  assert.equal(await service.status(), null, 'what is not the service\'s answer makes no one an Admin');
  assert.deepEqual(asked[0], { address: '/_konzilo/purge', method: 'GET', authorization: 'token mine', cache: 'no-store' });
});

test('asks for a purge by the entry\'s path and the course, and stops one that waits', async () => {
  const asked = [];
  const answers = [
    answer(202, { purge: { id: 'p1', state: 'waiting', path: 'articles/a.md', forms: [] } }),
    answer(409, { purge: { id: 'p0', state: 'running', path: 'articles/b.md', forms: [] } }),
    answer(404, {}),
    answer(200, { purge: null }),
    answer(409, { purge: { id: 'p1', state: 'running' } }),
    answer(502, {}),
  ];
  const service = purgeService({ credential: () => 'token mine', ask: async (address, init) => {
    asked.push({ address, method: init.method, body: init.body, type: init.headers['content-type'] });
    return answers.shift();
  } });
  assert.deepEqual(await service.start('articles/a.md', 'wait'), { purge: { id: 'p1', state: 'waiting', path: 'articles/a.md', forms: [] } });
  assert.deepEqual(asked[0], { address: '/_konzilo/purge', method: 'POST', body: '{"path":"articles/a.md","course":"wait"}', type: 'application/json' });
  assert.deepEqual(await service.start('articles/a.md', 'anyway'), { busy: true, purge: { id: 'p0', state: 'running', path: 'articles/b.md', forms: [] } });
  assert.deepEqual(await service.start('articles/a.md', 'anyway'), { gone: true });
  assert.equal(await service.stop(), true);
  assert.equal(await service.stop(), false, 'its program has taken it up');
  assert.equal(await service.stop(), null, 'the service cannot say');
  assert.equal(asked.at(-1).method, 'DELETE');
});

// The dialog's last step, drawn for `purge`, whose stop the service answers with `stops`: what it
// says, its buttons, and how it stands after *Stop waiting*.
async function standing(purge, stops = null) {
  const { react, draw } = aReact();
  globalThis.__SVELTIA_CMS_REACT__ = react;
  let closed = 0;
  const page = () => react.createElement(PurgeStanding, { purge, subject: {}, service: { stop: async () => stops }, collectionOf: () => null, onClose: () => {
    closed += 1;
  }, onPurge: () => {} });
  const read = (tree) => ({
    says: find(tree, ({ props }) => ['status', 'alert'].includes(props.role)).map(textOf),
    buttons: find(tree, ({ type }) => type === 'button').map(textOf),
  });
  try {
    const tree = await draw(page);
    const first = read(tree);
    const stop = find(tree, (element) => element.type === 'button' && textOf(element) === 'Stop waiting')[0];
    if (!stop) return first;
    await stop.props.onClick();
    return { ...first, then: read(await draw(page)).says.slice(1), closed };
  } finally {
    delete globalThis.__SVELTIA_CMS_REACT__;
  }
}

test('lets an Admin stop a purge that waits for forms or for an update, and says why where it could not be', async () => {
  const update = { id: 'p1', state: 'waiting', waitsFor: 'update', forms: [] };
  for (const purge of [update, { id: 'p1', state: 'waiting', forms: [] }]) {
    const { buttons, then, closed } = await standing(purge, true);
    assert.deepEqual([buttons, then, closed], [['Stop waiting'], [], 1]);
  }
  assert.deepEqual((await standing(update, false)).then, ['The purge had already begun, so it could not be stopped.']);
  const unsaid = await standing(update, null);
  assert.deepEqual([unsaid.then, unsaid.closed], [['The purge could not be stopped now. Try again in a moment.'], 0]);
  assert.deepEqual((await standing({ id: 'p1', state: 'running', forms: [] })).buttons, []);
});

test('says how a purge stands, and of one that waits for an update that it does, in English and in Swedish', () => {
  const said = (purge) => standingWords(purge, {});
  try {
    assert.match(said({ state: 'running' }), /^Purging\./);
    assert.equal(said({ state: 'waiting', waitsFor: 'update' }), 'Konzilo is being updated. The purge runs once the update is done. Nobody may open a form meanwhile.');
    useInterfaceLanguage('sv');
    assert.match(said({ state: 'running' }), /^Rensar\./);
    assert.equal(said({ state: 'waiting', waitsFor: 'update' }), 'Konzilo uppdateras. Rensningen körs när uppdateringen är klar. Ingen får öppna ett formulär under tiden.');
  } finally {
    useInterfaceLanguage('en');
  }
});

test('says of a purge that waits for a backup, an export or a build that it does, with a way to stop it, in English and in Swedish', async () => {
  const words = {
    backup: ['A backup of the site is being taken. The purge runs once the backup is done. Nobody may open a form meanwhile.', 'Webbplatsen säkerhetskopieras. Rensningen körs när säkerhetskopieringen är klar. Ingen får öppna ett formulär under tiden.'],
    export: ['The site is being exported. The purge runs once the export is done. Nobody may open a form meanwhile.', 'Webbplatsen exporteras. Rensningen körs när exporten är klar. Ingen får öppna ett formulär under tiden.'],
    build: ['The site is being built. The purge runs once the build is done. Nobody may open a form meanwhile.', 'Webbplatsen byggs. Rensningen körs när bygget är klart. Ingen får öppna ett formulär under tiden.'],
  };
  try {
    for (const [waitsFor, [english, swedish]] of Object.entries(words)) {
      const purge = { id: 'p1', state: 'waiting', waitsFor, forms: [] };
      assert.deepEqual(await standing(purge, true), { says: [english], buttons: ['Stop waiting'], then: [], closed: 1 });
      useInterfaceLanguage('sv');
      assert.equal(standingWords(purge, {}), swedish);
      useInterfaceLanguage('en');
    }
  } finally {
    useInterfaceLanguage('en');
  }
});

// Another Admin's dialog looks every two seconds, and may next see how a later purge stands.
test('tells a dialog that the purge it shows was stopped or done, whatever has been asked for since', () => {
  const waiting = { id: 'p1', state: 'waiting', forms: [] };
  assert.deepEqual(standsNow('p1', { purge: waiting, ended: [] }), waiting);
  assert.deepEqual(standsNow('p1', { purge: { id: 'p1', state: 'stopped' }, ended: [{ id: 'p1', state: 'stopped' }] }), { id: 'p1', state: 'stopped' });
  assert.deepEqual(standsNow('p1', { purge: { id: 'p2', state: 'running' }, ended: [{ id: 'p0', state: 'done' }, { id: 'p1', state: 'stopped' }] }), { id: 'p1', state: 'stopped' });
  assert.deepEqual(standsNow('p1', { purge: { id: 'p2', state: 'waiting' }, ended: [{ id: 'p1', state: 'done' }] }), { id: 'p1', state: 'done' });
  assert.equal(standsNow(null, { purge: { id: 'p2', state: 'running' }, ended: [] }), null, 'no purge is this dialog\'s yet');
});

// The service tells of the last purges that ended, and of none it has no word of since it started.
test('says of a purge the service knows nothing of that it waits no longer, and how to see whether it was made, never that nothing was purged', async () => {
  for (const known of [{ purge: null, ended: [] }, { purge: { id: 'p2', state: 'running' }, ended: [{ id: 'p0', state: 'stopped' }] }]) {
    assert.deepEqual(standsNow('p1', known), { id: 'p1', state: 'unknown' });
  }
  assert.deepEqual(await standing({ id: 'p1', state: 'unknown' }), {
    says: ['The purge is no longer waiting, and it is not known here whether it was made. Load the page again: an entry that is still in the list was not purged.'],
    buttons: ['Close'],
  });
  assert.equal(standingWords({ id: 'p1', state: 'unknown' }, { unknownWords: 'in the words of what is purged' }), 'in the words of what is purged');
  try {
    useInterfaceLanguage('sv');
    assert.equal(standingWords({ id: 'p1', state: 'unknown' }, {}), 'Rensningen väntar inte längre, och här går det inte att se om den gjordes. Läs in sidan igen: det som står kvar i listan rensades inte.');
  } finally {
    useInterfaceLanguage('en');
  }
});

test('says of a purge that never began that nothing was purged, in English and in Swedish', () => {
  const never = { id: 'p1', state: 'failed', reason: 'not-begun' };
  try {
    assert.equal(failedWords(never.reason), 'It was not purged: the purge never began. Try again, or ask whoever runs the site.');
    assert.match(failedWords('protected'), /a rule in Forgejo/);
    assert.match(failedWords('elsewhere'), /whoever runs the site/);
    assert.deepEqual(['source refs/heads/mine', 'source refs/pull/12/head', 'source refs/tags/v1', 'content refs/heads/a/b'].map(holderWords), ['The branch mine', 'The pull request 12', 'The tag v1', 'content refs/heads/a/b']);
    useInterfaceLanguage('sv');
    assert.equal(failedWords(never.reason), 'Den rensades inte: rensningen kom aldrig igång. Försök igen, eller fråga den som driver webbplatsen.');
  } finally {
    useInterfaceLanguage('en');
  }
});

// What the service may answer that a purge waits for, by the marks it reads.
test('has words, in the dialog and in a form that is shut, for each thing a purge may wait for', () => {
  const nothing = { buildsHeldBy: () => null, isBuilding: () => false, isUpdating: () => false, recordAt: () => 1 };
  const held = [
    { ...nothing, isUpdating: () => true },
    ...['backup', 'export'].map((by) => ({ ...nothing, buildsHeldBy: () => collectionMark(collectionFor(by), Date.now()) })),
    { ...nothing, buildsHeldBy: () => '', isBuilding: () => true },
  ].map((builds) => heldUpBy(builds));
  assert.deepEqual(held, Object.keys(PURGE_WAITS_FOR));
  assert.equal(heldUpBy(nothing), null);
});

test('says what this tab purged once the page loads again, by the purge it asked for, and once that is done', async () => {
  const kept = new Map();
  globalThis.sessionStorage = { getItem: (key) => kept.get(key) ?? null, setItem: (key, value) => kept.set(key, value), removeItem: (key) => kept.delete(key) };
  try {
    const { purgedBefore } = await import('../src/cms/deleted/purge-dialog.js');
    kept.set('konzilo-purged', JSON.stringify({ id: 'p1', title: 'The meadow' }));
    assert.equal(purgedBefore({ id: 'p0', state: 'done' }), null, 'another purge');
    assert.equal(purgedBefore({ id: 'p1', state: 'running' }), null, 'not before it is done');
    assert.equal(purgedBefore({ id: 'p1', state: 'failed', reason: 'unanswered' }), null, 'nor while it may yet be');
    assert.deepEqual(purgedBefore({ id: 'p1', state: 'done' }), { title: 'The meadow', version: false });
    assert.equal(kept.has('konzilo-purged'), false, 'said once');
    assert.deepEqual(purgedBefore({ id: 'p1', state: 'done' }), { title: 'The meadow', version: false }, 'for as long as the page is open');
  } finally {
    delete globalThis.sessionStorage;
  }
});

test('searches for a passage in the request\'s body, and asks for its purge', async () => {
  const asked = [];
  const found = { files: [], messages: [], counted: { files: 0, revisions: 0, messages: 0 } };
  const answers = [
    answer(200, { found }),
    answer(400, {}),
    answer(503, {}),
    answer(502, {}),
    answer(202, { purge: { id: 'p2', state: 'running', passage: true, forms: [] } }),
    answer(409, { purge: { id: 'p1', state: 'running', path: 'articles/a.md', forms: [] } }),
  ];
  const service = purgeService({ credential: () => 'token mine', ask: async (address, init) => {
    asked.push({ address, method: init.method, body: init.body, type: init.headers['content-type'] });
    return answers.shift();
  } });
  assert.deepEqual(await service.search('Ebba Svensson'), { found });
  assert.deepEqual(asked[0], { address: '/_konzilo/purge/search', method: 'POST', body: '{"passage":"Ebba Svensson"}', type: 'application/json' });
  assert.deepEqual(await service.search('Eb'), { refused: true });
  assert.deepEqual(await service.search('Ebba Svensson'), { busy: true });
  assert.equal(await service.search('Ebba Svensson'), null);
  assert.deepEqual(await service.startPassage('Ebba Svensson', 'anyway'), { purge: { id: 'p2', state: 'running', passage: true, forms: [] } });
  assert.deepEqual(asked.at(-1), { address: '/_konzilo/purge', method: 'POST', body: '{"passage":"Ebba Svensson","course":"anyway"}', type: 'application/json' });
  assert.deepEqual(await service.startPassage('Ebba Svensson', 'anyway'), { busy: true, purge: { id: 'p1', state: 'running', path: 'articles/a.md', forms: [] } });
});

test('asks for an unfinished purge to be finished', async () => {
  const asked = [];
  const answers = [answer(202, { purge: { id: 'p1', state: 'running', path: 'articles/a.md', forms: [] } }), answer(409, { purge: null }), answer(502, {})];
  const service = purgeService({ credential: () => 'token mine', ask: async (address, init) => {
    asked.push({ address, method: init.method, body: init.body });
    return answers.shift();
  } });
  assert.deepEqual(await service.finish(), { purge: { id: 'p1', state: 'running', path: 'articles/a.md', forms: [] } });
  assert.deepEqual(asked[0], { address: '/_konzilo/purge', method: 'POST', body: JSON.stringify({ finish: true }) });
  assert.deepEqual(await service.finish(), { busy: true, purge: null }, 'none is unfinished');
  await assert.rejects(service.finish());
});
