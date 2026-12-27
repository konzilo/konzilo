// Konzilo's script for a developer's computer (compose/konzilo-computer.sh), run as a person runs it:
// without each of Docker, Node, npm and Git in turn, it names it, says how to install it, installs
// nothing and exits 1, on macOS and on Linux; with all four, it installs Konzilo's command, the
// launcher, without sudo, in a folder of the person's own on their PATH, which then runs the newest
// release from a release address the test serves; and the part it carries of the core is what
// scripts/computer-script.js writes. The script runs with a PATH of the test's own, which holds
// the system's tools it uses and stand-ins for the four it checks, and for uname, so that the Linux
// way is taken on macOS too.

import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { SCRIPT, written } from '../scripts/computer-script.js';
import { makeRelease, releaseAddress, signingKey } from './lib/launcher-releases.js';

const CORE = fileURLToPath(new URL('../', import.meta.url));

// The major of Node versions.env pins, by scripts/versions, which the script names.
const NODE_MAJOR = spawnSync('sh', [join(CORE, 'scripts/versions'), 'NODE_RELEASE'], { encoding: 'utf8' }).stdout.trim().split('.')[0];

// The release the script is of, package.json's version, which it records beside the launcher.
const { version: RELEASE } = JSON.parse(readFileSync(join(CORE, 'package.json'), 'utf8'));

// `text` as a pattern that matches it alone.
const literally = (text) => text.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');

// The system's tools the script, and the launcher it runs once, use, linked into a PATH of the test's
// own; one it names that is missing here stops it, so that the list stays whole.
const TOOLS = ['sh', 'cat', 'mkdir', 'mv', 'rm', 'ln', 'chmod', 'cut', 'head', 'tail', 'sed', 'basename', 'dirname', 'id', 'awk', 'tar', 'gzip', 'env'];

let folder;
let key;
let keyFile;
let releases;
let address;
before(async () => {
  folder = realpathSync(mkdtempSync(join(tmpdir(), `konzilo-computer-${process.pid}-`)));
  key = signingKey();
  keyFile = join(folder, 'signing-key.pub');
  writeFileSync(keyFile, key.publicKey);
  releases = join(folder, 'releases');
  for (const version of ['0.43.0', '0.44.0']) makeRelease({ folder: releases, version, key });
  address = await releaseAddress({ folder: releases, published: ['v0.43.0', 'v0.44.0'] });
});
after(async () => {
  await address.close();
  rmSync(folder, { recursive: true, force: true });
});

const located = (tool) => spawnSync('sh', ['-c', `command -v ${tool}`], { encoding: 'utf8' }).stdout.trim();

// A stand-in `name` in `bin` that runs the shell `body`, and records each run in `bin`/asked.
// It is written new, never through a link to the system's own.
const standIn = (bin, name, body) => writeFileSync(join(bin, name), `#!/bin/sh\necho "${name} $*" >>'${join(bin, 'asked')}'\n${body}\n`, { mode: 0o755, flag: 'wx' });

const DOCKER = {
  running: 'case "$1 $2" in "info "*) exit 0 ;; "compose version") echo 2.40.3 ;; *) exit 1 ;; esac',
  stopped: 'case "$1" in info) echo "Cannot connect to the Docker daemon at unix:///var/run/docker.sock. Is the docker daemon running?" >&2; exit 1 ;; esac',
  locked: 'case "$1" in info) echo "permission denied while trying to connect to the Docker daemon socket" >&2; exit 1 ;; esac',
  'without Compose': 'case "$1 $2" in "info "*) exit 0 ;; "compose version") echo "docker: unknown command: docker compose" >&2; exit 1 ;; esac',
  'with Compose v1': 'case "$1 $2" in "info "*) exit 0 ;; "compose version") echo 1.29.2 ;; esac',
};
// Docker as it says how it runs, `options`, with the Compose `compose`.
const dockerWith = (compose, options = '[name=seccomp,profile=builtin name=cgroupns]') => `case "$1 $2" in "info --format") echo '${options}' ;; "info "*) exit 0 ;; "compose version") echo '${compose}' ;; esac`;

