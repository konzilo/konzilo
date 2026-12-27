// The states a backup destination may be left in (ADR 0099), each made by restic itself in the
// backup's image, and what the backup's own module then makes of it. backup-destination.test.js runs
// this in a container of that image, a state by its name, and reads what it says as JSON.
//
// restic makes a repository as it is told, locking nothing: it looks for one, finds none, writes a
// key and then the configuration. One that is held still between its look and its key, while another
// makes the repository, is two that made it at once, as often as it is tried. When a key was made
// stands in its file beside what the password opens, and the file goes by its digest, so that one
// made now is one made an hour ago with that moment set back and its name made anew.

import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer, request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { text } from 'node:stream/consumers';

import { readySsh, resticOf } from '/konzilo/src/backup/restic.js';

const folder = mkdtempSync(join(tmpdir(), 'destination-states-'));
const KEY = join(folder, 'key');
writeFileSync(KEY, 'the backup\'s own key\n');
const OTHER_KEY = join(folder, 'other-key');
writeFileSync(OTHER_KEY, 'an owner\'s own passphrase\n');
const HOUR = 3_600_000;
const wait = (ms) => new Promise((go) => setTimeout(go, ms));

const environmentOf = (repository, key = KEY) => ({ PATH: process.env.PATH, HOME: folder, TZ: 'UTC', RESTIC_REPOSITORY: repository, RESTIC_PASSWORD_FILE: key, RESTIC_CACHE_DIR: join(folder, 'restic-cache') });
const restic = (repository, args, { input = '', key } = {}) => spawnSync('restic', args, { env: environmentOf(repository, key), input, encoding: 'utf8' });
const must = (repository, args, options) => {
  const done = restic(repository, args, options);
  if (done.status !== 0) throw new Error(`restic ${args.join(' ')}: ${done.stderr}`);
  return done.stdout;
};
const held = (repository, type) => (existsSync(join(repository, type)) ? readdirSync(join(repository, type)) : []);
// Everything a destination holds but its locks, by path and digest.
const contentsOf = (repository) => Object.fromEntries(readdirSync(repository, { recursive: true }).filter((path) => statSync(join(repository, path)).isFile()).sort().map((path) => [path, createHash('sha256').update(readFileSync(join(repository, path))).digest('hex')]));
const archived = (repository, words, { hint = [], tag = 'konzilo-archive', name = 'acme.konzilo', time = '2026-12-01 03:00:01' } = {}) => must(repository, [...hint, 'backup', '--quiet', '--tag', tag, '--host', 'acme', '--time', time, '--stdin', '--stdin-filename', name], { input: words });

// Two that make the repository at once: the first makes it whole, `between()` runs, and the second,
// which had found none, then writes a key and a configuration of its own; gives { wrong, right },
// the keys' IDs, of which the second opens the configuration.
async function madeTwice(repository, between = () => {}) {
  const second = spawn('restic', ['init', '--quiet'], { env: environmentOf(repository), stdio: 'ignore' });
  const ended = new Promise((go) => second.on('close', go));
  await wait(200);
  second.kill('SIGSTOP');
  if (held(repository, 'keys').length > 0) throw new Error('the second had written its key before it was held');
  must(repository, ['init', '--quiet']);
  const [wrong] = held(repository, 'keys');
  await between();
  second.kill('SIGCONT');
  if (await ended !== 0) throw new Error('the second did not make it');
  return { wrong, right: held(repository, 'keys').find((id) => id !== wrong) };
}

// Sets back when the key `id` was made by `ms`, and gives its new ID.
function setBack(repository, id, ms) {
  const file = join(repository, 'keys', id);
  const key = JSON.parse(readFileSync(file, 'utf8'));
  key.created = new Date(Date.parse(key.created) - ms).toISOString();
  const bytes = JSON.stringify(key);
  const name = createHash('sha256').update(bytes).digest('hex');
  rmSync(file, { force: true });
  writeFileSync(join(repository, 'keys', name), bytes);
  return name;
}

