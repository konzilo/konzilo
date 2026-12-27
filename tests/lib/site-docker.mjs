// A stand-in for Docker on a server that holds one site, acme, run as `docker` by Konzilo's own
// command: it keeps the site in the folder STAND_IN names, so that commands run one after another
// meet what the one before left. It holds in `volumes` each volume as a folder, in
// `containers.json` the containers as `docker compose ps` lists them, each with when it was started,
// and reads from `script.json` { schemas, broken, hangs, clock }: `schemas` how far forward each
// release's service moves its data, which a release that reads less far refuses, so that its web
// server, which waits for the rest, is made and not started; `broken` the releases whose editors
// never come up; `hangs` the command, `up` of such a release or `down`, that waits on, as the command
// it was run by is stopped; an update's trial finds the site none the worse, and that a release
// which reads further moves the service's data; and `clock` how far the server's clock has been set, in ms. The release a
// command is of is the one whose Compose files it is given, and as Compose does, `up` keeps a
// container of that release's image, and makes any other anew.

import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import { DatabaseSync } from 'node:sqlite';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

import { extractTar, folderTar } from '../../src/archive/files.js';
import { noteCollection } from '../../src/backup/beyond.js';
import { dataVersions } from '../../src/update/data-versions.js';

const at = process.env.STAND_IN;
const held = (name) => JSON.parse(readFileSync(join(at, name), 'utf8'));
const volumes = join(at, 'volumes');
const service = join(volumes, 'acme_service-data/service.sqlite');
const { schemas, broken, hangs = null, clock = 0 } = held('script.json');
const version = basename(dirname(process.env.KONZILO_CORE ?? ''));

let args = process.argv.slice(2);
const compose = args[0] === 'compose';
if (compose) {
  args = args.slice(1);
  while (['--project-directory', '--progress'].includes(args[0])) args = args.slice(2);
}
const [command, ...rest] = args;
const has = (word) => args.includes(word);
const keep = (containers) => writeFileSync(join(at, 'containers.json'), JSON.stringify(containers));
const image = `konzilo-web:${version}`;
const fail = (said) => {
  process.stderr.write(`${said}\n`);
  process.exit(1);
};

// Waits on, saying that it does, until the command that ran this one is stopped.
async function hang() {
  writeFileSync(join(at, 'hanging'), '');
  await new Promise(() => setInterval(() => {}, 1000));
}

const NEVER = '0001-01-01T00:00:00Z';
const now = () => new Date(Date.now() + clock).toISOString();
const started = (one) => ({ ...one, State: one.Service === 'seed' ? 'exited' : 'running', Health: one.Service === 'seed' ? '' : 'healthy', StartedAt: now() });

const CONFIG = {
  name: 'acme',
  services: {
    builder: { image, environment: {}, restart: 'no', healthcheck: {} },
    editors: { image, restart: 'unless-stopped', healthcheck: {} },
    forgejo: { image: 'forgejo:17.0.3', restart: 'unless-stopped', healthcheck: {} },
    seed: { image, environment: { KONZILO_SITE: 'acme' } },
    web: { image, restart: 'unless-stopped', healthcheck: {} },
  },
  volumes: { 'backup-control': {}, 'build-control': {}, 'site-work': {}, 'trial-work': {}, state: {}, 'forgejo-data': {}, 'service-data': {}, 'site-public': {}, 'caddy-data': {} },
  secrets: { 'instance-password': { file: join(at, 'password') } },
};

// With `--beyond` it is told first what the archive before holds, of which it takes nothing.
async function parts() {
  const lines = createInterface({ input: process.stdin })[Symbol.asyncIterator]();
  if (has('--beyond')) await lines.next();
  const into = mkdtempSync(join(tmpdir(), `konzilo-stand-in-parts-${process.pid}-`));
  try {
    for (const name of ['forgejo', 'service', 'state']) mkdirSync(join(into, name));
    spawnSync('git', ['-C', process.env.KONZILO_SITE_DIR, 'bundle', 'create', '--quiet', join(into, 'site.bundle'), '--all'], { stdio: 'ignore' });
    copyFileSync(join(volumes, 'acme_forgejo-data/data/gitea.db'), join(into, 'forgejo/forgejo.db'));
    copyFileSync(service, join(into, 'service/service.sqlite'));
    copyFileSync(join(volumes, 'acme_state/instance-token'), join(into, 'state/instance-token'));
    if (has('--release')) {
      mkdirSync(join(into, 'release/pages'), { recursive: true });
      writeFileSync(join(into, 'release/pages/index.html'), '<!doctype html>');
    }
    process.stderr.write('konzilo-backup: held\n');
    await lines.next();
    process.stdin.destroy();
    if (has('--beyond')) await noteCollection(into, { kept: [], madeOf: {} });
    await pipeline(Readable.from(folderTar(into)), process.stdout);
  } finally {
    rmSync(into, { recursive: true, force: true });
  }
}

