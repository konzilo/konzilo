// Work done in a process of its own, within a limit of memory and of time (ADR 0114): what is given goes
// over whole and the answer comes back whole; work that takes too much ends that process and no other, and
// says which limit it was; and one process does many pieces of work where it may rest between them.

import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { buffer } from 'node:stream/consumers';
import { after, describe, test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';

import { comingFrom, handOver } from '../src/apart/handed.js';
import { apart, TookTooMuch, WorkFailed } from '../src/apart/index.js';

const folder = mkdtempSync(join(tmpdir(), `konzilo-apart-${process.pid}-`));
after(() => rmSync(folder, { recursive: true, force: true }));
const module = pathToFileURL(join(folder, 'work.mjs'));
writeFileSync(join(folder, 'work.mjs'), `
const kept = [];
export const whose = () => ({ process: process.pid });
export const twice = async (bytes, { note }) => ({ bytes: Buffer.concat([bytes, bytes]), note, files: new Map([['a/b', bytes]]) });
export const busy = (ms) => { const until = performance.now() + ms; while (performance.now() < until) {} return { process: process.pid }; };
export const idle = (ms) => new Promise((go) => setTimeout(() => go({ process: process.pid }), ms));
export const fill = (mb) => { const bytes = Buffer.alloc(mb * 1024 * 1024, 1); return { held: bytes.length }; };
export const keep = (mb) => { kept.push(Buffer.alloc(mb * 1024 * 1024, 1)); return busy(100); };
export const hold = (bytes) => { kept.push(Buffer.alloc(130 * 1024 * 1024, 1)); busy(100); return { length: bytes.length }; };
export const gone = () => process.kill(process.pid, 'SIGKILL');
export const broken = () => { throw new TypeError('no such thing'); };
`);
const LIMITS = { memory: 400, heap: 200 };
const by = (limit) => (error) => error instanceof TookTooMuch && error.by === limit;

describe('work done apart', { timeout: 60_000 }, () => {
  test('is given what it needs and answers with what it made, bytes and files whole', async () => {
    const work = apart(module, LIMITS);
    const bytes = Buffer.alloc(300_000, 7);
    const answer = await work.call('twice', bytes, { note: 'as given' });
    assert.deepEqual(answer, { bytes: Buffer.alloc(600_000, 7), note: 'as given', files: new Map([['a/b', bytes]]) });
    assert.notEqual((await work.call('whose')).process, process.pid);
  });

  test('goes on beside whoever asked, and one call after another', async () => {
    const work = apart(module, LIMITS);
    let turns = 0;
    const timer = setInterval(() => { turns += 1; }, 10);
    const met = [];
    await Promise.all([work.call('busy', 400).then(() => met.push('long')), work.call('busy', 1).then(() => met.push('short'))]);
    clearInterval(timer);
    assert.deepEqual(met, ['long', 'short']);
    assert.ok(turns > 20, `${turns} turns`);
  });

  test('that holds more memory than it may is ended, whatever holds it, and so is work that takes the processors longer', async () => {
    const work = apart(module, { ...LIMITS, memory: 200, work: 700 });
    await assert.rejects(work.call('fill', 400), by('memory'));
    await assert.rejects(work.call('busy', 5_000), by('work'));
    // Waiting is no work, so that a busy machine refuses nothing.
    assert.notEqual((await work.call('idle', 1_200)).process, process.pid);
  });

  test('that is not done by the clock is ended, and told apart from what the system ends', async () => {
    await assert.rejects(apart(module, { ...LIMITS, within: 500 }).call('idle', 20_000), by('clock'));
    await assert.rejects(apart(module, LIMITS).call('gone'), by('system'));
  });

  test('that breaks is told of in its own words, the process going on, and told apart from a process that cannot do it', async () => {
    const work = apart(module, { ...LIMITS, rests: Infinity });
    const { process: pid } = await work.call('whose');
    await assert.rejects(work.call('broken'), (error) => error instanceof WorkFailed && /TypeError: no such thing/.test(error.message));
    assert.equal((await work.call('whose')).process, pid);
    await work.end();
    await assert.rejects(apart(pathToFileURL(join(folder, 'none.mjs')), LIMITS).call('whose'), (error) => !(error instanceof WorkFailed || error instanceof TookTooMuch) && /no answer: [\s\S]*ERR_MODULE_NOT_FOUND/.test(error.message));
  });

  test('has a process for each call, or one for them all until it is ended or has rested its time', async () => {
    const whose = async (work) => (await work.call('whose')).process;
    const once = apart(module, LIMITS);
    assert.notEqual(await whose(once), await whose(once));
    const kept = apart(module, { ...LIMITS, rests: Infinity });
    const first = await whose(kept);
    assert.equal(await whose(kept), first);
    await kept.end();
    assert.throws(() => process.kill(first, 0), { code: 'ESRCH' });
    assert.notEqual(await whose(kept), first);
    await kept.end();
    const short = apart(module, { ...LIMITS, rests: 100 });
    const rested = await whose(short);
    await new Promise((go) => setTimeout(go, 600));
    assert.throws(() => process.kill(rested, 0), { code: 'ESRCH' });
  });

  test('counts nothing a process held from the calls before against a call', async () => {
    const work = apart(module, { memory: 250, heap: 100, rests: Infinity });
    const { process: first } = await work.call('keep', 130);
    assert.equal((await work.call('keep', 1)).process, first);
    const { process: second } = await work.call('keep', 130);
    assert.notEqual(second, first);
    await assert.rejects(work.call('fill', 400), by('memory'));
    await work.end();
  });

  test('that may take all the room there is waits for the program\'s one turn, and no process rests meanwhile', async () => {
    const one = apart(module, { ...LIMITS, alone: true, rests: Infinity });
    const other = apart(module, { ...LIMITS, alone: true });
    const met = [];
    const first = one.call('idle', 300).then(({ process: pid }) => {
      met.push('one');
      return pid;
    });
    const second = other.call('whose').then(() => met.push('other'));
    const pid = await first;
    await second;
    assert.deepEqual(met, ['one', 'other']);
    assert.throws(() => process.kill(pid, 0), { code: 'ESRCH' });
    await one.end();
  });

  test('gives the bytes away where it is told to, so that the program holds them once', async () => {
    const resting = apart(module, { ...LIMITS, rests: Infinity, gives: true });
    for (const call of ['the first', 'a later one']) {
      const bytes = Buffer.alloc(1_000_000, 3);
      await resting.call('twice', bytes, {});
      assert.equal(bytes.length, 0, call);
    }
    await resting.end();
    // What a process that has done others is given is kept until it is done, and given again where that one is
    // ended for what it held.
    const work = apart(module, { memory: 250, heap: 100, rests: Infinity, gives: true });
    for (let at = 0; at < 2; at += 1) assert.deepEqual(await work.call('hold', Buffer.alloc(1_000_000)), { length: 1_000_000 });
    await work.end();
    const kept = Buffer.alloc(1_000_000, 3);
    await apart(module, LIMITS).call('twice', kept, {});
    assert.equal(kept.length, 1_000_000);
  });

  test('that rests keeps no program from ending, and one it ends is waited for by a program with nothing else to do', async () => {
    const program = join(folder, 'program.mjs');
    writeFileSync(join(folder, 'ending.mjs'), `import { apart } from ${JSON.stringify(new URL('../src/apart/index.js', import.meta.url).href)};
const work = apart(${JSON.stringify(module.href)}, { memory: 400, heap: 200, rests: Infinity });
await work.call('whose');
await work.end();
console.log('done');`);
    assert.equal((await promisify(execFile)(process.execPath, [join(folder, 'ending.mjs')], { timeout: 10_000 })).stdout, 'done\n');
    writeFileSync(program, `import { apart } from ${JSON.stringify(new URL('../src/apart/index.js', import.meta.url).href)};
const work = apart(${JSON.stringify(module.href)}, { memory: 400, heap: 200, rests: 60_000 });
console.log((await work.call('whose')).process);`);
    const { stdout } = await promisify(execFile)(process.execPath, [program], { timeout: 10_000 });
    // Its process ends with it, since nothing more comes.
    const pid = Number(stdout);
    const until = performance.now() + 5_000;
    const runs = () => {
      try {
        return process.kill(pid, 0);
      } catch {
        return false;
      }
    };
    while (runs() && performance.now() < until) await new Promise((go) => setTimeout(go, 50));
    assert.equal(runs(), false);
  });
});

test('a pipe that many calls\' values go through is left as it was by each', async () => {
  const pipe = new PassThrough();
  const next = comingFrom(pipe);
  const listening = () => pipe.eventNames().reduce((sum, name) => sum + pipe.listenerCount(name), 0);
  const once = async () => assert.deepEqual((await Promise.all([next(), handOver(pipe, [Buffer.alloc(100_000)], { ends: false })]))[0], [Buffer.alloc(100_000)]);
  await once();
  const before = listening();
  for (let at = 0; at < 20; at += 1) await once();
  assert.ok(listening() <= before + 2, `${before}, then ${listening()}`);
});

test('files are handed over as they are, an empty one among them, and one cut short is told of', async () => {
  const given = ['name', null, Buffer.from('zip'), new Map([['a', Buffer.alloc(0)], ['b/c', Buffer.alloc(200_000, 7)]]), { runs: '0.45' }];
  const pipe = new PassThrough();
  const next = comingFrom(pipe);
  const handed = handOver(pipe, given, { ends: false }).then(() => handOver(pipe, ['more']));
  assert.deepEqual([await next(), await next(), await next()], [given, ['more'], null]);
  await handed;
  const sent = new PassThrough();
  const [whole] = await Promise.all([buffer(sent), handOver(sent, given)]);
  const cut = new PassThrough();
  cut.end(whole.subarray(0, 100_000));
  await assert.rejects(comingFrom(cut)(), /ended before all had come/);
});
