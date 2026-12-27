// The *Sources* page's answers, and the data sources on the *Publishing* page (ADR 0079), through
// the service in its role for editors, against a stand-in for Forgejo and a stand-in for the data
// sources' duty: an Admin alone sees each source the site declares, with its last run, success,
// change and failure, whether it is stale and whether it is off, its settings, a secret one never
// shown back, and its run held back, by the titles of the posts it takes off; an Admin sets its
// settings, a secret left blank keeping its value, turns it off and on, and runs it at once; and
// everyone who may write sees on the *Publishing* page each source that fails or is stale, but
// none an Admin turned off. What the service keeps of each source is in the service's data alone,
// and a service made anew from it finds it all again, as the archive carries it (ADR 0006).

import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, afterEach, before, beforeEach, describe, test } from 'node:test';

import { buildControl } from '../src/build/record.js';
import { editorsService } from '../src/service/editors.js';
import { sourceRecords } from '../src/service/source-records.js';
import { openStore } from '../src/service/store.js';
import { siteDescription } from '../src/site-description.js';

const site = siteDescription({
  language: 'en_GB',
  types: { release: { label: 'Press release', plural: 'Press releases', collection: 'releases', address: '/releases/{slug}/', elements: ['paragraph'] } },
  datasets: {
    'share-price': { label: 'Share price', columns: [{ name: 'date', type: 'date', required: true, label: 'Date' }], key: 'date', source: 'exchange' },
  },
  sources: {
    exchange: { label: { en: 'Stock exchange', sv: 'Börsen' }, module: 'sources/exchange.js', types: ['release'], datasets: ['share-price'], every: 15, staleAfter: 60, settings: { apiKey: { label: 'API key', secret: true }, market: { label: 'Market' } } },
    calendar: { label: 'Calendar', module: 'sources/calendar.js', types: ['release'], every: 60, staleAfter: 120 },
  },
});

const PEOPLE = {
  'token anna': { login: 'anna', push: true },
  'token ebba': { login: 'ebba', push: true },
};
const STARTED = new Date('2026-12-01T10:00:00Z');

