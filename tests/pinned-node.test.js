// The Node the tests run on (scripts/pinned-node.js): the one versions.env pins, whichever Node
// started the command, chosen among those installed, else fetched once from Node's makers and
// checked before anything of it runs, and taken by everything the command starts, so that a Node
// an updater replaces under a run ends nothing of it. A download is a stand-in's here, and a
// computer's other Nodes are copies of the one the tests run on.

import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { chmodSync, constants, copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { chosenNode, fetchNode, stableNodes, sumOf, updaterOf } from '../scripts/pinned-node.js';

const core = fileURLToPath(new URL('../', import.meta.url));
const VERSION = process.versions.node;
const HERE = `${process.platform}-${process.arch}`;

// A folder of the test's own, by its real path, as a Node says where it runs from.
const inFolder = async (work) => {
  const folder = realpathSync(mkdtempSync(join(realpathSync(tmpdir()), 'konzilo-pinned-node-')));
  try {
    return await work(folder);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
};

// A Node of its own under `folder`, a copy of the one the tests run on, with an npm beside it that
// says which Node runs it: its program.
const nodeIn = (folder) => {
  const bin = join(folder, 'bin');
  mkdirSync(bin, { recursive: true });
  copyFileSync(process.execPath, join(bin, 'node'), constants.COPYFILE_FICLONE);
  chmodSync(join(bin, 'node'), 0o755);
  // Homebrew's Node keeps the most of itself in a library beside it.
  const lib = join(dirname(process.execPath), '../lib');
  for (const name of existsSync(lib) ? readdirSync(lib).filter((one) => one.startsWith('libnode.')) : []) {
    mkdirSync(join(folder, 'lib'), { recursive: true });
    copyFileSync(join(lib, name), join(folder, 'lib', name), constants.COPYFILE_FICLONE);
  }
  writeFileSync(join(bin, 'npm'), '#!/usr/bin/env node\nconsole.log(process.execPath);\n', { mode: 0o755 });
  return join(bin, 'node');
};

// A stand-in for a Node of `version`, a script that says it is one, and writes a line into `log`
// each time it runs.
const standIn = (path, { version = VERSION, log = '/dev/null', exit = 0 } = {}) => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `#!/bin/sh\necho ran >>'${log}'\nprintf '["v${version}","%s"]\\n' "$0"\nexit ${exit}\n`, { mode: 0o755 });
  return path;
};

// A checkout with the core's own command for the tests, the pin at the version the tests run on,
// and `tests`, each file's text by its name.
const checkoutIn = (folder, tests) => {
  for (const path of ['scripts/test.js', 'scripts/pinned-node.js', 'scripts/alive.js', 'scripts/pins.js', 'scripts/versions', 'src/node-exit.js']) {
    mkdirSync(dirname(join(folder, path)), { recursive: true });
    copyFileSync(join(core, path), join(folder, path));
  }
  writeFileSync(join(folder, 'package.json'), '{ "type": "module" }\n');
  writeFileSync(join(folder, 'versions.env'), `NODE_RELEASE=${VERSION}\n`);
  mkdirSync(join(folder, 'tests'));
  for (const [name, text] of Object.entries(tests)) writeFileSync(join(folder, 'tests', name), text);
  return folder;
};

const run = (program, args, { cwd, env }) => spawnSync(program, args, { cwd, env, encoding: 'utf8', timeout: 60_000 });

// The same with this process answering meanwhile, as the stand-in for Node's makers.
const runBeside = (program, args, { cwd, env }) => new Promise((done) => {
  const child = spawn(program, args, { cwd, env, stdio: ['ignore', 'pipe', 'pipe'] });
  const said = { stdout: '', stderr: '' };
  for (const stream of ['stdout', 'stderr']) child[stream].on('data', (chunk) => { said[stream] += chunk; });
  child.on('close', (status) => done({ status, ...said }));
});

