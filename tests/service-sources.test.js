// The data sources' duty (ADR 0044, ADR 0079), against a stand-in for Forgejo and a stand-in for the
// container `sources`, reaching no outside address: a source is run at its interval, handed the state
// of its last success and its settings; what its answer puts, its posts, its dataset's rows and the
// files it attaches, is written in one commit by the source's own account, and a run that changes
// nothing writes none; a withdrawn post is deleted, an unchanged one left as it is, and a removed row
// leaves the dataset; each kind of failure is recorded and changes nothing; a run that would take
// most of the source's posts off the site, or remove most of a dataset's rows, is held until an Admin
// confirms it, which leaves the build guard's yes for what it removes; a run made while a build is
// not over waits for it, no longer than it may, and is then counted by what that build brings; and
// nothing runs while an Admin's purge waits or runs, nor on a site that declares no source.

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, afterEach, before, beforeEach, describe, test } from 'node:test';

import { buildControl } from '../src/build/record.js';
import { buildOnRequest } from '../src/build/requests.js';
import { editorsService } from '../src/service/editors.js';
import { sourceRecords } from '../src/service/source-records.js';
import { sourceDuty } from '../src/service/sources.js';
import { openStore } from '../src/service/store.js';
import { siteDescription } from '../src/site-description.js';

const declared = {
  language: 'en_GB',
  images: { smallestWidth: 400, displayWidth: 1280 },
  types: {
    release: { label: 'Press release', plural: 'Press releases', collection: 'releases', address: '/releases/{slug}/', elements: ['paragraph'], fields: { attachments: { label: 'Attachments', type: 'document', control: 'document' } } },
  },
  datasets: {
    'share-price': { label: 'Share price', columns: [{ name: 'date', type: 'date', required: true, label: 'Date' }, { name: 'close', type: 'number', required: true, label: 'Close' }], key: 'date', source: 'exchange' },
  },
  sources: {
    exchange: { label: 'Stock exchange', module: 'sources/exchange.js', types: ['release'], datasets: ['share-price'], every: 15, staleAfter: 60, settings: { apiKey: { label: 'API key', secret: true } } },
  },
};
const site = siteDescription(declared);
const TOKEN = 'source-exchange-token';
const PDF = Buffer.from('%PDF-1.7\n1 0 obj\n<<>>\nendobj\n%%EOF\n');
const PDF_AGAIN = Buffer.from('%PDF-1.7\n1 0 obj\n<< /Corrected true >>\nendobj\n%%EOF\n');
const digits = (bytes) => createHash('sha256').update(bytes).digest('hex').slice(0, 10);

const release = (key, more = {}) => ({ key, type: 'release', title: `Release ${key}`, date: '2026-12-01T07:00:00Z', body: `Text of ${key}.`, ...more });
const attached = (bytes = PDF, title = 'Year-end report') => ({ attachments: [{ name: 'Year-end report.pdf', title, bytes: bytes.toString('base64') }] });
const price = (date, close) => ({ date, close });
// The most bytes of a file Forgejo's contents API gives, its `DEFAULT_MAX_BLOB_SIZE`: of a larger one
// it gives the size, and its content as empty.
const MOST_GIVEN = 10_485_760;

