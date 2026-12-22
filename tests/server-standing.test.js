// What each test of the server test's site file stands on (server/lib/scenarios.js), and a test
// skipped where one it stands on failed or was skipped (server/lib/standing.js), by stand-in tests
// that Node's runner runs, in a process of its own, as it runs the site file.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { SITE_TESTS } from '../server/lib/scenarios.js';
import { standing } from '../server/lib/standing.js';

const url = (path) => new URL(`../${path}`, import.meta.url).href;

// How each test of the file `text` ended, by its name: { name: 'passed' | 'failed' | 'skipped: why' },
// and the names of those whose work began, in order.
function ran(text) {
  const { NODE_TEST_CONTEXT, ...env } = process.env;
  const file = `import { test } from 'node:test';
import { SITE_TESTS } from ${JSON.stringify(url('server/lib/scenarios.js'))};
import { standing } from ${JSON.stringify(url('server/lib/standing.js'))};
const begun = (name) => console.error('begun ' + name);
${text}`;
  const done = spawnSync(process.execPath, ['--input-type=module', '--eval', file], { encoding: 'utf8', env: { ...env, NODE_OPTIONS: '--test-reporter=tap' } });
  const ended = {};
  for (const [, not, name, skip] of done.stdout.matchAll(/^(not )?ok \d+ - (.*?)(?: # SKIP (.*))?$/gm)) ended[name] = not ? 'failed' : skip ? `skipped: ${skip}` : 'passed';
  return { ended, begun: [...done.stderr.matchAll(/^begun (.*)$/gm)].map(([, name]) => name) };
}

test('skips each test that stands on a failed one, naming it, and no other, and what stands on a skipped one', () => {
  const { ended, begun } = ran(`
const held = standing(test, { base: { on: [] }, apart: { on: [] }, second: { on: ['base'] }, third: { on: ['second', 'apart'] }, last: { on: ['apart'] } });
held('the base', { key: 'base' }, () => { begun('base'); throw new Error('the base fell'); });
held('one apart', { key: 'apart' }, () => begun('apart'));
held('the second', { key: 'second' }, () => begun('second'));
held('the third', { key: 'third' }, () => begun('third'));
held('the last', { key: 'last' }, async () => begun('last'));
`);
  assert.deepEqual(ended, {
    'the base': 'failed',
    'one apart': 'passed',
    'the second': 'skipped: it stands on base, which failed',
    'the third': 'skipped: it stands on second, which was skipped since base failed',
    'the last': 'passed',
  });
  assert.deepEqual(begun, ['base', 'apart', 'last'], 'a skipped test does none of its work');
});

// The site file's tests, each a stand-in of its key, by the file's own account, those of `failing`
// failing.
const site = (failing) => ran(`
const held = standing(test, SITE_TESTS);
for (const key of Object.keys(SITE_TESTS)) held(key, { key }, () => { if (${JSON.stringify(failing)}.includes(key)) throw new Error('it fell'); });
`).ended;
const having = (ended, how) => Object.keys(ended).filter((key) => ended[key].startsWith(how));

test('skips, where the update within the major failed, its second test, the rollback, the restore and every test after them, and none of the install\'s checks', () => {
  const ended = site(['the update within the major']);
  assert.deepEqual(having(ended, 'failed'), ['the update within the major']);
  assert.deepEqual(having(ended, 'skipped'), ['nothing newer to update to', 'the rollback', 'the backup', 'the restore', 'another account', 'the newer major', 'the repository named later', 'the data source']);
  assert.equal(ended['the data source'], 'skipped: it stands on the repository named later, which was skipped since the update within the major failed');
  assert.deepEqual(having(ended, 'passed'), Object.keys(SITE_TESTS).filter((key) => SITE_TESTS[key].stage === 'install'));
});

test('skips, where one of the install\'s checks failed, only what stands on it', () => {
  assert.deepEqual(having(site(['the firewall', 'the admin path']), 'skipped'), [], 'nothing stands on either');
  assert.deepEqual(having(site(['the post published in firefox']), 'skipped'), []);
  const later = Object.keys(SITE_TESTS).filter((key) => SITE_TESTS[key].stage !== 'install');
  assert.deepEqual(having(site(['the post published in chromium']), 'skipped'), ['the image published', ...later]);
  assert.deepEqual(having(site(['the first Admin']), 'skipped'), ['the post published in chromium', 'the post published in firefox', 'the post published in webkit', 'the image published', ...later]);
});

test('skips, where the site did not come up as a test started it again, what needs it up', () => {
  const later = Object.keys(SITE_TESTS).filter((key) => SITE_TESTS[key].stage !== 'install');
  assert.deepEqual(having(site(['the second start']), 'skipped'), ['the post published in chromium', 'the post published in firefox', 'the post published in webkit', 'the image published', 'the tag manager', ...later]);
  assert.deepEqual(having(site(['the tag manager']), 'skipped'), later);
});

test('passes every test of the site file where none failed, with none skipped', () => {
  const ended = site([]);
  assert.deepEqual(having(ended, 'passed'), Object.keys(SITE_TESTS));
});

test('holds the account to the site file: each of its tests by its key, in the order they run, each standing on tests before it', () => {
  const text = readFileSync(new URL('../server/site.test.js', import.meta.url), 'utf8');
  const keys = [...text.matchAll(/\bat\((?:'([^']+)'|`([^`]+)`)\)/g)].flatMap(([, plain, engines]) => (plain ? [plain] : ['chromium', 'firefox', 'webkit'].map((engine) => engines.replace('${engine}', engine))));
  assert.deepEqual(keys, Object.keys(SITE_TESTS));
  // Every test of the file goes through the account.
  assert.equal((text.match(/^ *test\(/gm) ?? []).length, keys.length - 2, 'the three engines\' tests are told once');
  keys.forEach((key, index) => {
    for (const under of SITE_TESTS[key].on) assert.ok(keys.indexOf(under) >= 0 && keys.indexOf(under) < index, `${key} stands on ${under}, a test before it`);
  });
});

test('refuses a test the account does not hold', () => {
  assert.throws(() => standing(() => {}, { base: { on: [] } })('the base', { key: 'basis' }, () => {}), /holds no basis, which the test "the base" is said to be/);
});
