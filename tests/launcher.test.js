// Konzilo's command, the launcher (src/launcher/main.js), as a developer runs it on a computer and
// a server runs it in a site's folder: in a site's folder it runs the newest release of the major the
// site's package.json names, `engines.konzilo`, from a release address, each of the release's files
// checked against its signature before it is read, kept in a store outside the site's folder; with
// the address silent, the release in use; outside a site's folder, the newest release; and a
// checkout of the core where a setting names one. The releases are stand-ins a test makes and signs
// with a key of its own, and the address one it serves on the loopback (tests/lib/launcher-releases.js).

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { makeRelease, releaseAddress, signingKey, silentAddress } from './lib/launcher-releases.js';

const LAUNCHER = fileURLToPath(new URL('../src/launcher/main.js', import.meta.url));

let folder;
let key;
let keyFile;
let releases;
before(() => {
  folder = realpathSync(mkdtempSync(join(tmpdir(), 'konzilo-launcher-')));
  key = signingKey();
  keyFile = join(folder, 'signing-key.pub');
  writeFileSync(keyFile, key.publicKey);
  releases = join(folder, 'releases');
  for (const version of ['0.43.0', '0.43.1', '0.43.2-rc.1', '0.44.0', '1.0.0']) makeRelease({ folder: releases, version, key });
});
after(() => rmSync(folder, { recursive: true, force: true }));

// A site's folder, `name`, whose package.json names `engines` and holds `more`, with a site
// description beside it unless `description` is false.
const site = (name, engines, { more = {}, description = true } = {}) => {
  const at = join(folder, 'sites', name);
  mkdirSync(join(at, 'src', 'components'), { recursive: true });
  writeFileSync(join(at, 'package.json'), `${JSON.stringify({ name, private: true, type: 'module', ...(engines === undefined ? {} : { engines }), ...more }, null, 2)}\n`);
  if (description) writeFileSync(join(at, 'site-description.json'), '{}\n');
  return at;
};

// The files below `at`, by their paths from it.
const filesIn = (at) => readdirSync(at, { recursive: true }).sort();

// Runs the launcher with `args` in `cwd`, with `env` beside a home and a store of the test's own:
// { status, signal, stdout, stderr, said }, `said` what the release's command printed.
const launch = (args, { cwd, env = {} }) => new Promise((done, fail) => {
  const child = spawn(process.execPath, [LAUNCHER, ...args], {
    cwd,
    env: { PATH: process.env.PATH, HOME: join(folder, 'home'), KONZILO_SIGNING_PUBLIC_KEY: keyFile, ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const out = [];
  const err = [];
  child.stdout.on('data', (chunk) => out.push(chunk));
  child.stderr.on('data', (chunk) => err.push(chunk));
  child.on('error', fail);
  child.on('close', (status, signal) => {
    const stdout = Buffer.concat(out).toString('utf8');
    let said = null;
    try {
      said = JSON.parse(stdout);
    } catch {
      // The release's command did not run.
    }
    done({ status, signal, stdout, stderr: Buffer.concat(err).toString('utf8'), said });
  });
});

describe('in a site\'s folder', () => {
  let address;
  let store;
  let beacon;
  before(async () => {
    address = await releaseAddress({ folder: releases, published: ['v0.43.0', 'v0.43.1', 'v0.43.2-rc.1', 'v0.44.0', 'v1.0.0'] });
    store = join(folder, 'store-site');
    beacon = site('beacon', { konzilo: '0.43' });
  });
  after(() => address.close());

  test('runs the newest release of the major the site names, its files checked, kept outside the site\'s folder, handing on the command, its folder and its exit', async () => {
    const before = filesIn(beacon);
    const ran = await launch(['dev', '--port', '4321', '--exit', '3'], { cwd: join(beacon, 'src', 'components'), env: { KONZILO_RELEASE_ADDRESS: address.address, KONZILO_STORE: store } });
    assert.equal(ran.status, 3, ran.stderr);
    assert.equal(ran.said.version, '0.43.1');
    assert.deepEqual(ran.said.args, ['dev', '--port', '4321', '--exit', '3']);
    assert.equal(ran.said.cwd, join(beacon, 'src', 'components'));
    assert.equal(ran.said.node, process.execPath);
    assert.deepEqual(ran.said.env, {
      KONZILO_RELEASE: '0.43.1',
      KONZILO_CORE: join(store, 'releases', '0.43.1', 'core'),
      KONZILO_STORE: store,
      KONZILO_SITE_DIR: beacon,
      KONZILO_SITE: null,
    });
    assert.match(ran.stderr, /^konzilo: took Konzilo 0\.43\.1, the newest release of 0\.43, its files checked against their signatures$/m);
    assert.deepEqual(filesIn(beacon), before, 'nothing of the release is in the site\'s folder');
    assert.ok(existsSync(join(store, 'releases', '0.43.1', 'core', 'compose', 'compose.yaml')));
  });
});
