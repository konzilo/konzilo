// `konzilo restore` (ADR 0099): what it is asked, read from its arguments, and the snapshot it
// takes, the newest unless one is named by its ID or the start of it.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { restoreRequest, UsageError } from '../src/archive/command.js';
import { snapshotChosen } from '../src/archive/restore.js';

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
