// `konzilo restore` (ADR 0099): what it is asked, read from its arguments, and the snapshot it
// takes, the newest unless one is named by its ID or the start of it; and, with the project's
// Docker stood in for, every purge made since made again before the site and its release go live,
// those not yet sent to the destination among them, which stay where they are, whenever beside it
// the backup notes one at the destination, takes it off the disk or lets the snapshot go; and every
// failure once the import has begun to replace the project's data
// leaving the site stopped, naming the step.

import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { existsSync } from 'node:fs';
import { PassThrough, Readable, Writable } from 'node:stream';
import { text } from 'node:stream/consumers';
import { test } from 'node:test';

import { restoreRequest, UsageError } from '../src/archive/command.js';
import { ImportBroke, ImportRefusal, OtherMajor } from '../src/archive/import.js';
import { restoreSaid, RestoreRefusal, restoreSite, snapshotChosen, snapshotsOf } from '../src/archive/restore.js';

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
  for (const time of ['2026-12-17T13:02:20.567311442Z', '2026-12-17T14:02:20.5+01:00']) {
    const [line] = restoreSaid({ manifest: { site: 'acme' }, snapshot: { id: 'a1b2c3d4e5f6', short: 'a1b2c3d4', time }, made: [], found: [] }, 1);
    assert.match(line, /, taken 2026-12-17T13:02:20Z$/, time);
  }
});

// A purge as a destination's record holds it.
const purge = (id, done, passage) => ({ id, at: done, done, by: { login: 'anna', name: 'Anna' }, request: { passage } });
const SNAPSHOT = { id: 'a1b2c3d4e5f6', short: 'a1b2c3d4', time: '2026-12-17T03:00:01.734Z' };

// The project's Docker, each call noted in `calls`: the backup's program answering `answers` by
// its command, saying `says` meanwhile, or failing, saying `fails`, each read as the call is made, the
// services `running`
// as `compose ps` lists them, and the purge's `again` by `again(record)`. `beforeEach(call)`: what
// happens beside the restore before each call of the backup's program or Compose is answered.
// Where `ended`, each program has ended before it is written to.
function dockerOf({ held = [], answers = {}, says = {}, fails = {}, running = ['purge'], again = () => ({ made: [], found: [] }), beforeEach = () => {}, ended = false }) {
  const calls = [];
  const program = (service) => (args) => {
    beforeEach({ service, args });
    const answer = answers[args[0]] ?? '';
    const failure = fails[args[0]] ?? '';
    const child = new EventEmitter();
    child.stdin = ended ? endedInput() : new PassThrough();
    child.stderr = new PassThrough();
    child.stderr.write(says[args[0]] ?? '');
    const input = ended ? Promise.resolve('') : text(child.stdin);
    calls.push({ service, args, input });
    child.stdout = Readable.from((async function* written() {
      yield Buffer.from(failure ? '' : answer);
      setImmediate(() => {
        child.stderr.end(failure);
        child.emit('close', failure ? 1 : 0);
      });
    })());
    return child;
  };
  return {
    calls,
    project: () => ({ name: 'acme', site: 'acme', volumes: { state: 'acme_state', 'site-public': 'acme_site-public', 'purges-made': 'acme_purges-made' }, images: { core: 'konzilo-builder:acme' } }),
    existing: () => held,
    foldersOf: () => ({ made: [], recorded: [] }),
    aside: () => ({ project: 'acme-reads-1', backup: program('backup'), remove: () => {} }),
    backup: program('backup'),
    collect: program('collect'),
    compose(...args) {
      beforeEach({ compose: args });
      calls.push({ compose: args });
      return args[0] === 'ps' ? `${running.join('\n')}\n` : '';
    },
    run: ({ command }) => calls.push({ run: command.join(' ') }),
    runService(service, command, { input }) {
      calls.push({ runService: service, command: command.at(-1), input: JSON.parse(input) });
      return `${JSON.stringify(again(JSON.parse(input)))}\n`;
    },
  };
}

