// What an archive holds stays out of the log of the container it comes out of (ADR 0006, ADR 0099):
// Docker writes a container's standard output into its log beside whoever reads it, on a server into
// the system's journal, and an archive holds every secret of the site. So each container of its own
// the command runs the backup's program in, for an export, an update's archive, a restore and the
// purges, has no log, whatever the site's own Compose files give the service; and so has each whose
// answer the command reads, as the Admins' addresses and the purges a restore makes again. Read from
// the calls the command makes of Docker, one of the test's own standing in for it, and as Compose
// itself resolves such a call, where it is here. A design an export gives back is as large as an
// archive's part and as much the site's own, so `konzilo design` is held alike (ADR 0100), while the
// seed's own start, whose container is of the same service, keeps its log.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { parse } from 'yaml';

import { dockerOf } from '../src/archive/compose-project.js';
import { designOf } from '../src/design/command.js';
import { serverOf } from '../src/update/update.js';

const core = fileURLToPath(new URL('../', import.meta.url)).replace(/\/$/, '');
const folder = realpathSync(mkdtempSync(join(tmpdir(), `konzilo-unlogged-${process.pid}-`)));
after(() => rmSync(folder, { recursive: true, force: true }));

// A server's site, whose own Compose file gives each service a log of its own.
const site = join(folder, 'site');
mkdirSync(site);
writeFileSync(join(site, '.env'), 'KONZILO_SITE=acme\nKONZILO_PORT_SITE=20101\nKONZILO_PORT_ADMIN=20102\nKONZILO_PORT_GIT=20103\nKONZILO_PORT_PREVIEW=20104\nKONZILO_PORT_MAIL=20105\nKONZILO_ACCOUNT=anna\n');
writeFileSync(join(site, 'server.env'), `COMPOSE_FILE=${join(folder, 'own.yaml')}\nKONZILO_PUBLIC_HOST=example.org\n`);
writeFileSync(join(folder, 'own.yaml'), 'services:\n  backup: { logging: { driver: json-file, options: { max-size: 10m } } }\n  collect: { logging: { driver: local } }\n  accounts: { logging: { driver: local } }\n  purge: { logging: { driver: local } }\n  seed: { logging: { driver: local } }\n');

// The calls the command makes of Docker, each { args, env }, one of the test's own answering for a site
// with one backup destination, which took the backup, whose Forgejo runs and gives a design.
const bin = join(folder, 'bin');
mkdirSync(bin);
const called = join(folder, 'called.jsonl');
const project = { name: 'acme', services: { builder: { image: 'konzilo-builder:acme' }, forgejo: { image: 'forgejo:15.0.1' }, seed: {} }, volumes: { 'build-control': {}, 'backup-control': {} } };
const design = { saved: { commit: 'c0ffee', images: [] }, file: 'acme-design.zip', zip: 'UEsFBg==' };
writeFileSync(join(bin, 'docker'), `#!${process.execPath}
  const args = process.argv.slice(2);
  require('node:fs').appendFileSync(${JSON.stringify(called)}, JSON.stringify({ args, env: process.env }) + '\\n');
  if (args.includes('--environment')) console.log('KONZILO_BACKUP_1=s3:one');
  else if (args.includes('config')) console.log(${JSON.stringify(JSON.stringify(project))});
  if (args.includes('ps')) console.log('forgejo');
  if (args.includes('design')) console.log(${JSON.stringify(JSON.stringify(design))});
  const answer = () => console.log(JSON.stringify({ destinations: [{ number: 1, destination: 's3:one', failing: null, last: { snapshot: '${'f'.repeat(64)}' } }] }));
  if (args.includes('exec')) answer();
  if (args.includes('--twice')) require('node:readline').createInterface({ input: process.stdin }).on('line', answer);
`);
chmodSync(join(bin, 'docker'), 0o755);
async function callsOf(work) {
  writeFileSync(called, '');
  // The command finds Docker by its own PATH.
  const { PATH } = process.env;
  process.env.PATH = `${bin}:${PATH}`;
  try {
    await work({ ...process.env, KONZILO_CORE: core });
  } finally {
    process.env.PATH = PATH;
  }
  return readFileSync(called, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line));
}
const person = { uid: 1000 };
// The one call `start`, given Docker as the command has it for the site in `at`, makes, once its
// container has ended. `before`: what the command does with Docker first, which calls it not.
async function callOf(start, { at = site, before = () => {} } = {}) {
  const calls = await callsOf(async (env) => {
    const docker = dockerOf({ folder: at, env, person });
    before(docker);
    const child = start(docker);
    if (typeof child === 'string') return;
    child.stdin.end();
    await new Promise((go) => child.on('close', go));
  });
  assert.equal(calls.length, 1);
  return calls[0];
}

