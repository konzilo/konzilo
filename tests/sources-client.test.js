// What the editor's *Sources* page asks of the service and makes of its answers (ADR 0079), before it
// is React: the data sources, saving one's settings and whether it is off, running one at once and
// confirming its held run, each problem beside its setting, why a run failed, and a count in the
// interface language's plural. The service's side is proved in service-sources-page.test.js, and
// the two meet in a real browser in the Compose acceptance suite.

import assert from 'node:assert/strict';
import { after, describe, test } from 'node:test';

import { say, useInterfaceLanguage } from '../src/cms/interface-language.js';
import { confirmSource, countShown, earlierPostsShown, heldRowsShown, readSources, refusedDatasetShown, refusedPostShown, runSource, saveSource, sourceFailureShown, sourceProblemsShown } from '../src/cms/sources/client.js';

after(() => useInterfaceLanguage('en'));

const SHOWN = { sources: [] };

function service(status, body) {
  const asked = [];
  const ask = async (address, { method = 'GET', headers, body: sent }) => {
    asked.push({ path: new URL(address, 'http://admin').pathname, method, headers, body: sent === undefined ? undefined : JSON.parse(sent) });
    return { ok: status < 400, status, json: async () => body };
  };
  return { asked, ask };
}

describe('asking the service', () => {
  test('reads the sources, saves one\'s settings, runs one at once and confirms its held run by its moment, with the editor\'s credential', async () => {
    const stand = service(200, SHOWN);
    const credential = () => 'token mine';
    assert.deepEqual(await readSources({ credential, ask: stand.ask }), { sources: SHOWN });
    assert.deepEqual(await saveSource({ credential, name: 'exchange', given: { settings: { apiKey: 'k' }, off: false }, ask: stand.ask }), { sources: SHOWN });
    assert.deepEqual(await runSource({ credential, name: 'exchange', ask: service(200, { ran: 'succeeded', ...SHOWN }).ask }), { ran: 'succeeded', failure: null, sources: SHOWN });
    assert.deepEqual(await runSource({ credential, name: 'exchange', ask: service(200, { ran: 'failed', failure: { kind: 'timeout' }, ...SHOWN }).ask }), { ran: 'failed', failure: { kind: 'timeout' }, sources: SHOWN });
    await runSource({ credential, name: 'exchange', ask: stand.ask });
    assert.deepEqual(await confirmSource({ credential, name: 'exchange', at: '2026-12-01T10:15:00.000Z', ask: service(200, { written: true }).ask }), { written: true });
    const json = { authorization: 'token mine', 'content-type': 'application/json' };
    assert.deepEqual(stand.asked, [
      { path: '/_konzilo/sources', method: 'GET', headers: { authorization: 'token mine' }, body: undefined },
      { path: '/_konzilo/sources/exchange', method: 'PUT', headers: json, body: { settings: { apiKey: 'k' }, off: false } },
      { path: '/_konzilo/sources/exchange/run', method: 'POST', headers: { authorization: 'token mine' }, body: undefined },
    ]);
    const confirming = service(200, { written: true });
    await confirmSource({ credential, name: 'exchange', at: '2026-12-01T10:15:00.000Z', ask: confirming.ask });
    assert.deepEqual(confirming.asked, [{ path: '/_konzilo/sources/exchange/confirm', method: 'POST', headers: json, body: { at: '2026-12-01T10:15:00.000Z' } }]);
  });

  test('tells a setting refused, a run not made, a held run replaced, no longer fitting, held up by a purge or not written, and an Editor that the sources are an Admin\'s', async () => {
    const credential = () => 'token mine';
    assert.deepEqual(await saveSource({ credential, name: 'exchange', given: {}, ask: service(400, { problems: { 'settings.apiKey': 'malformed' } }).ask }), { problems: { 'settings.apiKey': 'malformed' } });
    assert.deepEqual(await runSource({ credential, name: 'exchange', ask: service(409, { off: true }).ask }), { off: true });
    assert.deepEqual(await runSource({ credential, name: 'exchange', ask: service(409, { paused: true }).ask }), { paused: true });
    assert.deepEqual(await runSource({ credential, name: 'exchange', ask: service(502, { broke: true }).ask }), { broke: true });
    assert.deepEqual(await confirmSource({ credential, name: 'exchange', at: 'x', ask: service(409, { held: false }).ask }), { replaced: true });
    assert.deepEqual(await confirmSource({ credential, name: 'exchange', at: 'x', ask: service(409, { held: '2026-12-01T10:30:00.000Z' }).ask }), { replaced: true });
    assert.deepEqual(await confirmSource({ credential, name: 'exchange', at: 'x', ask: service(409, { failure: { kind: 'invalid', reasons: [] } }).ask }), { unfit: { kind: 'invalid', reasons: [] } });
    assert.deepEqual(await confirmSource({ credential, name: 'exchange', at: 'x', ask: service(409, { off: true }).ask }), { off: true });
    assert.deepEqual(await confirmSource({ credential, name: 'exchange', at: 'x', ask: service(423, { purging: true }).ask }), { paused: true });
    assert.deepEqual(await confirmSource({ credential, name: 'exchange', at: 'x', ask: service(502, { failure: { kind: 'not-saved' } }).ask }), { failure: { kind: 'not-saved' } });
    assert.deepEqual(await readSources({ credential: () => 'token ebba', ask: service(403, {}).ask }), { adminOnly: true });
    assert.equal(await readSources({ credential: () => null, ask: () => assert.fail('asks nothing') }), null);
    assert.equal(await runSource({ credential, name: 'exchange', ask: service(500, {}).ask }), null);
  });
});

