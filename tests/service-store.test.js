// How the service's data is counted (ADR 0044): each step it has been taken to, whatever release opens it.

import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { openStore, STEPS, STORE_FILE } from '../src/service/store.js';
import { serviceVersion } from '../src/update/data-versions.js';

test('leaves the count of data a later release has moved forward as it is, so that the later one does not take its step again', (t) => {
  const folder = mkdtempSync(join(tmpdir(), `konzilo-store-${process.pid}-`));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const file = join(folder, STORE_FILE);
  openStore(file).close();
  assert.equal(serviceVersion(file), STEPS.length);
  const byLater = () => {
    STEPS.push('ALTER TABLE submission ADD COLUMN later TEXT;');
    try {
      openStore(file).close();
    } finally {
      STEPS.pop();
    }
  };
  byLater();
  openStore(file).close();
  assert.equal(serviceVersion(file), STEPS.length + 1);
  byLater();
  assert.equal(serviceVersion(file), STEPS.length + 1);
});
