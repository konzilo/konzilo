// Each container's share of a step, as its cgroup's `cpu.stat` counts it, read a few times a
// second from within Docker's machine (scripts/cpu-stat.js, ADR 0104).

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { cpuStatOf, FIELDS, readerScript, readingAt, servicesOf, stepOf } from '../scripts/cpu-stat.js';

const TEXT = 'usage_usec 1500000\nuser_usec 1000000\nsystem_usec 500000\nnr_periods 40\nnr_throttled 12\nthrottled_usec 300000\nnr_bursts 0\nburst_usec 0\n';

test("reads a cgroup's processor time and the periods its ceiling held it back in", () => {
  assert.deepEqual(cpuStatOf(TEXT), { usage_usec: 1500000, user_usec: 1000000, system_usec: 500000, nr_periods: 40, nr_throttled: 12, throttled_usec: 300000 });
  // A cgroup with no ceiling counts no periods.
  assert.deepEqual(cpuStatOf('usage_usec 7\nuser_usec 4\nsystem_usec 3\n'), { usage_usec: 7, user_usec: 4, system_usec: 3, nr_periods: null, nr_throttled: null, throttled_usec: null });
  assert.equal(cpuStatOf(null), null);
});

const A = 'a'.repeat(64);
const B = 'b'.repeat(64);
const C = 'c'.repeat(64);
const D = 'd'.repeat(64);
const cpu = (usage, throttled = 0, periods = 0) => ({ usage_usec: usage, user_usec: usage, system_usec: 0, nr_periods: periods, nr_throttled: throttled ? 1 : 0, throttled_usec: throttled });
const at = (moment, containers) => ({ at: moment, machine: { ...cpu(moment * 10) }, containers: Object.fromEntries(Object.entries(containers).map(([id, [usage, throttled, periods, memory = 64 * 1024 * 1024]]) => [id, { cpu: cpu(usage, throttled, periods), memory }])) });

test("gives each service's processor time and time held back over a step, with its memory", () => {
  const readings = [
    at(1000, { [A]: [100, 0, 10] }),
    at(1250, { [A]: [400, 50, 14, 96 * 1024 * 1024] }),
    at(1500, { [A]: [900, 80, 20, 80 * 1024 * 1024] }),
  ];
  const step = stepOf({ readings, from: 1010, to: 1600, services: { [A]: 'builder' } });
  assert.deepEqual(step.readings, { before: -10, after: -100 });
  assert.deepEqual(step.machine, { usage_usec: 5000 });
  assert.deepEqual(step.services.builder, { state: 'same', containers: 1, usage_usec: 800, user_usec: 800, system_usec: 0, nr_periods: 10, nr_throttled: 1, throttled_usec: 80, memoryMiB: { before: 64, after: 80, peak: 96 } });
});

test('tells a container that took nothing from one that came, went, was made anew or had its counters set back', () => {
  const readings = [
    at(0, { [A]: [500], [B]: [200], [C]: [300] }),
    // B is started again in place, its counters from zero; C is gone, made anew as D.
    at(250, { [A]: [500], [B]: [50], [D]: [40] }),
    at(500, { [A]: [500], [B]: [80], [D]: [70] }),
  ];
  const step = stepOf({ readings, from: 0, to: 500, services: { [A]: 'web', [B]: 'typesense', [C]: 'editors', [D]: 'editors' } });
  assert.equal(step.services.web.state, 'same');
  assert.equal(step.services.web.usage_usec, 0, 'a zero that is a zero');
  assert.equal(step.services.typesense.state, 'reset');
  assert.equal(step.services.typesense.usage_usec, 80, 'counted since its fall');
  assert.equal(step.services.editors.state, 'recreated');
  assert.equal(step.services.editors.containers, 2);
  assert.equal(step.services.editors.usage_usec, 70, "the new one's from zero, the old one's to its last reading");
});

test('counts a container that started within a step from zero, and one that came and went to its last reading', () => {
  const readings = [
    at(0, { [A]: [10] }),
    at(250, { [A]: [20], [B]: [30] }),
    at(500, { [A]: [30], [B]: [90], [C]: [5] }),
    at(750, { [A]: [40], [B]: [120] }),
  ];
  const step = stepOf({ readings, from: 100, to: 800, services: { [A]: 'seed', [B]: 'builder', [C]: 'code' } });
  assert.deepEqual(Object.fromEntries(Object.entries(step.services).map(([service, { state, usage_usec: usage }]) => [service, [state, usage]])), {
    builder: ['new', 120],
    code: ['came and went', 5],
    seed: ['same', 30],
  });
  // A container of no service named, another project's or the reader's own, is left out.
  assert.deepEqual(Object.keys(stepOf({ readings, from: 0, to: 800, services: { [A]: 'seed' } }).services), ['seed']);
  // A container gone before the step's end.
  assert.equal(stepOf({ readings, from: 600, to: 800, services: { [C]: 'code' } }).services.code.state, 'gone');
});

test('says where nothing was read before a step, and finds the reading at a moment', () => {
  const readings = [at(1000, { [A]: [10] }), at(1250, { [A]: [20] })];
  assert.equal(readingAt(readings, 999), null);
  assert.equal(readingAt(readings, 1249).at, 1000);
  const step = stepOf({ readings, from: 0, to: 500, services: { [A]: 'web' } });
  assert.deepEqual(step, { readings: { before: null, after: null }, machine: null, services: {} });
});

test("reads every container's counters and memory, and the machine's, from a cgroup tree", async () => {
  const root = mkdtempSync(join(tmpdir(), `konzilo-cgroups-${process.pid}-`));
  try {
    writeFileSync(join(root, 'cpu.stat'), TEXT);
    mkdirSync(join(root, 'docker', A), { recursive: true });
    writeFileSync(join(root, 'docker', A, 'cpu.stat'), TEXT);
    writeFileSync(join(root, 'docker', A, 'memory.current'), '1048576\n');
    // What is no container's: the folder's own files, and a cgroup without counters.
    mkdirSync(join(root, 'docker', 'buildkit'));
    mkdirSync(join(root, 'docker', B));
    const child = spawn(process.execPath, ['-e', readerScript(50, root)], { stdio: ['ignore', 'pipe', 'inherit'] });
    const line = await new Promise((resolve) => {
      let said = '';
      child.stdout.on('data', (chunk) => {
        said += chunk;
        if (said.includes('\n')) resolve(said.split('\n')[0]);
      });
    });
    child.kill();
    const read = JSON.parse(line);
    assert.equal(typeof read.at, 'number');
    assert.deepEqual(read.machine, cpuStatOf(TEXT));
    assert.deepEqual(read.containers, { [A]: { cpu: cpuStatOf(TEXT), memory: 1048576 } });
    assert.deepEqual(Object.keys(read.containers[A].cpu), FIELDS);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("names each container of a project by its service from Docker's events, and no container that only runs one of its images", () => {
  const event = (id, attributes) => ({ Action: 'create', Actor: { ID: id, Attributes: attributes } });
  const events = [
    event('a1', { 'com.docker.compose.project': 'p', 'com.docker.compose.service': 'web', 'com.docker.compose.oneoff': 'False' }),
    event('b2', { 'com.docker.compose.project': 'p', 'com.docker.compose.service': 'code', 'com.docker.compose.oneoff': 'True' }),
    // A container of an image Compose built, which carries the project's and a service's labels.
    event('c3', { 'com.docker.compose.project': 'p', 'com.docker.compose.service': 'accounts', name: 'reader' }),
    event('d4', { name: 'other' }),
  ];
  assert.deepEqual(servicesOf(events), { a1: 'web', b2: 'code' });
});
