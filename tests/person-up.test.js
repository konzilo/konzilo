// `konzilo up` on a Linux computer for a person whose files the containers' user may not read (ADR
// 0011): Compose gets the overlay by which the services take the site from a copy, and each
// command after it finds the same project, asking Docker how it runs once each. A stand-in Docker
// says how it runs, and records what it is asked.

import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, beforeEach, describe, test } from 'node:test';

import { dockerOf } from '../src/archive/compose-project.js';
import { develop } from '../src/developer/develop.js';
import { composeOn, down, up } from '../src/developer/local-copy.js';

// Docker's own, but `person`, which fails where the test says so.
const DOCKER = `#!/usr/bin/env node
const { appendFileSync, existsSync, readFileSync } = require('node:fs');
const { join } = require('node:path');
const args = process.argv.slice(2);
const { COMPOSE_FILE, KONZILO_PERSON, KONZILO_SITE_STATE } = process.env;
appendFileSync(join(__dirname, 'calls'), JSON.stringify({ args, files: (COMPOSE_FILE ?? '').split(':'), person: KONZILO_PERSON, state: KONZILO_SITE_STATE }) + '\\n');
if (args[0] === 'info') console.log(readFileSync(join(__dirname, 'security'), 'utf8'));
if (args.at(-1) === 'person' && existsSync(join(__dirname, 'unread'))) {
  console.error("konzilo: the site's src/a.js cannot be read: EACCES");
  process.exit(1);
}
`;

const ANNA = { platform: 'linux', uid: 1001, gid: 1001 };

describe('a local copy of a person whose files the containers\' user may not read', () => {
  let root;
  let bin;
  let site;
  let core;
  let env;
  before(() => {
    root = realpathSync(mkdtempSync(join(tmpdir(), 'konzilo-person-up-')));
    bin = join(root, 'bin');
    site = join(root, 'lantern');
    core = join(root, 'release/core');
    for (const folder of [bin, site, join(core, 'compose/forgejo/templates')]) mkdirSync(folder, { recursive: true });
    writeFileSync(join(bin, 'docker'), DOCKER);
    chmodSync(join(bin, 'docker'), 0o755);
    writeFileSync(join(bin, 'security'), '[name=seccomp]');
    writeFileSync(join(site, 'package.json'), '{\n  "name": "lantern",\n  "scripts": { "check": "node check.js" },\n  "engines": { "konzilo": "0.42" }\n}\n');
    writeFileSync(join(site, '.env'), 'KONZILO_SITE=lantern\nKONZILO_PORT_SITE=20101\nKONZILO_PORT_ADMIN=20102\n');
    env = { ...process.env, PATH: `${bin}:${process.env.PATH}`, KONZILO_CORE: core };
    for (const name of ['COMPOSE_FILE', 'COMPOSE_ENV_FILES', 'COMPOSE_PROJECT_NAME', 'KONZILO_RELEASE', 'KONZILO_PERSON', 'KONZILO_SITE_STATE']) delete env[name];
  });
  after(() => rmSync(root, { recursive: true, force: true }));
  beforeEach(() => rmSync(join(bin, 'calls'), { force: true }));

  const calls = () => (existsSync(join(bin, 'calls')) ? readFileSync(join(bin, 'calls'), 'utf8').trim().split('\n').map((line) => JSON.parse(line)) : []);
  const composed = () => calls().filter(({ args }) => args[0] === 'compose');
  const asked = () => calls().filter(({ args }) => args[0] === 'info').length;
  const quiet = { log: () => {}, say: () => {} };

  test('starts with the overlay, for the person\'s own user, and is found by every command after it', async () => {
    const withOverlay = [join(core, 'compose/compose.yaml'), join(core, 'compose/person.yaml')];
    assert.equal(up(site, ['--quiet-pull'], { env, ...quiet, person: ANNA }), 0);
    const [started] = composed();
    assert.deepEqual(started.args.slice(-3), ['up', '--wait', '--quiet-pull']);
    assert.deepEqual({ files: started.files, person: started.person }, { files: withOverlay, person: '1001:1001' });
    assert.equal(asked(), 1, 'Docker is asked once how it runs');
    down(site, ['--volumes'], { env, ...quiet, person: ANNA });
    composeOn(site, ['logs', 'builder'], env, { person: ANNA });
    await develop('run', ['check'], { folder: site, site, env, say: () => {}, person: ANNA });
    assert.equal(composed().length, 5, 'the script\'s own folder made, and the script');
    for (const call of composed()) assert.deepEqual({ files: call.files, person: call.person, state: call.state }, { files: withOverlay, person: '1001:1001', state: started.state }, call.args.join(' '));
    assert.equal(asked(), 4, 'once a command');
  });

  // `collect` reads the site's history for an export, and `backup` the settings of the site's: each
  // runs by itself, and starts nothing it depends on.
  test('brings the copy up to now before a program of the archive\'s reads it, and says why where it cannot', async () => {
    const ended = (child) => new Promise((resolve) => { child.on('close', resolve); });
    const docker = dockerOf({ folder: site, env, person: ANNA });
    for (const run of [docker.collect, docker.backup]) await ended(run(['parts']));
    assert.deepEqual(composed().map(({ args }) => args.slice(args.indexOf('--no-deps') + 2)[0]), ['person', 'collect', 'person', 'backup']);
    assert.ok(composed().every(({ files }) => files.at(-1) === join(core, 'compose/person.yaml')));
    writeFileSync(join(bin, 'unread'), '');
    try {
      assert.throws(() => docker.collect(['parts']), /the site's src\/a\.js cannot be read: EACCES/);
    } finally {
      rmSync(join(bin, 'unread'));
    }
    rmSync(join(bin, 'calls'));
    await ended(dockerOf({ folder: site, env, person: { platform: 'darwin', uid: 501, gid: 20 } }).collect(['parts']));
    assert.equal(composed().length, 1, 'where the services read the folder itself');
  });

  test('starts as it did for a person whose files the containers\' user reads', () => {
    for (const person of [{ platform: 'darwin', uid: 501, gid: 20 }, { ...ANNA, uid: 1000, gid: 1000 }]) {
      rmSync(join(bin, 'calls'), { force: true });
      assert.equal(up(site, [], { env, ...quiet, person }), 0);
      assert.deepEqual(composed().map(({ files, person: user, state }) => ({ files, user, state })), [{ files: [join(core, 'compose/compose.yaml')], user: undefined, state: undefined }]);
    }
  });

  // A release that a launcher took before it wrote its Compose files for all to read stays as it is
  // in the store, and the containers' user reads them there.
  test('has the release\'s Compose files read by the containers\' user, whatever umask they were kept with, and a checkout\'s as they are', () => {
    const file = join(core, 'compose/forgejo/init.sh');
    const folder = join(core, 'compose/forgejo');
    const kept = () => {
      writeFileSync(file, 'echo\n');
      chmodSync(file, 0o700);
      chmodSync(folder, 0o700);
    };
    const modes = () => [folder, file].map((path) => (statSync(path).mode & 0o777).toString(8));
    kept();
    up(site, [], { env, ...quiet, person: ANNA });
    assert.deepEqual(modes(), ['700', '700'], 'a checkout\'s');
    up(site, [], { env: { ...env, KONZILO_RELEASE: '0.42.0' }, ...quiet, person: ANNA });
    assert.deepEqual(modes(), ['755', '755'], 'a release\'s');
  });
});