// A computer of the test's own, `name`: its home, and a PATH of `tools` beside the system's, each
// absent where `false`, a stand-in where a shell body, and this machine's where `true`; `system`
// what uname says. { home, bin, env }.
function computer(name, { system = 'Darwin', docker = DOCKER.running, node = true, npm = true, git = 'echo "git version 2.47.1"', more = {}, path = [] } = {}) {
  const home = join(folder, name, 'home');
  const bin = join(folder, name, 'bin');
  mkdirSync(home, { recursive: true });
  mkdirSync(bin, { recursive: true });
  for (const [tool, body] of Object.entries(more)) standIn(bin, tool, body);
  for (const tool of TOOLS.filter((one) => !(one in more))) {
    const at = located(tool);
    assert.ok(at, `this machine has no ${tool}`);
    symlinkSync(at, join(bin, tool));
  }
  standIn(bin, 'uname', `echo ${system}`);
  standIn(bin, 'sudo', 'exit 1');
  if (docker) standIn(bin, 'docker', docker);
  if (node === true) symlinkSync(process.execPath, join(bin, 'node'));
  else if (node) standIn(bin, 'node', node);
  if (npm === true) symlinkSync(realpathSync(located('npm')), join(bin, 'npm'));
  if (git) standIn(bin, 'git', git);
  const env = { HOME: home, PATH: [...path.map((one) => one.replace('~', home)), bin].join(':'), SHELL: '/bin/zsh', KONZILO_RELEASE_ADDRESS: address.address, KONZILO_SIGNING_PUBLIC_KEY: keyFile };
  return { home, bin, env };
}

// Runs `file` with `args` in `cwd` and `env`, while the address this process serves answers:
// { status, stdout, stderr }.
const run = (file, args, { cwd, env }) => new Promise((done, fail) => {
  const child = spawn(file, args, { cwd, env, stdio: ['ignore', 'pipe', 'pipe'] });
  const [out, err] = [[], []];
  child.stdout.on('data', (chunk) => out.push(chunk));
  child.stderr.on('data', (chunk) => err.push(chunk));
  child.on('error', fail);
  child.on('close', (status) => done({ status, stdout: Buffer.concat(out).toString('utf8'), stderr: Buffer.concat(err).toString('utf8') }));
});

// Runs the script, or the copy `script` of it, on `machine`, in its home.
const runScript = (machine, env = {}, script = SCRIPT) => run(join(machine.bin, 'sh'), [script], { cwd: machine.home, env: { ...machine.env, ...env } });

// A copy of the script that says it is of the release `release`, as that release's would.
function scriptOf(release) {
  const text = readFileSync(SCRIPT, 'utf8');
  const copy = text.replace(/^RELEASE=.*$/m, `RELEASE=${release}`);
  assert.notEqual(copy, text, 'the script names the release it is of');
  const file = join(folder, `konzilo-computer-${release}.sh`);
  writeFileSync(file, copy);
  return file;
}

// The launcher's files in the store `store`, by their names, as they are.
const launcherIn = (store) => Object.fromEntries(readdirSync(join(store, 'command')).sort().map((name) => [name, readFileSync(join(store, 'command', name), 'utf8')]));

// What `machine`'s stand-ins were asked, a line a run.
const asked = (machine) => (existsSync(join(machine.bin, 'asked')) ? readFileSync(join(machine.bin, 'asked'), 'utf8') : '');

// Whatever the script wrote below the home: nothing where it installed nothing.
const madeIn = (machine) => readdirSync(machine.home, { recursive: true });

