// The folders a run makes in the temporary folder (scripts/run-folders.js): each goes as its run
// ends, however it is stopped, and one whose run was killed outright goes at the next, while that of
// a run under way stays. A server test makes none in any other way, and the folder that holds a copy
// of the signing key least of all; and the unit tests name theirs so, since a test file run alone and
// stopped takes nothing away. With a stand-in for Docker, which signs nothing.

import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, globSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { until } from '../acceptance/lib/waits.js';

const core = fileURLToPath(new URL('../', import.meta.url));
const href = (path) => JSON.stringify(new URL(`../${path}`, import.meta.url).href);

// A place with a temporary folder of its own, `tmp`, a key, `key`, a file to sign, `file`, and a
// stand-in for Docker that runs the shell lines `docker`: { folder, at, env, start(code) }, `start`
// running `code` as a module in it, killed as the test ends.
function placeOf(t, docker) {
  const folder = mkdtempSync(join(tmpdir(), `konzilo-run-folders-${process.pid}-`));
  const at = (...path) => join(folder, ...path);
  const started = [];
  t.after(async () => {
    writeFileSync(at('go'), '');
    for (const { run, ended } of started) {
      run.kill('SIGKILL');
      await ended;
    }
    rmSync(folder, { recursive: true, force: true, maxRetries: 5 });
  });
  for (const name of ['bin', 'tmp', 'out']) mkdirSync(at(name));
  writeFileSync(at('key'), 'the signing key');
  writeFileSync(at('file'), 'what is signed');
  writeFileSync(at('bin/docker'), `#!/bin/sh\n${docker}\n`, { mode: 0o755 });
  const env = { ...process.env, TMPDIR: at('tmp'), PATH: [at('bin'), process.env.PATH].join(delimiter), COSIGN_PASSWORD: 'none', PLACE: folder };
  delete env.NODE_TEST_CONTEXT;
  const start = (code) => {
    const run = spawn(process.execPath, ['--input-type=module', '--eval', code], { env, stdio: ['ignore', 'inherit', 'inherit'] });
    const one = { run, ended: once(run, 'exit') };
    started.push(one);
    return one;
  };
  return { folder, at, env, start };
}
const sweep = (env) => spawnSync(process.execPath, ['--input-type=module', '--eval', `import { sweepFolders } from ${href('scripts/run-folders.js')}; sweepFolders();`], { env });

// Signs the place's file, and leaves its word of how that went.
const SIGNS = `import { writeFileSync } from 'node:fs';
import { signFiles } from ${href('scripts/images.js')};
let said = 'signed';
try { signFiles({ files: [process.env.PLACE + '/file'], key: process.env.PLACE + '/key' }); } catch (error) { said = 'failed'; }
const { readdirSync } = await import('node:fs');
writeFileSync(process.env.PLACE + '/said', [said, ...readdirSync(process.env.TMPDIR)].join(' '));`;
// The stand-in notes at each command how many copies of the key there are.
const NOTES = 'case "$*" in *sign-blob*) step=signing;; *signing-config*) step=before;; *) step=other;; esac\necho "$step $(ls "$TMPDIR"/*/cosign.key 2>/dev/null | wc -l | tr -d " ")" >> "$PLACE/copies"';

for (const [how, ends, said] of [['is done', '', 'signed'], ['fails', '[ "$step" = signing ] && exit 1', 'failed']]) {
  test(`copies the signing key only for the signing, and takes the copy away as soon as it ${how}`, async (t) => {
    const { at, start } = placeOf(t, `${NOTES}\n${ends}\nexit 0`);
    await start(SIGNS).ended;
    assert.equal(readFileSync(at('said'), 'utf8'), said, 'and nothing left while the run goes on');
    assert.deepEqual(readFileSync(at('copies'), 'utf8').trim().split('\n').filter((line) => !line.startsWith('other')), ['before 0', 'signing 1']);
  });
}

