// A stand-in for Docker on a server that holds one site, acme, run as `docker` by Konzilo's own
// command: it keeps the site in the folder STAND_IN names, so that commands run one after another
// meet what the one before left. It holds in `volumes` each volume as a folder, in
// `containers.json` the containers as `docker compose ps` lists them, and reads from `script.json`
// { schemas, broken, hangs }: `schemas` how far forward each release's service moves its data,
// which a release that reads less far refuses; `broken` the releases whose editors never come up;
// and `hangs` whether the start of one waits on, as the command it was run by is stopped. The
// release a command is of is the one whose Compose files it is given.

import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

import { extractTar, folderTar } from '../../src/archive/files.js';
import { dataVersions } from '../../src/update/data-versions.js';

const at = process.env.STAND_IN;
const held = (name) => JSON.parse(readFileSync(join(at, name), 'utf8'));
const volumes = join(at, 'volumes');
const service = join(volumes, 'acme_service-data/service.sqlite');
const { schemas, broken, hangs } = held('script.json');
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

const CONFIG = {
  name: 'acme',
  services: {
    builder: { image, environment: {}, restart: 'no', healthcheck: {} },
    editors: { image, restart: 'unless-stopped', healthcheck: {} },
    forgejo: { image: 'forgejo:17.0.3', restart: 'unless-stopped', healthcheck: {} },
    seed: { image, environment: { KONZILO_SITE: 'acme' } },
  },
  volumes: { state: {}, 'forgejo-data': {}, 'service-data': {}, 'site-public': {} },
  secrets: { 'instance-password': { file: join(at, 'password') } },
};

async function parts() {
  const into = mkdtempSync(join(tmpdir(), 'konzilo-stand-in-parts-'));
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
    await new Promise((go) => process.stdin.once('data', go));
    process.stdin.destroy();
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
  const well = data <= reads && !broken.includes(version);
  const CreatedAt = `${new Date().toISOString().replace('T', ' ').slice(0, 19)} +0000 UTC`;
  keep(Object.entries(CONFIG.services).map(([Service, { image: Image }]) => ({
    Service, Image, CreatedAt, ExitCode: 0,
    State: Service === 'seed' ? 'exited' : 'running',
    Health: Service === 'seed' ? '' : Service === 'editors' && !well ? 'unhealthy' : 'healthy',
  })));
  if (!well && hangs) {
    writeFileSync(join(at, 'hanging'), '');
    await new Promise(() => setInterval(() => {}, 1000));
  }
  if (!well) fail(data > reads ? `the service's data is at ${data}, and Konzilo ${version} reads ${reads}` : 'container acme-editors-1 is unhealthy');
}

if (compose) {
  if (command === 'config') process.stdout.write(has('--environment') ? readFileSync(join(process.env.KONZILO_SITE_DIR, 'server.env')) : JSON.stringify(CONFIG));
  else if (command === 'ps') process.stdout.write(held('containers.json').map((one) => `${JSON.stringify(one)}\n`).join(''));
  else if (command === 'up') await up();
  else if (command === 'stop') keep(held('containers.json').map((one) => ({ ...one, State: 'exited', Health: '' })));
  else if (command === 'down' || command === 'rm') {
    keep([]);
    if (command === 'down' && has('--volumes')) for (const name of readdirSync(volumes)) rmSync(join(volumes, name), { recursive: true });
  } else if (command === 'run' && has('/konzilo/bin/konzilo-data-versions.js')) process.stdout.write(`${JSON.stringify(dataVersions({ forgejo: join(volumes, 'acme_forgejo-data'), service: join(volumes, 'acme_service-data') }))}\n`);
  else if (command === 'run' && has('parts')) await parts();
  else if (!['pull', 'logs'].includes(command)) fail(`the stand-in knows no docker compose ${args.join(' ')}`);
} else if (command === 'volume') {
  const [what] = rest;
  const name = rest.at(-1);
  if (what === 'ls') process.stdout.write(readdirSync(volumes).map((one) => `${one}\n`).join(''));
  else if (what === 'create') mkdirSync(join(volumes, name));
  else rmSync(join(volumes, name), { recursive: true });
} else if (command === 'run' && has('verify-attestation')) process.stdout.write(readFileSync(join(at, 'attested')));
else if (command === 'run' && has('verify')) process.stdout.write('');
else if (command === 'run' && has('-i')) {
  // What a container is handed as a tar, into the volume it mounts.
  const volume = join(volumes, args[args.indexOf('--volume') + 1].split(':')[0]);
  if (!existsSync(volume)) mkdirSync(volume);
  await extractTar(process.stdin, volume);
} else fail(`the stand-in knows no docker ${args.join(' ')}`);
