// The live run's parts (server/lib/live-part.js, ADR 0014): which tests of the acceptance suite run
// against the server test's site, the file that names the site to them as a live copy, and what the
// run says it left out, by acceptance/lib/live-reporter.js.

import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { liveCopyOf } from '../acceptance/lib/live-copy.js';
import { siteNames } from '../server/lib/certificates.js';
import { copyFor, leftOutLine, PARTS, partsFor, runPart } from '../server/lib/live-part.js';

const core = fileURLToPath(new URL('../', import.meta.url));

describe('the live run', () => {
  let folder;
  let file;
  before(() => {
    folder = mkdtempSync(join(tmpdir(), 'konzilo-live-part-'));
    file = join(folder, 'copy.json');
    writeFileSync(file, JSON.stringify(copyFor({
      name: 'site',
      names: siteNames('r1.example.org'),
      address: '192.0.2.7',
      operator: ['ssh', 'root@192.0.2.7'],
      ports: { browsers: 4001, mail: 4002 },
      roots: ['/roots/one.pem'],
    })));
  });
  after(() => rmSync(folder, { recursive: true, force: true }));

  test('names the server test\'s site to the suite as a live copy, whose every host is over HTTPS', () => {
    const read = liveCopyOf({ KONZILO_LIVE_COPY: file });
    assert.deepEqual(read.origins, { site: 'https://r1.example.org', admin: 'https://cms.r1.example.org', git: 'https://git.cms.r1.example.org', preview: 'https://preview.cms.r1.example.org' });
    assert.deepEqual([read.name, read.address, read.operator, read.roots], ['site', '192.0.2.7', ['ssh', 'root@192.0.2.7'], ['/roots/one.pem']]);
    assert.deepEqual([read.browsers, read.mailbox], ['ws://127.0.0.1:4001/', 'http://127.0.0.1:4002']);
    assert.match(read.compose, /^cd \/srv\/konzilo\/site && .*konzilo compose$/);
  });

  test('gives a copy of the production CA no roots, since every system trusts them, and a password no other run has', () => {
    const given = { name: 'site', names: siteNames('r1.example.org'), address: '192.0.2.7', operator: ['ssh'], ports: { browsers: 1, mail: 2 }, roots: [] };
    const [one, other] = [copyFor(given), copyFor(given)];
    assert.equal('roots' in JSON.parse(JSON.stringify(one)), false);
    assert.ok(one.password.length >= 20);
    assert.notEqual(one.password, other.password);
  });

  // A pattern that no test's name matches would run nothing, and so prove nothing.
  test('takes each part from a file of the suite that has the tests it names', () => {
    const quoted = (words) => words.replaceAll('\'', '\\\'');
    for (const { name, file, suite, only = [], tests = [] } of PARTS.filter((part) => part.file)) {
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

  test('takes a file that breaks before its tests, or has none a part names, as failed', async () => {
    assert.equal((await ran('throw new Error(\'broken\');')).failed.length, 1);
    assert.deepEqual((await ran('describe(\'a site\', () => { test(\'answers\', () => {}); });', { suite: 'a site', only: ['renamed'] })).failed, ['no test ran']);
  });

  // The installed browsers trust what their Mac trusts, and no check of a certificate is turned off.
  test('takes the installed browsers last, on a Mac and with the certificates of a release alone', () => {
    const names = (given) => partsFor(given).map(({ name }) => name);
    const all = PARTS.map(({ name }) => name);
    assert.equal(all.at(-1), 'the installed browsers');
    assert.deepEqual(names({ roots: [], platform: 'darwin' }), all);
    assert.deepEqual(names({ roots: ['/roots/one.pem'], platform: 'darwin' }), all.slice(0, -1));
    assert.deepEqual(names({ roots: [], platform: 'linux' }), all.slice(0, -1));
  });

  test('takes a browser that waits as left out, and one that failed as failed', async () => {
    const script = join(folder, 'browsers.mjs');
    const came = async (result, status) => {
      writeFileSync(script, `import { writeFileSync } from 'node:fs';\nwriteFileSync(process.env.KONZILO_LIVE_RESULT, ${JSON.stringify(JSON.stringify(result))});\nprocess.exit(${status});`);
      return runPart({ name: 'a part', script }, { core, copy: file, work: folder, say: () => {} });
    };
    const safari = { name: 'Safari 27.2', why: 'Safari 27.2 waits for it', waits: true };
    assert.deepEqual(await came({ passed: 2, failed: [], skipped: [safari] }, 2), { passed: 2, failed: [], skipped: [safari] });
    assert.deepEqual((await came({ passed: 0, failed: [], skipped: [safari] }, 2)).failed, []);
    assert.deepEqual((await came({ passed: 1, failed: ['Firefox 162: broken'], skipped: [safari] }, 1)).failed, ['Firefox 162: broken']);
    assert.deepEqual((await came({ passed: 1, failed: [], skipped: [] }, 1)).failed, ['the run ended with 1']);
  });

  test('sums up what every part left out, by why', () => {
    const skipped = (...whys) => whys.map((why, n) => ({ name: `test ${n}`, why: `needs the machine: ${why}` }));
    assert.equal(leftOutLine([{ skipped: skipped('it stops the service', 'it stops Typesense') }, { skipped: skipped('it stops the service') }]), '3 of the live run\'s tests need the machine, and were not run: it stops the service (2), it stops Typesense (1)');
    assert.equal(leftOutLine([{ skipped: [] }]), 'every test of the live run ran');
    const safari = { name: 'Safari 27.2', why: 'Safari 27.2 waits for it', waits: true };
    assert.equal(leftOutLine([{ skipped: skipped('it stops the service') }, { skipped: [safari] }]), '1 of the live run\'s tests need the machine, and were not run: it stops the service (1); Safari 27.2 waits for it');
    assert.equal(leftOutLine([{ skipped: [safari] }]), 'every other test of the live run ran; Safari 27.2 waits for it');
  });
});
