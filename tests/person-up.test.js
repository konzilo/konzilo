// `konzilo up` on a Linux computer for a person of another user ID than the containers' user's, or
// whose Docker runs rootless (ADR 0011): Compose gets the overlay by which the services take the
// site from a copy, and each command after it finds the same project, asking Docker how it runs
// once each. A stand-in Docker says how it runs, and records what it is asked.

import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, beforeEach, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { dockerOf } from '../src/archive/compose-project.js';
import { develop } from '../src/developer/develop.js';
import { composeOn, down, up } from '../src/developer/local-copy.js';

// Docker's own, but `person`, which fails where the test says so, and what the test has it say of
// Compose's version, of the project as Compose resolves it and of its volumes.
const DOCKER = `#!/usr/bin/env node
const { appendFileSync, existsSync, readFileSync } = require('node:fs');
const { join } = require('node:path');
const args = process.argv.slice(2);
const { COMPOSE_FILE, KONZILO_PERSON_USER, KONZILO_SITE_STATE } = process.env;
appendFileSync(join(__dirname, 'calls'), JSON.stringify({ args, files: (COMPOSE_FILE ?? '').split(':'), person: KONZILO_PERSON_USER, state: KONZILO_SITE_STATE }) + '\\n');
if (args[0] === 'info') console.log(readFileSync(join(__dirname, 'security'), 'utf8'));
const says = (name) => { if (existsSync(join(__dirname, name))) process.stdout.write(readFileSync(join(__dirname, name), 'utf8')); };
if (args.join(' ') === 'compose version --short') says('version');
if (args.includes('config')) says('config');
if (args[0] === 'volume') says('volumes');
if (args.at(-1) === 'person' && existsSync(join(__dirname, 'unread'))) {
  console.error("konzilo: the site's src/a.js cannot be read: EACCES");
  process.exit(1);
}
`;

const ANNA = { platform: 'linux', uid: 1001, gid: 1001 };

