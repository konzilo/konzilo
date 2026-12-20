// How much processor time each container of a site took over a step, and how long its ceiling held
// it back, as the kernel counts them in its cgroup's `cpu.stat` (cgroup v2), with its memory
// beside them (ADR 0104). A reader in Docker's machine reads every container's counters a few
// times a second, scripts/start-benchmark.js keeps what it reads, and stepOf() takes a step's
// share of it, telling a container that came, went, was made anew or had its counters set back to
// zero apart from one that took nothing.

// The counters of `cpu.stat` that are read: processor time, in microseconds, in all, in user space
// and in the kernel; the periods of the ceiling's accounting the container ran in, the periods in
// which its ceiling held it back, and for how long, in microseconds.
export const FIELDS = ['usage_usec', 'user_usec', 'system_usec', 'nr_periods', 'nr_throttled', 'throttled_usec'];

// The counters of a `cpu.stat`'s text, each a number, or null where the text has none; null for
// no text.
export function cpuStatOf(text) {
  if (typeof text !== 'string') return null;
  const read = Object.fromEntries(text.split('\n').map((line) => line.trim().split(/\s+/)).filter(([key, value]) => key && /^\d+$/.test(value ?? '')).map(([key, value]) => [key, Number(value)]));
  return Object.fromEntries(FIELDS.map((field) => [field, read[field] ?? null]));
}

// The reader, a script for Node in a container of Docker's machine that shares the machine's
// cgroup namespace: every `every` milliseconds a line of JSON, { at, machine, containers }, `at`
// the machine's clock, `machine` the counters of the machine's whole `cpu.stat`, and `containers`
// each container's by its ID, { cpu, memory }, memory its `memory.current` in bytes. Docker puts
// each container's cgroup in `docker/<ID>` under the root, `root`, with the cgroupfs driver its
// machine on a Mac runs.
export const readerScript = (every = 250, root = '/sys/fs/cgroup') => `
const fs = require('node:fs');
const root = ${JSON.stringify(root)};
const read = (path) => { try { return fs.readFileSync(path, 'utf8'); } catch { return null; } };
const pick = (text) => {
  if (text === null) return null;
  const all = Object.fromEntries(text.split('\\n').map((line) => line.split(' ')).filter(([, value]) => /^\\d+$/.test(value ?? '')).map(([key, value]) => [key, Number(value)]));
  return Object.fromEntries(${JSON.stringify(FIELDS)}.map((field) => [field, all[field] ?? null]));
};
const once = () => {
  const containers = {};
  let ids = [];
  try { ids = fs.readdirSync(root + '/docker'); } catch {}
  for (const id of ids) {
    if (!/^[0-9a-f]{64}$/.test(id)) continue;
    const cpu = pick(read(root + '/docker/' + id + '/cpu.stat'));
    if (cpu === null) continue;
    const memory = read(root + '/docker/' + id + '/memory.current');
    containers[id] = { cpu, memory: memory === null ? null : Number(memory) };
  }
  process.stdout.write(JSON.stringify({ at: Date.now(), machine: pick(read(root + '/cpu.stat')), containers }) + '\\n');
};
once();
setInterval(once, ${every});
`;

const MiB = 1024 * 1024;
const round = (value) => Math.round(value * 10) / 10;

// What a counter went up by from `one` to `next`: their difference, or where it fell, as a
// container's counters fall to zero when it is started again, what it has counted since, which
// leaves out what it took between `one` and its fall.
const rise = (one, next) => (next >= one ? next - one : next);

// The sum of each counter over the readings `seq` of one container, from `seq[0]`, or from zero
// where `fromZero`, and whether a counter fell on the way.
const summed = (seq, fromZero) => {
  const sums = Object.fromEntries(FIELDS.map((field) => [field, fromZero ? (seq[0]?.cpu?.[field] ?? null) : 0]));
  let fell = false;
  for (let at = 1; at < seq.length; at += 1) {
    for (const field of FIELDS) {
      const one = seq[at - 1].cpu?.[field];
      const next = seq[at].cpu?.[field];
      if (one === null || one === undefined || next === null || next === undefined || sums[field] === null) {
        sums[field] = null;
        continue;
      }
      if (next < one) fell = true;
      sums[field] += rise(one, next);
    }
  }
  return { sums, fell };
};

