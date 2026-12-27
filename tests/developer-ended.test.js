// How a developer's `konzilo dev`, `konzilo build` and `konzilo run <script>` end when a signal ends
// them (ADR 0011): a program that stops the command, or a terminal window that is closed, takes the
// command's container with it, so that no dev server goes on unseen and holds the site's port, and
// the command ends by that signal, as its exit status says. A stand-in Docker plays Compose both as
// it is in a terminal, where it goes on until its container is gone, and as it is without one, where
// it ends at the signal and leaves its container running. A script of `konzilo run`'s is asked to end,
// and has time to (script-end.js), before its container is removed.

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, beforeEach, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { parse } from 'yaml';

const core = fileURLToPath(new URL('../', import.meta.url)).replace(/\/$/, '');

// It keeps its containers as files in `containers` beside it: `docker compose run` makes one of the
// name it is given and stays until that is gone, exiting 137 then, or with the status in the file
// `status`, where one is, at once; `docker rm --force <name>` removes one. `docker stop` waits until the
// one it names has ended, which it does after the ms in the file `ends`, where that is, and not by
// itself where it is not, or the ms in the file `hurries`, where that is, after `docker kill`. A
// container that ends by itself has given back what its script wrote, which Compose, still there, says,
// and `docker attach` where Compose has ended before it, as it does by itself where the file `breaks`
// is, with status 1. What Docker is asked is in the file `asked`.
const DOCKER = `#!/usr/bin/env node
const { appendFileSync, existsSync, readFileSync, rmSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');
const beside = (name) => join(__dirname, name);
const args = process.argv.slice(2);
if (args[0] !== 'info') appendFileSync(beside('asked'), (args[0] === 'compose' ? 'run' : args.slice(0, -1).join(' ')) + '\\n');
const named = join(beside('containers'), args.at(-1));
const endsByItself = () => { writeFileSync(beside('given'), ''); rmSync(named, { force: true }); };
if (args[0] === 'info') {
  console.log('[name=userns]');
} else if (args[0] === 'rm') {
  if (existsSync(beside('going'))) {
    rmSync(beside('going'));
    process.exit(1);
  }
  rmSync(named, { force: true });
} else if (args[0] === 'stop') {
  if (!existsSync(named)) process.exit(1);
  if (existsSync(beside('ends'))) setTimeout(endsByItself, Number(readFileSync(beside('ends'), 'utf8')));
  setInterval(() => {
    if (existsSync(beside('killed')) && Date.now() >= Number(readFileSync(beside('killed'), 'utf8'))) endsByItself();
    if (!existsSync(named)) process.exit(0);
  }, 20);
} else if (args[0] === 'kill') {
  if (existsSync(beside('hurries'))) writeFileSync(beside('killed'), String(Date.now() + Number(readFileSync(beside('hurries'), 'utf8'))));
} else if (args[0] === 'inspect') {
  if (!existsSync(named)) process.exit(1);
  console.log('true');
} else if (args[0] === 'attach') {
  setInterval(() => {
    if (existsSync(named)) return;
    if (existsSync(beside('given'))) console.error('gave back what the script wrote');
    process.exit(0);
  }, 20);
} else {
  const container = join(beside('containers'), args[args.indexOf('--name') + 1]);
  const leaves = existsSync(beside('leaves'));
  for (const signal of ['SIGTERM', 'SIGHUP', 'SIGINT']) process.on(signal, () => { if (leaves) process.exit(130); });
  writeFileSync(container, String(process.pid));
  if (existsSync(beside('status'))) {
    rmSync(container);
    process.exit(Number(readFileSync(beside('status'), 'utf8')));
  }
  if (existsSync(beside('breaks'))) setTimeout(() => process.exit(1), 100);
  setInterval(() => {
    if (existsSync(container)) return;
    if (existsSync(beside('given'))) console.error('gave back what the script wrote');
    process.exit(137);
  }, 20);
}
`;

const COMMANDS = [['dev'], ['build'], ['run', 'check']];

