// On a server, `konzilo import` and `konzilo restore` run at the newest release of the major the
// site's files name (src/update/hand-over.js): a newer one of it than the release that runs the
// command is taken into the release store and the command handed to it; and where a site's folder
// that follows no repository takes an archive's files of another major, the newest release of
// theirs is taken first, the store forgetting the release the folder ran, and the command handed
// to it. The releases are stand-ins a test makes and signs, at an address it serves on the loopback
// (tests/lib/launcher-releases.js), each printing what it was given.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';

import { recordUse, siteRecord, stored } from '../src/launcher/store.js';
import { handedArgs, handOver, HandOverRefusal, newerOfMajor, releaseForFiles } from '../src/update/hand-over.js';
import { makeRelease, releaseAddress, signingKey, silentAddress } from './lib/launcher-releases.js';

let folder;
let key;
let address;
before(async () => {
  folder = realpathSync(mkdtempSync(join(tmpdir(), 'konzilo-hand-over-')));
  key = signingKey();
  const releases = join(folder, 'releases');
  for (const version of ['0.42.1', '0.42.3', '0.43.0']) makeRelease({ folder: releases, version, key });
  address = await releaseAddress({ folder: releases, published: ['v0.42.1', 'v0.42.3', 'v0.43.0'] });
});
after(async () => {
  await address.close();
  rmSync(folder, { recursive: true, force: true });
});

// A store of the test's own, and a site's folder on a server, which runs `inUse` where it is given.
let made = 0;
const place = ({ inUse } = {}) => {
  made += 1;
  const store = join(folder, `store-${made}`);
  const site = join(folder, `site-${made}`);
  mkdirSync(site, { recursive: true });
  writeFileSync(join(site, 'server.env'), '');
  if (inUse) recordUse(store, site, inUse);
  return { store, site };
};

test('takes a newer release of the site\'s major than the one that runs the command, and none where that is the newest', async () => {
  const { store } = place();
  const given = { store, address: address.address, key: key.publicKey, server: false };
  assert.equal(await newerOfMajor({ ...given, major: '0.42', running: '0.42.1' }), '0.42.3');
  assert.ok(stored(store, '0.42.3'), 'taken into the store, its files checked against their signatures');
  assert.equal(await newerOfMajor({ ...given, major: '0.42', running: '0.42.3' }), null);
  assert.equal(await newerOfMajor({ ...given, major: '0.43', running: '0.43.0' }), null);
});

test('runs the release in use where the release address does not answer, saying so', async () => {
  const { store } = place();
  const said = [];
  assert.equal(await newerOfMajor({ store, address: await silentAddress(), key: key.publicKey, server: false, major: '0.42', running: '0.42.1', say: (line) => said.push(line) }), null);
  assert.match(said.join('\n'), /^the release address, http:\/\/127\.0\.0\.1:\d+\/releases, did not answer: .*: running Konzilo 0\.42\.1, the release in use$/);
});

test('takes the newest release of the major an archive\'s files name, older than the one the folder ran, and forgets that one, which ran no site of those files', async () => {
  const { store, site } = place({ inUse: '0.43.0' });
  assert.equal(await releaseForFiles({ store, folder: site, address: address.address, key: key.publicKey, server: false, major: '0.42' }), '0.42.3');
  assert.ok(stored(store, '0.42.3'));
  assert.equal(siteRecord(store, site), null, 'so that Konzilo\'s command takes the newest release of the files\' major');
});

test('refuses, the folder\'s release kept, where the release address lists no release of the archive\'s major, or does not answer', async () => {
  const { store, site } = place({ inUse: '0.43.0' });
  const given = { store, folder: site, key: key.publicKey, server: false };
  await assert.rejects(releaseForFiles({ ...given, address: address.address, major: '0.41' }), (error) => error instanceof HandOverRefusal && /^the release address, http:\/\/127\.0\.0\.1:\d+\/releases lists no release of 0\.41, which the archive's site files name as engines\.konzilo in package\.json, so nothing is taken$/.test(error.message));
  await assert.rejects(releaseForFiles({ ...given, address: await silentAddress(), major: '0.42' }), (error) => error instanceof HandOverRefusal && /did not answer: .*, so nothing is taken$/.test(error.message));
  assert.equal(siteRecord(store, site).release, '0.43.0');
});

test('hands the command, as it was given, to the release, which runs it with the release\'s own Compose files', async () => {
  const { store, site } = place();
  await newerOfMajor({ store, address: address.address, key: key.publicKey, server: false, major: '0.42', running: '0.42.1' });
  // The release's command run to its end, what it printed kept.
  let said;
  const run = async ({ node, command, args, cwd, env }) => {
    const done = spawnSync(node, [command, ...args], { cwd, env, encoding: 'utf8' });
    said = JSON.parse(done.stdout);
    return { status: done.status, signal: done.signal };
  };
  assert.deepEqual(await handOver({ store, version: '0.42.3', args: ['import', 'site.konzilo'], cwd: site, env: { PATH: process.env.PATH, KONZILO_STORE: store }, server: false, run }), { status: 0, signal: null });
  assert.equal(said.version, '0.42.3');
  assert.deepEqual(said.args, ['import', 'site.konzilo']);
  assert.equal(said.cwd, site);
  assert.equal(said.env.KONZILO_RELEASE, '0.42.3');
  assert.equal(said.env.KONZILO_CORE, join(store, 'releases', '0.42.3', 'core'));
});

test('hands a command whose run before may have made the project\'s volumes, empty, the --replace that takes them', () => {
  assert.deepEqual(handedArgs(['restore']), ['restore', '--replace']);
  assert.deepEqual(handedArgs(['restore', '--replace', 'a1b2c3d4']), ['restore', '--replace', 'a1b2c3d4']);
  assert.deepEqual(handedArgs(['import', '--identity', 'key.txt', 'site.konzilo']), ['import', '--replace', '--identity', 'key.txt', 'site.konzilo']);
});