// A program's standard input once the program has ended: each write fails, as one to a pipe whose
// reader has gone does.
function endedInput() {
  const gone = () => Object.assign(new Error('write EPIPE'), { code: 'EPIPE', syscall: 'write' });
  return new Writable({ write: (chunk, encoding, done) => done(gone()), final: (done) => done(gone()) });
}

const answering = (record, unsent = { purges: [] }) => ({
  snapshots: JSON.stringify({ destination: '/destination/restic', snapshots: [SNAPSHOT] }),
  dump: 'the archive',
  purges: JSON.stringify(record),
  unsent: JSON.stringify(unsent),
});
const imported = async () => ({ site: 'acme' });
const IN_ORDER = /^(?!compose ps)/;
const order = (calls) => calls.map((call) => call.run ? 'release taken away' : call.compose ? `compose ${call.compose.join(' ')}` : call.runService ? `${call.runService} ${call.command}` : `${call.service} ${call.args[0]}`);

test('takes the release in use away before Forgejo starts where a purge was made since the snapshot, and makes each again', async () => {
  const since = purge('p-2', '2026-12-17T03:00:01.200Z', 'Ebba Svensson');
  const docker = dockerOf({ answers: answering({ purges: [purge('p-1', '2026-12-16T09:00:00Z', 'Old'), since] }), again: () => ({ made: [{ at: since.at, by: since.by, passage: true }], found: [] }) });
  const restored = await restoreSite({ folder: '/srv/acme', docker, importArchive: imported });
  assert.deepEqual(order(docker.calls), ['backup snapshots', 'backup purges', 'backup dump', 'release taken away', 'compose up --detach --wait forgejo', 'purge again'], 'a purge in the snapshot\'s second counts as made since it');
  assert.equal(restored.made.length, 1);
});

test('stops the purge\'s program, reads the purges not yet noted at the destination, then its record and the snapshot last, and keeps the purges where they are through the import', async () => {
  const unsent = purge('p-3', '2026-12-17T05:00:00Z', 'Ines');
  const docker = dockerOf({ held: ['acme_forgejo-data'], answers: answering({ purges: [] }, { purges: [unsent] }) });
  const asked = [];
  await restoreSite({ folder: '/srv/acme', replace: true, docker, importArchive: async (given) => asked.push(given) && imported() });
  assert.deepEqual(order(docker.calls).filter((call) => IN_ORDER.test(call)), ['backup snapshots', 'compose stop purge', 'collect unsent', 'backup purges', 'backup dump', 'release taken away', 'compose up --detach --wait forgejo', 'purge again'], 'no purge made between the reading and the import, which removes the purge\'s program');
  assert.deepEqual(asked.map(({ replace, keep }) => ({ replace, keep })), [{ replace: true, keep: ['purges-made', 'purge-control'] }], 'the purges not yet sent kept on disk, for the backup to send, and the one asked for, for the purge\'s program to make');
  assert.deepEqual(docker.calls.find((call) => call.runService).input.purges.map(({ id }) => id), ['p-3'], 'made again');
});

