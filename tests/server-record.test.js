// The server test's record of a run (server/lib/record.js): each step of its setup and cleanup
// timed, the images' among them; the certificates its sites obtained, counted; and what the run
// certifies, which only a whole run with the production CA, 1,000 articles, every test and every
// sample of every measure does, on a commit with nothing beside it.

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { certificateCount, certificatesIn, certificatesLine, summaryOf, timedEach, timerOf, verdictOf } from '../server/lib/record.js';

// A clock that moves `by` ms at each reading.
const clock = (...by) => {
  let at = 0;
  return () => {
    const now = at;
    at += by.shift() ?? 0;
    return now;
  };
};

test('times each step of a file\'s setup and cleanup, keeps it as a mark of the run\'s, and gives what the step gave', async () => {
  const marked = [];
  const timer = timerOf({ file: 'site', run: { mark: (mark) => marked.push(mark) }, now: clock(1500, 0, 2000) });
  assert.equal(await timer.time('setup', 'servers', async () => 'made'), 'made');
  await assert.rejects(timer.time('cleanup', 'removal', () => {
    throw new Error('Hetzner refused');
  }), /Hetzner refused/);
  assert.deepEqual(marked, [
    { mark: 'step', file: 'site', part: 'setup', step: 'servers', begun: 0, ms: 1500, ok: true },
    { mark: 'step', file: 'site', part: 'cleanup', step: 'removal', begun: 1500, ms: 2000, ok: false },
  ]);
  assert.deepEqual(timer.marks, marked, 'kept for the file\'s own summary where no run is given');
});

test('times each of a set of steps, as the release\'s steps, sync or not, under what they are of', async () => {
  const timer = timerOf({ file: 'images', run: null, now: clock(10, 0, 20) });
  const steps = timedEach({ build: () => 'built', scan: async () => 'scanned' }, timer, { part: 'setup', of: '0.42.0' });
  assert.equal(steps.build(), 'built');
  assert.equal(await steps.scan(), 'scanned');
  assert.deepEqual(timer.marks, [
    { mark: 'step', file: 'images', part: 'setup', step: 'build', of: '0.42.0', begun: 0, ms: 10, ok: true },
    { mark: 'step', file: 'images', part: 'setup', step: 'scan', of: '0.42.0', begun: 10, ms: 20, ok: true },
  ]);
});

test('throws at once what a step that gives at once threw, its time marked', () => {
  const timer = timerOf({ file: 'images', run: null, now: clock(5) });
  const steps = timedEach({ build: () => {
    throw new Error('docker buildx failed');
  } }, timer, { part: 'setup', of: '0.42.0' });
  assert.throws(() => steps.build(), /docker buildx failed/);
  assert.deepEqual(timer.marks, [{ mark: 'step', file: 'images', part: 'setup', step: 'build', of: '0.42.0', begun: 0, ms: 5, ok: false }]);
});

test('sums the steps of each file\'s setup and cleanup, in the order they came, the images by their versions', () => {
  const step = (file, part, name, seconds, of) => ({ mark: 'step', file, part, step: name, ms: seconds * 1000, ok: true, ...(of ? { of } : {}) });
  const lines = summaryOf([
    step('images', 'setup', 'build', 10, '0.42.0-rc.1'),
    step('images', 'setup', 'list', 65, '0.42.0-rc.1'),
    step('images', 'setup', 'build', 12, '0.42.0'),
    step('images', 'setup', 'scan', 230, '0.42.0'),
    { mark: 'measure', measure: 'start' },
    step('site', 'setup', 'servers', 24),
    step('site', 'setup', 'certificates', 30),
    step('site', 'setup', 'install', 162),
    step('site', 'setup', 'certificates', 90),
    step('site', 'cleanup', 'removal', 14),
    step('images', 'cleanup', 'removal', 2),
  ]);
  assert.deepEqual(lines, [
    'images, setup 5.3 min: 0.42.0-rc.1 1.3 min (build 10.0 s, list 1.1 min), 0.42.0 4.0 min (build 12.0 s, scan 3.8 min)',
    'site, setup 5.1 min: servers 24.0 s, certificates 2.0 min, install 2.7 min',
    'site, cleanup 14.0 s: removal 14.0 s',
    'images, cleanup 2.0 s: removal 2.0 s',
    'setup 10.4 min and cleanup 16.0 s in all',
  ]);
  assert.deepEqual(summaryOf([]), []);
});