test('takes the copy of the signing key a run killed outright left at the next run, and none of a run that still signs', async (t) => {
  const { at, env, start } = placeOf(t, `${NOTES}\n[ "$step" = signing ] && while [ -d "$PLACE/bin" ] && [ ! -e "$PLACE/go" ]; do sleep 0.1; done\nexit 0`);
  const { run, ended } = start(SIGNS);
  const copies = () => readdirSync(at('tmp')).filter((name) => existsSync(at('tmp', name, 'cosign.key')));
  await until('the signing', () => existsSync(at('copies')) && readFileSync(at('copies'), 'utf8').includes('signing'), { within: 15_000, every: 50 });
  sweep(env);
  assert.equal(copies().length, 1, 'the run that signs keeps its own');
  run.kill('SIGKILL');
  await ended;
  assert.equal(copies().length, 1, 'nothing takes it away where the run is killed');
  sweep(env);
  assert.deepEqual(readdirSync(at('tmp')), []);
});

test('leaves nothing of a release\'s check that is stopped while it waits for the registry', async (t) => {
  let asked = false;
  const registry = createServer(() => { asked = true; });
  t.after(() => {
    registry.closeAllConnections();
    registry.close();
  });
  await once(registry.listen(0, '127.0.0.1'), 'listening');
  const { at, start } = placeOf(t, 'exit 0');
  const reference = `127.0.0.1:${registry.address().port}/konzilo/web:0.0.1@sha256:${'a'.repeat(64)}`;
  writeFileSync(at('out/images.json'), JSON.stringify({ version: '0.0.1', images: { web: { reference, platforms: {} } } }));
  const { run, ended } = start(`import { check } from ${href('scripts/images.js')};
process.on('SIGTERM', () => process.exit(143));
await check({ out: process.env.PLACE + '/out', key: process.env.PLACE + '/key', network: 'none', say: () => {} });`);
  await until('the check to ask the registry', () => asked, { within: 15_000, every: 50 });
  assert.equal(readdirSync(at('tmp')).length, 1, 'the folder of a person signed out');
  run.kill('SIGTERM');
  assert.deepEqual(await ended, [143, null]);
  assert.deepEqual(readdirSync(at('tmp')), []);
});

test('has every folder a server test makes in the temporary folder be one of a run\'s, known by its number', () => {
  const files = ['scripts/images.js', 'scripts/server.js', 'scripts/acceptance.js', 'raise/local.test.js', ...globSync('server/**/*.js', { cwd: core })];
  const others = files.flatMap((file) => readFileSync(join(core, file), 'utf8').split('\n').flatMap((line, at) => (/mkdtemp(Sync)?\((join\()?tmpdir\(\)/.test(line) ? [`${file}:${at + 1}`] : [])));
  assert.deepEqual(others, []);
});

test('takes what a unit test file run alone left as it was stopped at the next run, and no folder that says no process', async (t) => {
  const { at, env } = placeOf(t, 'exit 0');
  const another = 'prepare-site-a1B2c3';
  mkdirSync(at('tmp', another));
  const left = () => readdirSync(at('tmp')).filter((name) => name !== another && name !== 'node-compile-cache');
  // In a group of its own, so that it is stopped as Ctrl-C stops it, the test's process with the runner.
  const run = spawn(process.execPath, ['--test', join(core, 'tests/prepare-site.test.js')], { env, stdio: 'ignore', detached: true });
  const ended = once(run, 'exit');
  t.after(() => {
    try {
      process.kill(-run.pid, 'SIGKILL');
    } catch {
      // It has ended.
    }
  });
  await until('the file to make its folder', () => left().length > 0, { within: 15_000, every: 20 });
  process.kill(-run.pid, 'SIGKILL');
  await ended;
  assert.notDeepEqual(left(), [], 'nothing takes it away where the file is stopped');
  await until('its processes to be gone', () => {
    sweep(env);
    return left().length === 0;
  }, { within: 5000, every: 200 });
  assert.equal(existsSync(at('tmp', another)), true, 'another program\'s, by its name');
});

test('has every folder the unit tests make in the temporary folder named with the number of its process', () => {
  const named = /mkdtemp(?:Sync)?\(join\((?:realpathSync\()?tmpdir\(\)\)?, `konzilo-[a-z-]+(?:\$\{name\}-)?\$\{process\.pid\}-`\)/;
  const others = globSync('tests/**/*.{js,mjs,cjs}', { cwd: core }).sort().flatMap((file) => readFileSync(join(core, file), 'utf8').split('\n').flatMap((line, at) => (/mkdtemp(?:Sync)?\(.*tmpdir\(\)/.test(line) && !named.test(line) ? [`${file}:${at + 1}`] : [])));
  assert.deepEqual(others, []);
});
