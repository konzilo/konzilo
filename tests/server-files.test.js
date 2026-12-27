// How the server test's invocation runs its files, the site's and the budgets' one after the other and
// the raise's beside the site's (server/lib/files.js): the raise's begins once the site's has the servers
// it needs, and has ended before the budgets begin; after a site file or a raise that did not pass
// whole, the budgets' file is not run in a run with the production CA, and no server is made for it,
// and is run as ever with the staging CA; which test failed first; that a run that is stopped ends
// once its files have removed what they made; that a file that hangs is stopped at its limit in the
// same way; and that one which does not end by that is killed. By stand-in files that Node's runner
// runs, in a process of its own.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { LIMITS, REMOVAL } from '../server/lib/files.js';

const runner = new URL('../server/lib/files.js', import.meta.url).href;

// What runFiles gives for a site file of the text `site`, and a budgets' file that makes its server
// as its setup begins, with whether that server was made, and what was said and printed; with the
// text `raise`, a raise's file run beside them, both given `$FOLDER` as their folder. The site's file
// has the servers it needs once it has written `servers` there, where `waits` says that the raise's
// waits for them; the run is stopped once either has written `$FOLDER/stop`; and `limits` are the
// files' own, and `removal` the time one that is stopped has to end, where given. `left` is what the site's file left of `$FOLDER/server` and `$FOLDER/record`.
function ran(site, { production, raise = null, waits = false, limits, removal }) {
  const folder = mkdtempSync(join(tmpdir(), `konzilo-server-files-${process.pid}-`));
  try {
    const made = join(folder, 'server-made');
    writeFileSync(join(folder, 'site.test.mjs'), `import { after, before, describe, test } from 'node:test';\n${site.replaceAll('$FOLDER', folder)}\n`);
    if (raise) writeFileSync(join(folder, 'raise.test.mjs'), `import { test } from 'node:test';\n${raise.replaceAll('$FOLDER', folder)}\n`);
    writeFileSync(join(folder, 'budgets.test.mjs'), `import { before, describe, test } from 'node:test';
import { writeFileSync } from 'node:fs';
describe('the budgets', () => {
  before(() => writeFileSync(${JSON.stringify(made)}, String(Date.now())));
  test('holds the start to its budget', () => {});
  test('holds the idle memory to its budget', () => {});
});
`);
    const files = ['site', 'budgets'].map((name) => join(folder, `${name}.test.mjs`));
    const { NODE_TEST_CONTEXT, ...env } = process.env;
    writeFileSync(join(folder, 'invocation.mjs'), `import { existsSync } from 'node:fs';
import { runFiles } from ${JSON.stringify(runner)};
const said = [];
const stop = new AbortController();
const written = async (name, signal) => { while (!signal.aborted && !existsSync(${JSON.stringify(folder)} + '/' + name)) await new Promise((go) => setTimeout(go, 50)); };
written('stop', stop.signal).then(() => stop.abort());
const room = ${waits ? '(signal) => written("servers", signal)' : 'undefined'};
const given = await runFiles({ signal: stop.signal, room, files: ${JSON.stringify(files)}, beside: ${JSON.stringify(raise ? [join(folder, 'raise.test.mjs')] : [])}, production: ${production}, limits: ${JSON.stringify(limits)}, removal: ${JSON.stringify(removal)}, say: (line) => said.push(line), out: process.stderr });
console.log(JSON.stringify({ ...given, said, cleaned: existsSync(${JSON.stringify(join(folder, 'cleaned'))}) }));
process.exit(0);
`);
    const done = spawnSync(process.execPath, [join(folder, 'invocation.mjs')], { encoding: 'utf8', env });
    assert.equal(done.status, 0, done.stderr);
    return { ...JSON.parse(done.stdout), made: existsSync(made), left: ['server', 'record'].filter((name) => existsSync(join(folder, name))), printed: done.stderr };
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

const GREEN = 'test(\'installs the site\', () => {});\ntest(\'updates the site\', () => {});';
const RED = 'test(\'installs the site\', () => {});\ntest(\'updates the site\', () => { throw new Error(\'it fell\'); });\ntest(\'restores the site\', (t) => t.skip(\'it stands on the update, which failed\'));';

test('makes no budgets\' server after a red site file in a run with the production CA, whose certificates only a release takes', () => {
  const { made, held, counts, success, first, said, printed } = ran(RED, { production: true });
  assert.equal(made, false);
  assert.match(printed, /updates the site/, 'the site file is run, and what its tests did printed');
  assert.equal(held, 'the site test did not pass whole, so this run can certify no release, and the budgets are not measured: no server is made for them, and no certificate taken for their names');
  assert.deepEqual(said, [held]);
  assert.deepEqual(counts, { passed: 1, failed: 1, skipped: 1 });
  assert.equal(success, false);
  assert.equal(first, 'updates the site');
});

test('runs the budgets after a red site file with the staging CA, for the evidence they give of their own', () => {
  const { made, held, counts, success, first, said } = ran(RED, { production: false });
  assert.deepEqual([made, held, success, first, said], [true, null, false, 'updates the site', []]);
  assert.deepEqual(counts, { passed: 3, failed: 1, skipped: 1 });
});

test('runs both files after a green site file, whichever the CA', () => {
  const { made, held, counts, success, first } = ran(GREEN, { production: true });
  assert.deepEqual([made, held, success, first], [true, null, true, null]);
  assert.deepEqual(counts, { passed: 4, failed: 0, skipped: 0 });
});

test('makes no budgets\' server with the production CA after a site file that skipped a test, which certifies nothing either', () => {
  const { made, success, first, counts } = ran('test(\'installs the site\', () => {});\ntest(\'updates the site\', { skip: \'no adapter\' }, () => {});', { production: true });
  assert.deepEqual([made, success, first], [false, true, null]);
  assert.deepEqual(counts, { passed: 1, failed: 0, skipped: 1 });
});

test('names a setup that failed as the first failure, by its suite, and not the tests that never ran for it, which count as failed', () => {
  const { counts, first } = ran('describe(\'a site on a server of its own\', () => {\n  before(() => { throw new Error(\'no room for a server\'); });\n  test(\'installs the site\', () => {});\n});', { production: true });
  assert.equal(first, 'the setup or the cleanup of "a site on a server of its own"');
  assert.deepEqual(counts, { passed: 0, failed: 1, skipped: 0 });
});

// Each of two files ends only once the other has begun.
const meets = (name, other) => `test('${name} meets ${other}', async () => {
  const { existsSync, writeFileSync } = await import('node:fs');
  writeFileSync('$FOLDER/${name}', '');
  for (const deadline = Date.now() + 20_000; !existsSync('$FOLDER/${other}');) {
    if (Date.now() > deadline) throw new Error('${other} never began');
    await new Promise((go) => setTimeout(go, 50));
  }
});`;

test('runs the raise beside the site file, its tests counted with the others\', and what they did printed in one piece', () => {
  const { counts, success, made, printed } = ran(meets('site', 'raise'), { production: true, raise: meets('raise', 'site') });
  assert.deepEqual([success, made], [true, true]);
  assert.deepEqual(counts, { passed: 4, failed: 0, skipped: 0 });
  assert.match(printed, /raise meets site/);
});

// A file that says in $FOLDER/`name` when it began and when it ended, `ms` later.
const timed = (name, ms) => `test('${name} runs', async () => {
  const { appendFileSync } = await import('node:fs');
  appendFileSync('$FOLDER/times', '${name} began\\n');
  await new Promise((go) => setTimeout(go, ${ms}));
  appendFileSync('$FOLDER/times', '${name} ended\\n');
});`;

test('begins the raise once the site file has the servers it needs, so that it takes no room of theirs', () => {
  const site = `test('makes its servers', async () => {
  const { appendFileSync, existsSync, writeFileSync } = await import('node:fs');
  await new Promise((go) => setTimeout(go, 1000));
  if (existsSync('$FOLDER/times')) throw new Error('the raise began first');
  writeFileSync('$FOLDER/servers', '');
});
${meets('site', 'raise')}`;
  const { success, counts } = ran(site, { production: true, waits: true, raise: `${timed('raise', 0)}\n${meets('raise', 'site')}` });
  assert.deepEqual([success, counts], [true, { passed: 6, failed: 0, skipped: 0 }]);
});

test('begins the raise after a site file that never had its servers with the staging CA, and not at all with the production CA', () => {
  const falls = 'test(\'makes its servers\', () => { throw new Error(\'no room\'); });';
  const staging = ran(falls, { production: false, waits: true, raise: timed('raise', 0) });
  assert.deepEqual([staging.made, staging.counts], [true, { passed: 3, failed: 1, skipped: 0 }]);
  const production = ran(falls, { production: true, waits: true, raise: timed('raise', 0) });
  assert.deepEqual([production.made, production.counts], [false, { passed: 0, failed: 1, skipped: 0 }]);
});

test('begins the budgets once the raise has ended, so that nothing competes with a measure, and a raise that is red late holds them back', () => {
  const late = `test('loses a post', async () => { await new Promise((go) => setTimeout(go, 3000)); throw new Error('lost'); });`;
  const { made, held, first } = ran(GREEN, { production: true, raise: late });
  assert.deepEqual([made, first], [false, 'loses a post']);
  assert.match(held, /^the raise did not pass whole/);
});

test('ends a run that is stopped once its files have removed what they made', () => {
  const site = `test('makes a server', async () => {
  const { writeFileSync } = await import('node:fs');
  process.on('SIGTERM', () => setTimeout(() => { writeFileSync('$FOLDER/cleaned', ''); process.exit(1); }, 1500));
  writeFileSync('$FOLDER/stop', '');
  await new Promise((go) => setTimeout(go, 20_000));
});`;
  const { made, success, cleaned } = ran(site, { production: false });
  assert.deepEqual([made, success, cleaned], [false, false, true]);
});

test('is red where the raise is, and with the production CA makes no budgets\' server once it is known', () => {
  const falls = "test('keeps what the site held', () => { throw new Error('lost'); });";
  const after = "test('installs the site', () => new Promise((go) => setTimeout(go, 3000)));";
  const production = ran(after, { production: true, raise: falls });
  assert.deepEqual([production.made, production.success, production.first], [false, false, 'keeps what the site held']);
  assert.match(production.held, /can certify no release/);
  const staging = ran(after, { production: false, raise: falls });
  assert.deepEqual([staging.made, staging.held, staging.success], [true, null, false]);
  assert.deepEqual(staging.counts, { passed: 3, failed: 1, skipped: 0 });
});

// A file that makes a server and its record, runs its one test, and then hangs, with no test under
// way whose own limit would end it; a signal has it remove both.
const HANGS = `const { rmSync, writeFileSync } = await import('node:fs');
for (const name of ['server', 'record']) writeFileSync('$FOLDER/' + name, '');
process.on('SIGTERM', () => setTimeout(() => { for (const name of ['server', 'record']) rmSync('$FOLDER/' + name); process.exit(1); }, 500));
test('installs the site', () => {});
setTimeout(() => {}, 30_000);`;

test('stops a file that hangs between its tests at its limit, once it has removed its server and its record, and is red by it', () => {
  const { left, success, first, said, made } = ran(HANGS, { production: false, limits: { site: 3000 } });
  assert.deepEqual([left, success, first], [[], false, 'site.test.mjs, stopped at its limit of 3.0 s']);
  assert.deepEqual(said, ['site.test.mjs has run for its limit, 3.0 s, and is stopped, so that it removes what it made']);
  assert.equal(made, true, 'the budgets give evidence of their own with the staging CA');
});

// A file that never ends by its signal, as one in the middle of a command it waits for does not, and
// whose command, which it leaves behind, writes where the file does.
const HOLDS = `const { spawn } = await import('node:child_process');
const { writeFileSync } = await import('node:fs');
process.on('SIGTERM', () => {});
const command = spawn('sleep', ['60'], { stdio: 'inherit' });
writeFileSync('$FOLDER/server', '');
console.log('the command is ' + command.pid);
`;

test('ends a file that does not end by its signal, and the command it waits for, once the time to remove what it made has passed', () => {
  const alive = (printed) => {
    const [, pid] = /the command is (\d+)/.exec(printed);
    try {
      return process.kill(Number(pid), 0);
    } catch {
      return false;
    }
  };
  const killed = 'site.test.mjs has not ended 1.0 s after it was stopped, and is killed: what it made may be left, and the end of the run names what the lab still holds';
  const limited = ran(`${HOLDS}test('installs the site', () => {});\nsetTimeout(() => {}, 60_000);`, { production: false, limits: { site: 2000 }, removal: 1000 });
  assert.deepEqual([limited.success, limited.first, limited.left], [false, 'site.test.mjs, stopped at its limit of 2.0 s', ['server']]);
  assert.deepEqual(limited.said, ['site.test.mjs has run for its limit, 2.0 s, and is stopped, so that it removes what it made', killed]);
  assert.equal(alive(limited.printed), false);

  const stopped = ran(`${HOLDS}test('updates the site', () => { writeFileSync('$FOLDER/stop', ''); return new Promise((go) => setTimeout(go, 60_000)); });`, { production: false, removal: 1000 });
  assert.deepEqual([stopped.success, stopped.made, stopped.said], [false, false, [killed]]);
  assert.equal(alive(stopped.printed), false);
});

test('gives a file that is stopped longer than its own cleanup may take', () => {
  const given = readdirSync(new URL('../server/', import.meta.url)).filter((name) => name.endsWith('.test.js')).flatMap((name) => {
    const text = readFileSync(new URL(`../server/${name}`, import.meta.url), 'utf8');
    return [...text.matchAll(/\bafter\((?:(?!\n {2,4}(?:before|test|describe)\b)[^])*?\n {2,4}\}, \{ timeout: ([\d_]+) \}\)/g)].map(([, limit]) => Number(limit.replaceAll('_', '')));
  });
  assert.ok(given.length >= 5, 'every file says how long its cleanup may take');
  assert.ok(REMOVAL > Math.max(...given), `${REMOVAL} is over ${Math.max(...given)}`);
});

test('holds each file of the server test to a limit of its own', () => {
  const files = readdirSync(new URL('../server/', import.meta.url)).filter((name) => name.endsWith('.test.js')).map((name) => name.replace('.test.js', ''));
  assert.deepEqual(Object.keys(LIMITS).sort(), files.sort());
});
