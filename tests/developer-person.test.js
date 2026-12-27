// As whom a developer's `konzilo dev`, `konzilo build` and `konzilo run <script>` run in Konzilo's
// image (ADR 0011): what they read and write in the site's folder is the person's own, whatever
// user ID the person has on a Linux computer, since Docker gives a container's user no other name
// there, while on macOS, and for user 1000 on Linux, the image's own user is that already. A
// stand-in Docker says how it runs, and records what it is asked.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, beforeEach, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { develop } from '../src/developer/develop.js';
import { userFor, workFolderOf } from '../src/developer/person.js';

const core = fileURLToPath(new URL('../', import.meta.url)).replace(/\/$/, '');

// Docker's own words on how it runs, as `docker info` gives them: on a computer of its own, as a
// person's own Docker with no root, and with every container under user namespaces.
const ORDINARY = '[name=apparmor,profile=default name=seccomp,profile=builtin name=cgroupns]';
const ROOTLESS = '[name=seccomp,profile=builtin name=rootless name=cgroupns]';
const NAMESPACES = '[name=apparmor,profile=default name=seccomp,profile=builtin name=userns name=cgroupns]';

// It writes each call of Compose as a line of JSON into `calls` beside it, answers `docker info`
// with the file `security`, after five seconds where there is a file `slow`, and exits, at a call
// that holds the word in the file `fails`, with 5.
// Where there is a file `reads`, each call reads its standard input to the end, as Compose hands it
// to a container, and writes it as a line of JSON into `inputs`.
const DOCKER = `#!/usr/bin/env node
const { appendFileSync, existsSync, readFileSync } = require('node:fs');
const { join } = require('node:path');
const beside = (name) => join(__dirname, name);
const args = process.argv.slice(2);
if (args[0] === 'info') {
  if (existsSync(beside('slow'))) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5_000);
  console.log(readFileSync(beside('security'), 'utf8'));
  process.exit(0);
}
// The container is gone once Compose has ended.
if (args[0] === 'inspect') process.exit(1);
if (existsSync(beside('reads'))) appendFileSync(beside('inputs'), JSON.stringify(readFileSync(0, 'utf8')) + '\\n');
appendFileSync(beside('calls'), JSON.stringify(args) + '\\n');
process.exit(existsSync(beside('fails')) && args.includes(readFileSync(beside('fails'), 'utf8')) ? 5 : 0);
`;

