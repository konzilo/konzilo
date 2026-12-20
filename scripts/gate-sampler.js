#!/usr/bin/env node
// The gate's sampler (ADR 0101): a process of its own beside the gate, outside the test worker,
// which samples the machine (scripts/gate-host.js) into the run's report (scripts/gate-report.js)
// at the start, at each phase, acceptance file and failure the run marks, every half minute, and
// at the end; reads Docker only while its machine runs, so that it never wakes it; beats every
// five minutes on the gate's output, so that a run that stands still shows; and sums the machine
// up at the end, from its baseline, beside the gate before. A sample that takes long makes the
// next wait longer, so that sampling stays a small part of the machine's time.
//
//   node scripts/gate-sampler.js <run folder> [<commit> <label>]   sample into a run's report until it ends
//
// The gate starts it by startSampler(), and marks its phases; each test worker marks its file
// (scripts/gate-mark.js), and a failure report its failure (acceptance/lib/failure-watch.js).

import { spawn } from 'node:child_process';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { baseline, containersOf, dockerSocket, readContainers, readHost, sampleOf } from './gate-host.js';
import { openRun, runAt } from './gate-report.js';
import { shownAt } from './moment.js';

const INTERVAL = 30_000;
const HEARTBEAT = 300_000;
// A sample may take a fiftieth of the time between two.
const SHARE = 50;
const ORDER = ['file', 'phase', 'failure', 'end'];

const percent = (share) => `${Math.round(share * 100)} %`;
const minutes = (ms) => `${Math.round(ms / 60_000)} min`;

// What a sample or the baseline says of the machine, for a summary.
const machineOf = (gauges) => (gauges ? {
  fseventsdMiB: gauges.processes?.fseventsd?.rssMiB ?? null,
  dockerVmMiB: gauges.processes?.['docker-vm']?.rssMiB ?? null,
  swapUsedMiB: gauges.swapUsedMiB ?? null,
  compressorMiB: gauges.compressorMiB ?? null,
  freeMiB: gauges.freeMiB ?? null,
  diskFreeGiB: gauges.diskFreeGiB ?? null,
  pressure: gauges.pressure ?? null,
} : null);

// The latest run before `run` of the same label that was summed up, in the same reports folder.
const before = (run, label) => {
  const folder = dirname(run.path);
  const names = readdirSync(folder).filter((name) => name < basename(run.path) && name.includes(`-${label}-`)).sort().reverse();
  for (const name of names) {
    const summary = runAt(join(folder, name)).read('summary.json');
    if (summary) return { run: name, outcome: summary.outcome, to: summary.machine?.to ?? null };
  }
  return null;
};

