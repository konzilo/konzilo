// What the update timer on a server takes and tells at a tick (ADR 0013), as a pure function of the
// releases the release address lists, the release in use, the mode, the clock, the window, the
// releases that failed on the site and what its Admins have been told.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { timerChoice, windowOf } from '../src/update/timer-choice.js';

const FILES = 'a'.repeat(40);
const CHANGED = 'b'.repeat(40);
const failure = (version, { files = FILES, by = 'trial' } = {}) => ({ version, files, by, why: 'a post is refused', at: '2026-12-20T03:10:00.000Z' });

// The choice at `clock`, in the window of the night by default, for a site on 1.4.2 whose files name
// the major 1, where nothing has failed and nobody has been told anything.
const chosen = (releases, { clock = '14:20', window = '03:00-05:00', ...given } = {}) => {
  const [hours, minutes] = clock.split(':').map(Number);
  return timerChoice({ releases, inUse: '1.4.2', named: '1', mode: 'take', minute: hours * 60 + minutes, window: windowOf(window), failures: [], files: FILES, told: {}, ...given });
};
const NOTHING = { take: null, waits: null, major: null };

test('takes and tells nothing where nothing newer is out', () => {
  assert.deepEqual(chosen(['1.4.2', '1.4.1', '1.3.0']), NOTHING);
  assert.deepEqual(chosen([]), NOTHING);
  assert.deepEqual(chosen(['1.4.2', '1.5.0-rc.1', '2.0.0-beta.2'], { clock: '03:30' }), NOTHING, 'a pre-release is no release to take or to tell of');
});

test('takes a patch at once, whatever the hour', () => {
  assert.deepEqual(chosen(['1.4.4', '1.4.3', '1.4.2']), { ...NOTHING, take: { version: '1.4.4', bound: 'minor' } });
  assert.deepEqual(chosen(['1.4.3', '1.4.2'], { clock: '03:30' }).take.version, '1.4.3');
});

test('takes a minor only in the window', () => {
  const releases = ['1.5.0', '1.4.2'];
  assert.deepEqual(chosen(releases), NOTHING);
  assert.deepEqual(chosen(releases, { clock: '02:59' }), NOTHING);
  assert.deepEqual(chosen(releases, { clock: '03:00' }), { ...NOTHING, take: { version: '1.5.0', bound: null } });
  assert.deepEqual(chosen(releases, { clock: '04:59' }).take, { version: '1.5.0', bound: null });
  assert.deepEqual(chosen(releases, { clock: '05:00' }), NOTHING);
});

test('takes a patch outside the window while a minor waits', () => {
  assert.deepEqual(chosen(['1.5.1', '1.5.0', '1.4.3', '1.4.2']), { ...NOTHING, take: { version: '1.4.3', bound: 'minor' } });
  assert.deepEqual(chosen(['1.5.1', '1.5.0', '1.4.3', '1.4.2'], { clock: '03:30' }).take, { version: '1.5.1', bound: null });
});

test('takes a window that passes midnight', () => {
  const at = (clock) => chosen(['1.5.0', '1.4.2'], { clock, window: '23:00-04:00' }).take;
  assert.deepEqual(['22:59', '23:00', '23:59', '00:00', '03:59', '04:00'].map((clock) => at(clock) !== null), [false, true, true, true, true, false]);
});

test('tells of a new major once, and never takes it', () => {
  const releases = ['2.0.1', '2.0.0', '1.4.2'];
  for (const clock of ['14:20', '03:30']) assert.deepEqual(chosen(releases, { clock }), { ...NOTHING, major: '2.0.1' });
  assert.deepEqual(chosen(releases, { told: { major: '2' } }), NOTHING);
  assert.deepEqual(chosen(['2.3.0', ...releases], { told: { major: '2' } }), NOTHING, 'once for a major, whatever comes of it after');
  assert.deepEqual(chosen(['3.0.0', ...releases], { told: { major: '2' } }), { ...NOTHING, major: '3.0.0' });
  // One withdrawn leaves nothing to tell of again.
  assert.deepEqual(chosen(releases, { told: { major: '3' } }), NOTHING);
  // It stands beside what is taken.
  assert.deepEqual(chosen(['2.0.0', '1.4.3', '1.4.2']), { take: { version: '1.4.3', bound: 'minor' }, waits: null, major: '2.0.0' });
});

test('takes and tells nothing of a major the site\'s files name already, which a person\'s own update takes', () => {
  assert.deepEqual(chosen(['2.0.1', '2.0.0', '1.4.3', '1.4.2'], { named: '2', clock: '03:30' }), NOTHING);
  assert.deepEqual(chosen(['3.0.0', '2.0.0', '1.4.2'], { named: '2' }), { ...NOTHING, major: '3.0.0' });
});

