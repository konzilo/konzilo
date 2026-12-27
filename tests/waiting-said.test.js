// A command that waits for something else on the site says at once what it waits for, and for how
// long at the most (src/backup/waiting.js): an export and a backup, for a build that runs or another
// collection of the site's parts, and an update's trial, for what holds the live site's builds too.

import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';

import { dockerOf } from '../src/archive/compose-project.js';
import { collectParts, FOLDERS } from '../src/backup/collect.js';
import { backupMarks, collectionFor, collectionMark } from '../src/backup/marks.js';
import { waitTeller } from '../src/backup/waiting.js';
import { buildControl } from '../src/build/record.js';
import { whileBuildsHeld } from '../src/trial/copy.js';

const root = mkdtempSync(join(tmpdir(), `konzilo-waiting-said-${process.pid}-`));
after(() => rmSync(root, { recursive: true, force: true }));

// A site's volumes that hold a release in use and no more, as the backup's container mounts them.
function siteOfOneRelease() {
  const site = mkdtempSync(join(root, 'site-'));
  const folders = Object.fromEntries(Object.entries(FOLDERS).map(([name, path]) => [name, join(site, path)]));
  for (const path of Object.values(folders)) mkdirSync(path, { recursive: true });
  const release = 'releases/20261217T030000.000Z-a1b2c3d4e5f6';
  mkdirSync(join(folders.public, release, 'pages'), { recursive: true });
  writeFileSync(join(folders.public, release, 'pages/index.html'), '<!doctype html>');
  symlinkSync(release, join(folders.public, 'current'));
  const into = join(site, 'parts');
  return { folders, control: buildControl(folders.control), collect: (options) => collectParts({ into, work: `${into}-work`, collection: collectionFor('export'), folders, holds: ['release'], ...options }) };
}

test('an export or a backup says first of all that it waits for the build that runs, and then goes on', async () => {
  const { control, collect } = siteOfOneRelease();
  control.building(true);
  const said = [];
  let first;
  await collect({ log: (line) => said.push(line), sleep: async () => {
    first ??= [...said];
    control.building(false);
  } });
  assert.deepEqual(first, ['waiting for the build that runs to end, for 15 minutes at the most']);
  assert.deepEqual(said.slice(1), ['copying the release in use']);
});

test('an export says once that it waits for the backup that collects the site\'s parts', async () => {
  const { folders, collect } = siteOfOneRelease();
  const other = collectionFor('backup');
  const marks = backupMarks(folders.backupControl);
  marks.take(other);
  const said = [];
  let looks = 0;
  await collect({ log: (line) => said.push(line), sleep: async () => {
    looks += 1;
    if (looks === 3) marks.release(other);
  } });
  assert.deepEqual(said, ['waiting for the backup that runs to end, for 30 minutes at the most', 'copying the release in use']);
});

test('the copy an update\'s trial takes says what it waits for, each once: a purge, an export, and a build', async () => {
  const { folders, control } = siteOfOneRelease();
  const said = [];
  const then = [() => {}, () => control.holdBuilds(collectionMark(collectionFor('export'), Date.now())), () => {}, () => {
    control.releaseBuilds();
    control.building(true);
  }, () => {}, () => control.building(false)];
  control.holdBuilds();
  await whileBuildsHeld(folders.control, async () => {}, { onWait: waitTeller((line) => said.push(line)), sleep: async () => then.shift()?.() });
  assert.deepEqual(said, [
    'waiting for the purge that runs to end, for 30 minutes at the most',
    'waiting for the export that runs to end, for 30 minutes at the most',
    'waiting for the build that runs to end, for 15 minutes at the most',
  ]);
});

test('what a program in the site\'s project says is heard as it says it, and given whole once it has ended', async () => {
  const bin = mkdtempSync(join(root, 'bin-'));
  const go = join(bin, 'go');
  writeFileSync(join(bin, 'docker'), `#!/bin/sh\necho 'konzilo-backup: waiting' >&2\nwhile [ ! -e ${go} ]; do sleep 0.05; done\necho '{}'\nexit 1\n`, { mode: 0o755 });
  const docker = dockerOf({ folder: bin, env: { PATH: `${bin}:/usr/bin:/bin`, HOME: bin, KONZILO_CORE: bin } });
  const heard = [];
  const { status, stdout, stderr } = await docker.heard((line) => {
    heard.push([line, existsSync(go)]);
    writeFileSync(go, '');
  }, 'exec', 'backup');
  assert.deepEqual(heard, [['konzilo-backup: waiting', false]]);
  assert.deepEqual([status, stdout, stderr], [1, '{}\n', 'konzilo-backup: waiting\n']);
});