// A sampler of `run`, for the gate of `commit`: step() once a second reads the run's marks and
// samples as they and the interval ask; end(outcome) samples a last time and sums the run up.
export function createSampler({ run, commit = null, label = 'gate', readHost: read = readHost, readContainers: readDocker, now = () => new Date(), print = (line) => process.stderr.write(`${line}\n`), interval = INTERVAL, heartbeat = HEARTBEAT }) {
  const own = new Set();
  const context = { phase: null, profile: null };
  let previous = null;
  let docker = {};
  let last = null;
  let wait = 0;
  let offset = 0;
  let latest = null;
  let lastRecord = null;
  let beat = null;
  let file = null;
  let full = false;
  const spent = { count: 0, ms: 0, cpuMs: 0, longestMs: 0 };
  const peaks = { pressure: 'normal', swapUsedMiB: 0, compressedMiBps: 0, swapoutMiBps: 0, swapinMiBps: 0 };
  const sampler = { ended: false };

  const marks = () => {
    const path = join(run.path, 'marks.jsonl');
    let size;
    try {
      size = statSync(path).size;
    } catch {
      return [];
    }
    if (size <= offset) return [];
    const text = readFileSync(path, 'utf8');
    const fresh = text.slice(offset);
    const whole = fresh.lastIndexOf('\n') + 1;
    offset += Buffer.byteLength(fresh.slice(0, whole));
    return fresh.slice(0, whole).split('\n').filter(Boolean).flatMap((line) => {
      try {
        return [JSON.parse(line)];
      } catch {
        return [];
      }
    });
  };

  const sample = async (why) => {
    const began = Date.now();
    const cpu = process.cpuUsage();
    const at = now();
    const host = read();
    let containers;
    if (!host.processes?.groups['docker-vm']) containers = { missing: 'the Docker VM is not running' };
    else {
      const seconds = previous ? (at - new Date(previous.at)) / 1000 : null;
      const asked = readDocker ? await readDocker() : null;
      if (asked) {
        const read = containersOf({ ...asked, previous: docker, seconds, own: [...own] });
        docker = read.state;
        containers = { record: read.record };
      } else containers = { missing: 'Docker did not answer' };
    }
    const { record, state } = sampleOf({ at, ...host, containers, previous, context: { why, commit, phase: context.phase, profile: context.profile } });
    const used = process.cpuUsage(cpu);
    record.took = { ms: Date.now() - began, cpuMs: Math.round((used.user + used.system) / 1000) };
    if (!run.append('samples.jsonl', record) && !full) {
      full = true;
      print(`gate: the samples have reached their part of the report's limit, and stop at ${record.at}`);
    }
    previous = state;
    latest = host;
    lastRecord = record;
    last = at.getTime();
    wait = Math.max(interval, record.took.ms * SHARE);
    spent.count += 1;
    spent.ms += record.took.ms;
    spent.cpuMs += record.took.cpuMs;
    spent.longestMs = Math.max(spent.longestMs, record.took.ms);
    const levels = ['normal', 'warning', 'critical'];
    if (levels.indexOf(record.gauges.pressure) > levels.indexOf(peaks.pressure)) peaks.pressure = record.gauges.pressure;
    peaks.swapUsedMiB = Math.max(peaks.swapUsedMiB, record.gauges.swapUsedMiB ?? 0);
    for (const key of ['compressedMiBps', 'swapoutMiBps', 'swapinMiBps']) peaks[key] = Math.max(peaks[key], record.rates?.[key] ?? 0);
  };

  // The processor time of the worker's processes, and of Docker's machine, now.
  const used = () => ({
    tree: Object.values(latest?.processes?.tree ?? {}).reduce((sum, seconds) => sum + seconds, 0),
    vm: Object.values(latest?.processes?.groups['docker-vm']?.pids ?? {}).reduce((sum, seconds) => sum + seconds, 0),
  });

  const beats = () => {
    const at = now().getTime();
    const what = file ?? lastRecord?.file ?? (context.phase ? `the phase ${context.phase}` : 'the gate');
    if (!beat) {
      beat = { at, ...used(), what };
      return;
    }
    if (at - beat.at < heartbeat) return;
    const span = (at - beat.at) / 1000;
    const { tree, vm } = used();
    const share = Math.max(0, tree - beat.tree) / span;
    const machine = Math.max(0, vm - beat.vm) / span;
    const still = share < 0.01 && machine < 0.05 && what === beat.what;
    const since = file && fileSince !== null ? at - fileSince : null;
    const gauges = lastRecord?.gauges ?? {};
    const clock = shownAt(at);
    print(`gate: ${clock} still running ${what}${since === null ? '' : `, for ${minutes(since)}`}; its processes at ${percent(share)} of a processor over the last ${minutes(at - beat.at)}, Docker's machine at ${percent(machine)}; memory pressure ${gauges.pressure ?? 'unread'}, swap ${gauges.swapUsedMiB ?? '?'} of ${gauges.swapTotalMiB ?? '?'} MiB${still ? `; nothing has moved for ${minutes(at - beat.at)}` : ''}`);
    run.write('heartbeat.json', { at: new Date(at).toISOString(), phase: context.phase, file: what, processors: Math.round(share * 100) / 100, dockerMachine: Math.round(machine * 100) / 100, still });
    beat = { at, tree, vm, what };
  };
  let fileSince = null;

  sampler.step = async () => {
    if (sampler.ended) return;
    let why = last === null ? 'start' : null;
    let outcome = null;
    for (const mark of marks()) {
      let said = null;
      if (mark.mark === 'phase' && mark.name === 'end') {
        said = 'end';
        outcome = mark.outcome ?? null;
      } else if (mark.mark === 'phase') {
        context.phase = mark.name;
        said = 'phase';
      } else if (mark.mark === 'file') {
        file = mark.step === 'start' ? mark.file : null;
        fileSince = mark.step === 'start' ? now().getTime() : null;
        said = 'file';
      } else if (mark.mark === 'site' && mark.step === 'made') {
        own.add(mark.project);
        context.profile = mark.profile ?? context.profile;
      } else if (mark.mark === 'failure') said = 'failure';
      if (said && (why === null || ORDER.indexOf(said) > ORDER.indexOf(why))) why = said;
    }
    if (why === 'end') {
      await sampler.end(outcome);
      return;
    }
    if (why === null && now().getTime() - last >= wait) why = 'interval';
    if (why !== null) await sample(why);
    beats();
  };

  // The last sample, and the run summed up, `outcome` as the gate marked it, else interrupted.
  sampler.end = async (outcome = null) => {
    if (sampler.ended) return;
    sampler.ended = true;
    await sample(outcome ? 'end' : 'interrupted');
    const told = run.read('run.json') ?? {};
    const summary = {
      outcome: outcome ?? 'interrupted',
      started: told.started ?? null,
      ended: lastRecord.at,
      samples: { count: spent.count, seconds: Math.round(spent.ms / 100) / 10, processorSeconds: Math.round(spent.cpuMs / 100) / 10, longestMs: spent.longestMs },
      machine: { from: machineOf(run.read('baseline.json')?.memory), to: machineOf(lastRecord.gauges) },
      peaks,
      // The run's projects with a container still running at its end.
      left: Object.keys(lastRecord.gauges.containers?.projects ?? {}),
      before: before(run, label),
    };
    run.write('summary.json', summary);
    run.write('run.json', { ...told, ended: summary.ended, outcome: summary.outcome });
    const { from, to } = summary.machine;
    const shown = (value, unit) => (typeof value !== 'number' ? '?' : unit.startsWith('GiB') ? value.toFixed(1) : String(Math.round(value)));
    const change = (name, key, unit) => `${name} ${shown(from?.[key], unit)} → ${shown(to?.[key], unit)} ${unit}`;
    print(`${label} report: ${run.path} (${summary.outcome}; ${spent.count} samples, ${summary.samples.processorSeconds} s of the sampler's processor and ${summary.samples.seconds} s in all)`);
    print(`  ${change('fseventsd', 'fseventsdMiB', 'MiB resident')}, ${change("Docker's machine", 'dockerVmMiB', 'MiB resident')}, ${change('swap', 'swapUsedMiB', 'MiB')}, ${change('compressor', 'compressorMiB', 'MiB')}, ${change('disk', 'diskFreeGiB', 'GiB free')}`);
    print(`  at most: memory pressure ${peaks.pressure}, swap ${peaks.swapUsedMiB} MiB, ${peaks.compressedMiBps} MiB/s compressed, ${peaks.swapoutMiBps} MiB/s swapped out${summary.left.length > 0 ? `; left running: ${summary.left.join(', ')}` : ''}`);
    if (summary.before) print(`  the ${label} before, ${summary.before.run} (${summary.before.outcome}), ended at fseventsd ${summary.before.to?.fseventsdMiB ?? '?'} MiB, swap ${summary.before.to?.swapUsedMiB ?? '?'} MiB`);
  };

  return sampler;
}

