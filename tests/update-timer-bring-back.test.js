// The update timer over the update itself (ADR 0013), tick by tick, where the version before cannot be
// brought back: how often the site is stopped, and what its Admins get. What the timer does with an
// update's other ends is tests/update-timer.test.js's.

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { markedWhile, restoreUnfinished } from '../src/update/restore-mark.js';
import { restoreLeft } from '../src/update/stopped-update.js';
import { updateSite } from '../src/update/update.js';
import { tick } from '../src/update/update-timer.js';

const FILES = 'a'.repeat(40);
const IN_USE = '1.4.2';
const NEWER = '1.4.3';
const HOSTS = ['example.org'];

// A server's site that runs IN_USE, NEWER out, whose containers do not come up while `site.full`
// says so, the backup not taken in again either; `moves`: whether NEWER moves the site's data.
// `steps`: each time it was stopped, started or restored. at() runs a tick `minute` minutes into
// 2026-12-23, and gives the mails it sent, by their subjects.
function given(t, { moves = false } = {}) {
  const folder = mkdtempSync(join(tmpdir(), 'konzilo-bring-back-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const live = join(folder, 'site');
  mkdirSync(live);
  const site = { full: true, inUse: IN_USE, up: IN_USE, answers: [], post: null };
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
    releases: async () => [NEWER, IN_USE].map((version) => ({ version, files: {} })),
    take: async ({ version }) => version, holds: async () => true, makeRoomFor: () => true, removeOldImages() {},
    composeFiles: (core) => [`# The Compose file of Konzilo ${core}'s release\nservices:\n  web:\n    image: ghcr.io/konzilo/konzilo-web:${core}@sha256:${'a'.repeat(64)}\n`, ''],
    verify: async () => {}, pull: async () => {},
    record: (version) => { site.inUse = version; }, recordFailed: (version, known) => { failures.push({ version, ...known }); }, failedReleases: () => failures.map(({ version }) => version), recordUp() {},
    dataVersions: () => {
      looks += 1;
      return moves && looks > 1 ? { ...data, forgejo: { version: 2 } } : data;
    },
    answering: async () => (site.up ? HOSTS : site.answers), hosts: () => HOSTS, untilAnswering: async () => [],
    trial: { clear() {}, whole: async (work) => work(), room: async () => null, moves: async () => (moves ? ['forgejo'] : []), build: async (core, { onCopied }) => {
      await onCopied();
      return { worse: [], made: null, proven: null, times: {} };
    }, handOver: async () => {}, lost: async () => [], holdSaves: async () => ({ broken: async () => false, end: async () => {} }) },
    backup: async () => ({ destination: 1, snapshot: 'f'.repeat(64), said: [] }), forget() {},
    up: (core) => {
      steps.push('up');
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
    failing: () => [], notUp: async () => [{ said: 'editors has not started', again: false }], runs: () => site.up !== null,
    webStopped: () => [], openedSince: () => null, restoreUnfinished: () => restoreUnfinished(live),
    unfinishedUpdate: () => mark, markUpdate: (state) => { mark = state; }, unmarkUpdate: () => { mark = null; },
  };
  const told = [];
  const stand = {
    notes: join(folder, 'update-timer.json'), spare: null, settings: () => ({}), releases: async () => [NEWER, IN_USE],
    inUse: () => site.inUse, named: () => '1', failures: () => failures, files: () => FILES, runs: server.runs, answers: server.answering,
    builtIn: () => true, units: () => true, node: () => null, unfinishedUpdate: () => mark, restoreUnfinished: () => restoreLeft(server, mark),
    hold: async () => {}, tidy() {}, about: () => ({ language: 'en', site: 'example.org' }), command: (args) => ['konzilo', ...args].join(' '), mailServer: () => ({}),
    update: (options) => updateSite(server, { tidy: false, ...options }),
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
  return { site, at, started, count: (step) => steps.filter((one) => one === step).length };
}

const DOWN = 'example.org may be down: an update failed';
const LEFT = 'example.org may be down, and the server has stopped trying';
const AGAIN = 'example.org runs again';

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
