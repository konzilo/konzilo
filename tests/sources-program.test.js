// The program of the container `sources` (ADR 0044): it runs a source the site's code declares,
// finding its module from the site's code as `componentChecks` is found, by a path in the site
// repository or a package specifier, and answers a run of any other with `threw`, saying why.

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, test } from 'node:test';

import { keptSiteCode, sourceRunner } from '../src/sources/program.js';
import { siteDescription } from '../src/site-description.js';

const folder = mkdtempSync(join(tmpdir(), `konzilo-sources-program-${process.pid}-`));
after(() => rmSync(folder, { recursive: true, force: true }));

const write = (path, text) => {
  mkdirSync(join(folder, path, '..'), { recursive: true });
  writeFileSync(join(folder, path), text);
};
write('package.json', '{ "name": "site", "type": "module" }');
write('sources/exchange.js', 'export const read = ({ settings }) => ({ state: `exchange ${settings.market}` });');
write('node_modules/@example/sources/package.json', JSON.stringify({ name: '@example/sources', type: 'module', exports: { './calendar': './calendar.js' } }));
write('node_modules/@example/sources/calendar.js', 'export const read = () => ({ state: \'calendar\' });');

const declared = (module) => ({ label: 'A source', module, types: ['notice'], every: 15, staleAfter: 60 });
const site = siteDescription({
  language: 'en_GB',
  types: { notice: { label: 'Notice', plural: 'Notices', collection: 'notices', address: '/notices/{slug}/', elements: ['paragraph'] } },
  sources: { exchange: declared('sources/exchange.js'), calendar: declared('@example/sources/calendar'), missing: declared('@example/sources/missing') },
});
const run = (name, settings = {}) => ({ name, state: null, settings, now: '2026-12-05T17:30:00Z' });

describe('the program that runs data sources', () => {
  const runOne = sourceRunner({ prepared: () => Promise.resolve(site), folder });

  test('runs a source by its module\'s path in the site repository, and by a package specifier', async () => {
    assert.deepEqual(await runOne(run('exchange', { market: 'XSTO' })), { answer: { state: 'exchange XSTO' } });
    assert.deepEqual(await runOne(run('calendar')), { answer: { state: 'calendar' } });
  });

  test('answers a run of a source the site\'s code does not declare, or whose module cannot be found, with threw', async () => {
    assert.deepEqual(await runOne(run('weather')), { failure: 'threw', message: 'the site\'s code declares no data source weather' });
    const missing = await runOne(run('missing'));
    assert.equal(missing.failure, 'threw');
    assert.match(missing.message, /@example\/sources\/missing cannot be found/);
  });

  test('answers a run with threw, preparing nothing, while the site\'s folder declares no source', async () => {
    assert.deepEqual(await sourceRunner({ folder, prepared: () => null })(run('exchange')), { failure: 'threw', message: 'the site\'s code declares no data source exchange' });
  });

  test('has what it does once a run is over done before it answers', async () => {
    const done = [];
    const after = sourceRunner({ folder, prepared: () => Promise.resolve(site), afterRun: () => done.push('after') });
    assert.deepEqual(await after(run('exchange', { market: 'XSTO' })), { answer: { state: 'exchange XSTO' } });
    assert.deepEqual(done, ['after']);
  });

  test('hands each run the proxy it is given, as on a server, and none where it is given none', async () => {
    write('sources/proxied.js', 'export const read = () => ({ state: [process.env.HTTPS_PROXY ?? null, process.env.NODE_USE_ENV_PROXY ?? null] });');
    const proxied = siteDescription({
      language: 'en_GB',
      types: { notice: { label: 'Notice', plural: 'Notices', collection: 'notices', address: '/notices/{slug}/', elements: ['paragraph'] } },
      sources: { proxied: declared('sources/proxied.js') },
    });
    const through = 'http://sources-proxy:3128';
    const given = sourceRunner({ folder, prepared: () => Promise.resolve(proxied), proxies: { http: through, https: through } });
    assert.deepEqual(await given(run('proxied')), { answer: { state: [through, '1'] } });
    assert.deepEqual(await sourceRunner({ folder, prepared: () => Promise.resolve(proxied) })(run('proxied')), { answer: { state: [null, null] } });
  });

  test('answers every run with threw where the site\'s code could not be prepared', async () => {
    const broken = sourceRunner({ folder, prepared: () => Promise.reject(new Error('npm install failed')) });
    assert.deepEqual(await broken(run('exchange')), { failure: 'threw', message: 'the site\'s code could not be prepared: npm install failed' });
  });
});

