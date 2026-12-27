// The mode of a release's Compose files in the release store (ADR 0011): every account of the
// computer reads them, whatever umask the person who took the release keeps, since a local copy's
// containers read some of them where they lie, as a user who is not the person.

import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { test } from 'node:test';

import { listedReleases } from '../src/launcher/address.js';
import { coreOf, fetchRelease } from '../src/launcher/store.js';
import { makeRelease, releaseAddress, signingKey } from './lib/launcher-releases.js';

test('keeps a release\'s Compose files readable to every account, whatever the umask', async () => {
  const root = mkdtempSync(join(tmpdir(), `konzilo-release-readable-${process.pid}-`));
  const key = signingKey();
  makeRelease({ folder: root, version: '0.42.0', key });
  const address = await releaseAddress({ folder: root, published: ['v0.42.0'] });
  const umask = process.umask(0o077);
  try {
    const store = join(root, 'store');
    const { releases } = await listedReleases({ address: address.address, store, maxAge: 0 });
    await fetchRelease({ store, release: releases[0], key: key.publicKey });
    const core = coreOf(store, '0.42.0');
    const modes = Object.fromEntries(['.', ...readdirSync(core, { recursive: true })].map((path) => [relative(core, join(core, path)), (statSync(join(core, path)).mode & 0o777).toString(8)]));
    assert.deepEqual(modes, {
      '': '755', compose: '755', 'compose/compose.yaml': '644', 'compose/server.yaml': '644', 'package-lock.json': '644', scripts: '755', 'scripts/versions': '644', 'versions.env': '644',
    });
  } finally {
    process.umask(umask);
    await address.close();
    rmSync(root, { recursive: true, force: true });
  }
});
