// What a Node process records of what it reaches of the core (scripts/reach-recorder.js): the
// modules it loads, by import and by require, the files it reads, looks at or looks for, the
// folders it lists, the programs it starts, and what it cannot follow; a manifest only where the
// core's own code reads it, and nothing at all where npm copies the core into a site.

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { copying, dockerLines, siteLines, spawnedLines, treePathOf } from '../scripts/reach-recorder.js';

const recorder = fileURLToPath(new URL('../scripts/reach-recorder.js', import.meta.url));

// A tree of `files`, each path and its text, in a folder of its own.
const tree = (files) => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), `konzilo-reach-${process.pid}-`)));
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(join(root, path, '..'), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  return root;
};

// The lines every process of a run of `script` in `root` recorded, each process's apart.
const recorded = (root, script, { cwd = root, roots = root, headers = false } = {}) => {
  const folder = join(root, '..', `${root.split('/').at(-1)}-records`);
  mkdirSync(folder, { recursive: true });
  const env = { ...process.env, KONZILO_REACH: folder, KONZILO_REACH_ROOTS: roots, NODE_OPTIONS: `--import=${pathToFileURL(recorder).href}` };
  try {
    execFileSync(process.execPath, [script], { cwd, env, stdio: 'pipe' });
    return readdirSync(folder).map((name) => readFileSync(join(folder, name), 'utf8').split('\n').filter((line) => line && (headers || !line.startsWith('#'))));
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
};

test('the paths of the tree a process reaches, under its roots or a site\'s copy of the core, and nothing under node_modules', () => {
  assert.equal(treePathOf('/clone/src/a.js', ['/clone']), 'src/a.js');
  assert.equal(treePathOf('/clone', ['/clone']), '.');
  assert.equal(treePathOf('/konzilo/src/a.js', ['/konzilo', '/clone']), 'src/a.js');
  assert.equal(treePathOf('/work/site/node_modules/@konzilo/core/src/astro/x.astro', ['/clone']), 'src/astro/x.astro');
  assert.equal(treePathOf('/clone/node_modules/vite/index.js', ['/clone']), null);
  assert.equal(treePathOf('/work/site/node_modules/@konzilo/core/node_modules/x/y.js', ['/clone']), null);
  assert.equal(treePathOf('/clone-other/src/a.js', ['/clone']), null);
  assert.equal(treePathOf('/tmp/site/src/a.js', ['/clone']), null);
  assert.equal(treePathOf('relative/a.js', ['/clone']), null);
});

test('a process records the modules it loads, the files it reads or looks for, and the folders it lists', () => {
  const root = tree({
    'package.json': JSON.stringify({ name: 'core', version: '1.0.0', type: 'module' }),
    'src/main.js': [
      "import { createRequire } from 'node:module';",
      "import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';",
      "import { readFile } from 'node:fs/promises';",
      "import { a } from './a.js';",
      'const require = createRequire(import.meta.url);',
      "require('./b.cjs');",
      "readFileSync(new URL('./rules.json', import.meta.url));",
      "await readFile(new URL('./later.txt', import.meta.url));",
      "readdirSync(new URL('./migrations', import.meta.url));",
      "existsSync(new URL('./missing.js', import.meta.url));",
      "statSync('/');",
      "JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));",
      "await import('../node_modules/dep/index.js');",
    ].join('\n'),
    'src/a.js': 'export const a = 1;\n',
    'src/b.cjs': 'module.exports = 2;\n',
    'src/rules.json': '{}',
    'src/later.txt': 'later',
    'src/migrations/0001.js': '',
    'src/unread.js': '',
    // A dependency that reads the core's manifest, as a resolver does.
    'node_modules/dep/package.json': JSON.stringify({ name: 'dep', type: 'module' }),
    'node_modules/dep/index.js': "import { readFileSync } from 'node:fs';\nreadFileSync(new URL('../../package.json', import.meta.url));\nreadFileSync(new URL('../../src/read-by-dep.txt', import.meta.url));\n",
    'src/read-by-dep.txt': 'x',
  });
  try {
    const [lines] = recorded(root, 'src/main.js');
    for (const line of ['f src/main.js', 'f src/a.js', 'f src/b.cjs', 'f src/rules.json', 'f src/later.txt', 'd src/migrations', 'f src/missing.js', 'f package.json', 'f src/read-by-dep.txt']) assert.ok(lines.includes(line), line);
    assert.ok(!lines.some((line) => line.includes('unread') || line.includes('node_modules')), lines.join('\n'));
    // The core's manifest once, as its own code read it, never as the dependency's.
    assert.equal(lines.filter((line) => line === 'f package.json').length, 1);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("a process makes the folder its record goes in where it is not there yet, as in a container's own work folder", () => {
  const root = tree({ 'src/main.js': "import './a.js';\n", 'src/a.js': '' });
  const folder = join(root, '..', `${root.split('/').at(-1)}-work`, 'konzilo-reach');
  try {
    const env = { ...process.env, KONZILO_REACH: folder, KONZILO_REACH_ROOTS: root, NODE_OPTIONS: `--import=${pathToFileURL(recorder).href}` };
    execFileSync(process.execPath, ['src/main.js'], { cwd: root, env, stdio: 'pipe' });
    const [name] = readdirSync(folder);
    assert.deepEqual(readFileSync(join(folder, name), 'utf8').split('\n').filter((line) => line && !line.startsWith('#')), ['f src/main.js', 'f src/a.js']);
  } finally {
    rmSync(root, { recursive: true, force: true });
    rmSync(join(folder, '..'), { recursive: true, force: true });
  }
});

test('a manifest read only by a dependency, as a resolver reads it, is not recorded', () => {
  const root = tree({
    'package.json': JSON.stringify({ name: 'core', version: '1.0.0', type: 'module' }),
    'src/main.js': "await import('../node_modules/dep/index.js');\n",
    'node_modules/dep/package.json': JSON.stringify({ name: 'dep', type: 'module' }),
    'node_modules/dep/index.js': "import { readFileSync } from 'node:fs';\nreadFileSync(new URL('../../package.json', import.meta.url));\n",
  });
  try {
    const [lines] = recorded(root, 'src/main.js');
    assert.deepEqual(lines, ['f src/main.js']);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('a child Node records itself, given its record where its environment was made without it, and a container that records nothing is told', () => {
  const site = tree({ 'compose.yaml': 'services: {}\n' });
  const root = tree({
    'package.json': JSON.stringify({ type: 'module' }),
    'src/main.js': [
      "import { spawnSync } from 'node:child_process';",
      "spawnSync(process.execPath, [new URL('./child.js', import.meta.url).pathname], { stdio: 'inherit' });",
      "spawnSync(process.execPath, [new URL('./scrubbed.js', import.meta.url).pathname], { env: { PATH: process.env.PATH } });",
      "spawnSync(process.execPath, ['-e', '1']);",
      "spawnSync('sh', [new URL('./tool.sh', import.meta.url).pathname]);",
      "spawnSync(new URL('./docker', import.meta.url).pathname, ['run', '--rm', 'konzilo-builder:x', 'node']);",
      `spawnSync(new URL('./docker', import.meta.url).pathname, ['compose', 'up', '--wait'], { env: { PATH: process.env.PATH }, cwd: ${JSON.stringify(site)} });`,
      "spawnSync(new URL('./docker', import.meta.url).pathname, ['compose', 'up', '--wait'], { env: { ...process.env, COMPOSE_FILE: 'compose.yaml:/tmp/konzilo-reach.json' } });",
    ].join('\n'),
    'src/child.js': "import './c.js';\n",
    'src/c.js': '',
    'src/scrubbed.js': "import './d.js';\n",
    'src/d.js': '',
    'src/tool.sh': 'exit 0\n',
    'src/docker': '#!/bin/sh\nexit 0\n',
  });
  chmodSync(join(root, 'src/docker'), 0o755);
  try {
    const records = recorded(root, 'src/main.js', { headers: true });
    const all = records.flat();
    assert.ok(records.some((lines) => lines.includes('f src/c.js') && lines.includes('f src/child.js')), 'the child records itself');
    assert.ok(records.some((lines) => lines.includes('f src/d.js') && lines.includes('f src/scrubbed.js')), 'a child started with an environment of its own records itself');
    // A process that reached nothing of the tree, as a container's health check, writes no record.
    assert.equal(records.length, 3, records.map((lines) => lines[0]).join('\n'));
    assert.ok(all.includes('x src/tool.sh'));
    assert.deepEqual(all.filter((line) => line.startsWith('u ')), []);
    const silent = all.filter((line) => line.startsWith('c '));
    assert.equal(silent.length, 2, silent.join('\n'));
    assert.ok(silent.some((line) => /docker run konzilo-builder:x/.test(line)));
    assert.ok(silent.some((line) => /docker compose up without/.test(line)));
  } finally {
    rmSync(root, { recursive: true, force: true });
    rmSync(site, { recursive: true, force: true });
  }
});

test('a child started with an environment of its own sees that environment alone, and records itself; its grandchild too', () => {
  const root = tree({
    'package.json': JSON.stringify({ type: 'module' }),
    'src/main.js': [
      "import { spawnSync } from 'node:child_process';",
      "const said = spawnSync(process.execPath, [new URL('./child.js', import.meta.url).pathname], { env: { PATH: process.env.PATH, ONLY: 'this' }, encoding: 'utf8' });",
      'process.stdout.write(said.stdout);',
    ].join('\n'),
    'src/child.js': [
      "import { spawnSync } from 'node:child_process';",
      "import './c.js';",
      "const grandchild = spawnSync(process.execPath, [new URL('./grandchild.js', import.meta.url).pathname], { encoding: 'utf8' }).stdout;",
      'process.stdout.write(JSON.stringify({ child: Object.keys(process.env).filter((name) => name !== \'__CF_USER_TEXT_ENCODING\').sort(), options: process.env.NODE_OPTIONS ?? null, grandchild: JSON.parse(grandchild) }));',
    ].join('\n'),
    // macOS gives a process started with no word on it its own text encoding, which is not the record's.
    'src/grandchild.js': "import './g.js';\nprocess.stdout.write(JSON.stringify(Object.keys(process.env).filter((name) => name !== '__CF_USER_TEXT_ENCODING').sort()));\n",
    'src/c.js': '',
    'src/g.js': '',
  });
  const folder = join(root, '..', `${root.split('/').at(-1)}-records`);
  try {
    mkdirSync(folder, { recursive: true });
    const env = { ...process.env, KONZILO_REACH: folder, KONZILO_REACH_ROOTS: root, NODE_OPTIONS: `--import=${pathToFileURL(recorder).href}` };
    const seen = JSON.parse(execFileSync(process.execPath, ['src/main.js'], { cwd: root, env, encoding: 'utf8' }));
    assert.deepEqual(seen.child, ['ONLY', 'PATH']);
    assert.equal(seen.options, null);
    // What the child starts with no environment of its own has the child's.
    assert.deepEqual(seen.grandchild, ['ONLY', 'PATH']);
    const all = readdirSync(folder).flatMap((name) => readFileSync(join(folder, name), 'utf8').split('\n'));
    assert.ok(all.includes('f src/c.js') && all.includes('f src/g.js'), all.join('\n'));
  } finally {
    rmSync(folder, { recursive: true, force: true });
    rmSync(root, { recursive: true, force: true });
  }
});

test("a child under Node's permission model is not given the record, which it may not load, and its script and what it may read are recorded for it", () => {
  const root = tree({
    'package.json': JSON.stringify({ type: 'module' }),
    'src/main.js': [
      "import { spawnSync } from 'node:child_process';",
      "const child = new URL('./child.js', import.meta.url).pathname;",
      "const data = new URL('./data/', import.meta.url).pathname;",
      "const said = spawnSync(process.execPath, ['--permission', `--allow-fs-read=${child}`, `--allow-fs-read=${data}`, child], { env: { PATH: process.env.PATH }, encoding: 'utf8' });",
      "process.stdout.write(JSON.stringify({ status: said.status, out: said.stdout, err: said.stderr }));",
    ].join('\n'),
    'src/child.js': "process.stdout.write('answered');\n",
    'src/data/a.json': '{}',
  });
  const folder = join(root, '..', `${root.split('/').at(-1)}-records`);
  try {
    mkdirSync(folder, { recursive: true });
    const env = { ...process.env, KONZILO_REACH: folder, KONZILO_REACH_ROOTS: root, NODE_OPTIONS: `--import=${pathToFileURL(recorder).href}` };
    const said = JSON.parse(execFileSync(process.execPath, ['src/main.js'], { cwd: root, env, encoding: 'utf8' }));
    assert.deepEqual([said.status, said.out], [0, 'answered'], said.err);
    const all = readdirSync(folder).flatMap((name) => readFileSync(join(folder, name), 'utf8').split('\n'));
    assert.ok(all.includes('f src/child.js') && all.includes('t src/data'), all.join('\n'));
    assert.ok(!all.some((line) => line.startsWith('u ')), all.join('\n'));
  } finally {
    rmSync(folder, { recursive: true, force: true });
    rmSync(root, { recursive: true, force: true });
  }
});

test("what the builder reads of the core only to hash it, naming the site's code as it stands, is not recorded", () => {
  const root = tree({
    'package.json': JSON.stringify({ type: 'module', version: '1.0.0' }),
    'bin/konzilo-builder.js': [
      "import { readdirSync, readFileSync } from 'node:fs';",
      "import { walk } from '../src/walk.js';",
      'function codeOf(core) {',
      "  return walk(core).map((path) => readFileSync(path, 'utf8')).join('');",
      '}',
      "codeOf(new URL('../src/', import.meta.url).pathname);",
      "readFileSync(new URL('../src/rules.json', import.meta.url));",
    ].join('\n'),
    'src/walk.js': "import { readdirSync } from 'node:fs';\nimport { join } from 'node:path';\nexport const walk = (folder) => readdirSync(folder, { withFileTypes: true }).flatMap((one) => (one.isDirectory() ? walk(join(folder, one.name)) : [join(folder, one.name)]));\n",
    'src/rules.json': '{}',
    'src/other/unread.js': '',
  });
  try {
    const all = recorded(root, 'bin/konzilo-builder.js').flat();
    assert.ok(all.includes('f src/rules.json') && all.includes('f src/walk.js'), all.join('\n'));
    assert.ok(!all.some((line) => /src\/other|^d src$|package\.json/.test(line)), all.join('\n'));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
  // The hash of the site's code is still the function the record looks for.
  assert.match(readFileSync(fileURLToPath(new URL('../src/build/site-commands.js', import.meta.url)), 'utf8'), /^export function codeOf\(/m);
  for (const caller of ['bin/konzilo-builder.js', 'src/trial/build.js']) assert.match(readFileSync(fileURLToPath(new URL(`../${caller}`, import.meta.url)), 'utf8'), /\bcodeOf\(/, caller);
});

test('npm copying the core into a site, the record of what a site was installed from, and the links to the image\'s core, record nothing', () => {
  assert.equal(copying(['node', '/usr/lib/node_modules/npm/bin/npm-cli.js', 'install'], '/work/site', ['/clone']), true);
  assert.equal(copying(['node', '/usr/lib/node_modules/npm/bin/npm-cli.js', 'pack'], '/clone', ['/clone']), false);
  assert.equal(copying(['node', '/konzilo/compose/builder/installed-from.js', '.'], '/work/site', ['/konzilo']), true);
  assert.equal(copying(['node', '/konzilo/compose/builder/image-packages.js', 'link', '.'], '/work/site', ['/konzilo']), true);
  assert.equal(copying(['node', '/konzilo/bin/konzilo-builder.js'], '/', ['/konzilo']), false);
});

test('a program other than Node reaches what it is given of the tree and the folder it is started in, throughout', () => {
  const env = { NODE_OPTIONS: '--import=file:///x/reach-recorder.js', KONZILO_REACH: '/r' };
  assert.deepEqual(spawnedLines({ program: 'git', args: ['ls-files'], cwd: '/clone/site-template', env }, ['/clone']), ['t site-template']);
  assert.deepEqual(spawnedLines({ program: 'cp', args: ['-R', '/clone/site-template/files', '/tmp/x'], cwd: '/tmp', env }, ['/clone']), ['t site-template/files']);
  assert.deepEqual(spawnedLines({ program: '/clone/compose/konzilo-computer.sh', args: [], cwd: '/tmp', env }, ['/clone']), ['x compose/konzilo-computer.sh']);
  assert.deepEqual(spawnedLines({ program: 'sh', args: ['/clone/scripts/versions', 'NODE'], cwd: '/clone', env }, ['/clone']), ['x scripts/versions']);
  assert.deepEqual(spawnedLines({ program: process.execPath, args: ['x.js'], cwd: '/clone', env }, ['/clone']), []);
  assert.deepEqual(spawnedLines({ program: '/bin/sh', args: ['cat /clone/src/a.js'], cwd: '/tmp', env, shell: true }, ['/clone']), ['t src/a.js']);
  // One that runs where its parent runs, the call naming no folder, as a test's `ps`, reaches only
  // what it is given: the parent's folder is the clone's root, and would be the whole tree.
  assert.deepEqual(spawnedLines({ program: 'ps', args: ['-o', 'stat=', '-p', '1'], cwd: '/clone', env, named: false }, ['/clone']), []);
  assert.deepEqual(spawnedLines({ program: 'sh', args: ['-c', 'sleep 600 & wait'], cwd: '/clone', env, named: false }, ['/clone']), []);
  assert.deepEqual(spawnedLines({ program: 'git', args: ['clone', '/clone/x.bundle', '/tmp/y'], cwd: '/clone', env, named: false }, ['/clone']), ['t x.bundle']);
});

const DIGEST = `@sha256:${'0'.repeat(64)}`;

test("a container of one of the core's images, or a build of one, reaches what the image holds, its Node recording nothing", () => {
  const roots = ['/clone'];
  const said = (args, options = {}) => dockerLines(args, {}, { roots, cwd: '/clone', ...options });
  assert.deepEqual(said(['run', '--rm', '--network', 'none', '--volume', 'x_site:/v:ro', 'konzilo-builder:accept-1', 'sh', '-c', 'node x']), ['c docker run konzilo-builder:accept-1']);
  assert.deepEqual(said(['run', '--rm', '--user', '0', '--entrypoint', 'chown', '--volume', 'd:/d', 'konzilo-backup:a', '1000:1000', '/d']), ['c docker run konzilo-backup:a']);
  assert.deepEqual(said(['create', '--name=a', `localhost:5000/konzilo-web:1${DIGEST}`, 'none']), [`c docker create localhost:5000/konzilo-web:1${DIGEST}`]);
  assert.deepEqual(said(['container', 'run', 'konzilo-service']), ['c docker run konzilo-service']);
  for (const args of [
    ['build', '--quiet', '--file', 'compose/web/Dockerfile', '--build-arg', 'NODE=26', '--tag', 'konzilo-web:x', '.'],
    ['buildx', 'build', '--platform', 'linux/amd64', '--file', 'compose/web/Dockerfile', '--tag', 'x', '--push', '.'],
    ['image', 'build', '--file=/clone/compose/web/Dockerfile', '/clone'],
  ]) assert.deepEqual(said(args), ['c docker build of compose/web/Dockerfile'], args.join(' '));
  // A folder of the tree given to a container is reached throughout.
  assert.deepEqual(said(['run', '--volume', '/clone/tests/fixtures:/f:ro', 'konzilo-builder:a']), ['c docker run konzilo-builder:a', 't tests/fixtures']);
});

test("a container of another maker's image, by its digest, reaches only what it is given of the tree, where the image holds no Node, or Node runs what the call itself gives", () => {
  const roots = ['/clone'];
  const said = (...args) => dockerLines(args, {}, { roots, cwd: '/clone' });
  assert.deepEqual(said('run', '--detach', '--rm', '--name', 'konzilo-web-server-1', '--publish', '127.0.0.1:1:1', '--env', 'A=b', '--volume', 'v:/srv', '--volume', '/clone/compose/web/Caddyfile:/etc/caddy/Caddyfile:ro', `caddy:2${DIGEST}`, 'caddy', 'run'), ['t compose/web/Caddyfile']);
  assert.deepEqual(said('run', '--rm', '--network', 'container:x', '--user', 'node', `node:26${DIGEST}`, 'node', '--input-type=module', '--eval', 'serve()'), []);
  // As an import fills Forgejo's volume, with a volume and no Node.
  assert.deepEqual(said('run', '--rm', '--network', 'none', '-i', '--entrypoint', 'sh', '--volume', 'site_forgejo-data:/var/lib/gitea', `data.forgejo.org/forgejo/forgejo:1-rootless${DIGEST}`, '-c', 'set -eu\ntar -x -f -\nforgejo migrate'), []);
  assert.deepEqual(said('run', '--rm', '--volume', '/tmp/keys:/keys', '--workdir', '/keys', `ghcr.io/sigstore/cosign/cosign:v3${DIGEST}`, 'generate-key-pair'), []);
  for (const args of [
    ['run', '--volume', 'site:/site', `node:26${DIGEST}`, 'node', '/site/x.js'],
    ['run', '--volume', 'site:/site', `node:26${DIGEST}`, 'node', '--eval', "import('/site/x.js')"],
    ['run', `node:26${DIGEST}`, 'node', 'x.js'],
    ['run', '--mount', 'type=volume,source=site,target=/site', `debian:12${DIGEST}`, 'sh', '-c', 'cd /site && npm test'],
    ['run', '--entrypoint', 'node', `debian:12${DIGEST}`, 'x.js'],
    // Node by a script of a volume's, which no word of the call says.
    ['run', '--volume', 'site:/site', `debian:12${DIGEST}`, '/site/node_modules/.bin/astro', 'build'],
    ['run', '--volume', 'site:/site', `debian:12${DIGEST}`, 'sh', '/site/run.sh'],
    // An image by its name alone, one of neither kind, or an option the recorder does not know.
    ['run', '--rm', 'node:26', 'true'],
    ['run', '--rm', 'caddy:2', 'caddy', 'run'],
    ['run', '--rm', 'x'],
    ['run', 'konzilo-builder-of-mine:x'],
    ['run', '--gpus', 'all', 'konzilo-builder:x'],
    ['run', '-v/clone/tests:/t', 'konzilo-builder:x'],
  ]) {
    const lines = said(...args);
    assert.ok(lines.some((line) => line.startsWith('u docker ')), `${args.join(' ')}: ${lines}`);
  }
});

test('a build other than of one of the core\'s images, and a docker command the recorder does not know, reach everything', () => {
  const said = (...args) => dockerLines(args, {}, { roots: ['/clone'], cwd: '/clone' });
  for (const args of [
    ['build', '.'],
    ['image', 'build', '.'],
    ['builder', 'build', '.'],
    ['build', '--file', 'server/browsers/Dockerfile', '.'],
    ['build', '--file', 'compose/web/Dockerfile', '/tmp/other'],
    ['build', '--file', 'compose/web/Dockerfile', '--build-context', 'a=/tmp', '.'],
    ['build', '--file', 'compose/web/Dockerfile', '--secret', 'id=a,src=tests/a', '.'],
    ['buildx', 'bake'],
    ['load', '--input', 'a.tar'],
    ['image', 'load', '--input', 'a.tar'],
    ['commit', 'x', 'y'],
    ['stack', 'deploy', '--compose-file', 'a.yaml', 'x'],
    ['volume', 'prune'],
    ['compose', 'watch'],
    ['anything'],
  ]) {
    const lines = said(...args);
    assert.equal(lines.length, 1, args.join(' '));
    assert.match(lines[0], /^u docker /, args.join(' '));
  }
  assert.deepEqual(said('builder', 'build', '--file', 'compose/web/Dockerfile', '.'), ['c docker build of compose/web/Dockerfile']);
  // What starts nothing and gives a container nothing.
  for (const args of [['ps', '--all'], ['info', '--format', 'x'], ['version'], ['--version'], [], ['logs', 'x'], ['inspect', 'x'], ['rm', '--force', 'x'], ['kill', 'x'], ['wait', 'x'], ['tag', 'a', 'b'], ['image', 'rm', 'x'], ['images'], ['image', 'ls'], ['volume', 'create', 'x'], ['volume', 'ls'], ['network', 'ls'], ['context', 'inspect'], ['export', 'x'], ['pull', 'x'], ['push', 'x'], ['system', 'df'], ['stats'], ['container', 'ls'],
    ...['ps', 'config', 'exec', 'logs', 'stop', 'start', 'restart', 'kill', 'images', 'top', 'port', 'version', 'pull', 'ls', 'events', 'wait'].map((word) => ['compose', word]), ['compose']]) assert.deepEqual(said(...args), [], args.join(' '));
});

test('a docker command that a shell runs reaches everything, since only the command line is seen', () => {
  const env = { NODE_OPTIONS: '--import=/clone/scripts/reach-recorder.js', KONZILO_REACH: '/r' };
  for (const [program, args] of [['sh', ['-c', 'cd tests && docker run --volume ./fixtures:/f konzilo-builder:x']], ['/bin/sh', ['-c', '/usr/local/bin/docker compose up']]]) assert.match(spawnedLines({ program, args, cwd: '/tmp', env }, ['/clone']).join('\n'), /^u a shell started docker/m);
  assert.match(spawnedLines({ program: 'docker ps', args: [], cwd: '/tmp', env, shell: true }, ['/clone']).join('\n'), /^u a shell started docker/m);
  assert.deepEqual(spawnedLines({ program: 'sh', args: ['-c', 'cat docker-notes.txt'], cwd: '/tmp', env }, ['/clone']), []);
});

test('a path of the tree that a call gives a container by a relative name, or copies into one, is reached', () => {
  const given = { COMPOSE_FILE: 'compose.yaml:/f/konzilo-reach.json' };
  const said = (args, options = {}) => dockerLines(args, given, { roots: ['/clone'], cwd: '/clone', ...options });
  const own = 'c docker run konzilo-builder:a';
  assert.deepEqual(said(['run', '--volume', './tests/fixtures:/f', 'konzilo-builder:a']), [own, 't tests/fixtures']);
  assert.deepEqual(said(['run', '-v', '../fixtures:/f', 'konzilo-builder:a'], { cwd: '/clone/tests/lib' }), [own, 't tests/fixtures']);
  assert.deepEqual(said(['run', '--volume=tests/fixtures:/f', 'konzilo-builder:a']), [own, 't tests/fixtures']);
  assert.deepEqual(said(['run', '--mount', 'type=bind,source=tests/fixtures,target=/f', 'konzilo-builder:a']), [own, 't tests/fixtures']);
  assert.deepEqual(said(['run', '--mount', 'type=bind,src=tests,target=/f', 'konzilo-builder:a']), [own, 't tests']);
  assert.deepEqual(said(['run', '--env-file', 'a.env', 'konzilo-builder:a'], { cwd: '/clone/tests' }), [own, 't tests/a.env']);
  assert.deepEqual(said(['run', '--volume', '.:/f', 'konzilo-builder:a']), [own, 't .']);
  // A volume by its name is none of the tree's.
  assert.deepEqual(said(['run', '--volume', 'site:/f', '--mount', 'type=volume,source=site,target=/f', 'konzilo-builder:a']), [own]);
  assert.deepEqual(said(['cp', '/clone/tests/fixtures/a', 'x:/a']), ['t tests/fixtures/a']);
  assert.deepEqual(said(['container', 'cp', '-L', 'tests/fixtures/a', 'x:/a']), ['t tests/fixtures/a']);
  assert.deepEqual(said(['compose', 'cp', '/clone/tests/fixtures/a', 'web:/a']), ['t tests/fixtures/a']);
  assert.deepEqual(said(['compose', '--progress', 'quiet', 'cp', 'tests/a', 'web:/a']), ['t tests/a']);
  assert.deepEqual(said(['cp', 'x:/usr/bin/node', '/tmp/node']), []);
  assert.deepEqual(said(['cp', 'x:/usr/bin/node', '-']), []);
  assert.deepEqual(said(['compose', 'run', '--rm', '--volume', '/clone/tests/fixtures:/f', 'seed']), ['t tests/fixtures']);
  assert.deepEqual(said(['compose', 'run', '--volume', 'tests/fixtures:/f', 'seed']), ['t tests/fixtures']);
  assert.deepEqual(said(['compose', 'run', '--volume', '/clone/tests/fixtures:/f', 'seed'], { cwd: '/tmp' }), ['t tests/fixtures']);
});

test("a site's start with the reach's own Compose file records itself, and one without it reaches what its images hold and what its files name of the tree", () => {
  const named = { COMPOSE_FILE: 'compose.yaml:/f/konzilo-reach.json' };
  const elsewhere = { roots: ['/clone'], cwd: '/tmp' };
  assert.equal(dockerLines(['exec', 'x', 'node'], {}, elsewhere).length, 0);
  assert.equal(dockerLines(['compose', 'up', '--wait'], named, elsewhere).length, 0);
  assert.equal(dockerLines(['compose', '--progress', 'quiet', 'run', 'collect'], named, elsewhere).length, 0);
  assert.equal(dockerLines(['compose', 'down', '-v'], {}, elsewhere).length, 0);
  const said = "c docker compose up without the reach's own Compose file";
  // The files Compose reads there, by the site's folder, its environment and the call.
  const site = tree({ '.env': 'KONZILO_CORE=/clone\n', 'server.env': 'COMPOSE_FILE=/clone/compose/compose.yaml:own.yaml:over/more.yaml\n', 'own.yaml': 'services: { a: { volumes: ["/clone/tests/fixtures:/f:ro"] } }\n', 'page.txt': '/clone/docs\n', 'over/person.yaml': 'x: /clone/tests/sites\n', 'over/more.yaml': 'x: /clone/tests/more\n', 'given.yml': 'x: /clone/tests/post-lists/a.json\n' });
  try {
    const up = (args, env = {}, cwd = site) => dockerLines(['compose', ...args], env, { roots: ['/clone'], cwd }).sort();
    const own = ['t compose/compose.yaml', 't tests/fixtures', 't tests/more', 't tests/post-lists/a.json'];
    assert.deepEqual(up(['up']), [said, ...own].sort());
    assert.deepEqual(up(['--file', join(site, 'over/person.yaml'), 'up']), [said, ...own, 't tests/sites'].sort());
    assert.deepEqual(up(['build']), [said.replace(' up ', ' build '), ...own].sort());
    // Started from another folder, the site's by the call.
    assert.deepEqual(up(['--project-directory', site, 'up'], {}, '/tmp'), [said, ...own].sort());
    assert.deepEqual(up([`--project-directory=${site}`, 'up'], {}, '/clone'), [said, ...own].sort());
  } finally {
    rmSync(site, { recursive: true, force: true });
  }
});

test("a site's files name the tree by a variable too, and what of them cannot be told reaches everything", () => {
  const linesOf = (files, env = {}, given = []) => {
    const site = tree(files);
    try {
      return siteLines({ folder: site, files: given, env, roots: ['/clone'] }).sort();
    } finally {
      rmSync(site, { recursive: true, force: true });
    }
  };
  const yaml = (volume) => ({ 'compose.override.yaml': `services: { a: { volumes: ["${volume}"] } }\n` });
  assert.deepEqual(linesOf(yaml('${KONZILO_CORE}/tests/fixtures:/f:ro'), { KONZILO_CORE: '/clone' }), ['t tests/fixtures']);
  assert.deepEqual(linesOf(yaml('$KONZILO_CORE/tests/fixtures:/f:ro'), { KONZILO_CORE: '/clone' }), ['t tests/fixtures']);
  assert.deepEqual(linesOf({ ...yaml('${WHERE}/fixtures:/f:ro'), '.env': "# a\nexport WHERE='/clone/tests'\n" }), ['t tests', 't tests/fixtures']);
  assert.deepEqual(linesOf(yaml('${KONZILO_CORE}:/f:ro'), { KONZILO_CORE: '/clone' }), ['t .'], 'the whole tree');
  assert.deepEqual(linesOf(yaml('${OTHER}/x:/f:ro'), { KONZILO_CORE: '/clone', OTHER: '/srv' }), []);
  // The setting alone gives a container nothing.
  assert.deepEqual(linesOf({ ...yaml('site:/f'), '.env': 'KONZILO_CORE=/clone\n' }), []);
  // One of the core's own Compose files is reached, and what it mounts is told by its own rules.
  assert.deepEqual(linesOf(yaml('site:/f'), { COMPOSE_FILE: '/clone/compose/compose.yaml' }), ['t compose/compose.yaml']);
  for (const [files, env, given] of [
    [yaml('${KONZILO_CORE:-/srv}/tests:/f'), { KONZILO_CORE: '/clone' }],
    [{ 'compose.yaml': 'include: [../a.yaml]\n' }],
    [{ 'compose.yaml': 'services: { a: { extends: { file: ../a.yaml, service: b } } }\n' }],
    [{ 'page.txt': 'a' }],
    [yaml('site:/f'), {}, ['gone.yaml']],
    [yaml('site:/f'), { COMPOSE_FILE: '/clone/tests/a.yaml' }],
  ]) {
    const lines = linesOf(files, env, given);
    assert.ok(lines.some((line) => line.startsWith('u ')), `${JSON.stringify([files, env, given])}: ${lines}`);
  }
  // A site within the tree, whose relative paths are the tree's.
  assert.ok(siteLines({ folder: '/clone/tests/sites/a', env: {}, roots: ['/clone'] }).some((line) => line.startsWith('u ')));
});

test("a site's volumes removed before the harness has read what its containers keep of their records reach what their images hold", () => {
  const site = { COMPOSE_FILE: 'compose.yaml:/f/konzilo-reach.json' };
  assert.deepEqual(dockerLines(['compose', 'down', '--volumes'], site), ["c docker compose down --volumes before what the site's containers keep of their records was read"]);
  assert.equal(dockerLines(['compose', 'down', '-v', '--remove-orphans'], site).length, 1);
  assert.equal(dockerLines(['compose', '--progress', 'quiet', 'down', '--volumes=true'], site).length, 1);
  // Brought down with its volumes kept, or once its records are read, as its removal does.
  assert.equal(dockerLines(['compose', 'down'], site).length, 0);
  assert.equal(dockerLines(['compose', 'down', '--volumes', '--remove-orphans', '--timeout', '2'], { ...site, KONZILO_REACH_READ: '1' }).length, 0);
});

test("a site's volumes removed one by one, or with its containers, before the harness has read their records reach what their images hold", () => {
  const site = { COMPOSE_FILE: 'compose.yaml:/f/konzilo-reach.json' };
  // An import that keeps a volume removes the containers with theirs, and then each other volume.
  assert.deepEqual(dockerLines(['compose', 'rm', '--stop', '--force', '--volumes'], site), ["c docker compose rm --volumes before what the site's containers keep of their records was read"]);
  assert.equal(dockerLines(['compose', 'rm', '-s', '-f', '-v'], site).length, 1);
  assert.deepEqual(dockerLines(['volume', 'rm', 'site_sources-work'], site), ["c docker volume rm before what the site's containers keep of their records was read"]);
  assert.equal(dockerLines(['volume', 'remove', '--force', 'site_sources-work'], site).length, 1);
  // A container removed with its volumes kept, a volume listed, another site's or a run's own
  // volume, or volumes removed once the records are read.
  assert.equal(dockerLines(['compose', 'rm', '--stop', '--force', 'mailbox'], site).length, 0);
  assert.equal(dockerLines(['volume', 'ls', '--format', '{{.Name}}'], site).length, 0);
  assert.equal(dockerLines(['volume', 'rm', 'destination'], {}).length, 0);
  assert.equal(dockerLines(['compose', 'rm', '--force', '--volumes'], { ...site, KONZILO_REACH_READ: '1' }).length, 0);
  assert.equal(dockerLines(['volume', 'rm', 'site_sources-work'], { ...site, KONZILO_REACH_READ: '1' }).length, 0);
});
