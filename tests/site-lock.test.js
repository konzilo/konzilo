// How one command that changes a server's site holds it against any other (src/update/site-lock.js,
// ADR 0013): a lock the kernel keeps on a file beside the site's folder, which goes with the process
// that holds it, however it ends, and which a command hands on to the release that takes it over.
// Which commands take it, and what each says, tests/hand-over.test.js holds, by the commands.

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { recordUse } from '../src/launcher/store.js';
import { SiteHeld, holdSite, siteLockOf } from '../src/update/site-lock.js';
import { flockIn } from './lib/flock.js';

const MODULE = fileURLToPath(new URL('../src/update/site-lock.js', import.meta.url));
let folder;
let bin;
before(() => {
  folder = realpathSync(mkdtempSync(join(tmpdir(), 'konzilo-site-lock-')));
  bin = flockIn(join(folder, 'bin'));
});
after(() => rmSync(folder, { recursive: true, force: true }));

let made = 0;
const site = () => {
  made += 1;
  const at = join(folder, `server-${made}`, 'site');
  mkdirSync(at, { recursive: true });
  return at;
};
const env = (more = {}) => ({ PATH: `${bin}:${process.env.PATH}`, ...more });

// Another process that holds the site in `at` as `command`, until it is ended: once it holds it.
async function holder(at, command, { code = '' } = {}) {
  const child = spawn(process.execPath, ['--input-type=module', '-e', `import { holdSite } from ${JSON.stringify(MODULE)}; const fd = await holdSite(${JSON.stringify(at)}, ${JSON.stringify(command)}); ${code} process.stdout.write('held\\n'); setInterval(() => {}, 1000);`], { env: env(), stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise((done, fail) => {
    child.stdout.once('data', done);
    child.once('exit', (status) => fail(new Error(`the holder ended with ${status}`)));
  });
  return { child, end: (signal = 'SIGKILL') => new Promise((done) => {
    child.once('exit', done);
    child.kill(signal);
  }) };
}

test('refuses a second command while one runs, saying which and since when, and changes nothing', async () => {
  const at = site();
  const first = await holder(at, 'konzilo update');
  const [command, since] = readFileSync(siteLockOf(at), 'utf8').split('\n');
  assert.equal(command, 'konzilo update');
  await assert.rejects(holdSite(at, 'konzilo start', { env: env() }), (error) => error instanceof SiteHeld && error.message === `konzilo update, begun at ${since}, still runs on this site, so konzilo start changes nothing meanwhile: run it again once that has ended`);
  assert.equal(readFileSync(siteLockOf(at), 'utf8'), `konzilo update\n${since}\n`, 'the first is still what is said');
  // Another site's is not held.
  assert.ok(await holdSite(site(), 'konzilo start', { env: env() }) > 2);
  await first.end();
});

test('lets the next command go on where the one before it was killed, or the server restarted, whatever runs under its number since', async () => {
  const at = site();
  const first = await holder(at, 'konzilo update');
  await first.end('SIGKILL');
  assert.match(readFileSync(siteLockOf(at), 'utf8'), /^konzilo update\n/, 'its words are left there, which hold nothing');
  const next = await holder(at, 'konzilo start');
  assert.match(readFileSync(siteLockOf(at), 'utf8'), /^konzilo start\n/);
  await next.end('SIGTERM');
  // After a restart the file is all that is left, and no process holds it: that this process has
  // the number the killed one had tells nothing, since no number is asked.
  writeFileSync(siteLockOf(at), `konzilo update\n2026-12-17T12:00:00Z\n${process.pid}\n`);
  assert.ok(await holdSite(at, 'konzilo update', { env: env() }) > 2);
});

test('holds nothing for what a command starts, so that a program it left running holds up no other', async () => {
  const at = site();
  const left = join(folder, `left-${made}`);
  const first = await holder(at, 'konzilo update', { code: `const { spawn } = await import('node:child_process'); const { writeFileSync } = await import('node:fs'); const one = spawn('sleep', ['60'], { stdio: 'ignore', detached: true }); writeFileSync(${JSON.stringify(left)}, String(one.pid));` });
  await first.end();
  const pid = Number(readFileSync(left, 'utf8'));
  try {
    process.kill(pid, 0);
    assert.ok(await holdSite(at, 'konzilo start', { env: env() }) > 2);
  } finally {
    process.kill(pid);
  }
});

test('goes on, taking nothing anew, where the command before it holds the site for it', async () => {
  const at = site();
  const first = await holder(at, 'konzilo restore');
  assert.equal(await holdSite(at, 'konzilo restore', { env: env({ KONZILO_HOLDS_SITE: '3' }) }), 3, 'the open file the release before handed on');
  assert.equal(await holdSite(at, 'konzilo restore', { env: env({ KONZILO_HOLDS_SITE: 'line' }) }), null, 'held by the install line');
  await first.end();
});

test('refuses a command that began by the release in use before another took the site to a newer one, and lets the next one go on', async () => {
  const at = site();
  const store = join(folder, `store-${made}`);
  recordUse(store, at, '0.43.0');
  assert.ok(await holdSite(at, 'konzilo start', { env: env({ KONZILO_STORE: store }), release: '0.43.0' }) > 2);
  const other = site();
  recordUse(store, other, '0.43.1');
  await assert.rejects(holdSite(other, 'konzilo start', { env: env({ KONZILO_STORE: store }), release: '0.43.0' }), (error) => error instanceof SiteHeld && error.message === 'the site was taken to Konzilo 0.43.1 as this command began by Konzilo 0.43.0, so konzilo start changes nothing: run it again');
});

test('keeps the lock\'s file one any account reads, and says why where it cannot take it', async () => {
  const at = site();
  await holdSite(at, 'konzilo start', { env: env() });
  assert.equal(statSync(siteLockOf(at)).mode & 0o644, 0o644);
  // One that may not write there is told whom to run it as.
  const closed = site();
  chmodSync(join(closed, '..'), 0o555);
  try {
    if (process.getuid() !== 0) await assert.rejects(holdSite(closed, 'konzilo start', { env: env() }), (error) => error instanceof SiteHeld && /^cannot hold the site against another command, by .*\/command-lock: .*: run it as the account that owns the site's folder, which writes beside it$/.test(error.message));
  } finally {
    chmodSync(join(closed, '..'), 0o755);
  }
  // A machine with no flock, which no server is, holds nothing, and says so.
  const said = [];
  assert.equal(await holdSite(site(), 'konzilo start', { env: { PATH: join(folder, 'nothing') }, log: (line) => said.push(line) }), null);
  assert.deepEqual(said, ['finds no flock, so nothing keeps another command from changing the site meanwhile']);
});
