// What the gate reads of the machine it runs on (ADR 0101): a baseline before its first clone,
// and samples, cheap enough to take every half minute, by macOS's own commands, `vm_stat`,
// `sysctl` and `ps`, and Docker's API. A gauge is kept apart from a counter, a counter is given as
// a rate per second by the page size the machine names, a reading not taken is named as missing
// and never given as zero, and a process that started again is named, never read as a counter
// that fell. Resident memory, from `ps`, and a footprint, from `top`, are different measures, and
// each is named as what it is. Elsewhere than macOS a reading its command does not give is
// missing, and nothing fails for it.

import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync, statfsSync, statSync } from 'node:fs';
import { request } from 'node:http';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';

const MiB = 1024 * 1024;
const GiB = 1024 * MiB;
const round = (value) => Math.round(value * 100) / 100;

const output = (command, args, timeout = 10_000) => {
  const run = spawnSync(command, args, { encoding: 'utf8', timeout });
  return run.status === 0 ? run.stdout : null;
};

const GAUGES = { free: 'Pages free', active: 'Pages active', inactive: 'Pages inactive', speculative: 'Pages speculative', wired: 'Pages wired down', compressor: 'Pages occupied by compressor', compressed: 'Pages stored in compressor' };
const COUNTERS = { compressions: 'Compressions', decompressions: 'Decompressions', pageins: 'Pageins', pageouts: 'Pageouts', swapins: 'Swapins', swapouts: 'Swapouts' };

// `vm_stat`'s pages, by the page size it names: gauges, which say how much now, and counters,
// which count since the machine started.
export function vmStatOf(text) {
  const pageSize = Number(/page size of (\d+) bytes/.exec(text ?? '')?.[1]);
  if (!pageSize) return null;
  const value = (label) => Number(new RegExp(`^"?${label}"?:\\s+(\\d+)\\.`, 'm').exec(text)?.[1] ?? Number.NaN);
  const of = (labels) => Object.fromEntries(Object.entries(labels).map(([key, label]) => [key, value(label)]));
  return { pageSize, gauges: of(GAUGES), counters: of(COUNTERS) };
}

// `sysctl vm.swapusage`: the swap in use and allocated.
export function swapOf(text) {
  const total = /total = ([\d.]+)M/.exec(text ?? '');
  const used = /used = ([\d.]+)M/.exec(text ?? '');
  return total && used ? { totalMiB: Number(total[1]), usedMiB: Number(used[1]) } : null;
}

// A processor time as `ps` gives it, `[d-][h:]m:s.cc`, in seconds.
const secondsOf = (time) => {
  const [days, rest] = time.includes('-') ? time.split('-') : ['0', time];
  const parts = rest.split(':').map(Number);
  const [hours, minutes, seconds] = parts.length === 3 ? parts : [0, ...parts];
  return round(Number(days) * 86400 + hours * 3600 + minutes * 60 + seconds);
};

// What a process is, by its command, among those that weigh on a gate.
const groupOf = (command) => {
  const program = command.split(' ')[0];
  if (/\/fseventsd$/.test(program)) return 'fseventsd';
  if (/com\.apple\.Virtualization\.VirtualMachine|com\.docker\.krun|qemu-system/.test(program)) return 'docker-vm';
  if (/\/Docker\.app\/|\/com\.docker\./.test(program)) return 'docker';
  if (/ms-playwright\/(chromium|chrome)/.test(program)) return 'chromium';
  if (/ms-playwright\/firefox/.test(program)) return 'firefox';
  if (/ms-playwright\/webkit/.test(program)) return 'webkit';
  if (/(^|\/)node$/.test(program)) return 'node';
  if (/\/(mds|mds_stores|mdworker|mdworker_shared|mdsync)$/.test(program)) return 'spotlight';
  return null;
};
const SINGLE = new Set(['fseventsd', 'docker-vm']);
const ENGINES = ['chromium', 'firefox', 'webkit'];

