// The update timer's two settings (ADR 0013), KONZILO_AUTO_UPDATE and KONZILO_AUTO_UPDATE_WINDOW in a
// server's server.env: how they are read, and how `konzilo auto-update <mode>` writes the first.

import assert from 'node:assert/strict';
import { chmodSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { setMode, timerSettings } from '../src/update/timer-settings.js';

test('takes updates in the night\'s hours where nothing is set', () => {
  assert.deepEqual(timerSettings({}), { mode: 'take', window: { from: 180, to: 300 } });
  assert.deepEqual(timerSettings({ KONZILO_AUTO_UPDATE: '', KONZILO_AUTO_UPDATE_WINDOW: ' ' }), { mode: 'take', window: { from: 180, to: 300 } });
});

test('reads the mode and the window', () => {
  assert.deepEqual(timerSettings({ KONZILO_AUTO_UPDATE: 'tell', KONZILO_AUTO_UPDATE_WINDOW: '22:30-01:00' }), { mode: 'tell', window: { from: 1350, to: 60 } });
  assert.equal(timerSettings({ KONZILO_AUTO_UPDATE: ' off ' }).mode, 'off');
});

test('refuses a value it does not know, naming the setting and what it takes, rather than guess', () => {
  assert.throws(() => timerSettings({ KONZILO_AUTO_UPDATE: 'no' }), /KONZILO_AUTO_UPDATE in server\.env is "no", which is none of take, tell and off/);
  assert.throws(() => timerSettings({ KONZILO_AUTO_UPDATE_WINDOW: '3-5' }), /KONZILO_AUTO_UPDATE_WINDOW in server\.env is "3-5", which is no window of the day.*03:00-05:00/);
  assert.throws(() => timerSettings({ KONZILO_AUTO_UPDATE_WINDOW: '03:00-03:05' }), /ten minutes/);
});

// A site's folder whose server.env is `text`, only its owner's to read.
function siteWith(t, text) {
  const folder = mkdtempSync(join(tmpdir(), `konzilo-timer-settings-${process.pid}-`));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const file = join(folder, 'server.env');
  writeFileSync(file, text);
  chmodSync(file, 0o600);
  return { folder, file, read: () => readFileSync(file, 'utf8') };
}

test('writes the mode into server.env in the place of the one there, every other line and the file\'s rights as they were', (t) => {
  const { folder, file, read } = siteWith(t, '# The site.\nKONZILO_HOST=example.org\nKONZILO_AUTO_UPDATE=take\nKONZILO_FORGEJO_SMTP_HOST="smtp.example.org" # ours\n');
  setMode(folder, 'off');
  assert.equal(read(), '# The site.\nKONZILO_HOST=example.org\nKONZILO_AUTO_UPDATE=off\nKONZILO_FORGEJO_SMTP_HOST="smtp.example.org" # ours\n');
  assert.equal(statSync(file).mode & 0o777, 0o600);
  assert.deepEqual(readdirSync(folder), ['server.env']);
});

test('adds the mode where none is set, and leaves one line of several', (t) => {
  const none = siteWith(t, 'KONZILO_HOST=example.org');
  setMode(none.folder, 'tell');
  assert.equal(none.read(), 'KONZILO_HOST=example.org\nKONZILO_AUTO_UPDATE=tell\n');
  const several = siteWith(t, 'KONZILO_AUTO_UPDATE=take\n#KONZILO_AUTO_UPDATE=off\nKONZILO_AUTO_UPDATE_WINDOW=01:00-02:00\n export KONZILO_AUTO_UPDATE = "tell"\nA=1\n');
  setMode(several.folder, 'off');
  assert.equal(several.read(), '#KONZILO_AUTO_UPDATE=off\nKONZILO_AUTO_UPDATE_WINDOW=01:00-02:00\nKONZILO_AUTO_UPDATE=off\nA=1\n');
});