describe('the data sources\' duty', () => {
  let folder;
  let store;
  let files;
  // What the source repository held at each commit made, by the commit.
  let atCommit;
  let commits;
  let asked;
  let clock;
  let answers;
  let runs;
  let duty;
  let records;
  let control;
  let purging;
  let ids;
  let warned;
  let described;
  // What is done as the source repository is asked anything.
  let reached;
  // Whether Forgejo fails as it is asked for `path` at `ref`, a commit or the branch.
  let fails;
  // How many seconds were waited, and what is done in each, by its number.
  let waited;
  let inSecond;

  const answerOf = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  const givenOf = ({ bytes, sha }) => answerOf({ content: bytes.length > MOST_GIVEN ? '' : Buffer.from(bytes).toString('base64'), size: bytes.length, sha });
  // Forgejo's source repository, as the service reaches it.
  const get = async (url, init = {}) => {
    const { pathname, searchParams } = new URL(url);
    asked.push(url);
    reached(init.method ?? 'GET');
    const headers = init.headers ?? {};
    assert.equal(headers.authorization, `token ${TOKEN}`, 'only the source\'s own account writes');
    if (pathname.startsWith('/api/v1/repos/org/source/raw/')) {
      const path = decodeURIComponent(pathname.slice('/api/v1/repos/org/source/raw/'.length));
      const ref = searchParams.get('ref');
      return new Response((ref === 'main' ? files : atCommit[ref])[path].bytes);
    }
    if (pathname.startsWith('/api/v1/repos/org/source/contents/')) {
      const ref = searchParams.get('ref');
      const path = decodeURIComponent(pathname.slice('/api/v1/repos/org/source/contents/'.length));
      if (fails(path, ref)) return answerOf({ message: 'something broke' }, 500);
      if (ref !== 'main') assert.ok(Object.hasOwn(atCommit, ref), `a commit made: ${ref}`);
      const then = ref === 'main' ? files : atCommit[ref];
      if (Object.hasOwn(then, path)) return givenOf(then[path]);
      const held = Object.keys(then).filter((one) => one.startsWith(`${path}/`)).sort();
      if (held.length === 0) return answerOf({ message: 'not found' }, 404);
      return answerOf([...new Set(held.map((one) => one.slice(path.length + 1).split('/')[0]))].map((name) => {
        const one = `${path}/${name}`;
        return Object.hasOwn(then, one) ? { type: 'file', name, path: one, sha: then[one].sha } : { type: 'dir', name, path: one, sha: `tree-${one}` };
      }));
    }
    if (pathname === '/api/v1/repos/org/source/contents' && init.method === 'POST') {
      const body = JSON.parse(init.body);
      commits.push(body);
      for (const file of body.files) {
        if (file.operation === 'delete') delete files[file.path];
        else files[file.path] = { bytes: Buffer.from(file.content, 'base64'), sha: `sha-${commits.length}-${file.path}` };
      }
      atCommit[`commit-${commits.length}`] = { ...files };
      return answerOf({ commit: { sha: `commit-${commits.length}` } }, 201);
    }
    throw new Error(`nothing to say of ${url}`);
  };

  const later = async (minutes = 15) => {
    clock = new Date(clock.getTime() + minutes * 60_000);
    await duty.run();
  };
  const textOf = (path) => files[path].bytes.toString('utf8');
  const posts = () => Object.keys(files).filter((path) => path.startsWith('releases/')).sort();
  const pathOf = (key) => posts().find((path) => textOf(path).includes(`"item":"${key}"`));
  const changed = (commit) => commit.files.map(({ operation, path }) => `${operation} ${path}`).sort();

  before(() => {
    folder = mkdtempSync(join(tmpdir(), `konzilo-sources-${process.pid}-`));
  });
  after(() => rmSync(folder, { recursive: true, force: true }));
  beforeEach(() => {
    rmSync(join(folder, 'service.sqlite'), { force: true });
    store = openStore(join(folder, 'service.sqlite'));
    records = sourceRecords(store);
    files = {};
    atCommit = {};
    commits = [];
    asked = [];
    runs = [];
    answers = [];
    warned = [];
    reached = () => {};
    fails = () => false;
    waited = 0;
    inSecond = () => {};
    ids = 0;
    purging = false;
    described = site;
    clock = new Date('2026-12-01T10:00:00Z');
    control = buildControl(join(folder, `control-${Date.now()}-${Math.random()}`));
    const sources = {
      run: async (given) => {
        runs.push(given);
        const next = answers.shift();
        return typeof next === 'function' ? next(given) : next ?? { answer: { state: given.state } };
      },
    };
    duty = sourceDuty({ store, site: () => described, forgejo: 'http://forgejo', repository: 'org/source', tokenOf: (name) => (name === 'exchange' ? TOKEN : null), control: sources, build: control, get, now: () => clock, warn: (line) => warned.push(line), newId: () => `5ce000000${(ids += 1).toString(16).padStart(3, '0')}`, pause: async () => inSecond(waited += 1), paused: () => purging });
  });
  afterEach(() => store.close());

  test('a run that puts posts, rows and a PDF writes one commit by the source\'s account, and a run that changes nothing writes none', async () => {
    answers.push({ answer: { posts: [release('r1', { fields: attached() }), release('r2')], rows: { 'share-price': { put: [price('2026-12-01', 118.25), price('2026-11-30', 117)] } }, state: { since: 'r2' } } });
    await duty.run();
    assert.equal(commits.length, 1);
    const original = `documents/year-end-report-${digits(PDF)}.pdf`;
    assert.deepEqual(changed(commits[0]), [
      'create datasets/share-price.csv',
      'create document-library/5ce000000002.json',
      `create ${original}`,
      'create releases/5ce000000001.md',
      'create releases/5ce000000003.md',
    ]);
    assert.equal(commits[0].message, 'Run the data source exchange');
    assert.deepEqual(files[original].bytes, PDF, 'the original as the source gave it');
    assert.deepEqual(JSON.parse(textOf('document-library/5ce000000002.json')), { title: 'Year-end report', slug: 'year-end-report', file: `/${original}` });
    const first = textOf('releases/5ce000000001.md');
    assert.match(first, /^---\ntitle: "Release r1"\nslug: "release-r1"\nstatus: published\ndate: 2026-12-01T07:00:00Z\nattachments: \["5ce000000002"\]\nsource: \{"name":"exchange","item":"r1","version":"[0-9a-f]{64}"\}\n---\n\nText of r1\.\n$/);
    assert.equal(textOf('datasets/share-price.csv'), 'date,close\n2026-11-30,117\n2026-12-01,118.25\n', 'the rows sorted by key, in the form the intake reads');
    const record = records.of('exchange');
    assert.deepEqual({ runAt: record.runAt, successAt: record.successAt, changeAt: record.changeAt, failure: record.failure, state: record.state }, { runAt: clock.toISOString(), successAt: clock.toISOString(), changeAt: clock.toISOString(), failure: null, state: { since: 'r2' } });

    answers.push({ answer: { posts: [release('r1', { fields: attached() }), release('r2')], rows: { 'share-price': { put: [price('2026-12-01', 118.25)] } }, state: { since: 'r2' } } });
    await later();
    assert.equal(commits.length, 1, 'nothing changed, so nothing is written');
    assert.equal(records.of('exchange').successAt, clock.toISOString(), 'and the run is a success all the same');
    assert.equal(records.of('exchange').changeAt, new Date(clock.getTime() - 15 * 60_000).toISOString(), 'whose last change stays');
  });

  test('a run is handed the state of the last success and the settings, at its interval', async () => {
    records.setSettings('exchange', { apiKey: 'k-1' });
    answers.push({ answer: { state: { page: 1 } } });
    await duty.run();
    assert.deepEqual(runs.at(-1), { name: 'exchange', state: null, settings: { apiKey: 'k-1' }, now: '2026-12-01T10:00:00Z' });
    await later(10);
    assert.equal(runs.length, 1, 'not before its interval has passed');
    answers.push({ failure: 'threw', message: 'the distributor refused the key' });
    await later(5);
    answers.push({ answer: { state: { page: 3 } } });
    await later(15);
    assert.deepEqual(runs.map(({ state }) => state), [null, { page: 1 }, { page: 1 }], 'a failure keeps the state of the last success');
  });

  test('a withdrawn post is deleted with its document, an unchanged one left as it is, and a removed row leaves the dataset', async () => {
    answers.push({ answer: { posts: [release('r1', { fields: attached() }), release('r2'), release('r3')], rows: { 'share-price': { put: [price('2026-12-01', 1), price('2026-12-02', 2), price('2026-12-03', 3)] } } } });
    await duty.run();
    const r1 = pathOf('r1');
    const r2 = pathOf('r2');
    const before = textOf(r2);
    answers.push({ answer: { posts: [{ key: 'r1', withdrawn: true }, release('r2'), release('r3', { title: 'Release r3, corrected' })], rows: { 'share-price': { remove: [{ date: '2026-12-01' }] } } } });
    await later();
    assert.equal(commits.length, 2);
    assert.deepEqual(changed(commits[1]), [
      'delete document-library/5ce000000002.json',
      `delete documents/year-end-report-${digits(PDF)}.pdf`,
      `delete ${r1}`,
      'update datasets/share-price.csv',
      `update ${pathOf('r3')}`,
    ]);
    assert.equal(textOf(r2), before, 'an unchanged version is left as it is');
    assert.match(textOf(pathOf('r3')), /title: "Release r3, corrected"\nslug: "release-r3"\n/, 'a correction keeps its slug, and so its address');
    assert.equal(textOf('datasets/share-price.csv'), 'date,close\n2026-12-02,2\n2026-12-03,3\n');
    assert.deepEqual([...records.items('exchange').keys()], ['r2', 'r3']);
  });

  test('a document given again keeps its entry and address, its file corrected where its bytes changed, and one no longer given leaves the field and the library', async () => {
    answers.push({ answer: { posts: [release('r1', { fields: attached() })] } });
    await duty.run();
    const entry = 'document-library/5ce000000002.json';
    answers.push({ answer: { posts: [release('r1', { fields: attached(PDF_AGAIN, 'Year-end report, corrected') })] } });
    await later();
    assert.deepEqual(changed(commits[1]), [`create documents/year-end-report-${digits(PDF_AGAIN)}.pdf`, `delete documents/year-end-report-${digits(PDF)}.pdf`, `update ${entry}`, `update ${pathOf('r1')}`]);
    assert.deepEqual(JSON.parse(textOf(entry)), { title: 'Year-end report, corrected', slug: 'year-end-report', file: `/documents/year-end-report-${digits(PDF_AGAIN)}.pdf` });
    answers.push({ answer: { posts: [release('r1', { fields: { attachments: [] } })] } });
    await later();
    assert.deepEqual(changed(commits[2]), [`delete ${entry}`, `delete documents/year-end-report-${digits(PDF_AGAIN)}.pdf`, `update ${pathOf('r1')}`].sort());
    assert.match(textOf(pathOf('r1')), /\nattachments: \[\]\n/);
  });

  test('a new post takes a slug no post in its folder holds, and a document one no entry holds', async () => {
    files['releases/aaaaaaaaaaaa.md'] = { bytes: Buffer.from('---\ntitle: "Release r1"\nslug: "release-r1"\n---\n'), sha: 'a' };
    files['document-library/bbbbbbbbbbbb.json'] = { bytes: Buffer.from('{"title":"Old","slug":"year-end-report","file":"/documents/x.pdf"}'), sha: 'b' };
    answers.push({ answer: { posts: [release('r1', { fields: attached() })] } });
    await duty.run();
    assert.match(textOf(pathOf('r1')), /slug: "release-r1-2"/);
    assert.equal(JSON.parse(textOf('document-library/5ce000000002.json')).slug, 'year-end-report-2');
  });

  test('each kind of failure is recorded, and changes nothing', async () => {
    answers.push({ answer: { posts: [release('r1')], state: { kept: true } } });
    await duty.run();
    const standing = JSON.stringify(files);
    const tooLarge = [{ at: 'fetch', reason: { name: 'sourceAnswer.tooLargeFetched', values: {} } }];
    const kinds = [
      [{ failure: 'timeout' }, { kind: 'timeout', message: null, reasons: null }],
      [{ failure: 'threw', message: 'the distributor refused the key' }, { kind: 'threw', message: 'the distributor refused the key', reasons: null }],
      [{ failure: 'too-large', reasons: tooLarge }, { kind: 'too-large', message: null, reasons: tooLarge }],
    ];
    for (const [given, recorded] of kinds) {
      answers.push(given);
      await later();
      assert.deepEqual(records.of('exchange').failure, { at: clock.toISOString(), ...recorded }, recorded.kind);
      assert.equal(JSON.stringify(files), standing, `${recorded.kind} changes nothing`);
    }
    answers.push({ answer: { posts: [{ key: 'r2', type: 'page', title: 'A page', date: '2026-12-01' }] } });
    await later();
    const invalid = records.of('exchange').failure;
    assert.equal(invalid.kind, 'invalid');
    assert.deepEqual(invalid.reasons.map(({ at }) => at), ['posts[0].type'], 'an invalid answer names what');
    assert.equal(JSON.stringify(files), standing, 'invalid changes nothing');

    const refusing = (url, init = {}) => (init.method === 'POST' ? Promise.resolve(new Response('{}', { status: 403 })) : get(url, init));
    duty = sourceDuty({ store, site: () => described, forgejo: 'http://forgejo', repository: 'org/source', tokenOf: () => TOKEN, control: { run: async () => ({ answer: { posts: [release('r3')], state: { kept: false } } }) }, build: control, get: refusing, now: () => clock, warn: (line) => warned.push(line), pause: async () => {} });
    await later();
    assert.equal(records.of('exchange').failure.kind, 'not-saved');
    assert.deepEqual(records.of('exchange').state, { kept: true }, 'the state of the last success stays');
    assert.equal(pathOf('r3'), undefined);
    assert.match(warned.at(-1), /^The data source exchange could not save what it gave: Forgejo answered 403/);
  });

  // A site whose source writes a log too, a row by its number with a text, which may grow large.
  const withLog = siteDescription({ ...declared, datasets: { ...declared.datasets, log: { label: 'Log', columns: [{ name: 'number', type: 'integer', required: true, label: 'Number' }, { name: 'text', type: 'string', label: 'Text' }], key: 'number', source: 'exchange' } }, sources: { exchange: { ...declared.sources.exchange, datasets: ['share-price', 'log'] } } });
  const LOG = 'datasets/log.csv';
  const lines = (from, count, bytes = 0) => Array.from({ length: count }, (_, at) => ({ number: from + at, ...(bytes ? { text: 'x'.repeat(bytes) } : {}) }));
  const logging = ({ put = [], remove = [] }, more = {}) => ({ answer: { rows: { log: { put, remove: remove.map(({ number }) => ({ number })) } }, ...more } });
  const logText = (rows) => `number,text\n${rows.map(({ number, text = '' }) => `${number},${text}\n`).join('')}`;
  const logRows = () => textOf(LOG).trim().split('\n').length - 1;

  for (const { limit, first, more, fits, reason } of [
    { limit: '100,000 rows', first: lines(1, 99_995), more: lines(100_000, 6), fits: lines(100_000, 5), reason: { name: 'sourceAnswer.datasetRows', values: { dataset: { field: 'Log' }, rows: { number: 100_001 }, most: { number: 100_000 } } } },
    { limit: '10,000,000 bytes', first: lines(1, 9, 1_000_000), more: lines(10, 1, 999_958), fits: lines(10, 1, 999_957), reason: { name: 'sourceAnswer.datasetBytes', values: { dataset: { field: 'Log' }, bytes: { number: 10_000_001 }, most: { number: 10_000_000 } } } },
  ]) {
    test(`a run that would make a dataset larger than ${limit} is refused before anything of it is written, and the next that fits is written`, async () => {
      described = withLog;
      answers.push(logging({ put: first }, { state: 1 }));
      await duty.run();
      assert.equal(logRows(), first.length);
      const standing = JSON.stringify(files);
      answers.push(logging({ put: more }, { posts: [release('r1')], state: 2 }));
      await later();
      const { failure, held, state } = records.of('exchange');
      assert.deepEqual({ kind: failure?.kind, reasons: failure?.reasons, held, state }, { kind: 'dataset-too-large', reasons: [{ at: 'rows["log"]', reason }], held: null, state: 1 });
      assert.equal(commits.length, 1);
      assert.equal(JSON.stringify(files) === standing, true, 'nothing of the run is written, its post neither');
      answers.push(logging({ put: fits }, { posts: [release('r1')], state: 3 }));
      await later();
      assert.equal(records.of('exchange').state, 3);
      assert.equal(logRows(), first.length + fits.length);
      assert.ok(pathOf('r1'));
    });
  }

  for (const { what, rows, still, fits } of [
    { what: 'more rows than a dataset holds', rows: lines(1, 100_010), still: lines(1, 9), fits: lines(1, 10) },
    { what: 'more bytes than a dataset takes', rows: lines(1, 11, 950_000), still: lines(20, 1), fits: lines(1, 1) },
    { what: 'more bytes than Forgejo\'s API gives of a file', rows: lines(1, 12, 1_000_000), still: lines(1, 2), fits: lines(1, 3) },
  ]) {
    test(`a source whose dataset's file holds ${what} already is written again once a run fits, with every other row as it was`, async () => {
      described = withLog;
      files[LOG] = { bytes: Buffer.from(logText(rows)), sha: 'large' };
      answers.push(logging(still[0].number === 1 ? { remove: still } : { put: still }));
      await duty.run();
      assert.equal(records.of('exchange').failure?.kind, 'dataset-too-large', 'one that does not make it fit is refused, saying so');
      assert.equal(files[LOG].sha, 'large');
      answers.push(logging({ remove: fits }));
      await later();
      assert.equal(records.of('exchange').failure?.at < clock.toISOString(), true, 'one that does is written');
      const gone = new Set(fits.map(({ number }) => number));
      assert.equal(textOf(LOG) === logText(rows.filter(({ number }) => !gone.has(number))), true);
    });
  }

  test('a failure keeps no secret setting\'s value, in a thrown run\'s message or an answer\'s reasons, whatever its length', async () => {
    const key = 'sk-live-4711';
    records.setSettings('exchange', { apiKey: key });
    answers.push((given) => ({ failure: 'threw', message: `the distributor refused ${given.settings.apiKey}; ${given.settings.apiKey} is wrong` }));
    await duty.run();
    assert.equal(records.of('exchange').failure.message, 'the distributor refused …; … is wrong');
    answers.push({ answer: { posts: [release(key), release(key)] } });
    await later();
    const { failure } = records.of('exchange');
    assert.equal(failure.kind, 'invalid');
    assert.ok(!JSON.stringify(failure).includes(key), JSON.stringify(failure));
    assert.equal(failure.reasons[0].reason.values.key, '…');
    records.setSettings('exchange', { apiKey: 'Q' });
    answers.push({ failure: 'threw', message: 'Q was refused' });
    await later();
    assert.equal(records.of('exchange').failure.message, '… was refused');
  });

  test('a run that would withdraw most of the source\'s posts is held, a later ordinary run ends the hold, and an Admin\'s confirmation writes it and leaves the build\'s yes', async () => {
    answers.push({ answer: { posts: [release('r1'), release('r2'), release('r3')], rows: { 'share-price': { put: [price('2026-12-01', 1), price('2026-12-02', 2), price('2026-12-03', 3)] } }, state: 1 } });
    await duty.run();
    const paths = ['r1', 'r2', 'r3'].map(pathOf);
    const withdrawing = { answer: { posts: [{ key: 'r1', withdrawn: true }, { key: 'r2', withdrawn: true }, { key: 'r3', withdrawn: true }], state: 2 } };
    answers.push(withdrawing);
    await later();
    assert.equal(commits.length, 1, 'nothing of it is written');
    const { held, state } = records.of('exchange');
    assert.equal(state, 1, 'and its state is not kept');
    assert.deepEqual({ at: held.at, posts: held.posts, datasets: held.datasets }, { at: clock.toISOString(), posts: { count: 3, total: 3, titles: ['Release r1', 'Release r2', 'Release r3'] }, datasets: [] });

    answers.push({ answer: { posts: [release('r4')], state: 3 } });
    await later();
    assert.equal(records.of('exchange').held, null, 'a later run that would not ends the hold');
    assert.equal(commits.length, 2);
    assert.equal(records.of('exchange').state, 3);

    answers.push(withdrawing);
    await later();
    assert.deepEqual(records.of('exchange').held.posts, { count: 3, total: 4, titles: ['Release r1', 'Release r2', 'Release r3'] }, 'three of four is most');
    assert.deepEqual((await duty.confirm('exchange', 'anna', records.of('exchange').held.at)), { written: true });
    assert.equal(commits.length, 3);
    assert.equal(commits[2].message, 'Run the data source exchange, held back until anna confirmed it');
    assert.deepEqual(changed(commits[2]), paths.map((path) => `delete ${path}`).sort());
    assert.equal(records.of('exchange').held, null);
    assert.equal(records.of('exchange').state, 2, 'its state is kept once it is written');
    assert.deepEqual(control.grants().map(({ name, commit, posts, rows }) => ({ name, commit, posts, rows })), [{ name: 'exchange', commit: 'commit-3', posts: paths.map((path) => path.split('/')[1].replace(/\.md$/, '')), rows: {} }], 'the yes is the build guard\'s, for exactly what it removes, tied to the commit it was written for');
    assert.deepEqual(await duty.confirm('exchange', 'anna', held.at), { none: true }, 'and nothing is held any longer');
  });

  test('a run that would remove most of a dataset\'s rows is held, and one that still would takes its place', async () => {
    answers.push({ answer: { rows: { 'share-price': { put: [price('2026-12-01', 1), price('2026-12-02', 2), price('2026-12-03', 3)] } } } });
    await duty.run();
    answers.push({ answer: { rows: { 'share-price': { remove: [{ date: '2026-12-01' }, { date: '2026-12-02' }] } } } });
    await later();
    answers.push({ answer: { rows: { 'share-price': { remove: [{ date: '2026-12-01' }, { date: '2026-12-02' }, { date: '2026-12-03' }] } } } });
    await later();
    const { held } = records.of('exchange');
    assert.equal(held.at, clock.toISOString(), 'the later run held takes the earlier one\'s place');
    assert.deepEqual(held.datasets, [{ name: 'share-price', label: 'Share price', count: 3, total: 3 }]);
    await duty.confirm('exchange', 'anna', held.at);
    assert.equal(textOf('datasets/share-price.csv'), 'date,close\n');
    assert.deepEqual(control.grants()[0].rows, { 'share-price': ['["2026-12-01"]', '["2026-12-02"]', '["2026-12-03"]'] });
  });

  // A run that withdraws every post of three the source wrote, held.
  const heldWithdrawal = async () => {
    answers.push({ answer: { posts: [release('r1'), release('r2'), release('r3')], state: 1 } });
    await duty.run();
    answers.push({ answer: { posts: ['r1', 'r2', 'r3'].map((key) => ({ key, withdrawn: true })), state: 2 } });
    await later();
    return records.of('exchange').held;
  };

  test('a confirmation writes the run the Admin saw held, and no later one that took its place', async () => {
    const seen = await heldWithdrawal();
    answers.push({ answer: { posts: ['r1', 'r2', 'r3'].map((key) => ({ key, withdrawn: true })), state: 3 } });
    await later();
    const now = records.of('exchange').held;
    assert.notEqual(now.at, seen.at);
    assert.deepEqual(await duty.confirm('exchange', 'anna', seen.at), { held: now.at }, 'the run held now is named');
    assert.equal(commits.length, 1, 'and nothing is written');
    assert.deepEqual(control.grants(), []);
    assert.deepEqual(await duty.confirm('exchange', 'anna', now.at), { written: true });
  });

  test('a held run that no longer fits the site description is recorded as invalid when it is confirmed, and writes nothing', async () => {
    const seen = await heldWithdrawal();
    answers.length = 0;
    // The held run attaches a file to a field the type has since lost.
    records.hold('exchange', { at: new Date(seen.at), held: { ...seen, answer: { posts: [release('r4', { fields: attached() })], rows: {}, state: 2 } } });
    described = siteDescription({ ...declared, types: { release: { ...declared.types.release, fields: {} } } });
    const done = await duty.confirm('exchange', 'anna', seen.at);
    assert.equal(done.failure.kind, 'invalid');
    assert.deepEqual(done.failure.reasons.map(({ at }) => at), ['posts[0].fields.attachments']);
    assert.equal(records.of('exchange').failure.kind, 'invalid');
    assert.equal(commits.length, 1);
    assert.deepEqual(control.grants(), []);
  });

  test('the yes is left for the build before the commit it is for, and taken back where the commit fails or changes nothing', async () => {
    const seen = await heldWithdrawal();
    let before = null;
    const refusing = (url, init = {}) => {
      if (init.method !== 'POST') return get(url, init);
      before = control.grants();
      return Promise.resolve(new Response('{}', { status: 403 }));
    };
    duty = sourceDuty({ store, site: () => described, forgejo: 'http://forgejo', repository: 'org/source', tokenOf: () => TOKEN, control: { run: async () => ({ failure: 'threw' }) }, build: control, get: refusing, now: () => clock, warn: (line) => warned.push(line), pause: async () => {} });
    assert.deepEqual(await duty.confirm('exchange', 'anna', seen.at), { failure: { kind: 'not-saved' } });
    assert.equal(before.length, 1, 'the yes was there before the commit');
    assert.equal(before[0].commit, null, 'its commit not known yet');
    assert.deepEqual(control.grants(), [], 'and is taken back once the commit failed');
    assert.ok(records.of('exchange').held, 'the run stays held');

    // Another hand deletes the posts first, so the confirmed run changes nothing.
    for (const path of posts()) delete files[path];
    duty = sourceDuty({ store, site: () => described, forgejo: 'http://forgejo', repository: 'org/source', tokenOf: () => TOKEN, control: { run: async () => ({ failure: 'threw' }) }, build: control, get, now: () => clock, warn: (line) => warned.push(line), pause: async () => {} });
    assert.deepEqual(await duty.confirm('exchange', 'anna', seen.at), { written: true });
    assert.equal(commits.length, 1);
    assert.deepEqual(control.grants(), [], 'a commit that changes nothing leaves no yes');
  });

  test('a second confirmation before a build adds its yes to the first, and a yes whose commit was never known is taken back as the service starts', async () => {
    answers.push({ answer: { posts: ['r1', 'r2', 'r3', 'r4', 'r5', 'r6'].map((key) => release(key)) } });
    await duty.run();
    answers.push({ answer: { posts: ['r1', 'r2', 'r3', 'r4'].map((key) => ({ key, withdrawn: true })) } });
    await later();
    await duty.confirm('exchange', 'anna', records.of('exchange').held.at);
    answers.push({ answer: { posts: ['r5', 'r6'].map((key) => ({ key, withdrawn: true })) } });
    await later();
    await duty.confirm('exchange', 'anna', records.of('exchange').held.at);
    assert.deepEqual(control.grants().map(({ posts: keys }) => keys.length).sort(), [2, 4], 'both yeses stand');
    const pending = control.grant('exchange', { posts: ['x'], rows: {} });
    sourceDuty({ store, site: () => described, forgejo: 'http://forgejo', repository: 'org/source', tokenOf: () => TOKEN, control: { run: async () => ({ failure: 'threw' }) }, build: control, get, now: () => clock, warn: () => {}, pause: async () => {} });
    assert.ok(!control.grants().some(({ id }) => id === pending), 'the yes left pending is taken back');
    assert.equal(control.grants().length, 2);
  });

  test('an original another entry of the document library names stays when the source\'s document goes', async () => {
    answers.push({ answer: { posts: [release('r1', { fields: attached() }), release('r2')] } });
    await duty.run();
    const original = `documents/year-end-report-${digits(PDF)}.pdf`;
    files['document-library/eeeeeeeeeeee.json'] = { bytes: Buffer.from(JSON.stringify({ title: 'The editor\'s', slug: 'editors', file: `/${original}` })), sha: 'e' };
    answers.push({ answer: { posts: [{ key: 'r1', withdrawn: true }] } });
    await later();
    assert.deepEqual(changed(commits[1]), ['delete document-library/5ce000000002.json', 'delete releases/5ce000000001.md']);
    assert.ok(files[original], 'the original the editor\'s entry names stays');
  });

  test('a source\'s post deleted from the source repository by another hand is written again, at the same version', async () => {
    answers.push({ answer: { posts: [release('r1', { fields: attached() })] } });
    await duty.run();
    const path = pathOf('r1');
    const text = textOf(path);
    const original = `documents/year-end-report-${digits(PDF)}.pdf`;
    delete files[path];
    delete files[original];
    answers.push({ answer: { posts: [release('r1', { fields: attached() })] } });
    await later();
    assert.deepEqual(changed(commits[1]), [`create ${original}`, `create ${path}`]);
    assert.equal(textOf(path), text, 'as it was, its slug kept');
  });

  test('withdrawals counted against what the last build published: two runs that together withdraw most before a build are held once', async () => {
    answers.push({ answer: { posts: ['r1', 'r2', 'r3', 'r4', 'r5'].map((key) => release(key)), rows: { 'share-price': { put: [1, 2, 3, 4, 5].map((day) => price(`2026-12-0${day}`, day)) } } } });
    await duty.run();
    const published = posts();
    control.writeRecord({ source: 'commit-1', posts: Object.fromEntries(published.map((path, at) => [path, { source: 'exchange', state: 'live', title: `Release r${at + 1}` }])), release: { name: 'r', source: 'commit-1', held: Object.fromEntries(published.map((path) => [path, 'v'])) } });
    answers.push({ answer: { posts: [{ key: 'r1', withdrawn: true }, { key: 'r2', withdrawn: true }], rows: { 'share-price': { remove: [{ date: '2026-12-01' }, { date: '2026-12-02' }] } } } });
    await later();
    assert.equal(commits.length, 2, 'two of five is written');
    answers.push({ answer: { posts: [{ key: 'r3', withdrawn: true }], rows: { 'share-price': { remove: [{ date: '2026-12-03' }] } } } });
    await later();
    const { held: holding } = records.of('exchange');
    assert.equal(commits.length, 2, 'a third of five, after two, is held');
    assert.deepEqual(holding.posts, { count: 3, total: 5, titles: ['Release r1', 'Release r2', 'Release r3'], earlier: 2 }, 'each title as the source wrote it, or as the last build published it');
    assert.deepEqual(holding.datasets, [{ name: 'share-price', label: 'Share price', count: 3, total: 5, earlier: 2 }]);
    await duty.confirm('exchange', 'anna', holding.at);
    const [yes] = control.grants();
    assert.equal(yes.posts.length, 3, 'the yes names each post the build would remove');
    assert.deepEqual(yes.rows, { 'share-price': ['["2026-12-01"]', '["2026-12-02"]', '["2026-12-03"]'] });
    answers.push({ answer: { posts: [{ key: 'r4', withdrawn: true }] } });
    await later();
    assert.equal(records.of('exchange').held, null, 'what a yes names is counted no more');
    assert.equal(commits.length, 4);
  });

  test('posts dated ahead are counted as those withdrawn are, what an earlier run dated ahead read from the post\'s own file only where the last build\'s record does not tell it', async () => {
    const FAR = '2099-01-01T07:00:00Z';
    const dating = (...keys) => keys.map((key) => release(key, { date: FAR }));
    answers.push({ answer: { posts: ['r1', 'r2', 'r3', 'r4', 'r5', 'r6'].map((key) => release(key)) } });
    await duty.run();
    const published = posts();
    control.writeRecord({ source: 'commit-1', posts: Object.fromEntries(published.map((path, at) => [path, { source: 'exchange', state: 'live', title: `Release r${at + 1}`, version: files[path].sha }])), release: { name: 'r', source: 'commit-1', held: Object.fromEntries(published.map((path) => [path, files[path].sha])) } });
    const postsRead = () => asked.filter((url) => /\/releases\/[^/]+\.md/.test(url)).map((url) => decodeURIComponent(new URL(url).pathname).split('/contents/')[1]);
    asked.length = 0;
    answers.push({ answer: { posts: dating('r1', 'r2', 'r3', 'r4') } });
    await later();
    assert.deepEqual(records.of('exchange').held.posts, { count: 4, total: 6, titles: [], dated: ['r1', 'r2', 'r3', 'r4'].map((key) => ({ title: `Release ${key}`, date: FAR })) });
    assert.deepEqual(postsRead(), [], 'none read, however many the source has');

    answers.push({ answer: { posts: dating('r1', 'r2') } });
    await later();
    assert.equal(commits.length, 2, 'two of six is written');
    asked.length = 0;
    answers.push({ answer: { posts: [{ key: 'r3', withdrawn: true }, { key: 'r4', withdrawn: true }] } });
    await later();
    assert.deepEqual(records.of('exchange').held.posts, { count: 4, total: 6, titles: ['Release r3', 'Release r4'], dated: ['r1', 'r2'].map((key) => ({ title: `Release ${key}`, date: FAR })), earlier: 2 });
    assert.deepEqual(postsRead().sort(), ['r1', 'r2'].map(pathOf).sort(), 'the two changed since the build, each once');

    asked.length = 0;
    answers.push({ answer: { posts: ['r5', 'r6'].map((key) => release(key, { body: 'Corrected.' })) } });
    const before = commits.length;
    await later();
    assert.equal(commits.length, before + 1);
    assert.deepEqual(postsRead().sort(), ['r5', 'r6'].map(pathOf).sort(), 'and a run that takes nothing off reads none but those it writes');
  });

  test('a date read from a post\'s file is read once for each version of it, whatever the last build\'s record says of the post', async () => {
    const FAR = '2099-01-01T07:00:00Z';
    const dating = (date, ...keys) => ({ posts: keys.map((key) => release(key, { date })) });
    const withdrawing = (...keys) => ({ posts: keys.map((key) => ({ key, withdrawn: true })) });
    const postsRead = () => asked.filter((url) => /\/releases\/[^/]+\.md/.test(url)).map((url) => decodeURIComponent(new URL(url).pathname).split('/contents/')[1]).sort();
    const reading = async (answer) => {
      asked.length = 0;
      answers.push({ answer });
      await later();
      return postsRead();
    };
    answers.push({ answer: { posts: ['r1', 'r2', 'r3', 'r4', 'r5', 'r6'].map((key) => release(key)) } });
    await duty.run();
    const published = posts();
    const held = Object.fromEntries(published.map((path) => [path, files[path].sha]));
    answers.push({ answer: dating(FAR, 'r1', 'r2', 'r3') });
    await later();
    // The build refused the three as they are now, and the site shows them as they were.
    const recorded = () => control.writeRecord({ source: 'commit-2', posts: Object.fromEntries(published.map((path) => [path, { source: 'exchange', state: files[path].sha === held[path] ? 'live' : 'refused', title: path, version: files[path].sha }])), release: { name: 'r', source: 'commit-2', held } });
    recorded();
    const three = ['r1', 'r2', 'r3'].map(pathOf).sort();
    assert.deepEqual(await reading(withdrawing('r5', 'r6')), three, 'the record tells no date of a post refused');
    assert.equal(records.of('exchange').held.posts.count, 5);
    assert.deepEqual(await reading(withdrawing('r5', 'r6')), [], 'and at the next interval none is read again');
    assert.equal(records.of('exchange').held.posts.count, 5);

    await reading(dating('2099-02-01T07:00:00Z', 'r1'));
    recorded();
    assert.deepEqual(await reading(withdrawing('r5', 'r6')), [pathOf('r1')], 'but one of another version is');
    assert.deepEqual(records.of('exchange').held.posts.dated.map(({ date }) => date).sort(), [FAR, FAR, '2099-02-01T07:00:00Z']);
  });

  test('a new post dated ahead that has changed since the commit a build under way has read is read twice at most, as it is and as it was then, and by the next run not at all', async () => {
    const dating = (date, ...keys) => ({ posts: keys.map((key) => release(key, { date })) });
    const datesAsked = () => asked.filter((url) => /\/releases\/[^/]+\.md/.test(url)).map((url) => [decodeURIComponent(new URL(url).pathname).split('/contents/')[1], new URL(url).searchParams.get('ref')]);
    answers.push({ answer: { posts: ['r1', 'r2', 'r3', 'r4', 'r5', 'r6'].map((key) => release(key)) } });
    await duty.run();
    const published = posts();
    control.writeRecord({ source: 'commit-1', posts: Object.fromEntries(published.map((path) => [path, { source: 'exchange', state: 'live', title: path, version: files[path].sha }])), release: { name: 'r', source: 'commit-1', held: Object.fromEntries(published.map((path) => [path, files[path].sha])) } });
    answers.push({ answer: dating('2099-01-01T07:00:00Z', 'w1', 'w2') });
    await later();
    answers.push({ answer: dating('2099-02-01T07:00:00Z', 'w1', 'w2') });
    await later();
    const [w1, w2] = [pathOf('w1'), pathOf('w2')];
    control.building(true);
    control.buildingFrom('commit-2');
    for (const [key, read] of [['r1', [[w1, 'commit-2'], [w1, 'main'], [w2, 'commit-2'], [w2, 'main']]], ['r2', []]]) {
      asked.length = 0;
      answers.push({ answer: { posts: [{ key, withdrawn: true }] } });
      await later();
      assert.equal(records.of('exchange').held, null);
      assert.deepEqual(datesAsked().filter(([path]) => [w1, w2].includes(path)).sort(), read.sort());
    }
  });

  test('a run a purge comes in the middle of is no failure, and the source runs again as soon as it is over', async () => {
    answers.push((given) => {
      purging = true;
      return { answer: { posts: [release('r1')], state: given.state } };
    });
    await duty.run();
    assert.equal(commits.length, 0);
    assert.deepEqual({ runAt: records.of('exchange').runAt, failure: records.of('exchange').failure }, { runAt: null, failure: null });
    purging = false;
    answers.push({ answer: { posts: [release('r1')] } });
    await later(1);
    assert.equal(commits.length, 1);
    assert.equal(records.of('exchange').failure, null);
  });

  test('a confirmation waits for the run of one source at most, not for every source\'s', async () => {
    const seen = await heldWithdrawal();
    described = siteDescription({ ...declared, sources: { exchange: declared.sources.exchange, calendar: { ...declared.sources.exchange, label: 'Calendar', datasets: [] }, ticker: { ...declared.sources.exchange, label: 'Ticker', datasets: [] } } });
    const order = [];
    let release1;
    const first = new Promise((go) => {
      release1 = go;
    });
    const sources = { run: async ({ name }) => {
      order.push(`run ${name}`);
      if (name === 'exchange') await first;
      return { failure: 'threw' };
    } };
    duty = sourceDuty({ store, site: () => described, forgejo: 'http://forgejo', repository: 'org/source', tokenOf: () => TOKEN, control: sources, build: control, get, now: () => clock, warn: () => {}, pause: async () => {}, newId: () => `5ce000000${(ids += 1).toString(16).padStart(3, '0')}` });
    clock = new Date(clock.getTime() + 15 * 60_000);
    const round = duty.run();
    await new Promise((go) => setImmediate(go));
    const confirmed = duty.confirm('exchange', 'anna', seen.at).then((done) => order.push(`confirmed ${Object.keys(done)[0]}`));
    release1();
    await Promise.all([round, confirmed]);
    assert.deepEqual(order, ['run exchange', 'confirmed written', 'run calendar', 'run ticker']);
  });

  test('a run at once waits for the run of one source at most, as a confirmation does', async () => {
    described = siteDescription({ ...declared, sources: { exchange: declared.sources.exchange, calendar: { ...declared.sources.exchange, label: 'Calendar', datasets: [] }, ticker: { ...declared.sources.exchange, label: 'Ticker', datasets: [] } } });
    const order = [];
    let release1;
    const first = new Promise((go) => {
      release1 = go;
    });
    const sources = { run: async ({ name }) => {
      order.push(`run ${name}`);
      if (name === 'exchange') await first;
      return { failure: 'threw' };
    } };
    duty = sourceDuty({ store, site: () => described, forgejo: 'http://forgejo', repository: 'org/source', tokenOf: () => TOKEN, control: sources, build: control, get, now: () => clock, warn: () => {}, pause: async () => {}, newId: () => `5ce000000${(ids += 1).toString(16).padStart(3, '0')}` });
    const round = duty.run();
    await new Promise((go) => setImmediate(go));
    const ran = duty.runNow('ticker').then((done) => order.push(`now ${Object.keys(done)[0]}`));
    release1();
    await Promise.all([round, ran]);
    assert.deepEqual(order, ['run exchange', 'run ticker', 'now ran', 'run calendar']);
  });

  test('a run at once a purge comes in the middle of is told as not run, and kept as no run at all', async () => {
    answers.push((given) => {
      purging = true;
      return { answer: { posts: [release('r1')], state: given.state } };
    });
    assert.deepEqual(await duty.runNow('exchange'), { paused: true });
    assert.equal(commits.length, 0);
    assert.deepEqual({ runAt: records.of('exchange').runAt, failure: records.of('exchange').failure }, { runAt: null, failure: null });
  });

  test('each success is left for the build, so that a template can say how new a source\'s data is, and a failure leaves it as it was', async () => {
    assert.deepEqual(control.successes(), {});
    await duty.run();
    const first = clock.toISOString();
    assert.deepEqual(control.successes(), { exchange: first });
    answers.push({ failure: 'timeout' });
    await later();
    assert.deepEqual(control.successes(), { exchange: first });
    await later();
    assert.deepEqual(control.successes(), { exchange: clock.toISOString() });
  });

  test('a source turned off is not run at its interval, and its posts stay as they are, until it is turned on', async () => {
    answers.push({ answer: { posts: [release('r1')], state: 1 } });
    await duty.run();
    records.setOff('exchange', true);
    await later(1440);
    assert.equal(runs.length, 1, 'not run while it is off');
    assert.ok(pathOf('r1'), 'its post stays');
    records.setOff('exchange', false);
    await later(1);
    assert.equal(runs.length, 2);
  });

  test('a run a source is turned off in the middle of is no run at all: its failure is not kept, and a run at once is told as not run', async () => {
    answers.push({ answer: { posts: [release('r1')], state: 1 } });
    await duty.run();
    const kept = records.of('exchange');
    const off = () => {
      records.setOff('exchange', true);
      return { failure: 'threw', message: 'the exchange is down' };
    };
    answers.push(off);
    await later();
    assert.equal(runs.length, 2, 'the run was under way as the source was turned off');
    assert.deepEqual(records.of('exchange'), { ...kept, off: true }, 'nothing is kept of it');
    records.setOff('exchange', false);
    answers.push(off);
    assert.deepEqual(await duty.runNow('exchange'), { off: true });
    assert.deepEqual(records.of('exchange'), { ...kept, off: true });
  });

  test('a run a source is turned off in the middle of writes nothing, also where it is turned off as the source repository is read for what the run changes, and the source runs again once it is turned on', async () => {
    const kept = records.of('exchange');
    answers.push({ answer: { posts: [release('r1')], state: 1 } });
    reached = () => records.setOff('exchange', true);
    await duty.run();
    assert.ok(asked.length > 0, 'the source repository was being read as the source was turned off');
    assert.equal(commits.length, 0);
    assert.deepEqual(records.of('exchange'), { ...kept, off: true }, 'nothing is kept of it');
    reached = () => {};
    records.setOff('exchange', false);
    answers.push({ answer: { posts: [release('r1')], state: 1 } });
    await later(1);
    assert.equal(commits.length, 1, 'run at the next minute, as one that has not run');
    assert.ok(pathOf('r1'));
  });

  // A run that removes both rows of a dataset the source wrote, held.
  const heldRemoval = async () => {
    answers.push({ answer: { rows: { 'share-price': { put: [price('2026-12-01', 1), price('2026-12-02', 2)] } } } });
    await duty.run();
    answers.push({ answer: { rows: { 'share-price': { remove: [{ date: '2026-12-01' }, { date: '2026-12-02' }] } } } });
    await later();
    return records.of('exchange').held;
  };

  test('a run held back whose source is turned off once an Admin has confirmed it, before it is written, is not written, and stays held', async () => {
    const held = await heldRemoval();
    const before = commits.length;
    reached = () => records.setOff('exchange', true);
    assert.deepEqual(await duty.confirm('exchange', 'anna', held.at), { off: true });
    reached = () => {};
    assert.equal(commits.length, before);
    assert.deepEqual(control.grants(), []);
    assert.equal(records.of('exchange').held.at, held.at);
    assert.deepEqual(await duty.confirm('exchange', 'anna', held.at), { written: true }, 'and one held while its source is off is the Admin\'s to confirm');
  });

  test('a source turned off as its confirmed run is written is settled once the run is written and kept', async () => {
    const held = await heldRemoval();
    let settled = null;
    let stillHeld = 'not settled';
    reached = (method) => {
      if (method !== 'POST' || settled !== null) return;
      records.setOff('exchange', true);
      settled = duty.settled('exchange').then(() => {
        stillHeld = records.of('exchange').held;
      });
    };
    assert.deepEqual(await duty.confirm('exchange', 'anna', held.at), { written: true });
    await settled;
    assert.equal(stillHeld, null, 'the run was kept as written before the source was settled');
  });

  test('a source turned off as its run is written is settled once the run is written and kept, and one with no write under way at once', async () => {
    await duty.settled('exchange');
    answers.push({ answer: { posts: [release('r1')], state: 1 } });
    let settled = null;
    let kept = null;
    reached = (method) => {
      if (method !== 'POST' || settled !== null) return;
      records.setOff('exchange', true);
      settled = duty.settled('exchange').then(() => {
        kept = records.of('exchange').runAt;
      });
    };
    await duty.run();
    await settled;
    assert.equal(commits.length, 1, 'the commit was under way as the source was turned off');
    assert.equal(kept, clock.toISOString(), 'the run was kept before the source was settled');
    assert.ok(pathOf('r1'));
  });

  test('an Admin runs a source at once, outside its interval, and is told how the run went, but not one turned off', async () => {
    await duty.run();
    answers.push({ answer: { posts: [release('r1'), release('r2')], state: 1 } });
    clock = new Date(clock.getTime() + 60_000);
    assert.deepEqual(await duty.runNow('exchange'), { ran: 'succeeded' });
    assert.equal(runs.length, 2, 'run a minute after the last, its interval 15');
    assert.equal(records.of('exchange').successAt, clock.toISOString());
    assert.ok(pathOf('r1'));
    answers.push({ failure: 'threw', message: 'the key was refused' });
    assert.deepEqual(await duty.runNow('exchange'), { ran: 'failed', failure: { kind: 'threw', message: 'the key was refused' } });
    assert.equal(records.of('exchange').failure.message, 'the key was refused');
    answers.push({ answer: { posts: [{ key: 'r1', withdrawn: true }, { key: 'r2', withdrawn: true }], state: 2 } });
    assert.deepEqual(await duty.runNow('exchange'), { ran: 'held' });
    answers.push(() => {
      throw new Error('the hand-in broke');
    });
    assert.deepEqual(await duty.runNow('exchange'), { broke: true }, 'a run that broke is told so, and never as a success');
    assert.match(warned.at(-1), /^The run of the data source exchange broke: Error: the hand-in broke/);
    const made = runs.length;
    records.setOff('exchange', true);
    assert.deepEqual(await duty.runNow('exchange'), { off: true });
    purging = true;
    records.setOff('exchange', false);
    assert.deepEqual(await duty.runNow('exchange'), { paused: true });
    assert.equal(runs.length, made);
    assert.deepEqual(await duty.runNow('unknown'), { none: true });
  });

  // The site shows six posts and six rows of the source's, as `commit-1` holds them, and `commit-2`
  // brings twelve more of each, named after `n` and a day in November, which no build has shown yet.
  describe('made while a build that brings what it removes is not over', () => {
    const keysOf = (letter, from, count) => Array.from({ length: count }, (_, at) => `${letter}${from + at}`);
    const daysOf = (month, from, count) => Array.from({ length: count }, (_, at) => `2026-${month}-${String(from + at).padStart(2, '0')}`);
    const giving = (keys, days) => ({ answer: { posts: keys.map((key) => release(key)), rows: { 'share-price': { put: days.map((date) => price(date, 1)) } }, state: 1 } });
    const taking = (keys, days) => ({ answer: { posts: keys.map((key) => ({ key, withdrawn: true })), rows: { 'share-price': { remove: days.map((date) => ({ date })) } }, state: 2 } });
    // The record of a build that has made `commit` what the site shows, but for the posts `waits`
    // names, which the build read and whose moment has not come.
    const showing = (commit, waits = []) => {
      const paths = Object.keys(atCommit[commit]).filter((path) => path.startsWith('releases/'));
      const held = paths.filter((path) => !waits.some((key) => atCommit[commit][path].bytes.includes(`"item":"${key}"`)));
      control.writeRecord({ source: commit, posts: Object.fromEntries(paths.map((path) => [path, { source: 'exchange', state: held.includes(path) ? 'live' : 'waiting', title: path }])), release: { name: 'r', source: commit, held: Object.fromEntries(held.map((path) => [path, 'v'])) } });
    };
    const NEW = [keysOf('n', 0, 12), daysOf('11', 10, 12)];
    const MOST = taking(keysOf('n', 0, 10), daysOf('11', 10, 10));
    const started = async () => {
      answers.push(giving(keysOf('r', 1, 6), daysOf('12', 1, 6)));
      await duty.run();
      showing('commit-1');
      answers.push(giving(...NEW));
      await later();
      assert.deepEqual([commits.length, waited], [2, 0]);
    };
    // The run that gives `answer`, and what became of it: the seconds it waited, how many of how many
    // posts and rows an Admin is asked about, and whether it was written.
    const ran = async (answer) => {
      const [before, since] = [commits.length, waited];
      answers.push(answer);
      await later();
      const { held } = records.of('exchange');
      return { waited: waited - since, posts: held && [held.posts.count, held.posts.total], rows: held && held.datasets.map(({ count, total }) => [count, total]), written: commits.length > before };
    };
    const WRITTEN = { posts: null, rows: null, written: true };
    const asks = (count, total) => ({ posts: [count, total], rows: [[count, total]], written: false });

    test('waits for it for three minutes at most, and is then counted by the commit the build has read', async () => {
      await started();
      control.building(true);
      control.buildingFrom('commit-2');
      assert.deepEqual(await ran(MOST), { waited: 180, ...asks(10, 18) });
      assert.deepEqual(await ran(taking(['n0', 'n1'], daysOf('11', 10, 2))), { waited: 180, ...WRITTEN }, 'and one that takes few of what it brings is written');
      assert.deepEqual(await ran(taking(['r1', 'r2'], daysOf('12', 1, 2))), { waited: 0, ...WRITTEN }, 'and one that takes only what the site shows waits for none');
    });

    for (const { what, begins } of [
      { what: 'one that does not say what it has read, as before it has read it, or by a builder that never says', begins: () => control.building(true) },
      { what: 'one asked for that never begins', begins: () => control.request() },
      { what: 'one whose commit the source holds no longer', begins: () => {
        atCommit.gone = {};
        control.building(true);
        control.buildingFrom('gone');
      } },
    ]) {
      test(`is counted by the source as it stands under ${what}`, async () => {
        await started();
        begins();
        assert.deepEqual(await ran(MOST), { waited: 180, ...asks(10, 18) });
      });
    }

    test('reads each commit once, also while the build that has read it makes the site\'s pages', async () => {
      await started();
      answers.push(taking(['n0', 'n1'], daysOf('11', 10, 2)));
      await later();
      control.building(true);
      control.buildingFrom('commit-2');
      control.noteContent('commit-2');
      asked.length = 0;
      assert.deepEqual(await ran(taking(['r1'], daysOf('12', 1, 1))), { waited: 0, ...WRITTEN });
      const then = asked.filter((url) => url.endsWith('ref=commit-2'));
      assert.ok(then.length > 0);
      assert.deepEqual(then, [...new Set(then)]);
    });

    for (const { what, taken } of [{ what: 'posts', taken: [keysOf('n', 0, 10), []] }, { what: 'rows', taken: [[], daysOf('11', 10, 10)] }]) {
      test(`changes nothing, and is tried again, where the ${what} that build brings cannot be read`, async () => {
        await started();
        control.building(true);
        control.buildingFrom('commit-2');
        fails = (path, ref) => ref === 'commit-2';
        assert.equal((await ran(taking(...taken))).written, false);
        assert.deepEqual([records.of('exchange').failure?.kind, records.of('exchange').held], ['not-saved', null]);
        fails = () => false;
        assert.equal((await ran(taking(...taken))).written, false);
        assert.notEqual(records.of('exchange').held, null);
      });
    }

    test('is counted by the rows a build asked for brings, where the site shows none of the dataset\'s, as while their push is not named', async () => {
      await started();
      const { release: shown, ...record } = control.record();
      control.writeRecord({ ...record, release: { ...shown, keptOfSources: { posts: {}, datasets: { 'share-price': null } } } });
      control.request();
      const { rows, written } = await ran(taking([], daysOf('11', 10, 10)));
      assert.deepEqual([rows, written], [[[10, 18]], false]);
    });

    test('is counted by what the one asked for after it brings too', async () => {
      await started();
      control.building(true);
      control.buildingFrom('commit-2');
      control.request();
      answers.push(giving(keysOf('m', 0, 12), daysOf('10', 10, 12)));
      await later();
      assert.deepEqual(await ran(taking([...keysOf('m', 0, 12), ...keysOf('n', 0, 4)], [...daysOf('10', 10, 12), ...daysOf('11', 10, 4)])), { waited: 180, ...asks(16, 30) });
    });

    test('is counted by the one after it, where that is under way once the wait is over', async () => {
      await started();
      answers.push(giving(keysOf('m', 0, 12), daysOf('10', 10, 12)));
      await later();
      control.building(true);
      control.buildingFrom('commit-2');
      inSecond = (at) => {
        if (at !== 60) return;
        showing('commit-2');
        control.buildingFrom('commit-3');
      };
      assert.deepEqual(await ran(taking([...keysOf('m', 0, 12), ...keysOf('n', 0, 4)], [...daysOf('10', 10, 12), ...daysOf('11', 10, 4)])), { waited: 180, ...asks(16, 30) });
    });

    // The deletion guard of the next build counts by the content repository, which a build that fails
    // once it has published there leaves as it made it.
    for (const { when, left, became } of [
      { when: 'before it published anything in the content repository', left: () => {}, became: WRITTEN },
      { when: 'once it had published it in the content repository', left: () => control.noteContent('commit-2'), became: asks(10, 18) },
    ]) {
      test(`waits no longer where it fails, and is counted by what it left, which failed ${when}`, async () => {
        await started();
        control.building(true);
        control.buildingFrom('commit-2');
        inSecond = (at) => {
          if (at !== 60) return;
          left();
          control.building(false);
        };
        assert.deepEqual(await ran(MOST), { waited: 60, ...became });
      });

      test(`waits for none once the builder has started again after it was killed, and is counted by what it left, killed ${when}`, async () => {
        await started();
        control.building(true);
        control.buildingFrom('commit-2');
        left();
        await buildOnRequest({ control, build: async () => {}, going: () => false });
        assert.deepEqual(await ran(MOST), { waited: 0, ...became });
      });
    }

    test('is made again once a purge or a backup that ended its wait is over, and asks no one until then', async () => {
      await started();
      control.building(true);
      control.buildingFrom('commit-2');
      inSecond = (at) => {
        purging = at === 3;
      };
      const { runAt } = records.of('exchange');
      assert.deepEqual(await ran(MOST), { waited: 3, posts: null, rows: null, written: false });
      assert.equal(records.of('exchange').runAt, runAt, 'the run is kept as none');
      purging = false;
      control.building(false);
      showing('commit-2');
      const made = runs.length;
      answers.push(MOST);
      await later(1);
      assert.equal(runs.length, made + 1);
      assert.equal(records.of('exchange').held.posts.total, 18);
    });

    test('is not counted small by posts the last build read and the site does not show, which that build may not show either', async () => {
      const waiting = keysOf('w', 0, 20);
      answers.push(giving(waiting, []));
      await duty.run();
      answers.push(giving(keysOf('r', 1, 6), daysOf('12', 1, 6)));
      await later();
      showing('commit-2', waiting);
      answers.push(giving(...NEW));
      await later();
      control.building(true);
      control.buildingFrom('commit-3');
      assert.deepEqual(await ran(MOST), { waited: 180, ...asks(10, 18) });
    });
  });

  // A build the guard stopped read the first withdrawal, and left the site as `commit-1` holds it.
  describe('made after a build the deletion guard stopped', () => {
    const KEYS = ['r1', 'r2', 'r3', 'r4', 'r5', 'r6'];
    const dayOf = (at) => `2026-12-0${at}`;
    const taking = (...numbers) => ({ answer: { posts: numbers.map((at) => ({ key: `r${at}`, withdrawn: true })), rows: { 'share-price': { remove: numbers.map((at) => ({ date: dayOf(at) })) } } } });
    const stopped = async () => {
      answers.push({ answer: { posts: KEYS.map((key) => release(key)), rows: { 'share-price': { put: KEYS.map((_, at) => price(dayOf(at + 1), 1)) } } } });
      await duty.run();
      const shown = posts();
      answers.push(taking(1, 2));
      await later();
      const live = (paths) => Object.fromEntries(paths.map((path) => [path, { source: 'exchange', state: 'live', title: path }]));
      control.writeRecord({ source: 'commit-2', posts: live(posts()), release: { name: 'r', source: 'commit-1', held: Object.fromEntries(shown.map((path) => [path, 'v'])) } });
      asked.length = 0;
    };
    const holding = () => {
      const { held } = records.of('exchange');
      return held && [held.posts.count, held.posts.total, held.posts.earlier, held.datasets.map(({ count, total, earlier }) => [count, total, earlier])];
    };

    test('is counted with the withdrawal that build would have made, reading each commit once', async () => {
      await stopped();
      control.noteContent('commit-1');
      answers.push(taking(3, 4));
      await later();
      assert.deepEqual(holding(), [4, 6, 2, [[4, 6, 2]]]);
      const then = asked.filter((url) => !url.endsWith('ref=main'));
      assert.ok(then.length > 0);
      assert.deepEqual(then, [...new Set(then)]);
    });

    test('asks no one of few posts where the site\'s first builds have published nothing at all', async () => {
      answers.push({ answer: { posts: KEYS.map((key) => release(key)) } });
      await duty.run();
      control.writeRecord({ source: 'commit-1', posts: {}, release: null });
      answers.push({ answer: { posts: ['r1', 'r2'].map((key) => ({ key, withdrawn: true })) } });
      await later();
      assert.deepEqual([holding(), commits.length], [null, 2]);
    });

    test('is counted so too where that build\'s release was made by a builder that never said what the content repository is made from', async () => {
      await stopped();
      answers.push(taking(3, 4));
      await later();
      assert.deepEqual(holding(), [4, 6, 2, [[4, 6, 2]]]);
    });

    for (const { what, takes } of [{ what: 'posts', takes: ({ answer: { posts } }) => ({ answer: { posts } }) }, { what: 'rows', takes: ({ answer: { rows } }) => ({ answer: { rows } }) }]) {
      test(`changes nothing, and is tried again, where the ${what} of the commit the site is made from cannot be read`, async () => {
        await stopped();
        fails = (path, ref) => ref === 'commit-1';
        answers.push(takes(taking(3, 4)));
        await later();
        assert.deepEqual([commits.length, records.of('exchange').failure?.kind, holding()], [2, 'not-saved', null]);
        fails = () => false;
        answers.push(takes(taking(3, 4)));
        await later();
        assert.equal(commits.length, 2);
        assert.notEqual(records.of('exchange').held, null);
      });
    }
  });

  test('runs no source while an Admin\'s purge waits or runs, and catches up once it has ended', async () => {
    purging = true;
    await duty.run();
    assert.deepEqual(runs, []);
    purging = false;
    await later(1);
    assert.equal(runs.length, 1);
  });

  test('a site that declares no source runs nothing and reaches nothing', async () => {
    described = siteDescription({ ...declared, datasets: { 'share-price': { ...declared.datasets['share-price'], source: undefined } }, sources: undefined });
    await duty.run();
    await later(1440);
    assert.deepEqual(runs, []);
    assert.deepEqual(asked, []);
  });
});

