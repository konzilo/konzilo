// What a test's site is made under and how long each step of its start took (ADR 0104), as pure
// functions of what Docker and the builder's files say, which acceptance/lib/site.js reads.

import { fileURLToPath } from 'node:url';

// The profiles a site of the suite runs under: `ceilings`, the product's own Compose files as it
// ships them, and `free`, the same with the harness's override after them, which lifts each
// service's ceiling on processors and nothing else.
export const PROFILES = ['ceilings', 'free'];

// The harness's own override for the profile `free`.
export const FREE = fileURLToPath(new URL('./profile-free.yaml', import.meta.url));

// `profile`, where it is one of PROFILES.
export function profileNamed(profile) {
  if (!PROFILES.includes(profile)) throw new Error(`no profile ${JSON.stringify(profile)}: a site runs under ${PROFILES.join(' or ')}`);
  return profile;
}

// The Compose files the env files a site's commands read name, `texts` in Compose's order, as
// their last `COMPOSE_FILE` says, or null for none.
export function composeFileIn(texts) {
  let named = null;
  for (const text of texts) {
    for (const line of text.split('\n')) {
      const found = /^\s*COMPOSE_FILE\s*=\s*(.*?)\s*$/.exec(line);
      if (found) named = found[1].replace(/^(["'])(.*)\1$/, '$2');
    }
  }
  return named || null;
}

// The Compose files a site under `profile` runs, in its folder `directory`, as the shell's
// `COMPOSE_FILE` names them: the files a test named there itself, `given`, else none, which
// leaves Compose to the site's own and its env files', for `ceilings`; for `free`, those, else the
// files its env files name, `named`, else the site's `compose.yaml`, with the override after
// them, once, since the shell's go before the env files'.
export function composeFilesOf(profile, { directory, given, named } = {}) {
  if (profileNamed(profile) === 'ceilings') return given || null;
  const files = (given || named || `${directory}/compose.yaml`).split(':').filter(Boolean);
  return [...files.filter((file) => file !== FREE), FREE].join(':');
}

// Sets the Compose files of a site under `profile` in its environment, `env`, so that every
// command given it runs them, and gives what sets them again before each of the site's own
// commands: after the files a test names in the shell's `COMPOSE_FILE`, else those the env files
// Compose reads name, `COMPOSE_ENV_FILES` or the site's `.env`, each read by `read(file)`.
export function profiling(env, { profile, directory, read }) {
  let given;
  let ours = null;
  const again = () => {
    if (env.COMPOSE_FILE !== ours) given = env.COMPOSE_FILE;
    const named = profile === 'free' ? composeFileIn((env.COMPOSE_ENV_FILES ? env.COMPOSE_ENV_FILES.split(',') : ['.env']).map((file) => read(file.trim()))) : null;
    ours = composeFilesOf(profile, { directory, given, named });
    if (ours) env.COMPOSE_FILE = ours;
    else delete env.COMPOSE_FILE;
  };
  again();
  return again;
}

const at = (moment) => {
  const ms = Date.parse(moment ?? '');
  // Docker gives a container that never ran or never ended the year one.
  return Number.isNaN(ms) || ms <= 0 ? null : ms;
};

const step = (name, from, to) => (from !== null && to !== null && to >= from ? { step: name, ms: to - from, from, to } : null);

// The steps within one `up --wait` of a site, from what `docker inspect` says of its project's
// containers, `containers`, and when the builder's install of the site's code and its first build
// ended, `installed` and `built`, as their files' times give them, in milliseconds: each step it can
// tell, as { step, ms, from, to }, in the order they ran.
//
//   forgejo      Forgejo's database and its administrator made, and Forgejo up until it answers,
//                which the web server waits for
//   seed         the seed's run
//   search       Typesense up until it answers, which the builder waits for
//   install      the builder's copy of the site's code and its install, where it installed anew
//   first build  the builder's first build, until the file its health check waits for is there
//
// A step whose container never ran, or whose ends cannot be told, is left out; an install that
// found nothing changed since the last ended no later than the builder started, and is left out
// too, its time counted in the first build's.
export function stepsOfStart({ containers = [], installed = null, built = null }) {
  const of = (service) => containers.find((one) => one?.Config?.Labels?.['com.docker.compose.service'] === service)?.State ?? null;
  const started = (service) => at(of(service)?.StartedAt);
  const finished = (service) => (of(service)?.ExitCode === 0 ? at(of(service)?.FinishedAt) : null);
  const builder = started('builder');
  const fresh = installed !== null && builder !== null && installed > builder ? installed : null;
  return [
    step('forgejo', started('forgejo-init') ?? started('forgejo'), started('web')),
    step('seed', started('seed'), finished('seed')),
    step('search', finished('seed'), builder),
    step('install', builder, fresh),
    step('first build', fresh ?? builder, built),
  ].filter(Boolean);
}

// What the builder's files say, as a script its container's Node runs: when its install of the
// site's code last ended (compose/builder/prepare-site.sh) and when its first build since its
// start did (bin/konzilo-builder.js), each in milliseconds, or null where the file is not there.
export const BUILDER_FILES = "const fs = require('node:fs'); const at = (path) => { try { return fs.statSync(path).mtimeMs; } catch { return null; } }; process.stdout.write(JSON.stringify({ installed: at('/work/site/node_modules/.konzilo-installed-from'), built: at('/tmp/built') }));";
