// How the server test's invocation runs its files, the site's and the budgets' one after the other and
// the raise's beside them (server/lib/files.js): after a site file that did not pass whole, the budgets' file is not run in a run with the
// production CA, and no server is made for it, and is run as ever with the staging CA; and which
// test failed first. By stand-in files that Node's runner runs, in a process of its own.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

const runner = new URL('../server/lib/files.js', import.meta.url).href;

// What runFiles gives for a site file of the text `site`, and a budgets' file that makes its server
// as its setup begins, with whether that server was made, and what was said and printed; with the
// text `raise`, a raise's file run beside them, both given `$FOLDER` as their folder.
function ran(site, { production, raise = null }) {
  const folder = mkdtempSync(join(tmpdir(), 'konzilo-server-files-'));
  try {
    const made = join(folder, 'server-made');
    writeFileSync(join(folder, 'site.test.mjs'), `import { after, before, describe, test } from 'node:test';\n${site.replaceAll('$FOLDER', folder)}\n`);
    if (raise) writeFileSync(join(folder, 'raise.test.mjs'), `import { test } from 'node:test';\n${raise.replaceAll('$FOLDER', folder)}\n`);
    writeFileSync(join(folder, 'budgets.test.mjs'), `import { before, describe, test } from 'node:test';
import { writeFileSync } from 'node:fs';
describe('the budgets', () => {
  before(() => writeFileSync(${JSON.stringify(made)}, ''));
  test('holds the start to its budget', () => {});
  test('holds the idle memory to its budget', () => {});
});
`);
    const files = ['site', 'budgets'].map((name) => join(folder, `${name}.test.mjs`));
    const { NODE_TEST_CONTEXT, ...env } = process.env;
    writeFileSync(join(folder, 'invocation.mjs'), `import { runFiles } from ${JSON.stringify(runner)};
const said = [];
const given = await runFiles({ files: ${JSON.stringify(files)}, beside: ${JSON.stringify(raise ? [join(folder, 'raise.test.mjs')] : [])}, production: ${production}, say: (line) => said.push(line), out: process.stderr });
console.log(JSON.stringify({ ...given, said }));
`);
    const done = spawnSync(process.execPath, [join(folder, 'invocation.mjs')], { encoding: 'utf8', env });
    assert.equal(done.status, 0, done.stderr);
    return { ...JSON.parse(done.stdout), made: existsSync(made), printed: done.stderr };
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