// The same destination with both keys made an hour ago and more, listed so that restic tries the
// wrong one first, or not, as `wrongFirst` says.
function anHourOld(repository, { wrong, right }, { wrongFirst }) {
  const kept = setBack(repository, right, HOUR);
  for (let id = wrong, tries = 1; tries < 200; tries += 1) {
    id = setBack(repository, id, tries === 1 ? HOUR : 1000);
    if ((restic(repository, ['list', 'keys', '--no-lock']).status !== 0) === wrongFirst) return { wrong: id, right: kept };
  }
  throw new Error('restic never tried the keys in that order');
}

// The backup's own module for `repository`, for the site `site`, with what it tells of its keys.
const ownOf = (repository, { site = 'acme', cache = join(folder, 'cache'), told = [], settles = 0, ...rest } = {}) => resticOf({ repository, key: KEY, cache, home: folder, site, settles, onKeys: (one) => told.push(one), ...rest });
// A backup as the program makes one, with restic's own check of the destination after it, and the
// archive read back.
async function backedUp(repository, own, { hint = [] } = {}) {
  const words = 'the site\'s archive';
  const file = join(folder, 'archive');
  writeFileSync(file, words);
  await own.ready();
  const { snapshot } = await own.send(file, { time: new Date() });
  await own.forget({ last: 1 });
  const out = new PassThrough();
  const read = text(out);
  await own.dump(snapshot, out);
  out.end();
  const check = restic(repository, [...hint, 'check', '--read-data']);
  return { read: await read === words, check: check.status === 0 ? 'whole' : `${check.stdout}${check.stderr}`, keys: held(repository, 'keys') };
}
const failed = (work) => work.then(() => null, ({ reason, message }) => ({ reason, message }));
const place = (name) => join(folder, name);