describe('a developer\'s command that a signal ends', () => {
  let root;
  let bin;
  let site;
  before(() => {
    root = realpathSync(mkdtempSync(join(tmpdir(), `konzilo-ended-${process.pid}-`)));
    bin = join(root, 'bin');
    site = join(root, 'lantern');
    mkdirSync(join(bin, 'containers'), { recursive: true });
    mkdirSync(site);
    writeFileSync(join(bin, 'docker'), DOCKER);
    chmodSync(join(bin, 'docker'), 0o755);
    writeFileSync(join(site, 'package.json'), '{\n  "name": "lantern",\n  "scripts": { "check": "node check.js" },\n  "engines": { "konzilo": "0.42" }\n}\n');
    writeFileSync(join(site, '.env'), 'KONZILO_SITE=lantern\n');
  });
  after(() => rmSync(root, { recursive: true, force: true }));
  beforeEach(() => {
    for (const name of ['leaves', 'going', 'status', 'ends', 'hurries', 'killed', 'given', 'asked', 'breaks']) rmSync(join(bin, name), { force: true });
    rmSync(join(bin, 'containers'), { recursive: true });
    mkdirSync(join(bin, 'containers'));
  });

  const containers = () => readdirSync(join(bin, 'containers'));
  const asked = () => readFileSync(join(bin, 'asked'), 'utf8').trim().split('\n');
  // Konzilo's command `args`, sent `signal` once its container runs, or its whole group where `group`
  // is set, and each of `later`, { after, signal }, that long after it: { status, signal }, how it ended.
  const run = async (args, signal = null, { group = false, later = [], says = () => {} } = {}) => {
    const child = spawn(process.execPath, [join(core, 'bin/konzilo.js'), ...args], { cwd: site, detached: group, env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, KONZILO_CORE: core, KONZILO_SITE_DIR: site }, stdio: ['ignore', 'ignore', 'pipe'] });
    child.stderr.on('data', says);
    const ended = new Promise((resolve) => child.once('close', (status, by) => resolve({ status, signal: by })));
    if (signal !== null) {
      for (const by = Date.now() + 10_000; containers().length === 0 && Date.now() < by;) await new Promise((go) => setTimeout(go, 20));
      assert.equal(containers().length, 1, `${args.join(' ')} runs its container`);
      if (group) process.kill(-child.pid, signal);
      else child.kill(signal);
      for (const next of later) setTimeout(() => (group ? process.kill(-child.pid, next.signal) : child.kill(next.signal)), next.after);
    }
    const late = setTimeout(() => child.kill('SIGKILL'), 10_000);
    try {
      return await ended;
    } finally {
      clearTimeout(late);
    }
  };

  for (const signal of ['SIGTERM', 'SIGHUP', 'SIGINT']) {
    test(`takes its container with it, and ends by ${signal}`, async () => {
      writeFileSync(join(bin, 'ends'), '0');
      for (const args of COMMANDS) {
        assert.deepEqual(await run(args, signal), { status: null, signal }, args.join(' '));
        assert.deepEqual(containers(), [], args.join(' '));
      }
    });
  }

  test('takes its container with it where Compose ends at the signal and leaves it running', async () => {
    writeFileSync(join(bin, 'leaves'), '');
    writeFileSync(join(bin, 'ends'), '0');
    for (const args of COMMANDS) {
      assert.deepEqual(await run(args, 'SIGTERM'), { status: null, signal: 'SIGTERM' }, args.join(' '));
      assert.deepEqual(containers(), [], args.join(' '));
    }
  });

  // The container is asked by the signal, with far more than the ten seconds the script has in it, since
  // to give back what it wrote may take long, and Compose, whose words are the container's, is left to
  // say what was given back.
  for (const signal of ['SIGTERM', 'SIGHUP', 'SIGINT']) {
    test(`asks a script's container to end by ${signal}, and waits until what the script wrote is given back`, async () => {
      writeFileSync(join(bin, 'ends'), '1200');
      let said = '';
      const from = Date.now();
      assert.deepEqual(await run(['run', 'check'], signal, { says: (chunk) => { said += chunk; } }), { status: null, signal });
      assert.ok(Date.now() - from >= 1200);
      assert.deepEqual(asked().slice(0, 2), ['run', `stop --signal ${signal} -t 120`]);
      assert.match(said, /gave back what the script wrote/);
      assert.deepEqual(containers(), []);
    });
  }

  test('gives a script\'s container the same time whoever has Docker stop it', () => {
    const { services } = parse(readFileSync(join(core, 'compose/compose.yaml'), 'utf8'), { merge: true });
    assert.equal(services.develop.stop_grace_period, '2m');
    assert.equal(services.develop.init, true, 'whose signals the image\'s program takes as the leader of its group');
  });

  // Compose hands on a signal to the whole group, as Ctrl-C with no terminal for the container is, and
  // then ends: the script would be told twice, and what it says as it ends be lost.
  test('keeps Compose from a signal to the whole group, where a script\'s container has no terminal', async () => {
    writeFileSync(join(bin, 'leaves'), '');
    writeFileSync(join(bin, 'ends'), '600');
    let said = '';
    assert.deepEqual(await run(['run', 'check'], 'SIGINT', { group: true, says: (chunk) => { said += chunk; } }), { status: null, signal: 'SIGINT' });
    assert.match(said, /gave back what the script wrote/);
    assert.deepEqual(containers(), []);
  });

  // Which signals are one and which are two the command alone decides, and tells the container of a
  // second by a signal that means nothing else.
  test('tells the container of a second signal by one of its own, and waits on while what the script wrote is given back', async () => {
    writeFileSync(join(bin, 'hurries'), '6000');
    const from = Date.now();
    assert.deepEqual(await run(['run', 'check'], 'SIGINT', { later: [{ after: 800, signal: 'SIGTERM' }] }), { status: null, signal: 'SIGINT' });
    assert.ok(Date.now() - from >= 6800, 'nothing cuts it off');
    assert.deepEqual(asked().slice(0, 3), ['run', 'stop --signal SIGINT -t 120', 'kill --signal SIGUSR2']);
    assert.ok(existsSync(join(bin, 'given')));
    assert.deepEqual(containers(), []);
  });

  // A closed window sends the command its signal twice, by itself and by the launcher; Ctrl-C is a
  // person's each time.
  test('takes SIGTERM or SIGHUP twice within half a second for one, and SIGINT for a second at any time', async () => {
    writeFileSync(join(bin, 'hurries'), '0');
    writeFileSync(join(bin, 'ends'), '1500');
    for (const signal of ['SIGTERM', 'SIGHUP']) {
      rmSync(join(bin, 'asked'), { force: true });
      await run(['run', 'check'], signal, { later: [{ after: 200, signal }] });
      assert.ok(!asked().some((line) => line.startsWith('kill')), signal);
    }
    rmSync(join(bin, 'asked'), { force: true });
    writeFileSync(join(bin, 'ends'), '5000');
    const from = Date.now();
    await run(['run', 'check'], 'SIGINT', { later: [{ after: 200, signal: 'SIGINT' }] });
    assert.ok(asked().includes('kill --signal SIGUSR2'));
    assert.ok(Date.now() - from < 1700);
  });

  // As Ctrl-C twice where the output goes to another program: Docker's own command, which waits for
  // the container, is not ended by it, so that the container still gives back what it has.
  test('keeps Docker\'s own command from a second signal to the whole group', async () => {
    writeFileSync(join(bin, 'ends'), '1500');
    assert.deepEqual(await run(['run', 'check'], 'SIGINT', { group: true, later: [{ after: 800, signal: 'SIGINT' }] }), { status: null, signal: 'SIGINT' });
    assert.ok(existsSync(join(bin, 'given')));
    assert.deepEqual(asked().filter((line) => line.startsWith('rm')).length, 1, 'removed once, after it has ended');
  });

  test('ends all at once at a third signal, by force where the container does not', async () => {
    const from = Date.now();
    assert.deepEqual(await run(['run', 'check'], 'SIGTERM', { later: [{ after: 700, signal: 'SIGTERM' }, { after: 1400, signal: 'SIGTERM' }] }), { status: null, signal: 'SIGTERM' });
    assert.ok(Date.now() - from < 5000);
    assert.deepEqual(asked().filter((line) => line.startsWith('kill')).length, 2);
    assert.ok(asked().includes('rm --force'));
    assert.deepEqual(containers(), []);
  });

  // As `konzilo run <script> | head -2` does, of a script that goes on writing: Compose cannot write,
  // and ends, and the container knows nothing of it.
  test('ends the container that Compose, ended by itself, has left running, as at SIGTERM', async () => {
    writeFileSync(join(bin, 'breaks'), '');
    writeFileSync(join(bin, 'ends'), '300');
    for (const args of COMMANDS) {
      rmSync(join(bin, 'asked'), { force: true });
      let said = '';
      assert.deepEqual(await run(args, null, { says: (chunk) => { said += chunk; } }), { status: 1, signal: null }, args.join(' '));
      assert.deepEqual(containers(), [], args.join(' '));
      if (args[0] !== 'run') continue;
      assert.ok(asked().includes('stop --signal SIGTERM -t 120'));
      assert.match(said, /gave back what the script wrote/, 'which nobody else would say');
    }
  });

  // Docker removes a container that has ended by itself, and refuses a removal while it does: file
  // `going`, once.
  test('ends only once Docker says that the container is gone', async () => {
    writeFileSync(join(bin, 'ends'), '0');
    writeFileSync(join(bin, 'going'), '');
    await run(['run', 'check'], 'SIGTERM');
    assert.equal(asked().filter((line) => line.startsWith('rm')).length, 2);
  });

  test('ends konzilo dev and konzilo build at once, whose container is asked nothing', async () => {
    writeFileSync(join(bin, 'ends'), '5000');
    for (const args of [['dev'], ['build']]) {
      rmSync(join(bin, 'asked'), { force: true });
      await run(args, 'SIGTERM');
      assert.deepEqual([...new Set(asked())], ['run', 'rm --force'], args.join(' '));
    }
  });

  test('ends with its container\'s own status where none does', async () => {
    writeFileSync(join(bin, 'status'), '3');
    for (const args of COMMANDS) assert.deepEqual(await run(args), { status: 3, signal: null }, args.join(' '));
  });
});