// The project's Docker while the backup goes on running beside the restore, each of its acts at the
// call `at` names, before the restore's call of that number is answered: the purge's program hands
// the purge `made` over, unless it was stopped before; the backup notes it at the destination, and
// takes it off the disk once it has; and the snapshot is let go by its level, and with it the purge,
// which no older snapshot then needs.
function runningBeside({ made, at }) {
  const state = { stopped: false, handed: false, unsent: [], record: [], snapshots: [SNAPSHOT] };
  const acts = {
    made: () => {
      if (state.stopped) return;
      state.handed = true;
      state.unsent.push(made);
    },
    noted: () => state.unsent.includes(made) && state.record.push(made),
    taken: () => state.record.includes(made) && (state.unsent = state.unsent.filter((one) => one !== made)),
    forgotten: () => {
      state.snapshots = [];
      state.record = [];
    },
  };
  let call = 0;
  const docker = dockerOf({
    held: ['acme_forgejo-data'],
    beforeEach({ compose }) {
      for (const [act, number] of Object.entries(at)) if (number === call) acts[act]();
      call += 1;
      if (compose?.[0] === 'stop' && compose[1] === 'purge') state.stopped = true;
    },
    answers: {
      get snapshots() {
        return JSON.stringify({ destination: '/destination/restic', snapshots: state.snapshots });
      },
      dump: 'the archive',
      get purges() {
        return JSON.stringify({ purges: state.record });
      },
      get unsent() {
        return JSON.stringify({ purges: state.unsent });
      },
    },
    fails: {
      get dump() {
        return state.snapshots.length > 0 ? '' : 'Fatal: no matching ID found for prefix "a1b2c3d4e5f6"\n';
      },
    },
  });
  return { docker, state };
}

test('makes again a purge made since the snapshot, whenever beside it the backup notes it at the destination, takes it off the disk, or lets the snapshot go', async () => {
  const made = purge('p-4', '2026-12-17T04:00:00Z', 'Ines');
  // Every call the restore makes before it takes the archive in, and one past them.
  const CALLS = 8;
  const never = Infinity;
  let restored = 0;
  for (let handed = 0; handed < CALLS; handed += 1) {
    for (let noted = handed; noted <= CALLS; noted += 1) {
      for (let taken = noted; taken <= CALLS; taken += 1) {
        for (const forgotten of [never, ...Array.from({ length: CALLS }, (_, call) => call)]) {
          const at = { made: handed, noted, taken, forgotten };
          const { docker, state } = runningBeside({ made, at });
          let imported = false;
          const ok = await restoreSite({ folder: '/srv/acme', replace: true, docker, importArchive: async () => {
            imported = true;
            return { site: 'acme' };
          } }).then(() => true, () => false);
          if (!ok) {
            assert.equal(imported, false, `nothing taken in where it fails: ${JSON.stringify(at)}`);
            continue;
          }
          restored += 1;
          if (!state.handed) continue;
          const again = docker.calls.find((call) => call.runService)?.input.purges.map(({ id }) => id) ?? [];
          assert.deepEqual(again, ['p-4'], `the purge made since the snapshot, made again: ${JSON.stringify(at)}`);
        }
      }
    }
  }
  assert.ok(restored > 0);
});

test('says when it begins to change the project, as the import does, and never where it refuses before', async () => {
  const docker = dockerOf({ held: ['acme_forgejo-data'], answers: answering({ purges: [] }) });
  const said = [];
  await restoreSite({ folder: '/srv/acme', replace: true, docker, changing: () => said.push('changing'), importArchive: async ({ changing }) => {
    said.push('reading the archive');
    changing();
    said.push('replacing the data');
    return { site: 'acme' };
  } });
  assert.deepEqual(said, ['reading the archive', 'changing', 'replacing the data']);
  const refusing = dockerOf({ held: ['acme_forgejo-data'], answers: answering({ purges: [] }) });
  await assert.rejects(restoreSite({ folder: '/srv/acme', docker: refusing, changing: () => assert.fail('nothing changed'), importArchive: imported }), RestoreRefusal);
  // A project that holds nothing is not changed by what reads the destination, which has one of its own.
  const fresh = dockerOf({ answers: answering({ purges: [] }) });
  const seen = [];
  await restoreSite({ folder: '/srv/acme', docker: { ...fresh, backup: () => assert.fail('read in the site\'s project'), aside: (name) => ({ ...fresh.aside(name), remove: () => seen.push('taken away') }) }, chosen: ({ id }) => seen.push(id), changing: () => seen.push('changing'), importArchive: async ({ changing }) => {
    changing();
    return { site: 'acme' };
  } });
  assert.deepEqual(seen, [SNAPSHOT.id, 'taken away', 'changing']);
});

