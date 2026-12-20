// A failure report: what a failed test, a failed start or a stopped run leaves of the site it ran
// on, taken before the site is removed, so that a red can be looked into without running again
// what took hours (ADR 0101). For each container of the site's Compose project, chosen fields of
// `docker inspect`, its state, exit, memory kill, restarts, health history and limits, and never
// its configuration, which holds the site's secrets; the tail of each one's log, and of each that
// ended by itself what it wrote before it ended, up to its next start; Docker's events for the
// project; the web server's lines about what it passed on; the builds' log; for a red that waits
// on a push, when the builder read each push and when Forgejo's feed named it, or that it did not,
// and the pushes it still waits for (ADR 0008); what the browsers met; the machine's memory; what the kernel of Docker's machine said of memory kills and
// crashes meanwhile; and a verdict that tells a test that failed from a site whose containers
// were lost. Every text goes through scripts/sanitise.js, the site's own secrets first.
//
// Taking a report never throws: where it fails, it says so on stderr and in what it could write,
// and the failure it was taken for, and the removal after it, go on as they would have.

import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, posix } from 'node:path';

import { readHost, readKernel, sampleOf } from '../../scripts/gate-host.js';
import { givenRun, openRun } from '../../scripts/gate-report.js';
import { sanitise, sanitisedUrl, sanitisedValue } from '../../scripts/sanitise.js';
import { ARRANGEMENT } from '../../src/arrangement.js';
import { PUSHES_WAITING, rolesFolderOf } from '../../src/build/roles-folder.js';

const MiB = 1024 * 1024;
// A tail of each container's log, as long as fits a report of half a megabyte.
const TAIL = 200;
// What a container that ended by itself wrote before it ended, the lines that say why: the last
// 60 of the minute before.
const ENDED_TAIL = 60;
const ENDED_BEFORE = 60_000;
const WIDE = 400;
const REPORT_LIMIT = 512 * 1024;

const cut = (text, width = WIDE) => (text.length > width ? `${text.slice(0, width)}…` : text);
const linesOf = (text, secrets, width = WIDE) => sanitise(text, { secrets }).split('\n').filter((line) => line.trim() !== '').map((line) => cut(line, width));

