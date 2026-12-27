// The states a backup destination may be left in (ADR 0099), each made by restic itself in the
// backup's image, and what the backup's own module then makes of it. backup-destination.test.js runs
// this in a container of that image, a state by its name, and reads what it says as JSON.

import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { createServer, request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { text } from 'node:stream/consumers';

import { byHand, HOUR } from './made-twice.mjs';
import { readySsh, resticOf } from '/konzilo/src/backup/restic.js';

const folder = mkdtempSync(join(tmpdir(), 'destination-states-'));
const KEY = join(folder, 'key');
writeFileSync(KEY, 'the backup\'s own key\n');
const OTHER_KEY = join(folder, 'other-key');
writeFileSync(OTHER_KEY, 'an owner\'s own passphrase\n');
const wait = (ms) => new Promise((go) => setTimeout(go, ms));

const { environmentOf, restic, must, held, archived, heldStill, untilHeld, madeTwice, setBack, setBackUntil, anHourOld } = byHand({ folder, key: KEY });
// Everything a destination holds but its locks, by path and digest.
const contentsOf = (repository) => Object.fromEntries(readdirSync(repository, { recursive: true }).filter((path) => statSync(join(repository, path)).isFile()).sort().map((path) => [path, createHash('sha256').update(readFileSync(join(repository, path))).digest('hex')]));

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
// Sets back when the file `path` of the destination's was written by `ms`.
const setBackFile = (repository, path, ms) => utimesSync(join(repository, path), new Date(Date.now() - ms), new Date(Date.now() - ms));
const failed = (work) => work.then(() => null, ({ reason, message }) => ({ reason, message }));
const place = (name) => join(folder, name);

const STATES = {
  // The wrong key tried first, so that nothing opens it, with an archive and a purge's note the wrong
  // key wrote, and the lock of a restic that was killed as it wrote by it, most of an hour ago.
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
    for (const id of held(repository, 'locks')) setBackFile(repository, `locks/${id}`, HOUR - 60_000);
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
    // There the owner's key begins as the right one does, which restic says nothing of; and then
    // otherwise, where the keys cannot be listed.
    const alike = setBackUntil(copy, owners, (id) => id[0] === other.right[0]);
    const restored = (await ownOf(copy).snapshots()).length;
    setBackUntil(copy, alike, (id) => id[0] !== other.right[0]);
    const guessed = (await ownOf(copy, { rclone: 'no-such-program' }).snapshots()).length;
    const told = [];
    const own = ownOf(repository, { told });
    const opened = await own.ready();
    const snapshots = (await own.snapshots()).length;
    const later = [];
    const after = await backedUp(repository, ownOf(repository, { told: later }));
    return { keys: { ...keys, owners }, copied: { restored, guessed, keys: held(copy, 'keys').length, wrong: other.wrong }, told, opened, snapshots, later, after, ownersOpens: restic(repository, ['snapshots'], { key: OTHER_KEY }).status };
  },
  // A destination a year old, whose configuration and key another restic then wrote over a storage that
  // showed itself empty, and backed up to; and what of it reads again once its own configuration is put
  // back in a copy, and what is newer than the other's is moved away there, as the guide says.
  async 'replaced'() {
    const YEAR = 360 * 24 * HOUR;
    const [repository, meanwhile, copy] = ['repository', 'meanwhile', 'copy'].map(place);
    must(repository, ['init', '--quiet']);
    for (const day of ['2026-01-01', '2026-06-01', '2026-12-01']) archived(repository, `the archive of ${day}`, { time: `${day} 03:00:00` });
    const old = setBack(repository, held(repository, 'keys')[0], YEAR);
    for (const type of ['index', 'snapshots']) for (const id of held(repository, type)) setBackFile(repository, `${type}/${id}`, YEAR);
    const configuration = readFileSync(join(repository, 'config'));
    must(meanwhile, ['init', '--quiet']);
    archived(meanwhile, 'an archive of the time between');
    setBack(meanwhile, held(meanwhile, 'keys')[0], HOUR);
    rmSync(join(repository, 'config'), { force: true });
    cpSync(meanwhile, repository, { recursive: true, preserveTimestamps: true });
    const untouched = contentsOf(repository);
    const told = [];
    const own = ownOf(repository, { told });
    const refused = [await failed(own.look()), await failed(own.ready())];
    const same = JSON.stringify(contentsOf(repository)) === JSON.stringify(untouched);
    cpSync(repository, copy, { recursive: true, preserveTimestamps: true });
    const replaced = statSync(join(copy, 'config')).mtimeMs;
    rmSync(join(copy, 'config'), { force: true });
    writeFileSync(join(copy, 'config'), configuration);
    for (const type of ['index', 'snapshots']) for (const id of held(copy, type)) if (statSync(join(copy, type, id)).mtimeMs >= replaced) rmSync(join(copy, type, id), { force: true });
    const again = (await ownOf(copy).snapshots()).map(({ time }) => time.slice(0, 10));
    return { old, refused, told, same, again };
  },
  // Two sites that made it at once, one of which goes on with a long backup by the wrong key as the
  // other looks at it.
  async 'still written to'() {
    const repository = place('repository');
    let long;
    let over;
    const keys = anHourOld(repository, await madeTwice(repository, async () => {
      long = spawn('restic', ['backup', '--quiet', '--stdin', '--stdin-filename', 'one.konzilo', '--host', 'one', '--tag', 'konzilo-archive'], { env: environmentOf(repository), stdio: ['pipe', 'ignore', 'ignore'] });
      over = new Promise((go) => long.on('close', go));
      long.stdin.write('the first part');
      while (held(repository, 'locks').length === 0) await wait(20);
    }), { wrongFirst: false });
    const known = {};
    const refused = await failed(ownOf(repository, { known }).ready());
    const kept = held(repository, 'keys').length;
    long.stdin.end(' and the last');
    await over;
    const lost = held(repository, 'snapshots');
    const told = [];
    const after = await backedUp(repository, ownOf(repository, { known, told }));
    return { keys, refused, kept, lost, told, after };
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
    let sites;
    const came = await untilHeld(both, async (ms) => {
      sites = ['one', 'two'].map((site) => ownOf(both, { site, cache: place(`cache-${site}-${ms}`), settles: 5000 }));
      const each = await Promise.all(sites.map(async (own, at) => {
        await wait(at * ms);
        return own.ready();
      }));
      return held(both, 'keys').length === 2 ? each : null;
    });
    writeFileSync(place('archive'), 'an archive');
    for (const own of sites) await own.send(place('archive'), { time: new Date() });
    const read = [];
    for (const own of sites) read.push((await own.snapshots()).length);

    const killed = place('killed');
    const { own, ready } = await untilHeld(killed, async (ms) => {
      const orphan = await heldStill(killed, ms);
      const next = ownOf(killed, { settles: 5000 });
      const began = next.ready();
      await wait(2500);
      const wentOn = await orphan.goesOn();
      const made = await began;
      return wentOn && held(killed, 'keys').length === 2 ? { own: next, ready: made } : null;
    });
    const right = held(killed, 'keys').find((id) => restic(killed, ['--key-hint', id, 'list', 'keys', '--no-lock']).status === 0);
    const after = await backedUp(killed, own, { hint: ['--key-hint', right] });
    return { came: came.sort(), read, keys: held(both, 'keys').length, killed: { ...after, ready, keys: after.keys.length } };
  },
  // One that holds a key and nothing else, reached in each way its files are, and what an ordinary
  // backup to one with one key asks a server for.
  async 'each kind'() {
    const served = place('served');
    mkdirSync(join(served, 'bucket'), { recursive: true });
    for (const name of ['host', 'client']) spawnSync('ssh-keygen', ['-q', '-t', 'ed25519', '-N', '', '-f', place(`ssh-${name}`)]);
    writeFileSync(place('known-hosts'), `[127.0.0.1]:8103 ${readFileSync(place('ssh-host.pub'), 'utf8')}`);
    await readySsh({ home: folder, sshKey: place('ssh-client'), knownHosts: place('known-hosts') });
    // One for each kind that two made at once, with a snapshot nothing reads: made before the servers
    // start, since rclone's keep what a folder held as they first listed it.
    const twice = place('twice');
    const { wrong } = anHourOld(twice, await madeTwice(twice, () => archived(twice, 'the first archive')), { wrongFirst: false });
    for (const path of ['rest', 'bucket/site', 'sftp', 'rclone', 'own-remote']) cpSync(twice, join(served, `${path}-twice`), { recursive: true, preserveTimestamps: true });
    const serve = (...args) => spawn('rclone', ['serve', ...args, served], { stdio: 'ignore', env: { PATH: process.env.PATH, HOME: folder, RCLONE_CONFIG: '/dev/null' } });
    const servers = [
      serve('restic', '--addr', '127.0.0.1:8101'),
      serve('s3', '--addr', '127.0.0.1:8102', '--auth-key', 'an-id,a-secret'),
      serve('sftp', '--addr', '127.0.0.1:8103', '--key', place('ssh-host'), '--authorized-keys', place('ssh-client.pub')),
      serve('sftp', '--addr', '127.0.0.1:8104', '--key', place('ssh-host'), '--user', 'anna', '--pass', 'a-secret'),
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
      // One that makes its remote itself, its password as rclone writes one in its settings.
      ownRemote: [`rclone::sftp,host=127.0.0.1,port=8104,user=anna,pass=${spawnSync('rclone', ['obscure', 'a-secret'], { encoding: 'utf8', env: { PATH: process.env.PATH, HOME: folder } }).stdout.trim()}:/own-remote`, 'own-remote'],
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
      // A REST server's protocol says of no snapshot when it was written.
      const mended = {};
      for (const [kind, [repository, path, variables]] of Object.entries(kinds)) {
        const at = repository.replace(/\/$/, '');
        const told = [];
        const refused = await failed(ownOf(`${at}-twice`, { variables, told }).ready());
        mended[kind] = { refused: refused?.reason ?? null, why: /cannot be told from here/.test(refused?.message), wrong: held(join(served, `${path}-twice`), 'keys').includes(wrong), lost: told.filter((one) => one.lost).length };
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
      return { made, mended, calls: readFileSync(calls, 'utf8').trim().split('\n'), keysListed: asked.filter((one) => one === 'GET /rest/keys/').length, requests: asked.length };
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
  // The mending killed after each of restic's calls in turn, and done again: a few at once, each a
  // process of its own, until one is let through whole.
  async 'stopped'() {
    const from = place('from');
    const keys = anHourOld(from, await madeTwice(from, () => archived(from, 'the first archive')), { wrongFirst: false });
    const stops = [];
    for (let after = 1; after < 40 && !stops.some(({ killed }) => !killed); after += 4) {
      stops.push(...await Promise.all([0, 1, 2, 3].map(async (more) => {
        const child = spawn(process.execPath, [import.meta.filename, 'stopped after', from, String(after + more), keys.right], { stdio: ['ignore', 'pipe', 'inherit'] });
        return JSON.parse(await text(child.stdout));
      })));
    }
    // Those told to stop after the last call were let through.
    return stops.slice(0, stops.findIndex(({ killed }) => !killed) + 1);
  },
  // A copy of `from` whose mending is killed after `after` calls, and which the next backup mends.
  async 'stopped after'(from, after, right) {
    const repository = place('repository');
    cpSync(from, repository, { recursive: true });
    writeFileSync(place('left'), after);
    const run = spawnSync(process.execPath, ['--input-type=module', '-e', `
      import { resticOf } from '/konzilo/src/backup/restic.js';
      await resticOf(${JSON.stringify({ repository, key: KEY, cache: join(folder, 'cache'), home: folder, site: 'acme', settles: 0, command: KILLS, variables: { STOPS_AFTER: place('left') } })}).ready();
    `], { encoding: 'utf8' });
    if (run.signal !== 'SIGKILL' && run.status !== 0) throw new Error(`the mending failed: ${run.stderr}`);
    const opens = restic(repository, ['--key-hint', right, 'list', 'keys', '--no-lock']).status === 0;
    const done = await backedUp(repository, ownOf(repository));
    return { killed: run.signal === 'SIGKILL', opens, ...done, keys: done.keys.length === 1 && done.keys[0] === right };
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
  process.stdout.write(JSON.stringify(await STATES[process.argv[2]](...process.argv.slice(3))));
} finally {
  rmSync(folder, { recursive: true, force: true });
}
process.exit(0);