test('does not try a release that failed again until a newer one comes or the site\'s files change', () => {
  const failed = { failures: [failure('1.4.3')] };
  assert.deepEqual(chosen(['1.4.3', '1.4.2'], failed), NOTHING);
  assert.deepEqual(chosen(['1.4.4', '1.4.3', '1.4.2'], failed).take, { version: '1.4.4', bound: 'minor' });
  assert.deepEqual(chosen(['1.4.3', '1.4.2'], { ...failed, files: CHANGED }).take, { version: '1.4.3', bound: 'minor' });
  assert.deepEqual(chosen(['1.4.3', '1.4.2'], { failures: [failure('1.4.3', { by: 'start' })] }), NOTHING);
  // A record that names no files, as an earlier release wrote one, holds whatever they are.
  assert.deepEqual(chosen(['1.4.3', '1.4.2'], { failures: [failure('1.4.3', { files: null })], files: CHANGED }), NOTHING);
  // The one before a release that failed is no newer one.
  assert.deepEqual(chosen(['1.4.4', '1.4.3', '1.4.2'], { failures: [failure('1.4.4')] }), NOTHING);
});

test('takes a patch in the window where the newer minor failed', () => {
  const releases = ['1.5.0', '1.4.3', '1.4.2'];
  assert.deepEqual(chosen(releases, { clock: '03:30', failures: [failure('1.5.0')] }).take, { version: '1.4.3', bound: 'minor' });
  assert.deepEqual(chosen(releases, { clock: '03:30', failures: [failure('1.5.0'), failure('1.4.3')] }), NOTHING);
});

test('takes a later minor below 1.0.0 for a new major, which it tells of and never takes', () => {
  const below = { inUse: '0.44.1', named: '0.44' };
  for (const clock of ['14:20', '03:30']) assert.deepEqual(chosen(['0.45.0', '0.44.1'], { ...below, clock }), { ...NOTHING, major: '0.45.0' });
  assert.deepEqual(chosen(['0.45.0', '0.44.2', '0.44.1'], { ...below, clock: '03:30' }), { take: { version: '0.44.2', bound: null }, waits: null, major: '0.45.0' });
  assert.deepEqual(chosen(['0.45.0', '0.44.1'], { ...below, told: { major: '0.45' } }), NOTHING);
  assert.deepEqual(chosen(['1.0.0', '0.45.0', '0.44.1'], { ...below, told: { major: '0.45' } }), { ...NOTHING, major: '1.0.0' });
});

test('takes nothing in the mode tell, and tells of each release that waits once, at any hour', () => {
  const tell = { mode: 'tell' };
  assert.deepEqual(chosen(['1.4.3', '1.4.2'], tell), { ...NOTHING, waits: '1.4.3' });
  assert.deepEqual(chosen(['1.5.0', '1.4.3', '1.4.2'], tell), { ...NOTHING, waits: '1.5.0' });
  assert.deepEqual(chosen(['1.5.0', '1.4.3', '1.4.2'], { ...tell, told: { waiting: '1.5.0' } }), NOTHING);
  assert.deepEqual(chosen(['1.4.4', '1.4.3', '1.4.2'], { ...tell, told: { waiting: '1.4.3' } }), { ...NOTHING, waits: '1.4.4' });
  assert.deepEqual(chosen(['1.4.3', '1.4.2'], { ...tell, told: { waiting: '1.4.4' } }), NOTHING, 'one before the last told of is no news');
  assert.deepEqual(chosen(['2.0.0', '1.4.2'], tell), { ...NOTHING, major: '2.0.0' });
});

test('takes and tells nothing in the mode off', () => {
  assert.deepEqual(chosen(['2.0.0', '1.5.0', '1.4.3', '1.4.2'], { mode: 'off', clock: '03:30' }), NOTHING);
});

test('reads a window as two times of the day, and refuses anything else', () => {
  assert.deepEqual(windowOf('03:00-05:00'), { from: 180, to: 300 });
  assert.deepEqual(windowOf(' 3:00 – 05:30 '), { from: 180, to: 330 });
  assert.deepEqual(windowOf('22:00-24:00'), { from: 1320, to: 1440 });
  assert.deepEqual(windowOf('00:00-24:00'), { from: 0, to: 1440 });
  assert.deepEqual(windowOf('23:55-00:05'), { from: 1435, to: 5 });
  // One too short to hold a tick wherever the server's own second falls.
  for (const wrong of ['', '03:00', '03:00-03:00', '03:00-03:09', '23:58-00:07', '3-5', '25:00-26:00', '03:60-05:00', '24:00-05:00', 'night']) assert.equal(windowOf(wrong), null, wrong);
});