const STATES = {
  // The wrong key tried first, so that nothing opens it, with an archive and a purge's note the wrong
  // key wrote, and the lock of a restic that was killed as it wrote by it.
  async 'wrong first'() {
    const repository = place('repository');
    const keys = anHourOld(repository, await madeTwice(repository, async () => {
      archived(repository, 'the first archive');
      archived(repository, '{}', { tag: 'konzilo-purge', name: 'purge-p-1.json' });
      const killed = spawn('restic', ['backup', '--quiet', '--stdin'], { env: environmentOf(repository), stdio: ['pipe', 'ignore', 'ignore'] });
      while (held(repository, 'locks').length === 0) await wait(20);
      killed.kill('SIGKILL');
      await new Promise((go) => killed.on('close', go));
    }), { wrongFirst: true });
    const lost = held(repository, 'snapshots');
    const before = restic(repository, ['snapshots']).stderr;
    const told = [];
    const after = await backedUp(repository, ownOf(repository, { told }));
    return { keys, lost: lost.sort(), before, told, after };
  },
  // The right key tried first, so that backups went through, beside a key of an owner's own.
  async 'right first'() {
    const repository = place('repository');
    const { wrong, right } = await madeTwice(repository);
    const hint = ['--key-hint', right];
    archived(repository, 'an archive of the right key\'s', { hint });
    must(repository, [...hint, 'key', 'add', '--new-password-file', OTHER_KEY]);
    const owners = held(repository, 'keys').find((id) => ![wrong, right].includes(id));
    const keys = anHourOld(repository, { wrong, right }, { wrongFirst: false });
    // The same folder on another disk, which lists its keys in another order.
    const copy = place('copy');
    cpSync(repository, copy, { recursive: true });
    const other = anHourOld(copy, keys, { wrongFirst: true });
    const restored = (await ownOf(copy).snapshots()).length;
    const told = [];
    const own = ownOf(repository, { told });
    const opened = await own.ready();
    const snapshots = (await own.snapshots()).length;
    const later = [];
    const after = await backedUp(repository, ownOf(repository, { told: later }));
    return { keys: { ...keys, owners }, copied: { restored, keys: held(copy, 'keys').length, wrong: other.wrong }, told, opened, snapshots, later, after, ownersOpens: restic(repository, ['snapshots'], { key: OTHER_KEY }).status };
  },
  // No key opens the configuration, which is damaged, whatever its keys.
  async 'none opens'() {
    const repository = place('repository');
    await madeTwice(repository);
    const configuration = readFileSync(join(repository, 'config'));
    configuration[40] ^= 1;
    rmSync(join(repository, 'config'), { force: true });
    writeFileSync(join(repository, 'config'), configuration);
    const untouched = contentsOf(repository);
    const known = {};
    const first = await failed(ownOf(repository, { known }).ready());
    const started = Date.now();
    const again = await failed(ownOf(repository, { known }).ready());
    return { first, again, took: Date.now() - started, same: JSON.stringify(contentsOf(repository)) === JSON.stringify(untouched) };
  },
  // A wrong key whose maker may still run, so that its configuration may come after this look.
  async 'just made'() {
    const repository = place('repository');
    const { wrong, right } = await madeTwice(repository);
    const told = [];
    const after = await backedUp(repository, ownOf(repository, { told }), { hint: ['--key-hint', right] });
    return { wrong, right, told, after };
  },
  // One stopped between its key and its configuration, with nothing else, with something else, and
  // with a key of somebody else's.
  async 'keys alone'() {
    const made = (name, { ago = HOUR, key } = {}) => {
      const repository = place(name);
      must(repository, ['init', '--quiet'], { key });
      rmSync(join(repository, 'config'), { force: true });
      if (ago > 0) setBack(repository, held(repository, 'keys')[0], ago);
      return repository;
    };
    const alone = made('alone');
    const [left] = held(alone, 'keys');
    const told = [];
    const after = await backedUp(alone, ownOf(alone, { told }));
    const more = made('more');
    writeFileSync(join(more, 'snapshots', 'a'.repeat(64)), 'what somebody has');
    const others = made('others', { key: OTHER_KEY });
    const untouched = [more, others].map(contentsOf);
    const refused = [await failed(ownOf(more).ready()), await failed(ownOf(others).ready())];
    // One whose maker goes on after a while, as over a slow connection.
    const slow = made('slow', { ago: 0 });
    must(place('elsewhere'), ['init', '--quiet']);
    const waited = [];
    const own = ownOf(slow, { onWait: (one) => waited.push(one) });
    const ready = own.ready();
    await wait(1500);
    for (const id of held(slow, 'keys')) rmSync(join(slow, 'keys', id), { force: true });
    for (const id of held(place('elsewhere'), 'keys')) copyFileSync(join(place('elsewhere'), 'keys', id), join(slow, 'keys', id));
    copyFileSync(join(place('elsewhere'), 'config'), join(slow, 'config'));
    return { left, told, after, refused, same: [more, others].every((one, at) => JSON.stringify(contentsOf(one)) === JSON.stringify(untouched[at])), slow: { ready: await ready, waited, keys: held(slow, 'keys').length } };
  },
  // Two sites that share a destination neither has made, each with a lock of its own, and a run that
  // was killed while its restic made one, which goes on.
  async 'made at once'() {
    const both = place('both');
    const sites = ['one', 'two'].map((site) => ownOf(both, { site, cache: place(`cache-${site}`), settles: 5000 }));
    const came = await Promise.all(sites.map(async (own, at) => {
      await wait(at * 300);
      return own.ready();
    }));
    const file = place('archive');
    writeFileSync(file, 'an archive');
    for (const own of sites) await own.send(file, { time: new Date() });
    const read = [];
    for (const own of sites) read.push((await own.snapshots()).length);

    const killed = place('killed');
    const orphan = spawn('restic', ['init', '--quiet'], { env: environmentOf(killed), stdio: 'ignore' });
    const ended = new Promise((go) => orphan.on('close', go));
    await wait(200);
    orphan.kill('SIGSTOP');
    const own = ownOf(killed, { settles: 5000 });
    const ready = own.ready();
    await wait(2500);
    orphan.kill('SIGCONT');
    await ended;
    const came2 = await ready;
    const right = held(killed, 'keys').find((id) => restic(killed, ['--key-hint', id, 'list', 'keys', '--no-lock']).status === 0);
    const after = await backedUp(killed, own, { hint: ['--key-hint', right] });
    return { came: came.sort(), read, keys: held(both, 'keys').length, killed: { ...after, ready: came2, keys: after.keys.length } };
  },
  // One that holds a key and nothing else, reached in each way its files are, and what an ordinary
  // backup to one with one key asks a server for.
  async 'each kind'() {
    const served = place('served');
    mkdirSync(join(served, 'bucket'), { recursive: true });
    for (const name of ['host', 'client']) spawnSync('ssh-keygen', ['-q', '-t', 'ed25519', '-N', '', '-f', place(`ssh-${name}`)]);
    writeFileSync(place('known-hosts'), `[127.0.0.1]:8103 ${readFileSync(place('ssh-host.pub'), 'utf8')}`);
    await readySsh({ home: folder, sshKey: place('ssh-client'), knownHosts: place('known-hosts') });
    const serve = (...args) => spawn('rclone', ['serve', ...args, served], { stdio: 'ignore', env: { PATH: process.env.PATH, HOME: folder, RCLONE_CONFIG: '/dev/null' } });
    const servers = [
      serve('restic', '--addr', '127.0.0.1:8101'),
      serve('s3', '--addr', '127.0.0.1:8102', '--auth-key', 'an-id,a-secret'),
      serve('sftp', '--addr', '127.0.0.1:8103', '--key', place('ssh-host'), '--authorized-keys', place('ssh-client.pub')),
    ];
    // Each request the REST server is asked, counted on its way.
    let asked = [];
    const counted = createServer((question, answer) => {
      asked.push(`${question.method} ${question.url.replace(/[0-9a-f]{64}/, '<ID>')}`);
      question.pipe(request({ host: '127.0.0.1', port: 8101, path: question.url, method: question.method, headers: question.headers }, (from) => {
        answer.writeHead(from.statusCode, from.headers);
        from.pipe(answer);
      }));
    }).listen(8100, '127.0.0.1');
    await wait(2000);
    const kinds = {
      rest: ['rest:http://127.0.0.1:8100/rest/', 'rest'],
      s3: ['s3:http://127.0.0.1:8102/bucket/site', 'bucket/site', { AWS_ACCESS_KEY_ID: 'an-id', AWS_SECRET_ACCESS_KEY: 'a-secret' }],
      sftp: ['sftp://anna@127.0.0.1:8103//sftp', 'sftp'],
      rclone: [`rclone:here:${served}/rclone`, 'rclone', { RCLONE_CONFIG_HERE_TYPE: 'local' }],
    };
    const made = {};
    try {
      for (const [kind, [repository, path, variables]] of Object.entries(kinds)) {
        const root = join(served, path);
        must(root, ['init', '--quiet']);
        rmSync(join(root, 'config'), { force: true });
        const left = setBack(root, held(root, 'keys')[0], HOUR);
        const own = ownOf(repository, { variables });
        const { read, check, keys } = await backedUp(root, own);
        made[kind] = { read, check, keys: keys.length, anew: !keys.includes(left) };
      }
      const file = place('archive');
      const [repository] = kinds.rest;
      const calls = place('calls');
      writeFileSync(calls, '');
      asked = [];
      const own = ownOf(repository, { command: COUNTS, variables: { CALLS: calls } });
      await own.ready();
      await own.send(file, { time: new Date() });
      await own.forget({ last: 1 });
      await own.forgetPurges();
      return { made, calls: readFileSync(calls, 'utf8').trim().split('\n'), keysListed: asked.filter((one) => one === 'GET /rest/keys/').length, requests: asked.length };
    } finally {
      counted.close();
      for (const server of servers) server.kill();
    }
  },
  // The record of purges, which goes with the archives that are older than each, by one listing.
  async 'purges'() {
    const repository = place('repository');
    const own = ownOf(repository);
    await own.ready();
    const purge = (id, done) => ({ id, at: done, done, by: { login: 'anna', name: 'Anna' }, request: { passage: 'a passage' } });
    await own.notePurge(purge('p-1', '2026-12-17T02:00:00Z'));
    await own.forgetPurges();
    const none = (await own.purges()).purges.length;
    writeFileSync(place('archive'), 'an archive');
    await own.send(place('archive'), { time: new Date('2026-12-17T03:00:00Z') });
    await own.notePurge(purge('p-2', '2026-12-17T04:00:00Z'));
    await own.forgetPurges();
    return { none, kept: (await own.purges()).purges.map(({ id }) => id), archives: (await own.snapshots()).length };
  },
  // The mending killed after each of restic's calls in turn, and done again.
  async 'stopped'() {
    const from = place('from');
    const { wrong, right } = await madeTwice(from, () => archived(from, 'the first archive'));
    const keys = anHourOld(from, { wrong, right }, { wrongFirst: false });
    const stops = [];
    for (let after = 1; after < 40; after += 1) {
      const repository = place(`stopped-${after}`);
      cpSync(from, repository, { recursive: true });
      const left = place(`left-${after}`);
      writeFileSync(left, String(after));
      const run = spawnSync(process.execPath, ['--input-type=module', '-e', `
        import { readySsh, resticOf } from '/konzilo/src/backup/restic.js';
        await resticOf(${JSON.stringify({ repository, key: KEY, cache: join(folder, 'cache'), home: folder, site: 'acme', settles: 0, command: KILLS, variables: { STOPS_AFTER: left } })}).ready();
      `], { encoding: 'utf8' });
      const opens = restic(repository, ['--key-hint', keys.right, 'list', 'keys', '--no-lock']).status === 0;
      const done = await backedUp(repository, ownOf(repository));
      stops.push({ killed: run.signal === 'SIGKILL', opens, ...done, keys: done.keys.length === 1 && done.keys[0] === keys.right });
      rmSync(repository, { recursive: true, force: true });
      if (run.status === 0) break;
    }
    return stops;
  },
};

