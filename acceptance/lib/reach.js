// Where the gate has an acceptance file's run record what it reaches of the core (KONZILO_REACH,
// scripts/reach-recorder.js, ADR 0103), a site's containers record it too: every service of an
// image the core builds loads the recorder first, mounted read-only beside the folder it writes in,
// by a Compose file of the harness's own in the site's folder, which COMPOSE_FILE names after the
// site's own files, whichever the site has as each command runs. Where the run records nothing,
// a site is as it was.

import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const core = fileURLToPath(new URL('../../', import.meta.url)).replace(/\/$/, '');
const RECORDER = '/konzilo-reach/reach-recorder.mjs';
const OUT = '/konzilo-reach/out';
const BASE = ['compose.yaml', 'compose.yml', 'docker-compose.yaml', 'docker-compose.yml'];
const OVERRIDE = ['compose.override.yaml', 'compose.override.yml'];

// The Compose file that has each service of `config`, as `docker compose config` gives it, whose
// image the core at `root` builds, record its reach in `folder`.
export function reachOverride(config, { root = core, folder }) {
  const services = {};
  for (const [name, service] of Object.entries(config?.services ?? {})) {
    if (service.build?.context !== root) continue;
    services[name] = {
      environment: {
        NODE_OPTIONS: [service.environment?.NODE_OPTIONS, `--import=file://${RECORDER}`].filter(Boolean).join(' '),
        KONZILO_REACH: OUT,
        KONZILO_REACH_ROOTS: `/konzilo:${root}`,
      },
      volumes: [`${join(root, 'scripts/reach-recorder.js')}:${RECORDER}:ro`, `${folder}:${OUT}`],
    };
  }
  return { services };
}

// The COMPOSE_FILE the env files `names` give, COMPOSE_ENV_FILES's list, else the folder's `.env`,
// in `directory`, the last word of the last file winning, as Compose reads them; null for none.
const fromEnvFiles = (directory, names) => {
  let value = null;
  for (const name of (names || '.env').split(',').map((one) => one.trim()).filter(Boolean)) {
    let text;
    try {
      text = readFileSync(isAbsolute(name) ? name : join(directory, name), 'utf8');
    } catch {
      continue;
    }
    for (const line of text.split('\n')) {
      const said = /^\s*(?:export\s+)?COMPOSE_FILE\s*=\s*(.*?)\s*$/.exec(line);
      if (said) value = said[1].replace(/^(['"])(.*)\1$/, '$2');
    }
  }
  return value || null;
};

// The Compose files a command in `directory` takes, as Compose finds them by itself: `given`, the
// shell's own, else those the env files name, else the site's own file and its override, where it
// has one.
const filesOf = (directory, given, envFiles) => {
  if (given) return given.split(':');
  const named = fromEnvFiles(directory, envFiles);
  if (named) return named.split(':');
  const base = BASE.find((name) => existsSync(join(directory, name)));
  const override = OVERRIDE.find((name) => existsSync(join(directory, name)));
  return [base, override].filter(Boolean);
};

// Has `env`'s COMPOSE_FILE name the reach's Compose file, `file`, last, after the files Compose
// finds by itself in `directory`, those an env file names among them, or after those set in its
// place, however and whenever a test or the harness sets them, so that a site started under any profile or with files of its own still
// records. Gives `env`.
export function namingReach(env, { directory, file }) {
  let given = env.COMPOSE_FILE;
  Object.defineProperty(env, 'COMPOSE_FILE', {
    enumerable: true,
    configurable: true,
    get: () => [...filesOf(directory, given, env.COMPOSE_ENV_FILES).filter((one) => one !== file), file].join(':'),
    set: (value) => {
      given = value;
    },
  });
  return env;
}

// Has `env`, the environment every Compose command of the site in `directory` runs in, name the
// reach's own Compose file, written in `folder`, the site's. Gives `env`.
export function withReach({ env, directory, folder }) {
  const reach = process.env.KONZILO_REACH;
  if (!reach) return env;
  const config = spawnSync('docker', ['compose', '--profile', '*', 'config', '--format', 'json'], { cwd: directory, env, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
  // A site whose services cannot be read starts without it, and its run's reach is incomplete.
  if (config.status !== 0) return env;
  const file = join(folder, 'konzilo-reach.json');
  mkdirSync(reach, { recursive: true });
  writeFileSync(file, JSON.stringify(reachOverride(JSON.parse(config.stdout), { folder: reach })));
  return namingReach(env, { directory, file });
}