// The Node that started the run goes while the run is on, as an updater takes it away: its folder
// removed, or its program left there and unable to start, as where a library of its own is gone.
for (const [what, goes] of [
  ['removed', "rmSync(process.env.STARTED, { recursive: true });"],
  ['left unable to start, exit 134', "rmSync(`${process.env.STARTED}/bin/node`); writeFileSync(`${process.env.STARTED}/bin/node`, '#!/bin/sh\\nexit 134\\n', { mode: 0o755 });"],
]) {
  test(`a run goes on to its end once the Node that started it, first on the PATH, is ${what}`, () => inFolder((folder) => {
    const started = join(folder, 'Cellar/node/1');
    nodeIn(started);
    const pinned = nodeIn(join(folder, 'own', `v${VERSION}-${HERE}`));
    const checkout = checkoutIn(join(folder, 'checkout'), {
      'a.test.js': `import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { rmSync, writeFileSync } from 'node:fs';
import { test } from 'node:test';
test('everything started from now on starts', () => {
  ${goes}
  writeFileSync(process.env.GONE, '');
  for (const [program, ...args] of [[process.execPath, '-p', 'process.execPath'], ['node', '-p', 'process.execPath'], ['npm']]) {
    const { status, stdout, error } = spawnSync(program, args, { encoding: 'utf8' });
    assert.deepEqual([error?.code, status, stdout?.trim()], [undefined, 0, process.env.PINNED], program);
  }
});
`,
      // More files than run at a time, so that some start only once the Node is gone.
      ...Object.fromEntries(['b', 'c', 'd', 'e', 'f'].map((name) => [`${name}.test.js`, `import { existsSync } from 'node:fs';
import { test } from 'node:test';
import { setTimeout } from 'node:timers/promises';
test('${name}', async () => { while (!existsSync(process.env.GONE)) await setTimeout(20); });
`])),
    });
    const env = { PATH: `${started}/bin:/usr/bin:/bin`, HOME: folder, TMPDIR: folder, KONZILO_NODE_FOLDER: join(folder, 'own'), STARTED: started, PINNED: pinned, GONE: join(folder, 'gone') };
    const { status, stdout, stderr } = run(join(started, 'bin/node'), ['scripts/test.js'], { cwd: checkout, env });
    assert.equal(status, 0, `${stdout}${stderr}`);
    assert.match(stdout, /^ℹ pass 6$/m);
    assert.equal(stdout.split('\n')[0], `node: this run is on v${VERSION}, the pin, in Konzilo's own folder: ${pinned}`);
  }));
}

test('chooses the Node on the PATH where it is the pin and no updater\'s, then a version manager\'s, then the one in Konzilo\'s own folder, and none where there is none', () => inFolder((home) => {
  const own = standIn(join(home, '.konzilo/node', `v26.15.0-${HERE}`, 'bin/node'), { version: '26.15.0' });
  const managed = standIn(join(home, '.nvm/versions/node/v26.15.0/bin/node'), { version: '26.15.0' });
  const onPath = standIn(join(home, 'tools/bin/node'), { version: '26.15.0' });
  const brewed = standIn(join(home, 'Cellar/node/26.15.0/bin/node'), { version: '26.15.0' });
  mkdirSync(join(home, 'homebrew-bin'));
  symlinkSync(brewed, join(home, 'homebrew-bin/node'));
  const newer = standIn(join(home, 'newer/bin/node'), { version: '26.16.0' });
  const broken = standIn(join(home, 'broken/bin/node'), { version: '26.15.0', exit: 134 });
  const chosen = (first, env = {}) => chosenNode({ pin: '26.15.0', home, env: { PATH: `${dirname(first)}:/usr/bin:/bin`, ...env } });
  assert.deepEqual(chosen(onPath), { path: onPath, version: 'v26.15.0', from: 'on the PATH' });
  for (const passedOver of [brewed, newer, broken]) assert.deepEqual(chosen(passedOver), { path: managed, version: 'v26.15.0', from: "a version manager's" }, passedOver);
  rmSync(managed);
  assert.deepEqual(chosen(newer), { path: own, version: 'v26.15.0', from: "in Konzilo's own folder" });
  assert.equal(chosen(newer, { KONZILO_NODE_FOLDER: join(home, 'elsewhere') }), null);
  // The setting goes before them all, whatever its version, by a path or by a name on the PATH.
  assert.deepEqual(chosen(onPath, { KONZILO_NODE: newer }), { path: newer, version: 'v26.16.0', from: 'named by KONZILO_NODE' });
  assert.deepEqual(chosen(newer, { KONZILO_NODE: 'node' }), { path: newer, version: 'v26.16.0', from: 'named by KONZILO_NODE' });
  assert.throws(() => chosen(onPath, { KONZILO_NODE: broken }), /KONZILO_NODE names .*broken\/bin\/node, which is no Node that runs/);
}));