// The budgets' setup as it runs: the content written while the server is made, named and reached,
// and the install once both are done.
test('times a file\'s setup as it took, steps run beside each other once, each saying what it ran beside', () => {
  const step = (name, from, seconds) => ({ mark: 'step', file: 'budgets', part: 'setup', step: name, begun: from * 1000, ms: seconds * 1000, ok: true });
  const marks = [
    step('server', 0, 24),
    step('names', 24, 1),
    step('server', 25, 10),
    step('names', 38, 32),
    step('content', 0, 114),
    step('install', 114, 144),
    { mark: 'step', file: 'budgets', part: 'cleanup', step: 'removal', begun: 300_000, ms: 2000, ok: true },
  ];
  assert.deepEqual(summaryOf(marks), [
    'budgets, setup 4.3 min: server 34.0 s, names 33.0 s, content 1.9 min beside server and names, install 2.4 min',
    'budgets, cleanup 2.0 s: removal 2.0 s',
    'setup 4.3 min and cleanup 2.0 s in all',
  ]);
  // Written faster than the server is made, the content comes first, and the server beside it.
  assert.deepEqual(summaryOf([step('content', 0, 1), step('server', 0, 24), step('names', 24, 1), step('install', 25, 144)]).slice(0, 1), [
    'budgets, setup 2.8 min: content 1.0 s, server 24.0 s beside content, names 1.0 s, install 2.4 min',
  ]);
});

test('leaves out what the acceptance suite\'s own sign-ins note in the same record, as the live run\'s do', () => {
  const live = { mark: 'step', file: 'budgets', part: 'live', step: 'the share link', begun: 100_000, ms: 38_000, ok: true };
  const signIn = { mark: 'step', project: 'site', step: 'sign-in', login: 'anna', ms: 5000, from: '2026-12-23T12:00:00.000Z', to: '2026-12-23T12:00:05.000Z' };
  assert.deepEqual(summaryOf([live, signIn]), summaryOf([live]));
  assert.deepEqual(summaryOf([signIn]), []);
});

test('says no step ran beside another that only followed it, its times rounded', async () => {
  // The first begun at 1000.75 ms on the clock and ended at 1001.25, as the second begins, which
  // ends at 1001.75.
  const at = clock(0.5, 0, 0.5);
  const timer = timerOf({ file: 'images', run: null, now: () => 1000.75 + at() });
  await timer.time('setup', 'compose', () => 'written');
  await timer.time('setup', 'installLine', () => 'written');
  assert.deepEqual(timer.marks.map(({ begun, ms }) => [begun, ms]), [[1001, 0], [1001, 1]]);
  assert.deepEqual(summaryOf(timer.marks).slice(0, 1), ['images, setup 0.0 s: compose 0.0 s, installLine 0.0 s']);
});

// Caddy's lines as the server's journal keeps them, and as Compose prints them.
const OBTAINED = (name, issuer = 'acme-staging-v02.api.letsencrypt.org-directory') => `{"level":"info","ts":1797509652.34,"logger":"tls.obtain","msg":"certificate obtained successfully","identifier":"${name}","issuer":"${issuer}"}`;

test('counts the certificates a site obtained, by name and issuer, from its web server\'s log', () => {
  const log = [
    '{"level":"info","ts":1797509650.1,"logger":"tls.obtain","msg":"acquiring lock","identifier":"a.konzilo.org"}',
    OBTAINED('a.konzilo.org'),
    `web-1            | ${OBTAINED('www.a.konzilo.org')}`,
    'not JSON {at all',
    OBTAINED('cms.a.konzilo.org', 'acme-v02.api.letsencrypt.org-directory'),
  ].join('\n');
  assert.deepEqual(certificatesIn(log), [
    { name: 'a.konzilo.org', issuer: 'acme-staging-v02.api.letsencrypt.org-directory' },
    { name: 'www.a.konzilo.org', issuer: 'acme-staging-v02.api.letsencrypt.org-directory' },
    { name: 'cms.a.konzilo.org', issuer: 'acme-v02.api.letsencrypt.org-directory' },
  ]);
  assert.equal(certificatesLine(certificatesIn(log)), '3 certificates obtained: 2 from Let\'s Encrypt\'s staging CA, 1 from its production CA');
  assert.equal(certificatesLine([]), 'no certificate obtained');
});

// The count of a server's certificates from `logs`, what its log answers at each look: { count, marks }.
const countOf = (logs, given = {}) => {
  const marks = [];
  return { marks, count: certificateCount({ file: 'budgets', server: () => 'kst-1', read: () => logs.shift()(), note: (mark) => marks.push(mark), ...given }) };
};
const names = (found) => found.map(({ name }) => name);

test("counts a server's certificates from its log read more than once, each once, also where the log has let the first go by the last, and marks what is new at each look", async () => {
  const line = (name, ts) => OBTAINED(name).replace('1797509652.34', ts);
  const first = [line('a.example.org', '1.1'), line('b.example.org', '1.2')];
  const again = line('a.example.org', '9.9');
  const { count, marks } = countOf([async () => `${first.join('\n')}\n`, async () => `${first[1]}\n${again}\n`, async () => '']);
  await count.look();
  assert.deepEqual(names(count.found()), ['a.example.org', 'b.example.org']);
  assert.deepEqual(marks, [{ mark: 'certificates', file: 'budgets', server: 'kst-1', found: count.found() }], 'in the record before anything stops the file');
  await count.look();
  await count.look();
  assert.deepEqual(names(count.found()), ['a.example.org', 'b.example.org', 'a.example.org'], 'the second of a name is a certificate of its own');
  assert.deepEqual(marks.map(({ found }) => names(found)), [['a.example.org', 'b.example.org'], ['a.example.org']], 'and what the marks hold together is what was obtained');
});

