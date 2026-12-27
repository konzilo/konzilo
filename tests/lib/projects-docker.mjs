// A stand-in for Docker on a machine that holds several Compose projects, run as `docker` by Konzilo's
// own code: it keeps them in the folder STAND_IN names, so that commands run one after another meet
// what the one before left. It holds in `volumes` each volume as a folder, by its name in Docker, and
// in `docker.json` { containers, networks }: each container { project, service, folder, running,
// oneoff }, `folder` the project's folder it was made from, `oneoff` whether `compose run` made it, and each network's name. As Compose does, it finds a
// command's project by the folder it is run in: the settings of the environment, before those of the
// files COMPOSE_ENV_FILES names there, a later one before an earlier. `backups.json` is a backup
// destination, { snapshots: [{ id, time, site, file }], purges: { <site>: [purge] } }, which
// the backup's program answers from by the site its container is told it is of. A command that holds
// the words in `fails` fails, and `log` has every command, a line each: { project, args,
// files }, `files` the Compose files it is given. `meanwhile`,
// { words, command, args, options }, is what runs beside the first command that holds the words, to its
// end before that one is answered.

import { spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseEnv } from 'node:util';

import { purgeControl } from '../../src/purge/control.js';

const at = process.env.STAND_IN;
const VOLUMES = ['forgejo-data', 'service-data', 'state', 'site-public', 'purge-control', 'purges-made', 'caddy-data'];
const HOSTS = { KONZILO_SITE_ORIGIN: 'https://example.org', KONZILO_ADMIN_ORIGIN: 'https://cms.example.org', KONZILO_FORGEJO_ORIGIN: 'https://git.cms.example.org', KONZILO_PREVIEW_ORIGIN: 'https://preview.cms.example.org' };

let args = process.argv.slice(2);
const isCompose = args[0] === 'compose';
let directory = process.cwd();
let named;
if (isCompose) {
  args = args.slice(1);
  while (['--project-directory', '--project-name', '--progress'].includes(args[0])) {
    if (args[0] === '--project-directory') directory = args[1];
    if (args[0] === '--project-name') named = args[1];
    args = args.slice(2);
  }
}

// The project, as Compose resolves it.
const settings = {};
for (const file of (process.env.COMPOSE_ENV_FILES ?? '.env').split(',')) {
  if (existsSync(resolve(file))) Object.assign(settings, parseEnv(readFileSync(resolve(file), 'utf8')));
}
const set = (name) => process.env[name] || settings[name];
const site = set('KONZILO_SITE');
const project = named ?? (set('COMPOSE_PROJECT_NAME') || site);

const held = JSON.parse(readFileSync(join(at, 'docker.json'), 'utf8'));
const keep = () => writeFileSync(join(at, 'docker.json'), JSON.stringify(held));
const folderOf = (volume) => join(at, 'volumes', volume);
const make = (volume) => mkdirSync(folderOf(volume), { recursive: true });
const say = (text) => process.stdout.write(text);
const fail = (said, status = 1) => {
  process.stderr.write(`${said}\n`);
  process.exit(status);
};
// The values of the option `name`, among those before what a container is to run.
const given = (name) => args.flatMap((one, index) => (one === name ? [args[index + 1]] : []));

appendFileSync(join(at, 'log'), `${JSON.stringify({ project: isCompose ? project : null, args, files: isCompose ? (process.env.COMPOSE_FILE ?? '').split(':') : [] })}\n`);
if (existsSync(join(at, 'fails')) && args.join(' ').includes(readFileSync(join(at, 'fails'), 'utf8'))) {
  // Read, as Docker reads what it is handed.
  if (args.includes('-i')) readFileSync(0);
  fail('no space left on device');
}

if (existsSync(join(at, 'meanwhile'))) {
  const { words, command: beside, args: given_, options } = JSON.parse(readFileSync(join(at, 'meanwhile'), 'utf8'));
  if (args.join(' ').includes(words)) {
    rmSync(join(at, 'meanwhile'));
    const { status, stderr } = spawnSync(beside, given_, { ...options, encoding: 'utf8' });
    if (status !== 0) fail(`what runs beside failed: ${stderr}`);
    Object.assign(held, JSON.parse(readFileSync(join(at, 'docker.json'), 'utf8')));
  }
}

const ofProject = (one) => one.project === project;
const [command, ...rest] = args;

// Fills the volume a throwaway container mounts with the tar it is handed, as the import's steps do, or
// has it keep the purge that is asked for alone, by the step's own code.
function throwaway() {
  const [volume] = given('--volume').map((one) => one.split(':')[0]);
  make(volume);
  if (args.includes('asked-purge')) return say(`${JSON.stringify(purgeControl(folderOf(volume)).keepAsked())}\n`);
  if (!args.includes('-i')) return undefined;
  const { status, stderr } = spawnSync('tar', ['-x', '-f', '-', '-C', folderOf(volume)], { input: readFileSync(0), encoding: 'utf8' });
  if (status !== 0) fail(stderr);
  return undefined;
}