test('carries the launcher, the public key, the major of Node and the release it is of as scripts/computer-script.js writes them', () => {
  assert.equal(readFileSync(SCRIPT, 'utf8'), written(readFileSync(SCRIPT, 'utf8')), 'run node scripts/computer-script.js');
  assert.match(readFileSync(SCRIPT, 'utf8'), new RegExp(`^NODE_MAJOR=${NODE_MAJOR}$`, 'm'));
  assert.match(readFileSync(SCRIPT, 'utf8'), new RegExp(`^RELEASE=${literally(RELEASE)}$`, 'm'));
});

test('is given in the guide with the release it is of and its SHA-256, which the release writes there', () => {
  const { version } = JSON.parse(readFileSync(join(CORE, 'package.json'), 'utf8'));
  const guide = readFileSync(join(CORE, 'compose/README.md'), 'utf8');
  const [, release, sum] = /releases\/download\/(v[^/]+)\/konzilo-computer\.sh &&\n {2}echo '([^']+) {2}konzilo-computer\.sh' \| shasum -a 256 -c - && sh konzilo-computer\.sh\n/.exec(guide) ?? assert.fail('no line in the guide');
  // Until a release carries the script, the guide gives the line as the release writes it.
  if (release === 'vX.Y.Z') {
    assert.equal(sum, '<its SHA-256>');
  } else {
    assert.equal(release, `v${version}`, 'docs/agents/release.md, step 3, writes the release and the sum');
    assert.match(sum, /^[0-9a-f]{64}$/);
  }
});

for (const system of ['Darwin', 'Linux']) {
  describe(`on ${system === 'Darwin' ? 'macOS' : 'Linux'}`, () => {
    const lacking = {
      Docker: { given: { docker: false }, says: system === 'Darwin' ? "Docker is not installed. Install Docker Desktop for Mac, and start it, as its makers' page says: https://docs.docker.com/desktop/setup/install/mac-install/\n" : "Docker is not installed. Install Docker Engine with its Compose plugin, and start it, as its makers' page for your distribution says: https://docs.docker.com/engine/install/\n" },
      Node: { given: { node: false, npm: false }, says: system === 'Darwin' ? `Node.js is not installed. Install Node.js ${NODE_MAJOR} or later, by its makers' page: https://nodejs.org/en/download\n` : `Node.js is not installed. Install Node.js ${NODE_MAJOR} or later, since your distribution's own may be older, by its makers' page: https://nodejs.org/en/download\n` },
      npm: { given: { npm: false }, says: "npm is not installed. Install Node.js again with npm, by its makers' page: https://nodejs.org/en/download\n" },
      Git: { given: { git: false }, says: system === 'Darwin' ? "Git is not installed. Install Apple's command line tools, which hold it, by xcode-select --install, or Git by its makers' page: https://git-scm.com/downloads/mac\n" : "Git is not installed. Install it by your system's package manager, or by its makers' page: https://git-scm.com/downloads/linux\n" },
    };
    for (const [tool, { given, says }] of Object.entries(lacking)) {
      test(`without ${tool}, names it, says how to install it, installs nothing and exits 1`, async () => {
        const machine = computer(`${system}-without-${tool}`, { system, ...given, path: ['~/.local/bin'] });
        const ran = await runScript(machine);
        assert.equal(ran.status, 1, ran.stderr);
        assert.ok(ran.stderr.includes(`konzilo-computer: ${says}`), ran.stderr);
        assert.match(ran.stderr, /^konzilo-computer: install what is missing, and run this script again; it installs none of them itself$/m);
        assert.deepEqual(madeIn(machine), []);
        assert.doesNotMatch(asked(machine), /^sudo /m);
      });
    }

    test('names Node older than the release pins, and each of several missing at once', async () => {
      const machine = computer(`${system}-old-node`, { system, node: 'echo v24.11.0', git: false });
      const ran = await runScript(machine);
      assert.equal(ran.status, 1);
      assert.match(ran.stderr, new RegExp(`^konzilo-computer: Node\\.js is 24\\.11\\.0, older than Konzilo needs\\. Install Node\\.js ${NODE_MAJOR} or later, `, 'm'));
      assert.match(ran.stderr, /^konzilo-computer: Git is not installed\./m);
    });

    for (const [state, says] of Object.entries({
      stopped: system === 'Darwin' ? /Docker is installed but does not answer\. Start Docker Desktop, and wait until it says it is running\./ : /Docker is installed but does not answer\. Start it, by sudo systemctl start docker, or as your system starts its services\./,
      locked: /Docker does not let you in\. Add yourself to the group docker, by sudo usermod -aG docker "\$USER", and sign in again; whoever is in that group can do on this computer what root does, as Docker's page says: https:\/\/docs\.docker\.com\/engine\/install\/linux-postinstall\/$/,
      'without Compose': /Docker's Compose v2, docker compose, is not installed\. Install Docker/,
      'with Compose v1': /Docker's Compose is 1\.29\.2, older than v2\. Install a newer one, Docker/,
    })) {
      test(`names Docker ${state}, and how to set it right`, async () => {
        const machine = computer(`${system}-docker-${state.replaceAll(' ', '-')}`, { system, docker: DOCKER[state] });
        const ran = await runScript(machine);
        assert.equal(ran.status, 1);
        assert.match(ran.stderr, new RegExp(`^konzilo-computer: ${says.source}`, 'm'));
      });
    }
  });
}

