#!/usr/bin/env node
// Whether this machine is ready for expensive work, the gate, an acceptance file, a release's
// images or the server test, read before it starts, so that hours are not spent on a run the
// machine could not give a verdict on; and what of the toolchain changed while a run went on.
//
// It reads: the Node a run takes, with every process it starts, beside the pin, `NODE_RELEASE` by
// scripts/versions, as the run itself chooses it (scripts/pinned-node.js), the pin wherever it is
// installed apart from an updater, or can be fetched, which the run does and this check never, and
// else the Node on the PATH, and whether an unattended updater may replace that during the run;
// Docker, answering, and the size of its machine; the free disk in the home folder and the
// temporary one; the memory pressure and the swap; and whether the network names the work needs
// resolve. It stops a run only where its verdict could not hold, a Node of another major, no
// Docker, a release's or a server test's names unresolved, and warns of the rest: of the
// machine's resources, disk and memory, it reports, as the gate's report does, and sets no hard
// limit (ADR 0101). Each finding names the next action, and the check starts, restarts and cleans
// nothing and changes no setting of the machine by itself.
//
//   node scripts/machine-check.js [gate|acceptance|release|server]
//
// It exits 0 where the machine is ready, 1 where it is not, and 2 where it was used wrongly.

import { spawnSync } from 'node:child_process';
import { lookup } from 'node:dns/promises';
import { realpathSync, statfsSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { swapOf } from './gate-host.js';
import { chosenSaid, installedNode, MAKERS, nodesFolder, runNode, sumOf, updaterOf } from './pinned-node.js';
import { pinsNow } from './pins.js';

const GiB = 1024 ** 3;
const LOW = 10 * GiB;
const WARN_BELOW = 30 * GiB;
const SMALLEST = { processors: 4, memoryBytes: 6 * GiB };

// What a person does about a machine the check found wanting, which it never does itself.
const BY_HAND = 'the check starts, restarts and cleans nothing and changes no setting by itself';

// The network names each kind of work reaches: the gate's and an acceptance file's npm installs
// and image pulls, a cache serving them where it holds them; a release's registry, GitHub, the
// scanner's database, and the registries it asks for a newer patch (scripts/makers-images.js), Docker
// Hub's with the name that gives its tokens, besides; the server test's servers, DNS, certificates
// and Docker's packages.
const GATE = ['registry.npmjs.org', 'registry-1.docker.io', 'data.forgejo.org'];
const RELEASE = [...GATE, 'auth.docker.io', 'ghcr.io', 'api.github.com', 'grype.anchore.io', 'mcr.microsoft.com'];
export const NAMES = {
  gate: GATE,
  acceptance: GATE,
  release: RELEASE,
  server: [...RELEASE, 'api.hetzner.cloud', 'api.cloudns.net', 'acme-staging-v02.api.letsencrypt.org', 'acme-v02.api.letsencrypt.org', 'download.docker.com'],
};
// Work whose names must resolve: no cache serves a push, a scan's database or a server.
const NEEDS_NETWORK = new Set(['release', 'server']);

// Where a run fetches Node from.
const NODE_MAKERS = new URL(MAKERS).host;

const major = (version) => Number(/^v?(\d+)\./.exec(version ?? '')?.[1] ?? Number.NaN);
const gib = (bytes) => `${Math.round((bytes / GiB) * 10) / 10} GiB`;

// Whether the machine `facts` describe is ready for `purpose`: { ready, stops, warnings, notes },
// each stop and warning { what, found, next }. `node` holds the Node this check runs on, `running`,
// the one on the PATH, `onPath`, the one a run takes of those installed, `run`, or null, and, where
// it is null, where a run fetches the pin into, `fetched`, or null where it cannot, or why a run
// takes none, `refused`. `pinsRefused` is why scripts/versions refuses versions.env, where it does.
export function readinessOf(facts, { purpose = 'gate' } = {}) {
  const stops = [];
  const warnings = [];
  const notes = [];
  const { node, pin, pinsRefused, docker, disk, memory, names = {} } = facts;

  // Node: the one a run takes, of the pin's major, and out of an updater's reach; the one on the
  // PATH where the pin is neither installed apart nor fetched.
  const run = node?.run ?? null;
  const fetched = !run && node?.fetched && names[NODE_MAKERS] !== false ? node.fetched : null;
  const path = run ? { version: run.version, real: run.path } : node?.onPath ?? null;
  const unfetched = `a run fetches the pin, ${pin}, by itself where ${NODE_MAKERS} answers`;
  if (pinsRefused) stops.push({ what: 'versions.env', found: pinsRefused, next: 'mend the file, which every run reads its Node from' });
  else if (fetched) notes.push(`no Node of the pin, ${pin}, is installed apart from an updater: a run fetches it first, once, from ${NODE_MAKERS} into ${fetched}, and runs on it`);
  else if (node?.refused) {
    stops.push({ what: 'Node', found: node.refused, next: 'name one that runs, or none, and a run takes the pin' });
  } else if (!path) {
    stops.push({ what: 'Node', found: 'no node on the PATH, and none of the pin installed apart', next: `${unfetched}: look at the network; ${BY_HAND}` });
  } else if (pin && major(path.version) !== major(pin)) {
    stops.push({ what: 'Node', found: `${path.version} ${run ? chosenSaid(run) : 'on the PATH'}, of another major than the pin, ${pin} (scripts/versions NODE_RELEASE)`, next: run?.chosen === 'setting' ? 'name none by KONZILO_NODE, or try the tests on that one outside the gate, by npm test and npm run acceptance' : `${unfetched}: look at the network; ${BY_HAND}` });
  } else {
    if (!run && node.running && node.running !== path.version) {
      warnings.push({ what: 'Node', found: `this check runs on ${node.running}, while the node on the PATH, which a run's processes take, is ${path.version}`, next: 'start the run from the node on the PATH, as npm run does' });
    }
    const updater = updaterOf(path.real ?? path.path);
    if (updater) {
      warnings.push({ what: 'Node', found: `${path.version} is ${updater}'s, ${path.real}, which its updater may replace while a run goes on`, next: run?.chosen === 'setting' ? 'KONZILO_NODE names it, so the run goes on, and a change during it is told at its end' : 'no Node of the pin is installed apart from it, and none could be fetched, so the run goes on, and a change during it is told at its end' });
    }
    if (run && !run.why && node.onPath?.real !== run.path) notes.push(`a run takes Node ${run.version} ${chosenSaid(run)}, ${run.path}, with everything it starts, whichever Node is on the PATH`);
    if (pin && path.version !== `v${pin}`) notes.push(`Node ${path.version} on this machine, the pin ${pin}: the Linux part runs the pin, and the gate record keeps each pass with the Node it ran on`);
  }

  // Docker: answering, with room for a gate's sites.
  if (!docker) {
    stops.push({ what: 'Docker', found: 'Docker does not answer', next: `start Docker, then run again; ${BY_HAND}` });
  } else if (docker.processors < SMALLEST.processors || docker.memoryBytes < SMALLEST.memoryBytes) {
    warnings.push({ what: 'Docker', found: `Docker's machine has ${docker.processors} processors and ${gib(docker.memoryBytes)}`, next: `a gate's sites want at least ${SMALLEST.processors} processors and ${gib(SMALLEST.memoryBytes)}; give Docker more where a person may` });
  }

  // Disk: the home folder's and the temporary one's.
  const free = [['the home folder', disk?.homeFreeBytes], ['the temporary folder', disk?.temporaryFreeBytes]];
  const unread = free.filter(([, bytes]) => bytes === null || bytes === undefined);
  const low = free.filter(([, bytes]) => Number.isFinite(bytes) && bytes < LOW);
  const short = free.filter(([, bytes]) => Number.isFinite(bytes) && bytes >= LOW && bytes < WARN_BELOW);
  if (low.length > 0) warnings.push({ what: 'disk', found: low.map(([where, bytes]) => `${gib(bytes)} free in ${where}`).join(', '), next: `a whole gate will likely fail in the machine below ${gib(LOW)}: free disk by hand before it, removing only what is your own, by name; ${BY_HAND}` });
  else if (short.length > 0) warnings.push({ what: 'disk', found: short.map(([where, bytes]) => `${gib(bytes)} free in ${where}`).join(', '), next: `a whole gate wants more than ${gib(WARN_BELOW)}; free disk by hand where a person may` });
  else if (unread.length > 0) warnings.push({ what: 'disk', found: `no free space read for ${unread.map(([where]) => where).join(' or ')}`, next: 'look at the free disk by hand before a long run' });

  // Memory: the system's pressure and the swap.
  if (memory?.pressure === 'critical') warnings.push({ what: 'memory', found: 'memory pressure critical', next: `a run under it will likely fail in the machine: wait until it falls, or close what weighs on it by hand; ${BY_HAND}` });
  else if (memory?.pressure === 'warning') warnings.push({ what: 'memory', found: 'memory pressure at a warning', next: 'a run under pressure may fail in the machine: close what weighs on it by hand where a person may' });
  else if (memory?.swapTotalMiB > 0 && memory.swapUsedMiB / memory.swapTotalMiB >= 0.75) warnings.push({ what: 'memory', found: `swap ${Math.round(memory.swapUsedMiB)} of ${Math.round(memory.swapTotalMiB)} MiB used`, next: 'a machine long up with its swap nearly full slows containers and file events: restarting it is a person\'s choice, before a long run' });

  // The network names the work reaches.
  const unresolved = (NAMES[purpose] ?? []).filter((name) => names[name] === false);
  if (unresolved.length > 0) {
    const finding = { what: 'network', found: `${unresolved.join(', ')} not resolved`, next: `look at the network and DNS; ${BY_HAND}` };
    if (NEEDS_NETWORK.has(purpose)) stops.push(finding);
    else warnings.push({ ...finding, next: `${finding.next}; a cache may serve the run` });
  }

  return { ready: stops.length === 0, stops, warnings, notes };
}

const PART = { node: 'Node', docker: 'Docker' };
const said = {
  node: (node) => (node ? `${node.version} at ${node.real}` : 'none on the PATH'),
  docker: (docker) => (docker ? `Docker ${docker.server}, Compose ${docker.compose}` : 'Docker not answering'),
};

// What of the toolchain, toolchainOf()'s, changed between `before` and `after`: [{ part, from, to,
// means }]. The same version from another build of it is a change too.
export function driftOf(before, after) {
  const drift = [];
  for (const part of ['node', 'docker']) {
    const [from, to] = [said[part](before?.[part]), said[part](after?.[part])];
    if (from === to) continue;
    drift.push({ part: PART[part], from, to, means: `what ran after it ran on another ${PART[part]}: a red after it lies first in the machine, and each pass is held to the ${PART[part]} the gate read at its start, so that a gate on the new one runs those files again` });
  }
  return drift;
}

const read = (command, args, timeout = 15_000) => {
  const run = spawnSync(command, args, { encoding: 'utf8', timeout });
  return run.status === 0 ? run.stdout.trim() : null;
};

// The Node on the PATH and Docker's versions, now, cheaply enough to read again at a run's end.
export function toolchainOf() {
  const path = read('sh', ['-c', 'command -v node']);
  let real = path;
  try {
    real = path ? realpathSync(path) : null;
  } catch {
    real = path;
  }
  const version = path ? read(path, ['--version']) : null;
  const server = read('docker', ['version', '--format', '{{.Server.Version}}']);
  return {
    node: version ? { version, path, real } : null,
    docker: server ? { server, compose: read('docker', ['compose', 'version', '--short']) } : null,
  };
}

const freeBytes = (folder) => {
  try {
    const { bavail, bsize } = statfsSync(folder);
    return bavail * bsize;
  } catch {
    return null;
  }
};

const resolves = async (name, ms = 3000) => {
  let timer;
  try {
    return await Promise.race([lookup(name).then(() => true), new Promise((done) => {
      timer = setTimeout(() => done(false), ms);
    })]);
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
};

const PRESSURE = { 1: 'normal', 2: 'warning', 4: 'critical' };

// The machine as readinessOf() takes it, read now for `purpose`, with the toolchain it read.
export async function readMachine({ purpose = 'gate' } = {}) {
  const toolchain = toolchainOf();
  let pins = {};
  let pinsRefused = null;
  try {
    pins = pinsNow();
  } catch (error) {
    pinsRefused = error.message;
  }
  const pin = pins.NODE_RELEASE;
  // As a run chooses it, which has chosen where this reads for one under way.
  let run = runNode();
  let fetched = null;
  let refused = null;
  if (!run && !pinsRefused) {
    try {
      run = installedNode({ pin });
      if (!run && sumOf(pins)) fetched = nodesFolder();
    } catch (error) {
      refused = error.message;
    }
  }
  const info = (() => {
    try {
      return JSON.parse(read('docker', ['info', '--format', '{{json .}}']) ?? 'null');
    } catch {
      return null;
    }
  })();
  const swap = swapOf(read('sysctl', ['-n', 'vm.swapusage']));
  const names = Object.fromEntries(await Promise.all([...(NAMES[purpose] ?? []), ...(fetched ? [NODE_MAKERS] : [])].map(async (name) => [name, await resolves(name)])));
  return {
    toolchain,
    facts: {
      node: { running: process.version, onPath: toolchain.node, run, fetched, refused },
      pin,
      pinsRefused,
      docker: toolchain.docker && info ? { ...toolchain.docker, processors: info.NCPU, memoryBytes: info.MemTotal } : null,
      disk: { homeFreeBytes: freeBytes(homedir()), temporaryFreeBytes: freeBytes(tmpdir()) },
      memory: { pressure: PRESSURE[Number(read('sysctl', ['-n', 'kern.memorystatus_vm_pressure_level']))] ?? null, swapUsedMiB: swap?.usedMiB ?? null, swapTotalMiB: swap?.totalMiB ?? null },
      names,
    },
  };
}

// The verdict as lines to read, the first naming the purpose.
export function linesOf({ ready, stops, warnings, notes }, purpose) {
  return [
    `machine: ${ready ? 'ready' : 'not ready'} for ${purpose === 'acceptance' ? 'an acceptance file' : purpose === 'server' ? 'the server test' : `a ${purpose}`}${ready ? '' : `: ${stops.map(({ what }) => what).join(', ')}`}`,
    ...stops.map(({ what, found, next }) => `  stop, ${what}: ${found}; ${next}`),
    ...warnings.map(({ what, found, next }) => `  warning, ${what}: ${found}; ${next}`),
    ...notes.map((note) => `  note: ${note}`),
  ];
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [purpose = 'gate', ...rest] = process.argv.slice(2);
  if (!NAMES[purpose] || rest.length > 0) {
    console.error(`machine-check: usage: node scripts/machine-check.js [${Object.keys(NAMES).join('|')}]`);
    process.exit(2);
  }
  const { facts } = await readMachine({ purpose });
  const readiness = readinessOf(facts, { purpose });
  console.log(linesOf(readiness, purpose).join('\n'));
  process.exit(readiness.ready ? 0 : 1);
}