// Each container of a project by its ID, with its service, { <ID>: <service> }, from Docker's
// events for it, `docker events --format '{{json .}}'`: only those Compose made, which carry its
// `oneoff` label, since a container of an image Compose built carries the project's and a
// service's labels from its image.
export const servicesOf = (events) => Object.fromEntries(events.filter((event) => event.Actor?.Attributes?.['com.docker.compose.oneoff'] !== undefined).map((event) => [event.id ?? event.Actor?.ID, event.Actor.Attributes['com.docker.compose.service']]).filter(([id, service]) => id && service));

// The reading of `readings`, sorted by `at`, last at or before `moment`, or null.
export const readingAt = (readings, moment) => {
  let found = null;
  for (const reading of readings) {
    if (reading.at > moment) break;
    found = reading;
  }
  return found;
};

// A step's share of what the reader read, `readings`, sorted by `at`, from `from` to `to`, for the
// containers `services` names, { <ID>: <service> }, those of the site's project: { readings: {
// before, after } the readings' distance from the step's ends in milliseconds, or null where none
// was read, machine: { usage_usec } of the whole machine, services: { <service>: { state,
// containers, usage_usec, ..., throttled_usec, memoryMiB: { before, after, peak } } } }. A
// service's state:
//
//   same           one container there before and after the step, its counters never falling;
//                  counters of zero then mean it took nothing
//   new            started within the step, its counters from zero
//   gone           ended within the step, its counters to its last reading
//   came and went  started and ended within the step
//   reset          there throughout, but its counters fell to zero, as a container started again
//                  in place has them, counted since; what it took before its fall is lost
//   recreated      its container before the step is gone, and another is there after it
//
// A container never read within the step is left out, and so is one of no service named.
export function stepOf({ readings = [], from, to, services = {} }) {
  const before = readingAt(readings, from);
  const after = readingAt(readings, to);
  const within = readings.filter((reading) => reading.at >= (before?.at ?? from) && reading.at <= to);
  const ids = new Set(within.flatMap((reading) => Object.keys(reading.containers ?? {})));
  const each = [];
  for (const id of ids) {
    const service = services[id];
    if (!service) continue;
    const seq = within.filter((reading) => reading.containers?.[id]).map((reading) => ({ at: reading.at, ...reading.containers[id] }));
    const there = { before: Boolean(before?.containers?.[id]), after: Boolean(after?.containers?.[id]) };
    const { sums, fell } = summed(seq, !there.before);
    let state = 'same';
    if (!there.before && !there.after) state = 'came and went';
    else if (!there.before) state = 'new';
    else if (!there.after) state = 'gone';
    else if (fell) state = 'reset';
    const memory = seq.map((reading) => reading.memory).filter((value) => typeof value === 'number');
    each.push({
      id, service, state, sums,
      memoryMiB: {
        before: there.before && typeof before.containers[id].memory === 'number' ? round(before.containers[id].memory / MiB) : null,
        after: there.after && typeof after.containers[id].memory === 'number' ? round(after.containers[id].memory / MiB) : null,
        peak: memory.length > 0 ? round(Math.max(...memory) / MiB) : null,
      },
    });
  }
  const byService = {};
  for (const one of each) (byService[one.service] ??= []).push(one);
  const out = {};
  for (const [service, ones] of Object.entries(byService).sort(([a], [b]) => a.localeCompare(b))) {
    const states = [...new Set(ones.map(({ state }) => state))];
    const left = ones.some(({ state }) => state === 'gone');
    const came = ones.some(({ state }) => state === 'new');
    const state = ones.length === 1 ? states[0] : left && came ? 'recreated' : states.join(' + ');
    const sum = (field) => (ones.some(({ sums }) => sums[field] === null) ? null : ones.reduce((total, { sums }) => total + sums[field], 0));
    const peaks = ones.map(({ memoryMiB }) => memoryMiB.peak).filter((value) => value !== null);
    out[service] = {
      state,
      containers: ones.length,
      ...Object.fromEntries(FIELDS.map((field) => [field, sum(field)])),
      memoryMiB: {
        before: ones.find(({ memoryMiB }) => memoryMiB.before !== null)?.memoryMiB.before ?? null,
        after: ones.find(({ memoryMiB }) => memoryMiB.after !== null)?.memoryMiB.after ?? null,
        peak: peaks.length > 0 ? Math.max(...peaks) : null,
      },
    };
  }
  const machine = before?.machine?.usage_usec !== undefined && after?.machine?.usage_usec !== undefined && before.machine.usage_usec !== null && after.machine.usage_usec !== null
    ? { usage_usec: rise(before.machine.usage_usec, after.machine.usage_usec) }
    : null;
  return {
    readings: { before: before ? before.at - from : null, after: after ? after.at - to : null },
    machine,
    services: out,
  };
}
