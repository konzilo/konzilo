// What an archive holds stays out of the log of the container it comes out of (ADR 0006, ADR 0099):
// Docker writes a container's standard output into its log beside whoever reads it, on a server into
// the system's journal, and an archive holds every secret of the site. So each container of its own
// the command runs the backup's program in, for an export, an update's archive, a restore and the
// purges, has no log, whatever the site's own Compose files give the service. Read from the call the
// command makes of Docker, one of the test's own standing in for it, and as Compose itself resolves
// that call, where it is here.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { parse } from 'yaml';

import { dockerOf } from '../src/archive/compose-project.js';

const core = fileURLToPath(new URL('../', import.meta.url)).replace(/\/$/, '');
const folder = realpathSync(mkdtempSync(join(tmpdir(), 'konzilo-unlogged-')));
after(() => rmSync(folder, { recursive: true, force: true }));

// A server's site, whose own Compose file gives both services a log of its own.
const site = join(folder, 'site');
mkdirSync(site);
writeFileSync(join(site, '.env'), 'KONZILO_SITE=acme\nKONZILO_PORT_SITE=20101\nKONZILO_PORT_ADMIN=20102\nKONZILO_PORT_GIT=20103\nKONZILO_PORT_PREVIEW=20104\nKONZILO_PORT_MAIL=20105\nKONZILO_ACCOUNT=anna\n');
writeFileSync(join(site, 'server.env'), `COMPOSE_FILE=${join(folder, 'own.yaml')}\nKONZILO_PUBLIC_HOST=example.org\n`);
writeFileSync(join(folder, 'own.yaml'), 'services:\n  backup: { logging: { driver: json-file, options: { max-size: 10m } } }\n  collect: { logging: { driver: local } }\n');

// The call the command makes of Docker: { args, files }, `files` the Compose files it names.
const bin = join(folder, 'bin');
mkdirSync(bin);
const called = join(folder, 'called.json');
writeFileSync(join(bin, 'docker'), `#!${process.execPath}\nrequire('node:fs').writeFileSync(${JSON.stringify(called)}, JSON.stringify({ args: process.argv.slice(2), env: process.env }));\n`);
chmodSync(join(bin, 'docker'), 0o755);
async function callOf(start) {
  // The command finds Docker by its own PATH.
  const { PATH } = process.env;
  process.env.PATH = `${bin}:${PATH}`;
  try {
    const child = start(dockerOf({ folder: site, env: { ...process.env, PATH: `${bin}:${PATH}`, KONZILO_CORE: core }, person: { uid: 1000 } }));
    child.stdin.end();
    await new Promise((go) => child.on('close', go));
  } finally {
    process.env.PATH = PATH;
  }
  return JSON.parse(readFileSync(called, 'utf8'));
}

const SENDS = {
  'an export\'s or an update\'s parts': ['collect', (docker) => docker.collect(['parts', '--site', '--release', '--whole', '--go'])],
  'the purges not yet sent': ['collect', (docker) => docker.collect(['unsent'])],
  'a snapshot\'s archive': ['backup', (docker) => docker.backup(['dump', '1', 'f'.repeat(64)])],
  'a destination\'s purges': ['backup', (docker) => docker.backup(['purges', '1'])],
};

for (const [what, [service, start]] of Object.entries(SENDS)) {
  test(`starts the container that gives ${what} with no log, whatever log the server's own Compose file gives it`, async () => {
    const { args, env } = await callOf(start);
    assert.equal(args[args.indexOf('run') + 4], service, args.join(' '));
    const files = env.COMPOSE_FILE.split(':');
    assert.ok(files.includes(join(folder, 'own.yaml')), 'the server\'s own file among them');
    const last = files.map((file) => parse(readFileSync(file, 'utf8'), { merge: true, logLevel: 'silent' }).services[service]?.logging).findLast(Boolean);
    assert.deepEqual(last, { driver: 'none' }, files.join('\n'));
    // As Compose itself reads them.
    const config = spawnSync('docker', ['compose', '--project-directory', site, '--profile', '*', 'config', '--format', 'json'], { cwd: site, env: { ...env, PATH: process.env.PATH }, encoding: 'utf8' });
    if (config.error?.code === 'ENOENT') return;
    assert.equal(config.status, 0, config.stderr);
    assert.deepEqual(JSON.parse(config.stdout).services[service].logging, { driver: 'none' });
  });
}

test('starts the backup\'s program in a container of its own in that one way alone, and else in the backup\'s that runs, whose commands Docker logs none of', () => {
  const naming = [];
  const below = (path) => {
    for (const entry of readdirSync(join(core, path), { withFileTypes: true })) {
      if (entry.isDirectory()) below(join(path, entry.name));
      else if (/\.(?:js|sh)$/.test(entry.name)) {
        for (const line of readFileSync(join(core, path, entry.name), 'utf8').split('\n')) if (line.includes('/konzilo/bin/konzilo-backup.js') && !/^\s*(?:\/\/|#)/.test(line)) naming.push([join(path, entry.name), line]);
      }
    }
  };
  for (const path of ['src', 'bin', 'compose']) below(path);
  assert.ok(naming.length >= 3, 'the places that start it');
  const running = naming.filter(([, line]) => !/'exec', '-T', 'backup'/.test(line));
  assert.deepEqual(running.map(([path]) => path), ['src/archive/compose-project.js'], running.map(([path, line]) => `${path}: ${line.trim()}`).join('\n'));
  assert.match(running[0][1], /env: unlogged\b/);
});
