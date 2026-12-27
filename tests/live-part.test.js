// The live run's parts (server/lib/live-part.js, ADR 0014): which tests of the acceptance suite run
// against the server test's site, the file that names the site to them as a live copy, and what the
// run says it left out, by acceptance/lib/live-reporter.js.

import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { liveCopyOf, THROWAWAY } from '../acceptance/lib/live-copy.js';
import { siteNames } from '../server/lib/certificates.js';
import { cameThrough, copyFor, leftOutLine, markThrowaway, outsideLines, PARTS, runPart } from '../server/lib/live-part.js';

const core = fileURLToPath(new URL('../', import.meta.url));

describe('the live run', () => {
  let folder;
  let file;
  before(() => {
    folder = mkdtempSync(join(tmpdir(), `konzilo-live-part-${process.pid}-`));
    file = join(folder, 'copy.json');
    writeFileSync(file, JSON.stringify(copyFor({
      name: 'site',
      names: siteNames('r1.example.org'),
      address: '192.0.2.7',
      asOperator: ['ssh', 'root@192.0.2.7'],
      ports: { browsers: 4001, mail: 4002 },
      roots: ['/roots/one.pem'],
    })));
  });
  after(() => rmSync(folder, { recursive: true, force: true }));

  test('names the server test\'s site to the suite as a live copy, whose every host is over HTTPS', () => {
    const read = liveCopyOf({ KONZILO_LIVE_COPY: file });
    assert.deepEqual(read.origins, { site: 'https://r1.example.org', admin: 'https://cms.r1.example.org', git: 'https://git.cms.r1.example.org', preview: 'https://preview.cms.r1.example.org' });
    assert.deepEqual([read.name, read.address, read.asOperator, read.roots], ['site', '192.0.2.7', ['ssh', 'root@192.0.2.7'], ['/roots/one.pem']]);
    assert.deepEqual([read.browsers, read.mailbox], ['ws://127.0.0.1:4001/', 'http://127.0.0.1:4002']);
    assert.match(read.compose, /^cd \/srv\/konzilo\/site && .*konzilo compose$/);
  });

  test('marks its own server as a throwaway one made for the site it names to the suite', async () => {
    const written = [];
    await markThrowaway({ write: async (path, text) => { written.push([path, JSON.parse(text)]); } }, { name: 'site', names: siteNames('r1.example.org') });
    const { name, origins } = liveCopyOf({ KONZILO_LIVE_COPY: file });
    assert.deepEqual(written, [[THROWAWAY, { name, origins }]]);
  });

  test('gives a copy of the production CA no roots, since every system trusts them, and a password no other run has', () => {
    const given = { name: 'site', names: siteNames('r1.example.org'), address: '192.0.2.7', asOperator: ['ssh'], ports: { browsers: 1, mail: 2 }, roots: [] };
    const [one, other] = [copyFor(given), copyFor(given)];
    assert.equal('roots' in JSON.parse(JSON.stringify(one)), false);
    assert.ok(one.password.length >= 20);
    assert.notEqual(one.password, other.password);
  });

  // A pattern that no test's name matches would run nothing, and so prove nothing.
  test('takes each part from a file of the suite that has the tests it names', () => {
    const quoted = (words) => words.replaceAll('\'', '\\\'');
    for (const { name, file, suite, only = [], tests = [] } of PARTS) {
      const text = readFileSync(join(core, file), 'utf8');
      assert.match(text, /makeSite\(/, name);
      if (suite) assert.ok(text.includes(`describe('${quoted(suite)}'`), `${name}: ${suite}`);
      for (const one of only) assert.ok(text.includes(`describe('${quoted(one)}'`) || ['chromium', 'firefox', 'webkit'].includes(one), `${name}: ${one}`);
      for (const one of tests) assert.ok(text.includes(`test('${quoted(one)}`), `${name}: ${one}`);
    }
    assert.equal(new Set(PARTS.map(({ name }) => name)).size, PARTS.length);
  });

  // A file of tests run as a part of the live run, with no live copy, which it does not ask for.
  const ran = async (text, part = {}) => {
    const tests = join(folder, `${Math.random().toString(36).slice(2)}.test.mjs`);
    writeFileSync(tests, `import { describe, test } from 'node:test';\nimport assert from 'node:assert/strict';\n${text}`);
    let said = '';
    const result = await runPart({ name: 'a part', file: tests, ...part }, { core, copy: file, work: folder, say: (chunk) => { said += chunk; } });
    return { ...result, said };
  };

  test('says of a part how many tests passed, which failed, and which were left out and why', async () => {
    const { passed, failed, skipped, said } = await ran([
      'describe(\'a site\', () => {',
      '  test(\'answers\', () => {});',
      '  test(\'breaks\', () => assert.fail(\'broken\'));',
      '  test(\'stops the service\', { skip: \'needs the machine: it stops the service\' }, () => {});',
      '});',
    ].join('\n'));
    assert.equal(passed, 1);
    assert.deepEqual(failed, ['a site > breaks']);
    assert.deepEqual(skipped, [{ name: 'a site > stops the service', why: 'needs the machine: it stops the service' }]);
    assert.match(said, /not run on the live copy, 1:\n.*needs the machine: it stops the service: a site > stops the service/);
  });

  test('runs of a file the tests a part names alone', async () => {
    const { passed, failed } = await ran([
      'describe(\'a site\', () => {',
      '  describe(\'a visitor\\\'s form\', () => { test(\'is sent\', () => {}); });',
      '  describe(\'over its life\', () => { test(\'breaks\', () => assert.fail(\'broken\')); });',
      '});',
    ].join('\n'), { suite: 'a site', only: ['a visitor\'s form'] });
    assert.deepEqual({ passed, failed }, { passed: 1, failed: [] });
  });

  test('runs of what a part names the tests alone whose names begin as it says', async () => {
    const { passed, failed } = await ran([
      'describe(\'a site\', () => {',
      '  describe(\'chromium\', () => { test(\'signs in\', () => {}); test(\'draws a gallery\', () => assert.fail(\'broken\')); });',
      '});',
    ].join('\n'), { suite: 'a site', only: ['chromium', 'firefox'], tests: ['signs in'] });
    assert.deepEqual({ passed, failed }, { passed: 1, failed: [] });
  });

  test('says each test of the file that its pattern did not choose, and why one needs the machine', async () => {
    const { unchosen, said } = await ran([
      'describe(\'a site\', () => {',
      '  test(\'answers\', () => {});',
      '  test(\'stops the service\', { skip: \'needs the machine: it stops the service\' }, () => {});',
      '  describe(\'publishing\', () => { test(\'finds a post\', () => {}); test(\'keeps a post\', () => {}); });',
      '  describe(\'over its life\', { skip: \'needs the machine: it starts Docker again\' }, () => { test(\'comes up\', () => {}); });',
      '});',
    ].join('\n'), { suite: 'a site', only: ['publishing'], tests: ['finds'] });
    assert.deepEqual(unchosen, [
      { name: 'a site > answers', why: null },
      { name: 'a site > stops the service', why: 'needs the machine: it stops the service' },
      { name: 'a site > publishing > keeps a post', why: null },
      { name: 'a site > over its life', why: 'needs the machine: it starts Docker again' },
    ]);
    assert.match(said, /not chosen by the name pattern, 4:\n {2}a site > answers\n/);
    assert.doesNotMatch(said, /every test/);
  });

  test('says that every test was run where every one was', async () => {
    const { unchosen, skipped, said } = await ran('describe(\'a site\', () => { test(\'answers\', () => {}); });');
    assert.deepEqual([unchosen, skipped], [[], []]);
    assert.match(said, /every test was run on the live copy/);
  });

  test('takes a file that breaks before its tests, or has none a part names, as failed', async () => {
    assert.equal((await ran('throw new Error(\'broken\');')).failed.length, 1);
    assert.deepEqual((await ran('describe(\'a site\', () => { test(\'answers\', () => {}); });', { suite: 'a site', only: ['renamed'] })).failed, ['no test ran']);
  });

  test('sums up the tests of the parts\' files that no part chose, a file at a time', () => {
    const left = (...names) => names.map((name) => ({ name, why: null }));
    assert.deepEqual(outsideLines([
      { file: 'acceptance/compose.test.js', unchosen: left('a', 'b', 'c') },
      { file: 'acceptance/share.test.js', unchosen: [] },
      { file: 'acceptance/compose.test.js', unchosen: [...left('b', 'd'), { name: 'c', why: 'needs the machine: it stops the service' }] },
    ]), ['2 tests of acceptance/compose.test.js are in no part of the live run: b; c']);
    assert.deepEqual(outsideLines([{ file: 'acceptance/share.test.js', unchosen: [] }]), []);
  });

  test('sums up what every part left out, by why', () => {
    const skipped = (...whys) => whys.map((why, n) => ({ name: `test ${n}`, why: `needs the machine: ${why}` }));
    assert.equal(leftOutLine([{ skipped: skipped('it stops the service', 'it stops Typesense') }, { skipped: skipped('it stops the service') }]), '3 of the live run\'s tests need the machine, and were not run: it stops the service (2), it stops Typesense (1)');
    assert.equal(leftOutLine([{ skipped: [] }]), 'none of the live run\'s tests was left out');
  });

  test('passed where every part did, each within its own time budget', () => {
    const came = PARTS.map(({ within }) => ({ failed: [], seconds: within, within }));
    assert.equal(cameThrough(came), true);
    assert.equal(cameThrough(came.slice(1)), false, 'a part that did not run');
    assert.equal(cameThrough([{ ...came[0], seconds: came[0].within + 1 }, ...came.slice(1)]), false, 'over its budget');
    assert.equal(cameThrough([{ ...came[0], failed: ['a test'] }, ...came.slice(1)]), false);
    assert.equal(cameThrough([]), null, 'never begun');
    for (const { name, within } of PARTS) assert.ok(Number.isInteger(within) && within > 0, name);
  });
});