// restic for `stopped`: as itself for as many calls as the file STOPS_AFTER names says, and then it
// kills the program that called it.
const KILLS = join(folder, 'restic-kills');
writeFileSync(KILLS, `#!/usr/bin/env node
const { spawnSync } = require('node:child_process');
const { readFileSync, writeFileSync } = require('node:fs');
const left = Number(readFileSync(process.env.STOPS_AFTER, 'utf8')) - 1;
writeFileSync(process.env.STOPS_AFTER, String(left));
const done = spawnSync('restic', process.argv.slice(2), { stdio: 'inherit' });
if (left === 0) process.kill(process.ppid, 'SIGKILL');
process.exit(done.status ?? 1);
`, { mode: 0o755 });

// And for `each kind`: as itself, each call noted in the file CALLS names.
const COUNTS = join(folder, 'restic-counts');
writeFileSync(COUNTS, `#!/usr/bin/env node
require('node:fs').appendFileSync(process.env.CALLS, process.argv.slice(2).filter((one) => !one.startsWith('-')).slice(0, 1) + '\\n');
process.exit(require('node:child_process').spawnSync('restic', process.argv.slice(2), { stdio: 'inherit' }).status ?? 1);
`, { mode: 0o755 });

try {
  process.stdout.write(JSON.stringify(await STATES[process.argv[2]]()));
} finally {
  rmSync(folder, { recursive: true, force: true });
}
process.exit(0);