describe('the site\'s code as the program keeps it', () => {
  // A site's folder whose description is `text`, and declares a source where `declares` is true.
  const folderOf = () => {
    const state = { text: '{}', declares: false };
    return { state, described: () => (state.text === null ? null : { text: state.text, declares: state.declares }) };
  };
  const counted = (outcomes = []) => {
    const made = [];
    return { made, prepare: () => {
      made.push(made.length);
      const outcome = outcomes[made.length - 1] ?? 'ready';
      return outcome === 'ready' ? Promise.resolve({ prepared: made.length }) : Promise.reject(new Error(outcome));
    } };
  };

  test('prepares nothing while the site\'s folder declares no source, or its description cannot be read', () => {
    const { state, described } = folderOf();
    const { made, prepare } = counted();
    const prepared = keptSiteCode({ described, prepare });
    assert.equal(prepared(), null);
    state.text = null;
    assert.equal(prepared(), null);
    assert.deepEqual(made, []);
  });

  test('prepares the code once a source is declared, without a restart, and once only while the description stays the same', async () => {
    const { state, described } = folderOf();
    const { made, prepare } = counted();
    const prepared = keptSiteCode({ described, prepare });
    assert.equal(prepared(), null);
    Object.assign(state, { text: '{"sources":{"exchange":{}}}', declares: true });
    assert.deepEqual(await prepared(), { prepared: 1 });
    assert.deepEqual(await prepared(), { prepared: 1 });
    assert.equal(made.length, 1);
  });

  test('prepares the code again when the description changes, and after a preparation that failed', async () => {
    const { state, described } = folderOf();
    const { made, prepare } = counted(['ready', 'npm install failed', 'ready']);
    const prepared = keptSiteCode({ described, prepare });
    Object.assign(state, { text: '{"sources":{"exchange":{}}}', declares: true });
    await prepared();
    state.text = '{"sources":{"exchange":{},"wire":{}}}';
    await assert.rejects(prepared(), /npm install failed/);
    assert.equal(prepared({ again: false }), prepared({ again: false }), 'not again where it is only looked at');
    await assert.rejects(prepared({ again: false }));
    assert.deepEqual(await prepared(), { prepared: 3 });
    assert.equal(made.length, 3);
  });

  test('tells what it prepares, each time it starts to', async () => {
    const { state, described } = folderOf();
    const told = [];
    const prepared = keptSiteCode({ described, prepare: () => Promise.resolve('site'), preparing: (promise) => told.push(promise) });
    Object.assign(state, { text: '{"sources":{"exchange":{}}}', declares: true });
    prepared();
    prepared();
    assert.equal(told.length, 1);
    assert.equal(await told[0], 'site');
  });
});

test('the site\'s code is prepared once at a time, a new preparation waiting for the last', async () => {
  const state = { text: '{"sources":{"exchange":{}}}', declares: true };
  const order = [];
  let finish;
  const prepare = () => {
    order.push(`start ${order.length}`);
    return order.length === 1 ? new Promise((go) => { finish = () => { order.push('end first'); go('first'); }; }) : Promise.resolve('second');
  };
  const prepared = keptSiteCode({ described: () => state, prepare });
  const first = prepared();
  state.text = '{"sources":{"exchange":{},"wire":{}}}';
  const second = prepared();
  assert.deepEqual(order, ['start 0']);
  finish();
  assert.equal(await first, 'first');
  assert.equal(await second, 'second');
  assert.deepEqual(order, ['start 0', 'end first', 'start 2']);
});
