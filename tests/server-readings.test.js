// What the server test reads of each container's cgroup and of the server around each of its
// measures (server/lib/readings.js): each container's processor counters and memory as its cgroup
// keeps them, and the server's swap, before and after, told apart where a container was made, started
// again or stopped in between, so that a counter begun again from nothing is never read as a measure
// that took nothing.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { changeOf, heldBack, readingsOf, READ } from '../server/lib/readings.js';

const MiB = 1024 * 1024;

// What READ prints on a server, with `containers` each { name, id, started, running, cpu, peak,
// current, events } and the server's swap.
const printed = ({ containers, swap = { pswpin: 0, pswpout: 0, total: 0, free: 0 } }) => [
  ...containers.flatMap(({ name, id, running = true, started, oom = false, cpu, peak, current, events = {} }) => [
    `container ${name} ${id} ${running} ${running ? 4242 : 0} ${started} ${oom}`,
    ...(running ? [
      ...Object.entries({ usage_usec: 0, user_usec: 0, system_usec: 0, nr_periods: 0, nr_throttled: 0, throttled_usec: 0, nr_bursts: 0, burst_usec: 0, ...cpu }).map(([key, value]) => `cpu ${key} ${value}`),
      `memory peak ${peak}`,
      `memory current ${current}`,
      ...Object.entries({ low: 0, high: 0, max: 0, oom: 0, oom_kill: 0, oom_group_kill: 0, ...events }).map(([key, value]) => `events ${key} ${value}`),
    ] : []),
  ]),
  `host pswpin ${swap.pswpin}`,
  `host pswpout ${swap.pswpout}`,
  `host SwapTotal: ${swap.total}`,
  `host SwapFree: ${swap.free}`,
  '',
].join('\n');

const builder = { name: 'site-builder-1', id: 'a'.repeat(64), started: '2026-12-20T10:00:00.1Z' };
const web = { name: 'site-web-1', id: 'b'.repeat(64), started: '2026-12-20T10:00:00.2Z' };

test('reads each container of the project, its processor counters, memory and memory events, and the server\'s swap', () => {
  const read = readingsOf(printed({
    containers: [
      { ...builder, cpu: { usage_usec: 1_500_000, nr_periods: 300, nr_throttled: 12, throttled_usec: 810_000 }, peak: 300 * MiB, current: 120 * MiB, events: { oom: 1, oom_kill: 1 } },
      { ...web, running: false },
    ],
    swap: { pswpin: 7, pswpout: 9, total: 2_097_148, free: 2_000_000 },
  }));
  assert.deepEqual(read.containers['site-builder-1'], {
    id: builder.id,
    running: true,
    started: builder.started,
    oomKilled: false,
    cpu: { usage_usec: 1_500_000, user_usec: 0, system_usec: 0, nr_periods: 300, nr_throttled: 12, throttled_usec: 810_000, nr_bursts: 0, burst_usec: 0 },
    memory: { peak: 300 * MiB, current: 120 * MiB },
    events: { low: 0, high: 0, max: 0, oom: 1, oom_kill: 1, oom_group_kill: 0 },
  });
  assert.deepEqual(read.containers['site-web-1'], { id: web.id, running: false, started: web.started, oomKilled: false, cpu: null, memory: null, events: null });
  assert.deepEqual(read.host, { pswpin: 7, pswpout: 9, swapTotalKiB: 2_097_148, swapFreeKiB: 2_000_000 });
});

test('reads a memory peak the kernel does not keep as unknown, not as nothing', () => {
  const text = printed({ containers: [{ ...builder, cpu: {}, peak: 0, current: MiB }] }).replace('memory peak 0', 'memory peak -');
  assert.equal(readingsOf(text).containers['site-builder-1'].memory.peak, null);
});

test('gives what a measure took of a container that ran throughout as what its counters rose by, and the peak as the measure\'s where it rose', () => {
  const before = readingsOf(printed({ containers: [{ ...builder, cpu: { usage_usec: 1_000_000, nr_periods: 100, nr_throttled: 2, throttled_usec: 10_000 }, peak: 200 * MiB, current: 100 * MiB }], swap: { pswpin: 3, pswpout: 4, total: 100, free: 100 } }));
  const after = readingsOf(printed({ containers: [{ ...builder, cpu: { usage_usec: 4_000_000, nr_periods: 400, nr_throttled: 52, throttled_usec: 2_510_000 }, peak: 350 * MiB, current: 150 * MiB, events: { oom_kill: 1 } }], swap: { pswpin: 3, pswpout: 14, total: 100, free: 60 } }));
  const change = changeOf(before, after);
  assert.deepEqual(change.containers['site-builder-1'], {
    since: 'before',
    cpu: { usage_usec: 3_000_000, nr_periods: 300, nr_throttled: 50, throttled_usec: 2_500_000 },
    memory: { peakMiB: 350, peakIn: 'measure', currentMiB: 150 },
    oom: 0,
    oomKills: 1,
    oomKilled: false,
  });
  assert.deepEqual(change.host, { swappedInPages: 0, swappedOutPages: 10, swapUsedKiB: { before: 0, after: 40 } });
});

test('says a peak reached before the measure began is no peak of the measure\'s', () => {
  const one = (peak, current) => readingsOf(printed({ containers: [{ ...builder, cpu: {}, peak, current }] }));
  assert.deepEqual(changeOf(one(300 * MiB, 100 * MiB), one(300 * MiB, 110 * MiB)).containers['site-builder-1'].memory, { peakMiB: 300, peakIn: 'earlier', currentMiB: 110 });
});

