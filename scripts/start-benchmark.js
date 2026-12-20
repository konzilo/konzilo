#!/usr/bin/env node
// The benchmark of a site's start (ADR 0104): a site of the acceptance suite with an Admin and an
// Editor, made, its images built, started, each person signed in once, and removed, through the
// suite's own module (acceptance/lib/site.js), under each profile in turn, `--repeats` times, the
// order of the profiles turned round at each repeat. Beside the time of each step the module
// takes, it reads each container's `cpu.stat` and memory a few times a second from within
// Docker's machine (scripts/cpu-stat.js), from the image build's end until the site is gone, and
// the machine's memory around each step, and gives each step's share: how much processor time
// each container took, in how many periods its ceiling held it back and for how long, which
// container came, went, was made anew or had its counters set back. It writes `benchmark.json` into
// a report of its own in the gate's report folder, beside the module's marks, and prints each
// step's figures under each profile. It starts Compose and a browser, so it takes the machine's
// one turn first (scripts/turn.js).
//
//   node scripts/start-benchmark.js [--repeats 2] [--profiles ceilings,free]

import { spawn, spawnSync } from 'node:child_process';
import { closeSync, mkdtempSync, openSync, readFileSync, realpathSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';

import { buildImages, keptSignIn, makeSite, PROFILES } from '../acceptance/lib/site.js';
import { readerScript, stepOf } from './cpu-stat.js';
import { openRun } from './gate-report.js';
import { readHost, sampleOf } from './gate-host.js';
import { removeByName } from './teardown.js';
import { takeTurn } from './turn.js';

const { values } = parseArgs({ options: { repeats: { type: 'string', default: '2' }, profiles: { type: 'string', default: PROFILES.join(',') } } });
const repeats = Number(values.repeats);
const profiles = values.profiles.split(',').filter(Boolean);
for (const profile of profiles) if (!PROFILES.includes(profile)) throw new Error(`no profile ${profile}: ${PROFILES.join(', ')}`);

const wait = (ms) => new Promise((go) => setTimeout(go, ms));
const lines = (file) => {
  try {
    return readFileSync(file, 'utf8').split('\n').filter(Boolean).flatMap((line) => {
      try {
        return [JSON.parse(line)];
      } catch {
        return [];
      }
    });
  } catch {
    return [];
  }
};

// The machine's memory now, as a sample of the gate's has it.
const memory = () => {
  const { record } = sampleOf({ at: new Date(), ...readHost(), containers: { missing: 'not asked' } });
  const { gauges } = record;
  return { at: Date.now(), dockerVmMiB: gauges.processes?.['docker-vm']?.rssMiB ?? null, freeMiB: gauges.freeMiB, compressorMiB: gauges.compressorMiB, swapUsedMiB: gauges.swapUsedMiB, pressure: gauges.pressure };
};

// The reader, in a container of the site's builder image, which shares Docker's machine's cgroup
// namespace and reaches no network, writing into `file`. The image's labels, which Compose gave
// it, are emptied, so that the reader is no container of the site's project.
const startReader = (name, image, file) => {
  const out = openSync(file, 'w');
  const child = spawn('docker', ['run', '--rm', '--name', name, '--cgroupns=host', '--label', 'com.docker.compose.project=', '--label', 'com.docker.compose.service=', '--network', 'none', '--read-only', '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges:true', image, 'node', '-e', readerScript(250)], { stdio: ['ignore', out, 'ignore'] });
  closeSync(out);
  return child;
};
const sizeOf = (file) => {
  try {
    return statSync(file).size;
  } catch {
    return 0;
  }
};

// Each of the project's containers by its ID, with its service, from what Docker's events said:
// only those Compose made, which carry its `oneoff` label, as an image's own labels do not.
const servicesOf = (file) => Object.fromEntries(lines(file).filter((event) => event.Actor?.Attributes?.['com.docker.compose.oneoff'] !== undefined).map((event) => [event.id ?? event.Actor?.ID, event.Actor?.Attributes?.['com.docker.compose.service']]).filter(([id, service]) => id && service));

// The ceiling on processors each of the project's containers was started with, as Docker holds
// it, in processors, or null for none.
const ceilingsOf = (site) => {
  const ids = site.compose('ps', '--all', '--quiet').split('\n').filter(Boolean);
  const inspected = JSON.parse(spawnSync('docker', ['inspect', ...ids], { encoding: 'utf8' }).stdout || '[]');
  return Object.fromEntries(inspected.map((one) => [one.Config.Labels['com.docker.compose.service'], one.HostConfig.NanoCpus ? one.HostConfig.NanoCpus / 1e9 : null]).sort(([a], [b]) => a.localeCompare(b)));
};

const median = (numbers) => {
  const sorted = numbers.filter((value) => typeof value === 'number').sort((a, b) => a - b);
  if (sorted.length === 0) return null;
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};
const seconds = (usec) => (usec === null || usec === undefined ? null : Math.round(usec / 1e5) / 10);

const commit = spawnSync('git', ['rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).stdout.trim();
const turn = await takeTurn({ command: `node scripts/start-benchmark.js --repeats ${repeats} --profiles ${profiles.join(',')}` });
const run = openRun({ label: 'start-benchmark', facts: { commit, repeats, profiles } });
// The module's marks of each step go into this run's report.
process.env.KONZILO_GATE_RUN = run.path;
const scratch = realpathSync(mkdtempSync(join(tmpdir(), 'konzilo-start-benchmark-')));
const rows = [];

try {
  for (let repeat = 1; repeat <= repeats; repeat += 1) {
    for (const profile of repeat % 2 ? profiles : [...profiles].reverse()) {
      const name = `start-bench-${process.pid}-${repeat}-${profile}`;
      const reader = `${name}-reader`;
      const files = { readings: join(scratch, `${name}.readings`), events: join(scratch, `${name}.events`) };
      const eventsOut = openSync(files.events, 'w');
      const events = spawn('docker', ['events', '--filter', 'type=container', '--filter', `label=com.docker.compose.project=${name}`, '--filter', 'event=create', '--filter', 'event=start', '--filter', 'event=die', '--filter', 'event=destroy', '--format', '{{json .}}'], { stdio: ['ignore', eventsOut, 'ignore'] });
      closeSync(eventsOut);
      const host = [memory()];
      let site = null;
      let reading = null;
      let ceilings = null;
      try {
        site = await makeSite({ name, people: 'anna:admin,ebba:editor', profile });
        host.push(memory());
        buildImages(site);
        host.push(memory());
        reading = startReader(reader, `konzilo-builder:${name}`, files.readings);
        for (let waited = 0; sizeOf(files.readings) === 0 && waited < 30_000; waited += 100) await wait(100);
        site.up();
        host.push(memory());
        ceilings = ceilingsOf(site);
        for (const login of ['anna', 'ebba']) {
          await keptSignIn(site, login);
          host.push(memory());
        }
      } finally {
        site?.remove();
        host.push(memory());
        // A moment for the reader to see the containers gone.
        await wait(1000);
        reading?.kill();
        events.kill();
        removeByName({ containers: [reader] });
      }
      const readings = lines(files.readings);
      const services = servicesOf(files.events);
      const nearest = (moment, after) => (after ? host.find((one) => one.at >= moment - 50) : host.findLast((one) => one.at <= moment + 50)) ?? null;
      const row = {
        repeat,
        profile,
        project: name,
        readings: readings.length,
        ceilings,
        steps: site.steps.map((step) => ({ ...step, ...stepOf({ readings, from: step.from, to: step.to, services }), host: { before: nearest(step.from, false), after: nearest(step.to, true) } })),
      };
      if (readings.length === 0) console.error(`${name}: the reader in Docker's machine read nothing, so no step has its containers' counters`);
      rows.push(row);
      run.write('benchmark.json', { commit, repeats, profiles, rows });
      console.log(`${name}: ${row.steps.map(({ step, ms }) => `${step} ${Math.round(ms / 100) / 10} s`).join(', ')}`);
    }
  }
} finally {
  rmSync(scratch, { recursive: true, force: true });
  turn.release();
}

// Each step's median under each profile: its time, and the processor time all the site's
// containers took in it and were held back for, in seconds.
const names = [...new Set(rows.flatMap(({ steps }) => steps.map(({ step }) => step)))];
// A step with no reading before it or after it, such as those before the reader starts, has none.
const total = (step, field) => (step.readings?.before == null || step.readings?.after == null ? null : Object.values(step.services ?? {}).reduce((sum, one) => (one[field] === null || sum === null ? null : sum + one[field]), 0));
console.log(`\n${['step', ...profiles.flatMap((profile) => [`${profile} s`, 'processor s', 'held back s'])].join('\t')}`);
for (const step of names) {
  const cells = profiles.flatMap((profile) => {
    const taken = rows.filter((row) => row.profile === profile).flatMap(({ steps }) => steps.filter((one) => one.step === step));
    return [seconds(median(taken.map(({ ms }) => ms * 1000))), seconds(median(taken.map((one) => total(one, 'usage_usec')))), seconds(median(taken.map((one) => total(one, 'throttled_usec'))))];
  });
  console.log([step, ...cells.map((cell) => cell ?? '-')].join('\t'));
}
console.log(`\nstart benchmark: ${join(run.path, 'benchmark.json')}`);