// The local copy these people get takes 2.24.4 (src/developer/person-overlay.js), and `konzilo up`
// refuses an older one.
test('names a Compose older than a local copy takes for this person, and for no other', async () => {
  const ROOTLESS = '[name=seccomp,profile=builtin name=rootless name=cgroupns]';
  const wants = (compose) => `konzilo-computer: Docker's Compose is ${compose}, and a local copy for your user on this computer takes 2.24.4 or later. Install a newer one, Docker Engine with its Compose plugin, as its makers' page for your distribution says: https://docs.docker.com/engine/install/\n`;
  const cases = [
    ['Linux', 1001, dockerWith('2.24.3'), '2.24.3'],
    ['Linux', 1001, dockerWith('v2.20.2+ds1'), 'v2.20.2+ds1'],
    ['Linux', 1001, dockerWith('2.24.4'), null],
    ['Linux', 1001, dockerWith('v2.24.10-desktop.1'), null],
    ['Linux', 1001, dockerWith('5.7.1'), null],
    ['Linux', 1001, dockerWith('2.dev'), null],
    ['Linux', 1000, dockerWith('2.24.3'), null],
    ['Linux', 1000, dockerWith('2.24.3', ROOTLESS), '2.24.3'],
    ['Linux', 1001, dockerWith('2.24.3', '[name=userns]'), null],
    ['Darwin', 501, dockerWith('2.24.3'), null],
  ];
  for (const [at, [system, uid, docker, refused]] of cases.entries()) {
    // Without Git each stops all the same, before it installs anything.
    const ran = await runScript(computer(`compose-${at}`, { system, docker, git: false, more: { id: `echo ${uid}` } }));
    const said = JSON.stringify(cases[at]);
    assert.equal(ran.status, 1, said);
    if (refused) assert.ok(ran.stderr.includes(wants(refused)), `${said}: ${ran.stderr}`);
    else assert.doesNotMatch(ran.stderr, /Compose/, said);
  }
});