describe('the words', () => {
  test('say why a run failed, by its kind, with the module\'s message or where in its answer each reason lies', () => {
    useInterfaceLanguage('en');
    assert.equal(sourceFailureShown({ kind: 'threw', message: 'the key was refused' }), 'the module threw an error: the key was refused');
    assert.equal(sourceFailureShown({ kind: 'timeout' }), 'it took longer than 2 minutes');
    assert.equal(sourceFailureShown({ kind: 'invalid', reasons: [{ at: 'posts[0].title', reason: { name: 'sourceAnswer.invalidText' } }, { at: 'rows', reason: { name: 'sourceAnswer.invalidObject' } }] }), 'its answer is of a shape the site does not take: posts[0].title must be a text that is not empty; rows must be an object');
    assert.equal(sourceFailureShown({ kind: 'too-large', reasons: [{ at: 'state', reason: { name: 'sourceAnswer.tooLargeState', values: { size: { number: 70.5 }, most: { number: 64 } } } }] }), 'its answer is too large: the state takes 70.5 kB, and a state takes at most 64 kB');
    const past = [
      { at: 'rows["log"]', reason: { name: 'sourceAnswer.datasetRows', values: { dataset: { field: { en: 'Log', sv: 'Logg' } }, rows: { number: 100_001 }, most: { number: 100_000 } } } },
      { at: 'rows["notes"]', reason: { name: 'sourceAnswer.datasetBytes', values: { dataset: { field: 'Notes' }, bytes: { number: 10_000_001 }, most: { number: 10_000_000 } } } },
    ];
    assert.equal(sourceFailureShown({ kind: 'dataset-too-large', reasons: past }), 'the dataset Log would hold 100,001 rows, and a dataset holds at most 100,000; the file of the dataset Notes would take 10,000,001 bytes, and a dataset takes at most 10,000,000. Nothing of the run was written, and the site keeps what it shows. Ask the site’s developer to have the source remove rows or give fewer; its next run that fits is written as usual.');
    assert.equal(sourceFailureShown({ kind: 'not-saved' }), 'what it gave could not be saved in the source repository, and the next run tries again');
    assert.equal(sourceFailureShown({ kind: 'something new' }), 'the service’s log says why');
    useInterfaceLanguage('sv');
    assert.equal(sourceFailureShown({ kind: 'timeout' }), 'det tog längre än 2 minuter');
    assert.equal(sourceFailureShown({ kind: 'dataset-too-large', reasons: past.slice(0, 1) }), 'datamängden Logg skulle få 100\u00a0001 rader, och en datamängd får ha högst 100\u00a0000. Inget av körningen skrevs, och webbplatsen behåller det som den visar. Be webbplatsens utvecklare att låta datakällan ta bort rader eller ge färre. Nästa körning som ryms skrivs som vanligt.');
  });

  test('say each problem beside its setting', () => {
    useInterfaceLanguage('en');
    assert.deepEqual(sourceProblemsShown({ 'settings.apiKey': 'malformed', 'settings.market': 'too-long', off: 'malformed' }), {
      fields: {
        apiKey: 'This cannot be kept: it may hold no line break or other control character.',
        market: 'Write at most 4,096 characters.',
        off: 'The page sent what the service cannot read. Reload the page and try again.',
      },
      form: [],
    });
  });

  test('say a problem with no field of its own at the top of the form, never beside a field', () => {
    useInterfaceLanguage('en');
    assert.deepEqual(sourceProblemsShown({ '': 'malformed' }), { fields: {}, form: ['The page sent what the service cannot read. Reload the page and try again.'] });
    assert.deepEqual(sourceProblemsShown({ settings: 'malformed', 'settings.apiKey': 'unknown' }), { fields: { apiKey: 'The source has no such setting.' }, form: ['The page sent what the service cannot read. Reload the page and try again.'] });
  });

  test('say how often a source runs, and when a run failed, as each language says it', () => {
    const every = { one: 'sources.every.one', other: 'sources.every.other' };
    useInterfaceLanguage('sv');
    assert.equal(countShown(every, 1), 'Den körs varje minut.');
    assert.equal(countShown(every, 2), 'Den körs med 2 minuters mellanrum.');
    assert.equal(countShown(every, 21), 'Den körs med 21 minuters mellanrum.');
    assert.equal(countShown(every, 1440), 'Den körs med 1\u00a0440 minuters mellanrum.');
    useInterfaceLanguage('en');
    assert.equal(countShown(every, 1), 'It runs every minute.');
    assert.equal(countShown(every, 21), 'It runs every 21 minutes.');
    for (const name of ['sources.failing', 'sources.failedBefore', 'sources.heldAt', 'publishing.sourceFailed', 'publishing.feedFailed', 'feeds.lastFailure']) {
      assert.match(say(name, { at: '5 December 2026 at 17:30', source: 'S', address: 'A', reason: 'R' }), / on 5 December 2026 at 17:30/, name);
    }
  });

  test('say that visitors do not see what the build refused of what a source wrote, and tell a change no one was named for as one whose origin could not be confirmed', () => {
    useInterfaceLanguage('en');
    assert.equal(refusedPostShown({ title: 'Report' }), 'The build refused the latest version of its post ‘Report’, so visitors do not see that version. Its status on the Publishing page says why.');
    assert.equal(refusedPostShown({ title: 'Report', unconfirmed: true }), 'It could not be confirmed that the last change to the post ‘Report’ comes from the data source. The post’s status on the Publishing page says what visitors see.');
    assert.equal(refusedDatasetShown({ label: 'Share price' }), 'The build refused its latest rows of the dataset Share price, so visitors do not see those rows. The Publishing page says why.');
    assert.equal(refusedDatasetShown({ label: 'Share price', unconfirmed: true }), 'It could not be confirmed that the last change to the dataset Share price comes from the data source, so visitors do not see that change.');
  });

  test('say what a held run would take, and how much of it went before that run in a change not published yet', () => {
    useInterfaceLanguage('en');
    assert.equal(heldRowsShown({ label: 'Share price', count: 3, total: 5 }), 'Share price: it would remove 3 of the dataset’s 5 rows.');
    assert.equal(heldRowsShown({ label: 'Share price', count: 3, total: 5, earlier: 1 }), 'Share price: it would remove 3 of the dataset’s 5 rows. That includes 1 row removed before this run, a change not published yet.');
    assert.equal(heldRowsShown({ label: 'Share price', count: 4, total: 6, earlier: 2 }), 'Share price: it would remove 4 of the dataset’s 6 rows. That includes 2 rows removed before this run, a change not published yet.');
    assert.equal(earlierPostsShown(1), 'That includes 1 post an earlier run withdrew or dated ahead, a change not published yet.');
    assert.equal(earlierPostsShown(2), 'That includes 2 posts an earlier run withdrew or dated ahead, a change not published yet.');
    useInterfaceLanguage('sv');
    assert.equal(heldRowsShown({ label: 'Aktiekurs', count: 4, total: 6, earlier: 2 }), 'Aktiekurs: den skulle ta bort 4 av datamängdens 6 rader. Där ingår 2 rader som togs bort före den här körningen, en ändring som inte är publicerad än.');
    assert.equal(earlierPostsShown(2), 'Där ingår 2 inlägg som en tidigare körning drog tillbaka eller gav ett framtida datum, en ändring som inte är publicerad än.');
  });

  test('count in the interface language\'s plural, its number grouped as the language groups it', () => {
    useInterfaceLanguage('en');
    const stale = { one: 'sources.stale.one', other: 'sources.stale.other' };
    assert.equal(countShown(stale, 1), 'Stale: no success within the last minute.');
    assert.equal(countShown(stale, 1440), 'Stale: no success within the last 1,440 minutes.');
    useInterfaceLanguage('sv');
    assert.equal(countShown(stale, 1440), 'Inaktuell: ingen lyckad körning de senaste 1\u00a0440 minuterna.');
  });
});
