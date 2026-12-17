// `konzilo restore` (ADR 0099): what it is asked, read from its arguments, and the snapshot it
// takes, the newest unless one is named by its ID or the start of it; and, with the project's
// Docker stood in for, every purge made since made again before the site and its release go live,
// those not yet sent to the destination among them, and a failure that leaves the site stopped.

import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { PassThrough, Readable } from 'node:stream';
import { text } from 'node:stream/consumers';
import { test } from 'node:test';

import { restoreRequest, UsageError } from '../src/archive/command.js';
import { restoreSaid, RestoreRefusal, restoreSite, shownMoment, snapshotChosen } from '../src/archive/restore.js';

test('restores the newest snapshot of the first destination unless told otherwise', () => {
  assert.deepEqual(restoreRequest([]), { list: false, destination: 1, replace: false, snapshot: undefined });
  assert.deepEqual(restoreRequest(['--destination', '2', '--replace', 'a1b2c3d4']), { list: false, destination: 2, replace: true, snapshot: 'a1b2c3d4' });
  assert.deepEqual(restoreRequest(['--list', '--destination=3']), { list: true, destination: 3, replace: false, snapshot: undefined });
});

test('refuses what it cannot take, saying what to give instead', () => {
  for (const [args, said] of [
    [['--destination', '0'], /1 to 3/],
    [['--destination', 'offsite'], /1 to 3/],
    [['latest'], /no snapshot's ID/],
    [['a1b2c3d4', 'e5f6a7b8'], /one snapshot/],
    [['--list', 'a1b2c3d4'], /--list lists the snapshots and restores none/],
    [['--passphrase'], /unknown option/],
  ]) assert.throws(() => restoreRequest(args), (error) => error instanceof UsageError && said.test(error.message), args.join(' '));
});

test('takes the newest snapshot, or the one its ID names, and refuses one it does not hold', () => {
  const snapshots = [{ id: 'a1b2c3d4e5f6', short: 'a1b2c3d4', time: '2026-12-16T03:00:01Z' }, { id: 'a1ffffffffff', short: 'a1ffffff', time: '2026-12-17T03:00:01Z' }];
  assert.equal(snapshotChosen(snapshots).snapshot.id, 'a1ffffffffff');
  assert.equal(snapshotChosen(snapshots, 'a1b2').snapshot.id, 'a1b2c3d4e5f6');
  assert.match(snapshotChosen(snapshots, 'a1').refused, /several snapshots whose ID begins a1/);
  assert.match(snapshotChosen(snapshots, 'ffff').refused, /holds no snapshot ffff: its snapshots are a1b2c3d4, a1ffffff/);
  assert.equal(snapshotChosen([]).refused, 'holds no backup of this site yet');
});

// A backup destination on a disk of the server's own may be a volume the project names and did not
// make, which neither an import nor a restore that replaces the project's data removes.
test('leaves out of the project\'s volumes one it did not make, which no import removes', async () => {
  const { projectOf } = await import('../src/archive/compose-project.js');
  const config = {
    name: 'acme',
    services: { seed: { environment: { KONZILO_SITE: 'acme' } }, forgejo: { image: 'data.forgejo.org/forgejo/forgejo:17.0.2-rootless@sha256:39362ab93a94c0c9b8b330d2a877ddbb3f02fa8c0cba1b8d686d437b39f36a04' }, builder: { image: 'konzilo-builder:acme', environment: {} } },
    volumes: { 'forgejo-data': { name: 'acme_forgejo-data' }, destination: { name: 'backups-on-a-disk', external: true } },
  };
  assert.deepEqual(projectOf(config).volumes, { 'forgejo-data': 'acme_forgejo-data' });
});

test('says when a snapshot was taken as an archive\'s manifest says it, to the second, where restic gives nanoseconds', () => {
  assert.equal(shownMoment('2026-12-17T13:02:20.567311442Z'), '2026-12-17T13:02:20Z');
  assert.equal(shownMoment('2026-12-17T14:02:20.5+01:00'), '2026-12-17T13:02:20Z');
});

// A purge as a destination's record holds it.
const purge = (id, done, passage) => ({ id, at: done, done, by: { login: 'anna', name: 'Anna' }, request: { passage } });
const SNAPSHOT = { id: 'a1b2c3d4e5f6', short: 'a1b2c3d4', time: '2026-12-17T03:00:01.734Z' };

// The project's Docker, each call noted in `calls`: the backup's program answering `answers` by
// its command, or failing, saying `fails`, and the purge's `again` by `again(record)`.
function dockerOf({ held = [], answers = {}, fails = {}, again = () => ({ made: [], found: [] }) }) {
  const calls = [];
  const program = (service) => (args) => {
    const child = new EventEmitter();
    child.stdin = new PassThrough();
    child.stderr = new PassThrough();
    const input = text(child.stdin);
    calls.push({ service, args, input });
    child.stdout = Readable.from((async function* written() {
      yield Buffer.from(answers[args[0]] ?? '');
      setImmediate(() => {
        child.stderr.end(fails[args[0]] ?? '');
        child.emit('close', fails[args[0]] ? 1 : 0);
      });
    })());
    return child;
  };
  return {
    calls,
    project: () => ({ name: 'acme', site: 'acme', volumes: { state: 'acme_state', 'site-public': 'acme_site-public', 'purges-made': 'acme_purges-made' }, images: { core: 'konzilo-builder:acme' } }),
    existing: () => held,
    backup: program('backup'),
    collect: program('collect'),
    compose: (...args) => calls.push({ compose: args }),
    run: ({ command }) => calls.push({ run: command.join(' ') }),
    runService(service, command, { input }) {
      calls.push({ runService: service, command: command.at(-1), input: JSON.parse(input) });
      return `${JSON.stringify(again(JSON.parse(input)))}\n`;
    },
  };
}

const answering = (record, unsent = { purges: [] }) => ({
  snapshots: JSON.stringify({ destination: '/destination/restic', snapshots: [SNAPSHOT] }),
  dump: 'the archive',
  purges: JSON.stringify(record),
  unsent: JSON.stringify(unsent),
});
const imported = async () => ({ site: 'acme' });
const order = (calls) => calls.map((call) => call.run ? 'release taken away' : call.compose ? `compose ${call.compose.join(' ')}` : call.runService ? `${call.runService} ${call.command}` : `${call.service} ${call.args[0]}`);

test('takes the release in use away before Forgejo starts where a purge was made since the snapshot, and makes each again', async () => {
  const since = purge('p-2', '2026-12-17T03:00:01.200Z', 'Ebba Svensson');
  const docker = dockerOf({ answers: answering({ purges: [purge('p-1', '2026-12-16T09:00:00Z', 'Old'), since] }), again: () => ({ made: [{ at: since.at, by: since.by, passage: true }], found: [] }) });
  const restored = await restoreSite({ folder: '/srv/acme', docker, importArchive: imported });
  assert.deepEqual(order(docker.calls), ['backup snapshots', 'backup dump', 'backup purges', 'release taken away', 'compose up --detach --wait forgejo', 'purge again'], 'a purge in the snapshot\'s second counts as made since it');
  assert.equal(restored.made.length, 1);
});

test('joins the purges not yet sent to the destination to its record, and hands them over again after the import', async () => {
  const unsent = purge('p-3', '2026-12-17T05:00:00Z', 'Ines');
  const docker = dockerOf({ held: ['acme_forgejo-data'], answers: answering({ purges: [] }, { purges: [unsent] }) });
  await restoreSite({ folder: '/srv/acme', replace: true, docker, importArchive: imported });
  assert.deepEqual(order(docker.calls), ['backup snapshots', 'backup dump', 'collect unsent', 'backup purges', 'collect keep-unsent', 'release taken away', 'compose up --detach --wait forgejo', 'purge again']);
  assert.deepEqual(docker.calls.find((call) => call.runService).input.purges.map(({ id }) => id), ['p-3'], 'made again');
  assert.deepEqual(JSON.parse(await docker.calls.find((call) => call.args?.[0] === 'keep-unsent').input).purges.map(({ id }) => id), ['p-3'], 'and sent to the destinations later');
});

test('fails, saying so, and leaves the site stopped where a purge cannot be made again', async () => {
  const docker = dockerOf({ answers: answering({ purges: [purge('p-2', '2026-12-17T04:00:00Z', 'Ebba Svensson')] }), again: () => {
    throw new Error('Forgejo answered 500');
  } });
  await assert.rejects(restoreSite({ folder: '/srv/acme', docker, importArchive: imported }), (error) => error instanceof RestoreRefusal && /could not all be made again, so the site may hold what they took: Forgejo answered 500\. The site is left stopped/.test(error.message));
  assert.deepEqual(order(docker.calls).slice(-4), ['release taken away', 'compose up --detach --wait forgejo', 'purge again', 'compose stop']);
});

test('reads the whole snapshot before it takes anything of the project\'s in, and changes nothing where it cannot read it', async () => {
  const docker = dockerOf({ held: ['acme_forgejo-data'], answers: answering({ purges: [] }), fails: { dump: 'Fatal: unable to open repository at sftp:backup@example.net:/site\n' } });
  let taken = false;
  await assert.rejects(restoreSite({ folder: '/srv/acme', replace: true, docker, importArchive: async () => {
    taken = true;
  } }), /unable to open repository/);
  assert.equal(taken, false, 'nothing taken down or in');
  assert.deepEqual(order(docker.calls), ['backup snapshots', 'backup dump']);
});

test('says which snapshot it restored and each purge it made again, each moment as an archive\'s manifest says one', () => {
  const restored = {
    manifest: { site: 'acme' },
    snapshot: SNAPSHOT,
    made: [{ at: '2026-12-17T10:00:00.000Z', by: { login: 'anna', name: 'Anna Andersson' }, path: 'articles/a0c000000002.md' }],
    found: [{ at: '2026-12-17T11:00:00.000Z', by: { login: 'ebba', name: 'ebba' }, passage: true }],
  };
  assert.deepEqual(restoreSaid(restored, 1), [
    'restored the site acme from the snapshot a1b2c3d4 of destination 1, taken 2026-12-17T03:00:01Z',
    'made again the purge of articles/a0c000000002.md, asked for by Anna Andersson (anna) at 2026-12-17T10:00:00Z',
    'found nothing of the purge of a passage, asked for by ebba at 2026-12-17T11:00:00Z, in the snapshot',
    'start it with: docker compose up --wait',
  ]);
  assert.deepEqual(restoreSaid({ ...restored, made: [], found: [] }, 2).slice(1), ['no purge was made since the snapshot', 'start it with: docker compose up --wait']);
});