let taken = 0;
const SENDS = {
  'an export\'s or an update\'s parts': ['collect', (docker) => docker.collect(['parts', '--site', '--release', '--whole', '--go'])],
  'the purges not yet sent': ['collect', (docker) => docker.collect(['unsent'])],
  'a snapshot\'s archive': ['backup', (docker) => docker.backup(['dump', '1', 'f'.repeat(64)])],
  'a destination\'s purges': ['backup', (docker) => docker.backup(['purges', '1'])],
  'the Admins\' addresses': ['accounts', (docker) => docker.runService('accounts', ['node', '/konzilo/bin/konzilo-tell-admins.js'], { input: '{}' })],
  'the purges a restore made again': ['purge', (docker) => docker.runService('purge', ['node', '/konzilo/bin/konzilo-purge.js', 'again'], { input: '{}', volumes: ['acme_state:/state:ro'] })],
  'the site\'s design': ['seed', (docker) => docker.runService('seed', ['node', '/konzilo/src/archive/in-container.js', 'design', 'export', '{}'])],
};

// The log the Compose files `env` names give `service`, the last of them that gives it one.
const loggingOf = (env, service) => env.COMPOSE_FILE.split(':').map((file) => parse(readFileSync(file, 'utf8'), { merge: true, logLevel: 'silent' }).services[service]?.logging).findLast(Boolean);

// That the call { args, env } runs `service` of the site in `at` in a container of its own with no
// log, though the Compose file `own`, among those it is given, gives it one.
function givesNoLog({ args, env }, service, { at, own }) {
  assert.equal(args[args.indexOf('node') - 1], service, args.join(' '));
  assert.ok(args.includes('run'), args.join(' '));
  const files = env.COMPOSE_FILE.split(':');
  assert.ok(files.includes(own), `${own} among ${files.join(', ')}`);
  assert.deepEqual(loggingOf(env, service), { driver: 'none' }, files.join('\n'));
  // As Compose itself reads them.
  const config = spawnSync('docker', ['compose', '--project-directory', at, '--profile', '*', 'config', '--format', 'json'], { cwd: at, env: { ...env, PATH: process.env.PATH }, encoding: 'utf8' });
  if (config.error?.code === 'ENOENT') return;
  assert.equal(config.status, 0, config.stderr);
  assert.deepEqual(JSON.parse(config.stdout).services[service].logging, { driver: 'none' });
}

for (const [what, [service, start]] of Object.entries(SENDS)) {
  test(`starts the container that gives ${what} with no log, whatever log the server's own Compose file gives it`, async () => {
    givesNoLog(await callOf(start), service, { at: site, own: join(folder, 'own.yaml') });
  });

  // An import or a restore takes an archive's files into the folder, a Compose file of the site's own
  // among them, and goes on with the same Docker.
  test(`starts the container that gives ${what} with no log once the folder has taken an archive's files, whatever log they give it`, async () => {
    const at = join(folder, `taken-${(taken += 1)}`);
    mkdirSync(at);
    for (const file of ['.env', 'server.env']) writeFileSync(join(at, file), readFileSync(join(site, file)));
    const own = join(at, 'compose.override.yaml');
    const before = (docker) => {
      writeFileSync(own, readFileSync(join(folder, 'own.yaml')));
      docker.filesTaken();
    };
    givesNoLog(await callOf(start, { at, before }), service, { at, own });
  });
}