async function up() {
  const reads = schemas[version];
  const database = new DatabaseSync(service);
  const { user_version: data } = database.prepare('PRAGMA user_version').get();
  if (data <= reads) database.exec(`PRAGMA user_version = ${reads}`);
  database.close();
  const reading = data <= reads;
  const well = reading && !broken.includes(version);
  const CreatedAt = `${now().replace('T', ' ').slice(0, 19)} +0000 UTC`;
  mkdirSync(join(volumes, 'acme_caddy-data'), { recursive: true });
  const before = held('containers.json');
  keep(Object.entries(CONFIG.services).map(([Service, { image: Image }]) => {
    const kept = before.find((one) => one.Service === Service && one.Image === Image);
    if (kept?.State === 'running') return kept;
    const made = kept ?? { ID: randomUUID().slice(0, 12), Service, Image, CreatedAt, ExitCode: 0, State: 'created', Health: '', StartedAt: NEVER };
    if (Service === 'web' && !reading) return made;
    return { ...started(made), ...(Service === 'editors' && !well ? { Health: 'unhealthy' } : {}) };
  }));
  if (!well && hangs === 'up') await hang();
  if (!well) fail(data > reads ? `the service's data is at ${data}, and Konzilo ${version} reads ${reads}` : 'container acme-editors-1 is unhealthy');
}

// An update's trial, by its program's command: what the real one answers of a site that is none the
// worse for the release.
const TRIAL = {
  room: () => ({ refused: null }),
  build: () => ({ result: { refused: null, what: null, worse: [], proven: { source: 'a', reason: null, posts: {} }, made: null, times: {} } }),
  lost: () => [],
  copy: () => ({ service: schemas[version] > dataVersions({ forgejo: join(volumes, 'acme_forgejo-data'), service: join(volumes, 'acme_service-data') }).service, failed: null }),
  versions: () => ({ live: dataVersions({ forgejo: join(volumes, 'acme_forgejo-data'), service: join(volumes, 'acme_service-data') }), copy: { forgejo: null, service: schemas[version] } }),
};
const trialOf = args.findIndex((one) => /^\/konzilo\/bin\/konzilo-trial(-data)?\.js$/.test(one));

if (compose) {
  if (command === 'config') process.stdout.write(has('--environment') ? readFileSync(join(process.env.KONZILO_SITE_DIR, 'server.env')) : JSON.stringify(CONFIG));
  else if (command === 'ps') process.stdout.write(held('containers.json').map((one) => `${JSON.stringify(one)}\n`).join(''));
  else if (command === 'up') await up();
  else if (command === 'start') keep(held('containers.json').map((one) => (one.State === 'running' ? one : started(one))));
  else if (command === 'stop') keep(held('containers.json').map((one) => ({ ...one, State: 'exited', Health: '' })));
  else if (command === 'down' || command === 'rm') {
    if (hangs === 'down') await hang();
    keep([]);
    if (command === 'down' && has('--volumes')) for (const name of readdirSync(volumes)) rmSync(join(volumes, name), { recursive: true });
  } else if (command === 'run' && has('/konzilo/bin/konzilo-data-versions.js')) process.stdout.write(`${JSON.stringify(dataVersions({ forgejo: join(volumes, 'acme_forgejo-data'), service: join(volumes, 'acme_service-data') }))}\n`);
  else if (command === 'run' && has('parts')) await parts();
  else if (command === 'run' && trialOf >= 0) {
    const asked = args[trialOf + 1];
    process.stdout.write(`${asked === 'build' ? `${JSON.stringify({ copied: true })}\n` : ''}${JSON.stringify(TRIAL[asked]())}\n`);
  }
  else if (!['pull', 'logs'].includes(command)) fail(`the stand-in knows no docker compose ${args.join(' ')}`);
} else if (command === 'inspect') {
  const one = held('containers.json').find(({ ID }) => ID === args.at(-1)) ?? fail(`no such container: ${args.at(-1)}`);
  process.stdout.write(`${one.StartedAt}\n`);
} else if (command === 'volume') {
  const [what] = rest;
  const name = rest.at(-1);
  if (what === 'ls') process.stdout.write(readdirSync(volumes).map((one) => `${one}\n`).join(''));
  else if (what === 'create') mkdirSync(join(volumes, name));
  else rmSync(join(volumes, name), { recursive: true });
} else if ((command === 'ps' && has('--filter')) || command === 'network' || command === 'image') process.stdout.write('');
else if (command === 'run' && trialOf >= 0 && args[trialOf + 1] === 'claim') {
  // The update's claim on the builds, which nothing holds, for as long as the command that asked for it
  // runs.
  process.stdout.write(`${JSON.stringify({ taken: true })}\n`);
  for await (const _ of process.stdin);
} else if (command === 'run' && trialOf >= 0) {
  // The hold of the saves, for as long as the command that asked for it runs, unbroken each time it
  // asks.
  process.stdout.write('held\n');
  for await (const _ of createInterface({ input: process.stdin })) process.stdout.write('whole\n');
} else if (command === 'run' && has('verify-attestation')) process.stdout.write(readFileSync(join(at, 'attested')));
else if (command === 'run' && has('verify')) process.stdout.write('');
else if (command === 'run' && has('-i')) {
  // What a container is handed as a tar, into the volume it mounts.
  const volume = join(volumes, args[args.indexOf('--volume') + 1].split(':')[0]);
  if (!existsSync(volume)) mkdirSync(volume);
  await extractTar(process.stdin, volume);
} else fail(`the stand-in knows no docker ${args.join(' ')}`);