test('keeps what it counted where a later look at the log fails, is made of no server yet, or has no answer', async () => {
  const { count, marks } = countOf([async () => `${OBTAINED('a.example.org')}\n`, async () => { throw new Error('the server is gone'); }, () => { throw new TypeError('no server was made'); }, () => new Promise(() => {})], { within: 50 });
  for (let look = 0; look < 4; look += 1) await count.look();
  assert.equal(count.found().length, 1);
  assert.equal(marks.length, 1);
});

// A file that is stopped looks once more before its server goes, as each that counts does.
test('has in the record the certificates a file obtained before a signal stopped it', async (t) => {
  const folder = mkdtempSync(join(tmpdir(), `konzilo-server-record-${process.pid}-`));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const href = (path) => JSON.stringify(new URL(`../server/lib/${path}`, import.meta.url).href);
  const run = spawn(process.execPath, ['--input-type=module', '--eval', `import { appendFileSync } from 'node:fs';
import { certificateCount } from ${href('record.js')};
import { removedOnce } from ${href('run.js')};
let standing = true;
const count = certificateCount({ file: 'site', server: () => 'kst-1', read: async () => (standing ? ${JSON.stringify(OBTAINED('a.example.org'))} : ''), note: (mark) => appendFileSync(${JSON.stringify(join(folder, 'marks'))}, JSON.stringify(mark) + '\\n') });
removedOnce(async () => { standing = false; }, { first: () => count.look() });
setTimeout(() => {}, 30_000);
console.log('ready');`], { stdio: ['ignore', 'pipe', 'inherit'] });
  t.after(() => run.kill('SIGKILL'));
  await once(run.stdout, 'data');
  run.kill('SIGTERM');
  assert.deepEqual(await once(run, 'exit'), [1, null]);
  assert.deepEqual(readFileSync(join(folder, 'marks'), 'utf8').trim().split('\n').map((line) => names(JSON.parse(line).found)), [['a.example.org']]);
});

test('has each file of the server test that counts its certificates look once more before its servers go', () => {
  const server = new URL('../server/', import.meta.url);
  const texts = readdirSync(server).filter((name) => name.endsWith('.test.js')).map((name) => [name, readFileSync(new URL(name, server), 'utf8')]).filter(([, text]) => /certificatesLine\(/.test(text));
  assert.deepEqual(texts.map(([name]) => name), ['budgets.test.js', 'site.test.js', 'timer.test.js']);
  for (const [name, text] of texts) assert.match(text, /removedOnce\(async \(\) => \{[^]*?\n {2}\}, \{ first: /, name);
});

const whole = { focus: null, production: true, articles: 1000, clean: true, version: '0.42.0', commit: 'abcdef1234', passed: true, skipped: 0, measures: 4 };

test('certifies a release only by a whole run that passed with the production CA, 1,000 articles, every test and every measure whole, on a clean commit', () => {
  assert.deepEqual(verdictOf(whole), { certifies: true, text: 'the whole server test passed on abcdef1234, and certifies the release of 0.42.0' });
});

test('says a focused check certifies no release, whatever it did', () => {
  assert.deepEqual(verdictOf({ ...whole, focus: 'update', production: false }), { certifies: false, text: 'a focused check of update passed, and certifies no release' });
  assert.deepEqual(verdictOf({ ...whole, focus: 'budgets', passed: false }), { certifies: false, text: 'a focused check of budgets failed, and certifies no release' });
});

test('says what a whole run that passed lacked to certify the release, and that a run that failed certifies nothing', () => {
  assert.deepEqual(verdictOf({ ...whole, production: false, articles: 0 }), {
    certifies: false,
    text: 'the whole server test passed, which proves a change before it merges, and certifies no release: its certificates were from Let\'s Encrypt\'s staging CA; its budgets were measured on the demo content alone, not with 1,000 articles more',
  });
  assert.match(verdictOf({ ...whole, skipped: 2, measures: 3, clean: false }).text, /certifies no release: 2 of its tests were skipped; 3 of the budgets' 4 measures were taken with every sample; its tree held changes no commit holds$/);
  assert.deepEqual(verdictOf({ ...whole, passed: false }), { certifies: false, text: 'the server test failed, and certifies nothing' });
});

test('names the first test that failed, on which those it skipped stand, and certifies nothing', () => {
  assert.deepEqual(verdictOf({ ...whole, passed: false, skipped: 7, measures: 0, first: 'updates the site within its major' }), { certifies: false, text: 'the server test failed, first at "updates the site within its major", and certifies nothing' });
  assert.deepEqual(verdictOf({ ...whole, focus: 'site', production: false, passed: false, skipped: 7, first: 'updates the site within its major' }), { certifies: false, text: 'a focused check of site failed, first at "updates the site within its major", and certifies no release' });
});
