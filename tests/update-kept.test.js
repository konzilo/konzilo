// The way `konzilo start` gives, on a server where an update that did not finish has moved the
// site's data and its new version is down, to keep what people have saved since (ADR 0013): each
// command of the refusal, run as it is typed, one after the other, through Konzilo's own command,
// by releases of this checkout's own code, and against a stand-in for Docker that keeps the site
// between them (tests/lib/site-docker.mjs).

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { coreVersion } from '../src/archive/version.js';
import { majorOf, versionOf } from '../src/launcher/pick.js';
import { pinOf, recordUp, recordUse, siteRecord } from '../src/launcher/store.js';
import { flockIn } from './lib/flock.js';
import { makeRelease, releaseAddress, signingKey } from './lib/launcher-releases.js';
import { ATTESTED, imageRegistry } from './lib/signed-images.js';

const CHECKOUT = fileURLToPath(new URL('..', import.meta.url)).replace(/\/$/, '');
const root = realpathSync(mkdtempSync(join(tmpdir(), `konzilo-update-kept-${process.pid}-`)));
const open = [];
after(async () => {
  for (const one of open) await one.close();
  rmSync(root, { recursive: true, force: true });
});

const inUse = coreVersion();
const { major, minor, patch } = versionOf(inUse);
// The two releases after the one in use, of its major, and of the next one.
const PATCHES = [1, 2].map((by) => `${major}.${minor}.${patch + by}`);
const NEXT = [0, 1].map((by) => (major === 0 ? `0.${minor + 1}.${by}` : `${major + 1}.0.${by}`));

const git = (at, ...args) => new Promise((done, fail) => {
  const child = spawn('git', ['-c', 'user.name=Developer', '-c', 'user.email=developer@example.org', ...args], { cwd: at, stdio: ['ignore', 'pipe', 'inherit'] });
  child.on('close', (status) => (status === 0 ? done() : fail(new Error(`git ${args[0]} ended with ${status}`))));
});

// A release of this checkout's own command, under the version `version`, in the store `store`.
function releaseOfCheckout(store, version, image) {
  const at = join(store, 'releases', version);
  const cli = join(at, 'cli/node_modules/@konzilo/core');
  mkdirSync(cli, { recursive: true });
  for (const part of ['bin', 'src']) cpSync(join(CHECKOUT, part), join(cli, part), { recursive: true });
  writeFileSync(join(cli, 'package.json'), JSON.stringify({ ...JSON.parse(readFileSync(join(CHECKOUT, 'package.json'), 'utf8')), version }));
  symlinkSync(join(CHECKOUT, 'node_modules'), join(cli, 'node_modules'));
  for (const part of ['compose', 'scripts']) mkdirSync(join(at, 'core', part), { recursive: true });
  for (const file of ['versions.env', 'scripts/versions']) cpSync(join(CHECKOUT, file), join(at, 'core', file));
  writeFileSync(join(at, 'core/compose/compose.yaml'), `# The Compose file of Konzilo ${version}'s release: a stand-in.\nservices:\n  web:\n    image: ${image}\n`);
  writeFileSync(join(at, 'core/compose/server.yaml'), '# The server overlay: a stand-in.\nservices: {}\n');
  writeFileSync(join(at, 'ready'), `${version}\n`);
}