test('finds a Node of the pin installed apart from any updater, by the version managers\' own folders, and knows Homebrew\'s', () => {
  const there = new Set(['/home/me/.nvm/versions/node/v26.15.0/bin/node', '/home/me/.local/share/fnm/node-versions/v26.15.0/installation/bin/node']);
  assert.deepEqual(stableNodes('26.15.0', { home: '/home/me', exists: (path) => there.has(path) }), [...there]);
  assert.deepEqual(stableNodes(null, { home: '/home/me', exists: () => true }), []);
  for (const path of ['/opt/homebrew/Cellar/node/26.15.1_1/bin/node', '/usr/local/Cellar/node/26.15.1/bin/node', '/home/linuxbrew/.linuxbrew/bin/node']) assert.equal(updaterOf(path), 'Homebrew', path);
  assert.equal(updaterOf('/usr/local/bin/node'), null);
});

// A stand-in for Node's makers: serves an archive of a Node of 26.15.0 for this computer, whose
// program is a stand-in that writes into `log` when it runs, and counts what is asked of it. The
// first `cut` answers end half way.
const makersIn = async (folder, { cut = 0 } = {}) => {
  const name = `node-v26.15.0-${HERE}`;
  const log = join(folder, 'ran.log');
  standIn(join(folder, 'made', name, 'bin/node'), { version: '26.15.0', log });
  // Enough that an answer cut half way holds a part of it.
  writeFileSync(join(folder, 'made', name, 'filling'), Buffer.alloc(300_000).map(() => Math.floor(Math.random() * 256)));
  assert.equal(spawnSync('tar', ['-czf', join(folder, 'archive.tar.gz'), '-C', join(folder, 'made'), name]).status, 0);
  const archive = readFileSync(join(folder, 'archive.tar.gz'));
  const asked = [];
  const server = createServer((request, response) => {
    asked.push(request.url);
    response.writeHead(200, { 'content-length': archive.length });
    if (asked.length > cut) response.end(archive);
    else response.write(archive.subarray(0, archive.length / 2), () => setTimeout(() => response.destroy(), 50));
  }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  return {
    asked,
    log,
    from: `http://127.0.0.1:${server.address().port}/dist`,
    sum: createHash('sha256').update(archive).digest('hex'),
    path: `/dist/v26.15.0/${name}.tar.gz`,
    close: () => server.close(),
  };
};

const withMakers = (options, work) => inFolder(async (folder) => {
  const makers = await makersIn(folder, options);
  try {
    return await work({ makers, folder, own: join(folder, 'own') });
  } finally {
    makers.close();
  }
});

test('fetches the pin once from its makers into a folder of its own, and keeps nothing else there', () => withMakers({}, async ({ makers, own }) => {
  const fetched = await fetchNode({ pin: '26.15.0', sum: makers.sum, folder: own, from: makers.from });
  assert.equal(fetched, join(own, `v26.15.0-${HERE}`, 'bin/node'));
  assert.deepEqual(makers.asked, [makers.path]);
  assert.deepEqual(readdirSync(own), [`v26.15.0-${HERE}`]);
}));

test('refuses an archive with another checksum than versions.env holds, runs nothing of it and keeps nothing of it', () => withMakers({}, async ({ makers, own }) => {
  const wrong = 'a'.repeat(64);
  await assert.rejects(fetchNode({ pin: '26.15.0', sum: wrong, folder: own, from: makers.from }), (error) => {
    assert.equal(error.refused, true);
    assert.match(error.message, new RegExp(`${makers.sum}.*${wrong}`));
    return true;
  });
  assert.equal(existsSync(makers.log), false, 'nothing of it ran');
  assert.deepEqual(readdirSync(own), []);
}));

test('makes a fetch cut short again, at once or at the next run, and takes nothing of it for whole', () => withMakers({ cut: 1 }, async ({ makers, own }) => {
  // One cut short by a run that was killed: what it left is under another name, and goes.
  const gone = spawnSync(process.execPath, ['-p', 'process.pid'], { encoding: 'utf8' }).stdout.trim();
  standIn(join(own, `fetching-${gone}-x`, `node-v26.15.0-${HERE}`, 'bin/node'), { version: '26.15.0', log: makers.log });
  assert.equal(chosenNode({ pin: '26.15.0', home: own, env: { PATH: '/usr/bin:/bin', KONZILO_NODE_FOLDER: own } }), null);
  // One cut short by the network.
  const fetched = await fetchNode({ pin: '26.15.0', sum: makers.sum, folder: own, from: makers.from });
  assert.deepEqual(makers.asked, [makers.path, makers.path]);
  assert.ok(existsSync(fetched));
  assert.deepEqual(readdirSync(own), [`v26.15.0-${HERE}`]);
}));

test('gives up a fetch cut short time after time, leaving nothing, and puts a whole Node in the place of one that does not run', () => withMakers({ cut: 3 }, async ({ makers, own }) => {
  await assert.rejects(fetchNode({ pin: '26.15.0', sum: makers.sum, folder: own, from: makers.from }), (error) => !error.refused);
  assert.equal(makers.asked.length, 3);
  assert.deepEqual(readdirSync(own), []);
  standIn(join(own, `v26.15.0-${HERE}`, 'bin/node'), { version: '26.15.0', exit: 134 });
  await fetchNode({ pin: '26.15.0', sum: makers.sum, folder: own, from: makers.from });
  assert.equal(chosenNode({ pin: '26.15.0', home: own, env: { PATH: '/usr/bin:/bin', KONZILO_NODE_FOLDER: own } }).from, "in Konzilo's own folder");
}));

// A command as the core's own are, which takes its Node in one line at its start, from the
// stand-in makers, then says which Node it runs on and which it starts by name.
const commandIn = (folder, { from, sum }) => {
  const file = join(folder, 'command.js');
  writeFileSync(file, `import { spawnSync } from 'node:child_process';
import { onPinnedNode } from ${JSON.stringify(new URL('../scripts/pinned-node.js', import.meta.url).href)};
await onPinnedNode(${JSON.stringify({ from, pins: { NODE_RELEASE: '26.15.0', [`NODE_${HERE.replace('-', '_').toUpperCase()}_SHA256`]: `26.15.0-${sum}` } })});
console.log('went on, on', process.execPath, 'with', JSON.parse(process.env.KONZILO_RUN_NODE).path);
if (process.argv[2] === 'outer') spawnSync(process.execPath, [process.argv[1], 'inner'], { stdio: 'inherit' });
`);
  return file;
};

test('two commands that start at once each run on the Node they fetched, and the next fetches nothing', () => withMakers({}, async ({ makers, folder, own }) => {
  const command = commandIn(folder, makers);
  const env = { PATH: '/usr/bin:/bin', HOME: folder, KONZILO_NODE_FOLDER: own };
  const started = () => runBeside(process.execPath, [command], { env });
  // The stand-in Node answers as one that runs, with its own words, whatever it is given to run.
  for (const { status, stdout, stderr } of await Promise.all([started(), started()])) {
    const said = `${stdout}${stderr}`;
    assert.equal(status, 0, said);
    assert.match(said, /^node: fetching v26\.15\.0, .* from http:\/\/127\.0\.0\.1/);
    assert.match(said, new RegExp(`^\\["v26\\.15\\.0","${own}/v26\\.15\\.0-${HERE}/bin/node"\\]$`, 'm'));
  }
  assert.deepEqual(readdirSync(own), [`v26.15.0-${HERE}`]);
  const asked = makers.asked.length;
  assert.equal((await started()).status, 0);
  assert.equal(makers.asked.length, asked, 'the next run fetched nothing');
}));

test('a command stops at a wrong checksum, saying both, and goes on with the Node that started it where the makers do not answer', () => withMakers({}, async ({ makers, folder, own }) => {
  const env = { PATH: '/usr/bin:/bin', HOME: folder, KONZILO_NODE_FOLDER: own };
  const refused = await runBeside(process.execPath, [commandIn(folder, { ...makers, sum: 'b'.repeat(64) })], { env });
  assert.equal(refused.status, 1);
  assert.match(refused.stderr, new RegExp(`^node: .*${makers.sum}.*${'b'.repeat(64)}`, 'm'));
  assert.doesNotMatch(refused.stdout, /went on/);
  makers.close();
  const away = await runBeside(process.execPath, [commandIn(folder, makers), 'outer'], { env });
  assert.equal(away.status, 0, away.stderr);
  const lines = away.stdout.split('\n').filter((line) => line.startsWith('node: this run'));
  assert.equal(lines.length, 1, 'said once, and not by what the command starts');
  assert.match(lines[0], new RegExp(`^node: this run is on v${VERSION.replaceAll('.', '\\.')} at ${process.execPath}, which started it, since no Node of the pin, 26\\.15\\.0, .* could not be fetched \\(ECONNREFUSED\\)`));
  assert.equal(away.stdout.match(/^node: fetching/gm).length, 1, 'what it starts fetches nothing either');
  assert.equal(away.stdout.match(/^went on, on /gm).length, 2);
}));

test('a command stops at a versions.env that its one reader refuses, or that pins no Node, in that reader\'s words', () => inFolder((folder) => {
  const checkout = checkoutIn(join(folder, 'checkout'), { 'a.test.js': "import { test } from 'node:test';\ntest('ran', () => {});\n" });
  const env = { PATH: process.env.PATH, HOME: folder, TMPDIR: folder, KONZILO_NODE_FOLDER: join(folder, 'own') };
  for (const [text, says] of [
    [`NODE_RELEASE=${VERSION}\nNODE RELEASE\n`, /versions\.env:2: not KEY=value: NODE RELEASE/],
    [`NODE_RELEASE=${VERSION}\nNODE_RELEASE=${VERSION}\n`, /versions\.env:2: NODE_RELEASE is pinned twice/],
    ['FORGEJO=16.0.0\n', /versions\.env pins no NODE_RELEASE/],
  ]) {
    writeFileSync(join(checkout, 'versions.env'), text);
    const { status, stdout, stderr } = run(process.execPath, ['scripts/test.js'], { cwd: checkout, env });
    assert.deepEqual([status, stdout], [2, ''], stderr);
    assert.match(stderr, says);
  }
}));

test('a Node too old to hand its own process over runs the command as another, and ends as it ends', () => inFolder((folder) => {
  const other = nodeIn(join(folder, 'other'));
  const command = join(folder, 'command.js');
  writeFileSync(command, `import { onPinnedNode } from ${JSON.stringify(new URL('../scripts/pinned-node.js', import.meta.url).href)};\nawait onPinnedNode();\nconsole.log(process.execPath, ...process.argv.slice(2));\nprocess.exit(3);\n`);
  const done = run(process.execPath, ['--import=data:text/javascript,delete process.execve', command, 'given'], { env: { PATH: process.env.PATH, HOME: folder, KONZILO_NODE: other } });
  assert.equal(done.status, 3, done.stderr);
  assert.equal(done.stdout.split('\n')[1], `${other} given`);
}));

test('each of the commands takes its Node first of all, and says which where a setting names another than the pin', () => inFolder((folder) => {
  const other = nodeIn(join(folder, 'other'));
  const file = join(folder, 'one.test.js');
  writeFileSync(file, `import assert from 'node:assert/strict';\nimport { test } from 'node:test';\ntest('one', () => assert.equal(process.execPath, ${JSON.stringify(other)}));\n`);
  const env = { PATH: process.env.PATH, HOME: folder, TMPDIR: folder, KONZILO_NODE: other, KONZILO_TURN_FOLDER: join(folder, 'turn'), KONZILO_GATE_REPORTS: join(folder, 'reports') };
  for (const [command, args, status] of [
    ['test', [file], 0],
    ['acceptance', [file], 0],
    ['gate', ['--no-such-option'], 2],
    ['repeat', [], 2],
    ['server', ['--no-such-option'], 2],
    ['images', [], 1],
  ]) {
    const done = run(process.execPath, [join(core, `scripts/${command}.js`), ...args], { cwd: folder, env });
    assert.equal(done.status, status, `${command}: ${done.stdout}${done.stderr}`);
    assert.match(done.stdout.split('\n')[0], new RegExp(`^node: this run is on v${VERSION.replaceAll('.', '\\.')}, (not )?the pin, named by KONZILO_NODE: ${other}$`), command);
  }
}));

test('runs any other command on the Node the tests run on, and ends as it ends', () => inFolder((folder) => {
  const other = nodeIn(join(folder, 'other'));
  const env = { PATH: process.env.PATH, HOME: folder, KONZILO_NODE: other };
  const on = (...args) => run(process.execPath, [join(core, 'scripts/pinned-node.js'), ...args], { env });
  const npm = on('npm');
  assert.deepEqual([npm.status, npm.stdout.split('\n')[1]], [0, other]);
  assert.equal(on('sh', '-c', 'exit 5').status, 5);
  assert.equal(on('no-such-program').status, 127);
  assert.match(on().stderr, /^usage: node scripts\/pinned-node\.js <command>/);
}));

// Here, where this process holds the Node as it is, and where it hands it over to one of its own.
for (const [how, before] of [['', []], [', also through a Node too old to hand its own process over', ['--import=data:text/javascript,delete process.execve']]]) {
  test(`a signal to it reaches the command it runs, whose end is its own${how}`, () => inFolder(async (folder) => {
    const env = { PATH: process.env.PATH, HOME: folder, KONZILO_NODE: how ? nodeIn(join(folder, 'other')) : process.execPath };
    // The command says that it is there, then waits, and tells of each signal it gets.
    const signalled = async (signal, command) => {
      const child = spawn(process.execPath, [...before, join(core, 'scripts/pinned-node.js'), process.execPath, '-e', `${command}; console.log('there', process.pid); setInterval(() => {}, 1000);`], { env, stdio: ['ignore', 'pipe', 'ignore'] });
      let said = '';
      const closed = once(child, 'close');
      child.stdout.on('data', (chunk) => {
        if (!said.includes('there') && `${said}${chunk}`.includes('there')) child.kill(signal);
        said += chunk;
      });
      const late = setTimeout(() => {
        try {
          process.kill(Number(/there (\d+)/.exec(said)?.[1]), 'SIGKILL');
        } catch {}
      }, 10_000);
      const [status] = await once(child, 'exit');
      const ended = Date.now();
      // Its output closes with the last process that holds it, the command's.
      await closed;
      clearTimeout(late);
      return { status, said: said.split('\n').slice(2).join(' ').trim(), left: Date.now() - ended > 1000 };
    };
    for (const signal of ['SIGTERM', 'SIGINT', 'SIGHUP']) {
      assert.deepEqual(await signalled(signal, `process.on('${signal}', () => { console.log('${signal}'); setTimeout(() => process.exit(7), 100); })`), { status: 7, said: signal, left: false });
    }
    assert.deepEqual(await signalled('SIGTERM', ''), { status: 143, said: '', left: false });
  }));
}

// The checksums beside the pin, one for each system a Node is fetched for, each named by the
// release it is of, so that a raised pin without them fails here and not at a contributor's.
test('versions.env holds the checksum of the pinned release\'s archive for macOS and Linux, on arm64 and x64', () => {
  const pins = Object.fromEntries(spawnSync('sh', [join(core, 'scripts/versions')], { encoding: 'utf8' }).stdout.trim().split('\n').map((line) => line.split(/=(.*)/s)));
  const sums = [['darwin', 'arm64'], ['darwin', 'x64'], ['linux', 'arm64'], ['linux', 'x64']].map(([platform, arch]) => {
    const sum = sumOf(pins, { platform, arch });
    assert.match(sum ?? '', /^[0-9a-f]{64}$/, `NODE_${platform}_${arch}_SHA256`.toUpperCase());
    return sum;
  });
  assert.equal(new Set(sums).size, 4);
  assert.equal(sumOf({ ...pins, NODE_RELEASE: '26.99.0' }, { platform: 'linux', arch: 'x64' }), null, 'a checksum of another release is none');
});
