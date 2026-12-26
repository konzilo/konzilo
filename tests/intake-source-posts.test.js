// What a data source wrote, through the intake (ADR 0008, ADR 0079): a post made from a source, and
// a dataset a source writes, are the source's alone, which the build holds to its machine account,
// `source-<name>`, by who pushed; a source's account may change nothing else; and a source taken out
// of the site description leaves its posts as posts like any other.

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { run, sourcePost, written } from './lib/intake.js';

const declared = {
  language: 'en_GB',
  images: { smallestWidth: 400, displayWidth: 1280 },
  types: {
    release: { label: 'Press release', plural: 'Press releases', collection: 'releases', address: '/releases/{slug}/', elements: ['paragraph'] },
    page: { collection: 'pages', address: '/pages/{slug}/', elements: ['paragraph'] },
  },
  datasets: {
    'share-price': { label: 'Share price', columns: [{ name: 'day', type: 'date', required: true, label: 'Day' }, { name: 'close', type: 'number', required: true, label: 'Close' }], key: 'day', source: 'exchange' },
    holidays: { label: 'Holidays', columns: [{ name: 'day', type: 'date', required: true, label: 'Day' }], key: 'day' },
  },
  sources: {
    exchange: { label: 'Stock exchange', module: 'sources/exchange.js', types: ['release'], datasets: ['share-price'], every: 15, staleAfter: 60 },
    wire: { label: 'News wire', module: 'sources/wire.js', types: ['release'], every: 15, staleAfter: 60 },
  },
};
// The same site with the stock exchange taken out.
const withoutExchange = {
  ...declared,
  datasets: { holidays: declared.datasets.holidays },
  sources: { wire: declared.sources.wire },
};

const PATH = 'releases/f00d00000001.md';
const mark = (name = 'exchange', version = 'v1') => ({ name, item: 'release-17', version });
const release = ({ source = mark(), text = 'Net sales rose.' } = {}) => sourcePost({ title: 'Year-end report', status: 'published', date: '2026-11-03T07:00:00Z', source }, text);
const PRICES = 'datasets/share-price.csv';
const prices = (close = '118.25') => `day,close\n2026-11-02,${close}\n`;
const HOLIDAYS = 'datasets/holidays.csv';
const holidays = () => '_status,_date,day\npublished,,2026-12-24\n';

const by = (login) => ({ by: login, admin: false, reviewer: false, feedReader: false });
const pushedBy = (login, ...paths) => Object.fromEntries(paths.map((path) => [path, by(login)]));
const stateOf = (result, file) => result.posts.find((one) => one.file === file)?.state;
const named = (result, name) => result.refusals.filter((one) => one.name === name);

// A history of builds, each from the ledger the last left.
function builds(...steps) {
  let ledger = null;
  return steps.map(([files, changes, site = declared]) => {
    const result = run(files, site, { ledger, changes });
    ledger = result.ledger;
    return result;
  });
}

describe('a post a source\'s account pushed', () => {
  test('is published, and is the source\'s in the ledger and in what the build reports', () => {
    const [result] = builds([{ [PATH]: release() }, pushedBy('source-exchange', PATH)]);
    assert.deepEqual(result.refusals, []);
    assert.deepEqual(result.warnings.filter(({ file }) => file === PATH), []);
    assert.match(written(result)['releases/year-end-report.md'], /Net sales rose\./);
    assert.equal(result.ledger.posts.f00d00000001.fromSource, 'exchange');
    assert.equal(result.posts.find((one) => one.file === PATH).source, 'exchange');
  });

  test('keeps the source\'s mark out of its content file', () => {
    const [result] = builds([{ [PATH]: release() }, pushedBy('source-exchange', PATH)]);
    assert.doesNotMatch(written(result)['releases/year-end-report.md'], /source:|release-17/);
  });

  test('goes off the site where the source\'s account deleted its file, as a withdrawal', () => {
    const [, result] = builds(
      [{ [PATH]: release() }, pushedBy('source-exchange', PATH)],
      [{}, pushedBy('source-exchange', PATH)],
    );
    assert.deepEqual(result.refusals, []);
    assert.deepEqual(result.keep, []);
  });
});

