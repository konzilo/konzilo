// On a server, `konzilo import` and `konzilo restore` run at the release in use, whatever newer one
// is out (src/update/hand-over.js), and are handed to another one, taken into the release store,
// only where what they bring back needs it, before anything is changed: where a site's folder that
// holds nothing but what `konzilo new-site` made takes an archive's files of another major, or a
// later release made the archive; and where the release in use did not come up on the site. The
// releases are stand-ins a test makes and signs, at an address it serves on the loopback
// (tests/lib/launcher-releases.js), each printing what it was given; the command itself,
// bin/konzilo.js, runs as Konzilo's command runs it, with a stand-in for Docker, so that what the
// store then records for the site is the command's own.

import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { userInfo } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { runFolder } from '../scripts/run-folders.js';
import { writeArchive } from '../src/archive/index.js';
import { coreVersion } from '../src/archive/version.js';
import { listedReleases } from '../src/launcher/address.js';
import { CHANGING } from '../src/launcher/owner.js';
import { majorOf, versionOf } from '../src/launcher/pick.js';
import { coreOf, failuresOf, fetchRelease, recordFailed, recordUp, recordUse, removeUnused, siteRecord, stored } from '../src/launcher/store.js';
import { handedArgs, handOver, HandOverRefusal, newerOfMajor, releaseForFiles } from '../src/update/hand-over.js';
import { gitOf } from '../src/update/site-git.js';
import { flockIn } from './lib/flock.js';
import { makeRelease, releaseAddress, signingKey, silentAddress } from './lib/launcher-releases.js';
import { ATTESTED, imageRegistry } from './lib/signed-images.js';

let folder;
let key;
let address;
before(async () => {
  folder = realpathSync(runFolder('hand-over'));
  key = signingKey();
  const releases = join(folder, 'releases');
  for (const version of ['0.42.1', '0.42.3', '0.43.0']) makeRelease({ folder: releases, version, key });
  address = await releaseAddress({ folder: releases, published: ['v0.42.1', 'v0.42.3', 'v0.43.0'] });
});
// The addresses the cases with the real command serve.
const listings = [];
after(async () => {
  for (const one of [address, ...listings]) await one.close();
  rmSync(folder, { recursive: true, force: true });
});

// A store of the test's own, and a site's folder on a server, which runs `inUse` where it is given.
let made = 0;
const place = ({ inUse } = {}) => {
  made += 1;
  const store = join(folder, `store-${made}`);
  const site = join(folder, `server-${made}`, 'site');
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
  // One that did not come up on the site is passed over, for the newest that is not known to have.
  const said = [];
  assert.equal(await newerOfMajor({ ...given, major: '0.42', running: '0.42.0', failed: ['0.42.3'], say: (line) => said.push(line) }), '0.42.1');
  assert.deepEqual(said, ['passing over Konzilo 0.42.3, which failed on this site']);
});

test('runs the release in use where the release address does not answer, saying so', async () => {
  const { store } = place();
  const said = [];
  assert.equal(await newerOfMajor({ store, address: await silentAddress(), key: key.publicKey, server: false, major: '0.42', running: '0.42.1', say: (line) => said.push(line) }), null);
  assert.match(said.join('\n'), /^the release address http:\/\/127\.0\.0\.1:\d+\/releases did not answer: .*: running Konzilo 0\.42\.1, the release in use$/);
});