describe('a local copy of a person of another user ID than the containers\' user\'s', () => {
  let root;
  let bin;
  let site;
  let core;
  let env;
  before(() => {
    root = realpathSync(mkdtempSync(join(tmpdir(), `konzilo-person-up-${process.pid}-`)));
    bin = join(root, 'bin');
    site = join(root, 'lantern');
    core = join(root, 'release/core');
    for (const folder of [bin, site, join(core, 'compose/forgejo/templates')]) mkdirSync(folder, { recursive: true });
    writeFileSync(join(bin, 'docker'), DOCKER);
    chmodSync(join(bin, 'docker'), 0o755);
    writeFileSync(join(bin, 'security'), '[name=seccomp]');
    writeFileSync(join(site, 'package.json'), '{\n  "name": "lantern",\n  "scripts": { "check": "node check.js" },\n  "engines": { "konzilo": "0.42" }\n}\n');
    writeFileSync(join(site, '.env'), 'KONZILO_SITE=lantern\nKONZILO_PORT_SITE=20101\nKONZILO_PORT_ADMIN=20102\n');
    mkdirSync(join(site, 'local-secrets'));
    for (const name of ['instance-password', 'account-password']) writeFileSync(join(site, 'local-secrets', name), 'known\n');
    env = { ...process.env, PATH: `${bin}:${process.env.PATH}`, KONZILO_CORE: core };
    for (const name of ['COMPOSE_FILE', 'COMPOSE_ENV_FILES', 'COMPOSE_PROJECT_NAME', 'KONZILO_RELEASE', 'KONZILO_PERSON_USER', 'KONZILO_SITE_STATE']) delete env[name];
  });
  after(() => rmSync(root, { recursive: true, force: true }));
  beforeEach(() => {
    for (const name of ['calls', 'version', 'config', 'volumes']) rmSync(join(bin, name), { force: true });
  });

  const calls = () => (existsSync(join(bin, 'calls')) ? readFileSync(join(bin, 'calls'), 'utf8').trim().split('\n').map((line) => JSON.parse(line)) : []);
  // What Compose is asked to do, but its version, how it resolves the project and what the copy said of
  // its key.
  const composed = () => calls().filter(({ args }) => args[0] === 'compose' && args[1] !== 'version' && !args.includes('config') && args.at(-1) !== 'forgejo-secrets');
  const saying = (name, text) => writeFileSync(join(bin, name), text);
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
    // The person's own last, but for the one by which what the program sends goes into no log.
    const own = join(core, 'compose/person.yaml');
    const unlogged = fileURLToPath(new URL('../src/archive/unlogged.yaml', import.meta.url));
    assert.deepEqual(composed().map(({ files }) => files.slice(files.indexOf(own))), [[own], [own, unlogged], [own], [own, unlogged]]);
    writeFileSync(join(bin, 'unread'), '');
    const taking = (file) => JSON.stringify({ services: { seed: { secrets: [{ source: 'instance-password' }] } }, secrets: { 'instance-password': { file } } });
    try {
      saying('config', taking(join(site, 'local-secrets/instance-password')));
      assert.throws(() => docker.collect(['parts']), /the site's src\/a\.js cannot be read: EACCES/);
      // The container cannot start without the passwords' folder, of which Docker says the path alone.
      saying('config', taking(join(root, 'none/instance-password')));
      assert.throws(() => docker.collect(['parts']), { name: 'ProjectRefusal', message: new RegExp(`^${root} holds no none/, the known passwords of the site's local copy: run konzilo new-site `) });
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

  // A Compose before 2.24.4 passes over what the overlay says of the seed's passwords, without a word.
  test('refuses a Compose too old for the overlay, before anything is started, and no other', () => {
    for (const [version, refused] of [['2.24.3\n', true], ['v2.20.2+ds1\n', true], ['2.24.4\n', false], ['2.24.4-desktop.1\n', false], ['5.7.1\n', false], ['dev\n', false], ['', false]]) {
      saying('version', version);
      rmSync(join(bin, 'calls'), { force: true });
      const start = () => up(site, [], { env, ...quiet, person: ANNA });
      if (refused) assert.throws(start, { message: `Docker Compose here is ${version.trim()}, and a local copy for your user on this computer takes 2.24.4 or later. Nothing is started. Update Compose, as Docker's guide says, and run konzilo up again` });
      else assert.equal(start(), 0, version);
      assert.equal(composed().length, refused ? 0 : 1, version);
    }
    saying('version', '2.24.3\n');
    assert.equal(up(site, [], { env, ...quiet, person: { ...ANNA, uid: 1000 } }), 0, 'where the services read the folder itself');
  });

  // Else the account would get the shared password, and nobody be told.
  test('refuses an account\'s password that the site\'s own files take from elsewhere than the folder of its passwords, naming the file and where to put it', () => {
    const override = join(site, 'compose.override.yaml');
    const given = (file, more = {}) => JSON.stringify({ services: { seed: { secrets: [{ source: 'instance-password' }, { source: 'ebba', target: '/run/secrets/account-password-ebba' }] } }, secrets: { 'instance-password': { file: join(site, 'local-secrets/instance-password') }, ebba: { name: 'lantern_ebba', ...(file ? { file } : {}) } }, ...more });
    const start = (person = ANNA) => up(site, [], { env, ...quiet, person });
    saying('config', given('/elsewhere/ebba'));
    assert.equal(start(), 0, 'where the site has no files of its own, nothing is asked');
    assert.ok(!calls().some(({ args }) => args.includes('config')));
    writeFileSync(override, 'services: {}\n');
    try {
      const refusal = (from) => ({ message: `the site's Compose files give the seed account-password-ebba from ${from}, and on this computer it is taken from the folder of the site's passwords alone. Nothing is started. Put the password in ${join(site, 'local-secrets/account-password-ebba')}, name that file in its place, and run konzilo up again` });
      rmSync(join(bin, 'calls'));
      assert.throws(start, refusal('/elsewhere/ebba'));
      assert.deepEqual(composed(), []);
      saying('config', given(join(site, 'local-secrets/ebba')));
      assert.throws(start, refusal(join(site, 'local-secrets/ebba')));
      saying('config', given(null));
      assert.throws(start, refusal('no file'));
      const own = join(site, 'local-secrets/account-password-ebba');
      const elsewhere = join(root, 'ebba');
      for (const file of [own, elsewhere]) writeFileSync(file, 'known\n');
      saying('config', given(own));
      assert.equal(start(), 0);
      saying('config', given(elsewhere));
      assert.throws(start, refusal(elsewhere));
      assert.equal(start({ ...ANNA, uid: 1000 }), 0, 'where the seed is given the file itself');
    } finally {
      rmSync(override);
    }
  });

  // Two people who share the site's folder and one Docker, one of them user 1000.
  test('is stopped whole by whoever stops it, its volumes among it', () => {
    const withOverlay = [join(core, 'compose/compose.yaml'), join(core, 'compose/person.yaml')];
    const bo = { ...ANNA, uid: 1000, gid: 1000 };
    saying('volumes', 'forgejo-data\nperson-site\nperson-secrets\n');
    down(site, ['--volumes'], { env, ...quiet, person: bo });
    assert.deepEqual(composed().map(({ files, person }) => ({ files, person })), [{ files: withOverlay, person: '1000:1000' }]);
    saying('volumes', 'forgejo-data\n');
    rmSync(join(bin, 'calls'));
    down(site, ['--volumes'], { env, ...quiet, person: bo });
    assert.deepEqual(composed().map(({ files }) => files), [withOverlay.slice(0, 1)]);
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
    const release = { ...env, KONZILO_RELEASE: '0.42.0' };
    kept();
    up(site, [], { env, ...quiet, person: ANNA });
    assert.deepEqual(modes(), ['700', '700'], 'a checkout\'s');
    for (const [what, start] of Object.entries({
      'konzilo up': () => up(site, [], { env: release, ...quiet, person: ANNA }),
      'konzilo compose': () => composeOn(site, ['up', '--detach'], release, { person: ANNA }),
      'an import or a restore, before it does anything': () => dockerOf({ folder: site, env: release, person: ANNA }),
    })) {
      kept();
      start();
      assert.deepEqual(modes(), ['755', '755'], what);
    }
    kept();
    composeOn(site, ['ps'], release, { person: { ...ANNA, uid: 1000 } });
    assert.deepEqual(modes(), ['700', '700'], 'where the services read the files as the person does');
  });
});
