// The report of a run of the gate, or of acceptance files run on their own: a folder of its own
// for each run, in a folder outside any clone that the setting KONZILO_GATE_REPORTS names,
// ~/.konzilo/gate-reports by default, so that what a red leaves outlives the clone and the site
// the gate removes (ADR 0101). A run's report holds
//
//   run.json        when it started, what ran, on which commit, and how it ended
//   baseline.json   the machine before the run's first clone (scripts/gate-host.js)
//   samples.jsonl   the machine at each phase, file, failure and interval
//   marks.jsonl     the run's phases, its files' starts and ends, its sites, each step of a
//                   site's start (acceptance/lib/site.js) and its failures
//   heartbeat.json  what runs now, rewritten at each sample, which says that the run still moves
//   failures/       a report for each failed test and the site it ran on, taken before the site
//                   is removed (acceptance/lib/failure-report.js)
//
// Only the last thirty runs are kept, a run still going never removed, and nothing is written
// that would take a run's report over five megabytes, or its samples over three, which leaves
// room for the failures however long the run.

import { appendFileSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join } from 'node:path';

export const KEPT = 30;
export const LIMIT = 5 * 1024 * 1024;
const SAMPLES_LIMIT = 3 * 1024 * 1024;

const RUN = /^\d{8}T\d{6}Z-[a-z0-9-]+-(\d+)$/;

export const reportsFolder = (env = process.env) => env.KONZILO_GATE_REPORTS || join(homedir(), '.konzilo', 'gate-reports');

const stamp = (moment) => moment.toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
const slug = (label) => basename(label).replace(/\.test\.js$|\.js$/, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'run';

const sizeOf = (path) => {
  try {
    const stat = statSync(path);
    if (!stat.isDirectory()) return stat.size;
    return readdirSync(path).reduce((sum, name) => sum + sizeOf(join(path, name)), 0);
  } catch {
    return 0;
  }
};

const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === 'EPERM';
  }
};

// Removes the oldest runs of `folder` past the last `kept`, but a run whose process still runs,
// and nothing that is no run's.
export function keepLast(folder, kept = KEPT) {
  const runs = readdirSync(folder).filter((name) => RUN.test(name)).sort();
  for (const name of runs.slice(0, Math.max(0, runs.length - kept))) {
    if (!alive(Number(RUN.exec(name)[1]))) rmSync(join(folder, name), { recursive: true, force: true });
  }
}

// The report of a run whose folder is `path`.
export const runAt = (path) => {
  const fits = (name, bytes) => sizeOf(path) + bytes <= LIMIT && (name !== 'samples.jsonl' || sizeOf(join(path, name)) + bytes <= SAMPLES_LIMIT);
  const place = (name) => {
    mkdirSync(dirname(join(path, name)), { recursive: true });
    return join(path, name);
  };
  return {
    path,
    // What a process the run starts is given, so that it writes into this report.
    env: { KONZILO_GATE_RUN: path },
    // Writes `value` as the JSON file `name`, in place of what it held, where it fits.
    write(name, value) {
      const text = `${JSON.stringify(value, null, 2)}\n`;
      if (!fits(name, Buffer.byteLength(text) - sizeOf(join(path, name)))) return false;
      writeFileSync(place(name), text);
      return true;
    },
    // Adds `value` as a line of the file `name`, where it fits.
    append(name, value) {
      const line = `${JSON.stringify(value)}\n`;
      if (!fits(name, Buffer.byteLength(line))) return false;
      appendFileSync(place(name), line);
      return true;
    },
    mark(mark) {
      return this.append('marks.jsonl', { at: new Date().toISOString(), ...mark });
    },
    read(name) {
      try {
        return JSON.parse(readFileSync(join(path, name), 'utf8'));
      } catch {
        return null;
      }
    },
  };
};

// A new run's report, in the reports folder `env` names, `label` saying what runs, `facts` what
// it runs on.
export function openRun({ label, env = process.env, now = new Date(), facts = {} }) {
  const folder = reportsFolder(env);
  mkdirSync(folder, { recursive: true });
  const path = join(folder, `${stamp(now)}-${slug(label)}-${process.pid}`);
  mkdirSync(path, { recursive: true });
  const run = runAt(path);
  run.write('run.json', { started: now.toISOString(), label, pid: process.pid, ...facts });
  keepLast(folder);
  return run;
}

// The run a gate handed this process, or null.
export const givenRun = (env = process.env) => (env.KONZILO_GATE_RUN ? runAt(env.KONZILO_GATE_RUN) : null);