describe('a post made from a source that anyone else changed', () => {
  test('keeps the version the source last left, naming the account and the source', () => {
    const [, result] = builds(
      [{ [PATH]: release() }, pushedBy('source-exchange', PATH)],
      [{ [PATH]: release({ text: 'Net sales rose, says an Editor.' }) }, pushedBy('ebba', PATH)],
    );
    assert.equal(stateOf(result, PATH), 'refused');
    const [refusal] = named(result, 'refusal.source-post');
    assert.equal(refusal.file, PATH);
    assert.deepEqual(refusal.values, { by: 'ebba', source: { field: 'Stock exchange' } });
    assert.match(refusal.message, /ebba/);
    assert.match(refusal.message, /Stock exchange/);
    assert.ok(result.keep.includes('releases/year-end-report.md'));
  });

  test('keeps it where the change took away the source\'s mark', () => {
    const [, result] = builds(
      [{ [PATH]: release() }, pushedBy('source-exchange', PATH)],
      [{ [PATH]: release({ source: null }) }, pushedBy('ebba', PATH)],
    );
    assert.equal(stateOf(result, PATH), 'refused');
    assert.equal(named(result, 'refusal.source-post').length, 1);
  });

  test('keeps it where another source\'s account changed it', () => {
    const [, result] = builds(
      [{ [PATH]: release() }, pushedBy('source-exchange', PATH)],
      [{ [PATH]: release({ source: mark('wire') }) }, pushedBy('source-wire', PATH)],
    );
    assert.equal(stateOf(result, PATH), 'refused');
    assert.deepEqual(named(result, 'refusal.source-post')[0].values, { by: 'source-wire', source: { field: 'Stock exchange' } });
  });

  test('stays on the site where anyone else deleted its file', () => {
    const [, result] = builds(
      [{ [PATH]: release() }, pushedBy('source-exchange', PATH)],
      [{}, pushedBy('ebba', PATH)],
    );
    assert.equal(named(result, 'refusal.source-post-gone').length, 1);
    assert.ok(result.keep.includes('releases/year-end-report.md'));
  });

  // An Admin has then said that the post goes, whoever took its file away before its source did.
  test('goes off the site where an Admin said yes to its going, whoever deleted its file, once no push of it is waited for', () => {
    const yes = { granted: { posts: ['f00d00000001'], rows: {} } };
    const [{ ledger }] = builds([{ [PATH]: release() }, pushedBy('source-exchange', PATH)]);
    const gone = (change, more = {}) => run({}, declared, { ledger, changes: { [PATH]: change }, ...more });
    const nobody = { by: null, admin: false, reviewer: false, feedReader: false, commit: 'c1' };
    for (const change of [by('ebba'), { ...by('rut'), reviewer: true }, by('source-wire'), nobody]) {
      assert.equal(gone(change).refusals.length, 1);
      const result = gone(change, yes);
      assert.deepEqual([result.refusals, result.keep], [[], []]);
      assert.equal(result.ledger.posts.f00d00000001.path, null);
    }
    const waits = gone({ ...nobody, unconfirmed: 'c1' }, yes);
    assert.deepEqual([waits.unconfirmed.length, waits.keep], [1, ['releases/year-end-report.md']], 'one still waited for goes with the rest of its run');
    assert.equal(gone(by('ebba'), { granted: { posts: ['f00d00000002'], rows: {} } }).refusals.length, 1, 'a yes to another post says nothing of this one');
    assert.equal(gone(by('ebba'), { granted: { posts: [], dated: ['f00d00000001'], rows: {} } }).refusals.length, 1, 'nor does one to dating it ahead');
  });

  test('is refused where an Editor made a post that says it is a source\'s', () => {
    const [result] = builds([{ [PATH]: release() }, pushedBy('ebba', PATH)]);
    assert.equal(stateOf(result, PATH), 'refused');
    assert.equal(named(result, 'refusal.source-post').length, 1);
  });

  test('is published as it stands where the change is back at what was last accepted', () => {
    const [, result] = builds(
      [{ [PATH]: release() }, pushedBy('source-exchange', PATH)],
      [{ [PATH]: release() }, pushedBy('ebba', PATH)],
    );
    assert.deepEqual(result.refusals, []);
  });

  test('is held to no one in a developer\'s own checkout, where no one is known to have changed it', () => {
    const [result] = builds([{ [PATH]: release() }, {}]);
    assert.deepEqual(result.refusals, []);
  });
});