describe('an Admin\'s confirmation of a held run', () => {
  const PEOPLE = {
    'token anna': { login: 'anna', push: true },
    'token ebba': { login: 'ebba', push: true },
  };
  let server;
  let origin;
  let confirmed;
  let held;
  let folder;

  const get = async (url, init = {}) => {
    const { pathname } = new URL(url);
    const person = PEOPLE[init.headers?.authorization];
    const answerOf = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
    if (pathname === '/api/v1/user') return person ? answerOf({ login: person.login, is_admin: false }) : answerOf({}, 401);
    if (pathname === '/api/v1/repos/org/source') return person ? answerOf({ permissions: { push: person.push } }) : answerOf({}, 401);
    if (pathname === '/api/v1/orgs/org/teams') return answerOf([{ id: 7, name: 'admins' }]);
    if (pathname === '/api/v1/teams/7/members') return answerOf([{ login: 'anna' }]);
    throw new Error(`nothing to say of ${url}`);
  };
  const AT = '2026-12-01T10:15:00.000Z';
  const confirm = async (name, who, body = { at: AT }) => {
    const answer = await fetch(`${origin}/_konzilo/sources/${name}/confirm`, { method: 'POST', headers: { ...(who ? { authorization: `token ${who}` } : {}), 'content-type': 'application/json' }, body: JSON.stringify(body) });
    return { status: answer.status, body: await answer.json() };
  };

  before(async () => {
    folder = mkdtempSync(join(tmpdir(), `konzilo-sources-confirm-${process.pid}-`));
    const sources = { confirm: async (name, by, at) => {
      if (typeof held === 'object') return held;
      if (!held) return { none: true };
      confirmed.push({ name, by, at });
      return { written: true };
    } };
    const service = editorsService({ forgejo: 'http://forgejo', repository: 'org/source', token: 'read-token', rolesToken: 'roles', control: buildControl(join(folder, 'control')), site: () => site, sources, get, warn: () => {} });
    server = createServer((incoming, outgoing) => service.request(incoming, outgoing));
    await new Promise((go) => server.listen(0, '127.0.0.1', go));
    origin = `http://127.0.0.1:${server.address().port}`;
  });
  after(async () => {
    server.closeAllConnections();
    await new Promise((go) => server.close(go));
    rmSync(folder, { recursive: true, force: true });
  });
  beforeEach(() => {
    confirmed = [];
    held = true;
  });

  test('an Admin confirms a source\'s held run, as who they are, an Editor cannot, and nothing held is said so', async () => {
    assert.deepEqual(await confirm('exchange', 'ebba'), { status: 403, body: {} });
    assert.deepEqual(await confirm('exchange', null), { status: 401, body: {} });
    assert.deepEqual(confirmed, []);
    assert.deepEqual(await confirm('exchange', 'anna'), { status: 200, body: { written: true } });
    assert.deepEqual(confirmed, [{ name: 'exchange', by: 'anna', at: AT }], 'the run the Admin was shown, by its moment');
    assert.equal((await confirm('exchange', 'anna', {})).status, 400, 'and none without it');
    held = false;
    assert.deepEqual(await confirm('exchange', 'anna'), { status: 409, body: { held: false } });
    assert.equal((await confirm('unknown', 'anna')).status, 404);
    const bare = await fetch(`${origin}/_konzilo/sources`, { method: 'DELETE', headers: { authorization: 'token anna' } });
    assert.equal(bare.status, 405, 'the page\'s own path, which the web server passes on, is the page\'s');
    await bare.arrayBuffer();
  });

  test('a confirmation is refused, saying why, where another run is held, the held answer no longer fits, a purge waits, or it could not be written', async () => {
    const answered = async (done) => {
      held = done;
      return confirm('exchange', 'anna');
    };
    assert.deepEqual(await answered({ held: '2026-12-01T10:30:00.000Z' }), { status: 409, body: { held: '2026-12-01T10:30:00.000Z' } });
    const reasons = [{ at: 'posts[0].type', reason: { name: 'sourceAnswer.invalidType', values: {} } }];
    assert.deepEqual(await answered({ failure: { kind: 'invalid', reasons } }), { status: 409, body: { failure: { kind: 'invalid', reasons } } });
    assert.deepEqual(await answered({ paused: true }), { status: 423, body: { purging: true } });
    assert.deepEqual(await answered({ failure: { kind: 'not-saved' } }), { status: 502, body: { failure: { kind: 'not-saved' } } });
    assert.deepEqual(await answered({ failure: { kind: 'dataset-too-large', reasons } }), { status: 502, body: { failure: { kind: 'dataset-too-large', reasons } } });
  });
});
