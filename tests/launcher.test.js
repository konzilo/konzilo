// Konzilo's command, the launcher (src/launcher/main.js), as a developer runs it on a computer and
// a server runs it in a site's folder: in a site's folder it runs the newest release of the major the
// site's package.json names, `engines.konzilo`, from a release address, each of the release's files
// checked against its signature before it is read, kept in a store outside the site's folder; with
// the address silent, the release in use; outside a site's folder, the newest release; and a
// checkout of the core where a setting names one. The releases are stand-ins a test makes and signs
// with a key of its own, and the address one it serves on the loopback (tests/lib/launcher-releases.js).

import assert from 'node:assert/strict';
import { execFile, spawn, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir, userInfo } from 'node:os';
import { dirname, join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { listedReleases } from '../src/launcher/address.js';
import { KONZILO_COMMANDS } from '../src/konzilo-commands.js';
import { keyFileOf, launch as launched } from '../src/launcher/main.js';
import { CHANGING } from '../src/launcher/owner.js';
import { fetchRelease, recordFile, recordUse } from '../src/launcher/store.js';
import { makeRelease, releaseAddress, signingKey, silentAddress } from './lib/launcher-releases.js';

const LAUNCHER = fileURLToPath(new URL('../src/launcher/main.js', import.meta.url));

let folder;
let key;
let keyFile;
let releases;
before(() => {
  folder = realpathSync(mkdtempSync(join(tmpdir(), `konzilo-launcher-${process.pid}-`)));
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

// Starts the launcher with `args` in `cwd`, with `env` beside a home and a store of the test's own:
// { said, ended }, `said` fulfilled once the release's command has printed what it was given, and
// `ended` with how it ended, { status, signal, stdout, stderr, said }, `said` what it printed.
const start = (args, { cwd, env = {} }) => {
  const child = spawn(process.execPath, [LAUNCHER, ...args], {
    cwd,
    env: { PATH: process.env.PATH, HOME: join(folder, 'home'), KONZILO_SIGNING_PUBLIC_KEY: keyFile, ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const out = [];
  const err = [];
  const said = new Promise((done) => child.stdout.once('data', done));
  child.stdout.on('data', (chunk) => out.push(chunk));
  child.stderr.on('data', (chunk) => err.push(chunk));
  const ended = new Promise((done, fail) => {
    child.on('error', fail);
    child.on('close', (status, signal) => {
      const stdout = Buffer.concat(out).toString('utf8');
      let printed = null;
      try {
        printed = JSON.parse(stdout);
      } catch {
        // The release's command did not run.
      }
      done({ status, signal, stdout, stderr: Buffer.concat(err).toString('utf8'), said: printed });
    });
  });
  return { said, ended };
};

// Runs the launcher as start() does, to its end: how it ended.
const launch = (args, options) => start(args, options).ended;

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

  // An import asks the record whose the data of a site that is down is (src/archive/project-filled.js).
  test('keeps the record of a site in a folder this account can no longer look into, and forgets that of one that is gone', { skip: process.getuid() === 0 && 'root looks into every folder' }, async () => {
    const records = join(folder, 'store-records');
    const closed = join(folder, 'closed');
    mkdirSync(join(closed, 'live'), { recursive: true });
    for (const at of [join(closed, 'live'), join(folder, 'removed')]) recordUse(records, at, '0.43.0');
    chmodSync(closed, 0o000);
    try {
      const ran = await launch(['--version'], { cwd: beacon, env: { KONZILO_RELEASE_ADDRESS: address.address, KONZILO_STORE: records } });
      assert.equal(ran.status, 0, ran.stderr);
      const { status, stderr } = await launch(['export'], { cwd: beacon, env: { KONZILO_RELEASE_ADDRESS: address.address, KONZILO_STORE: records } });
      assert.equal(status, 0, stderr);
    } finally {
      chmodSync(closed, 0o755);
    }
    assert.deepEqual([join(closed, 'live'), join(folder, 'removed')].map((at) => existsSync(recordFile(records, at))), [true, false]);
  });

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
      KONZILO_RELEASE_ADDRESS: address.address,
    });
    assert.match(ran.stderr, /^konzilo: took Konzilo 0\.43\.1, the newest release of 0\.43, its files checked against their signatures$/m);
    assert.deepEqual(filesIn(beacon), before, 'nothing of the release is in the site\'s folder');
    assert.ok(existsSync(join(store, 'releases', '0.43.1', 'core', 'compose', 'compose.yaml')));
  });

  test('asks the address again only once its last answer is ten minutes old', async () => {
    const asked = address.asked.length;
    const ran = await launch(['build'], { cwd: beacon, env: { KONZILO_RELEASE_ADDRESS: address.address, KONZILO_STORE: store } });
    assert.equal(ran.status, 0, ran.stderr);
    assert.equal(ran.said.version, '0.43.1');
    assert.equal(ran.stderr, '');
    assert.equal(address.asked.length, asked);
  });

  test('with the address silent, runs the release in use, and says that the address did not answer', async () => {
    const silent = await silentAddress();
    const ran = await launch(['build'], { cwd: beacon, env: { KONZILO_RELEASE_ADDRESS: silent, KONZILO_STORE: store } });
    assert.equal(ran.status, 0, ran.stderr);
    assert.equal(ran.said.version, '0.43.1');
    assert.match(ran.stderr, new RegExp(`^konzilo: the release address ${silent.replaceAll('.', '\\.').replaceAll('/', '\\/')} did not answer: [^\n]+: running Konzilo 0\\.43\\.1, the release in use$`, 'm'));
  });

  test('with the address silent and no release of the site\'s major kept, refuses, saying so', async () => {
    const silent = await silentAddress();
    const ran = await launch(['build'], { cwd: beacon, env: { KONZILO_RELEASE_ADDRESS: silent, KONZILO_STORE: join(folder, 'store-empty') } });
    assert.equal(ran.status, 1);
    assert.equal(ran.said, null);
    assert.match(ran.stderr, /^konzilo: the release address \S+ did not answer: .+, and no release of 0\.43 is kept here to run in its place$/m);
  });

  test('takes a later patch once the address lists it, keeping the release in use and the one before it, and removing older ones of its major', async () => {
    const lantern = site('lantern', { konzilo: '0.43' });
    const own = join(folder, 'store-later');
    const later = await releaseAddress({ folder: releases, published: ['v0.43.0'] });
    try {
      const env = (page) => ({ KONZILO_RELEASE_ADDRESS: `${later.address}?round=${page}`, KONZILO_STORE: own });
      assert.equal((await launch([], { cwd: lantern, env: env(1) })).said.version, '0.43.0');
      later.publish('v0.43.1');
      assert.equal((await launch([], { cwd: lantern, env: env(2) })).said.version, '0.43.1');
      assert.deepEqual(readdirSync(join(own, 'releases')).sort(), ['0.43.0', '0.43.1']);
      makeRelease({ folder: releases, version: '0.43.3', key });
      later.publish('v0.43.3');
      const ran = await launch([], { cwd: lantern, env: env(3) });
      assert.equal(ran.said.version, '0.43.3');
      assert.deepEqual(readdirSync(join(own, 'releases')).sort(), ['0.43.1', '0.43.3']);
      // A site of another major keeps them: they are older than its release, not than one of theirs.
      later.publish('v1.0.0');
      assert.equal((await launch([], { cwd: site('lighthouse', { konzilo: '1' }), env: env(4) })).said.version, '1.0.0');
      assert.deepEqual(readdirSync(join(own, 'releases')).sort(), ['0.43.1', '0.43.3', '1.0.0']);
    } finally {
      await later.close();
    }
  });

  test('refuses a release whose file does not match the bundle of its signature, naming it, keeping nothing of it and running nothing', async () => {
    const changed = join(folder, 'changed');
    makeRelease({ folder: changed, version: '0.43.1', key, change: 'konzilo-compose-0.43.1.tgz' });
    const served = await releaseAddress({ folder: changed, published: ['v0.43.1'] });
    const own = join(folder, 'store-changed');
    try {
      const ran = await launch(['dev'], { cwd: beacon, env: { KONZILO_RELEASE_ADDRESS: served.address, KONZILO_STORE: own } });
      assert.equal(ran.status, 1);
      assert.equal(ran.said, null);
      assert.match(ran.stderr, /^konzilo: konzilo-compose-0\.43\.1\.tgz does not match the bundle of its signature, konzilo-compose-0\.43\.1\.tgz\.sigstore\.json: it is not the file that was signed; nothing of the release is read, and nothing runs$/m);
      assert.deepEqual(readdirSync(join(own, 'releases')), []);
    } finally {
      await served.close();
    }
  });

  test('refuses a release signed by another key than the one it checks against', async () => {
    const other = signingKey();
    const foreign = join(folder, 'foreign');
    makeRelease({ folder: foreign, version: '0.43.1', key: other });
    const served = await releaseAddress({ folder: foreign, published: ['v0.43.1'] });
    try {
      const ran = await launch(['dev'], { cwd: beacon, env: { KONZILO_RELEASE_ADDRESS: served.address, KONZILO_STORE: join(folder, 'store-foreign') } });
      assert.equal(ran.status, 1);
      assert.equal(ran.said, null);
      assert.match(ran.stderr, /^konzilo: konzilo-core-0\.43\.1\.tgz is not signed by the key it is checked against/m);
    } finally {
      await served.close();
    }
  });
});

