// A build that is stopped, or whose builder is killed, holds nothing up (ADR 0078, ADR 0099): one
// stopped by a signal takes its mark away, one that was killed leaves a mark that is known at once
// as left behind, and one that runs is waited for however long it takes.

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { holdBuilds } from '../src/archive/volumes.js';
import { collectionFor, collectionMark } from '../src/backup/marks.js';
import { buildControl } from '../src/build/record.js';

const BUILDER = fileURLToPath(new URL('lib/builder-at-work.mjs', import.meta.url));
const root = mkdtempSync(join(tmpdir(), 'konzilo-left-build-'));
const builders = new Set();
after(() => {
  for (const builder of builders) builder.kill('SIGKILL');
  rmSync(root, { recursive: true, force: true });
});

// A builder in the middle of a build: its folder of marks, and `end(signal)`, which ends it by the
// signal and waits until it has gone.
async function builderAtWork() {
  const folder = mkdtempSync(join(root, 'control-'));
  const builder = spawn(process.execPath, [BUILDER, folder], { stdio: ['ignore', 'pipe', 'inherit'] });
  builders.add(builder);
  await once(builder.stdout, 'data');
  return {
    folder,
    async end(signal) {
      builder.kill(signal);
      await once(builder, 'exit');
      builders.delete(builder);
    },
  };
}
// A folder of marks a builder of an earlier release has begun a build in, which locks nothing, and
// says only how long it waits for a command as it starts.
function earlierBuilderAtWork(folder = mkdtempSync(join(root, 'control-'))) {
  writeFileSync(join(folder, 'builder-started'), '60000\n');
  writeFileSync(join(folder, 'building'), '');
  return folder;
}
const exportMark = () => collectionMark(collectionFor('export'), Date.now());

for (const signal of ['SIGTERM', 'SIGINT']) {
  test(`leaves no mark of the build it was making where ${signal} stops the builder`, async () => {
    const { folder, end } = await builderAtWork();
    assert.equal(existsSync(join(folder, 'building')), true);
    await end(signal);
    assert.equal(existsSync(join(folder, 'building')), false);
  });
}

test('lets an export begin at once where the builder was killed in the middle of a build, and waits for it until then', async () => {
  const { folder, end } = await builderAtWork();
  const control = buildControl(folder);
  let looks = 0;
  const held = await holdBuilds(folder, {
    mark: exportMark(),
    within: 5000,
    every: 10,
    sleep: async () => {
      looks += 1;
      assert.equal(control.isBuilding(), true, 'a build that runs');
      if (looks === 5) await end('SIGKILL');
    },
  });
  assert.equal(looks, 5, 'waited for while it ran, and not once it was gone');
  assert.deepEqual(held, { wroteMark: true, building: false, purging: false, collecting: false });
});

test('waits for a build of a builder that locks none, as an earlier release\'s, also where one that did was killed there before', async () => {
  const { folder, end } = await builderAtWork();
  await end('SIGKILL');
  for (const one of [earlierBuilderAtWork(), earlierBuilderAtWork(folder)]) {
    let clock = 0;
    const held = await holdBuilds(one, { mark: exportMark(), within: 1000, now: () => clock, sleep: async () => {
      clock += 600;
    } });
    assert.equal(held.building, true);
  }
});

test('says once, and at once, that it waits for the build that runs, and for how long at the most, and nothing where it waits for none', async () => {
  const folder = mkdtempSync(join(root, 'control-'));
  const control = buildControl(folder);
  const said = [];
  const looked = [];
  const waits = { mark: exportMark(), within: 15 * 60_000, onWait: (wait) => said.push(wait), sleep: async () => {
    looked.push([...said]);
    if (looked.length === 3) control.building(false);
  } };
  assert.equal((await holdBuilds(folder, waits)).wroteMark, true);
  assert.deepEqual(said, []);
  control.releaseBuilds();
  control.building(true);
  await holdBuilds(folder, waits);
  const once = [{ holder: 'build', atMost: 15 * 60_000 }];
  assert.deepEqual(looked, [once, once, once]);
});
