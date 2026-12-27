// An update's claim on the site's builds (ADR 0013): from before it holds what people save until the new
// version's first build is made. It begins once nothing holds the builds, and no purge begins and no
// collection of a person's holds them until it has ended (ADR 0078).

import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { after, test } from 'node:test';

import { collectionFor, collectionMark } from '../src/backup/marks.js';
import { buildControl } from '../src/build/record.js';
import { purgeControl } from '../src/purge/control.js';
import { purgeOnRequest } from '../src/purge/program.js';
import { claimWhileAsked } from '../src/trial/claim.js';

const root = mkdtempSync(join(tmpdir(), `konzilo-update-claim-${process.pid}-`));
after(() => rmSync(root, { recursive: true, force: true }));
const controlOf = () => {
  const folder = mkdtempSync(join(root, 'control-'));
  return { folder, control: buildControl(folder) };
};
const moment = (ms) => new Promise((go) => setTimeout(go, ms));

// The claim's program over the folder `folder`, asked for until `end()`: what it `said`, and `answered`,
// its first answer that is not that it waits.
function claimIn(folder, { within = 5000, ...options } = {}) {
  const input = new PassThrough();
  const said = [];
  let done;
  const answered = new Promise((answer) => {
    done = claimWhileAsked({ folder, input, within, ...options, every: 5, say: (line) => {
      said.push(line);
      if (!line.waits) answer(line);
    } });
  });
  return { said, answered, done, end: async () => {
    input.end();
    await done;
  } };
}

test('claims the builds at once where nothing holds them, until it is told to end', async () => {
  const { folder, control } = controlOf();
  assert.equal(control.isUpdating(), false);
  const claim = claimIn(folder);
  assert.deepEqual(await claim.answered, { taken: true });
  assert.deepEqual(claim.said, [{ taken: true }]);
  assert.equal(control.isUpdating(), true);
  await claim.end();
  assert.equal(control.isUpdating(), false);
});

test('waits for a purge and for a backup or an export that holds the builds, saying so once for each, and goes on once each has let go', async () => {
  const { folder, control } = controlOf();
  control.holdBuilds();
  const claim = claimIn(folder, { within: 30 * 60_000 });
  await moment(40);
  assert.equal(control.isUpdating(), true, 'no other purge begins meanwhile');
  control.holdBuilds(collectionMark(collectionFor('export'), Date.now()));
  await moment(40);
  assert.deepEqual(claim.said, [{ waits: 'waiting for the purge that runs to end, for 30 minutes at the most' }, { waits: 'waiting for the export that runs to end, for 30 minutes at the most' }]);
  control.releaseBuilds();
  assert.deepEqual(await claim.answered, { taken: true });
  await claim.end();
});

test('takes away what a backup that was killed left, which the new version\'s builder would wait for', async () => {
  const { folder, control } = controlOf();
  control.holdBuilds(collectionMark(collectionFor('backup'), Date.now() - 10 * 60_000));
  const claim = claimIn(folder);
  assert.deepEqual(await claim.answered, { taken: true });
  assert.deepEqual([claim.said.length, control.buildsHeld()], [1, false]);
  await claim.end();
});

test('gives its claim up where the builds are held for longer than it waits, or where nobody asks for it any more, and leaves the hold as it is', async () => {
  const { folder, control } = controlOf();
  control.holdBuilds();
  const claim = claimIn(folder, { within: 30 });
  assert.match((await claim.answered).refused, /^the purge that runs has held the site's builds back for/);
  await claim.done;
  assert.deepEqual([control.isUpdating(), control.buildsHeldBy()], [false, '']);
  const stopped = claimIn(folder);
  await moment(20);
  await stopped.end();
  assert.deepEqual([control.isUpdating(), control.buildsHeldBy(), stopped.said.some(({ taken }) => taken)], [false, '', false]);
});

// The site may be down until such an update has ended, and what holds the builds may then never let go.
test('keeps its claim though the builds are still held once it has waited, where an update that was stopped is finished', async () => {
  const { folder, control } = controlOf();
  control.holdBuilds();
  const claim = claimIn(folder, { within: 0, goesOn: true });
  assert.deepEqual(await claim.answered, { taken: true, despite: 'the purge that runs still holds the site\'s builds back' });
  assert.deepEqual([claim.said.length, control.isUpdating(), control.buildsHeldBy()], [1, true, '']);
  await claim.end();
  assert.equal(control.isUpdating(), false);
});

test('waits for an export or a backup also where the purge\'s program does not run, and goes on at once only for a purge, which that program alone can end', async () => {
  const { folder, control } = controlOf();
  control.holdBuilds(collectionMark(collectionFor('export'), Date.now()));
  const claim = claimIn(folder, { within: 5000, goesOn: true, purges: false });
  await moment(40);
  assert.deepEqual(claim.said, [{ waits: 'waiting for the export that runs to end, for 1 minute at the most' }]);
  const began = performance.now();
  control.holdBuilds();
  assert.deepEqual(await claim.answered, { taken: true, despite: 'the purge that runs still holds the site\'s builds back' });
  assert.ok(performance.now() - began < 2500, 'at once');
  assert.equal(claim.said.length, 2);
  await claim.end();
});

// The purge's program over the builds' marks of `control`, until the test `t` has ended, which says in
// `made` each purge it made, and whether it was during an update's claim.
function purging(t, control) {
  const purges = purgeControl(mkdtempSync(join(root, 'purge-')));
  const made = [];
  let going = true;
  const done = purgeOnRequest({ control, purgeControl: purges, every: 5, going: () => going, warn: assert.fail, purge: async ({ path }) => {
    made.push({ path, updating: control.isUpdating() });
    return {};
  } });
  t.after(async () => {
    going = false;
    await done;
  });
  return { purges, made };
}

test('lets no purge begin until its claim has ended, one asked for before it or after, and then has it made', async (t) => {
  const { folder, control } = controlOf();
  control.writeRecord({ at: '2026-12-26T09:00:00Z', outcome: 'published' });
  const claim = claimIn(folder);
  await claim.answered;
  const { purges, made } = purging(t, control);
  purges.askPurge({ id: 'p1', path: 'articles/aaaaaaaaaaaa.md' });
  // As the new version's builder asks before its first build, each time it looks.
  let held = 0;
  for (let looks = 0; looks < 60; looks += 1) {
    if (control.buildsHeld()) held += 1;
    await moment(1);
  }
  assert.deepEqual([made, held], [[], 0]);
  assert.equal(purges.purgeRequest().id, 'p1', 'it waits');
  await claim.end();
  await moment(40);
  assert.deepEqual(made, [{ path: 'articles/aaaaaaaaaaaa.md', updating: false }]);
});

test('lets a purge that holds the builds already end first, as one that is unfinished until an Admin has it finished', async (t) => {
  const { folder, control } = controlOf();
  const { purges, made } = purging(t, control);
  purges.writeProgress({ id: 'p1', request: { id: 'p1', path: 'articles/aaaaaaaaaaaa.md' }, steps: ['source'] });
  control.holdBuilds();
  const claim = claimIn(folder);
  await moment(30);
  assert.deepEqual([made, claim.said.length], [[], 1]);
  purges.askPurge({ id: 'p1', finish: true });
  assert.deepEqual(await claim.answered, { taken: true });
  assert.deepEqual(made, [{ path: 'articles/aaaaaaaaaaaa.md', updating: true }]);
  await claim.end();
});
