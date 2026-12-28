// What the service for editors and the purge's program share (ADR 0078): a purge asked for is either
// taken up by the program or taken back by the service, whichever comes first, and never both.

import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { Worker } from 'node:worker_threads';

import { purgeControl } from '../src/purge/control.js';

const root = mkdtempSync(join(tmpdir(), `konzilo-purge-control-${process.pid}-`));
after(() => rmSync(root, { recursive: true, force: true }));
const controls = () => [purgeControl(mkdtempSync(join(root, 'shared-'))), purgeControl(null)];

test('takes a purge asked for back until the program has taken it up, which keeps it until it is done', () => {
  for (const control of controls()) {
    assert.equal(control.takeUpPurge(), null, 'none is asked for');
    assert.equal(control.takePurgeBack('p1'), false);
    control.askPurge({ id: 'p1', path: 'articles/a.md' });
    assert.equal(control.takePurgeBack('p2'), false, 'another');
    assert.equal(control.purgeTakenUp('p1'), false);
    assert.equal(control.takePurgeBack('p1'), true);
    assert.deepEqual([control.purgeRequest(), control.takeUpPurge()], [null, null]);

    control.askPurge({ id: 'p3', path: 'articles/a.md' });
    assert.deepEqual(control.takeUpPurge(), { id: 'p3', path: 'articles/a.md' });
    assert.deepEqual([control.purgeTakenUp('p3'), control.takePurgeBack('p3')], [true, false]);
    assert.deepEqual(control.purgeRequest(), { id: 'p3', path: 'articles/a.md' });
    assert.deepEqual(control.takeUpPurge(), { id: 'p3', path: 'articles/a.md' }, 'as a program that starts again does');
    control.takePurgeRequest('p2');
    assert.equal(control.purgeRequest().id, 'p3', 'by its name alone');
    control.takePurgeRequest('p3');
    assert.deepEqual([control.purgeRequest(), control.purgeTakenUp('p3')], [null, false]);
  }
});

test('has a purge asked for take the place of one taken up before it, as where the service has given that up', () => {
  for (const control of controls()) {
    control.askPurge({ id: 'p1', path: 'articles/a.md' });
    control.takeUpPurge();
    control.askPurge({ id: 'p2', path: 'articles/b.md' });
    assert.deepEqual([control.purgeRequest().id, control.purgeTakenUp('p1'), control.purgeTakenUp('p2')], ['p2', false, false]);
    assert.equal(control.takeUpPurge().id, 'p2');
  }
});

const ASKED = { id: 'p1', path: 'articles/a.md', collection: 'articles', kind: 'post', by: { login: 'anna', name: 'Anna' }, at: '2026-11-26T10:00:00Z' };

// The history a backup brings back is as it was before anything the purge did to it.
test('keeps of a site whose data a backup takes the place of the purge asked for and not made, as it was asked for, and nothing of how far it had come', () => {
  const left = (standing) => controls().map((control) => {
    standing(control);
    control.askSearch({ id: 's1', passage: 'Ebba' });
    control.answerSearch({ id: 's1', found: null });
    const kept = control.keepAsked();
    assert.deepEqual(control.keepAsked(), kept, 'the same again, as where it was stopped');
    assert.deepEqual([control.purgeState(), control.progress(), control.searchRequest(), control.searchAnswer()], [null, null, null, null]);
    assert.deepEqual([control.purgeRequest(), control.purgeTakenUp('p1')], [kept, false]);
    return kept;
  });
  const each = (one) => [one, one];
  assert.deepEqual(left(() => {}), each(null));
  assert.deepEqual(left((control) => control.askPurge(ASKED)), each(ASKED));
  assert.deepEqual(left((control) => {
    control.askPurge(ASKED);
    control.takeUpPurge();
    control.writePurgeState({ id: 'p1', state: 'running' });
    control.writeProgress({ id: 'p1', request: ASKED, steps: ['planned', 'source'], planned: {} });
  }), each(ASKED), 'one under way');
  assert.deepEqual(left((control) => {
    control.askPurge({ id: 'p1', finish: true });
    control.writePurgeState({ id: 'p1', state: 'unfinished' });
    control.writeProgress({ id: 'p1', request: ASKED, steps: ['planned', 'source'], planned: {} });
  }), each(ASKED), 'one an Admin has asked to have finished');
  assert.deepEqual(left((control) => {
    control.writePurgeState({ id: 'p1', state: 'unfinished' });
    control.writeProgress({ id: 'p1', request: ASKED, steps: ['planned', 'source'], planned: {} });
  }), each(ASKED), 'one that is unfinished');
  assert.deepEqual(left((control) => {
    control.writePurgeState({ id: 'p1', state: 'unfinished' });
    control.writeProgress({ id: 'p1', request: ASKED, steps: ['planned'], planned: {}, lifting: { rule: null } });
  }), each(ASKED), 'one of which it is not known whether it pushed the source');
  assert.deepEqual(left((control) => {
    control.askPurge(ASKED);
    control.takeUpPurge();
    control.writePurgeState({ id: 'p1', state: 'done' });
  }), each(null), 'one that is done');
  assert.deepEqual(left((control) => {
    control.askPurge(ASKED);
    control.takeUpPurge();
    control.writePurgeState({ id: 'p1', state: 'running' });
    control.writeProgress({ id: 'p1', request: ASKED, steps: ['planned'], planned: {} });
    control.takePurgeRequest('p1');
  }), each(null), 'one the service gave up on, which an Admin has been told was not made');
  assert.deepEqual(left((control) => {
    control.askPurge(ASKED);
    control.takeUpPurge();
    control.writePurgeState({ id: 'p1', state: 'failed', reason: 'not-found' });
  }), each(null), 'one that was refused');
});

