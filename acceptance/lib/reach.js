// Where the gate has an acceptance file's run record what it reaches of the core (KONZILO_REACH,
// scripts/reach-recorder.js, ADR 0103), a site's containers record it too: every service of an
// image the core builds, and every service that runs one of those images, loads the recorder
// first, read-only, and writes in a folder of its own, by a Compose file of the harness's own in the
// site's folder, which COMPOSE_FILE names after the site's own files, whichever the site has as each
// command runs, made again whenever those change. The container that runs a site's own modules
// keeps its mounts, its network and its user as the product makes them: it loads the recorder from
// the core it holds, writes in its own work folder, and its records are read out of it before the
// site goes; until they are, or where they cannot be, the run is said to have a container that
// recorded nothing, and so to reach all that the core's images hold (scripts/gate-reach.js). Where the
// run records nothing, a site is as it was.

import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { hostname } from 'node:os';
import { isAbsolute, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { siteCompose } from '../../src/site-compose.js';
import { composeFileIn, composeFilesFound, envFilesOf } from './start-steps.js';

const core = fileURLToPath(new URL('../../', import.meta.url)).replace(/\/$/, '');
const RECORDER = '/konzilo-reach/reach-recorder.mjs';
const OUT = '/konzilo-reach/out';

// The services that keep their records in their own container, each by the folder of a volume of
// its own it writes in: `sources` runs a site's own modules, and a test holds its container to its
// mounts and to no way to the site's other containers, which a folder of the harness's would
// change. Its work folder's volume keeps them across a restart, a new container and `down`, as
// its temporary space would not, until the harness reads them out before the site goes.
const KEPT = { sources: '/work' };
const KEPT_FOLDER = 'konzilo-reach';

// The Compose file that has each service of `config`, as `docker compose config` gives it, whose
// image the core at `root` builds, or that runs such an image, record its reach in a folder of its
// own in `folder`, or, for one that keeps its records, in its own container: { services, kept,
// untouched }, `kept` those that keep them, each { project, service, folder, volume }, the folder in
// the container and the volume it lies in, and `untouched` those left as they are.
export function reachOverride(config, { root = core, folder }) {
  const all = Object.entries(config?.services ?? {});
  const images = new Set(all.filter(([, service]) => service.build?.context === root && service.image).map(([, service]) => service.image));
  const services = {};
  const kept = [];
  const untouched = [];
  for (const [name, service] of all) {
    if (service.build?.context !== root && !images.has(service.image)) continue;
    // A service that holds the core at its own path loads the recorder from there.
    const holds = (service.volumes ?? []).some((one) => one?.type === 'bind' && one.source === root && one.target === root);
    if (name in KEPT) {
      // Its environment alone, the recorder from the core it holds, its records in its own volume;
      // left as it is where it holds no core or no such volume.
      const work = (service.volumes ?? []).find((one) => one?.type === 'volume' && one.target === KEPT[name]);
      if (!holds || !work) {
        untouched.push(name);
        continue;
      }
      const inside = join(KEPT[name], KEPT_FOLDER);
      services[name] = {
        environment: {
          NODE_OPTIONS: [service.environment?.NODE_OPTIONS, `--import=file://${join(root, 'scripts/reach-recorder.js')}`].filter(Boolean).join(' '),
          KONZILO_REACH: inside,
          KONZILO_REACH_ROOTS: `/konzilo:${root}`,
        },
      };
      kept.push({ project: config.name, service: name, folder: inside, volume: config.volumes?.[work.source]?.name ?? work.source });
      continue;
    }
    services[name] = {
      environment: {
        NODE_OPTIONS: [service.environment?.NODE_OPTIONS, `--import=file://${holds ? join(root, 'scripts/reach-recorder.js') : RECORDER}`].filter(Boolean).join(' '),
        KONZILO_REACH: OUT,
        KONZILO_REACH_ROOTS: `/konzilo:${root}`,
      },
      volumes: [...(holds ? [] : [`${join(root, 'scripts/reach-recorder.js')}:${RECORDER}:ro`]), `${join(folder, name)}:${OUT}`],
    };
  }
  return { services, kept, untouched: untouched.sort() };
}

// What the services of `config` are given of the core at `root`, as lines of the record
// (scripts/reach-recorder.js): each folder or file mounted, and each secret and setting taken from a
// file, reached throughout, since what reads it in the container knows it by another path; but for
// the core at its own path, whose Node records itself. An image built of the core by any but one of
// the core's own Dockerfiles cannot be followed.
export function givenOf(config, { root = core } = {}) {
  const at = (path) => (path === root ? '.' : String(path ?? '').startsWith(`${root}/`) ? path.slice(root.length + 1) : null);
  const lines = [];
  for (const [name, { volumes = [], build }] of Object.entries(config?.services ?? {})) {
    for (const { type, source, target } of volumes) if (type === 'bind' && at(source) && !(source === root && target === root)) lines.push(`t ${at(source)}`);
    const own = build?.context === root && /^compose\/[a-z]+\/Dockerfile$/.test(at(build.dockerfile) ?? build.dockerfile ?? '');
    if (build && !own && (at(build.context) || at(build.dockerfile))) lines.push(`u the image of ${name}, built of the core by no Dockerfile of its own`);
  }
  for (const { file } of [...Object.values(config?.secrets ?? {}), ...Object.values(config?.configs ?? {})]) if (at(file)) lines.push(`t ${at(file)}`);
  return [...new Set(lines)].sort();
}

// The COMPOSE_FILE the env files `names` give, COMPOSE_ENV_FILES's list, else the folder's `.env`,
// in `directory`, the last word of the last file winning, as Compose reads them; null for none.
const fromEnvFiles = (directory, names) => composeFileIn(envFilesOf(names).map((name) => {
  try {
    return readFileSync(isAbsolute(name) ? name : join(directory, name), 'utf8');
  } catch {
    return '';
  }
}));

// The Compose files a command in `directory` takes, as Compose finds them by itself: `given`, the
// shell's own, else those the env files name, else the site's own file and its override, where it
// has one.
const filesOf = (directory, given, envFiles) => {
  if (given) return given.split(':');
  const named = fromEnvFiles(directory, envFiles);
  if (named) return named.split(':');
  return composeFilesFound((name) => existsSync(join(directory, name)));
};

// Has `env`'s COMPOSE_FILE name the reach's Compose file, `file`, last, after the files Compose
// finds by itself in `directory`, those an env file names among them, or after those set in its
// place, however and whenever a test or the harness sets them, so that a site started
// with files of its own still records. `made(files, envFiles)` is told the files the
// site's own come to, each time they are read, so that the reach's file follows them. Gives `env`.
export function namingReach(env, { directory, file, made = () => {} }) {
  let given = env.COMPOSE_FILE;
  Object.defineProperty(env, 'COMPOSE_FILE', {
    enumerable: true,
    configurable: true,
    get: () => {
      const files = filesOf(directory, given, env.COMPOSE_ENV_FILES).filter((one) => one !== file);
      made(files, env);
      return [...files, file].join(':');
    },
    set: (value) => {
      given = value;
    },
  });
  return env;
}

// A record of the run's reach from the harness itself, the file `file`: a line of the kind `kind`
// (scripts/reach-recorder.js), `c` of a container that recorded nothing, or whose record is not
// read, `t` of what a container is given of the core, and `u` of what leaves the reach incomplete.
const mark = (file, why, kind = 'c') => writeFileSync(file, `# ["acceptance/lib/reach.js"]\n${kind} ${why}\n`);

// Such a record in the folder `reach`, of its own.
const markIn = (reach, why, kind) => mark(join(reach, `${hostname()}-harness-${process.pid}-${process.hrtime.bigint().toString(36)}.reach`), why, kind);

const onThisMachine = (args, { cwd, env } = {}) => spawnSync('docker', args, { cwd, env, encoding: 'utf8' });

// The last line of what a command said, or its status.
const saidBy = (run) => String(run.stderr || run.stdout || '').trim().split('\n').at(-1) || `status ${run.status}`;

// The records the containers of the site in `directory`, whose Compose commands run in `env`, keep
// in themselves, read into the run's folder `reach` before the site goes: `keep(kept)` is told
// which, as reachOverride() gives them, and has the run's reach say, for each, that its records
// were not read; `read()` reads each out of its service's container, running or stopped, by
// `docker cp`, into the service's folder, as the records of a container that writes in the run's
// folder lie, and takes that line back, or says why they could not be read, once, as the removal
// that follows leaves nothing to read. A service with no container and no volume ran nothing, and
// keeps nothing. Once read, `env` says so to the recorder
// (KONZILO_REACH_READ), which otherwise has a removal of the site's volumes say that the records are
// gone. `around(work)` reads them so before `work()`, which removes what holds them while
// the site stays, as a restore does, each such container stopped first, so that it records nothing
// the read misses, and then has them read again as the site goes, from the containers the site
// has by then; where a container cannot be stopped, `work()` runs with nothing read, and its
// removal says so. `docker` runs Docker's command.
export function keptRecords({ reach, directory, env, docker = onThisMachine }) {
  const kept = new Map();
  let read = false;
  // Each read is a round of its own, whose line stays where it said that a read failed.
  let round = 0;
  const markOf = ({ project, service }) => join(reach, `${hostname()}-harness-${process.pid}-kept-${project}-${service}${round === 0 ? '' : `-${round}`}.reach`);
  const says = (one, why) => mark(markOf(one), why);
  const unread = (one) => `the records the container ${one.service} of ${one.project} keeps`;
  const notRead = (one) => says(one, `${unread(one)} were not read before the site went`);
  const readAll = () => {
    if (read) return;
    read = true;
    env.KONZILO_REACH_READ = '1';
    for (const one of kept.values()) {
      const failed = (why) => says(one, `${unread(one)} could not be read: ${why}`);
      const listed = docker(siteCompose(directory, ['ps', '--all', '--quiet', one.service]), { cwd: directory, env });
      if (listed.status !== 0) {
        failed(saidBy(listed));
        continue;
      }
      const [container] = listed.stdout.split('\n').filter(Boolean);
      if (!container) {
        if (docker(['volume', 'inspect', one.volume]).status === 0) failed(`its container is gone, and its volume ${one.volume} is not`);
        else rmSync(markOf(one), { force: true });
        continue;
      }
      const into = join(reach, one.service);
      mkdirSync(into, { recursive: true });
      const copied = docker(['cp', `${container}:${one.folder}/.`, into]);
      if (copied.status === 0) rmSync(markOf(one), { force: true });
      else failed(saidBy(copied));
    }
  };
  return {
    keep(given) {
      if (read) return;
      for (const one of given) {
        kept.set(`${one.project}\n${one.service}`, one);
        notRead(one);
      }
    },
    read: readAll,
    around(work) {
      if (read) return work();
      for (const one of kept.values()) {
        if (docker(siteCompose(directory, ['stop', one.service]), { cwd: directory, env }).status !== 0) return work();
      }
      readAll();
      try {
        return work();
      } finally {
        read = false;
        round += 1;
        delete env.KONZILO_REACH_READ;
        for (const one of kept.values()) notRead(one);
      }
    },
  };
}

// What the containers of each site keep of their records, by the site's environment.
const keptBy = new WeakMap();

// Reads what the containers of the site whose Compose commands run in `env` keep of their records
// into the run's folder, as its removal begins (keptRecords()); nothing where the run records
// nothing.
export const readReach = (env) => keptBy.get(env)?.read();

// Runs `work()`, which removes what the containers of the site whose Compose commands run in `env`
// keep their records in while the site stays, as a restore removes its volumes, with those records
// read first and read again as the site goes (keptRecords()); `work()` alone where the run records
// nothing. Gives what `work()` gives.
export const readReachAround = (env, work) => {
  const kept = keptBy.get(env);
  return kept ? kept.around(work) : work();
};

// Has `env`, the environment every Compose command of the site in `directory` runs in, name the
// reach's own Compose file, written in `folder`, the site's, made from the site's services as
// Compose reads them, and made again when the files it reads them from change, as an overlay a
// test names later adds services; and has what a container keeps of its records read by
// readReach(env). Gives `env`.
export function withReach({ env, directory, folder }) {
  const reach = process.env.KONZILO_REACH;
  if (!reach) return env;
  const file = join(folder, 'konzilo-reach.json');
  mkdirSync(reach, { recursive: true });
  const kept = keptRecords({ reach, directory, env });
  keptBy.set(env, kept);
  let from = null;
  const make = (files, current) => {
    const key = `${files.join(':')}\n${current.COMPOSE_ENV_FILES ?? ''}`;
    if (key === from) return;
    from = key;
    // The site's environment as it stands, but its Compose files those of its own, read apart.
    const plain = {};
    for (const name of Object.keys(current)) if (name !== 'COMPOSE_FILE') plain[name] = current[name];
    if (files.length > 0) plain.COMPOSE_FILE = files.join(':');
    const config = spawnSync('docker', siteCompose(directory, ['--profile', '*', 'config', '--format', 'json']), { cwd: directory, env: plain, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
    if (config.status !== 0) {
      // A site whose services cannot be read starts without the recorder, and its run's reach is
      // incomplete.
      writeFileSync(file, JSON.stringify({ services: {} }));
      markIn(reach, `the services of ${directory} could not be read: ${String(config.stderr).trim().split('\n').at(-1)}`, 'u');
      return;
    }
    const composed = JSON.parse(config.stdout);
    for (const line of givenOf(composed)) markIn(reach, line.slice(2), line[0]);
    const { services, kept: inside, untouched } = reachOverride(composed, { folder: reach });
    const keeping = new Set(inside.map(({ service }) => service));
    for (const name of Object.keys(services)) if (!keeping.has(name)) mkdirSync(join(reach, name), { recursive: true });
    writeFileSync(file, JSON.stringify({ services }));
    kept.keep(inside);
    for (const name of untouched) markIn(reach, `the container ${name} runs the core as the product makes it, with no record`);
  };
  namingReach(env, { directory, file, made: make });
  // Made once now, from the files as they stand.
  void env.COMPOSE_FILE;
  return env;
}