writeFileSync(join(folder, 'design.json'), '{"konzilo":"0.45"}');
const DESIGNS = {
  import: (designs) => designs.import('design.json'),
  export: (designs) => designs.export('given.zip'),
  previous: (designs) => designs.previous(),
};
for (const [name, ask] of Object.entries(DESIGNS)) {
  test(`starts the one container konzilo design ${name} has with no log, whatever log the server's own Compose file gives it`, async () => {
    const calls = await callsOf((env) => ask(designOf({ folder: site, docker: dockerOf({ folder: site, env, person }), cwd: folder })));
    const runs = calls.filter(({ args }) => args.includes('run'));
    assert.equal(runs.length, 1);
    assert.ok(runs[0].args.join(' ').includes(` design ${name} `), runs[0].args.join(' '));
    givesNoLog(runs[0], 'seed', { at: site, own: join(folder, 'own.yaml') });
  });
}

test('leaves the seed\'s own start the log the server gives it, once a design has been asked for too', async () => {
  const calls = await callsOf(async (env) => {
    const docker = dockerOf({ folder: site, env, person });
    await designOf({ folder: site, docker, cwd: folder }).previous();
    docker.compose('up', '--detach');
  });
  const { args, env } = calls.at(-1);
  assert.ok(args.includes('up'), args.join(' '));
  assert.deepEqual(loggingOf(env, 'seed'), { driver: 'local' });
});

test('has an update\'s backup to a destination made in the backup\'s container that runs, whose commands Docker logs none of', async () => {
  const taken = [];
  const calls = await callsOf(async (env) => {
    const docker = dockerOf({ folder: site, env, person });
    const server = serverOf({ folder: site, env, docker, git: {} });
    taken.push(await server.backup(() => {}, { more: true }), await server.backup(() => {}, { to: 1 }), await server.backup(() => {}));
    server.keepNoLonger();
  });
  assert.deepEqual(taken.map(({ destination }) => destination), [1, 1, 1]);
  const programs = calls.map(({ args }) => args).filter((args) => args.includes('/konzilo/bin/konzilo-backup.js'));
  assert.deepEqual(programs.map((args) => args.slice(args.indexOf('/konzilo/bin/konzilo-backup.js') + 1).join(' ')), ['now --keep --twice', 'now --keep', 'let-go']);
  for (const args of programs) assert.deepEqual(args.slice(args.indexOf('exec'), args.indexOf('node')), ['exec', '-T', 'backup'], args.join(' '));
});

test('gives no log to any service whose program the command asks in a container of its own', () => {
  const asked = new Set();
  const below = (path) => {
    for (const entry of readdirSync(path, { withFileTypes: true })) {
      if (entry.isDirectory()) below(join(path, entry.name));
      else if (entry.name.endsWith('.js')) for (const [, service] of readFileSync(join(path, entry.name), 'utf8').matchAll(/\brunService\('([a-z-]+)'/g)) asked.add(service);
    }
  };
  below(join(core, 'src'));
  const { services } = parse(readFileSync(join(core, 'src/archive/unlogged.yaml'), 'utf8'));
  assert.ok(asked.size >= 3, [...asked].join(', '));
  assert.deepEqual([...asked].filter((service) => services[service]?.logging?.driver !== 'none'), []);
});

// A line that is new here starts the program in another way, which is then to be held by a test above.
test('starts the backup\'s program in those ways alone', () => {
  const naming = {};
  const below = (path) => {
    for (const entry of readdirSync(join(core, path), { withFileTypes: true })) {
      if (entry.isDirectory()) below(join(path, entry.name));
      else if (/\.(?:js|sh)$/.test(entry.name)) {
        const lines = readFileSync(join(core, path, entry.name), 'utf8').split('\n').filter((line) => line.includes('/konzilo/bin/konzilo-backup.js') && !/^\s*(?:\/\/|#)/.test(line));
        if (lines.length > 0) naming[join(path, entry.name)] = lines.length;
      }
    }
  };
  for (const path of ['src', 'bin', 'compose']) below(path);
  assert.deepEqual(naming, { 'src/archive/compose-project.js': 1, 'src/update/update.js': 2 });
});
