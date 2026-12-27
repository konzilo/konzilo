// The one way the launcher, an update and its timer write a file that must never be met half
// written (src/launcher/files.js): whole, whatever ends the write, a power cut among it (ADR 0013).

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs, { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { after, test } from 'node:test';

import { writeWhole } from '../src/launcher/files.js';
import { recordUse, updateMarkOf } from '../src/launcher/store.js';
import { timerNotes } from '../src/update/timer-notes.js';
import { setMode } from '../src/update/timer-settings.js';
import { ownArchive } from '../src/update/update-archive.js';
import { markUpdate } from '../src/update/update-mark.js';

const root = mkdtempSync(join(tmpdir(), `konzilo-whole-file-${process.pid}-`));
after(() => rmSync(root, { recursive: true, force: true }));

// What a power cut leaves cannot be tried, so this follows what the disk is asked: the names whose
// content is put on it, and each rename, in turn, while `work` runs.
function askedOfTheDisk(t, work) {
  const asked = [];
  const names = new Map();
  const { openSync, fsyncSync, renameSync } = fs;
  t.mock.method(fs, 'openSync', (name, ...rest) => {
    const fd = openSync(name, ...rest);
    names.set(fd, String(name));
    return fd;
  });
  t.mock.method(fs, 'fsyncSync', (fd) => {
    asked.push(['on disk', names.get(fd)]);
    return fsyncSync(fd);
  });
  t.mock.method(fs, 'renameSync', (from, to) => {
    asked.push(['in place', from, to]);
    return renameSync(from, to);
  });
  syncBuiltinESMExports();
  try {
    work();
  } finally {
    t.mock.restoreAll();
    syncBuiltinESMExports();
  }
  return asked;
}

const folderOf = (name) => {
  const folder = join(root, name, 'site');
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, 'server.env'), 'KONZILO_HOST=example.org\n');
  return folder;
};
for (const [what, write] of [
  ['the release a site\'s folder runs', (folder) => recordUse(join(dirname(folder), 'store'), folder, '0.44.0')],
  ['the mark of an update', (folder) => markUpdate(folder, { from: 'a', to: 'b', inUse: '0.44.0', version: '0.44.1' })],
  ['the archive an update takes', (folder) => ownArchive(folder, { site: 'acme', made: new Date('2026-12-26T10:00:00Z') })],
  ['the timer\'s mode', (folder) => setMode(folder, 'off')],
  ['the timer\'s notes', (folder) => timerNotes({ file: join(folder, 'notes.json') }).write({ told: 'x' })],
]) {
  test(`puts ${what} on the disk before it takes its place, and then its place, so that a power cut leaves the one before or this one, whole`, (t) => {
    const asked = askedOfTheDisk(t, () => write(folderOf(what.replaceAll(/\W+/g, '-'))));
    const at = asked.findIndex(([did]) => did === 'in place');
    assert.notEqual(at, -1);
    const [, from, to] = asked[at];
    assert.deepEqual([asked[at - 1], asked[at + 1]], [['on disk', from], ['on disk', dirname(to)]]);
  });
}

test('takes away the half a write that was stopped left, and none that another still writes', () => {
  const file = join(mkdtempSync(join(root, 'halves-')), 'server.env');
  const gone = spawnSync(process.execPath, ['--version']).pid;
  writeFileSync(`${file}.new-${gone}`, 'half of it');
  writeFileSync(`${file}.new-${process.ppid}`, 'another\'s');
  writeWhole(file, 'whole\n');
  assert.equal(readFileSync(file, 'utf8'), 'whole\n');
  assert.deepEqual(readdirSync(dirname(file)).sort(), [basename(file), `${basename(file)}.new-${process.ppid}`]);
});

test('leaves the file there, and nothing beside it, where the new one cannot take its place', () => {
  const file = join(mkdtempSync(join(root, 'taken-')), 'kept');
  mkdirSync(join(file, 'inside'), { recursive: true });
  assert.throws(() => writeWhole(file, 'text'));
  assert.ok(existsSync(join(file, 'inside')));
  assert.deepEqual(readdirSync(dirname(file)), ['kept']);
});