describe('the Sources page and the data sources on the Publishing page', () => {
  let folder;
  let store;
  let records;
  let server = null;
  let origin;
  let clock;
  let ran;
  let paused;
  let control;
  let outcome;
  // The sources whose write under way was waited for, and what such a write does as it ends.
  let settled;
  let written;

  const get = async (url, init = {}) => {
    const { pathname } = new URL(url);
    const person = PEOPLE[init.headers?.authorization];
    const answerOf = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
    if (pathname === '/api/v1/user') return person ? answerOf({ login: person.login, is_admin: false }) : answerOf({}, 401);
    if (pathname === '/api/v1/repos/org/source') return person ? answerOf({ permissions: { push: person.push } }) : answerOf({}, 401);
    if (pathname === '/api/v1/orgs/org/teams') return answerOf([{ id: 7, name: 'admins' }]);
    if (pathname === '/api/v1/teams/7/members') return answerOf([{ login: 'anna' }]);
    if (pathname === '/api/v1/repos/org/source/git/trees/main') return answerOf({ tree: [], truncated: false });
    throw new Error(`nothing to say of ${url}`);
  };
  const ask = async (method, path, { who = 'anna', body } = {}) => {
    const answer = await fetch(`${origin}${path}`, {
      method,
      headers: { ...(who ? { authorization: `token ${who}` } : {}), ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: answer.status, body: await answer.json() };
  };
  const shown = async (name) => (await ask('GET', '/_konzilo/sources')).body.sources.find((one) => one.name === name);

  // The service for editors on the service's data in `folder`, made anew where it ran before, as
  // `editors` is when its container is made anew from the volume.
  const start = async () => {
    store = openStore(join(folder, 'service.sqlite'));
    records = sourceRecords(store);
    control = buildControl(join(folder, 'control'));
    const sources = {
      runNow: async (name) => {
        if (paused) return { paused: true };
        if (records.of(name).off) return { off: true };
        ran.push(name);
        if (outcome) return outcome;
        records.succeeded(name, { at: clock, state: null, changed: false });
        return { ran: 'succeeded' };
      },
      confirm: async () => ({ none: true }),
      settled: async (name) => {
        settled.push(name);
        await new Promise((go) => setImmediate(go));
        written(name);
      },
    };
    const service = editorsService({ forgejo: 'http://forgejo', repository: 'org/source', token: 'read-token', rolesToken: 'roles', control, store, site: () => site, sources, get, now: () => clock, warn: () => {} });
    server = createServer((incoming, outgoing) => service.request(incoming, outgoing));
    await new Promise((go) => server.listen(0, '127.0.0.1', go));
    origin = `http://127.0.0.1:${server.address().port}`;
  };
  // Stops the service once, whether a test stopped it already or not, as one may fail between its
  // own stop and start.
  const stop = async () => {
    if (server === null) return;
    const running = server;
    server = null;
    running.closeAllConnections();
    await new Promise((go) => running.close(go));
    store.close();
  };

  before(async () => {
    clock = new Date(STARTED);
    folder = mkdtempSync(join(tmpdir(), `konzilo-sources-page-${process.pid}-`));
    await start();
  });
  after(async () => {
    await stop();
    rmSync(folder, { recursive: true, force: true });
  });
  beforeEach(() => {
    clock = new Date(STARTED);
    ran = [];
    paused = false;
    outcome = null;
    settled = [];
    written = () => {};
  });
  afterEach(() => {
    store.prepare('DELETE FROM source').run();
    store.prepare('DELETE FROM source_item').run();
    rmSync(join(folder, 'control'), { recursive: true, force: true });
  });

  test('an Admin alone sees each source the site declares, by its label, with its settings, its runs and whether it is stale', async () => {
    assert.equal((await ask('GET', '/_konzilo/sources', { who: 'ebba' })).status, 403);
    assert.equal((await ask('GET', '/_konzilo/sources', { who: null })).status, 401);
    records.setSettings('exchange', { apiKey: 'secret-key', market: 'XSTO' });
    records.failed('exchange', { at: new Date('2026-12-01T10:05:00Z'), failure: { kind: 'threw', message: 'the key was refused' } });
    clock = new Date('2026-12-01T11:30:00Z');
    const { status, body } = await ask('GET', '/_konzilo/sources');
    assert.equal(status, 200);
    assert.deepEqual(body.sources.map(({ name }) => name), ['exchange', 'calendar'], 'in the order the site declares them');
    const exchange = body.sources[0];
    assert.deepEqual(exchange.label, { en: 'Stock exchange', sv: 'Börsen' });
    assert.deepEqual(exchange.settings, [
      { name: 'apiKey', label: 'API key', secret: true, set: true },
      { name: 'market', label: 'Market', secret: false, value: 'XSTO' },
    ]);
    assert.ok(!JSON.stringify(body).includes('secret-key'), 'a secret is never shown back');
    assert.deepEqual({ runAt: exchange.runAt, successAt: exchange.successAt, failing: exchange.failing, stale: exchange.stale, off: exchange.off, every: exchange.every, staleAfter: exchange.staleAfter }, { runAt: '2026-12-01T10:05:00.000Z', successAt: null, failing: true, stale: true, off: false, every: 15, staleAfter: 60 });
    assert.deepEqual(exchange.failure, { at: '2026-12-01T10:05:00.000Z', kind: 'threw', message: 'the key was refused', reasons: null });
    const calendar = body.sources[1];
    assert.deepEqual({ settings: calendar.settings, failing: calendar.failing, stale: calendar.stale, held: calendar.held }, { settings: [], failing: false, stale: false, held: null }, 'stale counted from when the service started, before a first success');
  });

  test('an Admin sets a source\'s settings, a secret left blank keeping its value, and turns it off and on', async () => {
    let answer = await ask('PUT', '/_konzilo/sources/exchange', { body: { settings: { apiKey: ' new key ', market: ' XSTO ' }, off: false } });
    assert.equal(answer.status, 200);
    assert.deepEqual(records.of('exchange').settings, { apiKey: ' new key ', market: 'XSTO' }, 'a secret kept as given, as a password is, and a setting that is not secret trimmed');
    answer = await ask('PUT', '/_konzilo/sources/exchange', { body: { settings: { apiKey: '', market: '' }, off: true } });
    assert.deepEqual(records.of('exchange').settings, { apiKey: ' new key ', market: '' }, 'a secret left blank keeps its value, and a setting that is not secret is cleared');
    assert.equal(records.of('exchange').off, true);
    assert.equal(answer.body.sources.find(({ name }) => name === 'exchange').off, true);
    await ask('PUT', '/_konzilo/sources/exchange', { body: { off: false } });
    assert.equal(records.of('exchange').off, false);
    assert.deepEqual(records.of('exchange').settings, { apiKey: ' new key ', market: '' }, 'and settings left out stay');
    answer = await ask('PUT', '/_konzilo/sources/exchange', { body: { settings: { apiKey: null } } });
    assert.deepEqual(records.of('exchange').settings, { market: '' }, 'a secret given as null is removed');
    assert.equal(answer.body.sources.find(({ name }) => name === 'exchange').settings[0].set, false);
    assert.equal((await ask('PUT', '/_konzilo/sources/exchange', { body: { settings: { market: null } } })).body.problems['settings.market'], 'malformed', 'a setting that is not secret is cleared by an empty text');

    assert.deepEqual(await ask('PUT', '/_konzilo/sources/exchange', { body: { settings: { apiKey: 'a\u0000b', region: 'x', market: 7 }, off: 'yes' } }), { status: 400, body: { problems: { 'settings.apiKey': 'malformed', 'settings.region': 'unknown', 'settings.market': 'malformed', off: 'malformed' } } });
    assert.equal((await ask('PUT', '/_konzilo/sources/exchange', { body: { settings: { market: 'x'.repeat(4097) } } })).body.problems['settings.market'], 'too-long');
    assert.equal((await ask('PUT', '/_konzilo/sources/exchange', { who: 'ebba', body: { off: true } })).status, 403);
    assert.equal((await ask('PUT', '/_konzilo/sources/unknown', { body: { off: true } })).status, 404);
    assert.equal(records.of('exchange').off, false);
  });

  test('a save that turns a source off is answered once the write of its run under way is over, with the source as it then stands', async () => {
    const ran = new Date(STARTED.getTime() - 500);
    written = (name) => records.succeeded(name, { at: ran, state: null, changed: true });
    assert.equal((await ask('PUT', '/_konzilo/sources/exchange', { body: { off: false } })).body.sources.find(({ name }) => name === 'exchange').runAt, null);
    assert.deepEqual(settled, [], 'a save that leaves the source on waits for nothing');
    const answer = await ask('PUT', '/_konzilo/sources/exchange', { body: { off: true } });
    assert.deepEqual(settled, ['exchange']);
    const { off, runAt, changeAt } = answer.body.sources.find(({ name }) => name === 'exchange');
    assert.deepEqual({ off, runAt, changeAt }, { off: true, runAt: ran.toISOString(), changeAt: ran.toISOString() });
  });

  test('an Admin runs a source at once, and is told how it went, but not one turned off, nor while a purge waits', async () => {
    const answer = await ask('POST', '/_konzilo/sources/exchange/run');
    assert.equal(answer.status, 200);
    assert.deepEqual(ran, ['exchange']);
    assert.equal(answer.body.ran, 'succeeded');
    assert.equal(answer.body.sources.find(({ name }) => name === 'exchange').successAt, clock.toISOString());
    outcome = { ran: 'failed', failure: { kind: 'threw', message: 'the key was refused' } };
    assert.deepEqual((await ask('POST', '/_konzilo/sources/exchange/run')).body.failure, { kind: 'threw', message: 'the key was refused' });
    outcome = { ran: 'held' };
    assert.equal((await ask('POST', '/_konzilo/sources/exchange/run')).body.ran, 'held');
    outcome = { broke: true };
    assert.deepEqual(await ask('POST', '/_konzilo/sources/exchange/run'), { status: 502, body: { broke: true } });
    outcome = null;
    ran = [];
    assert.equal((await ask('POST', '/_konzilo/sources/exchange/run', { who: 'ebba' })).status, 403);
    records.setOff('exchange', true);
    assert.deepEqual(await ask('POST', '/_konzilo/sources/exchange/run'), { status: 409, body: { off: true } });
    records.setOff('exchange', false);
    paused = true;
    assert.deepEqual(await ask('POST', '/_konzilo/sources/exchange/run'), { status: 409, body: { paused: true } });
    assert.equal((await ask('POST', '/_konzilo/sources/unknown/run')).status, 404);
    assert.deepEqual(ran, [], 'none run');
  });

  test('a run held back shows the titles of the posts it would take off, the date of each dated ahead, and each dataset\'s rows by count, and never its answer', async () => {
    records.hold('exchange', { at: new Date('2026-12-01T10:15:00Z'), held: { answer: { posts: [{ key: 'r1', withdrawn: true }], state: 'secret-state' }, posts: { count: 3, total: 4, titles: ['Release one', 'Release two'], dated: [{ title: 'Release three', date: '2099-01-01T07:00:00Z' }] }, datasets: [{ name: 'share-price', label: 'Share price', count: 9, total: 10 }] } });
    const { held } = await shown('exchange');
    assert.deepEqual(held, { at: '2026-12-01T10:15:00.000Z', posts: { count: 3, total: 4, titles: ['Release one', 'Release two'], dated: [{ title: 'Release three', date: '2099-01-01T07:00:00Z' }] }, datasets: [{ name: 'share-price', label: 'Share price', count: 9, total: 10 }] });
  });

  test('the Publishing page shows each source that fails or is stale to everyone who may write, until it succeeds, but none turned off', async () => {
    const status = async () => (await ask('GET', '/_konzilo/status', { who: 'ebba' })).body.sources;
    assert.deepEqual(await status(), []);
    records.failed('exchange', { at: new Date('2026-12-01T10:05:00Z'), failure: { kind: 'timeout' } });
    clock = new Date('2026-12-01T12:30:00Z');
    assert.deepEqual(await status(), [
      { name: 'exchange', label: { en: 'Stock exchange', sv: 'Börsen' }, failure: { at: '2026-12-01T10:05:00.000Z', kind: 'timeout', message: null, reasons: null }, stale: true, successAt: null, refused: { posts: [], datasets: [] } },
      { name: 'calendar', label: 'Calendar', failure: null, stale: true, successAt: null, refused: { posts: [], datasets: [] } },
    ]);
    records.succeeded('exchange', { at: new Date('2026-12-01T12:29:00Z'), state: null, changed: false });
    records.setOff('calendar', true);
    assert.deepEqual(await status(), [], 'a success ends it, and a source turned off shows none');
  });

  test('what is kept of each source is in the service\'s data alone, and a service made anew from it finds it all again', async () => {
    await ask('PUT', '/_konzilo/sources/exchange', { body: { settings: { apiKey: 'kept-key-4711', market: 'XSTO' }, off: true } });
    const items = [{ item: 'r1', path: 'releases/a1b2c3d4e5f6.md', version: 'v1', slug: 'year-end-report', title: 'Year-end report', documents: [{ field: 'attachments', name: 'report.pdf', entry: 'document-library/b1b2c3d4e5f6.json', original: 'documents/report-0123456789.pdf', slug: 'report' }] }];
    records.succeeded('exchange', { at: new Date('2026-12-01T10:15:00Z'), state: { since: '2026-12-01T10:00:00Z' }, changed: true, items });
    records.failed('exchange', { at: new Date('2026-12-01T10:30:00Z'), failure: { kind: 'threw', message: 'the key was refused' } });
    records.hold('calendar', { at: new Date('2026-12-01T10:45:00Z'), held: { answer: { posts: [{ key: 'c1', withdrawn: true }], state: null }, posts: { count: 2, total: 3, titles: ['One', 'Two'] }, datasets: [] } });
    const page = (await ask('GET', '/_konzilo/sources')).body;
    const kept = { exchange: records.of('exchange'), calendar: records.of('calendar') };

    await stop();
    // Nothing of a source is kept anywhere but in the service's data.
    const files = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? files(join(dir, entry.name)) : [join(dir, entry.name)]));
    for (const file of files(folder).filter((path) => !path.startsWith(join(folder, 'service.sqlite')))) {
      assert.ok(!readFileSync(file, 'utf8').includes('kept-key-4711'), `${file} holds no setting`);
    }
    await start();

    assert.deepEqual((await ask('GET', '/_konzilo/sources')).body, page, 'the Sources page as it was');
    assert.deepEqual(records.of('exchange'), kept.exchange);
    assert.deepEqual(records.of('exchange').settings, { apiKey: 'kept-key-4711', market: 'XSTO' }, 'the secret setting among them');
    assert.deepEqual(records.of('exchange').state, { since: '2026-12-01T10:00:00Z' }, 'the state the next run is handed');
    assert.deepEqual(records.of('calendar'), kept.calendar, 'and the run held back');
    assert.deepEqual([...records.items('exchange')], items.map(({ item, ...rest }) => [item, rest]), 'each post it wrote, with its documents');
  });
});
