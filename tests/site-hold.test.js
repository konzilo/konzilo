// How one command that changes a server's site holds it against any other (src/update/site-hold.js,
// ADR 0013): a lock the kernel keeps on a file beside the site's folder, which goes with the process
// that holds it, however it ends, and which a command hands on to the release that takes it over.
// Which commands take it, and what each says, tests/hand-over.test.js holds, by the commands.

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { recordUse } from '../src/launcher/store.js';
import { SiteHeld, holdSite, siteHoldOf } from '../src/update/site-hold.js';
import { flockIn } from './lib/flock.js';

const MODULE = fileURLToPath(new URL('../src/update/site-hold.js', import.meta.url));
let folder;
let bin;
before(() => {
  folder = realpathSync(mkdtempSync(join(tmpdir(), `konzilo-site-hold-${process.pid}-`)));
  bin = flockIn(join(folder, 'bin'));
});
// Each holder a test that failed left running.
const holders = new Set();
after(() => {
  for (const child of holders) child.kill('SIGKILL');
  rmSync(folder, { recursive: true, force: true });
});

// Once no process has the number `pid`.
const gone = async (pid) => {
  for (;;) {
    try {
      process.kill(pid, 0);
    } catch {
      return;
    }
    await new Promise((go) => setTimeout(go, 20));
  }
};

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
  holders.add(child);
  child.once('exit', () => holders.delete(child));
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
  const [command, since] = readFileSync(siteHoldOf(at), 'utf8').split('\n');
  assert.equal(command, 'konzilo update');
  await assert.rejects(holdSite(at, 'konzilo start', { env: env() }), (error) => error instanceof SiteHeld && error.message === `konzilo update, begun at ${since}, still runs on this site, so konzilo start changes nothing meanwhile: run it again once that has ended`);
  assert.equal(readFileSync(siteHoldOf(at), 'utf8'), `konzilo update\n${since}\n${first.child.pid}\n`, 'the first is still what is said');
  // Another site's is not held.
  assert.ok(await holdSite(site(), 'konzilo start', { env: env() }) > 2);
  await first.end();
});

test('lets the next command go on where the one before it was killed, or the server restarted, whatever runs under its number since', async () => {
  const at = site();
  const first = await holder(at, 'konzilo update');
  await first.end('SIGKILL');
  assert.match(readFileSync(siteHoldOf(at), 'utf8'), /^konzilo update\n/, 'its words are left there, which hold nothing');
  const next = await holder(at, 'konzilo start');
  assert.match(readFileSync(siteHoldOf(at), 'utf8'), /^konzilo start\n/);
  await next.end('SIGTERM');
  // After a restart the file is all that is left, and no process holds it: that this process has
  // the number the killed one had tells nothing, since no number is asked.
  writeFileSync(siteHoldOf(at), `konzilo update\n2026-12-17T12:00:00Z\n${process.pid}\n`);
  assert.ok(await holdSite(at, 'konzilo update', { env: env() }) > 2);
});

// The holder writes its words once it has the hold, so that for a moment those of an earlier command
// are there, and on a disk where it can write none, they stay.
test('shows no words older than the hold\'s taker as its own', async () => {
  const at = site();
  const first = await holder(at, 'konzilo update', { code: `const { writeFileSync } = await import('node:fs'); writeFileSync(${JSON.stringify(siteHoldOf(at))}, 'konzilo restore\\n2026-12-16T12:00:00Z\\n99999999\\n');` });
  const refused = holdSite(at, 'konzilo start', { env: env() });
  setTimeout(() => writeFileSync(siteHoldOf(at), `konzilo update\n2026-12-17T12:00:00Z\n${first.child.pid}\n`), 400);
  await assert.rejects(refused, (error) => error instanceof SiteHeld && error.message.startsWith('konzilo update, begun at 2026-12-17T12:00:00Z, still runs on this site, so konzilo start changes nothing meanwhile'));
  writeFileSync(siteHoldOf(at), '');
  await assert.rejects(holdSite(at, 'konzilo start', { env: env() }), (error) => error instanceof SiteHeld && error.message === 'another command still runs on this site, so konzilo start changes nothing meanwhile: run it again once that has ended');
  await first.end();
});

