// The program of the container `sources` (ADR 0044): it runs a source the site's code declares,
// finding its module from the site's code as `componentChecks` is found, by a path in the site
// repository or a package specifier, and answers a run of any other with `threw`, saying why.

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, test } from 'node:test';

import { sourceRunner } from '../src/sources/program.js';
import { siteDescription } from '../src/site-description.js';

const folder = mkdtempSync(join(tmpdir(), 'konzilo-sources-program-'));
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
  const runOne = sourceRunner({ prepared: Promise.resolve(site), folder });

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

  test('answers every run with threw where the site\'s code could not be prepared', async () => {
    const broken = sourceRunner({ folder, prepared: Promise.reject(new Error('npm install failed')) });
    assert.deepEqual(await broken(run('exchange')), { failure: 'threw', message: 'the site\'s code could not be prepared: npm install failed' });
  });
});