describe('a source taken out of the site description', () => {
  test('leaves its posts as posts like any other, which an Editor may change', () => {
    const [, second, third] = builds(
      [{ [PATH]: release() }, pushedBy('source-exchange', PATH)],
      [{ [PATH]: release() }, pushedBy('source-exchange', PATH), withoutExchange],
      [{ [PATH]: release({ text: 'Net sales rose, says an Editor.' }) }, pushedBy('ebba', PATH), withoutExchange],
    );
    assert.deepEqual(second.refusals, []);
    assert.equal(second.posts.find((one) => one.file === PATH).source, undefined);
    assert.deepEqual(third.refusals, []);
    assert.match(written(third)['releases/year-end-report.md'], /says an Editor/);
    assert.equal(third.posts.find((one) => one.file === PATH).source, undefined);
  });
});

describe('a source taken out of the site description', () => {
  test('leaves its account changing the posts its source wrote', () => {
    const [, result] = builds(
      [{ [PATH]: release() }, pushedBy('source-exchange', PATH)],
      [{ [PATH]: release({ source: mark('exchange', 'v2'), text: 'Net sales rose again.' }) }, pushedBy('source-exchange', PATH), withoutExchange],
    );
    assert.deepEqual(result.refusals, []);
    assert.match(written(result)['releases/year-end-report.md'], /rose again/);
  });

  test('leaves its account making no new post, though the post bears its mark', () => {
    const [result] = builds([{ [PATH]: release() }, pushedBy('source-exchange', PATH), withoutExchange]);
    assert.equal(stateOf(result, PATH), 'refused');
    assert.deepEqual(named(result, 'refusal.source-account')[0].values, { by: 'source-exchange', file: PATH });
  });
});

describe('a dataset a source writes', () => {
  test('is published as the source\'s account pushed it', () => {
    const [result] = builds([{ [PRICES]: prices() }, pushedBy('source-exchange', PRICES)]);
    assert.deepEqual(result.refusals, []);
    assert.match(written(result)[PRICES], /118\.25/);
  });

  test('keeps its last file where anyone else changed it, naming the account and the source', () => {
    const [, result] = builds(
      [{ [PRICES]: prices() }, pushedBy('source-exchange', PRICES)],
      [{ [PRICES]: prices('99') }, pushedBy('ebba', PRICES)],
    );
    const [refusal] = named(result, 'refusal.source-dataset');
    assert.equal(refusal.file, PRICES);
    assert.deepEqual(refusal.values, { by: 'ebba', source: { field: 'Stock exchange' }, file: PRICES });
    assert.ok(result.keep.includes(PRICES));
    assert.equal(written(result)[PRICES], undefined);
  });

  test('keeps its last file where another source\'s account changed it', () => {
    const [, result] = builds(
      [{ [PRICES]: prices() }, pushedBy('source-exchange', PRICES)],
      [{ [PRICES]: prices('99') }, pushedBy('source-wire', PRICES)],
    );
    assert.equal(named(result, 'refusal.source-dataset').length, 1);
  });

  test('is published where the change is back at what was last accepted', () => {
    const [, result] = builds(
      [{ [PRICES]: prices() }, pushedBy('source-exchange', PRICES)],
      [{ [PRICES]: prices() }, pushedBy('ebba', PRICES)],
    );
    assert.deepEqual(result.refusals, []);
  });
});