test('on Linux, names the system\'s package manager for Git and npm where it has one', async () => {
  const machine = computer('linux-apt', { system: 'Linux', npm: false, git: false, more: { 'apt-get': 'exit 0' } });
  const ran = await runScript(machine);
  assert.equal(ran.status, 1);
  assert.match(ran.stderr, /Git is not installed\. Install it by sudo apt-get install git, or by its makers' page: /);
  assert.match(ran.stderr, /npm is not installed\. Install it beside your system's Node\.js, by sudo apt-get install npm, or Node\.js again with npm, by its makers' page: /);
  assert.doesNotMatch(asked(machine), /^(sudo|apt-get) /m);
});

test('keeps each URL in its messages last on its line, with no punctuation after it, for every URL it holds', async () => {
  const machines = [
    ['Darwin', { docker: false, node: false, npm: false, git: false }],
    ['Linux', { docker: false, node: false, npm: false, git: false }],
    ['Darwin', { docker: DOCKER['with Compose v1'], node: false, npm: false, more: { brew: 'exit 0' } }],
    ['Linux', { docker: DOCKER.locked, npm: false, git: false, more: { 'apt-get': 'exit 0' } }],
    ['Linux', { docker: DOCKER['without Compose'], node: 'echo v24.11.0' }],
  ];
  const seen = new Set();
  for (const [at, [system, given]] of machines.entries()) {
    const ran = await runScript(computer(`urls-${at}`, { system, ...given }));
    assert.equal(ran.status, 1, ran.stderr);
    for (const line of ran.stderr.split('\n')) {
      for (const { 0: url, index } of line.matchAll(/https?:\/\/\S+/g)) {
        seen.add(url);
        assert.equal(index + url.length, line.length, `the URL ends its line: ${line}`);
        assert.match(url, /[\w/]$/, `no punctuation after the URL: ${line}`);
      }
    }
  }
  const own = readFileSync(SCRIPT, 'utf8').split('# <<< Written by scripts/computer-script.js.')[1];
  assert.deepEqual([...seen].sort(), [...new Set(own.match(/https?:\/\/[^\s'"]+/g))].sort(), 'each URL the script holds is in a message these machines are given');
});

test('refuses to run as root', async () => {
  const machine = computer('root', { more: { id: 'echo 0' } });
  const ran = await runScript(machine);
  assert.equal(ran.status, 1);
  assert.equal(ran.stderr, 'konzilo-computer: run it as yourself, not as root or by sudo: it installs Konzilo\'s command for you alone, in a folder of yours\n');
  assert.deepEqual(madeIn(machine), []);
});

test('where no folder on the PATH is the person\'s own, says which line to add, and exits 1', async () => {
  const machine = computer('no-folder', { path: ['/usr/local/nowhere'] });
  const ran = await runScript(machine);
  assert.equal(ran.status, 1);
  assert.match(ran.stderr, /^konzilo-computer: Konzilo's command goes in a folder of yours on your PATH, and your PATH has none\. Add this line to ~\/\.zshrc, open a new terminal, and run this script again:\n\n {4}export PATH="\$HOME\/\.local\/bin:\$PATH"\n\n$/m);
  assert.deepEqual(madeIn(machine), []);
  const bash = await runScript(machine, { SHELL: '/bin/bash' });
  assert.match(bash.stderr, /Add this line to ~\/\.bash_profile/);
});

describe('with all four', () => {
  for (const system of ['Darwin', 'Linux']) {
    test(`on ${system === 'Darwin' ? 'macOS' : 'Linux'}, installs the command without sudo in the person's ~/.local/bin, which runs the newest release, and run again brings it up to the newest release`, async () => {
      const machine = computer(`${system}-all`, { system, path: ['~/.local/bin'] });
      const newest = address.published.at(-1).slice(1);
      const ran = await runScript(machine);
      assert.equal(ran.status, 0, ran.stderr);
      const command = join(machine.home, '.local', 'bin', 'konzilo');
      assert.match(ran.stderr, new RegExp(`^konzilo-computer: Konzilo's command is installed, ${command.replaceAll('.', '\\.')}\\. Outside a site's folder it runs Konzilo ${newest.replaceAll('.', '\\.')}, the newest release;`, 'm'));
      assert.equal(statSync(command).mode & 0o777, 0o755);
      assert.doesNotMatch(asked(machine), /^sudo /m);
      const store = join(machine.home, '.local', 'share', 'konzilo');
      assert.ok(existsSync(join(store, 'command', 'main.js')));
      assert.equal(readFileSync(join(store, 'command', 'image-signing-key.pub'), 'utf8'), readFileSync(join(CORE, 'compose/image-signing-key.pub'), 'utf8'));
      assert.equal(readFileSync(join(store, 'command', 'release'), 'utf8'), `${RELEASE}\n`, 'the release the launcher is of, beside it');

      // In a site's folder, the command runs the newest release of the site's major.
      const site = join(machine.home, 'beacon');
      mkdirSync(site);
      writeFileSync(join(site, 'package.json'), '{"name":"beacon","engines":{"konzilo":"0.43"}}');
      const inSite = await run(command, ['dev'], { cwd: site, env: machine.env });
      assert.equal(inSite.status, 0, inSite.stderr);
      assert.equal(JSON.parse(inSite.stdout).version, '0.43.0');
      assert.equal(JSON.parse(inSite.stdout).env.KONZILO_SITE_DIR, site);

      makeRelease({ folder: releases, version: `0.44.${system === 'Darwin' ? 1 : 2}`, key });
      address.publish(`v0.44.${system === 'Darwin' ? 1 : 2}`);
      const again = await runScript(machine);
      assert.equal(again.status, 0, again.stderr);
      assert.match(again.stderr, new RegExp(`it runs Konzilo 0\\.44\\.${system === 'Darwin' ? 1 : 2}, the newest release;`));
    });
  }

  test('never puts back an older launcher than the one installed, saying so, and takes the same release\'s or a later one\'s', async () => {
    const machine = computer('older-script', { path: ['~/.local/bin'] });
    const store = join(machine.home, '.local', 'share', 'konzilo');
    const command = join(machine.home, '.local', 'bin', 'konzilo');
    const later = scriptOf('99.0.0');
    const first = await runScript(machine, {}, later);
    assert.equal(first.status, 0, first.stderr);
    assert.equal(readFileSync(join(store, 'command', 'release'), 'utf8'), '99.0.0\n');
    const [launcher, line] = [launcherIn(store), readFileSync(command, 'utf8')];
    const older = await runScript(machine);
    assert.equal(older.status, 1);
    assert.equal(older.stderr, `konzilo-computer: the launcher in ${store}/command is of Konzilo 99.0.0, newer than this script, which is of Konzilo ${RELEASE}, and stays as it is: run the script of Konzilo 99.0.0 or a later release instead\n`);
    assert.deepEqual(launcherIn(store), launcher);
    assert.equal(readFileSync(command, 'utf8'), line);
    const same = await runScript(machine, {}, later);
    assert.equal(same.status, 0, same.stderr);
    const newer = await runScript(machine, {}, scriptOf('99.0.1'));
    assert.equal(newer.status, 0, newer.stderr);
    assert.equal(readFileSync(join(store, 'command', 'release'), 'utf8'), '99.0.1\n');
  });

  test('puts the command in another folder of the person\'s own on the PATH where ~/.local/bin is not on it, and never over a konzilo that is not its own', async () => {
    const machine = computer('elsewhere', { path: ['~/tools/bin'] });
    const ran = await runScript(machine);
    assert.equal(ran.status, 0, ran.stderr);
    assert.ok(existsSync(join(machine.home, 'tools', 'bin', 'konzilo')));
    assert.ok(!existsSync(join(machine.home, '.local', 'bin')));
    const other = computer('taken', { path: ['~/.local/bin'] });
    mkdirSync(join(other.home, '.local', 'bin'), { recursive: true });
    writeFileSync(join(other.home, '.local', 'bin', 'konzilo'), '#!/bin/sh\necho mine\n', { mode: 0o755 });
    const refused = await runScript(other);
    assert.equal(refused.status, 1);
    assert.match(refused.stderr, /konzilo is there already, and is not Konzilo's command as this script installs it: move it away, and run this script again$/m);
    assert.equal(readFileSync(join(other.home, '.local', 'bin', 'konzilo'), 'utf8'), '#!/bin/sh\necho mine\n');
  });
});