describe('a site\'s files', () => {
  let address;
  before(async () => {
    address = await releaseAddress({ folder: releases, published: ['v0.43.0', 'v0.43.1', 'v0.44.0', 'v1.0.0'] });
  });
  after(() => address.close());
  const env = (store) => ({ KONZILO_RELEASE_ADDRESS: address.address, KONZILO_STORE: join(folder, store) });

  test('naming no major are refused, naming what was read, and the address is not asked', async () => {
    const asked = address.asked.length;
    const none = site('no-major', undefined);
    const ran = await launch(['dev'], { cwd: none, env: env('store-files') });
    assert.equal(ran.status, 1);
    assert.equal(ran.said, null);
    assert.equal(ran.stderr, `konzilo: the site's ${join(none, 'package.json')} names no major of Konzilo: engines.konzilo names the major of Konzilo a site is made for, such as "1", or below 1.0.0 the minor, such as "0.43"\n`);
    for (const [name, engines] of [['a-range', { konzilo: '^0.43' }], ['a-version', { konzilo: '1.2.0' }], ['zero', { konzilo: '0' }], ['a-number', { konzilo: 1 }]]) {
      const refused = await launch(['dev'], { cwd: site(name, engines), env: env('store-files') });
      assert.equal(refused.status, 1, name);
      assert.match(refused.stderr, new RegExp(`names engines\\.konzilo ${JSON.stringify(engines.konzilo).replaceAll('.', '\\.').replaceAll('^', '\\^')}, which is no major`), name);
    }
    const nothing = join(folder, 'sites', 'no-package');
    mkdirSync(nothing, { recursive: true });
    writeFileSync(join(nothing, 'site-description.json'), '{}\n');
    assert.match((await launch([], { cwd: nothing, env: env('store-files') })).stderr, /holds no package\.json, whose engines\.konzilo names the major/);
    assert.equal(address.asked.length, asked);
  });

  test('naming a major with no release are refused, naming it', async () => {
    const ran = await launch(['dev'], { cwd: site('unreleased', { konzilo: '0.99' }), env: env('store-files') });
    assert.equal(ran.status, 1);
    assert.match(ran.stderr, /^konzilo: the release address \S+ lists no release of 0\.99, which the site's .+\/unreleased\/package\.json names as engines\.konzilo$/m);
  });

  test('naming a newer major take it, and naming an older one than the release in use are refused', async () => {
    const harbour = site('harbour', { konzilo: '0.43' });
    assert.equal((await launch([], { cwd: harbour, env: env('store-majors') })).said.version, '0.43.1');
    writeFileSync(join(harbour, 'package.json'), JSON.stringify({ name: 'harbour', engines: { konzilo: '0.44' } }));
    assert.equal((await launch([], { cwd: harbour, env: env('store-majors') })).said.version, '0.44.0');
    writeFileSync(join(harbour, 'package.json'), JSON.stringify({ name: 'harbour', engines: { konzilo: '0.43' } }));
    const ran = await launch([], { cwd: harbour, env: env('store-majors') });
    assert.equal(ran.status, 1);
    assert.match(ran.stderr, /names 0\.43, older than Konzilo 0\.44\.0, which the site's folder runs: a site never goes back to an older release$/m);
  });

  test('naming the major of the release in use, which the address no longer lists, run it where the store holds it, saying so, never that the major is older', async () => {
    const first = await releaseAddress({ folder: releases, published: ['v0.43.0', 'v0.43.1'] });
    const later = await releaseAddress({ folder: releases, published: ['v0.43.0'] });
    try {
      const lighthouse = site('lighthouse', { konzilo: '0.43' });
      const store = { KONZILO_STORE: join(folder, 'store-withdrawn') };
      assert.equal((await launch([], { cwd: lighthouse, env: { ...store, KONZILO_RELEASE_ADDRESS: first.address } })).said.version, '0.43.1');
      const ran = await launch([], { cwd: lighthouse, env: { ...store, KONZILO_RELEASE_ADDRESS: later.address } });
      assert.equal(ran.status, 0, ran.stderr);
      assert.equal(ran.said.version, '0.43.1');
      assert.match(ran.stderr, /^konzilo: the release address http:\S+ lists no release of 0\.43 as new as Konzilo 0\.43\.1, the release in use: running Konzilo 0\.43\.1, which the store holds$/m);
      assert.doesNotMatch(ran.stderr, /older/);
      // Where the store holds it no more, it is refused, saying so, and still not as older.
      rmSync(join(folder, 'store-withdrawn', 'releases', '0.43.1'), { recursive: true });
      const gone = await launch([], { cwd: lighthouse, env: { ...store, KONZILO_RELEASE_ADDRESS: later.address } });
      assert.equal(gone.status, 1);
      assert.match(gone.stderr, /^konzilo: the release address http:\S+ lists no release of 0\.43 as new as Konzilo 0\.43\.1, which the site's folder runs, and the store holds it no more$/m);
    } finally {
      await first.close();
      await later.close();
    }
  });

  test('a package.json elsewhere, naming no major and beside no site description, is no site\'s, and the newest release runs', async () => {
    const other = join(folder, 'elsewhere');
    mkdirSync(other, { recursive: true });
    writeFileSync(join(other, 'package.json'), '{"name":"something-else"}');
    const ran = await launch(['new-site', 'beacon'], { cwd: other, env: env('store-outside') });
    assert.equal(ran.status, 0, ran.stderr);
    assert.equal(ran.said.version, '1.0.0');
    assert.deepEqual(ran.said.args, ['new-site', 'beacon']);
    assert.equal(ran.said.env.KONZILO_SITE_DIR, null);
    assert.match(ran.stderr, /^konzilo: took Konzilo 1\.0\.0, the newest release of Konzilo, its files checked against their signatures$/m);
  });

  test('outside a site\'s folder, konzilo new-site --major takes the newest release of that major, and refuses one with none', async () => {
    const other = join(folder, 'elsewhere-major');
    mkdirSync(other, { recursive: true });
    for (const args of [['new-site', '--major', '0.43', 'beacon'], ['new-site', '--major=0.43', 'beacon'], ['new-site', 'beacon', '--major', '0.43']]) {
      const ran = await launch(args, { cwd: other, env: env('store-outside-major') });
      assert.equal(ran.status, 0, ran.stderr);
      assert.equal(ran.said.version, '0.43.1', args.join(' '));
      assert.deepEqual(ran.said.args, args);
    }
    const none = await launch(['new-site', '--major', '0.99', 'beacon'], { cwd: other, env: env('store-outside-major') });
    assert.equal(none.status, 1);
    assert.match(none.stderr, /^konzilo: the release address \S+ lists no release of 0\.99, which konzilo new-site --major names$/m);
    // Another command, and a major that is none, are the release's to take: the newest runs.
    assert.equal((await launch(['import', '--major', '0.43'], { cwd: other, env: env('store-outside-major') })).said.version, '1.0.0');
    assert.equal((await launch(['new-site', '--major', '^0.43', 'beacon'], { cwd: other, env: env('store-outside-major') })).said.version, '1.0.0');
    // No site's folder runs a release that a new site's major could be older than.
    assert.equal((await launch(['new-site', '--major', '0.43', 'beacon'], { cwd: other, env: env('store-outside-major') })).said.version, '0.43.1');
  });
});


describe('the store\'s clean-up', () => {
  test('never removes a release a launcher still running runs, and removes it once that launcher has ended', async () => {
    const own = join(folder, 'held-releases');
    for (const version of ['0.43.0', '0.43.1', '0.43.2']) makeRelease({ folder: own, version, key });
    const served = await releaseAddress({ folder: own, published: ['v0.43.0'] });
    const dock = site('dock', { konzilo: '0.43' });
    const store = join(folder, 'store-held');
    const ends = join(folder, 'dock-ends');
    const env = (round) => ({ KONZILO_RELEASE_ADDRESS: `${served.address}?round=${round}`, KONZILO_STORE: store });
    try {
      const long = start(['dev', '--wait', ends], { cwd: dock, env: env(1) });
      await Promise.race([long.said, long.ended]);
      served.publish('v0.43.1');
      assert.equal((await launch([], { cwd: dock, env: env(2) })).said.version, '0.43.1');
      served.publish('v0.43.2');
      assert.equal((await launch([], { cwd: dock, env: env(3) })).said.version, '0.43.2');
      assert.deepEqual(readdirSync(join(store, 'releases')).sort(), ['0.43.0', '0.43.1', '0.43.2'], 'the release the running launcher runs stays');
      writeFileSync(ends, '');
      const ended = await long.ended;
      assert.equal(ended.status, 0, ended.stderr);
      assert.equal(ended.said.version, '0.43.0');
      assert.equal((await launch([], { cwd: dock, env: env(4) })).said.version, '0.43.2');
      assert.deepEqual(readdirSync(join(store, 'releases')).sort(), ['0.43.1', '0.43.2'], 'a launcher that has ended holds nothing');
    } finally {
      writeFileSync(ends, '');
      await served.close();
    }
  });
});

describe('the address\'s list', () => {
  test('is read page by page, and a release it marks a draft or a pre-release is never taken, whatever its tag', async () => {
    const paged = await releaseAddress({ folder: releases, published: ['v0.43.0', 'v0.43.1', 'v0.44.0', 'v1.0.0'], prerelease: ['v1.0.0'], draft: ['v0.44.0'], perPage: 1 });
    try {
      const outside = join(folder, 'outside-paged');
      mkdirSync(outside, { recursive: true });
      const ran = await launch([], { cwd: outside, env: { KONZILO_RELEASE_ADDRESS: paged.address, KONZILO_STORE: join(folder, 'store-paged') } });
      assert.equal(ran.status, 0, ran.stderr);
      assert.equal(ran.said.version, '0.43.1');
      assert.deepEqual(paged.asked.filter((path) => path.startsWith('/releases')), ['/releases', '/releases?page=2', '/releases?page=3', '/releases?page=4']);
    } finally {
      await paged.close();
    }
  });
});

describe('a release that needs a newer Node than the computer\'s', () => {
  test('is refused, naming both', async () => {
    const newer = join(folder, 'newer-node');
    makeRelease({ folder: newer, version: '0.45.0', key, node: '999.1.0' });
    const served = await releaseAddress({ folder: newer, published: ['v0.45.0'] });
    try {
      const ran = await launch([], { cwd: site('newer-node', { konzilo: '0.45' }), env: { KONZILO_RELEASE_ADDRESS: served.address, KONZILO_STORE: join(folder, 'store-newer') } });
      assert.equal(ran.status, 1);
      assert.equal(ran.said, null);
      assert.match(ran.stderr, new RegExp(`^konzilo: Konzilo 0\\.45\\.0 needs Node 999 or later, and this computer's is ${process.versions.node.replaceAll('.', '\\.')}: install Node 999 or later and run it again$`, 'm'));
    } finally {
      await served.close();
    }
  });
});

describe('a checkout of the core, where KONZILO_CHECKOUT names one', () => {
  test('runs in place of any release, the address not asked and no signature checked, its folder handed on as the core', async () => {
    const checkout = join(folder, 'checkout');
    mkdirSync(join(checkout, 'bin'), { recursive: true });
    writeFileSync(join(checkout, 'package.json'), '{"name":"@konzilo/core","version":"0.0.0-checkout","type":"module"}');
    writeFileSync(join(checkout, 'bin', 'konzilo.js'), 'process.stdout.write(JSON.stringify({ version: "checkout", args: process.argv.slice(2), env: { KONZILO_RELEASE: process.env.KONZILO_RELEASE ?? null, KONZILO_CORE: process.env.KONZILO_CORE, KONZILO_SITE_DIR: process.env.KONZILO_SITE_DIR } }));\n');
    const silent = await silentAddress();
    const beacon = site('checkout-site', { konzilo: '0.43' });
    const ran = await launch(['up'], { cwd: beacon, env: { KONZILO_CHECKOUT: checkout, KONZILO_RELEASE_ADDRESS: silent, KONZILO_RELEASE: '9.9.9', KONZILO_SIGNING_PUBLIC_KEY: join(folder, 'no-such-key.pub'), KONZILO_STORE: join(folder, 'store-checkout') } });
    assert.equal(ran.status, 0, ran.stderr);
    assert.equal(ran.stderr, '');
    assert.deepEqual(ran.said, { version: 'checkout', args: ['up'], env: { KONZILO_RELEASE: null, KONZILO_CORE: checkout, KONZILO_SITE_DIR: beacon } });
    assert.ok(!existsSync(join(folder, 'store-checkout', 'releases')));
    const wrong = await launch(['up'], { cwd: beacon, env: { KONZILO_CHECKOUT: join(folder, 'sites') } });
    assert.equal(wrong.status, 1);
    assert.equal(wrong.stderr, `konzilo: KONZILO_CHECKOUT names ${join(folder, 'sites')}, which is no checkout of Konzilo's core\n`);
  });
});

// A server's site, whose folder holds server.env, with a stand-in Docker that records what it is
// asked, gives a Node that runs this one's, and runs npm in the folder it is given as the image's.
test('checks a release\'s files against KONZILO_SIGNING_PUBLIC_KEY\'s key, else, on a server, the server\'s own, where the install line keeps it, else the one beside the launcher', () => {
  const server = join(folder, 'etc-konzilo.pub');
  writeFileSync(server, key.publicKey);
  const beside = fileURLToPath(new URL('../compose/image-signing-key.pub', import.meta.url));
  assert.equal(keyFileOf({ KONZILO_SIGNING_PUBLIC_KEY: keyFile, KONZILO_ON_SERVER: '1' }, { serverKey: server }), keyFile);
  assert.equal(keyFileOf({ KONZILO_ON_SERVER: '1' }, { serverKey: server }), server);
  assert.equal(keyFileOf({ KONZILO_ON_SERVER: '1' }, { serverKey: join(folder, 'none.pub') }), beside, 'a server without its own key takes the one beside the launcher');
  assert.equal(keyFileOf({}, { serverKey: server }), beside, 'a computer has no server\'s key');
});

describe('on a server', () => {
  let address;
  let docker;
  let asked;
  before(async () => {
    address = await releaseAddress({ folder: releases, published: ['v0.43.0', 'v0.43.1', 'v0.44.0'] });
    docker = join(folder, 'docker-stand-in');
    asked = join(folder, 'docker-asked');
    mkdirSync(docker, { recursive: true });
    writeFileSync(join(docker, 'docker'), `#!/bin/sh
printf '%s\\n' "$*" >>'${asked}'
case $1 in
create) ;;
cp) printf '#!/bin/sh\\necho "Node from the image ran" >>%s\\nexec %s "$@"\\n' '${asked}' '${process.execPath}' >"$3" && chmod 755 "$3" ;;
rm) ;;
run) while [ "$1" != --volume ]; do shift; done; cli=\${2%%:*}; cd "$cli" && npm ci --omit=dev --omit=peer --ignore-scripts --no-audit --no-fund --loglevel=error ;;
*) exit 1 ;;
esac
`, { mode: 0o755 });
  });
  after(() => address.close());

  test('takes the newest release of the major where the site runs none yet, on Node and npm from the release\'s image, and then runs the release in use without asking the address', async () => {
    const live = site('live', { konzilo: '0.43' });
    writeFileSync(join(live, 'server.env'), 'KONZILO_PUBLIC_HOST=example.org\n');
    const store = join(folder, 'store-server');
    const env = { PATH: `${docker}:${process.env.PATH}`, KONZILO_RELEASE_ADDRESS: address.address, KONZILO_STORE: store };
    const first = await launch(['start'], { cwd: live, env });
    assert.equal(first.status, 0, first.stderr);
    assert.equal(first.said.version, '0.43.1');
    const node = `node:26.15.0-bookworm-slim@sha256:${'4'.repeat(64)}`;
    const lines = readFileSync(asked, 'utf8').trim().split('\n');
    assert.ok(lines.some((line) => /^cp konzilo-node-\d+:\/usr\/local\/bin\/node /.test(line)), lines.join('\n'));
    assert.ok(existsSync(join(store, 'node', '26.15.0-444444444444', 'node')));
    assert.ok(lines.includes('Node from the image ran'), 'the release\'s command ran on the image\'s Node');
    assert.ok(lines.some((line) => line.startsWith('run --rm --userns host ') && line.includes(` ${node} npm ci --omit=dev --omit=peer --ignore-scripts `)), lines.join('\n'));
    assert.ok(lines.some((line) => line.startsWith(`create --quiet --name konzilo-node-`) && line.endsWith(` ${node}`)), lines.join('\n'));
    makeRelease({ folder: releases, version: '0.43.4', key });
    address.publish('v0.43.4');
    const asking = address.asked.length;
    const again = await launch(['export'], { cwd: live, env });
    assert.equal(again.status, 0, again.stderr);
    assert.equal(again.said.version, '0.43.1');
    assert.equal(again.stderr, '');
    assert.equal(address.asked.length, asking);
  });

  // No update renews the Node that the launcher runs on, so that the release says where it is old
  // (src/update/timer-units.js).
  test('says to the release which Node it runs on itself, on a server alone', async () => {
    const live = site('live-node', { konzilo: '0.43' });
    const env = { PATH: `${docker}:${process.env.PATH}`, KONZILO_RELEASE_ADDRESS: address.address, KONZILO_STORE: join(folder, 'store-server') };
    assert.equal((await launch(['build'], { cwd: live, env })).said.launcherNode, undefined);
    writeFileSync(join(live, 'server.env'), 'KONZILO_PUBLIC_HOST=example.org\n');
    assert.equal((await launch(['build'], { cwd: live, env })).said.launcherNode, process.versions.node);
  });

  // A disk with no room takes no file, and the update timer is what tells of it.
  test('runs the update timer by the release in use where the store takes no write, saying so, and no other command', { skip: process.getuid?.() === 0 && 'root writes everywhere' }, async () => {
    const live = site('live-full', { konzilo: '0.43' });
    writeFileSync(join(live, 'server.env'), 'KONZILO_PUBLIC_HOST=example.org\n');
    const store = join(folder, 'store-server-full');
    const env = { PATH: `${docker}:${process.env.PATH}`, KONZILO_RELEASE_ADDRESS: address.address, KONZILO_STORE: store };
    assert.equal((await launch(['build'], { cwd: live, env })).status, 0);
    const inUse = (await launch(['build'], { cwd: live, env })).said.version;
    chmodSync(join(store, 'holds'), 0o500);
    try {
      const timer = await launch(['auto-update', 'run'], { cwd: live, env });
      assert.equal(timer.status, 0, timer.stderr);
      assert.equal(timer.said.version, inUse);
      assert.match(timer.stderr, /^konzilo: .*store-server-full takes no file, .*: running Konzilo .*, the release in use, all the same\n$/);
      assert.equal((await launch(['build'], { cwd: live, env })).status, 1);
    } finally {
      chmodSync(join(store, 'holds'), 0o700);
    }
  });

  // The server's own Konzilo's command, as the install line installs it, says that it runs on a
  // server, where there is no Node or npm of the machine's own, so that what it takes outside a
  // site's folder, such as for `konzilo new-site`, installs and runs as in a server's site.
  test('outside a site\'s folder on a server, takes the newest release on Node and npm from the release\'s image', async () => {
    const store = join(folder, 'store-server-outside');
    const within = join(folder, 'outside-on-server');
    mkdirSync(within, { recursive: true });
    const ranOnImage = () => readFileSync(asked, 'utf8').split('\n').filter((line) => line === 'Node from the image ran').length;
    const before = ranOnImage();
    const ran = await launch(['new-site', 'site'], { cwd: within, env: { PATH: `${docker}:${process.env.PATH}`, KONZILO_ON_SERVER: '1', KONZILO_RELEASE_ADDRESS: address.address, KONZILO_STORE: store } });
    assert.equal(ran.status, 0, ran.stderr);
    assert.equal(ran.said.version, '0.44.0');
    assert.equal(ran.said.env.KONZILO_SITE_DIR, null);
    assert.ok(existsSync(join(store, 'node', '26.15.0-444444444444', 'node')), 'Node from the release\'s image');
    assert.equal(ranOnImage(), before + 1, 'the release\'s command ran on the image\'s Node');
  });

  // A server's settings are server.env's, which the launcher reads where its environment names no
  // release address, so that the account's shell, a timer and the install line take the same one.
  test('in a server\'s site, takes the release address server.env names where the environment names none, and hands it on', async () => {
    const live = site('live-address', { konzilo: '0.44' });
    writeFileSync(join(live, 'server.env'), `KONZILO_PUBLIC_HOST=example.org\nKONZILO_RELEASE_ADDRESS="${address.address}" # the test's\n`);
    const store = join(folder, 'store-server-address');
    const ran = await launch(['start'], { cwd: live, env: { PATH: `${docker}:${process.env.PATH}`, KONZILO_STORE: store } });
    assert.equal(ran.status, 0, ran.stderr);
    assert.equal(ran.said.version, '0.44.0');
    assert.equal(ran.said.env.KONZILO_RELEASE_ADDRESS, address.address);
    // The environment's goes before server.env's.
    const silent = await silentAddress();
    const other = site('live-other-address', { konzilo: '0.44' });
    writeFileSync(join(other, 'server.env'), `KONZILO_RELEASE_ADDRESS=${address.address}\n`);
    const refused = await launch(['start'], { cwd: other, env: { PATH: `${docker}:${process.env.PATH}`, KONZILO_STORE: join(folder, 'store-server-other'), KONZILO_RELEASE_ADDRESS: silent } });
    assert.equal(refused.status, 1);
    assert.match(refused.stderr, new RegExp(`the release address ${silent.replaceAll('.', '\\.').replaceAll('/', '\\/')} did not answer`));
  });
  test('refuses a server\'s site whose package.json names no major, or that has none, as a site\'s folder, since it holds server.env, and asks the address nothing', async () => {
    const asked = address.asked.length;
    const none = site('live-no-major', undefined, { description: false });
    writeFileSync(join(none, 'server.env'), 'KONZILO_PUBLIC_HOST=example.org\n');
    const ran = await launch(['--version'], { cwd: none, env: { PATH: `${docker}:${process.env.PATH}`, KONZILO_STORE: join(folder, 'store-server-none'), KONZILO_RELEASE_ADDRESS: address.address } });
    assert.equal(ran.status, 1);
    assert.equal(ran.stderr, `konzilo: the site's ${join(none, 'package.json')} names no major of Konzilo: engines.konzilo names the major of Konzilo a site is made for, such as "1", or below 1.0.0 the minor, such as "0.43"\n`);
    const bare = join(folder, 'sites', 'live-bare');
    mkdirSync(bare, { recursive: true });
    writeFileSync(join(bare, 'server.env'), 'KONZILO_PUBLIC_HOST=example.org\n');
    assert.match((await launch(['start'], { cwd: bare, env: { PATH: `${docker}:${process.env.PATH}`, KONZILO_STORE: join(folder, 'store-server-none'), KONZILO_RELEASE_ADDRESS: address.address } })).stderr, /^konzilo: the site's folder, .*\/live-bare, holds no package\.json, whose engines\.konzilo names the major/);
    assert.equal(address.asked.length, asked);
  });
});

// A process that says it is another account's than the one that owns the site's folder, as root's is.
const ANOTHER = { NODE_OPTIONS: '--import=data:text/javascript,process.getuid=()=>4242' };

describe('in a server\'s site, by another account than the one that owns its folder', () => {
  let address;
  let live;
  const { username } = userInfo();
  before(async () => {
    address = await releaseAddress({ folder: releases, published: ['v0.43.0', 'v0.43.1'] });
    live = site('live-another', { konzilo: '0.43' });
    writeFileSync(join(live, 'server.env'), 'KONZILO_PUBLIC_HOST=example.org\n');
  });
  after(() => address.close());

  test('refuses each command that changes the site before it takes a release, writing nothing in the account\'s home, and gives the whole command to run', async () => {
    const home = join(folder, 'home-another');
    mkdirSync(home);
    for (const args of [['start', '--replace'], ['update'], ['import', '--replace', 'site.konzilo'], ['restore', '--replace'], ['restore', '--', '--list'], ['eject'], ['auto-update', 'off'], ['auto-update']]) {
      const refused = await launch(args, { cwd: live, env: { ...ANOTHER, HOME: home, KONZILO_RELEASE_ADDRESS: address.address } });
      assert.equal(refused.status, 1, refused.stderr);
      assert.equal(refused.stderr, `konzilo: konzilo ${args[0]} runs as the account that owns the site's folder, ${username}, so nothing is changed: run it so:\n  sudo -u ${username} -i sh -c 'cd ${live} && konzilo ${args.join(' ')}'\n`);
    }
    // From a folder below it too, and with no password an address held.
    const below = await launch(['update', '--repository', 'https://anna:hemligt@git.example.org/site.git'], { cwd: join(live, 'src'), env: { ...ANOTHER, HOME: home, KONZILO_RELEASE_ADDRESS: address.address } });
    assert.equal(below.stderr, `konzilo: konzilo update runs as the account that owns the site's folder, ${username}, so nothing is changed: run it so:\n  sudo -u ${username} -i sh -c 'cd ${live} && konzilo update --repository https://git.example.org/site.git'\n`);
    assert.deepEqual(address.asked, []);
    assert.deepEqual(filesIn(home), []);
  });

  // Runs the launcher as that account, from a home of its own, `home`, on a server whose list of
  // accounts has the owner's home, and where the owner may use Docker, by its socket.
  const asAnother = (args, { env = {}, home = join(folder, 'home-lister') } = {}) => {
    mkdirSync(home, { recursive: true });
    return launch(args, { cwd: live, env: { ...ANOTHER, PATH: `${join(folder, 'accounts')}:${process.env.PATH}`, HOME: home, KONZILO_RELEASE_ADDRESS: address.address, DOCKER_HOST: `unix://${join(folder, 'docker.sock')}`, ...env } });
  };
  const list = (args, options) => asAnother(['restore', '--list', ...args], options);
  // Each file below `at`, with what it holds and when it was written.
  const held = (at) => filesIn(at).map((name) => join(at, name)).filter((file) => statSync(file).isFile()).map((file) => [file, statSync(file).mtimeMs, readFileSync(file, 'utf8')]);

  test('lists the site\'s backups by the release the site runs, out of the store of the account that owns its folder, which it leaves as it was, whatever newer one is out', async () => {
    const store = join(folder, 'home-owner', '.local/share/konzilo');
    for (const at of ['accounts', 'no-accounts']) mkdirSync(join(folder, at));
    writeFileSync(join(folder, 'no-accounts', 'getent'), '#!/bin/sh\nexit 2\n', { mode: 0o755 });
    writeFileSync(join(folder, 'docker.sock'), '');
    writeFileSync(join(folder, 'accounts', 'getent'), `#!/bin/sh\n[ "$*" = 'passwd ${process.getuid()}' ] && echo 'owner:x:${process.getuid()}:20::${join(folder, 'home-owner')}:/bin/bash'\n`, { mode: 0o755 });
    const listed = (await listedReleases({ address: address.address, store, maxAge: 0 })).releases.find(({ version }) => version === '0.43.0');
    await fetchRelease({ store, release: listed, key: key.publicKey });
    recordUse(store, live, '0.43.0');
    mkdirSync(join(store, 'node/26.15.0-444444444444'), { recursive: true });
    writeFileSync(join(store, 'node/26.15.0-444444444444/node'), `#!/bin/sh\ntouch '${join(folder, 'ran-on-the-owners-node')}'\nexec '${process.execPath}' "$@"\n`, { mode: 0o755 });
    const [before, asked] = [held(store), address.asked.length];
    const ran = await list(['--destination', '2']);
    assert.equal(ran.status, 0, ran.stderr);
    assert.equal(ran.stderr, '');
    assert.equal(ran.said.version, '0.43.0');
    assert.deepEqual(ran.said.args, ['restore', '--list', '--destination', '2']);
    assert.deepEqual(ran.said.env, { KONZILO_STORE: store, KONZILO_RELEASE: '0.43.0', KONZILO_CORE: join(store, 'releases/0.43.0/core'), KONZILO_SITE_DIR: live, KONZILO_SITE: null, KONZILO_RELEASE_ADDRESS: address.address });
    assert.ok(existsSync(join(folder, 'ran-on-the-owners-node')));
    assert.deepEqual(held(store), before);
    assert.deepEqual(filesIn(join(folder, 'home-lister')), []);
    assert.equal(address.asked.length, asked);
  });

  // The store of the test before. Every command but those that change the site, from the one table of
  // the commands, so that none is added that another account runs by a release of its own.
  test('runs every command that does not change the site so too, and what says how it is run, whatever newer release is out', async () => {
    const store = join(folder, 'home-owner', '.local/share/konzilo');
    const others = KONZILO_COMMANDS.filter((command) => ![...CHANGING, 'auto-update'].includes(command));
    for (const one of ['compose', 'code', 'export', 'first-password']) assert.ok(others.includes(one), one);
    const [before, asked] = [held(store), address.asked.length];
    const home = join(folder, 'home-reader');
    for (const args of [['compose', 'logs', '--follow', 'web'], ['export', '--whole', '--unlocked', '/root/acme.konzilo'], ...others.map((command) => [command]), ['--help'], ['update', '--help'], ['auto-update', '-h'], []]) {
      const ran = await asAnother(args, { home });
      assert.equal(ran.status, 0, `${args.join(' ')}: ${ran.stderr}`);
      assert.deepEqual([ran.said.version, ran.said.args, ran.stderr], ['0.43.0', args, ''], args.join(' '));
      assert.deepEqual(ran.said.env, { KONZILO_STORE: store, KONZILO_RELEASE: '0.43.0', KONZILO_CORE: join(store, 'releases/0.43.0/core'), KONZILO_SITE_DIR: live, KONZILO_SITE: null, KONZILO_RELEASE_ADDRESS: address.address });
      assert.deepEqual(filesIn(home), [], `${args.join(' ')} left a file in the account's home`);
    }
    const version = await asAnother(['--version'], { home });
    assert.deepEqual([version.stdout, version.stderr, filesIn(home)], ['0.43.0\n', '', []]);
    assert.deepEqual(held(store), before);
    assert.equal(address.asked.length, asked);
  });

  // Git refuses a repository in a folder another account owns, which an export asks for its changes, and
  // writes the index as it is asked. Git's own tests have it take every folder for another's so.
  test('has Git read the site\'s repository all the same, and write nothing there', async (t) => {
    const git = (env, ...args) => spawnSync('git', args, { cwd: live, encoding: 'utf8', env: { PATH: process.env.PATH, HOME: join(folder, 'home-reader'), GIT_CONFIG_NOSYSTEM: '1', LC_ALL: 'C', ...env } });
    git({}, 'init', '--quiet');
    git({}, 'add', '.');
    assert.equal(git({}, '-c', 'user.name=anna', '-c', 'user.email=anna@example.org', 'commit', '--quiet', '--message=The site').status, 0);
    const anothers = { GIT_TEST_ASSUME_DIFFERENT_OWNER: '1' };
    assert.match(git(anothers, 'status').stderr, /dubious ownership/);
    t.mock.method(process, 'getuid', () => 4242);
    const env = { PATH: process.env.PATH, HOME: join(folder, 'home-reader'), KONZILO_STORE: join(folder, 'home-owner', '.local/share/konzilo'), KONZILO_RELEASE_ADDRESS: address.address, DOCKER_HOST: `unix://${join(folder, 'docker.sock')}` };
    const { env: handed } = await launched({ args: ['export'], cwd: live, env, say: assert.fail });
    // A file as Git knows it, but for when it was written, for which `git status` writes the index anew.
    writeFileSync(join(live, 'package.json'), readFileSync(join(live, 'package.json')));
    const index = readFileSync(join(live, '.git/index'));
    const read = git({ ...handed, ...anothers }, 'status', '--porcelain=v1');
    assert.deepEqual([read.status, read.stdout, read.stderr], [0, '', '']);
    assert.deepEqual(readFileSync(join(live, '.git/index')), index);
    // What the account's environment has Git read stays.
    const { env: beside } = await launched({ args: ['export'], cwd: live, env: { ...env, GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'user.name', GIT_CONFIG_VALUE_0: 'Anna' }, say: assert.fail });
    assert.equal(git({ ...beside, ...anothers }, 'config', 'user.name').stdout, 'Anna\n');
    assert.equal(git({ ...beside, ...anothers }, 'status', '--porcelain=v1').status, 0);
    rmSync(join(live, '.git'), { recursive: true });
  });

  // The store of the test before.
  test('says what it cannot read, and gives the whole command to run, where it cannot list them so', async () => {
    const store = join(folder, 'home-owner', '.local/share/konzilo');
    const refused = async (why, env = {}) => {
      const done = await list(['--key', 'the key.pub'], { env, home: join(folder, 'home-refused') });
      assert.equal(done.status, 1, why);
      assert.equal(done.stderr, `konzilo: konzilo restore --list cannot list the site's backups as this account: ${why}. Nothing is changed. Run it as the account that owns the site's folder, ${username}:\n  sudo -u ${username} -i sh -c 'cd ${live} && konzilo restore --list --key '\\''the key.pub'\\'''\n`);
      assert.deepEqual(filesIn(join(folder, 'home-refused')), [], why);
    };
    // Unreadable to root none is.
    const closed = async (path, mode, why) => {
      if (process.getuid() === 0) return;
      const { mode: was } = statSync(path);
      chmodSync(path, mode);
      try {
        await refused(why);
      } finally {
        chmodSync(path, was);
      }
    };
    const record = recordFile(store, live);
    // Each other command likewise, by its own name, with the words it was given.
    const said = async (args, name) => {
      const done = await asAnother(args, { env: { PATH: `${join(folder, 'no-accounts')}:${process.env.PATH}` }, home: join(folder, 'home-refused') });
      assert.equal(done.status, 1, name);
      assert.equal(done.stderr, `konzilo: ${name} cannot run as this account: the release the site runs is in the release store of ${username}, which has no home on this server. Nothing is changed. Run it as the account that owns the site's folder, ${username}:\n  sudo -u ${username} -i sh -c 'cd ${live} && ${['konzilo', ...args].join(' ')}'\n`);
      assert.deepEqual(filesIn(join(folder, 'home-refused')), [], name);
    };
    await said(['compose', 'logs', 'web'], 'konzilo compose');
    await said(['export', '--whole', '--unlocked'], 'konzilo export');
    await said(['--version'], 'konzilo --version');
    await said([], 'konzilo');
    await closed(record, 0, `${record} cannot be read, permission denied`);
    await closed(join(store, 'releases/0.43.0'), 0, `${join(store, 'releases/0.43.0/ready')} cannot be read, permission denied`);
    await closed(join(store, 'node/26.15.0-444444444444/node'), 0o644, `${join(store, 'node/26.15.0-444444444444/node')} cannot be run, permission denied`);
    await refused(`the release the site runs is in the release store of ${username}, which has no home on this server`, { PATH: `${join(folder, 'no-accounts')}:${process.env.PATH}` });
    // Whoever may not use Docker could have others run what it could not do itself, and so could one
    // who could name the store. A file that is root's, as Docker's socket is, and its group's.
    if (process.getuid() !== 0 && !process.getgroups().includes(statSync('/etc/hosts').gid)) {
      await refused(`${username} may not use Docker, as an account that owns a site may, so nothing out of its release store, ${store}, is run by another`, { DOCKER_HOST: 'unix:///etc/hosts' });
      await refused(`the release store /etc is not ${username}'s, so nothing out of it is run by another`, { KONZILO_STORE: '/etc' });
    }
    await refused(`Docker is not running, since its socket, ${join(folder, 'no.sock')}, is not there: start Docker first`, { DOCKER_HOST: `unix://${join(folder, 'no.sock')}` });
    for (const elsewhere of ['tcp://127.0.0.1:2375', 'ssh://docker@example.org']) await refused(`DOCKER_HOST names no socket of this server, so whether ${username} may use Docker cannot be told, and nothing out of its release store, ${store}, is run by another`, { DOCKER_HOST: elsewhere });
    rmSync(join(store, 'releases/0.43.0'), { recursive: true });
    await refused(`${join(store, 'releases/0.43.0/ready')} is not there`);
    rmSync(record);
    await refused(`the release store ${store} does not say which release the site runs`);
  });
});

describe('run from a folder a symbolic link leads to', () => {
  test('runs all the same, as a machine whose folder of programs is a link has it', async () => {
    const linked = join(folder, 'linked-launcher');
    symlinkSync(dirname(LAUNCHER), linked);
    const silent = await silentAddress();
    const ran = spawnSync(process.execPath, [join(linked, 'main.js'), '--version'], { cwd: folder, encoding: 'utf8', env: { PATH: process.env.PATH, HOME: join(folder, 'home-linked'), KONZILO_SIGNING_PUBLIC_KEY: keyFile, KONZILO_RELEASE_ADDRESS: silent } });
    assert.equal(ran.status, 1, ran.stderr);
    assert.match(ran.stderr, /^konzilo: the release address \S+ did not answer/);
  });

  test('runs all the same through a link to the launcher itself, as a command named konzilo that leads to it', async () => {
    const command = join(folder, 'konzilo-link');
    symlinkSync(LAUNCHER, command);
    const silent = await silentAddress();
    const ran = spawnSync(process.execPath, [command, '--version'], { cwd: folder, encoding: 'utf8', env: { PATH: process.env.PATH, HOME: join(folder, 'home-linked'), KONZILO_SIGNING_PUBLIC_KEY: keyFile, KONZILO_RELEASE_ADDRESS: silent } });
    assert.equal(ran.status, 1, ran.stderr);
    assert.match(ran.stderr, /^konzilo: the release address \S+ did not answer/);
  });
});

test('hands the open file by which the install line holds the site on to the release\'s command, as the one that command knows it by', async (t) => {
  const at = site('held', { konzilo: '0.43' });
  const listed = await releaseAddress({ folder: releases, published: ['v0.43.0'] });
  t.after(() => listed.close());
  const store = join(folder, 'store-held');
  const handed = join(folder, 'handed');
  writeFileSync(handed, 'the site\'s hold\n');
  // What the release's command would be handed, as a shell the launcher runs under holds it.
  const run = (holds, redirect = '') => new Promise((done) => execFile('sh', ['-c', `exec '${process.execPath}' '${LAUNCHER}' code ${redirect}`], { cwd: at, encoding: 'utf8', env: { PATH: process.env.PATH, HOME: join(folder, 'home'), KONZILO_STORE: store, KONZILO_SIGNING_PUBLIC_KEY: keyFile, KONZILO_RELEASE_ADDRESS: listed.address, STAND_IN_READS: '3', KONZILO_HOLDS_SITE: holds } }, (error, stdout, stderr) => done({ status: error?.code ?? 0, stdout, stderr })));
  const held = await run('9', `9<'${handed}'`);
  assert.equal(held.status, 0, held.stderr);
  assert.deepEqual([JSON.parse(held.stdout).holds, JSON.parse(held.stdout).read], ['3', 'the site\'s hold\n']);
  // Named, but not open, as where a program between the two closed it, it is not handed on.
  const closed = await run('9');
  assert.equal(closed.status, 0, closed.stderr);
  assert.deepEqual([JSON.parse(closed.stdout).holds, JSON.parse(closed.stdout).read], ['9', null]);
});