// Chosen fields of each container `docker inspect` gave, by its service.
export function servicesOf(inspected = [], { secrets = [] } = {}) {
  return inspected.map((container) => {
    const state = container.State ?? {};
    const policy = container.HostConfig?.RestartPolicy?.Name || 'no';
    const health = state.Health;
    return {
      service: container.Config?.Labels?.['com.docker.compose.service'] ?? null,
      container: (container.Name ?? '').replace(/^\//, ''),
      image: container.Config?.Image ?? null,
      state: state.Status ?? null,
      exitCode: state.ExitCode ?? null,
      oomKilled: state.OOMKilled ?? null,
      restarts: container.RestartCount ?? null,
      error: state.Error ? sanitise(state.Error, { secrets }) : null,
      startedAt: state.StartedAt ?? null,
      finishedAt: state.Status === 'running' ? null : state.FinishedAt ?? null,
      health: health ? {
        status: health.Status,
        failingStreak: health.FailingStreak,
        log: (health.Log ?? []).map(({ Start, End, ExitCode, Output }) => ({ start: Start, end: End, exitCode: ExitCode, output: cut(sanitise((Output ?? '').trim(), { secrets }), 300) })),
      } : null,
      limits: {
        memoryMiB: container.HostConfig?.Memory ? Math.round(container.HostConfig.Memory / MiB) : null,
        cpus: container.HostConfig?.NanoCpus ? container.HostConfig.NanoCpus / 1e9 : null,
        cpuShares: container.HostConfig?.CpuShares || null,
        pids: container.HostConfig?.PidsLimit || null,
        restart: policy,
      },
      // A container that runs once and ends, as the seed does: no restart policy and no health check.
      oneShot: policy === 'no' && !container.Config?.Healthcheck,
    };
  });
}

// Each container of `inspected` (`docker inspect`) that ended by itself, by Docker's `events` for
// it, as `docker events --format '{{json .}}'` gives them: its last end that no kill or stop came
// before since it started, with its exit and whether memory killed it, and the time it started
// again, if it did, up to which its log holds what it wrote last, before what it wrote after. A
// one-shot that ended well ended as it should, and a container of the same name that an earlier
// start removed is not one of these.
export function endsOf(inspected = [], events = []) {
  const at = (event) => new Date(Math.floor(event.timeNano ? event.timeNano / 1e6 : event.time * 1000)).toISOString();
  return inspected.flatMap((container) => {
    const own = events.filter((event) => (event.Actor?.ID ?? event.id) === container.Id);
    let stopped = false;
    let oom = false;
    let end = null;
    for (const event of own) {
      const action = event.Action ?? event.status;
      if (action === 'start') {
        if (end && end.until === null) end.until = at(event);
        stopped = false;
        oom = false;
      } else if (action === 'kill' || action === 'stop') {
        stopped = true;
      } else if (action === 'oom') {
        oom = true;
      } else if (action === 'die' && !stopped) {
        end = { at: at(event), exitCode: Number(event.Actor?.Attributes?.exitCode ?? NaN), oomKilled: oom, until: null };
      }
    }
    const policy = container.HostConfig?.RestartPolicy?.Name || 'no';
    const oneShot = policy === 'no' && !container.Config?.Healthcheck;
    if (!end || (oneShot && end.exitCode === 0)) return [];
    return [{ service: container.Config?.Labels?.['com.docker.compose.service'] ?? null, container: (container.Name ?? '').replace(/^\//, ''), ...end }];
  });
}

// Whether the test, or its suite's setup, failed while the site stood as it should, or the site's
// containers were lost, or the site failed to start, or the run was stopped; with what was seen of
// the containers.
export function verdictOf({ step, services, answered }) {
  const reasons = [];
  if (!answered) reasons.push('Docker did not answer');
  else if (services.length === 0) reasons.push('no container of the project is left');
  for (const one of services) {
    const name = one.service ?? one.container;
    const ended = one.state === 'exited' || one.state === 'dead';
    if (ended && !(one.oneShot && one.exitCode === 0)) reasons.push(`${name} exited with ${one.exitCode}`);
    if (one.state === 'restarting' || one.state === 'paused' || one.state === 'created') reasons.push(`${name} is ${one.state}`);
    if (one.oomKilled) reasons.push(`${name} was killed for memory`);
    if (one.restarts > 0) reasons.push(`${name} started again ${one.restarts} time${one.restarts === 1 ? '' : 's'}`);
    if (one.health?.status === 'unhealthy') reasons.push(`${name} is unhealthy`);
  }
  const verdict = step === 'interrupted' ? 'interrupted' : step === 'start' ? 'start failed' : reasons.length > 0 ? 'infrastructure lost' : step === 'setup' ? 'setup failed' : 'test failed';
  return { verdict, reasons };
}

// What a browser met, as a failure report keeps it: an error with its stack and the frame it came
// from, or an answer with its method, path and status, each address by its host's role.
export function browserNote({ kind, engine, error, text, method, url, status, frame, origins = {}, at = new Date() }) {
  const note = { at: at.toISOString(), engine, kind };
  if (kind === 'response') Object.assign(note, { method, path: sanitisedUrl(url, origins), status });
  else {
    const message = error?.message ?? text ?? '';
    note.message = cut(sanitise(message), 1000);
    if (error?.stack) note.stack = sanitise(error.stack).split('\n').slice(0, 20).map((line) => cut(line));
  }
  if (frame) note.frame = sanitisedUrl(frame, origins);
  return note;
}

// The pushes the builder read, as its log's tail, `log`, and the pushes it still waits for, `waiting`,
// as its folder holds them, say: of each build that read any, when it ended, its outcome, the files
// that waited for the feed and each push, `seen` when the builder first read it and `named` when it
// found the feed to name who pushed it, or null where it had not (src/build/roles.js); and each
// push still waited for. Lines it cannot read it passes by, and every text goes through
// scripts/sanitise.js, the site's own `secrets` first, which keeps a commit's first characters.
export function pushesOf(log = '', waiting = null, { secrets = [] } = {}) {
  const builds = String(log ?? '').split('\n').flatMap((line) => {
    try {
      const { at, outcome, unconfirmed, pushes } = JSON.parse(line);
      return Array.isArray(pushes) ? [{ at, outcome, ...(unconfirmed ? { unconfirmed } : {}), pushes }] : [];
    } catch {
      return [];
    }
  });
  let held = {};
  try {
    held = waiting ? JSON.parse(waiting) : {};
  } catch {
    held = {};
  }
  return sanitisedValue({ builds: builds.slice(-10), waiting: Object.entries(held ?? {}).map(([commit, push]) => ({ commit, ...push })) }, { secrets });
}

const docker = (args, options = {}) => spawnSync('docker', args, { encoding: 'utf8', timeout: 60_000, maxBuffer: 64 * MiB, ...options });

// The secrets a site was given, by their values: those of its `.env` and of its local secrets.
const secretsOf = (directory) => {
  const secrets = [];
  try {
    for (const [, key, value] of readFileSync(join(directory, '.env'), 'utf8').matchAll(/^([A-Z0-9_]+)=(.*)$/gm)) {
      if (/PASSWORD|SECRET|TOKEN|KEY|PEOPLE|ACCOUNT|ACCESS|SALT|OTP/.test(key)) secrets.push(value.trim(), ...value.split(/[,:]/).map((part) => part.trim()));
    }
  } catch {
    // A site with no `.env` has none there.
  }
  const folder = join(directory, 'local-secrets');
  if (existsSync(folder)) {
    for (const name of readdirSync(folder)) {
      try {
        secrets.push(readFileSync(join(folder, name), 'utf8').trim());
      } catch {
        // One that cannot be read cannot be in a log either.
      }
    }
  }
  return secrets.filter((secret) => secret.length >= 6);
};

// What Docker says of the containers of the project `project` now, read for `site`.
function collect(site, since) {
  const secrets = secretsOf(site.directory);
  const project = site.project;
  const ids = docker(['ps', '--all', '--quiet', '--filter', `label=com.docker.compose.project=${project}`]);
  const answered = ids.status === 0;
  const list = answered ? ids.stdout.split('\n').filter(Boolean) : [];
  let inspected = [];
  if (list.length > 0) {
    const read = docker(['inspect', ...list]);
    try {
      inspected = read.status === 0 ? JSON.parse(read.stdout) : [];
    } catch {
      inspected = [];
    }
  }
  const services = servicesOf(inspected, { secrets });
  const logs = {};
  for (const one of services) {
    const read = docker(['logs', '--timestamps', '--tail', String(TAIL), one.container]);
    // Docker gives what a container wrote to stdout and stderr apart: both, in the order of their times.
    logs[one.service ?? one.container] = read.status === 0 ? [...read.stdout.split('\n'), ...read.stderr.split('\n')].filter(Boolean).sort() : [`no log: ${cut(read.stderr ?? '', 200)}`];
  }
  const events = answered ? docker(['events', '--since', String(Math.floor(since / 1000)), '--until', String(Math.ceil(Date.now() / 1000)), '--filter', `label=com.docker.compose.project=${project}`, '--filter', 'type=container', '--format', '{{json .}}'], { timeout: 20_000 }) : null;
  const raw = (events?.stdout ?? '').split('\n').filter(Boolean).flatMap((line) => {
    try {
      const event = JSON.parse(line);
      return /^exec_/.test(event.Action ?? event.status ?? '') ? [] : [event];
    } catch {
      return [];
    }
  });
  const happened = raw.map((event) => ({ at: new Date(Math.floor((event.timeNano ?? event.time * 1e9) / 1e6)).toISOString(), service: event.Actor?.Attributes?.['com.docker.compose.service'] ?? null, action: event.Action, ...(event.Actor?.Attributes?.exitCode === undefined ? {} : { exitCode: Number(event.Actor.Attributes.exitCode) }) }));
  // What a container that ended by itself wrote last, which what it wrote once it started again
  // would push out of its log's tail: the minute before it ended, up to its next start, since
  // Docker takes a tail before it holds the lines to a time.
  const ended = endsOf(inspected, raw).map((end) => {
    const from = new Date(Date.parse(end.at) - ENDED_BEFORE).toISOString();
    const read = docker(['logs', '--timestamps', '--since', from, ...(end.until ? ['--until', end.until] : []), end.container]);
    const lines = read.status === 0 ? [...read.stdout.split('\n'), ...read.stderr.split('\n')].filter(Boolean).sort().slice(-ENDED_TAIL) : [`no log: ${cut(read.stderr ?? '', 200)}`];
    return { ...end, log: linesOf(lines.join('\n'), secrets) };
  });
  // The builder keeps its log in the folder it shares with the service, and the pushes it waits for
  // in its own work folder, as Compose leaves it where the arrangement puts it (src/build/record.js,
  // src/build/roles-folder.js).
  const builder = services.find(({ service, state }) => service === 'builder' && state === 'running');
  const builds = builder ? docker(['exec', builder.container, 'tail', '-n', '30', '/control/build-log.jsonl'], { timeout: 20_000 }) : null;
  const waiting = builder ? docker(['exec', builder.container, 'cat', posix.join(rolesFolderOf(ARRANGEMENT.KONZILO_FOLDER_WORK), PUSHES_WAITING)], { timeout: 20_000 }) : null;
  const pushes = builder ? pushesOf(builds?.status === 0 ? builds.stdout : '', waiting?.status === 0 ? waiting.stdout : null, { secrets }) : null;
  return { secrets, answered, services, logs, ended, events: happened.slice(-200), builds: builds?.status === 0 ? linesOf(builds.stdout, secrets, 1000) : null, pushes };
}

// The machine's memory now, as a sample has it.
const hostNow = () => {
  try {
    const { record } = sampleOf({ at: new Date(), ...readHost(), containers: { missing: 'in the services' } });
    return { pressure: record.gauges.pressure, freeMiB: record.gauges.freeMiB, compressorMiB: record.gauges.compressorMiB, swapUsedMiB: record.gauges.swapUsedMiB, swapTotalMiB: record.gauges.swapTotalMiB, diskFreeGiB: record.gauges.diskFreeGiB, processes: record.gauges.processes };
  } catch (error) {
    return { missing: error.message };
  }
};

// What the kernel of Docker's machine said of memory kills and crashes since `since`: a kill under
// a container's own limit apart from one for the machine's memory.
const kernelSince = (since, secrets) => {
  try {
    const read = readKernel({ since });
    return read.missing ? { missing: read.missing } : { lines: read.lines.map(({ at, line }) => ({ at, line: cut(sanitise(line, { secrets })) })) };
  } catch (error) {
    return { missing: error.message };
  }
};

let ownRun = null;
// The run the gate handed this process, else one of its own, opened at its first report.
const runFor = (file) => {
  const given = givenRun();
  if (given) return given;
  ownRun ??= openRun({ label: file ?? 'acceptance', facts: { file } });
  return ownRun;
};

const fileOf = () => (process.argv[1] ?? '').replace(/^.*\/(acceptance|tests|server)\//, '$1/') || null;

let written = 0;

// Takes the report of `site` (a site of acceptance/lib/site.js, with `project`, `directory` and
// `origin`), for `failure`, { step: 'test' | 'start' | 'setup' | 'interrupted', test, error },
// with the notes `browser` gave, and writes it in the run's report. Gives the path written, or
// null; never throws.
export function takeReport(site, { step, test = null, error = null, since = Date.now() - 3_600_000, browser = [], later = [] } = {}) {
  const began = Date.now();
  const file = fileOf();
  try {
    const seen = site ? collect(site, since) : { secrets: [], answered: true, services: [], logs: {}, ended: [], events: [], builds: null, pushes: null };
    const { secrets } = seen;
    const { verdict, reasons } = site ? verdictOf({ step, services: seen.services, answered: seen.answered }) : { verdict: step === 'interrupted' ? 'interrupted' : 'test failed', reasons: [] };
    const web = Object.entries(seen.logs).find(([service]) => service === 'web')?.[1] ?? [];
    const report = {
      at: new Date().toISOString(),
      file,
      project: site?.project ?? null,
      verdict,
      reasons,
      failing: {
        step,
        test,
        // The stack's frames, which follow the message, however many lines it has.
        error: error ? { message: cut(sanitise(error.message ?? String(error), { secrets }), 4000), stack: sanitise(error.stack ?? '', { secrets }).split('\n').filter((line) => /^\s+at /.test(line)).slice(0, 20).map((line) => cut(line)) } : null,
      },
      later: later.map((one) => sanitisedValue(one, { secrets })),
      services: seen.services,
      ended: seen.ended,
      events: seen.events,
      // The web server's lines about what it passed on, and failed to.
      proxy: web.filter((line) => /upstream|dial tcp|EOF|connection reset|broken pipe|reverse_proxy|\b50[234]\b/i.test(line)).map((line) => cut(sanitise(line, { secrets }), 1000)).slice(-50),
      builds: seen.builds,
      pushes: seen.pushes,
      browser: browser.map((note) => sanitisedValue(note, { secrets })).slice(-50),
      host: hostNow(),
      kernel: kernelSince(since, secrets),
      logs: Object.fromEntries(Object.entries(seen.logs).map(([service, lines]) => [service, linesOf(lines.join('\n'), secrets)])),
    };
    // As much of each log's tail as fits the report's half megabyte.
    for (let tail = TAIL; tail > 0 && Buffer.byteLength(JSON.stringify(report)) > REPORT_LIMIT; tail = Math.floor(tail / 2)) {
      for (const service of Object.keys(report.logs)) report.logs[service] = report.logs[service].slice(-tail);
      for (const end of report.ended) end.log = end.log.slice(-Math.min(tail, ENDED_TAIL));
      report.logsCut = `each log's last ${tail} lines`;
    }
    report.took = Date.now() - began;
    const run = runFor(file);
    written += 1;
    const name = `failures/${String(written).padStart(3, '0')}-${(file ?? 'run').split('/').at(-1).replace(/(\.test)?\.[cm]?js$/, '')}-${site?.project ?? 'no-site'}.json`;
    // Where the run has no room left for the logs, the rest without them; then nothing.
    const fits = run.write(name, report) || run.write(name, { ...report, logs: null, logsCut: 'the run\'s report is full' });
    run.mark({ mark: 'failure', file, project: site?.project ?? null, verdict, report: fits ? name : null });
    if (!fits) {
      process.stderr.write(`failure report: the run's report at ${run.path} is full; ${verdict}: ${reasons.join(', ')}\n`);
      return null;
    }
    process.stderr.write(`failure report: ${verdict}${reasons.length > 0 ? ` (${reasons.join(', ')})` : ''}, in ${join(run.path, name)}\n`);
    return join(run.path, name);
  } catch (failure) {
    process.stderr.write(`failure report: could not be taken: ${failure.message}\n`);
    return null;
  }
}
