// How a developer's `konzilo dev`, `konzilo build` and `konzilo run <script>` end when a signal ends
// them (ADR 0011): a program that stops the command, or a terminal window that is closed, takes the
// command's container with it, so that no dev server goes on unseen and holds the site's port, and
// the command ends by that signal, as its exit status says. A stand-in Docker plays Compose both as
// it is in a terminal, where it goes on until its container is gone, and as it is without one, where
// it ends at the signal and leaves its container running.

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, beforeEach, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const core = fileURLToPath(new URL('../', import.meta.url)).replace(/\/$/, '');

// It keeps its containers as files in `containers` beside it: `docker compose run` makes one of the
// name it is given and stays until that is gone, exiting 137 then, or with the status in the file
// `status`, where one is, at once; `docker rm --force <name>` removes one.
const DOCKER = `#!/usr/bin/env node
const { existsSync, readFileSync, rmSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');
const beside = (name) => join(__dirname, name);
const args = process.argv.slice(2);
if (args[0] === 'info') {
  console.log('[name=userns]');
} else if (args[0] === 'rm') {
  rmSync(join(beside('containers'), args.at(-1)), { force: true });
} else {
  const container = join(beside('containers'), args[args.indexOf('--name') + 1]);
  const leaves = existsSync(beside('leaves'));
  for (const signal of ['SIGTERM', 'SIGHUP', 'SIGINT']) process.on(signal, () => { if (leaves) process.exit(130); });
  writeFileSync(container, String(process.pid));
  if (existsSync(beside('status'))) {
    rmSync(container);
    process.exit(Number(readFileSync(beside('status'), 'utf8')));
  }
  setInterval(() => { if (!existsSync(container)) process.exit(137); }, 20);
}
`;

const COMMANDS = [['dev'], ['build'], ['run', 'check']];

describe('a developer\'s command that a signal ends', () => {
  let root;
  let bin;
  let site;
  before(() => {
    root = realpathSync(mkdtempSync(join(tmpdir(), 'konzilo-ended-')));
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
    for (const name of ['leaves', 'status']) rmSync(join(bin, name), { force: true });
    rmSync(join(bin, 'containers'), { recursive: true });
    mkdirSync(join(bin, 'containers'));
  });

  const containers = () => readdirSync(join(bin, 'containers'));
  // Konzilo's command `args`, sent `signal` once its container runs: { status, signal }, how it ended.
  const run = async (args, signal = null) => {
    const child = spawn(process.execPath, [join(core, 'bin/konzilo.js'), ...args], { cwd: site, env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, KONZILO_CORE: core, KONZILO_SITE_DIR: site }, stdio: 'ignore' });
    const ended = new Promise((resolve) => child.once('exit', (status, by) => resolve({ status, signal: by })));
    if (signal !== null) {
      for (const by = Date.now() + 10_000; containers().length === 0 && Date.now() < by;) await new Promise((go) => setTimeout(go, 20));
      assert.equal(containers().length, 1, `${args.join(' ')} runs its container`);
      child.kill(signal);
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
      for (const args of COMMANDS) {
        assert.deepEqual(await run(args, signal), { status: null, signal }, args.join(' '));
        assert.deepEqual(containers(), [], args.join(' '));
      }
    });
  }

  test('takes its container with it where Compose ends at the signal and leaves it running', async () => {
    writeFileSync(join(bin, 'leaves'), '');
    for (const args of COMMANDS) {
      assert.deepEqual(await run(args, 'SIGTERM'), { status: null, signal: 'SIGTERM' }, args.join(' '));
      assert.deepEqual(containers(), [], args.join(' '));
    }
  });

  test('ends with its container\'s own status where none does', async () => {
    writeFileSync(join(bin, 'status'), '3');
    for (const args of COMMANDS) assert.deepEqual(await run(args), { status: 3, signal: null }, args.join(' '));
  });
});