function serviceRun() {
  for (const name of VOLUMES) make(`${project}_${name}`);
  held.networks = [...new Set([...held.networks, `${project}_default`])];
  keep();
  const at_ = rest.findIndex((one) => one.startsWith('/konzilo/bin/'));
  const [program, asked, ...more] = rest.slice(at_);
  const itsSite = given('--env').map((one) => one.split('=')).find(([name]) => name === 'KONZILO_SITE')?.[1] ?? site;
  const { snapshots, purges } = JSON.parse(readFileSync(join(at, 'backups.json'), 'utf8'));
  if (program.endsWith('konzilo-purge.js')) {
    const record = JSON.parse(readFileSync(0, 'utf8'));
    writeFileSync(join(at, 'purged.json'), JSON.stringify({ project, ids: record.purges.map(({ id }) => id) }));
    say(`${JSON.stringify({ made: record.purges, found: [] })}\n`);
  } else if (asked === 'snapshots') {
    const listed = snapshots.filter((one) => more.includes('--every-site') || one.site === itsSite);
    say(JSON.stringify({ destination: 'sftp:backup@example.net:/site', snapshots: listed.map(({ id, time, site: of }) => ({ id, short: id.slice(0, 8), time, site: of })) }));
  } else if (asked === 'purges') {
    say(JSON.stringify({ purges: purges[itsSite] ?? [] }));
  } else if (asked === 'unsent') {
    const file = join(folderOf(`${project}_purges-made`), 'unsent.json');
    say(JSON.stringify({ purges: existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : [] }));
  } else if (asked === 'dump') {
    const snapshot = snapshots.find(({ id }) => id === more[1]);
    // The archive is in its snapshot under its site's name.
    if (snapshot.site !== itsSite) fail(`Fatal: cannot dump file: path "/${itsSite}.konzilo" not found in snapshot`);
    process.stdout.write(readFileSync(snapshot.file));
  } else {
    fail(`the stand-in knows no ${program} ${asked}`);
  }
}

const COMPOSE = {
  config() {
    say(JSON.stringify({
      name: project,
      services: {
        builder: { image: 'konzilo-builder', environment: HOSTS },
        forgejo: { image: 'forgejo:17.0.3' },
        seed: { image: 'konzilo-builder', environment: { KONZILO_SITE: site } },
      },
      volumes: Object.fromEntries(VOLUMES.map((name) => [name, { name: `${project}_${name}` }])),
      secrets: { 'instance-password': { file: join(at, 'password') } },
    }));
  },
  ps() {
    for (const { service } of held.containers.filter((one) => ofProject(one) && one.running)) say(`${service}\n`);
  },
  up() {
    const services = rest.filter((one) => !one.startsWith('-'));
    for (const service of services.length > 0 ? services : ['forgejo', 'purge', 'web']) {
      held.containers = [...held.containers.filter((one) => !ofProject(one) || one.service !== service), { project, service, folder: directory, running: true }];
    }
    for (const name of VOLUMES) make(`${project}_${name}`);
    held.networks = [...new Set([...held.networks, `${project}_default`])];
    keep();
  },
  start() {
    for (const one of held.containers) if (ofProject(one) && rest.includes(one.service)) one.running = true;
    keep();
  },
  stop() {
    for (const one of held.containers) if (ofProject(one) && (rest.length === 0 || rest.includes(one.service))) one.running = false;
    keep();
  },
  rm() {
    held.containers = held.containers.filter((one) => !ofProject(one));
    keep();
  },
  down() {
    held.containers = held.containers.filter((one) => !ofProject(one));
    held.networks = held.networks.filter((one) => !one.startsWith(`${project}_`));
    keep();
    if (rest.includes('--volumes')) for (const name of VOLUMES) rmSync(folderOf(`${project}_${name}`), { recursive: true, force: true });
  },
  run: serviceRun,
};

const DOCKER = {
  volume() {
    const name = rest.at(-1);
    if (rest[0] === 'ls') say(readdirSync(join(at, 'volumes')).map((one) => `${one}\n`).join(''));
    else if (rest[0] === 'create') make(name);
    else if (!existsSync(folderOf(name))) fail(`Error response from daemon: get ${name}: no such volume`);
    else if (held.containers.some((one) => name.startsWith(`${one.project}_`))) fail(`Error response from daemon: remove ${name}: volume is in use`);
    else rmSync(folderOf(name), { recursive: true });
  },
  // The folders the containers of a project were made from.
  ps() {
    const asked = Object.fromEntries(given('--filter').map((one) => one.split('=').slice(-2)));
    const oneoff = asked['com.docker.compose.oneoff'];
    for (const one of held.containers.filter(({ project: of, oneoff: once = false }) => of === asked['com.docker.compose.project'] && (oneoff === undefined || once === (oneoff === 'True')))) say(`${one.folder}\n`);
  },
  run: throwaway,
};

const does = (isCompose ? COMPOSE : DOCKER)[command];
if (!does) fail(`the stand-in knows no docker ${isCompose ? 'compose ' : ''}${args.join(' ')}`);
does();
