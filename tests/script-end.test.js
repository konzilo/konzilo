// How a site's own script, run by `konzilo run <script>` in Konzilo's image, ends where a signal
// ends it (ADR 0011): each process of the script is told, and has time to end by itself; what has
// not ended by then is killed, and a second signal ends the wait at once, which the command on the
// computer tells by one of its own, and a terminal by its key. A process of its own stands in for the
// image's program, the leader of its group, as the container's init makes it.

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, test } from 'node:test';

import { endGroup, PROCESSES } from './lib/processes.js';

const MODULES = new URL('../src/developer/', import.meta.url).href;

// Writes what it is told in the file `told`, and `cleaned` once it has cleaned up, after `ms`.
const cleansUp = (ms) => `const { appendFileSync, writeFileSync } = require('node:fs');
for (const signal of ['SIGTERM', 'SIGINT', 'SIGHUP']) process.on(signal, () => {
  appendFileSync('told', signal + '\\n');
  setTimeout(() => { writeFileSync('cleaned', 'x'); process.exit(0); }, ${ms});
});
setTimeout(() => {}, 60000);
writeFileSync('waits', String(process.pid));
`;

describe('a site\'s script that a signal ends', () => {
  let folder;
  let child = null;
  beforeEach(() => {
    folder = realpathSync(mkdtempSync(join(tmpdir(), `konzilo-script-end-${process.pid}-`)));
  });
  afterEach(() => {
    if (child) endGroup(child);
    child = null;
    rmSync(folder, { recursive: true, force: true });
  });

  const there = (name) => existsSync(join(folder, name));
  const text = (name) => (there(name) ? readFileSync(join(folder, name), 'utf8') : null);
  const until = async (is, what, within = 15_000) => {
    for (const by = Date.now() + within; !is() && Date.now() < by;) await new Promise((go) => setTimeout(go, 20));
    assert.ok(is(), what);
  };
  // Runs the script `line` of a package.json in a program of its own group, and gives, once the
  // script waits, { signal(name), key(name), ended }: a signal to the program alone, as the init
  // hands one on, or to its whole group, as a key in a terminal is; and how it ended, with how long
  // that took from the first signal.
  const run = async (line, files, { time = 10_000, terminal = false, npm = null, more = {} } = {}) => {
    writeFileSync(join(folder, 'package.json'), JSON.stringify({ name: 'lantern', scripts: { check: line, ...more } }));
    for (const [name, body] of Object.entries(files)) writeFileSync(join(folder, name), body);
    // An npm of the test's own, first on the PATH.
    if (npm) writeFileSync(join(folder, 'npm'), `#!/usr/bin/env node\n${npm}`, { mode: 0o755 });
    const program = `import { execFileSync } from 'node:child_process';
      import { askedToEnd } from '${MODULES}ending.js';
      import { runScript } from '${MODULES}script-end.js';
      const other = process.platform === 'linux' ? {} : { processes: ${PROCESSES} };
      const asked = askedToEnd({ terminal: ${terminal}, third: () => process.exit(9) });
      const status = await runScript(process.cwd(), 'check', ['given'], process.env, { asked, time: ${time}, terminal: ${terminal}, log: console.error, ...other });
      console.log(JSON.stringify({ status, by: asked.by }));
      process.exit();`;
    child = spawn(process.execPath, ['--input-type=module', '--eval', program], { cwd: folder, env: { ...process.env, PATH: `${folder}:${process.env.PATH}` }, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    let said = '';
    child.stdout.on('data', (chunk) => { out += chunk; });
    child.stderr.on('data', (chunk) => { said += chunk; });
    const closed = new Promise((resolve) => child.once('close', (status, by) => resolve({ status, by })));
    let from = null;
    return {
      signal: (name) => { from ??= Date.now(); process.kill(child.pid, name); },
      key: (name) => { from ??= Date.now(); process.kill(-child.pid, name); },
      ended: async () => {
        const { status, by } = await closed;
        assert.equal(status, 0, `${by ?? ''} ${said}`);
        return { ...JSON.parse(out.trim().split('\n').at(-1)), took: from === null ? 0 : Date.now() - from, said };
      },
    };
  };
  // One that has ended is taken for alive until the system has taken it away, an instant later.
  const alive = (pid) => {
    try {
      process.kill(pid, 0);
      return true;
    } catch {
      return false;
    }
  };

  test('gives a script\'s own status, and what it is given, where no signal ends it', async () => {
    const script = await run('node check.js', { 'check.js': 'process.exit(process.argv[2] === "given" ? 3 : 4);' });
    const { status, by } = await script.ended();
    assert.deepEqual({ status, by }, { status: 3, by: null });
  });

  for (const signal of ['SIGTERM', 'SIGHUP', 'SIGINT']) {
    test(`tells a script of ${signal}, once, and waits for it to clean up`, async () => {
      const script = await run('node check.js', { 'check.js': cleansUp(700) });
      await until(() => there('waits'), 'the script waits');
      script.signal(signal);
      const { status, by } = await script.ended();
      assert.deepEqual({ status, by }, { status: { SIGTERM: 143, SIGHUP: 129, SIGINT: 130 }[signal], by: signal });
      assert.equal(text('told'), `${signal}\n`);
      assert.ok(there('cleaned'));
    });
  }

  // The shell of the inner script gives its place to what it runs, so that npm, which hands a signal on
  // to its child, would tell the script itself.
  test('tells a script that another calls by npm once, whatever its own npm would hand on', async () => {
    const script = await run('npm run --silent inner', { 'check.js': cleansUp(700) }, { more: { inner: 'exec node check.js' } });
    await until(() => there('waits'), 'the script waits');
    script.signal('SIGTERM');
    await script.ended();
    assert.equal(text('told'), 'SIGTERM\n');
    assert.ok(there('cleaned'));
  });

  test('waits for every process of a script of several, whose shell and npm end before them', async () => {
    const script = await run('node check.js && node never.js', { 'check.js': cleansUp(700), 'never.js': 'require("node:fs").writeFileSync("ran", "x");' });
    await until(() => there('waits'), 'the script waits');
    script.signal('SIGTERM');
    await script.ended();
    assert.equal(text('told'), 'SIGTERM\n');
    assert.ok(there('cleaned'));
    assert.equal(there('ran'), false, 'the shell went on to nothing more');
  });

  // npm takes some tenths of a second before it starts the script, and is all there is to tell.
  test('ends npm at once where it has not started the script yet, which then never starts', async () => {
    const script = await run('node check.js', { 'check.js': cleansUp(0) }, { npm: `require('node:fs').writeFileSync('npm-there', 'x');
      setTimeout(() => require('node:child_process').spawn('node', ['check.js'], { stdio: 'inherit' }), 1000);` });
    await until(() => there('npm-there'), 'npm has started');
    script.signal('SIGTERM');
    const { by, took } = await script.ended();
    assert.equal(by, 'SIGTERM');
    assert.ok(took < 900, `${took} ms`);
    assert.equal(there('waits'), false);
  });

  // As a script that ignores the signal, or is stuck: what it had written is there to be given back.
  test('kills what has not ended when the time is out, and says so', async () => {
    const script = await run('node check.js', { 'check.js': cleansUp(60_000) }, { time: 1500 });
    await until(() => there('waits'), 'the script waits');
    const pid = Number(text('waits'));
    script.signal('SIGTERM');
    const { status, by, took, said } = await script.ended();
    assert.deepEqual({ status, by }, { status: 143, by: 'SIGTERM' });
    assert.ok(took >= 1500 && took < 5000, `${took} ms`);
    await until(() => !alive(pid), 'the script is gone', 2000);
    assert.equal(there('cleaned'), false);
    assert.match(said, /check has 1\.5 s to end; press Ctrl-C again to end it at once\n.*check did not end in 1\.5 s, and was stopped/s);
  });

  // The command on the computer alone decides which signals are one and which are two.
  test('ends the wait at once where the command says that a second signal has come, and never by itself', async () => {
    const script = await run('node check.js', { 'check.js': cleansUp(60_000) }, { time: 30_000 });
    await until(() => there('waits'), 'the script waits');
    const pid = Number(text('waits'));
    script.signal('SIGHUP');
    await new Promise((go) => setTimeout(go, 700));
    for (const signal of ['SIGHUP', 'SIGTERM', 'SIGINT']) script.signal(signal);
    await new Promise((go) => setTimeout(go, 700));
    assert.ok(alive(pid), 'it still has its time');
    script.signal('SIGUSR2');
    const { by, took, said } = await script.ended();
    assert.equal(by, 'SIGHUP', 'the first');
    assert.ok(took < 5000, `${took} ms`);
    await until(() => !alive(pid), 'the script is gone', 2000);
    assert.equal(text('told'), 'SIGHUP\n');
    assert.doesNotMatch(said, /did not end in/, 'as whoever ended it knows');
  });

  // Two commands of Docker's bring them, which may overtake one another.
  test('ends the script at once too where the word of a second signal comes before the first', async () => {
    const script = await run('node check.js', { 'check.js': cleansUp(60_000) }, { time: 30_000 });
    await until(() => there('waits'), 'the script waits');
    script.signal('SIGUSR2');
    await new Promise((go) => setTimeout(go, 100));
    script.signal('SIGINT');
    const { status, by, took } = await script.ended();
    assert.deepEqual({ status, by }, { status: 130, by: 'SIGINT' });
    assert.ok(took < 5000, `${took} ms`);
  });

  test('ends the wait at once at a key pressed again in its terminal, however soon', async () => {
    const script = await run('node check.js; true', { 'check.js': cleansUp(60_000) }, { terminal: true, time: 30_000 });
    await until(() => there('waits'), 'the script waits');
    script.key('SIGINT');
    await new Promise((go) => setTimeout(go, 200));
    script.key('SIGINT');
    const { by, took } = await script.ended();
    assert.equal(by, 'SIGINT');
    assert.ok(took < 5000, `${took} ms`);
  });

  // The kernel sends the signal of a key to every process of the terminal's group, npm among them,
  // which hands it on to its own child, as it does on the computer itself.
  test('tells a script nothing of a key pressed in its terminal, which it is told of by the terminal', async () => {
    const script = await run('node check.js; true', { 'check.js': cleansUp(700) }, { terminal: true });
    await until(() => there('waits'), 'the script waits');
    script.key('SIGINT');
    const { status, by } = await script.ended();
    assert.deepEqual({ status, by }, { status: 130, by: 'SIGINT' });
    assert.equal(text('told'), 'SIGINT\n');
    assert.ok(there('cleaned'));
  });
});