test('reads a container started again during the measure from its new cgroup, whose counters began at nothing, and says so', () => {
  const before = readingsOf(printed({ containers: [{ ...builder, cpu: { usage_usec: 9_000_000, nr_periods: 900, nr_throttled: 90, throttled_usec: 900_000 }, peak: 400 * MiB, current: 100 * MiB }] }));
  const after = readingsOf(printed({ containers: [{ ...builder, started: '2026-12-20T10:05:00.1Z', cpu: { usage_usec: 2_000_000, nr_periods: 50, nr_throttled: 5, throttled_usec: 40_000 }, peak: 250 * MiB, current: 90 * MiB }] }));
  const { since, cpu, memory } = changeOf(before, after).containers['site-builder-1'];
  assert.equal(since, 'started again');
  assert.deepEqual(cpu, { usage_usec: 2_000_000, nr_periods: 50, nr_throttled: 5, throttled_usec: 40_000 });
  assert.deepEqual(memory, { peakMiB: 250, peakIn: 'measure', currentMiB: 90 });
});

test('tells a container made again, one made during the measure, one stopped and one gone from one that took nothing', () => {
  const quiet = { cpu: { usage_usec: 10, nr_periods: 1 }, peak: MiB, current: MiB };
  const before = readingsOf(printed({ containers: [{ ...builder, ...quiet }, { ...web, ...quiet }, { name: 'site-seed-1', id: 'c'.repeat(64), started: 's', ...quiet }, { name: 'site-code-1', id: 'd'.repeat(64), started: 's', ...quiet }] }));
  const after = readingsOf(printed({ containers: [
    { ...builder, id: 'e'.repeat(64), ...quiet },
    { ...web, running: false },
    { name: 'site-preview-1', id: 'f'.repeat(64), started: 's', ...quiet },
    { name: 'site-code-1', id: 'd'.repeat(64), started: 's', ...quiet },
  ] }));
  const { containers } = changeOf(before, after);
  assert.equal(containers['site-builder-1'].since, 'made again');
  assert.deepEqual(containers['site-builder-1'].cpu, { usage_usec: 10, nr_periods: 1, nr_throttled: 0, throttled_usec: 0 });
  assert.equal(containers['site-preview-1'].since, 'made');
  assert.deepEqual(containers['site-web-1'], { since: 'stopped', cpu: null, memory: null, oom: null, oomKills: null, oomKilled: false });
  assert.deepEqual(containers['site-seed-1'], { since: 'gone', cpu: null, memory: null, oom: null, oomKills: null, oomKilled: null });
  assert.deepEqual(containers['site-code-1'].cpu, { usage_usec: 0, nr_periods: 0, nr_throttled: 0, throttled_usec: 0 }, 'a container that took nothing is read as nothing');
});

test('says a container that ran neither before nor after the measure, such as one that ran once at the start, ran not at all, and leaves it out of the line', () => {
  const seed = { name: 'site-seed-1', id: 'c'.repeat(64), started: 's', running: false };
  const before = readingsOf(printed({ containers: [{ ...builder, cpu: {}, peak: MiB, current: MiB }, seed] }));
  const change = changeOf(before, before);
  assert.deepEqual(change.containers['site-seed-1'], { since: 'not running', cpu: null, memory: null, oom: null, oomKills: null, oomKilled: false });
  assert.equal(heldBack(change), 'held back: none; no memory killed; no swap');
});

test('takes a counter that fell, with the container the same, for one begun again, and gives no figure for it', () => {
  const before = readingsOf(printed({ containers: [{ ...builder, cpu: { usage_usec: 9_000, nr_periods: 9 }, peak: MiB, current: MiB }] }));
  const after = readingsOf(printed({ containers: [{ ...builder, cpu: { usage_usec: 5_000, nr_periods: 12 }, peak: MiB, current: MiB }] }));
  const { since, cpu } = changeOf(before, after).containers['site-builder-1'];
  assert.equal(since, 'counters begun again');
  assert.equal(cpu, null);
});

test('says in a line which containers a measure held back, by how many periods and how long, and any memory killed or swap', () => {
  const before = readingsOf(printed({ containers: [{ ...builder, cpu: {}, peak: MiB, current: MiB }, { ...web, cpu: {}, peak: MiB, current: MiB }] }));
  const after = readingsOf(printed({ containers: [
    { ...builder, cpu: { usage_usec: 3_000_000, nr_periods: 400, nr_throttled: 37, throttled_usec: 1_234_000 }, peak: MiB, current: MiB },
    { ...web, cpu: { usage_usec: 10_000, nr_periods: 3 }, peak: MiB, current: MiB },
  ] }));
  assert.equal(heldBack(changeOf(before, after)), 'held back: site-builder-1 in 37 of 400 periods, 1.23 s; no memory killed; no swap');
  assert.equal(heldBack(changeOf(before, before)), 'held back: none; no memory killed; no swap');
  const killed = readingsOf(printed({ containers: [{ ...builder, cpu: {}, peak: MiB, current: MiB, events: { oom_kill: 2 } }, { ...web, running: false }], swap: { pswpin: 1, pswpout: 5, total: 0, free: 0 } }));
  assert.equal(heldBack(changeOf(before, killed)), 'held back: none; memory killed in site-builder-1 2 times; swapped 1 page in and 5 out; site-web-1 stopped');
});

test('reads every container of the project on the server by its cgroup, found from its process, and the server\'s swap', () => {
  const script = READ('site');
  assert.match(script, /label=com\.docker\.compose\.project=site/);
  assert.match(script, /\/proc\/\$pid\/cgroup/);
  for (const file of ['cpu.stat', 'memory.peak', 'memory.current', 'memory.events']) assert.ok(script.includes(file), file);
  assert.match(script, /pswpin\|pswpout/);
});
