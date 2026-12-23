// The update timer over the update itself (ADR 0013), tick by tick, where the version before cannot be
// brought back: how often the site is stopped, what its Admins get, and that a site which is whole
// again by itself is taken as it is. What the timer does with an update's other ends is
// tests/update-timer.test.js's.

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { markedWhile, restoreUnfinished } from '../src/update/restore-mark.js';
import { restoreLeft } from '../src/update/stopped-update.js';
import { updateSite } from '../src/update/update.js';
import { tick } from '../src/update/update-timer.js';
import { looksWhole, settleWhole } from '../src/update/whole-again.js';

const FILES = 'a'.repeat(40);
const IN_USE = '1.4.2';
const NEWER = '1.4.3';
const NEWEST = '1.4.4';
const HOSTS = ['example.org'];

// A server's site that runs IN_USE, NEWER out, whose containers do not come up while `site.full`
// says so, the backup not taken in again either; `moves`: whether NEWER moves the site's data.
// `site.up`: the release its containers are of, or null, and `site.lacks` what of it is not up, each
// a phrase, or { said, again } where Docker does not start it again by itself.
// `steps`: each time it was stopped, started or restored. at() runs a tick `minute` minutes into
// 2026-12-23, and gives the mails it sent, by their subjects.
function given(t, { moves = false } = {}) {
  const folder = mkdtempSync(join(tmpdir(), 'konzilo-bring-back-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const live = join(folder, 'site');
  mkdirSync(live);
  const site = { full: true, inUse: IN_USE, up: IN_USE, lacks: [], answers: null, post: null, releases: [NEWER, IN_USE], onUp: null };
  const steps = [];
  const failures = [];
  let mark = null;
  let looks = 0;
  const data = { forgejo: { version: 1 }, service: 1 };
  const server = {
    server: true, folder: live, ownKey: null, updateMark: join(folder, 'update-unfinished'), core: IN_USE, address: 'https://releases.example',
    owner: () => ({ uid: 999, name: 'konzilo' }),
    git: { changes: () => [], remote: () => null, head: () => FILES, contains: () => true, show: () => JSON.stringify({ engines: { konzilo: '1' } }), reset() {}, unname() {}, follow() {} },
    inUse: () => site.inUse, coreOf: (version) => version, ownTemplates: () => false,
    releases: async () => site.releases.map((version) => ({ version, files: {} })),
    take: async ({ version }) => version, holds: async () => true, makeRoomFor: () => true, removeOldImages() {},
    composeFiles: (core) => [`# The Compose file of Konzilo ${core}'s release\nservices:\n  web:\n    image: ghcr.io/konzilo/konzilo-web:${core}@sha256:${'a'.repeat(64)}\n`, ''],
    verify: async () => {}, pull: async () => {},
    record: (version) => { site.inUse = version; }, recordFailed: (version, known) => { failures.push({ version, ...known }); }, failedReleases: () => failures.map(({ version }) => version), recordUp() {},
    dataVersions: () => {
      looks += 1;
      return moves && looks > 1 ? { ...data, forgejo: { version: 2 } } : data;
    },
    answering: async () => site.answers ?? (site.up ? HOSTS : []), hosts: () => HOSTS, untilAnswering: async () => [],
    trial: { clear() {}, whole: async (work) => work(), room: async () => null, moves: async () => (moves ? ['forgejo'] : []), build: async (core, { onCopied }) => {
      await onCopied();
      return { worse: [], made: null, proven: null, times: {} };
    }, handOver: async () => {}, lost: async () => [], holdSaves: async () => ({ broken: async () => false, end: async () => {} }) },
    backup: async () => ({ destination: 1, snapshot: 'f'.repeat(64), said: [] }), forget() {},
    up: (core) => {
      steps.push('up');
      if (site.onUp) return site.onUp(core);
      if (site.full || core === NEWER) throw new Error('docker compose up failed (1): no space left on device');
      site.up = core;
    },
    stop: () => {
      steps.push('stop');
      site.up = null;
    },
    restore: async () => markedWhile(live, async (changing) => {
      changing();
      steps.push('restore');
      if (site.full) throw new Error('restic: no space left on device');
      return {};
    }),
    failing: () => [], notUp: async (core) => (site.up === core ? site.lacks : ['editors has not started']).map((one) => (one.said ? one : { said: one, again: false })), runs: () => site.up !== null,
    webStopped: () => [], openedSince: () => null, restoreUnfinished: () => restoreUnfinished(live),
    unfinishedUpdate: () => mark, markUpdate: (state) => { mark = state; }, unmarkUpdate: () => { mark = null; },
  };
  const told = [];
  const stand = {
    notes: join(folder, 'update-timer.json'), spare: null, settings: () => ({}), releases: async () => site.releases,
    inUse: () => site.inUse, named: () => '1', failures: () => failures, files: () => FILES, runs: server.runs, answers: server.answering,
    builtIn: () => true, units: () => true, node: () => null, unfinishedUpdate: () => mark, restoreUnfinished: () => restoreLeft(server, mark),
    hold: async () => {}, tidy() {}, about: () => ({ language: 'en', site: 'example.org' }), command: (args) => ['konzilo', ...args].join(' '), mailServer: () => ({}),
    update: (options) => updateSite(server, { tidy: false, ...options }), whole: () => looksWhole(server), settle: (options) => settleWhole(server, options),
    tell: async ({ mail }) => {
      if (mail && site.post) throw site.post;
      if (mail) told.push(mail.subject);
      return { addresses: ['anna@example.org'], asked: true, refused: [], later: [] };
    },
  };
  const at = async (minute) => {
    told.length = 0;
    await tick(stand, { now: new Date(2026, 11, 23, 12, minute), log() {} });
    return [...told];
  };
  // As a person puts right what stopped it, and runs konzilo start.
  const started = () => {
    Object.assign(site, { full: false, up: IN_USE });
    mark = null;
  };
  // Each tick from the minute `from` to `to`, and the mails it sent, { minute, mail } each.
  const over = async (from, to) => {
    const mails = [];
    for (let minute = from; minute < to; minute += 5) for (const mail of await at(minute)) mails.push({ minute, mail });
    return mails;
  };
  return { site, server, failures, at, over, started, mark: (state) => { mark = state; }, marked: () => mark, count: (step) => steps.filter((one) => one === step).length };
}
const MARK = { at: '2026-12-23T11:50:00Z', from: FILES, to: FILES, inUse: IN_USE, version: NEWER, data: { forgejo: { version: 1 }, service: 1 }, hosts: HOSTS, backup: { destination: 1, snapshot: 'f'.repeat(64) }, moved: false };

const DOWN = 'example.org may be down: an update failed';
const LEFT = 'example.org may be down, and the server has stopped trying';
const AGAIN = 'example.org runs again';
const UNDONE = 'example.org: the update to Konzilo 1.4.3 was undone';

test('stops a site whose version before does not come up again three times at the most, ever longer apart, and tells its Admins once that it may be down, once that it is left to a person, and once that it runs again', async (t) => {
  const { at, started, count } = given(t);
  const mails = [];
  const stops = [];
  for (let minute = 0; minute < 180; minute += 5) {
    const before = count('stop');
    for (const mail of await at(minute)) mails.push(mail);
    if (count('stop') > before) stops.push(minute);
  }
  assert.deepEqual(mails, [DOWN, LEFT]);
  assert.deepEqual(stops, [0, 5, 15]);
  started();
  assert.deepEqual([await at(180), await at(185), count('stop')], [[AGAIN], [], 3]);
});

test('takes the backup in again once there is room, though the first try broke with the site half restored, and tells what came of each', async (t) => {
  const { site, at, count } = given(t, { moves: true });
  site.post = new Error('smtp.example.org answered 421');
  assert.deepEqual(await at(0), []);
  assert.equal(count('restore'), 1);
  // The mail that waited goes, though the site is half restored, and the timer tries again.
  site.post = null;
  assert.deepEqual(await at(5), [DOWN]);
  assert.equal(count('restore'), 2);
  site.full = false;
  assert.deepEqual(await at(10), []);
  const mails = [...await at(15), ...await at(20)];
  assert.deepEqual([mails, count('restore'), site.up], [['example.org: the update to Konzilo 1.4.3 was undone'], 3, IN_USE]);
});

// NEWER fails, and Compose gives IN_USE up as its builder is not healthy in time, though every host
// answers.
const slow = (site) => (core) => {
  if (core === IN_USE) Object.assign(site, { up: core, lacks: ['builder is unhealthy'] });
  throw new Error('docker compose up failed (1): container acme-builder-1 is unhealthy');
};

test('takes a site that is whole again by itself, a slow container up at last, as it is, tells once that it runs, and takes updates again', async (t) => {
  // Within a tick, after some, and long after it was left to a person.
  for (const upAt of [5, 10, 300]) {
    const { site, failures, over, marked, count } = given(t);
    site.onUp = slow(site);
    const before = await over(0, upAt);
    assert.deepEqual(before, [{ minute: 0, mail: DOWN }, ...(upAt > 15 ? [{ minute: 15, mail: LEFT }] : [])]);
    assert.equal(marked().version, NEWER);
    // And a patch comes out.
    Object.assign(site, { lacks: [], onUp: (core) => { site.up = core; }, releases: [NEWEST, NEWER, IN_USE] });
    const after = await over(upAt, upAt + 60);
    assert.deepEqual(after.map(({ mail }) => mail), [AGAIN, 'example.org now runs Konzilo 1.4.4']);
    assert.equal(after[0].minute, upAt);
    assert.deepEqual([marked(), site.up, site.inUse, count('stop')], [null, NEWEST, NEWEST, 1]);
    assert.deepEqual(failures.map(({ version }) => version), [NEWER], 'the release that failed is not tried again');
  }
});

test('takes a site Docker brought up whole after a restart of the server in the middle of bringing the version before back as it is, and tells that the update was undone', async (t) => {
  const { site, failures, mark, over, count } = given(t);
  // It has not been told of, so what became of the update is news.
  Object.assign(site, { full: false, lacks: ['builder is starting'] });
  mark({ ...MARK, stopped: true });
  // It is starting at the first tick.
  assert.deepEqual(await over(0, 5), []);
  site.lacks = [];
  assert.deepEqual((await over(5, 60)).map(({ mail }) => mail), [UNDONE]);
  assert.equal(count('stop'), 0);
  assert.deepEqual(failures.map(({ version }) => version), [NEWER]);
});

test('starts the builder, which Docker starts no more after a restart of the server, where that is all a site lacks, also once it is left to a person', async (t) => {
  const BUILDER = [{ said: 'builder stopped with status 255', again: true }];
  const { site, mark, over, count } = given(t);
  Object.assign(site, { full: false, lacks: BUILDER, onUp: () => { site.lacks = []; } });
  mark({ ...MARK, stopped: true });
  assert.deepEqual(await over(0, 60), [{ minute: 0, mail: UNDONE }]);
  assert.deepEqual([count('stop'), count('up')], [0, 1]);

  const left = given(t);
  left.site.onUp = slow(left.site);
  assert.deepEqual((await left.over(0, 120)).map(({ mail }) => mail), [DOWN, LEFT]);
  const tried = left.count('up');
  // Whoever runs the server restarts it, and the builder fails at first, tried as seldom as an update.
  Object.assign(left.site, { lacks: BUILDER, onUp: () => { throw new Error('docker compose up failed (1): container acme-builder-1 exited (1)'); } });
  assert.deepEqual(await left.over(120, 300), []);
  assert.ok(left.count('up') - tried <= 3, `${left.count('up') - tried} times in three hours`);
  left.site.onUp = () => { left.site.lacks = []; };
  assert.deepEqual((await left.over(300, 365)).map(({ mail }) => mail), [AGAIN]);
  assert.equal(left.count('stop'), 1);
});

test('finishes an update that waits for a person\'s word once its new version is up after all, and stops nothing meanwhile', async (t) => {
  const { site, server, marked, over, count } = given(t, { moves: true });
  // What people save was held no longer as the new version came up, so it is left as it stands.
  let held = true;
  server.trial.holdSaves = async () => ({ broken: async () => !held, end: async () => {} });
  site.onUp = (core) => {
    held = false;
    Object.assign(site, { up: core, lacks: ['editors is unhealthy'] });
    throw new Error('docker compose up failed (1): container acme-editors-1 is unhealthy');
  };
  assert.deepEqual(await over(0, 180), [{ minute: 0, mail: DOWN }, { minute: 15, mail: LEFT }]);
  site.lacks = [];
  assert.deepEqual((await over(180, 240)).map(({ mail }) => mail), ['example.org now runs Konzilo 1.4.3']);
  assert.deepEqual([marked(), site.inUse, count('stop')], [null, NEWER, 0]);
});

test('leaves a site that answers in part to a person once it has not been whole for three ticks, and neither stops it nor takes it for whole while a host is silent or its data is a later version\'s', async (t) => {
  for (const lack of [{ lacks: ['editors is unhealthy'] }, { hosts: ['example.org', 'admin.example.org'] }, { data: { forgejo: { version: 0 }, service: 1 } }, { backIn: { moved: ['forgejo'], done: false } }]) {
    const { site, mark, marked, over, count } = given(t);
    Object.assign(site, { full: false, lacks: lack.lacks ?? [] });
    mark({ ...MARK, ...lack, stopped: true });
    assert.deepEqual(await over(0, 240), [{ minute: 15, mail: LEFT }], JSON.stringify(lack));
    assert.deepEqual([count('stop'), marked().version], [0, NEWER]);
  }
});

test('says at once that there is no room, where the disk does not take the release of a site that is whole on it, and ends the update once it does', async (t) => {
  const { site, server, mark, marked, over } = given(t);
  Object.assign(site, { up: NEWER, full: false });
  mark({ ...MARK });
  const { record } = server;
  server.record = () => { throw Object.assign(new Error('ENOSPC: no space left on device, write'), { code: 'ENOSPC' }); };
  assert.deepEqual(await over(0, 60), [{ minute: 0, mail: 'example.org: Konzilo 1.4.3 cannot be installed yet' }]);
  server.record = record;
  assert.deepEqual((await over(60, 120)).map(({ mail }) => mail), ['example.org now runs Konzilo 1.4.3']);
  assert.equal(marked(), null);
});

test('says at once that there is no room, where the disk takes no file as the release is fetched', async (t) => {
  for (const where of ['take', 'releases']) {
    const { server, over } = given(t);
    server[where] = async () => {
      throw Object.assign(new Error('ENOSPC: no space left on device, write'), { code: 'ENOSPC' });
    };
    assert.deepEqual(await over(0, 24 * 60), [{ minute: 0, mail: 'example.org: Konzilo 1.4.3 cannot be installed yet' }]);
  }
});