const here = fileURLToPath(import.meta.url);

// Opens the gate's report, takes its baseline, and starts the sampler beside the gate: `phase(name)`
// marks the phase the gate begins, `env` is what each process of the gate is given so that it
// writes into the report and its test workers mark their files, and at the gate's exit its outcome
// is marked, which ends the sampler. Sampling is macOS's; elsewhere the report has no samples.
export function startSampler({ commit, label = 'gate' }) {
  const run = openRun({ label, facts: { commit, node: process.version } });
  run.write('baseline.json', baseline());
  const marker = new URL('./gate-mark.js', import.meta.url).href;
  const env = { ...run.env, NODE_OPTIONS: [process.env.NODE_OPTIONS, `--import=${marker}`].filter(Boolean).join(' ') };
  if (process.platform === 'darwin') {
    // Neither keeps the gate from ending: its end closes the sampler's input.
    const child = spawn(process.execPath, [here, run.path, String(commit ?? ''), label], { stdio: ['pipe', 'inherit', 'inherit'] });
    child.unref();
    child.stdin.unref();
  }
  let ended = false;
  const end = (outcome) => {
    if (ended) return;
    ended = true;
    run.mark({ mark: 'phase', name: 'end', outcome });
  };
  process.on('exit', (code) => end(code === 0 ? 'passed' : 'failed'));
  console.log(`${label}: its report is in ${run.path}`);
  return { run, env, phase: (name) => run.mark({ mark: 'phase', name }), end };
}

// The sampler's process: until the gate marks its end, or ends without, which closes its input.
if (process.argv[1] === here) {
  const run = runAt(process.argv[2]);
  const socket = dockerSocket();
  const sampler = createSampler({ run, commit: process.argv[3] || null, label: process.argv[4] || 'gate', readContainers: () => readContainers(socket) });
  let closed = false;
  process.stdin.on('end', () => {
    closed = true;
  });
  process.stdin.resume();
  const parent = process.ppid;
  const stop = async () => {
    await sampler.end();
    process.exit(0);
  };
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, stop);
  while (!sampler.ended) {
    await sampler.step();
    if (sampler.ended) break;
    // The gate gone without marking its end: one more look at its marks, then interrupted.
    if (closed || process.ppid !== parent) {
      await sampler.step();
      await sampler.end();
      break;
    }
    await new Promise((go) => setTimeout(go, 1000));
  }
  process.exit(0);
}
