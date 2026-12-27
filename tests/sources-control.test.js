// How the service for editors hands a data source's run to the container `sources`, and gets its
// answer back (ADR 0044): through a folder only the two of them share, the run taken as soon as it
// is read, so that the source's settings are kept there no longer than it takes, and the answer
// taken as soon as it is read.

import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, test } from 'node:test';

import { sourcesControl } from '../src/sources/control.js';

const root = mkdtempSync(join(tmpdir(), `konzilo-sources-control-${process.pid}-`));
after(() => rmSync(root, { recursive: true, force: true }));
let made = 0;
const freshFolder = () => join(root, String((made += 1)));
const quick = { every: 5 };

describe('the hand-in of a data source\'s run', () => {
  test('hands the container the run, and gives back its answer, leaving nothing in the folder', async () => {
    const folder = freshFolder();
    let stopped = false;
    const seen = [];
    const serving = sourcesControl(folder).serve(async (run) => {
      seen.push(run);
      assert.deepEqual(readdirSync(folder), [], 'the run, with its settings, taken as it is read');
      return { answer: { state: { since: run.now } } };
    }, { ...quick, going: () => !stopped });
    try {
      const result = await sourcesControl(folder).run({ name: 'exchange', state: { since: 'yesterday' }, settings: { apiKey: 'secret-key' }, now: '2026-12-05T17:30:00Z' }, quick);
      assert.deepEqual(result, { answer: { state: { since: '2026-12-05T17:30:00Z' } } });
      assert.deepEqual(seen, [{ name: 'exchange', state: { since: 'yesterday' }, settings: { apiKey: 'secret-key' }, now: '2026-12-05T17:30:00Z' }]);
      assert.deepEqual(readdirSync(folder), []);
    } finally {
      stopped = true;
      await serving;
    }
  });

  test('gives back each run\'s failure as the container gives it, and runs one after another', async () => {
    const folder = freshFolder();
    let stopped = false;
    const serving = sourcesControl(folder).serve(async ({ name }) => (name === 'slow' ? { failure: 'timeout' } : { failure: 'threw', message: `${name} broke` }), { ...quick, going: () => !stopped });
    try {
      const control = sourcesControl(folder);
      assert.deepEqual(await control.run({ name: 'slow', state: null, settings: {}, now: '2026-12-05T17:30:00Z' }, quick), { failure: 'timeout' });
      assert.deepEqual(await control.run({ name: 'calendar', state: null, settings: {}, now: '2026-12-05T17:31:00Z' }, quick), { failure: 'threw', message: 'calendar broke' });
    } finally {
      stopped = true;
      await serving;
    }
  });

  test('gives threw where the container breaks on a run, so that the service is never left waiting', async () => {
    const folder = freshFolder();
    let stopped = false;
    const serving = sourcesControl(folder).serve(async () => {
      throw new Error('the site\'s code is not prepared');
    }, { ...quick, going: () => !stopped, warn: () => {} });
    try {
      assert.deepEqual(await sourcesControl(folder).run({ name: 'exchange', state: null, settings: {}, now: '2026-12-05T17:30:00Z' }, quick), { failure: 'threw', message: 'the site\'s code is not prepared' });
    } finally {
      stopped = true;
      await serving;
    }
  });

  test('gives timeout where no answer comes in time, and takes the run back with its settings', async () => {
    const folder = freshFolder();
    const result = await sourcesControl(folder).run({ name: 'exchange', state: null, settings: { apiKey: 'secret-key' }, now: '2026-12-05T17:30:00Z' }, { ...quick, waitAtMost: 50 });
    assert.deepEqual(result, { failure: 'timeout' });
    assert.deepEqual(readdirSync(folder), []);
  });

  test('reads no answer to an earlier run, which came after the service gave it up, as this one\'s', async () => {
    const folder = freshFolder();
    const control = sourcesControl(folder);
    let stopped = false;
    const serving = sourcesControl(folder).serve(async ({ now }) => {
      if (now === '2026-12-05T17:30:00Z') await new Promise((go) => setTimeout(go, 100));
      return { answer: { state: now } };
    }, { ...quick, going: () => !stopped });
    try {
      assert.deepEqual(await control.run({ name: 'exchange', state: null, settings: {}, now: '2026-12-05T17:30:00Z' }, { ...quick, waitAtMost: 30 }), { failure: 'timeout' });
      await new Promise((go) => setTimeout(go, 150));
      assert.deepEqual(await control.run({ name: 'exchange', state: null, settings: {}, now: '2026-12-05T17:31:00Z' }, quick), { answer: { state: '2026-12-05T17:31:00Z' } });
    } finally {
      stopped = true;
      await serving;
    }
  });
});