test('takes what it read a destination by away where a signal stops it, the unlocked archive first', async () => {
  const signals = new EventEmitter();
  const ended = [];
  const docker = dockerOf({ answers: answering({ purges: [] }), beforeEach: ({ args }) => args?.[0] === 'dump' && signals.emit('SIGINT', 'SIGINT') });
  let removed = 0;
  // It goes on past the exit here, which ends a process, and finds the folder of the archive gone.
  await assert.rejects(restoreSite({ folder: '/srv/acme', docker: { ...docker, aside: (name) => ({ ...docker.aside(name), remove: () => (removed += 1) }) }, signals, exit: (status) => ended.push([status, removed]), importArchive: imported }), { code: 'ENOENT' });
  assert.deepEqual(ended, [[130, 1]]);
});

test('says what the backup\'s program waits for, such as a destination another program has locked, as it waits, and nothing else that it says', async () => {
  const waiting = 'waiting for the lock another program holds on KONZILO_BACKUP_1, /destination/restic, to go, for 30 minutes at the most';
  const says = { snapshots: `konzilo-backup: ${waiting}\nkonzilo-backup: read the list\n`, dump: `konzilo-backup: ${waiting}\n` };
  const said = [];
  await restoreSite({ folder: '/srv/acme', docker: dockerOf({ answers: answering({ purges: [] }), says }), importArchive: imported, log: (line) => said.push(line) });
  assert.deepEqual([said[0], said[1].startsWith('reading the snapshot'), said[2], said.length], [waiting, true, waiting, 3]);
  const listing = [];
  await snapshotsOf({ folder: '/srv/acme', docker: dockerOf({ answers: answering({ purges: [] }), says }), log: (line) => listing.push(line) });
  assert.deepEqual(listing, [waiting]);
});

test('starts the purge\'s program again where the import refuses before it changes anything', async () => {
  const docker = dockerOf({ held: ['acme_forgejo-data'], answers: answering({ purges: [] }) });
  await assert.rejects(restoreSite({ folder: '/srv/acme', replace: true, docker, importArchive: async () => {
    throw new ImportRefusal('this folder\'s site repository is not the one the archive was made of');
  } }), ImportRefusal);
  assert.deepEqual(order(docker.calls).filter((call) => IN_ORDER.test(call)).slice(-5), ['compose stop purge', 'collect unsent', 'backup purges', 'backup dump', 'compose start purge']);
  const stopped = dockerOf({ held: ['acme_forgejo-data'], running: [], answers: answering({ purges: [] }) });
  await assert.rejects(restoreSite({ folder: '/srv/acme', replace: true, docker: stopped, importArchive: async () => {
    throw new ImportRefusal('no');
  } }), ImportRefusal);
  assert.ok(!order(stopped.calls).includes('compose start purge'), 'one that was not running stays so');
});

// A server's site that holds nothing but what new-site made takes the snapshot's files, and where
// they name another major, the import is handed to that major's newest release, the project as it was.
test('hands the import what takes the release of another major and records it, and starts the purge\'s program again where the import hands itself to it', async () => {
  const docker = dockerOf({ held: ['acme_forgejo-data'], answers: answering({ purges: [] }) });
  const files = { releaseOf: async () => '0.42.3', takingFiles: () => {} };
  let given;
  await assert.rejects(restoreSite({ folder: '/srv/acme', replace: true, docker, files, importArchive: async (options) => {
    given = options;
    throw new OtherMajor({ major: '0.42', version: '0.42.3' });
  } }), (error) => error instanceof OtherMajor && error.version === '0.42.3');
  assert.deepEqual([given.releaseOf, given.takingFiles], [files.releaseOf, files.takingFiles]);
  assert.equal(order(docker.calls).filter((call) => IN_ORDER.test(call)).at(-1), 'compose start purge', 'nothing of the project changed, so its purge\'s program runs again');
});