// A server, in the folder `folder`, whose site runs the release in use, with a store that holds each
// of the releases and an address that lists the release in use and `failed`, whose editors never come
// up and whose service moves its data, and not yet `later`: { site, store, state, listing, konzilo, say, saved, save }, `konzilo(line)` how
// the line, as it is typed, ended, { status, said }, and `saved()` what people have saved.
async function server({ folder, failed, later }) {
  const store = join(folder, 'store');
  const site = join(folder, 'srv/site');
  const state = join(folder, 'docker');
  const bin = flockIn(join(folder, 'bin'));
  const { image, close } = await imageRegistry();
  open.push({ close });
  for (const version of [inUse, failed, later]) releaseOfCheckout(store, version, image);
  const key = signingKey();
  writeFileSync(join(folder, 'signing.pub'), key.publicKey);
  const releases = join(folder, 'address');
  for (const version of [inUse, failed, later]) makeRelease({ folder: releases, version, key });
  const listing = await releaseAddress({ folder: releases, published: [`v${inUse}`, `v${failed}`] });
  open.push(listing);
  const core = join(store, 'releases', inUse, 'core');
  const node = join(store, 'node', `${pinOf(core, 'NODE_RELEASE')}-${pinOf(core, 'NODE_DIGEST').slice(0, 12)}`);
  mkdirSync(node, { recursive: true });
  symlinkSync(process.execPath, join(node, 'node'));

  mkdirSync(site, { recursive: true });
  writeFileSync(join(site, 'package.json'), JSON.stringify({ name: 'acme', engines: { konzilo: majorOf(inUse) } }));
  writeFileSync(join(site, 'site-description.json'), '{}\n');
  writeFileSync(join(site, '.env'), 'KONZILO_SITE=acme\n');
  writeFileSync(join(site, '.gitignore'), 'server.env\n');
  writeFileSync(join(site, 'server.env'), 'KONZILO_PUBLIC_HOST=example.org\n');
  await git(site, 'init', '--quiet', '--initial-branch=main');
  await git(site, 'add', '.');
  await git(site, 'commit', '--quiet', '--message=The site');
  recordUse(store, site, inUse);
  recordUp(store, site);

  for (const volume of ['acme_service-data', 'acme_forgejo-data/data', 'acme_state']) mkdirSync(join(state, 'volumes', volume), { recursive: true });
  const service = join(state, 'volumes/acme_service-data/service.sqlite');
  const inService = (ask) => {
    const database = new DatabaseSync(service);
    try {
      return ask(database);
    } finally {
      database.close();
    }
  };
  inService((database) => database.exec('CREATE TABLE saved (text TEXT); PRAGMA user_version = 23'));
  const forgejo = new DatabaseSync(join(state, 'volumes/acme_forgejo-data/data/gitea.db'));
  forgejo.exec('CREATE TABLE version (version INTEGER); INSERT INTO version VALUES (305); CREATE TABLE user (name TEXT, lower_name TEXT, type INTEGER, passwd TEXT, passwd_hash_algo TEXT, salt TEXT, must_change_password INTEGER); CREATE TABLE repository (owner_name TEXT, lower_name TEXT, default_branch TEXT)');
  forgejo.close();
  writeFileSync(join(state, 'volumes/acme_state/instance-token'), 'token');
  writeFileSync(join(state, 'password'), 'instance password\n');
  writeFileSync(join(state, 'attested'), ATTESTED);
  writeFileSync(join(state, 'containers.json'), '[]');
  const say = (script) => writeFileSync(join(state, 'script.json'), JSON.stringify({ schemas: { [inUse]: 23, [failed]: 24, [later]: 24 }, broken: [failed], ...script }));
  say({});

  for (const [name, run] of Object.entries({ docker: join(CHECKOUT, 'tests/lib/site-docker.mjs'), konzilo: join(CHECKOUT, 'src/launcher/main.js') })) {
    writeFileSync(join(bin, name), `#!/bin/sh\nexec '${process.execPath}' '${run}' "$@"\n`);
    chmodSync(join(bin, name), 0o755);
  }
  // A command that is killed leaves its temporary folder, which is then the test's own.
  const start = (line) => spawn('sh', ['-c', line], { cwd: site, detached: true, stdio: ['ignore', 'pipe', 'pipe'], env: { PATH: `${bin}:${process.env.PATH}`, HOME: folder, TMPDIR: folder, GIT_CONFIG_NOSYSTEM: '1', KONZILO_ON_SERVER: '1', KONZILO_STORE: store, KONZILO_RELEASE_ADDRESS: listing.address, KONZILO_SIGNING_PUBLIC_KEY: join(folder, 'signing.pub'), STAND_IN: state } });
  const heard = (child) => new Promise((done) => {
    let said = '';
    for (const stream of [child.stdout, child.stderr]) stream.on('data', (chunk) => (said += chunk));
    child.on('close', (status) => done({ status, said }));
  });
  const konzilo = (line) => heard(start(line));
  return { site, store, state, listing, start, heard, konzilo, say, saved: () => inService((database) => database.prepare('SELECT text FROM saved').all().map(({ text }) => text)), save: (text) => inService((database) => database.prepare('INSERT INTO saved VALUES (?)').run(text)) };
}

const until = async (there) => {
  while (!there()) await new Promise((go) => setTimeout(go, 20));
};

// Runs `line` on the server `made`, as server() gives it, and stops it with all it started, as a
// restart of the server does, once Docker waits on at its command `at`: what it said.
async function stoppedAt({ state, start, heard, say }, line, at) {
  rmSync(join(state, 'hanging'), { force: true });
  say({ hangs: at });
  const running = start(line);
  const ended = heard(running);
  await until(() => existsSync(join(state, 'hanging')) || running.exitCode !== null);
  if (running.exitCode === null) process.kill(-running.pid, 'SIGKILL');
  const { status, said } = await ended;
  assert.equal(status, null, said);
  say({});
  return said;
}