test('takes the newest release of the major an archive\'s files name, older than the one the folder ran, passing over one that did not come up on the site, the folder\'s record as it was', async () => {
  const { store, site } = place({ inUse: '0.43.0' });
  const said = [];
  const given = { store, address: address.address, key: key.publicKey, server: false, major: '0.42', say: (line) => said.push(line) };
  assert.equal(await releaseForFiles(given), '0.42.3');
  assert.ok(stored(store, '0.42.3'));
  assert.deepEqual(said, []);
  assert.equal(await releaseForFiles({ ...given, failed: ['0.42.3'] }), '0.42.1');
  assert.deepEqual(said, ['passing over Konzilo 0.42.3, which failed on this site']);
  await assert.rejects(releaseForFiles({ ...given, failed: ['0.42.1', '0.42.3'] }), (error) => error instanceof HandOverRefusal && /lists no release of 0\.42 but 0\.42\.1 and 0\.42\.3, which failed on this site, which the archive's site files name/.test(error.message));
  assert.equal(siteRecord(store, site).release, '0.43.0', 'nothing changed before the command is handed over');
});

test('refuses, the folder\'s release kept, where the release address lists no release of the archive\'s major, or does not answer', async () => {
  const { store, site } = place({ inUse: '0.43.0' });
  const given = { store, key: key.publicKey, server: false };
  await assert.rejects(releaseForFiles({ ...given, address: address.address, major: '0.41' }), (error) => error instanceof HandOverRefusal && /^the release address http:\/\/127\.0\.0\.1:\d+\/releases lists no release of 0\.41, which the archive's site files name as engines\.konzilo in package\.json, so nothing is taken$/.test(error.message));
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

// Another command's launcher cleans the store up as it starts, such as konzilo compose ps in a
// second terminal: a release older than the one in use, and one of a major no site runs, taken long
// ago, would go.
test('keeps the release a command is handed to in the store for as long as it runs, whatever another command removes meanwhile', async () => {
  const { store, site } = place({ inUse: '0.42.3' });
  const { releases } = await listedReleases({ address: address.address, store, maxAge: 0 });
  for (const version of ['0.42.1', '0.43.0']) {
    await fetchRelease({ store, release: releases.find((one) => one.version === version), key: key.publicKey });
    const ready = join(store, 'releases', version, 'ready');
    utimesSync(ready, new Date(0), new Date(0));
    let kept;
    const run = async () => {
      removeUnused(store);
      kept = stored(store, version) && existsSync(join(coreOf(store, version), 'compose'));
      return { status: 0, signal: null };
    };
    await handOver({ store, version, args: ['restore'], cwd: site, env: { PATH: process.env.PATH, KONZILO_STORE: store }, server: false, run });
    assert.equal(kept, true, version);
  }
});

test('gives the command that does an import or a restore again, over what one that did not finish left, the --replace that takes it', () => {
  assert.deepEqual(handedArgs(['restore']), ['restore', '--replace']);
  assert.deepEqual(handedArgs(['restore', '--replace', 'a1b2c3d4']), ['restore', '--replace', 'a1b2c3d4']);
  assert.deepEqual(handedArgs(['import', '--identity', 'key.txt', 'site.konzilo']), ['import', '--replace', '--identity', 'key.txt', 'site.konzilo']);
});

// The real command, bin/konzilo.js, as the release in use, `inUse`, this checkout's own version,
// runs it on a server; `failed`, its next patch, and `later`, the one after, are stand-ins the
// address may list.
const CHECKOUT = fileURLToPath(new URL('..', import.meta.url)).replace(/\/$/, '');
const inUse = coreVersion();
const patch = (by) => {
  const { major, minor, patch: at } = versionOf(inUse);
  return `${major}.${minor}.${at + by}`;
};
const [failed, later] = [patch(1), patch(2)];
const major = majorOf(inUse);
const NEWER = '99.0.1';
const SNAPSHOT = 'f'.repeat(64);

// The core's image the release in use's Compose files name, which the check of the images before a
// restore runs any of them asks for (tests/lib/signed-images.js).
let core;
before(async () => {
  const { image, close } = await imageRegistry(inUse);
  listings.push({ close });
  core = join(folder, 'core');
  for (const at of ['compose', 'scripts']) mkdirSync(join(core, at), { recursive: true });
  for (const file of ['versions.env', 'scripts/versions']) copyFileSync(join(CHECKOUT, file), join(core, file));
  writeFileSync(join(core, 'compose/compose.yaml'), `# The Compose file of Konzilo ${inUse}'s release: a stand-in.\nservices:\n  web:\n    image: ${image}\n`);
  writeFileSync(join(core, 'compose/server.yaml'), '# The server overlay: a stand-in.\nservices: {}\n');
});

// None leaves git's own upkeep running, whose files go away as a test copies the repository.
const git = (at, ...args) => {
  const done = spawnSync('git', ['-c', 'user.name=Developer', '-c', 'user.email=developer@example.org', '-c', 'maintenance.auto=false', ...args], { cwd: at, encoding: 'utf8', env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' } });
  assert.equal(done.status, 0, done.stderr);
  return done.stdout.trim();
};

// A site's folder in `at`, one commit of `message`, its package.json naming `named`.
function siteIn(at, named, message = 'Make the site acme with konzilo new-site') {
  mkdirSync(at, { recursive: true });
  git(at, 'init', '--quiet', '--initial-branch=main');
  writeFileSync(join(at, 'package.json'), `${JSON.stringify({ name: 'acme', engines: { konzilo: named } }, null, 2)}\n`);
  git(at, 'add', 'package.json');
  git(at, 'commit', '--quiet', `--message=${message}`);
}

// A whole archive of the site in the folder `at`, made of its commit, by the release in use, or
// `core`.
async function archiveOf(at, file, { core: made = inUse } = {}) {
  const work = mkdtempSync(join(folder, 'archive-'));
  const database = new DatabaseSync(join(work, 'forgejo.db'));
  database.exec('CREATE TABLE user (name TEXT, lower_name TEXT, type INTEGER, passwd TEXT, passwd_hash_algo TEXT, salt TEXT, must_change_password INTEGER); CREATE TABLE repository (owner_name TEXT, lower_name TEXT, default_branch TEXT)');
  database.close();
  git(at, 'bundle', 'create', '--quiet', join(work, 'site.bundle'), '--all');
  await writeArchive(file, {
    kind: 'whole', holds: ['site'], visitorsLeftOnServer: false, site: 'acme', core: made, forgejo: '17.0.2', hosts: ['example.org'], instruction: '# Acme\n',
    parts: [
      { path: 'site.bundle', file: join(work, 'site.bundle') },
      { path: 'forgejo/forgejo.db', file: join(work, 'forgejo.db') },
      { path: 'service/service.sqlite', bytes: Buffer.from('the service') },
      { path: 'state/instance-token', bytes: Buffer.from('token') },
    ],
  });
  return file;
}

// A server's site as place() makes one, which runs the release in use, its files naming its major,
// with an archive of it, and an address of its own that lists `listed`, stand-ins the store holds
// already, and Node from their image, so that nothing asks Docker for either; and in `bin` a
// stand-in for Docker, which says how Compose resolves the project, what cosign attests and what the
// backup holds, the archive its one snapshot, and otherwise takes what it is handed:
// { store, site, archive, listing, bin, publicKey, run(...args), runIn(env, ...args), start(env,
// ...args) }, `publicKey` the file of the key the releases and the images check against, `run` the
// command's run, { status, stdout, stderr, took }, `took` the stand-in that ran it, as it says of
// itself, or null, `runIn` the same with `env` beside its environment, and `start` its process.
async function serverSite({ listed = [failed], named = major } = {}) {
  const { store, site } = place({ inUse });
  siteIn(site, named);
  const at = join(store, '..', `address-${made}`);
  for (const version of [failed, later]) makeRelease({ folder: at, version, key });
  for (const version of ['0.1.0', NEWER]) makeRelease({ folder: at, version, key });
  const listing = await releaseAddress({ folder: at, published: [`v${failed}`, `v${later}`, 'v0.1.0', `v${NEWER}`] });
  listings.push(listing);
  const { releases } = await listedReleases({ address: listing.address, store, maxAge: 0 });
  for (const release of releases) await fetchRelease({ store, release, key: key.publicKey });
  for (const version of [failed, later, '0.1.0', NEWER]) if (!listed.includes(version)) listing.withdraw(`v${version}`);
  mkdirSync(join(store, 'node/26.15.0-444444444444'), { recursive: true });
  symlinkSync(process.execPath, join(store, 'node/26.15.0-444444444444/node'));
  const bin = flockIn(join(store, 'bin'));
  writeFileSync(join(bin, 'password'), 'instance password\n');
  writeFileSync(join(bin, 'signing.pub'), key.publicKey);
  writeFileSync(join(bin, 'config.json'), JSON.stringify({
    name: 'acme',
    services: { builder: { image: 'builder', environment: { KONZILO_SITE_ORIGIN: 'https://example.org' } }, forgejo: { image: 'forgejo:17.0.3' }, seed: { environment: { KONZILO_SITE: 'acme' } }, backup: { networks: { backup: null }, volumes: [{ type: 'volume', source: 'forgejo-data', target: '/forgejo-data' }, { type: 'volume', source: 'elsewhere', target: '/destination' }, { type: 'bind', source: '/srv', target: '/srv' }] } },
    volumes: { state: {}, 'forgejo-data': { name: 'acme_forgejo-data' }, 'service-data': {}, 'site-public': {}, elsewhere: { name: 'elsewhere', external: true } },
    networks: { default: { name: 'acme_default' }, backup: { name: 'acme_backup' } },
    secrets: { 'instance-password': { file: join(bin, 'password') } },
  }));
  const archive = await archiveOf(site, join(bin, 'site.konzilo'));
  const says = {
    ' config ': 'config.json',
    ' volume ls ': 'volumes',
    ' network ls ': 'networks',
    ' version ': 'version',
    ' ps --services ': 'running',
    ' verify-attestation ': 'attested',
    ' /konzilo/bin/konzilo-trial.js claim ': 'claimed',
    ' /konzilo/bin/konzilo-backup.js snapshots ': 'snapshots',
    ' /konzilo/bin/konzilo-backup.js purges ': 'purges',
    ' /konzilo/bin/konzilo-backup.js dump ': 'site.konzilo',
  };
  writeFileSync(join(bin, 'attested'), ATTESTED);
  writeFileSync(join(bin, 'volumes'), '');
  writeFileSync(join(bin, 'running'), '');
  writeFileSync(join(bin, 'networks'), 'bridge\nacme_backup\n');
  writeFileSync(join(bin, 'version'), '29.1.0\n');
  // Nothing holds the site's builds.
  writeFileSync(join(bin, 'claimed'), `${JSON.stringify({ taken: true })}\n`);
  writeFileSync(join(bin, 'snapshots'), JSON.stringify({ destination: 'sftp:backup@example.net:/site', snapshots: [{ id: SNAPSHOT, short: SNAPSHOT.slice(0, 8), time: '2026-12-17T03:00:01Z' }] }));
  writeFileSync(join(bin, 'purges'), JSON.stringify({ purges: [] }));
  // The project is named after the site, as the folder's .env has it, acme where it has none.
  // While the file `wait` is there, it answers nothing, so that the command that asked runs on; and
  // while `fails` is, it fails what holds the words there. The backup's program makes the project's
  // volumes as it first runs, those `makes` holds.
  const [volumes, makes] = [join(bin, 'volumes'), join(bin, 'makes')];
  writeFileSync(makes, '');
  writeFileSync(join(bin, 'docker'), ['#!/bin/sh', `case " $* " in *" run "*konzilo-backup.js*) [ -n "$COMPOSE_PROJECT_NAME" ] || [ -s '${volumes}' ] || cat '${makes}' >'${volumes}' ;; *" volume rm "*) grep -vx "$3" '${volumes}' >'${volumes}.new'; mv '${volumes}.new' '${volumes}' ;; esac`, `printf '%s\\n' "$*" >>'${join(bin, 'log')}'`, `[ ! -e '${join(bin, 'wait')}' ] || touch '${join(bin, 'asked')}'`, `while [ -e '${join(bin, 'wait')}' ]; do sleep 0.05; done`, `[ ! -e '${join(bin, 'fails')}' ] || case " $* " in *"$(cat '${join(bin, 'fails')}')"*) cat >/dev/null; echo 'no space left on device' >&2; exit 1 ;; esac`, 'case " $* " in', ...Object.entries(says).map(([asked, file]) => `  *"${asked}"*) ${file === 'config.json' ? `name=$(sed -n 's/^KONZILO_SITE=//p' .env 2>/dev/null); sed "s/acme/\${name:-acme}/g"` : 'cat'} '${join(bin, file)}' ;;`), '  *) cat >/dev/null ;;', 'esac', ''].join('\n'));
  chmodSync(join(bin, 'docker'), 0o755);
  const start = ({ cwd = site, ...env }, ...args) => spawn(process.execPath, [join(CHECKOUT, 'bin/konzilo.js'), ...args], { cwd, env: {
    PATH: `${bin}:${process.env.PATH}`, HOME: bin, GIT_CONFIG_NOSYSTEM: '1', KONZILO_ON_SERVER: '1', KONZILO_STORE: store, KONZILO_RELEASE: inUse, KONZILO_CORE: core, KONZILO_RELEASE_ADDRESS: listing.address, KONZILO_SIGNING_PUBLIC_KEY: join(bin, 'signing.pub'),
    ...env,
  } });
  const runIn = (env, ...args) => new Promise((done, fail) => {
    const child = start(env, ...args);
    const said = { stdout: '', stderr: '' };
    for (const stream of ['stdout', 'stderr']) child[stream].on('data', (chunk) => (said[stream] += chunk));
    child.on('error', fail);
    child.on('close', (status) => {
      const took = said.stdout.startsWith('{') ? JSON.parse(said.stdout) : null;
      done({ status, ...said, took });
    });
    child.stdin.end();
  });
  return { store, site, archive, listing, bin, publicKey: join(bin, 'signing.pub'), start, runIn, run: (...args) => runIn({}, ...args) };
}

const until = async (there) => {
  while (!there()) await new Promise((go) => setTimeout(go, 10));
};

test('refuses each command that changes the site while another runs, changing nothing, and holds up none that reads it', async () => {
  const { site, archive, publicKey, bin, run, runIn } = await serverSite({ listed: [] });
  mkdirSync(join(site, 'src'));
  const commands = { start: ['--key', publicKey], update: ['--key', publicKey], import: ['--replace', archive], restore: ['--key', publicKey, '--replace'], eject: [] };
  assert.deepEqual(Object.keys(commands).sort(), [...CHANGING].sort(), 'each command that changes a server\'s site');
  const head = git(site, 'rev-parse', 'HEAD');
  for (const [first, args] of Object.entries(commands)) {
    if (first === 'eject') continue;
    writeFileSync(join(bin, 'wait'), '');
    const running = run(first, ...args);
    // Asked of Docker, so that it holds the site.
    await until(() => existsSync(join(bin, 'asked')));
    const since = readFileSync(join(site, '..', 'site-hold'), 'utf8').split('\n')[1];
    const seconds = await Promise.all(Object.entries(commands).map(async ([second, given]) => [second, await run(second, ...given)]));
    for (const [second, refused] of seconds) {
      assert.equal(refused.status, 1, refused.stderr);
      assert.equal(refused.stderr, `konzilo: konzilo ${first}, begun at ${since}, still runs on this site, so konzilo ${second} changes nothing meanwhile: run it again once that has ended\n`);
    }
    // As Konzilo's command runs it from a folder below the site's.
    const below = await runIn({ cwd: join(site, 'src'), KONZILO_SITE_DIR: site }, 'eject');
    assert.match(below.stderr, new RegExp(`^konzilo: konzilo ${first}, begun at .* still runs on this site, so konzilo eject changes nothing meanwhile`));
    // One that only reads waits for Docker alone, and is refused by nothing.
    const reading = run('restore', '--list', '--key', publicKey);
    rmSync(join(bin, 'asked'));
    await until(() => existsSync(join(bin, 'asked')));
    rmSync(join(bin, 'wait'));
    const read = await reading;
    assert.equal(read.status, 0, read.stderr);
    assert.match(read.stdout, /^ffffffff {2}/);
    await running;
    rmSync(join(bin, 'asked'));
    assert.equal(git(site, 'rev-parse', 'HEAD'), head);
  }
});

// Root's release store, for one, knows nothing of the site: neither the release it runs nor the one
// before it.
test('refuses each command that changes the site by another account than the one that owns its folder, changing nothing, and gives the whole command to run', async () => {
  const { site, archive, bin, runIn } = await serverSite({ listed: [] });
  const commands = [['start', '--replace'], ['update', '--release-only'], ['import', '--replace', archive], ['restore', '--replace'], ['eject']];
  assert.deepEqual(commands.map(([command]) => command).sort(), [...CHANGING].sort(), 'each command that changes a server\'s site');
  const head = git(site, 'rev-parse', 'HEAD');
  for (const args of commands) {
    const refused = await runIn({ NODE_OPTIONS: '--import=data:text/javascript,process.getuid=()=>4242' }, ...args);
    assert.equal(refused.status, 1, refused.stderr);
    assert.equal(refused.stderr, `konzilo: konzilo ${args[0]} runs as the account that owns the site's folder, ${userInfo().username}, so nothing is changed: run it so:\n  sudo -u ${userInfo().username} -i sh -c 'cd ${site} && konzilo ${args.join(' ')}'\n`);
  }
  // An address that holds a password is given without it, as the update takes one, however it is written.
  for (const given of [['--repository', 'https://git.example.org/site.git'], ['--repository=ssh://git@git.example.org/site.git']]) {
    const refused = await runIn({ NODE_OPTIONS: '--import=data:text/javascript,process.getuid=()=>4242' }, 'update', ...given.map((one) => one.replace('//git.', '//anna:hemligt@git.').replace('//git@', '//git:hemligt@')));
    assert.equal(refused.status, 1, refused.stderr);
    assert.ok(refused.stderr.endsWith(`&& konzilo update ${given.join(' ')}'\n`), refused.stderr);
    assert.doesNotMatch(refused.stderr, /hemligt|anna/);
  }
  assert.equal(existsSync(join(bin, 'log')), false, 'Docker was asked nothing');
  assert.equal(existsSync(join(site, '..', 'site-hold')), false);
  assert.deepEqual([git(site, 'rev-parse', 'HEAD'), git(site, 'status', '--porcelain')], [head, '?? server.env']);
});

test('lists a site\'s backups under whatever name each was made, which it gives where that is not the folder\'s own', async () => {
  const { bin, publicKey, run } = await serverSite({ listed: [] });
  const one = (site, digit) => ({ id: digit.repeat(64), short: digit.repeat(8), time: '2026-12-17T03:00:01Z', site });
  const list = async (...snapshots) => {
    writeFileSync(join(bin, 'snapshots'), JSON.stringify({ destination: 'sftp:backup@example.net:/site', snapshots }));
    const done = await run('restore', '--list', '--key', publicKey);
    assert.equal(done.status, 0, done.stderr);
    return [done.stdout, done.stderr.trim().split('\n').at(-1)];
  };
  assert.deepEqual(await list(one('acme', 'a')), ['aaaaaaaa  2026-12-17T03:00:01Z\n', 'konzilo: destination 1, sftp:backup@example.net:/site, holds one snapshot, oldest first, each by its ID and when it was taken']);
  assert.deepEqual(await list(one('quay', 'a'), one('acme', 'b')), ['aaaaaaaa  2026-12-17T03:00:01Z  quay\nbbbbbbbb  2026-12-17T03:00:01Z\n', 'konzilo: destination 1, sftp:backup@example.net:/site, holds 2 snapshots, oldest first, each by its ID and when it was taken, and its site where that is another than acme']);
});

// Konzilo's command runs it by the owner's store then (src/launcher/owners-release.js).
test('lists a site\'s backups for another account that can read what it needs, and says what it cannot, changing nothing', async () => {
  const { store, site, bin, publicKey, runIn } = await serverSite({ listed: [] });
  const list = () => runIn({ NODE_OPTIONS: '--import=data:text/javascript,process.getuid=()=>4242' }, 'restore', '--list', '--key', publicKey);
  const asked = () => readFileSync(join(bin, 'log'), 'utf8');
  const refused = async (why) => {
    const done = await list();
    assert.equal(done.status, 1, done.stderr);
    assert.equal(done.stderr, `konzilo: konzilo restore --list cannot list the site's backups as this account: ${why}. Nothing is changed. Run it as the account that owns the site's folder, ${userInfo().username}:\n  sudo -u ${userInfo().username} -i sh -c 'cd ${site} && konzilo restore --list --key ${publicKey}'\n`);
  };
  // The backup's program runs in a container of its own, for which Compose would make what is not there.
  await refused('it would make acme_forgejo-data, which the site\'s Compose project does not have yet');
  writeFileSync(join(bin, 'networks'), 'bridge\n');
  await refused('it would make acme_forgejo-data and acme_backup, which the site\'s Compose project does not have yet');
  assert.doesNotMatch(asked(), / run /);
  writeFileSync(join(bin, 'networks'), 'acme_backup\n');
  writeFileSync(join(bin, 'volumes'), 'acme_forgejo-data\n');
  const recorded = siteRecord(store, site);
  const listed = await list();
  assert.equal(listed.status, 0, listed.stderr);
  assert.match(listed.stdout, /^ffffffff {2}/);
  assert.deepEqual(siteRecord(store, site), recorded);
  assert.equal(existsSync(join(site, '..', 'site-hold')), false);
  if (process.getuid() !== 0) {
    chmodSync(join(site, 'server.env'), 0);
    await refused(`${join(site, 'server.env')} cannot be read, permission denied`);
    chmodSync(join(site, 'server.env'), 0o600);
  }
  writeFileSync(join(bin, 'fails'), ' version ');
  await refused('Docker cannot be asked, no space left on device');
  // Such as over a Compose file that server.env names and this account may not read.
  writeFileSync(join(bin, 'fails'), ' config ');
  await refused('the site\'s Compose project cannot be read, no space left on device');
});

// What the store records of a site brought back at the release `release`, by `by`, from what the
// release `core` made, `more` of it besides, and `again` the arguments that bring it back again.
const broughtAt = (site, release, { by, core: made = inUse, again, ...more }) => ({ folder: site, release, before: null, ...more, brought: { by, core: made, again } });

// The record of a release that did not come up, of which nothing more is known than when, which is
// the record's own.
const failedAt = (store, site, version) => ({ version, files: null, by: 'start', why: null, at: failuresOf(store, site)[0]?.at });

test('stays at the release in use as it brings a site back, whatever later releases are out, and records what it brought it from', async () => {
  const { store, site, archive, publicKey, run } = await serverSite({ listed: [failed, later] });
  recordUp(store, site);
  const imported = await run('import', '--replace', archive);
  assert.equal(imported.took, null, 'no other release ran it');
  assert.equal(imported.status, 0, imported.stderr);
  assert.match(imported.stderr, /^konzilo: reading .*\nkonzilo: stopping |^konzilo: reading /m);
  assert.doesNotMatch(imported.stderr, new RegExp(`Konzilo (${failed}|${later})`));
  assert.deepEqual(siteRecord(store, site), broughtAt(site, inUse, { by: 'import', again: ['import', '--replace', archive] }));
  const restored = await run('restore', '--key', publicKey, '--replace');
  assert.equal(restored.took, null, restored.stderr);
  assert.equal(restored.status, 0, restored.stderr);
  assert.doesNotMatch(restored.stderr, new RegExp(`Konzilo (${failed}|${later})`));
  assert.deepEqual(siteRecord(store, site), broughtAt(site, inUse, { by: 'restore', again: ['restore', '--replace', '--key', publicKey, SNAPSHOT.slice(0, 8)] }));
});

// An import that broke, or was killed, once it had begun to replace the site's data leaves a site
// that holds neither what it held nor the archive's whole.
test('starts no site an import left half replaced, naming the import to run again, which lets it start once it has finished', async () => {
  const { site, archive, bin, publicKey, run } = await serverSite({ listed: [] });
  const mark = join(site, '..', 'restore-unfinished');
  writeFileSync(join(bin, 'fails'), 'service-data:/service-data');
  const broke = await run('import', '--replace', archive);
  assert.equal(broke.status, 1, broke.stderr);
  const again = `  konzilo import --replace ${archive}\n  konzilo start\n`;
  assert.ok(broke.stderr.endsWith(`konzilo: the import broke while putting the service's data back: Putting the service's data back failed (1): no space left on device. The site holds neither what it held nor the archive's site whole, so it is not to be started. Once that is put right, run:\n${again}`), broke.stderr);
  assert.equal(existsSync(mark), true);
  for (const command of ['start', 'update']) {
    const refused = await run(command, '--key', publicKey);
    assert.equal(refused.status, 1, refused.stderr);
    assert.equal(refused.stderr, `konzilo: an import begun on this server did not finish, so ${command === 'start' ? 'the site is not started' : 'nothing is updated'}, since the site holds neither what it held nor the archive's site whole. To import it again, over what that one left, run:\n${again}Where the site was brought back otherwise since, such as by hand, remove ${join(site, '..', 'restore-unfinished')}\n`);
  }
  rmSync(join(bin, 'fails'));
  const whole = await run('import', '--replace', archive);
  assert.equal(whole.status, 0, whole.stderr);
  assert.equal(existsSync(mark), false);
  // One refused before it changed anything leaves no mark.
  assert.equal((await run('import', archive.replace('site.konzilo', 'none.konzilo'))).status !== 0, true);
  assert.equal(existsSync(mark), false);
});

test('says at an import\'s end, and where one breaks, how to start the site: on a server, and on a computer, whose site\'s folder holds no Compose file', async () => {
  for (const [server, start] of [[true, 'konzilo start'], [false, 'konzilo up']]) {
    const { site, archive, bin, runIn } = await serverSite({ listed: [] });
    if (!server) renameSync(join(site, 'server.env'), join(site, '.env'));
    const brings = () => runIn(server ? {} : { KONZILO_ON_SERVER: '' }, 'import', '--replace', archive);
    writeFileSync(join(bin, 'fails'), 'service-data:/service-data');
    const broke = await brings();
    assert.equal(broke.status, 1, broke.stderr);
    assert.ok(broke.stderr.endsWith(`Once that is put right, run:\n  konzilo import --replace ${archive}\n  ${start}\n`), broke.stderr);
    rmSync(join(bin, 'fails'));
    const whole = await brings();
    assert.equal(whole.status, 0, whole.stderr);
    assert.match(whole.stderr, new RegExp(`^konzilo: imported the site acme, .*\\. Start it with: ${start}$`, 'm'));
  }
});

test('names a restore that did not finish as it was asked, its destination and its snapshot with it', async () => {
  const { bin, publicKey, run } = await serverSite({ listed: [] });
  writeFileSync(join(bin, 'fails'), 'service-data:/service-data');
  const broke = await run('restore', '--key', publicKey, '--destination', '2', SNAPSHOT.slice(0, 8));
  assert.notEqual(broke.status, 0);
  rmSync(join(bin, 'fails'));
  const refused = await run('start', '--key', publicKey);
  assert.equal(refused.status, 1);
  assert.ok(refused.stderr.includes(`\n  konzilo restore --replace --destination 2 --key ${publicKey} ${SNAPSHOT.slice(0, 8)}\n  konzilo start\n`), refused.stderr);
});

// The release that is to run what was brought back is the store's to say, so an import or a restore
// whose release is on no record has not finished, though the data is in.
test('starts no site whose release an import or a restore could not record, naming the command to run again', async () => {
  if (process.getuid() === 0) return;
  const { store, site, archive, publicKey, run } = await serverSite({ listed: [] });
  const mark = join(site, '..', 'restore-unfinished');
  for (const args of [['import', '--replace', archive], ['restore', '--key', publicKey, '--replace']]) {
    chmodSync(join(store, 'sites'), 0o555);
    try {
      const { status, stderr } = await run(...args);
      assert.notEqual(status, 0);
      assert.match(stderr, /EACCES/);
    } finally {
      chmodSync(join(store, 'sites'), 0o755);
    }
    assert.equal(existsSync(mark), true, args[0]);
    assert.match((await run('start', '--key', publicKey)).stderr, new RegExp(`^konzilo: an? ${args[0]} begun on this server did not finish, so the site is not started`));
    const whole = await run(...args);
    assert.equal(whole.status, 0, whole.stderr);
    assert.equal(existsSync(mark), false);
    assert.equal(siteRecord(store, site).brought.by, args[0]);
  }
});

test('says that it builds the core\'s image as it brings a site back only where the Compose files build one, as a release\'s do not', async () => {
  const { archive, bin, run } = await serverSite({ listed: [] });
  const asked = () => readFileSync(join(bin, 'log'), 'utf8').split('\n').filter((line) => / build /.test(` ${line} `));
  const released = await run('import', '--replace', archive);
  assert.equal(released.status, 0, released.stderr);
  assert.doesNotMatch(released.stderr, /building/);
  assert.deepEqual(asked(), []);
  const config = JSON.parse(readFileSync(join(bin, 'config.json'), 'utf8'));
  config.services.seed.build = { context: '/checkout', dockerfile: 'compose/builder/Dockerfile' };
  writeFileSync(join(bin, 'config.json'), JSON.stringify(config));
  const checkout = await run('import', '--replace', archive);
  assert.equal(checkout.status, 0, checkout.stderr);
  assert.match(checkout.stderr, /^konzilo: building the core's image$/m);
  assert.equal(asked().length, 1);
  assert.match(asked()[0], /build seed$/);
});

test('takes the first release that reads it where what it brings back was made by a later one than the release in use, saying which and why, nothing changed before', async () => {
  const { store, site, bin, listing, publicKey, run } = await serverSite({ listed: [failed, later, NEWER] });
  rmSync(join(bin, 'site.konzilo'));
  const needing = await archiveOf(site, join(bin, 'site.konzilo'), { core: failed });
  const why = `the archive was made by Konzilo ${failed}, whose data Konzilo ${inUse}, the release in use, cannot read`;
  // A person gave the restore a backup.
  const backup = why.replace('archive', 'backup');
  const imported = await run('import', '--replace', needing);
  assert.equal(imported.took?.version, failed, imported.stderr);
  assert.deepEqual(imported.took.args, ['import', '--replace', needing]);
  assert.match(imported.stderr, new RegExp(`^konzilo: ${why}: Konzilo ${failed} takes the import from here$`, 'm'));
  assert.deepEqual(siteRecord(store, site), { folder: site, release: inUse, before: null }, 'as it was, until the release it is handed to has brought it back');
  const restored = await run('restore', '--key', publicKey, '--replace');
  assert.equal(restored.took?.version, failed, restored.stderr);
  assert.match(restored.stderr, new RegExp(`^konzilo: ${backup}: Konzilo ${failed} takes the restore from here$`, 'm'));
  // One that did not come up on the site is passed over, for the next that reads it.
  recordFailed(store, site, failed);
  const passing = await run('import', '--replace', needing);
  assert.equal(passing.took?.version, later, passing.stderr);
  assert.match(passing.stderr, new RegExp(`^konzilo: passing over Konzilo ${failed}, which failed on this site$`, 'm'));
  // With none that reads it, it refuses, and says what there is to do.
  listing.withdraw(`v${later}`);
  const none = await run('import', '--replace', needing);
  assert.equal(none.status, 1);
  assert.equal(none.took, null);
  assert.match(none.stderr, new RegExp(`^konzilo: ${why}, and the release address http:\\S+ lists no release of ${major} from Konzilo ${failed} on but ${failed}, which failed on this site, so nothing is changed: bring back an archive an earlier release made, or run it again once a later release is out$`, 'm'));
  // One of a later major waits for the site's files to name it, where they stay as they are.
  writeFileSync(join(bin, 'running'), 'forgejo\nweb\n');
  git(site, 'commit', '--quiet', '--allow-empty', '--message=The developer\'s own');
  const own = git(site, 'rev-parse', 'HEAD');
  const other = await run('import', '--replace', await archiveOf(site, join(bin, 'other.konzilo'), { core: '99.0.0' }));
  assert.equal(other.status, 1);
  assert.ok(other.stderr.endsWith(`konzilo: the archive was made by Konzilo 99.0.0, whose data Konzilo ${inUse}, the release in use, cannot read, and the site's files name ${major}, another major than that of Konzilo 99.0.0, 99, so nothing is changed. To take the site to 99 first, run:\n  konzilo update --major 99\n  konzilo import --replace ${join(bin, 'other.konzilo')}\n`), other.stderr);
  // A site with a developer has its major named by them.
  git(site, 'remote', 'add', 'origin', 'https://git.example.org/site.git');
  assert.ok((await run('import', '--replace', join(bin, 'other.konzilo'))).stderr.endsWith('so nothing is changed. Once the site\'s developer has named 99 in its repository, as engines.konzilo in package.json, run:\n  konzilo update\n  konzilo import --replace ' + join(bin, 'other.konzilo') + '\n'));
  assert.equal(git(site, 'rev-parse', 'HEAD'), own);
  assert.equal(siteRecord(store, site).release, inUse);
});

// Handed on, it is told what the person told it, so that the release that takes it asks of the data
// under the archive's name too.
test('refuses a later release\'s archive on a site that holds data, where it is not told to replace it, as it refuses any', async () => {
  const { site, bin, run } = await serverSite({ listed: [failed] });
  const needing = await archiveOf(site, join(bin, 'later.konzilo'), { core: failed });
  writeFileSync(join(bin, 'volumes'), 'acme_forgejo-data\nacme_service-data\n');
  const refused = await run('import', needing);
  assert.equal(refused.took, null, refused.stderr);
  assert.equal(refused.status, 1, refused.stderr);
  assert.match(refused.stderr, /this site's Compose project, acme, holds data already, in acme_forgejo-data, acme_service-data\. Give --replace/);
  assert.equal((await run('import', '--replace', needing)).took?.version, failed);
});

test('takes the release of the major a later release\'s archive was made of, on a server\'s site new-site alone has made, whose files it is to take', async () => {
  const { site, run } = await serverSite({ listed: [later, NEWER] });
  const at = join(folder, `other-${(made += 1)}`);
  siteIn(at, '99', 'The developer\'s own');
  const { took, stderr } = await run('import', await archiveOf(at, join(folder, `other-${made}.konzilo`), { core: '99.0.0' }));
  assert.equal(took?.version, NEWER, stderr);
  assert.deepEqual([took.args[0], took.args.includes('--replace')], ['import', false]);
  assert.equal(took.cwd, site);
});

// Both keep the archive out, and a person who met them one at a time would put one right only to be
// refused over the other.
test('says of a later major\'s archive that files changed by hand stand in its way too, with the way on, on a site whose files it would take but for them', async () => {
  const { site, run, runIn } = await serverSite({ listed: [later, NEWER] });
  const at = join(folder, `other-${(made += 1)}`);
  siteIn(at, '99', 'The developer\'s own');
  const archive = await archiveOf(at, join(folder, `other-${made}.konzilo`), { core: '99.0.0' });
  writeFileSync(join(site, 'package.json'), `${JSON.stringify({ name: 'acme', engines: { konzilo: major }, private: true })}\n`);
  const refused = await run('import', archive);
  assert.equal(refused.status, 1, refused.stderr);
  assert.equal(refused.took, null);
  assert.ok(refused.stderr.endsWith([
    `konzilo: the archive was made by Konzilo 99.0.0, whose data Konzilo ${inUse}, the release in use, cannot read, and the site's files name ${major}, another major than that of Konzilo 99.0.0, 99, so nothing is changed. The archive's own files would take the place of this folder's, which konzilo new-site made, but these have been changed by hand since: package.json. To set those changes aside, and have the archive's files taken, run:`,
    '  git stash',
    `  konzilo import ${archive}`,
    'The changes come back by git stash pop',
    '',
  ].join('\n')), refused.stderr);
  // Each command, as it stands, is all it takes.
  git(site, 'stash');
  assert.equal((await run('import', archive)).took?.version, NEWER);
  git(site, 'stash', 'pop');
  assert.equal(git(site, 'diff', '--name-only'), 'package.json');
});

test('says of a later major\'s archive that the update it is to take first refuses files changed by hand, on a site whose folder holds work of its own', async () => {
  const { site, bin, run } = await serverSite({ listed: [later, NEWER] });
  writeFileSync(join(bin, 'running'), 'forgejo\nweb\n');
  git(site, 'commit', '--quiet', '--allow-empty', '--message=The developer\'s own');
  const archive = await archiveOf(site, join(bin, 'other.konzilo'), { core: '99.0.0' });
  writeFileSync(join(site, 'package.json'), `${JSON.stringify({ name: 'acme', engines: { konzilo: major }, private: true })}\n`);
  const first = `the archive was made by Konzilo 99.0.0, whose data Konzilo ${inUse}, the release in use, cannot read, and the site's files name ${major}, another major than that of Konzilo 99.0.0, 99, so nothing is changed. These files have been changed by hand too, in no commit, which an update refuses: package.json. `;
  const refused = async (way, update) => {
    const done = await run('import', '--replace', archive);
    assert.equal(done.status, 1, done.stderr);
    assert.ok(done.stderr.endsWith([`konzilo: ${first}${way}`, '  git stash', `  ${update}`, `  konzilo import --replace ${archive}`, 'The changes come back by git stash pop', ''].join('\n')), done.stderr);
  };
  await refused('To set those changes aside, and take the site to 99 first, run:', 'konzilo update --major 99');
  // The update, asked with them there, refuses as it says, and does not once they are set aside.
  assert.match((await run('update', '--major', '99', '--key', join(bin, 'signing.pub'))).stderr, /the site's folder has changes Git tracks and no commit holds/);
  writeFileSync(join(site, 'astro.config.mjs'), 'export default {};\n');
  await refused('Once the site\'s developer has named 99, as engines.konzilo in package.json, in a commit, run this, which sets those changes aside:', 'konzilo update');
  git(site, 'remote', 'add', 'origin', 'https://git.example.org/site.git');
  await refused('Once the site\'s developer has named 99 in its repository, as engines.konzilo in package.json, run this, which sets those changes aside:', 'konzilo update');
});

// As a copy of the site's files without its repository.
test('refuses a later major\'s archive in a folder that is no repository as in any that holds work of its own', async () => {
  const { site, bin, run } = await serverSite({ listed: [later, NEWER] });
  writeFileSync(join(bin, 'running'), 'forgejo\nweb\n');
  const archive = await archiveOf(site, join(bin, 'other.konzilo'), { core: '99.0.0' });
  renameSync(join(site, '.git'), join(bin, 'site.git'));
  const refused = await run('import', '--replace', archive);
  assert.equal(refused.status, 1);
  assert.match(refused.stderr, /so nothing is changed\. To take the site to 99 first, run:\n {2}konzilo update --major 99\n {2}konzilo import --replace \S+\n$/);
});

// The commands a refusal gives below its words, each on a line of its own, and what types them as a
// person does in the site's folder `site`, Konzilo's by `runIn`, as serverSite() gives it: the last
// command's run, by `env` where it is given, and each before it well ended.
const commandsOf = (said) => said.split('\n').filter((line) => line.startsWith('  ')).map((line) => line.trim());
async function type(commands, { site, runIn }, env = {}) {
  let last;
  let cwd = site;
  for (const [index, command] of commands.entries()) {
    if (command.startsWith('cd ')) {
      cwd = resolve(cwd, command.slice('cd '.length));
      continue;
    }
    if (command.startsWith('konzilo ')) last = await runIn({ cwd, ...(index === commands.length - 1 ? env : {}) }, ...command.split(' ').slice(1));
    else last = spawnSync('sh', ['-c', command], { cwd, encoding: 'utf8', env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1', GIT_AUTHOR_NAME: 'konzilo', GIT_AUTHOR_EMAIL: 'konzilo@server', GIT_COMMITTER_NAME: 'konzilo', GIT_COMMITTER_EMAIL: 'konzilo@server' } });
    if (index < commands.length - 1) assert.equal(last.status, 0, `${command}: ${last.stderr}`);
  }
  return last;
}

// A launcher of an earlier release, which the install line alone renews, takes the newest release out
// into the store of whoever runs it.
test('runs no command for another account by a release out of that account\'s own store, and gives the whole command to run', { skip: process.getuid() === 0 && 'the root folder stands for a store that is another\'s' }, async () => {
  const { site, bin, runIn } = await serverSite({ listed: [] });
  const another = { NODE_OPTIONS: '--import=data:text/javascript,process.getuid=()=>4242', KONZILO_STORE: '/' };
  for (const args of [['compose', 'ps'], ['code', 'anna'], ['export', '--whole', '--unlocked'], ['first-password', 'anna'], ['down']]) {
    const refused = await runIn(another, ...args);
    assert.equal(refused.status, 1, refused.stderr);
    assert.equal(refused.stderr, `konzilo: konzilo ${args[0]} cannot run as this account: it runs a release out of /, which does not know the release the site runs. Nothing is changed. Run it as the account that owns the site's folder, ${userInfo().username}:\n  sudo -u ${userInfo().username} -i sh -c 'cd ${site} && konzilo ${args.join(' ')}'\n`);
  }
  assert.equal(existsSync(join(bin, 'log')), false, 'Docker was asked nothing');
  // How a command is run it says to anyone, and it runs for the site's own account whatever the store.
  assert.equal((await runIn(another, 'compose', '--help')).status, 0);
  assert.doesNotMatch((await runIn({ KONZILO_STORE: '/' }, 'compose', 'ps')).stderr, /cannot run as this account/);
});

// An update takes a backup of the site it finds, here one of nothing, which the next restore would
// take for the site's newest, so no command starts one: the release of the backup's major takes the
// restore once the site's files name it.
test('refuses a later major\'s backup or archive on a server that holds nothing yet with commands that bring that one back as they are typed, and start no site first', async () => {
  const { site, bin, publicKey, run, runIn } = await serverSite({ listed: [later, NEWER] });
  const at = join(folder, `other-${(made += 1)}`);
  siteIn(at, '99', 'The developer\'s own');
  rmSync(join(bin, 'site.konzilo'));
  const archive = await archiveOf(at, join(bin, 'site.konzilo'), { core: '99.0.0' });
  writeFileSync(join(bin, 'makes'), 'acme_forgejo-data\n');
  // The server is as it was, so that the command after the refusal is not refused for it.
  const refused = async (words, ...args) => {
    const done = await run(...args);
    assert.equal(done.status, 1, done.stderr);
    assert.equal(done.took, null);
    assert.match(done.stderr, words);
    assert.equal(readFileSync(join(bin, 'volumes'), 'utf8'), '', 'the volumes the backup\'s program made');
    assert.equal(existsSync(join(site, '..', 'restore-unfinished')), false);
    return commandsOf(done.stderr);
  };
  const [short, restore] = [SNAPSHOT.slice(0, 8), ['restore', '--key', publicKey]];
  const restoring = `konzilo restore --key ${publicKey} ${short}`;
  // The refused command again, taken by the release of the major the files name, `took` its arguments.
  const takes = async (commands, took) => {
    const done = await type(commands, { site, runIn });
    assert.equal(done.took?.version, NEWER, done.stderr);
    assert.deepEqual(done.took.args, took);
    rmSync(join(site, '..', 'restore-unfinished'), { force: true });
    writeFileSync(join(bin, 'volumes'), '');
  };
  const change = () => writeFileSync(join(site, 'package.json'), `${JSON.stringify({ name: 'acme', engines: { konzilo: major }, private: true }, null, 2)}\n`);

  // Files the backup's are to replace, but for what was changed by hand.
  change();
  const aside = await refused(/have been changed by hand since: package\.json/, ...restore);
  assert.deepEqual(aside, ['git stash', restoring]);
  await takes(aside, ['restore', '--key', publicKey, short]);

  // A site with no developer, on the built-in templates, whose folder holds commits of its own.
  git(site, 'stash', 'drop', '--quiet');
  git(site, 'commit', '--quiet', '--allow-empty', '--message=The owner\'s own');
  const own = git(site, 'rev-parse', 'HEAD');
  const naming = [`git merge --quiet --ff-only ${gitOf(site).writeMajor('99')}`];
  const owners = /, 99, so nothing is changed\. To name 99 in the site's files, as engines\.konzilo in package\.json, so that the newest release of 99 takes the (?:restore|import), run:\n/;
  const importing = await refused(owners, 'import', archive);
  assert.deepEqual(importing, [...naming, `konzilo import ${archive}`]);
  await takes(importing, ['import', archive]);
  assert.equal(git(site, 'status', '--porcelain', '--untracked-files=no'), '');
  assert.equal(git(site, 'show', 'HEAD:package.json'), JSON.stringify({ name: 'acme', engines: { konzilo: '99' } }, null, 2));
  git(site, 'reset', '--hard', '--quiet', own);
  const owner = await refused(owners, ...restore);
  assert.deepEqual(owner, [...naming, restoring]);
  await takes(owner, ['restore', '--key', publicKey, short]);
  git(site, 'reset', '--hard', '--quiet', own);
  change();
  const changed = await refused(/ These files have been changed by hand too, in no commit: package\.json\. To set those changes aside, and name 99 in the site's files, as engines\.konzilo in package\.json, so that the newest release of 99 takes the restore, run:\n/, ...restore);
  assert.deepEqual(changed, ['git stash', ...naming, restoring]);
  await takes(changed, ['restore', '--key', publicKey, short]);
  git(site, 'stash', 'drop', '--quiet');

  // A site with templates of its own, whose developer names it, here or in its repository.
  git(site, 'reset', '--hard', '--quiet', own);
  writeFileSync(join(site, 'astro.config.mjs'), 'export default {};\n');
  git(site, 'add', 'astro.config.mjs');
  git(site, 'commit', '--quiet', '--message=Templates of its own');
  assert.deepEqual(await refused(/Once the site's developer has named 99, as engines\.konzilo in package\.json, in a commit, run:/, ...restore), [restoring]);
  const repository = join(folder, `repository-${made}.git`);
  git(folder, 'clone', '--quiet', '--bare', site, repository);
  git(site, 'remote', 'add', 'origin', repository);
  git(site, 'fetch', '--quiet');
  git(site, 'branch', '--quiet', '--set-upstream-to=origin/main');
  const pulling = await refused(/Once the site's developer has named 99 in its repository, as engines\.konzilo in package\.json, run:/, ...restore);
  assert.deepEqual(pulling, ['git pull --ff-only', restoring]);
  const developer = join(folder, `developer-${made}`);
  git(folder, 'clone', '--quiet', repository, developer);
  writeFileSync(join(developer, 'package.json'), `${JSON.stringify({ name: 'acme', engines: { konzilo: '99' } }, null, 2)}\n`);
  git(developer, 'commit', '--quiet', '--all', '--message=Name Konzilo 99');
  git(developer, 'push', '--quiet');
  await takes(pulling, ['restore', '--key', publicKey, short]);
  assert.equal(git(site, 'rev-parse', 'HEAD'), git(developer, 'rev-parse', 'HEAD'));
});

// The server that was lost, whose site has no repository, and the folder on the new one, put there
// from a copy made before `konzilo update --major 99`, whose commit the backup is of: { named, backup },
// that commit, and what makes the backup anew, by a release of 99, or by this one, so that its own
// command takes it as the release of the major does, the commit checked as it is.
async function backupPastItsCopy({ site, bin }) {
  writeFileSync(join(site, 'package.json'), `${JSON.stringify({ name: 'acme', engines: { konzilo: major } }, null, '\t')}\n`);
  git(site, 'commit', '--quiet', '--all', '--message=The owner\'s own');
  const lost = join(folder, `lost-${made}`);
  cpSync(site, lost, { recursive: true });
  gitOf(lost).forward(gitOf(lost).writeMajor('99'));
  const file = join(bin, 'site.konzilo');
  const backup = async (options) => {
    rmSync(file);
    await archiveOf(lost, file, options);
  };
  await backup({ core: '99.0.0' });
  return { named: git(lost, 'rev-parse', 'HEAD'), backup };
}

test('brings a later major\'s backup back by the commands of the refused restore, in a folder that a copy from before konzilo update --major holds', async () => {
  const place = await serverSite({ listed: [later, NEWER] });
  const { site, publicKey, run } = place;
  const { named, backup } = await backupPastItsCopy(place);
  const own = git(site, 'rev-parse', 'HEAD');
  const stands = () => [git(site, 'rev-parse', 'HEAD'), git(site, 'for-each-ref'), git(site, 'status', '--porcelain')];
  const rows = [
    ['as the copy is', () => {}, []],
    ['changed by hand', () => writeFileSync(join(site, 'package.json'), `${JSON.stringify({ name: 'acme', engines: { konzilo: major }, private: true })}\n`), ['git stash']],
    ['on no branch', () => git(site, 'checkout', '--quiet', '--detach'), []],
  ];
  for (const [why, change, first] of rows) {
    change();
    const before = stands();
    const refused = await run('restore', '--key', publicKey);
    assert.equal(refused.status, 1, why);
    assert.match(refused.stderr, /so nothing is changed\. /, why);
    assert.deepEqual(stands(), before, why);
    const commands = commandsOf(refused.stderr);
    assert.deepEqual(commands, [...first, `git merge --quiet --ff-only ${named}`, `konzilo restore --key ${publicKey} ${SNAPSHOT.slice(0, 8)}`], `${why}: the backup's very commit`);
    assert.deepEqual(commandsOf((await run('restore', '--key', publicKey)).stderr), commands, `${why}, refused again`);
    await backup();
    const taken = await type(commands, place, { KONZILO_HANDED_ON: '1' });
    assert.equal(taken.status, 0, `${why}: ${taken.stderr}`);
    assert.equal(git(site, 'rev-parse', 'HEAD'), named, why);
    await backup({ core: '99.0.0' });
    git(site, 'reset', '--hard', '--quiet', own);
  }
});

// No commit made on the folder's own is the backup's, and none can be made in one that is no repository.
// The site is named otherwise than its folder, so its project is no other folder's.
test('says of a folder that cannot come to a backup\'s commit which commit a copy of it must hold, and leads into no other Compose project', async () => {
  const place = await serverSite({ listed: [later, NEWER] });
  const { site, bin, publicKey, run, runIn } = place;
  writeFileSync(join(site, '.env'), 'KONZILO_SITE=acme\n');
  git(site, 'add', '.env');
  const { named, backup } = await backupPastItsCopy(place);
  git(site, 'commit', '--quiet', '--allow-empty', '--message=Later than the backup\'s');
  const project = () => JSON.parse(spawnSync(join(bin, 'docker'), ['compose', 'config', '--format', 'json'], { cwd: site, encoding: 'utf8' }).stdout).name;
  // The words `refused` ends with, no command after them, and the folder and its project as they were.
  const says = async (refused, words, why) => {
    assert.equal(refused.status, 1, `${why}: ${refused.stderr}`);
    const commands = commandsOf(refused.stderr);
    await type(commands, place);
    assert.equal(project(), 'acme', `${why}: the project the site is started as`);
    assert.deepEqual(commands, [], why);
    assert.ok(refused.stderr.endsWith(`${words}\n`), `${why}: ${refused.stderr}`);
  };
  const lacks = `konzilo: this folder's site repository is not the one the backup was made of: it lacks the commit the backup's is at. Nothing is changed. Restore it in a copy of the site's folder whose Git holds that commit, ${named.slice(0, 8)}`;

  const commands = commandsOf((await run('restore', '--key', publicKey)).stderr);
  assert.notEqual(commands[0], `git merge --quiet --ff-only ${named}`);
  await backup();
  await says(await type(commands, place, { KONZILO_HANDED_ON: '1' }), lacks, 'later commits of its own');
  const restore = () => runIn({ KONZILO_HANDED_ON: '1' }, 'restore', '--replace', '--key', publicKey);
  writeFileSync(join(bin, 'running'), 'forgejo\nweb\n');
  await says(await restore(), lacks, 'a site that runs');
  git(site, 'remote', 'add', 'origin', 'https://git.example.org/site.git');
  await says(await restore(), `${lacks}, such as a clone of its repository`, 'a site with a repository');

  // A copy of the site's files alone.
  await backup({ core: '99.0.0' });
  writeFileSync(join(bin, 'running'), '');
  git(site, 'reset', '--hard', '--quiet', 'HEAD~2');
  renameSync(join(site, '.git'), join(bin, 'site.git'));
  const none = await run('restore', '--key', publicKey);
  assert.match(none.stderr, /, 99, so nothing is changed\. No commit can name 99 in this folder's files: \S/);
  await says(none, '. Restore it in a copy of the site\'s folder that is a Git repository', 'no repository');
  await says(await run('import', '--replace', join(bin, 'site.konzilo')), '. Import it in a copy of the site\'s folder that is a Git repository', 'an import there');
});

// Its update takes a backup too, which is then the newest, so the restore after it names the one the
// refused restore had chosen.
test('refuses a later major\'s backup on a site that runs with commands that bring back the snapshot it had chosen, and no newer one', async () => {
  const { site, bin, publicKey, run } = await serverSite({ listed: [later, NEWER] });
  writeFileSync(join(bin, 'running'), 'forgejo\nweb\n');
  writeFileSync(join(bin, 'volumes'), 'acme_forgejo-data\n');
  git(site, 'commit', '--quiet', '--allow-empty', '--message=The owner\'s own');
  rmSync(join(bin, 'site.konzilo'));
  await archiveOf(site, join(bin, 'site.konzilo'), { core: '99.0.0' });
  const refused = async (...args) => {
    const done = await run('restore', '--replace', '--key', publicKey, ...args);
    assert.equal(done.status, 1, done.stderr);
    assert.ok(done.stderr.endsWith(`\nThe next backup may let go of the snapshot ${SNAPSHOT.slice(0, 8)}, so run them before it.\n`), done.stderr);
    return commandsOf(done.stderr);
  };
  assert.deepEqual(await refused(), [`konzilo update --key ${publicKey} --major 99`, `konzilo restore --replace --key ${publicKey} ${SNAPSHOT.slice(0, 8)}`]);
  assert.deepEqual(await refused('--destination', '2', SNAPSHOT.slice(0, 12)), [`konzilo update --key ${publicKey} --major 99`, `konzilo restore --replace --destination 2 --key ${publicKey} ${SNAPSHOT.slice(0, 8)}`]);
});

test('takes the newest release of the major the site\'s files name where they name a later one than the release in use, saying so', async () => {
  const { site, archive, run } = await serverSite({ listed: [later, NEWER], named: '99' });
  assert.equal(JSON.parse(readFileSync(join(site, 'package.json'), 'utf8')).engines.konzilo, '99');
  const { took, stderr } = await run('import', '--replace', archive);
  assert.equal(took?.version, NEWER, stderr);
  assert.match(stderr, new RegExp(`^konzilo: the site's files name 99, another major than that of Konzilo ${inUse}, the release in use: Konzilo ${NEWER}, the newest release of 99, takes the import from here$`, 'm'));
});

test('brings a site whose release in use did not come up on it back at the one before it, else at the newest other of its major, and runs where there is none', async () => {
  const { store, site, archive, listing, publicKey, run, runIn } = await serverSite({ listed: [failed, later] });
  recordUse(store, site, failed);
  recordUse(store, site, inUse);
  recordFailed(store, site, inUse);
  const before = await run('restore', '--key', publicKey, '--replace', SNAPSHOT);
  assert.equal(before.took?.version, failed, before.stderr);
  assert.deepEqual(before.took.args, ['restore', '--key', publicKey, '--replace', SNAPSHOT]);
  assert.match(before.stderr, new RegExp(`^konzilo: Konzilo ${inUse}, the release in use, did not come up on this site: Konzilo ${failed}, the one before it, takes the restore from here$`, 'm'));
  recordFailed(store, site, failed);
  const other = await run('import', '--replace', archive);
  assert.equal(other.took?.version, later, other.stderr);
  assert.match(other.stderr, new RegExp(`^konzilo: Konzilo ${inUse}, the release in use, did not come up on this site: Konzilo ${later}, the newest other release of ${major}, takes the import from here$`, 'm'));
  // The release before it, and what a newer one that did not come up either is passed over for.
  recordFailed(store, site, later);
  const none = await run('import', '--replace', archive);
  assert.equal(none.took, null, none.stderr);
  assert.match(none.stderr, new RegExp(`^konzilo: Konzilo ${inUse}, the release in use, did not come up on this site, and the release address lists no other release of ${major} but ${failed} and ${later}, which failed on it too: running it$`, 'm'));
  listing.withdraw(`v${failed}`);
  listing.withdraw(`v${later}`);
  // An address that does not answer lists nothing that is known.
  recordFailed(store, site, inUse);
  const silent = await runIn({ KONZILO_RELEASE_ADDRESS: await silentAddress() }, 'import', '--replace', archive);
  assert.match(silent.stderr, new RegExp(`^konzilo: Konzilo ${inUse}, the release in use, did not come up on this site, and whether there is another release of ${major} to take in its place is not known: the release address \\S+ did not answer: .*: running it$`, 'm'));
  assert.doesNotMatch(silent.stderr, /lists no other release/);
  recordFailed(store, site, inUse);
  const itself = await run('import', '--replace', archive);
  assert.equal(itself.took, null, itself.stderr);
  assert.equal(itself.status, 0, itself.stderr);
  assert.match(itself.stderr, new RegExp(`^konzilo: Konzilo ${inUse}, the release in use, did not come up on this site, and the release address lists no other release of ${major} to take in its place: running it$`, 'm'));
});

test('runs the restore a failed roll-back asks for at the release in use, and records it, and the release of the update it ends as one that did not come up', async () => {
  const { store, site, publicKey, run } = await serverSite({ listed: [failed, later] });
  // As `konzilo update` leaves it, stopped half way through taking the backup in again.
  const head = git(site, 'rev-parse', 'HEAD');
  const marks = ['update-unfinished', 'restore-unfinished'].map((name) => join(site, '..', name));
  writeFileSync(marks[0], JSON.stringify({ from: head, to: head, inUse, version: failed, data: {}, backup: { destination: 1, snapshot: SNAPSHOT }, moved: false, repository: false, failed: true, backIn: { moved: ['service'], done: false } }));
  writeFileSync(marks[1], '');
  const restored = await run('restore', '--key', publicKey, '--replace', '--destination', '1', SNAPSHOT);
  assert.equal(restored.took, null, 'no other release ran it');
  assert.equal(restored.status, 0, restored.stderr);
  assert.match(restored.stderr, new RegExp(`^konzilo: checking the signatures of the .* of Konzilo ${inUse}$`, 'm'));
  assert.match(restored.stderr, /^konzilo: restored the site acme from the snapshot ffffffff of destination 1/m);
  assert.deepEqual(siteRecord(store, site), broughtAt(site, inUse, { by: 'restore', failed: [failedAt(store, site, failed)], again: ['restore', '--replace', '--key', publicKey, SNAPSHOT.slice(0, 8)] }));
  assert.deepEqual(marks.filter((mark) => existsSync(mark)), []);
});

test('takes the release of an update that did not finish into the store again where it is gone from there, and changes nothing where the release address does not answer', async () => {
  const { store, site, archive, publicKey, run, runIn } = await serverSite({ listed: [failed, later] });
  const mark = join(site, '..', 'update-unfinished');
  const head = git(site, 'rev-parse', 'HEAD');
  const text = JSON.stringify({ from: head, to: head, inUse, version: failed, data: {}, backup: { file: archive }, moved: false, repository: false });
  writeFileSync(mark, text);
  rmSync(join(store, 'releases', failed), { recursive: true });
  const silent = await runIn({ KONZILO_RELEASE_ADDRESS: await silentAddress() }, 'start', '--key', publicKey);
  assert.equal(silent.status, 1);
  assert.match(silent.stderr, new RegExp(`^konzilo: an update to Konzilo ${failed.replaceAll('.', '\\.')}, at ${head.slice(0, 8)}, begun on this server, did not finish\\. Whether that version is up cannot be told without its files, .*did not answer: .*Nothing is changed`, 'm'));
  assert.deepEqual([stored(store, failed), readFileSync(mark, 'utf8')], [false, text]);
  const answered = await run('start', '--key', publicKey);
  assert.equal(stored(store, failed), true, answered.stderr);
});

test('runs an import at the release in use while an update begun on the server has not finished, and takes the update\'s mark away once it has', async () => {
  const { store, site, archive, listing, run } = await serverSite({ listed: [failed, later] });
  const mark = join(site, '..', 'update-unfinished');
  const head = git(site, 'rev-parse', 'HEAD');
  writeFileSync(mark, JSON.stringify({ from: head, to: head, inUse, version: failed, data: {}, backup: { file: archive }, moved: false, repository: false }));
  const imported = await run('import', '--replace', archive);
  assert.equal(imported.took, null, imported.stderr);
  assert.equal(imported.status, 0, imported.stderr);
  assert.match(imported.stderr, new RegExp(`^konzilo: the update to Konzilo ${failed} begun on this server has not finished: running Konzilo ${inUse}, the release in use$`, 'm'));
  // Its release is recorded as one that did not come up, whatever stopped it.
  assert.deepEqual(siteRecord(store, site), broughtAt(site, inUse, { by: 'import', failed: [failedAt(store, site, failed)], again: ['import', '--replace', archive] }));
  assert.equal(existsSync(mark), false);
});

// The archive of a site of another folder's, its files naming the major `named`, one commit of its
// own.
async function anotherArchive(named) {
  const at = join(folder, `other-${(made += 1)}`);
  siteIn(at, named, 'The developer\'s own');
  return { archive: await archiveOf(at, join(folder, `other-${made}.konzilo`)), commit: git(at, 'rev-parse', 'HEAD') };
}

test('hands an import whose files name another major to the newest release of theirs before anything is changed, on a server\'s site new-site alone has made', async () => {
  const { store, site, run } = await serverSite({ listed: ['0.1.0'] });
  const head = git(site, 'rev-parse', 'HEAD');
  const { archive } = await anotherArchive('0.1');
  const handed = await run('import', archive);
  assert.equal(handed.took?.version, '0.1.0', handed.stderr);
  assert.deepEqual(handed.took.args, ['import', archive]);
  assert.match(handed.stderr, new RegExp(`^konzilo: the archive's site files name 0\\.1, another major than that of Konzilo ${inUse}: Konzilo 0\\.1\\.0 takes the import from here$`, 'm'));
  assert.equal(git(site, 'rev-parse', 'HEAD'), head, 'the files as they were, which the release it is handed to takes');
  assert.deepEqual(siteRecord(store, site), { folder: site, release: inUse, before: null });
});

test('says what a restore takes from a backup as a backup, the files it brings and the release they need', async () => {
  const { site, bin, publicKey, run } = await serverSite({ listed: ['0.1.0'] });
  const other = await anotherArchive('0.1');
  copyFileSync(other.archive, join(bin, 'site.konzilo'));
  const handed = await run('restore', '--key', publicKey, '--replace');
  assert.equal(handed.took?.version, '0.1.0', handed.stderr);
  assert.match(handed.stderr, new RegExp(`^konzilo: the backup's site files name 0\\.1, another major than that of Konzilo ${inUse}: Konzilo 0\\.1\\.0 takes the restore from here$`, 'm'));
  // A folder whose files are another site's takes none, and says so of the backup.
  git(site, 'commit', '--quiet', '--allow-empty', '--message=Ours');
  const refused = await run('restore', '--key', publicKey, '--replace');
  assert.equal(refused.status, 1, refused.stderr);
  assert.match(refused.stderr, /^konzilo: this folder's site repository is not the one the backup was made of: it lacks the commit the backup's is at\. /m);
  assert.doesNotMatch(refused.stderr, /archive/);
});

test('holds the site through the whole of a command handed on to another release, though the one that handed it on is killed', async () => {
  const { site, bin, run, runIn, start } = await serverSite({ listed: ['0.1.0'] });
  const { archive } = await anotherArchive('0.1');
  const waits = join(bin, 'handed-on');
  const handed = start({ STAND_IN_WAITS: waits }, 'import', archive);
  let said = '';
  handed.stdout.on('data', (chunk) => (said += chunk));
  await until(() => said.includes('\n'));
  const { version, pid } = JSON.parse(said);
  assert.equal(version, '0.1.0');
  const since = readFileSync(join(site, '..', 'site-hold'), 'utf8').split('\n')[1];
  const refused = async (why, runs = 'still runs') => {
    const done = await run('start');
    assert.equal(done.status, 1, why);
    assert.equal(done.stderr, `konzilo: konzilo import, begun at ${since}, ${runs} on this site, so konzilo start changes nothing meanwhile: run it again once that has ended\n`, why);
  };
  try {
    await refused('while the release it was handed to runs');
    const gone = new Promise((done) => handed.once('exit', done));
    handed.kill('SIGKILL');
    await gone;
    process.kill(pid, 0);
    await refused('that release still at work, the one before it gone', 'was stopped, but what it started still runs');
  } finally {
    writeFileSync(waits, '');
  }
  await until(() => {
    try {
      return !process.kill(pid, 0);
    } catch {
      return true;
    }
  });
  // Handed on by the install line's command, or by one that holds it, it takes nothing anew.
  assert.equal((await runIn({ KONZILO_HOLDS_SITE: '9' }, 'import', archive)).took?.version, '0.1.0');
});

test('takes an archive\'s files, and records the release that takes them, on a server\'s site new-site alone has made, whatever newer release of the major the address lists where it was handed on', async () => {
  const { store, site, runIn } = await serverSite({ named: '0.1' });
  // As a release of another major was in use before the command was handed to this one.
  recordUse(store, site, '0.1.0');
  const { archive, commit } = await anotherArchive(major);
  const imported = await runIn({ KONZILO_HANDED_ON: '1' }, 'import', '--replace', archive);
  assert.equal(imported.status, 0, imported.stderr);
  assert.equal(imported.took, null);
  assert.match(imported.stderr, new RegExp(`^konzilo: taking the site's files from the archive, at ${commit.slice(0, 8)}, in place of this folder's, which follows no repository$`, 'm'));
  assert.equal(git(site, 'rev-parse', 'HEAD'), commit);
  assert.deepEqual(siteRecord(store, site), broughtAt(site, inUse, { by: 'import', before: '0.1.0', untried: true, again: ['import', '--replace', archive] }));
});

// A release before this one counts a stash as work of the folder's own, and refuses the archive over it.
test('says how files changed by hand are kept as a patch outside the folder, set aside by git stash or not, where an earlier release is to take the archive, which counts a stash', async () => {
  const { site, run } = await serverSite({ listed: ['0.1.0'] });
  const at = join(folder, `other-${(made += 1)}`);
  siteIn(at, '0.1', 'The developer\'s own');
  const archive = await archiveOf(at, join(folder, `other-${made}.konzilo`), { core: '0.1.0' });
  const kept = join(site, '..');
  // Runs the commands a refusal gives, as they are typed, and gives what brings the changes back.
  const refusedThenTaken = async (words) => {
    const done = await run('import', '--replace', archive);
    assert.equal(done.status, 1, done.stderr);
    assert.equal(done.took, null);
    assert.match(done.stderr, words);
    const commands = done.stderr.split('\n').filter((line) => line.startsWith('  '));
    execFileSync('sh', ['-c', commands.join('\n')], { cwd: site, env: { ...process.env, GIT_CONFIG_NOSYSTEM: '1' } });
    assert.deepEqual([git(site, 'stash', 'list'), git(site, 'status', '--porcelain', '--untracked-files=no')], ['', '']);
    assert.equal((await run('import', '--replace', archive)).took?.version, '0.1.0');
    const back = /^The changes come back by (git apply (\S+))$/m.exec(done.stderr);
    assert.equal(dirname(back[2]), kept);
    execFileSync('sh', ['-c', back[1]], { cwd: site });
    assert.equal(git(site, 'diff', '--name-only'), 'package.json');
  };
  const change = (name) => writeFileSync(join(site, 'package.json'), `${JSON.stringify({ name, engines: { konzilo: major }, private: true })}\n`);
  change('acme');
  await refusedThenTaken(/these have been changed by hand since: package\.json\. Nothing is changed\. To keep those changes as a patch outside the folder, since an earlier release than this takes the archive, which counts what git stash keeps as the folder's own, run this, and then run it again:\n/);
  git(site, 'stash');
  await refusedThenTaken(/Konzilo 0\.1\.0, an earlier release than this, takes the archive, whose site files name 0\.1, and it counts what git stash keeps as work of the folder's own, which it does not replace\. Nothing is changed\. To keep those changes as a patch outside the folder instead, run this, and then run it again:\n/);
});

test('refuses another site\'s archive where the server\'s site holds work of its own, with --replace too, the folder as it was', async () => {
  const { store, site, run } = await serverSite({ listed: [] });
  const { archive, commit } = await anotherArchive(major);
  const refused = async (why, said = /this folder's site repository is not the one the archive was made of: it lacks the commit/) => {
    const head = git(site, 'rev-parse', 'HEAD');
    const done = await run('import', '--replace', archive);
    assert.equal(done.status, 1, why);
    assert.match(done.stderr, said, why);
    assert.equal(git(site, 'rev-parse', 'HEAD'), head, why);
    assert.equal(siteRecord(store, site).release, inUse, why);
  };
  writeFileSync(join(site, 'package.json'), `${JSON.stringify({ name: 'acme', engines: { konzilo: major }, private: true })}\n`);
  await refused('a change no commit holds', /which konzilo new-site made, but these have been changed by hand since: package\.json\. Nothing is changed\. Set those changes aside by git stash, which git stash pop brings back, and run it again$/m);
  // Set aside as it says, they are kept, and the archive's files taken; and then the folder is as it was.
  const was = git(site, 'rev-parse', 'HEAD');
  git(site, 'stash');
  assert.equal((await run('import', '--replace', archive)).status, 0);
  assert.equal(git(site, 'rev-parse', 'HEAD'), commit);
  assert.match(git(site, 'stash', 'show', '--patch'), /"private":true/);
  git(site, 'stash', 'drop', '--quiet');
  git(site, 'reset', '--quiet', '--hard', was);
  writeFileSync(join(site, 'astro.config.mjs'), 'export default {};\n');
  await refused('templates of its own, in no commit yet');
  git(site, 'add', 'astro.config.mjs');
  git(site, 'commit', '--quiet', '--message=Our templates');
  await refused('a commit of its own');
  git(site, 'branch', 'ours');
  git(site, 'reset', '--quiet', '--hard', 'HEAD~1');
  await refused('a commit of its own on another branch');
  git(site, 'branch', '--quiet', '-D', 'ours');
  git(site, 'remote', 'add', 'origin', '/srv/site.git');
  await refused('a repository it follows');
  git(site, 'remote', 'rename', 'origin', 'konzilo-update');
  assert.equal((await run('import', '--replace', archive)).status, 0, 'one an update that did not pass named is not followed');
});