describe('a source\'s account', () => {
  test('may not make or change a post that is not its source\'s', () => {
    const page = sourcePost({ title: 'About us', status: 'published' }, 'We are a company.');
    const [result] = builds([{ 'pages/a0a0a0a0a0a0.md': page }, pushedBy('source-exchange', 'pages/a0a0a0a0a0a0.md')]);
    assert.equal(stateOf(result, 'pages/a0a0a0a0a0a0.md'), 'refused');
    const [refusal] = named(result, 'refusal.source-account');
    assert.deepEqual(refusal.values, { by: 'source-exchange', file: 'pages/a0a0a0a0a0a0.md' });
  });

  test('may not take over an Editor\'s post by adding its source\'s mark', () => {
    const [, result] = builds(
      [{ [PATH]: release({ source: null }) }, pushedBy('ebba', PATH)],
      [{ [PATH]: release({ text: 'Net sales fell.' }) }, pushedBy('source-exchange', PATH)],
    );
    assert.equal(stateOf(result, PATH), 'refused');
    const [refusal] = named(result, 'refusal.source-account');
    assert.deepEqual(refusal.values, { by: 'source-exchange', file: PATH });
    assert.ok(result.keep.includes('releases/year-end-report.md'));
    assert.equal(result.ledger.posts.f00d00000001.fromSource, undefined);
  });

  test('may not write a post of a type its source does not write', () => {
    const page = sourcePost({ title: 'Prices', status: 'published', source: mark() }, 'Prices rose.');
    const [result] = builds([{ 'pages/a0a0a0a0a0a0.md': page }, pushedBy('source-exchange', 'pages/a0a0a0a0a0a0.md')]);
    assert.equal(named(result, 'refusal.source-account').length, 1);
  });

  test('may not delete a post that is not its source\'s', () => {
    const page = sourcePost({ title: 'About us', status: 'published' }, 'We are a company.');
    const [, result] = builds(
      [{ 'pages/a0a0a0a0a0a0.md': page }, pushedBy('ebba', 'pages/a0a0a0a0a0a0.md')],
      [{}, pushedBy('source-exchange', 'pages/a0a0a0a0a0a0.md')],
    );
    assert.equal(named(result, 'refusal.source-account').length, 1);
    assert.ok(result.keep.includes('pages/about-us.md'));
  });

  test('may not change a dataset editors write', () => {
    const [result] = builds([{ [HOLIDAYS]: holidays() }, pushedBy('source-exchange', HOLIDAYS)]);
    const [refusal] = named(result, 'refusal.source-account');
    assert.deepEqual(refusal.values, { by: 'source-exchange', file: HOLIDAYS });
    assert.equal(written(result)[HOLIDAYS], undefined);
  });

  test('may not change a setting or a menu', () => {
    const [result] = builds([
      { 'settings.json': { title: 'Harbour' }, 'menus/main.json': { entries: [] } },
      pushedBy('source-exchange', 'settings.json', 'menus/main.json'),
    ]);
    assert.deepEqual(named(result, 'refusal.source-account').map((one) => one.values), [
      { by: 'source-exchange', file: 'menus/main.json' },
      { by: 'source-exchange', file: 'settings.json' },
    ]);
  });

  test('may not change a term, which holds back the posts that use it', () => {
    const withTopics = {
      ...declared,
      types: { ...declared.types, page: { ...declared.types.page, fields: { topics: { taxonomy: 'topic' } } } },
      taxonomies: { topic: { label: 'Topic', plural: 'Topics', collection: 'topics' } },
    };
    const page = sourcePost({ title: 'About us', status: 'published', topics: ['a1a1a1a1a1a1'] }, 'We are a company.');
    const [result] = builds([
      { 'topics/a1a1a1a1a1a1.json': { name: 'Harbours' }, 'pages/a0a0a0a0a0a0.md': page },
      { ...pushedBy('source-exchange', 'topics/a1a1a1a1a1a1.json'), ...pushedBy('ebba', 'pages/a0a0a0a0a0a0.md') },
      withTopics,
    ]);
    assert.equal(stateOf(result, 'pages/a0a0a0a0a0a0.md'), 'refused');
    assert.deepEqual(named(result, 'refusal.source-account')[0].values, { by: 'source-exchange', file: 'topics/a1a1a1a1a1a1.json' });
  });
});
