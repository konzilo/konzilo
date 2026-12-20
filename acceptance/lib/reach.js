// Where the gate has an acceptance file's run record what it reaches of the core (KONZILO_REACH,
// scripts/reach-recorder.js, ADR 0103), a site's containers record it too: every service of an
// image the core builds, and every service that runs one of those images, loads the recorder
// first, read-only, and writes in a folder of its own, by a Compose file of the harness's own in the
// site's folder, which COMPOSE_FILE names after the site's own files, whichever the site has as each
// command runs, made again whenever those change. The container that runs a site's own modules is
// left as the product makes it, and the run's reach says it is incomplete. Where the run records
// nothing, a site is as it was.

import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { hostname } from 'node:os';
import { isAbsolute, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { siteCompose } from '../../src/site-compose.js';
import { composeFileIn, composeFilesFound, envFilesOf } from './start-steps.js';

const core = fileURLToPath(new URL('../../', import.meta.url)).replace(/\/$/, '');
const RECORDER = '/konzilo-reach/reach-recorder.mjs';
const OUT = '/konzilo-reach/out';

// The services left as the product makes them: `sources` runs a site's own modules, and a test
// holds its container to its mounts and to no way to the site's other containers, which a folder
// of the harness's would change.
const UNTOUCHED = new Set(['sources']);

// The Compose file that has each service of `config`, as `docker compose config` gives it, whose
// image the core at `root` builds, or that runs such an image, record its reach in a folder of its
// own in `folder`: { services, untouched }, `untouched` those of them left as they are.
export function reachOverride(config, { root = core, folder }) {
  const all = Object.entries(config?.services ?? {});
  const images = new Set(all.filter(([, service]) => service.build?.context === root && service.image).map(([, service]) => service.image));
  const services = {};
  const untouched = [];
  for (const [name, service] of all) {
    if (service.build?.context !== root && !images.has(service.image)) continue;
    if (UNTOUCHED.has(name)) {
      untouched.push(name);
      continue;
    }
    // A service that holds the core at its own path loads the recorder from there.
    const holds = (service.volumes ?? []).some((one) => one?.type === 'bind' && one.source === root && one.target === root);
    services[name] = {
      environment: {
        NODE_OPTIONS: [service.environment?.NODE_OPTIONS, `--import=file://${holds ? join(root, 'scripts/reach-recorder.js') : RECORDER}`].filter(Boolean).join(' '),
        KONZILO_REACH: OUT,
        KONZILO_REACH_ROOTS: `/konzilo:${root}`,
      },
      volumes: [...(holds ? [] : [`${join(root, 'scripts/reach-recorder.js')}:${RECORDER}:ro`]), `${join(folder, name)}:${OUT}`],
    };
  }
  return { services, untouched: untouched.sort() };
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
// place, however and whenever a test or the harness sets them, so that a site started under any
// profile or with files of its own still records. `made(files, envFiles)` is told the files the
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

// A line of the run's reach from the harness itself, in the folder `reach`: what makes it
// incomplete.
const incomplete = (reach, why) => writeFileSync(join(reach, `${hostname()}-harness-${process.pid}-${process.hrtime.bigint().toString(36)}.reach`), `# ["acceptance/lib/reach.js"]\nu ${why}\n`);

// Has `env`, the environment every Compose command of the site in `directory` runs in, name the
// reach's own Compose file, written in `folder`, the site's, made from the site's services as
// Compose reads them, and made again when the files it reads them from change, as an overlay a
// test names later adds services. Gives `env`.
export function withReach({ env, directory, folder }) {
  const reach = process.env.KONZILO_REACH;
  if (!reach) return env;
  const file = join(folder, 'konzilo-reach.json');
  mkdirSync(reach, { recursive: true });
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
      incomplete(reach, `the services of ${directory} could not be read: ${String(config.stderr).trim().split('\n').at(-1)}`);
      return;
    }
    const { services, untouched } = reachOverride(JSON.parse(config.stdout), { folder: reach });
    for (const name of Object.keys(services)) mkdirSync(join(reach, name), { recursive: true });
    writeFileSync(file, JSON.stringify({ services }));
    for (const name of untouched) incomplete(reach, `the container ${name} runs the core as the product makes it, with no record`);
  };
  namingReach(env, { directory, file, made: make });
  // Made once now, from the files as they stand.
  void env.COMPOSE_FILE;
  return env;
}