// Docker, asked by a command that is killed, such as one whose SSH connection was lost, works on:
// `docker compose up`, for one, goes on starting the site. How Docker runs, which a command asks first
// on Linux, does nothing to the site, and is answered at once.
test('holds the site for as long as a Docker command it runs works, though the command itself is killed', async () => {
  const at = site();
  const asked = join(folder, `asked-${made}`);
  const docker = join(folder, `docker-${made}`);
  mkdirSync(docker);
  writeFileSync(join(docker, 'docker'), `#!/bin/sh\n[ "$1" = info ] && exit\necho $$ >'${asked}.new'\nmv '${asked}.new' '${asked}'\nexec sleep 60\n`, { mode: 0o755 });
  const code = `import { holdSite } from ${JSON.stringify(MODULE)}; import { dockerOf } from ${JSON.stringify(fileURLToPath(new URL('../src/archive/compose-project.js', import.meta.url)))}; await holdSite(${JSON.stringify(at)}, 'konzilo update'); dockerOf({ folder: ${JSON.stringify(at)} }).compose('up', '--wait');`;
  const child = spawn(process.execPath, ['--input-type=module', '-e', code], { env: env({ PATH: `${docker}:${bin}:${process.env.PATH}` }), stdio: 'ignore' });
  while (!existsSync(asked)) await new Promise((go) => setTimeout(go, 20));
  await new Promise((done) => {
    child.once('exit', done);
    child.kill('SIGKILL');
  });
  const pid = Number(readFileSync(asked, 'utf8'));
  try {
    const [, since] = readFileSync(siteHoldOf(at), 'utf8').split('\n');
    await assert.rejects(holdSite(at, 'konzilo start', { env: env() }), (error) => error instanceof SiteHeld && error.message === `konzilo update, begun at ${since}, was stopped, but what it started still runs on this site, so konzilo start changes nothing meanwhile: run it again once that has ended`);
  } finally {
    process.kill(pid);
  }
  await gone(pid);
  assert.ok(await holdSite(at, 'konzilo start', { env: env() }) > 2);
});

test('holds nothing for any other program a command left running, so that it holds up no other', async () => {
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
  assert.equal(await holdSite(at, 'konzilo restore', { env: env({ KONZILO_HOLDS_SITE: '9' }) }), null, 'held by the install line, whose open file did not reach it');
  await first.end();
});

test('refuses a command that began by the release in use before another took the site to a newer one, and lets the next one go on', async () => {
  const at = site();
  const store = join(folder, `store-${made}`);
  recordUse(store, at, '0.43.0');
  assert.ok(await holdSite(at, 'konzilo start', { env: env({ KONZILO_STORE: store }), release: '0.43.0' }) > 2);
  const other = site();
  recordUse(store, other, '0.43.1');
  await assert.rejects(holdSite(other, 'konzilo start', { env: env({ KONZILO_STORE: store }), release: '0.43.0' }), (error) => error instanceof SiteHeld && error.message === 'another command took the site from Konzilo 0.43.0 to Konzilo 0.43.1 just before this one, so konzilo start changes nothing: run it again');
});

test('keeps the hold\'s file one any account reads, and says why where it cannot take it', async () => {
  const at = site();
  await holdSite(at, 'konzilo start', { env: env() });
  assert.equal(statSync(siteHoldOf(at)).mode & 0o644, 0o644);
  // One that may not write there is told whom to run it as.
  const closed = site();
  chmodSync(join(closed, '..'), 0o555);
  try {
    if (process.getuid() !== 0) await assert.rejects(holdSite(closed, 'konzilo start', { env: env() }), (error) => error instanceof SiteHeld && /^cannot hold the site against another command, by .*\/site-hold: EACCES.*, so konzilo start changes nothing: let \S+, the account that owns the site's folder, write in the folder it lies in, and run it again$/.test(error.message));
  } finally {
    chmodSync(join(closed, '..'), 0o755);
  }
  // One whose flock fails holds nothing, and changes nothing either.
  const broken = join(folder, 'broken');
  mkdirSync(broken);
  writeFileSync(join(broken, 'flock'), '#!/bin/sh\necho "flock: 3: No locks available" >&2\nexit 71\n', { mode: 0o755 });
  await assert.rejects(holdSite(site(), 'konzilo start', { env: { PATH: `${broken}:${process.env.PATH}` } }), (error) => error instanceof SiteHeld && /^cannot hold the site against another command, by .*\/site-hold: flock: 3: No locks available, so konzilo start changes nothing: run it again once that is put right$/.test(error.message));
  // A machine with no flock, which no server is, holds nothing, and says so.
  const said = [];
  assert.equal(await holdSite(site(), 'konzilo start', { env: { PATH: join(folder, 'nothing') }, log: (line) => said.push(line) }), null);
  assert.deepEqual(said, ['this machine has no flock, so nothing keeps another command from changing the site meanwhile']);
});
