// What each acceptance file reaches of the core, and what of a change it takes
// (scripts/gate-reach.js): the records' lines read into a reach, the programs and the browser's
// bundle mapped back to their sources, what no measure reaches, a change confined to the core's
// version, and the reaches kept beside the gate record.

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { hostname, tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { changesBetween, collectReach, editorSources, reachedBy, reachEnv, reachFrom, reachStore, recordsIn, unmeasured, versionOnly } from '../scripts/gate-reach.js';

const core = fileURLToPath(new URL('../', import.meta.url));
const temporary = (name) => mkdtempSync(join(tmpdir(), `konzilo-gate-reach-${name}-`));

test('what no measure reaches: the Compose files, the images, the pins, the lock, the shared harness and the gate', () => {
  for (const path of ['compose/compose.yaml', 'compose/web/Caddyfile', 'compose/builder/Dockerfile', 'compose/seed/seed.js', 'versions.env', 'scripts/versions', 'package-lock.json', 'package.json', 'acceptance/lib/site.js', 'tests/lib/astro.js', 'scripts/gate.js', 'scripts/gate-passes.js', 'scripts/gate-reach.js', 'scripts/reach-recorder.js', 'scripts/acceptance.js', 'scripts/turn.js', 'site-template/files/compose.yaml', '.dockerignore']) {
    assert.equal(unmeasured(path), true, path);
  }
  for (const path of ['src/service/index.js', 'bin/konzilo.js', 'site-template/demo-content/posts/a.md', 'CHANGELOG.md', 'compose/README.md', 'compose/accepted-vulnerabilities.json', 'server/site.test.js', 'docs/adr/0001-x.md', 'acceptance/archive.test.js', 'scripts/images.js']) {
    assert.equal(unmeasured(path), false, path);
  }
  // A change to the core's version alone is measured: the record reaches the manifests as files.
  assert.equal(unmeasured('package.json', { version: true }), false);
  assert.equal(unmeasured('package-lock.json', { version: true }), false);
});

test("the editor's sources are what the web image's Dockerfile copies into the stage that builds it", () => {
  const sources = editorSources(readFileSync(join(core, 'compose/web/Dockerfile'), 'utf8'));
  for (const source of ['src/cms', 'src/format', 'scripts/build-editor.js', 'src/catalogues.js', 'src/consent/consent-id.js']) assert.ok(sources.includes(source), source);
  assert.ok(!sources.includes('package.json') && !sources.includes('package-lock.json'));
  assert.ok(!sources.some((source) => source.startsWith('compose/web/Caddyfile') || source.startsWith('/')));
  assert.deepEqual(editorSources('FROM node AS other\nCOPY src src\nFROM node AS editor\nCOPY --from=other /x /y\nCOPY src/cms src/cms\nFROM caddy\nCOPY src/x src/x\n'), ['src/cms']);
});

test("a run's records give its reach: what it loaded, read, listed and started, and the editor where it drove a browser", () => {
  const reach = reachFrom(['f src/a.js', 'f src/a.js', 'd site-template/demo-content/posts', 't src/archive', 'x bin/new-site', 'x bin/konzilo.js', 'x compose/builder/prepare-site.sh', 'b'], { editor: ['src/cms', 'scripts/build-editor.js'], containers: 3 });
  assert.deepEqual(reach.files, ['bin/konzilo.js', 'bin/new-site', 'compose/builder/prepare-site.sh', 'compose/image-signing-key.pub', 'scripts/versions', 'src/a.js', 'src/core-signatures.js', 'versions.env']);
  assert.deepEqual(reach.lists, ['site-template/demo-content/posts']);
  assert.deepEqual(reach.trees, ['scripts/build-editor.js', 'site-template/files', 'src/archive', 'src/cms']);
  assert.deepEqual(reach.unmeasured, []);
  // A browser with no site in containers loads no editor the web server serves.
  assert.deepEqual(reachFrom(['b'], { editor: ['src/cms'], containers: 0 }).trees, []);
});

test('a run that started what its records cannot follow, or wrote no record, has no reach', () => {
  assert.match(reachFrom(['f src/a.js', 'u docker run, whose Node records nothing']).unmeasured[0], /docker run/);
  assert.match(reachFrom(['x server/setup.sh']).unmeasured[0], /not Node.*server\/setup\.sh/);
  assert.match(reachFrom([], { processes: 0 }).unmeasured[0], /no process/);
});

const REACH = { files: ['src/service/a.js', 'src/build/rules.json', 'package.json', 'src/existing'], lists: ['src/migrations'], trees: ['src/cms'] };

test('a change is reached where the run reached its path, or a folder of it throughout', () => {
  assert.deepEqual(reachedBy(REACH, [{ status: 'M', path: 'src/service/a.js' }]).reached, ['src/service/a.js']);
  assert.deepEqual(reachedBy(REACH, [{ status: 'M', path: 'src/build/rules.json' }]).reached, ['src/build/rules.json']);
  assert.deepEqual(reachedBy(REACH, [{ status: 'M', path: 'src/cms/editor/field.js' }]).reached, ['src/cms/editor/field.js']);
  assert.deepEqual(reachedBy(REACH, [{ status: 'M', path: 'src/service/b.js' }, { status: 'M', path: 'docs/x.md' }]), { always: [], reached: [] });
});

test('a path added or removed is reached where the run listed its folder or looked for it', () => {
  assert.deepEqual(reachedBy(REACH, [{ status: 'A', path: 'src/migrations/0002.js' }]).reached, ['src/migrations/0002.js']);
  assert.deepEqual(reachedBy(REACH, [{ status: 'D', path: 'src/migrations/0001.js' }]).reached, ['src/migrations/0001.js']);
  assert.deepEqual(reachedBy(REACH, [{ status: 'A', path: 'src/existing/new.js' }]).reached, ['src/existing/new.js']);
  // A file added beside one reached, in a folder nothing listed, changes nothing the run did.
  assert.deepEqual(reachedBy(REACH, [{ status: 'A', path: 'src/service/c.js' }]).reached, []);
  // A file modified in a folder listed changes no listing.
  assert.deepEqual(reachedBy(REACH, [{ status: 'M', path: 'src/migrations/0001.js' }]).reached, []);
});

test("what no measure reaches is apart, and the core's version alone is reached by a run that read its manifest", () => {
  assert.deepEqual(reachedBy(REACH, [{ status: 'M', path: 'compose/compose.yaml' }, { status: 'M', path: 'package-lock.json' }]).always, ['compose/compose.yaml', 'package-lock.json']);
  assert.deepEqual(reachedBy(REACH, [{ status: 'M', path: 'package.json', version: true }, { status: 'M', path: 'package-lock.json', version: true }]), { always: [], reached: ['package.json'] });
  assert.deepEqual(reachedBy({ files: [], lists: [], trees: [] }, [{ status: 'M', path: 'package.json', version: true }]), { always: [], reached: [] });
});

test("a change to the manifests is the version's alone where nothing else in them differs", () => {
  const manifest = (version, extra = {}) => JSON.stringify({ name: '@kntnt/konzilo', version, dependencies: { vite: '8.4.4' }, ...extra }, null, 2);
  assert.equal(versionOnly(manifest('0.41.0'), manifest('0.42.0'), 'package.json'), true);
  assert.equal(versionOnly(manifest('0.41.0'), manifest('0.42.0', { scripts: { test: 'x' } }), 'package.json'), false);
  const lock = (version, vite) => JSON.stringify({ name: '@kntnt/konzilo', version, lockfileVersion: 3, packages: { '': { name: '@kntnt/konzilo', version }, 'node_modules/vite': { version: vite } } });
  assert.equal(versionOnly(lock('0.41.0', '8.4.4'), lock('0.42.0', '8.4.4'), 'package-lock.json'), true);
  assert.equal(versionOnly(lock('0.41.0', '8.4.4'), lock('0.42.0', '8.4.5'), 'package-lock.json'), false);
  assert.equal(versionOnly('{', '{}', 'package.json'), false);
});

test("what changed between two commits, a release's version among it", () => {
  const folder = temporary('git');
  const git = (...args) => execFileSync('git', args, { cwd: folder, encoding: 'utf8', env: { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.com', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.com' } }).trim();
  const write = (path, text) => {
    mkdirSync(join(folder, path, '..'), { recursive: true });
    writeFileSync(join(folder, path), text);
  };
  try {
    git('init', '--quiet', '--initial-branch=main');
    write('package.json', JSON.stringify({ name: 'x', version: '1.0.0' }));
    write('package-lock.json', JSON.stringify({ name: 'x', version: '1.0.0', packages: { '': { version: '1.0.0' } } }));
    write('src/a.js', 'a');
    write('src/b.js', 'b');
    git('add', '--all');
    git('commit', '--quiet', '-m', 'one');
    const one = git('rev-parse', 'HEAD');
    write('package.json', JSON.stringify({ name: 'x', version: '1.1.0' }));
    write('package-lock.json', JSON.stringify({ name: 'x', version: '1.1.0', packages: { '': { version: '1.1.0' } } }));
    write('src/a.js', 'a2');
    rmSync(join(folder, 'src/b.js'));
    write('src/c.js', 'c');
    git('add', '--all');
    git('commit', '--quiet', '-m', 'two');
    assert.deepEqual(changesBetween(folder, one, 'HEAD'), [
      { status: 'M', path: 'package-lock.json', version: true },
      { status: 'M', path: 'package.json', version: true },
      { status: 'M', path: 'src/a.js', version: false },
      { status: 'D', path: 'src/b.js', version: false },
      { status: 'A', path: 'src/c.js', version: false },
    ]);
    assert.equal(changesBetween(folder, 'f'.repeat(40), 'HEAD'), null);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

test('a reach is kept by its hash beside the gate record, and a run whose records are read is gone from its folder', () => {
  const folder = temporary('store');
  try {
    const store = reachStore(join(folder, 'gate-reach'));
    const hash = store.save({ files: ['src/a.js'], lists: [], trees: ['src/cms'] });
    assert.equal(store.save({ files: ['src/a.js'], lists: [], trees: ['src/cms'] }), hash);
    assert.deepEqual(store.load(hash), { files: ['src/a.js'], lists: [], trees: ['src/cms'] });
    assert.equal(store.load('0'.repeat(20)), null);

    // A run's records, one a process, read into its reach and kept.
    const run = join(folder, 'run');
    mkdirSync(run);
    writeFileSync(join(run, `${hostname()}-1-a.reach`), '# ["node"]\nf src/a.js\nb\n');
    writeFileSync(join(run, 'c0ffee000001-7-b.reach'), '# ["node"]\nf src/service/x.js\n');
    const clone = join(folder, 'clone');
    mkdirSync(join(clone, 'compose/web'), { recursive: true });
    writeFileSync(join(clone, 'compose/web/Dockerfile'), 'FROM node AS editor\nCOPY src/cms src/cms\n');
    const collected = collectReach({ folder: run, clone, store });
    assert.deepEqual(store.load(collected.reach), { files: ['src/a.js', 'src/service/x.js'], lists: [], trees: ['src/cms'] });
    assert.deepEqual(collected.unmeasured, []);
    assert.throws(() => readFileSync(join(run, `${hostname()}-1-a.reach`)));

    // One that cannot be followed is kept as no reach, and says why.
    mkdirSync(run);
    writeFileSync(join(run, 'host-1-a.reach'), 'f src/a.js\nu docker run, whose Node records nothing\n');
    assert.deepEqual(collectReach({ folder: run, clone, store }).reach, null);
    assert.equal(collectReach({ folder: join(folder, 'none'), clone, store }).reach, null);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

test("every Node of a file's run loads the recorder from the gate's clone, after what NODE_OPTIONS has already", () => {
  const env = reachEnv({ folder: '/tmp/r', clone: '/tmp/clone', env: { NODE_OPTIONS: '--max-old-space-size=4096' } });
  assert.deepEqual(env, { KONZILO_REACH: '/tmp/r', KONZILO_REACH_ROOTS: '/tmp/clone', NODE_OPTIONS: '--max-old-space-size=4096 --import=file:///tmp/clone/scripts/reach-recorder.js' });
});

test("the core's version is read when it is first asked for, so that a service's start does not reach a release's version", () => {
  const folder = temporary('version');
  try {
    const env = { ...process.env, ...reachEnv({ folder, clone: core, env: process.env }) };
    const script = (asked) => `import { coreVersion } from ${JSON.stringify(join(core, 'src/archive/version.js'))}; ${asked ? 'process.stdout.write(coreVersion());' : ''}`;
    const lines = (asked) => {
      rmSync(folder, { recursive: true, force: true });
      mkdirSync(folder, { recursive: true });
      const out = execFileSync(process.execPath, ['--input-type=module', '-e', script(asked)], { env, encoding: 'utf8' });
      return { out, lines: recordsIn(folder).lines };
    };
    assert.ok(!lines(false).lines.includes('f package.json'));
    const asked = lines(true);
    assert.equal(asked.out, JSON.parse(readFileSync(join(core, 'package.json'), 'utf8')).version);
    assert.ok(asked.lines.includes('f package.json'), asked.lines.join('\n'));
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});