// A server of its own whose update to `failed`, asked with `asked`, was stopped as it waited for the
// new version, which has moved the data, with one text saved before it and one since: server()'s,
// and { run, typed }, `run(line)` how the line ended, which is to be well, and `typed(line)` the line
// with the key given.
async function stoppedUpdate({ failed, later, asked = '' }) {
  const folder = mkdtempSync(join(root, 'server-'));
  const made = await server({ folder, failed, later });
  const { save } = made;
  const key = join(folder, 'signing.pub');
  // The refusal's own commands name the key already, as the one before them was given it.
  const typed = (line) => (line.includes(' --key ') ? line : line.replace(/^konzilo (start|update)/, `$& --key ${key}`));
  const konzilo = (line) => made.konzilo(typed(line));
  const run = async (line) => {
    const done = await konzilo(line);
    assert.equal(done.status, 0, `${line}: ${done.said}`);
    return done;
  };
  await run('konzilo start');
  save('before the update');

  await stoppedAt(made, typed(`konzilo update${asked}`), 'up');
  save('since the update');
  return { ...made, konzilo, run, typed };
}

// Walks the whole way on such a server, the update asked again once `later` is out; `between(site)`
// runs before it is.
async function walk({ failed, later, asked = '', between = async () => {} }) {
  const { site, store, state, listing, konzilo, run, saved } = await stoppedUpdate({ failed, later, asked });
  const refused = await konzilo('konzilo start');
  assert.equal(refused.status, 1, refused.said);
  const lines = refused.said.trimEnd().split('\n');
  const from = lines.findIndex((line) => line.endsWith('keep what was saved for a later release, run in turn:')) + 1;
  const commands = lines.slice(from, lines.findIndex((line, index) => index >= from && !line.startsWith('  '))).map((line) => line.trim());
  assert.deepEqual(commands.map((line) => line.split(' ').slice(0, 2).join(' ')), ['konzilo export', 'konzilo start', 'konzilo update', 'konzilo import', 'konzilo start'], refused.said);
  const [exported, back, updated, imported, started] = commands;
  await run(exported);
  await run(back);
  assert.equal(siteRecord(store, site).release, inUse);
  assert.deepEqual(saved(), ['before the update']);
  // The release before reads no archive of the data the update moved, and changes nothing.
  const early = await konzilo(imported);
  assert.equal(early.status, 1, early.said);
  assert.match(early.said, new RegExp(`made by Konzilo ${failed.replaceAll('.', '\\.')}, whose data Konzilo ${inUse.replaceAll('.', '\\.')}, the release in use, cannot read`));
  assert.deepEqual(saved(), ['before the update']);
  await between(site);
  listing.publish(`v${later}`);
  await run(updated);
  assert.equal(siteRecord(store, site).release, later);
  await run(imported);
  assert.deepEqual(saved(), ['before the update', 'since the update']);
  await run(started);
  assert.equal(siteRecord(store, site).release, later);
  assert.ok(JSON.parse(readFileSync(join(state, 'containers.json'), 'utf8')).every(({ Service, State }) => State === (Service === 'seed' ? 'exited' : 'running')));
  assert.equal(existsSync(join(dirname(site), 'update-unfinished')), false);
}

test('keeps what was saved since a stopped update whose new version is down, by the commands the refusal gives, each run in turn', async () => {
  const [failed, later] = PATCHES;
  await walk({ failed, later });
});

// The archive's site repository is at the commit that named the major, which bringing the version
// before back lets go of, and the update asked again makes anew.
test('keeps it by the same commands where the update was asked by --major, which names the major in a commit of its own', async () => {
  const [failed, later] = NEXT;
  await walk({ failed, later, asked: ` --major ${majorOf(failed)}`, between: (site) => git(site, 'config', 'user.name', 'Somebody') });
});