describe('a developer\'s commands in Konzilo\'s image', () => {
  let root;
  let bin;
  let site;
  before(() => {
    root = realpathSync(mkdtempSync(join(tmpdir(), `konzilo-person-${process.pid}-`)));
    bin = join(root, 'bin');
    site = join(root, 'lantern');
    mkdirSync(bin);
    mkdirSync(site);
    writeFileSync(join(bin, 'docker'), DOCKER);
    chmodSync(join(bin, 'docker'), 0o755);
    writeFileSync(join(site, 'package.json'), '{\n  "name": "lantern",\n  "scripts": { "check": "node check.js" },\n  "engines": { "konzilo": "0.42" }\n}\n');
    writeFileSync(join(site, '.env'), 'KONZILO_SITE=lantern\n');
  });
  after(() => rmSync(root, { recursive: true, force: true }));
  beforeEach(() => {
    for (const name of ['calls', 'fails', 'slow', 'reads', 'inputs']) rmSync(join(bin, name), { force: true });
  });

  // What Compose is asked for `command` with `args`, but for its containers' names, on a computer
  // whose Docker says `security` of itself, by `person`: { status, asked }.
  const run = async ([command, ...args], person, security = ORDINARY) => {
    writeFileSync(join(bin, 'security'), security);
    const env = { ...process.env, PATH: `${bin}:${process.env.PATH}`, KONZILO_CORE: core };
    const status = await develop(command, args, { folder: site, site, env, say: () => {}, person });
    const calls = existsSync(join(bin, 'calls')) ? readFileSync(join(bin, 'calls'), 'utf8').trim().split('\n').map((line) => JSON.parse(line)) : [];
    return { status, asked: calls.map((call) => call.slice(call.indexOf('run')).join(' ').replace(/ --name lantern-develop-run-[0-9a-f]{12}\b/, '')) };
  };

  test('run as the image\'s own user on macOS, and for user 1000 on Linux', async () => {
    for (const person of [{ platform: 'darwin', uid: 501, gid: 20 }, { platform: 'linux', uid: 1000, gid: 1000 }]) {
      assert.deepEqual(await run(['build'], person), { status: 0, asked: ['run --rm develop build'] }, person.platform);
      rmSync(join(bin, 'calls'));
    }
  });

  // The work volume is the image's user's, so that user first makes a folder there that the person
  // may write in, `made`, and which is there already the next time.
  const made = (uid) => `run --rm --entrypoint mkdir develop --parents --mode=1777 /work/shared-1/${uid}`;

  test('run as the person on Linux, by the IDs of the person and of their group, in a folder of their own in the work volume', async () => {
    assert.deepEqual(await run(['build', '--verbose'], { platform: 'linux', uid: 1001, gid: 1001 }), { status: 0, asked: [made(1001), 'run --rm --user 1001:1001 develop build --verbose'] });
    rmSync(join(bin, 'calls'));
    assert.deepEqual(await run(['run', 'check', '--', '--quick'], { platform: 'linux', uid: 1002, gid: 1500 }), { status: 0, asked: [made(1002), 'run --rm --user 1002:1500 develop run check --quick'] });
    rmSync(join(bin, 'calls'));
    assert.deepEqual(await run(['dev'], { platform: 'linux', uid: 1001, gid: 1001 }), { status: 0, asked: [made(1001), 'run --rm --user 1001:1001 --service-ports develop dev'] });
  });

  test('give what is piped into them to the site\'s script, and nothing of it to the container that makes that folder', () => {
    writeFileSync(join(bin, 'reads'), '');
    writeFileSync(join(bin, 'security'), ORDINARY);
    const started = `import { develop } from ${JSON.stringify(new URL('../src/developer/develop.js', import.meta.url).href)};
const site = ${JSON.stringify(site)};
process.exitCode = await develop('run', ['check'], { folder: site, site, env: process.env, say: () => {}, person: { platform: 'linux', uid: 1001, gid: 1001 } });`;
    const { status, stderr } = spawnSync(process.execPath, ['--input-type=module', '--eval', started], { env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, KONZILO_CORE: core }, input: 'one\ntwo\n', encoding: 'utf8' });
    assert.deepEqual({ status, stderr }, { status: 0, stderr: '' });
    assert.deepEqual(readFileSync(join(bin, 'inputs'), 'utf8').trim().split('\n').map((line) => JSON.parse(line)), ['', 'one\ntwo\n']);
  });

  test('run no further where that folder cannot be made, with Compose\'s exit status', async () => {
    writeFileSync(join(bin, 'fails'), 'mkdir');
    assert.deepEqual(await run(['build'], { platform: 'linux', uid: 1001, gid: 1001 }), { status: 5, asked: [made(1001)] });
  });

  // As under `sudo`: what is given back is the folder's owner's, and a container's root, with no right
  // of its own, could not write it.
  test('run by whoever the site\'s folder is, where root starts them', async () => {
    const { uid, gid } = statSync(site);
    const asked = uid === 1000 ? ['run --rm develop build'] : [made(uid), `run --rm --user ${uid}:${gid} develop build`];
    assert.deepEqual((await run(['build'], { platform: 'linux', uid: 0, gid: 0 })).asked, asked);
  });

  // Where Docker runs as the person, with no root, its containers' root is the person on the
  // computer, with no more right than theirs, and any other user ID, 1000 among them, is nobody's there.
  test('run as the container\'s root where Docker runs rootless, whatever the person\'s user ID', async () => {
    for (const uid of [1000, 1001, 1234567]) {
      assert.deepEqual((await run(['build'], { platform: 'linux', uid, gid: uid }, ROOTLESS)).asked, [made(0), 'run --rm --user 0:0 develop build'], String(uid));
      rmSync(join(bin, 'calls'));
    }
  });

  test('run as on a Docker of the computer\'s own where Docker does not say in time how it runs', () => {
    writeFileSync(join(bin, 'security'), ROOTLESS);
    writeFileSync(join(bin, 'slow'), '');
    const env = { ...process.env, PATH: `${bin}:${process.env.PATH}` };
    assert.deepEqual(userFor({ platform: 'linux', uid: 1001, gid: 1500 }, env, { patience: 300 }), { uid: 1001, gid: 1500 });
    assert.equal(userFor({ platform: 'linux', uid: 1000, gid: 1000 }, env, { patience: 300 }), null);
  });

  test('run as the image\'s own user under user namespaces, as on a server, where no user ID of a container\'s is the person\'s', async () => {
    assert.deepEqual((await run(['build'], { platform: 'linux', uid: 1001, gid: 1001 }, NAMESPACES)).asked, ['run --rm develop build']);
  });
});

// Not in the volume itself, whose /work/site and /work/<uid>/site a command of an earlier release empties
// with no look at who else is there.
test('each person\'s copy of the site\'s code is in that folder, and the image\'s own user\'s in the one they all lie in', () => {
  assert.equal(workFolderOf(1000), '/work/shared-1');
  assert.equal(workFolderOf(1001), '/work/shared-1/1001');
  assert.equal(workFolderOf(0), '/work/shared-1/0');
});