test('says how to start the site where the purge\'s program does not start again, on a server by Konzilo\'s command, whose folder holds no Compose file', async () => {
  for (const [server, start] of [[true, 'konzilo start'], [false, 'konzilo up']]) {
    const docker = dockerOf({ held: ['acme_forgejo-data'], answers: answering({ purges: [] }) });
    const stubborn = { ...docker, compose: (...args) => (args[0] === 'start' ? assert.fail('no such container') : docker.compose(...args)) };
    const said = [];
    await assert.rejects(restoreSite({ folder: '/srv/acme', replace: true, docker: stubborn, server, log: (line) => said.push(line), importArchive: async () => {
      throw new ImportRefusal('another site\'s');
    } }), ImportRefusal);
    assert.equal(said.at(-1), `the purge's program could not be started again: no such container; start it with: ${start}`);
  }
});

test('starts the purge\'s program again where a signal stops the restore before it changes anything, and leaves it stopped once it has begun to', async () => {
  for (const [changedFirst, started] of [[false, true], [true, false]]) {
    const docker = dockerOf({ held: ['acme_forgejo-data'], answers: answering({ purges: [] }) });
    const signals = new EventEmitter();
    const ended = [];
    await restoreSite({ folder: '/srv/acme', replace: true, docker, signals, exit: (status) => ended.push(status), importArchive: async ({ changing }) => {
      if (changedFirst) changing();
      // Ctrl-C at the terminal, as the archive is unpacked or the data replaced.
      signals.emit('SIGINT', 'SIGINT');
      return { site: 'acme' };
    } });
    assert.deepEqual(ended, [130]);
    assert.equal(order(docker.calls).includes('compose start purge'), started, changedFirst ? 'half replaced, it stays stopped' : 'nothing changed, it runs again');
  }
});

test('removes the unlocked archive before it starts the purge\'s program again at a signal, and lets a second signal cut neither short', async () => {
  const signals = new EventEmitter();
  const ended = [];
  let file;
  const seen = [];
  const docker = dockerOf({ held: ['acme_forgejo-data'], answers: answering({ purges: [] }), beforeEach({ compose }) {
    if (compose?.[0] !== 'start') return;
    seen.push({ archive: existsSync(file), heard: signals.listenerCount('SIGINT') > 0 });
    // Ctrl-C once more, as the purge's program takes seconds to start.
    signals.emit('SIGINT', 'SIGINT');
  } });
  await restoreSite({ folder: '/srv/acme', replace: true, docker, signals, exit: (status) => ended.push(status), importArchive: async (taken) => {
    file = taken.file;
    signals.emit('SIGINT', 'SIGINT');
    return { site: 'acme' };
  } });
  assert.deepEqual(seen, [{ archive: false, heard: true }], 'started once, the archive already gone');
  assert.deepEqual(ended, [130]);
});

test('leaves the site stopped, naming the step, where the import breaks once it has begun to replace the data', async () => {
  const unsent = purge('p-3', '2026-12-17T05:00:00Z', 'Ines');
  const docker = dockerOf({ held: ['acme_forgejo-data'], answers: answering({ purges: [] }, { purges: [unsent] }) });
  await assert.rejects(restoreSite({ folder: '/srv/acme', replace: true, docker, importArchive: async () => {
    throw new ImportBroke('making Forgejo\'s data', new Error('Making Forgejo\'s data failed (1): no space left on device'));
  } }), (error) => error instanceof RestoreRefusal && /^the import of the snapshot broke while making Forgejo's data: Making Forgejo's data failed \(1\): no space left on device\. The site is left stopped, half replaced: do not start it, and restore again once that is put right/.test(error.message));
  assert.equal(order(docker.calls).at(-1), 'compose stop');
  assert.ok(!order(docker.calls).includes('compose start purge'));
});