// `ps -Ao pid=,ppid=,rss=,time=,command=`: the processes that weigh on a gate, by group, each
// with its resident memory and its processor time by process; the three others with the most
// memory, by their program's name alone; the acceptance file a test worker runs now, and the
// browser engines it has started. No argument of any command is kept.
export function processesOf(text) {
  if (!text) return null;
  const rows = text.split('\n').map((line) => /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(\S+)\s+(.*)$/.exec(line)).filter(Boolean)
    .map(([, pid, ppid, rss, time, command]) => ({ pid: Number(pid), ppid: Number(ppid), rssKiB: Number(rss), seconds: secondsOf(time), command, group: groupOf(command) }));
  const groups = {};
  for (const row of rows.filter(({ group }) => group)) {
    groups[row.group] ??= { count: 0, rssMiB: 0, pids: {} };
    groups[row.group].count += 1;
    groups[row.group].rssMiB = round(groups[row.group].rssMiB + row.rssKiB / 1024);
    groups[row.group].pids[row.pid] = row.seconds;
  }
  const others = rows.filter(({ group }) => !group).sort((a, b) => b.rssKiB - a.rssKiB).slice(0, 3)
    .map(({ pid, rssKiB, seconds, command }) => ({ name: command.split(' ')[0].split('/').at(-1), pid, rssMiB: round(rssKiB / 1024), seconds }));
  // A test worker of `node --test`, which runs one file in a process of its own.
  const worker = rows.find(({ group, command }) => group === 'node' && /--test-isolation=process\b/.test(command) && /\.test\.js$/.test(command));
  const file = worker ? worker.command.split(' ').at(-1).replace(/^.*\/(acceptance|tests|server)\//, '$1/') : null;
  const below = new Set(worker ? [worker.pid] : []);
  for (let grew = true; grew;) {
    grew = false;
    for (const row of rows) {
      if (!below.has(row.pid) && below.has(row.ppid)) {
        below.add(row.pid);
        grew = true;
      }
    }
  }
  const engines = ENGINES.filter((engine) => rows.some(({ pid, group }) => group === engine && below.has(pid)));
  // The worker's processes and those it started, with each one's processor time.
  const tree = Object.fromEntries(rows.filter(({ pid }) => below.has(pid)).map(({ pid, seconds }) => [pid, seconds]));
  return { groups, others, worker: worker?.pid ?? null, tree, file, engines };
}

// The memory and processor of each running container of the run's own projects, `own`, by
// project and service, and of all others as one, named by nothing: `list`, Docker's list of
// running containers, `stats`, each one's one-shot statistics by its ID, null where none came.
// A container new since `previous` has no rate.
export function containersOf({ list = [], stats = {}, previous = {}, seconds = null, own = [] }) {
  const projects = {};
  const others = { count: 0, memoryMiB: 0 };
  const state = {};
  for (const { Id: id, Labels: labels = {} } of list) {
    const read = stats[id];
    const memory = read?.memory_stats?.usage === undefined ? null : round((read.memory_stats.usage - (read.memory_stats.stats?.inactive_file ?? 0)) / MiB);
    const project = labels['com.docker.compose.project'];
    if (!own.includes(project)) {
      others.count += 1;
      others.memoryMiB = round(others.memoryMiB + (memory ?? 0));
      continue;
    }
    const service = labels['com.docker.compose.service'] ?? id.slice(0, 12);
    projects[project] ??= {};
    if (!read) {
      projects[project][service] = null;
      continue;
    }
    const usage = read.cpu_stats?.cpu_usage?.total_usage ?? null;
    const throttled = read.cpu_stats?.throttling_data ?? null;
    state[id] = { usage, throttled };
    const before = previous[id];
    projects[project][service] = {
      memoryMiB: memory,
      limitMiB: round(read.memory_stats.limit / MiB),
      ...(before && seconds && usage !== null && before.usage !== null && usage >= before.usage ? { cpu: round((usage - before.usage) / 1e9 / seconds) } : {}),
      ...(before?.throttled && throttled && throttled.periods >= before.throttled.periods ? {
        throttledPeriods: throttled.throttled_periods - before.throttled.throttled_periods,
        throttledSeconds: round((throttled.throttled_time - before.throttled.throttled_time) / 1e9),
      } : {}),
    };
  }
  return { record: { projects, others }, state };
}

const PRESSURE = { 1: 'normal', 2: 'warning', 4: 'critical' };

// A sample, `record`, from what was read at `at`, with rates from `previous`, the `state` the
// sample before gave, and `state` for the next. `context`: what the run does now, its commit,
// phase, profile and why this sample was taken. `containers`: containersOf()'s reading, or
// { missing: why } where none was taken.
export function sampleOf({ at, vmStat, swap, pressure, processes, diskFreeBytes, containers, previous = null, context = {} }) {
  const missing = {};
  if (!vmStat) missing.memory = 'vm_stat gave nothing';
  if (!swap) missing.swap = 'sysctl gave no swap';
  if (!PRESSURE[pressure]) missing.pressure = 'sysctl gave no pressure';
  if (!processes) missing.processes = 'ps gave nothing';
  if (diskFreeBytes === null || diskFreeBytes === undefined) missing.disk = 'no free space read';
  if (!containers) missing.containers = 'not read';
  else if (containers.missing) missing.containers = containers.missing;
  const pages = (count) => (vmStat ? round((count * vmStat.pageSize) / MiB) : null);
  const record = {
    at: at.toISOString(),
    ...context,
    file: processes?.file ?? null,
    engines: processes?.engines ?? [],
    gauges: {
      pressure: PRESSURE[pressure] ?? null,
      freeMiB: vmStat ? pages(vmStat.gauges.free + vmStat.gauges.speculative) : null,
      compressorMiB: vmStat ? pages(vmStat.gauges.compressor) : null,
      compressedMiB: vmStat ? pages(vmStat.gauges.compressed) : null,
      wiredMiB: vmStat ? pages(vmStat.gauges.wired) : null,
      swapUsedMiB: swap?.usedMiB ?? null,
      swapTotalMiB: swap?.totalMiB ?? null,
      diskFreeGiB: diskFreeBytes === null || diskFreeBytes === undefined ? null : round(diskFreeBytes / GiB),
      processes: processes ? Object.fromEntries(Object.entries(processes.groups).map(([group, { count, rssMiB }]) => [group, { count, rssMiB }])) : null,
      others: processes ? processes.others.map(({ name, rssMiB }) => ({ name, rssMiB })) : null,
      containers: containers?.record ?? null,
    },
    counters: vmStat?.counters ?? null,
    rates: null,
    restarted: [],
    fell: [],
    missing,
  };
  const seconds = previous ? (at - new Date(previous.at)) / 1000 : 0;
  if (previous && seconds > 0) {
    const rates = { seconds: round(seconds) };
    const perSecond = (key) => {
      const now = vmStat?.counters[key];
      const before = previous.counters?.[key];
      if (now === undefined || before === undefined || Number.isNaN(now) || Number.isNaN(before)) return null;
      if (now < before) {
        record.fell.push(key);
        return null;
      }
      return round(((now - before) * vmStat.pageSize) / MiB / seconds);
    };
    for (const [key, name] of [['compressions', 'compressed'], ['decompressions', 'decompressed'], ['pageins', 'pagein'], ['pageouts', 'pageout'], ['swapins', 'swapin'], ['swapouts', 'swapout']]) {
      rates[`${name}MiBps`] = perSecond(key);
    }
    rates.cpu = {};
    for (const [group, { pids }] of Object.entries(processes?.groups ?? {})) {
      const before = previous.groups?.[group]?.pids;
      if (!before) {
        rates.cpu[group] = null;
        continue;
      }
      if (SINGLE.has(group) && Object.keys(pids).join() !== Object.keys(before).join()) {
        record.restarted.push(group);
        rates.cpu[group] = null;
        continue;
      }
      // A process new since the sample before started after it: its whole time is in between.
      const used = Object.entries(pids).reduce((sum, [pid, time]) => sum + Math.max(0, time - (before[pid] ?? 0)), 0);
      rates.cpu[group] = round(used / seconds);
    }
    record.rates = rates;
  }
  return { record, state: { at: record.at, counters: vmStat?.counters ?? null, groups: processes?.groups ?? null } };
}

const freeBytes = (path) => {
  try {
    const { bavail, bsize } = statfsSync(path);
    return bavail * bsize;
  } catch {
    return null;
  }
};

// The machine as macOS's commands give it now.
export function readHost() {
  return {
    vmStat: vmStatOf(output('vm_stat', [])),
    swap: swapOf(output('sysctl', ['-n', 'vm.swapusage'])),
    pressure: Number(output('sysctl', ['-n', 'kern.memorystatus_vm_pressure_level'])) || null,
    processes: processesOf(output('ps', ['-Ao', 'pid=,ppid=,rss=,time=,command='])),
    diskFreeBytes: freeBytes(homedir()),
  };
}

// What the kernel of Docker's machine said of a memory kill or a crash: that the killer was
// invoked, by whom, under which constraint, the container's own limit (`CONSTRAINT_MEMCG`) or
// the machine's memory (`CONSTRAINT_NONE`), and what it killed, or that a process faulted.
const KERNEL = /invoked oom-killer|oom-kill:constraint|Killed process|OOM Killer|Out of memory|segfault|unhandled|traps:|general protection/;
// The most kept of them.
const KERNEL_LINES = 40;

// The lines of `texts`, the log Docker Desktop keeps of its machine's start and services, its
// files' contents oldest first, one JSON record a line, in which the kernel's own say what it
// did, under `kmsg`, and its memory killer's tracer under `oom-tracer`: those since `since`, in
// milliseconds, that say of a memory kill or a crash, as { at, line }, the last 40 at most.
export function kernelLinesOf(texts, { since }) {
  const lines = [];
  for (const text of texts) {
    for (const line of text.split('\n')) {
      let record;
      try {
        record = JSON.parse(line);
      } catch {
        continue;
      }
      if (record?.component !== 'kmsg' && record?.component !== 'oom-tracer') continue;
      const at = Date.parse(record.time);
      const message = String(record.msg ?? '').trim();
      if (!(at >= since) || !KERNEL.test(message)) continue;
      lines.push({ at: new Date(at).toISOString(), line: message });
    }
  }
  return lines.slice(-KERNEL_LINES);
}

// Where Docker Desktop keeps that log on macOS: `init.log`, and each it set aside, named by when.
const VM_LOGS = join(homedir(), 'Library/Containers/com.docker.docker/Data/log/vm');

// What the kernel of Docker's machine said of memory kills and crashes since `since`, from the
// log Docker Desktop keeps of it, which it sets aside at a megabyte, every few minutes while
// Docker is busy, and keeps three of: { lines } or { missing: why }.
export function readKernel({ since, folder = VM_LOGS }) {
  let names;
  try {
    names = readdirSync(folder).filter((name) => /^init\.log(\.\d{8}-\d{6}\.\d+)?$/.test(name));
  } catch {
    return { missing: 'no log of Docker Desktop\'s machine' };
  }
  const files = names.map((name) => ({ path: join(folder, name), modified: statSync(join(folder, name)).mtimeMs }))
    .filter(({ modified }) => modified >= since)
    .sort((one, other) => one.modified - other.modified);
  return { lines: kernelLinesOf(files.map(({ path }) => readFileSync(path, 'utf8')), { since }) };
}

// Where Docker's API answers: DOCKER_HOST's socket, else the current context's.
export function dockerSocket(env = process.env) {
  const host = env.DOCKER_HOST || output('docker', ['context', 'inspect', '--format', '{{.Endpoints.docker.Host}}'])?.trim();
  return host?.startsWith('unix://') ? host.slice('unix://'.length) : '/var/run/docker.sock';
}

const ask = (socket, path) => new Promise((resolve) => {
  const asked = request({ socketPath: socket, path, timeout: 10_000 }, (answer) => {
    let body = '';
    answer.setEncoding('utf8');
    answer.on('data', (chunk) => {
      body += chunk;
    });
    answer.on('end', () => {
      try {
        resolve(answer.statusCode === 200 ? JSON.parse(body) : null);
      } catch {
        resolve(null);
      }
    });
  });
  asked.on('timeout', () => asked.destroy());
  asked.on('error', () => resolve(null));
  asked.end();
});

// Docker's running containers and each one's statistics, read once without waiting for a second
// reading, or null where Docker did not answer.
export async function readContainers(socket) {
  const list = await ask(socket, '/containers/json');
  if (!Array.isArray(list)) return null;
  const stats = Object.fromEntries(await Promise.all(list.map(async ({ Id }) => [Id, await ask(socket, `/containers/${Id}/stats?stream=false&one-shot=true`)])));
  return { list, stats };
}

const UNIT = { B: 1 / MiB, K: 1 / 1024, M: 1, G: 1024 };
const mebibytes = (text) => {
  const [, number, unit] = /^([\d.]+)([BKMG])/.exec(text ?? '') ?? [];
  return number ? round(Number(number) * UNIT[unit]) : null;
};

// Each process's footprint and compressed memory, as `top` gives them, by its ID, which `ps`'s
// resident memory is not, and which is never added to it.
export function footprintsOf(text) {
  const footprints = {};
  for (const [, pid, memory, compressed] of (text ?? '').matchAll(/^\s*(\d+)\s+(\S+)\s+(\S+)\s*$/gm)) {
    footprints[pid] = { footprintMiB: mebibytes(memory), compressedMiB: mebibytes(compressed) };
  }
  return footprints;
}

const footprints = (pids) => (pids.length === 0 ? {} : footprintsOf(output('top', ['-l', '1', '-s', '0', ...pids.flatMap((pid) => ['-pid', String(pid)]), '-stats', 'pid,mem,cmprs'])));

// The machine before a run: how long it has been up, what it is, Docker's machine, the versions,
// the free space, the memory and swap, and the process that hands out file events, with the
// Docker machine's, each by its resident memory and its footprint.
export function baseline() {
  const sysctl = (name) => output('sysctl', ['-n', name])?.trim() ?? null;
  const boot = Number(/sec = (\d+)/.exec(sysctl('kern.boottime') ?? '')?.[1]);
  const docker = (() => {
    try {
      return JSON.parse(output('docker', ['info', '--format', '{{json .}}']) ?? 'null');
    } catch {
      return null;
    }
  })();
  const host = readHost();
  const single = (group) => {
    const pids = Object.entries(host.processes?.groups[group]?.pids ?? {});
    return pids.length === 0 ? null : { pid: Number(pids[0][0]), processorSeconds: pids[0][1], rssMiB: host.processes.groups[group].rssMiB };
  };
  const events = single('fseventsd');
  const vm = single('docker-vm');
  const footprint = footprints([events?.pid, vm?.pid].filter(Boolean));
  const { record } = sampleOf({ at: new Date(), ...host, containers: { missing: 'read in the samples' } });
  return {
    at: new Date().toISOString(),
    upSeconds: boot ? Math.round(Date.now() / 1000 - boot) : null,
    machine: {
      model: sysctl('hw.model'),
      processors: Number(sysctl('hw.ncpu')) || null,
      memoryGiB: Number(sysctl('hw.memsize')) ? round(Number(sysctl('hw.memsize')) / GiB) : null,
      pageSize: host.vmStat?.pageSize ?? null,
      system: [output('sw_vers', ['-productVersion'])?.trim(), output('sw_vers', ['-buildVersion'])?.trim()].filter(Boolean).join(' ') || null,
    },
    versions: {
      node: process.version,
      docker: docker?.ServerVersion ?? null,
      compose: output('docker', ['compose', 'version', '--short'])?.trim() ?? null,
      dockerDesktop: docker?.OperatingSystem ?? null,
      kernel: docker?.KernelVersion ?? null,
    },
    dockerMachine: docker ? { processors: docker.NCPU, memoryGiB: round(docker.MemTotal / GiB), cgroup: docker.CgroupVersion, containersRunning: docker.ContainersRunning, images: docker.Images } : null,
    disk: { homeFreeGiB: host.diskFreeBytes === null ? null : round(host.diskFreeBytes / GiB), temporaryFreeGiB: freeBytes(tmpdir()) === null ? null : round(freeBytes(tmpdir()) / GiB) },
    memory: record.gauges,
    counters: record.counters,
    fileEvents: events ? { ...events, ...footprint[events.pid] } : null,
    dockerVm: vm ? { ...vm, ...footprint[vm.pid] } : null,
    missing: record.missing,
  };
}
