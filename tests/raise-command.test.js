// The command of a release before, as a raise runs it (raise/lib/command.js), by a launcher that stands
// in for it: a command that runs as the raise is stopped is ended before anything it works on is
// removed.

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';

import { commandIn } from '../raise/lib/command.js';

let folder;
before(() => {
  folder = mkdtempSync(join(tmpdir(), `konzilo-raise-command-${process.pid}-`));
  mkdirSync(join(folder, 'src/launcher'), { recursive: true });
  writeFileSync(join(folder, 'package.json'), '{ "type": "module" }');
  writeFileSync(join(folder, 'src/launcher/main.js'), `if (process.argv[2] === 'up') {
  process.on('SIGTERM', () => setTimeout(() => { console.log('ended in good order'); process.exit(143); }, 100));
  console.log('starting');
  setInterval(() => {}, 1000);
} else console.log(process.argv.slice(2).join(' '), process.env.KONZILO_STORE);
`);
});
after(() => rmSync(folder, { recursive: true, force: true }));

test('runs with the settings given', async () => {
  const konzilo = commandIn(folder, { KONZILO_STORE: '/a/store' });
  assert.deepEqual(await konzilo(['down', '--volumes'], { cwd: folder }), { status: 0, stdout: 'down --volumes /a/store\n', stderr: '' });
});

test('is ended, and waited for, where the raise is stopped, and runs nothing after that', { timeout: 20_000 }, async () => {
  const konzilo = commandIn(folder, {});
  const up = konzilo(['up'], { cwd: folder });
  await new Promise((go) => setTimeout(go, 500));
  await konzilo.stop();
  const { status, stdout } = await up;
  assert.equal(status, 143);
  assert.match(stdout, /ended in good order/);
  await assert.rejects(konzilo(['up'], { cwd: folder }), /the raise was stopped/);
});