test('keeps a purge that waits for forms, and the forms it waits for, until it is taken away by its name', () => {
  const waiting = { ...ASKED, course: 'wait', held: [{ form: 'articles/b', tab: 'tab-bbbbbbbb', login: 'ebba', name: 'Ebba', since: '2026-11-26T09:00:00Z' }] };
  for (const control of controls()) {
    assert.equal(control.waitingPurge(), null);
    control.keepWaiting(waiting);
    assert.equal(control.keepAsked(), null, 'the program is asked for none');
    assert.deepEqual(control.waitingPurge(), waiting);
    control.takeWaiting('p2');
    assert.deepEqual(control.waitingPurge(), waiting);
    control.takeWaiting('p1');
    assert.equal(control.waitingPurge(), null);
  }
});

test('gives a purge that is stopped as the program takes it up to one of the two, each time', async () => {
  const ROUNDS = 300;
  const folder = mkdtempSync(join(root, 'raced-'));
  const control = purgeControl(folder);
  // The round both are at, the program's word on it, and the rounds it has answered.
  const shared = new Int32Array(new SharedArrayBuffer(12));
  const program = new Worker(`
    const { workerData: { shared, folder, module, ROUNDS } } = require('node:worker_threads');
    import(module).then(({ purgeControl }) => {
      const control = purgeControl(folder);
      for (let round = 1; round <= ROUNDS; round += 1) {
        while (Atomics.load(shared, 0) < round) Atomics.wait(shared, 0, round - 1);
        Atomics.store(shared, 1, control.takeUpPurge() === null ? 0 : 1);
        Atomics.store(shared, 2, round);
        Atomics.notify(shared, 2);
      }
    });
  `, { eval: true, workerData: { shared, folder, module: new URL('../src/purge/control.js', import.meta.url).href, ROUNDS } });
  const ended = new Promise((resolve, reject) => {
    program.on('exit', resolve);
    program.on('error', reject);
  });
  const both = [];
  let stopped = 0;
  for (let round = 1; round <= ROUNDS; round += 1) {
    const id = `p${round}`;
    control.askPurge({ id, path: 'articles/a.md' });
    Atomics.store(shared, 0, round);
    Atomics.notify(shared, 0);
    // A little later each round, over and over, so that the two meet at every step.
    for (let spun = 0; spun < (round % 50) * 400; spun += 1) Atomics.load(shared, 0);
    const back = control.takePurgeBack(id);
    while (Atomics.load(shared, 2) < round) if (Atomics.wait(shared, 2, round - 1, 10_000) === 'timed-out') assert.fail('the program does not answer');
    const taken = Atomics.load(shared, 1) === 1;
    if (back === taken) both.push({ id, back, taken });
    if (back) stopped += 1;
    control.takePurgeRequest(id);
  }
  await ended;
  assert.deepEqual(both, [], `${stopped} of ${ROUNDS} were stopped`);
  assert.deepEqual(readdirSync(folder), [], 'nothing of a purge is left behind');
});