// Bringing the previous version back failed as it took the update's archive in, and so did the
// import by hand its words name, which left a mark of its own. A start that then takes the archive in
// whole has made that mark untrue, and the import it names would undo everything saved from then on.
test('leaves no mark of an import by hand that broke once a start has taken the update\'s archive in whole', async () => {
  const [failed, later] = PATCHES;
  const { site, state, run, saved, save } = await stoppedUpdate({ failed, later });
  const beside = (name) => join(dirname(site), name);
  const mark = JSON.parse(readFileSync(beside('update-unfinished'), 'utf8'));
  writeFileSync(beside('update-unfinished'), JSON.stringify({ ...mark, failed: true, stopped: true, backIn: { moved: ['service'], done: false } }));
  writeFileSync(beside('restore-unfinished'), `2026-12-21T12:00:00.000Z\nkonzilo import --replace ${mark.backup.file}\n`);
  writeFileSync(join(state, 'containers.json'), '[]');
  rmSync(join(state, 'volumes/acme_caddy-data'), { recursive: true });
  await run('konzilo start');
  assert.deepEqual(saved(), ['before the update']);
  assert.deepEqual(['update-unfinished', 'restore-unfinished'].filter((name) => existsSync(beside(name))), []);
  save('weeks later');
  await run('konzilo start');
  assert.deepEqual(saved(), ['before the update', 'weeks later']);
});

// Bringing the previous version back was stopped as its restore had Forgejo alone up, to make purges
// again, and the server restarted, which starts Forgejo again and nothing else. No one saves on a
// site whose web server has not been up.
test('brings the previous version back where a restart of the server started Forgejo alone, as the restore stopped then left it', async () => {
  const [failed, later] = PATCHES;
  const { site, state, konzilo, saved } = await stoppedUpdate({ failed, later });
  const beside = (name) => join(dirname(site), name);
  const mark = JSON.parse(readFileSync(beside('update-unfinished'), 'utf8'));
  writeFileSync(beside('update-unfinished'), JSON.stringify({ ...mark, failed: true, stopped: true, backIn: { moved: ['service'], done: false } }));
  writeFileSync(beside('restore-unfinished'), `2026-12-21T12:00:00.000Z\nkonzilo import --replace ${mark.backup.file}\n`);
  writeFileSync(join(state, 'containers.json'), JSON.stringify([{ ID: 'forgejo-1', Service: 'forgejo', Image: 'forgejo:17.0.3', State: 'running', ExitCode: 0, Health: 'healthy' }]));
  rmSync(join(state, 'volumes/acme_caddy-data'), { recursive: true });
  const { status, said } = await konzilo('konzilo start');
  assert.equal(status, 0, said);
  assert.deepEqual(saved(), ['before the update']);
  assert.deepEqual(['update-unfinished', 'restore-unfinished'].filter((name) => existsSync(beside(name))), []);
});

// A server whose previous version was being brought back over the update that did not finish, told
// that what was saved may be lost, as the server was restarted before anything of the site was
// taken away: the new version stopped, and nothing up.
async function stoppedBack() {
  const [failed, later] = PATCHES;
  const made = await stoppedUpdate({ failed, later });
  await stoppedAt(made, made.typed('konzilo start --replace'), 'down');
  assert.deepEqual(made.saved(), ['before the update', 'since the update']);
  return made;
}
const NOT_FORGOTTEN = ['before the update', 'since the update', 'on the site started by hand'];

test('goes on bringing the previous version back, asking nothing, where nobody started the site again since the new version was stopped', async () => {
  const { run, saved } = await stoppedBack();
  await run('konzilo start');
  assert.deepEqual(saved(), ['before the update']);
});

// Compose, by the files of the release in use, the previous one, makes each container of the new
// version anew before it starts any, and the web server waits for a Forgejo that cannot read its data.
test('asks before it takes the backup in where the site was started by hand and saved on, though its web server was made anew since and never started', async () => {
  const { state, run, konzilo, saved, save } = await stoppedBack();
  await run('konzilo compose start');
  save('on the site started by hand');
  await konzilo('konzilo compose up --detach');
  assert.equal(JSON.parse(readFileSync(join(state, 'containers.json'), 'utf8')).find(({ Service }) => Service === 'web').State, 'created');
  const { status, said } = await konzilo('konzilo start');
  assert.deepEqual(saved(), NOT_FORGOTTEN, said);
  assert.equal(status, 1, said);
});

test('asks likewise where the site was started by hand, saved on and stopped again, whatever the server\'s clock was set to meanwhile', async () => {
  const { say, run, konzilo, saved, save } = await stoppedBack();
  say({ clock: -300_000 });
  await run('konzilo compose start');
  save('on the site started by hand');
  await run('konzilo compose stop');
  say({});
  const { status, said } = await konzilo('konzilo start');
  assert.deepEqual(saved(), NOT_FORGOTTEN, said);
  assert.equal(status, 1, said);
});