test('fails, saying so, and leaves the site stopped where a purge cannot be made again', async () => {
  const docker = dockerOf({ answers: answering({ purges: [purge('p-2', '2026-12-17T04:00:00Z', 'Ebba Svensson')] }), again: () => {
    throw new Error('Forgejo answered 500');
  } });
  await assert.rejects(restoreSite({ folder: '/srv/acme', docker, importArchive: imported }), (error) => error instanceof RestoreRefusal && /^the snapshot was taken in, but making again the purges made since the snapshot failed, so the site may still hold what a purge made since the snapshot took: Forgejo answered 500\. The site is left stopped: do not start it/.test(error.message));
  assert.deepEqual(order(docker.calls).slice(-4), ['release taken away', 'compose up --detach --wait forgejo', 'purge again', 'compose stop']);
});

test('reads the whole snapshot before it takes anything of the project\'s in, and changes nothing where it cannot read it, the purge\'s program running again', async () => {
  const docker = dockerOf({ held: ['acme_forgejo-data'], answers: answering({ purges: [] }), fails: { dump: 'Fatal: unable to open repository at sftp:backup@example.net:/site\n' } });
  let taken = false;
  await assert.rejects(restoreSite({ folder: '/srv/acme', replace: true, docker, importArchive: async () => {
    taken = true;
  } }), /unable to open repository/);
  assert.equal(taken, false, 'nothing taken down or in');
  assert.deepEqual(order(docker.calls).filter((call) => IN_ORDER.test(call)), ['backup snapshots', 'compose stop purge', 'collect unsent', 'backup purges', 'backup dump', 'compose start purge']);
});

test('answers a backup\'s program that ended before it was written to by its status and its words, as any other of its failures, and goes on where it ended well', async () => {
  const failed = dockerOf({ held: ['acme_forgejo-data'], answers: answering({ purges: [] }), fails: { dump: 'Fatal: unable to open repository at sftp:backup@example.net:/site\n' }, ended: true });
  await assert.rejects(restoreSite({ folder: '/srv/acme', replace: true, docker: failed, importArchive: imported }), /unable to open repository/);
  assert.deepEqual(order(failed.calls).filter((call) => IN_ORDER.test(call)), ['backup snapshots', 'compose stop purge', 'collect unsent', 'backup purges', 'backup dump', 'compose start purge']);
  const done = dockerOf({ held: ['acme_forgejo-data'], answers: answering({ purges: [] }), ended: true });
  let taken = false;
  await restoreSite({ folder: '/srv/acme', replace: true, docker: done, importArchive: async () => {
    taken = true;
    return { site: 'acme' };
  } });
  assert.equal(taken, true, 'the snapshot taken in');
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
    'start it with: konzilo up',
  ]);
  const [said] = restoreSaid({ ...restored, made: [{ ...restored.made[0], elsewhere: ['source refs/heads/mine'] }], found: [] }, 2).filter((line) => line.includes('refs/heads/mine'));
  assert.match(said, /still holds what .* took: take it away before you start the site/);
  assert.deepEqual(restoreSaid({ ...restored, made: [], found: [] }, 2).slice(1), ['no purge was made since the snapshot', 'start it with: konzilo up']);
  assert.equal(restoreSaid({ ...restored, made: [], found: [] }, 2, { server: true }).at(-1), 'start it with: konzilo start', 'on a server, whose site\'s folder holds none of the release\'s Compose files');
});

test('says where the snapshot holds no release in use, which the site\'s first build then makes', () => {
  const restored = { manifest: { site: 'acme', holds: ['site'] }, snapshot: SNAPSHOT, made: [], found: [] };
  assert.deepEqual(restoreSaid(restored, 1).slice(1), ['no purge was made since the snapshot', 'the snapshot holds no release in use, as the site\'s had been built before a purge or there was none: the site answers once its first build has made one', 'start it with: konzilo up']);
  assert.ok(!restoreSaid({ ...restored, manifest: { site: 'acme', holds: ['site', 'release'] } }, 1).some((line) => /no release/.test(line)));
});
