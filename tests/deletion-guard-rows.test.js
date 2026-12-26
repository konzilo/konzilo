// The mass-deletion guard counts a dataset's rows (ADR 0028): a build that would take more than
// half of the rows a dataset's content file holds off it, by key, and more than one row, stops
// until a person confirms that very deletion, the posts and the rows together, by its code.

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { deletion } from '../src/intake/index.js';
import { rowKey } from '../src/format/datasets.js';
import { siteDescription } from '../src/site-description.js';
import { mostOf } from '../src/service/source-writes.js';
import { run } from './lib/intake.js';

const page = { label: 'Page', plural: 'Pages', collection: 'pages', address: '/{slug}/', elements: ['paragraph'] };
const prices = {
  label: { en: 'Share prices', sv: 'Aktiekurser' },
  columns: [
    { name: 'date', type: 'date', required: true, label: 'Date' },
    { name: 'close', type: 'number', required: true, label: 'Closing price' },
  ],
  key: ['date'],
};
const calendar = {
  label: 'Financial calendar',
  columns: [
    { name: 'day', type: 'date', required: true, label: 'Day' },
    { name: 'event', type: 'string', required: true, label: 'Event' },
  ],
  key: ['day'],
};
const site = siteDescription({ language: 'en_GB', types: { notice: page }, datasets: { 'share-price': prices, calendar } });

const PRICES = 'datasets/share-price.csv';
const CALENDAR = 'datasets/calendar.csv';
const days = (count, from = 1) => Array.from({ length: count }, (_, i) => `2026-01-${String(from + i).padStart(2, '0')}`);
const priceFile = (dates) => `date,close\n${dates.map((date, i) => `${date},${100 + i}\n`).join('')}`;
const calendarFile = (dates) => `day,event\n${dates.map((date) => `${date},Report\n`).join('')}`;
// The source file of share prices whose rows are each published (content-format.md, *A row's state*).
const priceSource = (dates) => `date,close,_status\n${dates.map((date, i) => `${date},${100 + i},published\n`).join('')}`;

// What the guard says of a build that writes `after`, the content files by path, where the content
// folder holds `before`, with no post on either side.
const guard = (before, after, options = {}) => deletion([], { files: Object.entries(after).map(([path, contents]) => ({ path, contents })), keep: options.keep ?? [], ledger: { posts: {} } }, {
  datasets: Object.entries(before).map(([path, contents]) => ({ path, contents })),
  declared: site.datasets,
  ...options,
});

describe('the deletion guard\'s rows', () => {
  test('more than half of a dataset\'s rows, and more than one, stops a build', () => {
    const five = days(5);
    assert.equal(guard({ [PRICES]: priceFile(five) }, { [PRICES]: priceFile(five.slice(3)) }).stop, true, 'three of five');
    assert.equal(guard({ [PRICES]: priceFile(five) }, { [PRICES]: priceFile(five.slice(2)) }).stop, false, 'two of five');
    assert.equal(guard({ [PRICES]: priceFile(days(1)) }, { [PRICES]: priceFile([]) }).stop, false, 'one of one');
    assert.equal(guard({ [PRICES]: priceFile(days(2)) }, { [PRICES]: priceFile([]) }).stop, true, 'two of two');
  });

  test('counts a row by its key, so a row whose other values change is no deletion', () => {
    const five = days(5);
    const changed = `date,close\n${five.map((date) => `${date},1\n`).join('')}`;
    const report = guard({ [PRICES]: priceFile(five) }, { [PRICES]: changed });
    assert.equal(report.stop, false);
    assert.deepEqual(report.datasets, []);
  });

  test('the code confirms exactly that removal, the posts and the rows together, and no other', () => {
    const five = days(5);
    const before = { [PRICES]: priceFile(five) };
    const after = { [PRICES]: priceFile(five.slice(3)) };
    const { code } = guard(before, after);
    assert.match(code, /^[0-9a-f]{8}$/);
    assert.equal(guard(before, after, { confirmed: code }).stop, false);
    assert.equal(guard(before, after, { confirmed: 'deadbeef' }).stop, true);
    assert.equal(guard(before, { [PRICES]: priceFile(five.slice(0, 2)) }, { confirmed: code }).stop, true, 'three other rows of five');
    const withPost = deletion(['pages/a.md'], { files: Object.entries(after).map(([path, contents]) => ({ path, contents })), keep: [], ledger: { posts: {} } }, { datasets: [{ path: PRICES, contents: before[PRICES] }], declared: site.datasets, confirmed: code });
    assert.equal(withPost.stop, true, 'the same rows and a post besides');
    assert.equal(deletion(['pages/a.md'], { files: [{ path: PRICES, contents: after[PRICES] }], keep: [], ledger: { posts: {} } }, { datasets: [{ path: PRICES, contents: before[PRICES] }], declared: site.datasets, confirmed: withPost.code }).stop, false);
  });

  test('a refused dataset keeps its file, and removes nothing', () => {
    const report = guard({ [PRICES]: priceFile(days(5)) }, {}, { keep: [PRICES] });
    assert.equal(report.stop, false);
    assert.deepEqual(report.datasets, []);
  });

  test('a dataset no longer declared loses every row, and a newly declared one nothing', () => {
    const gone = guard({ 'datasets/old.csv': 'when,what\n2026-01-01,a\n2026-01-02,b\n' }, {});
    assert.equal(gone.stop, true);
    assert.deepEqual(gone.datasets, [{ name: 'old', label: 'old', file: 'datasets/old.csv', count: 2, total: 2, rows: ['2026-01-01 / a', '2026-01-02 / b'] }]);
    assert.equal(guard({}, { [CALENDAR]: calendarFile(days(3)) }).stop, false);
  });

  test('the stop names each dataset that loses rows by its label, with how many of how many, and the posts', () => {
    const report = deletion(['pages/a.md', 'pages/b.md'], { files: [{ path: 'pages/b.md' }, { path: PRICES, contents: priceFile(days(1, 4)) }, { path: CALENDAR, contents: calendarFile(days(9, 2)) }], keep: [], ledger: { posts: {} } }, {
      datasets: [{ path: PRICES, contents: priceFile(days(4)) }, { path: CALENDAR, contents: calendarFile(days(10)) }],
      declared: site.datasets,
    });
    assert.equal(report.stop, true);
    assert.deepEqual(report.datasets.map(({ name, count, total, rows }) => ({ name, count, total, rows })), [
      { name: 'calendar', count: 1, total: 10, rows: ['2026-01-01'] },
      { name: 'share-price', count: 3, total: 4, rows: ['2026-01-01', '2026-01-02', '2026-01-03'] },
    ]);
    assert.equal(report.reason, 'the build would remove 1 of the site’s 2 posts, 1 of the 10 rows of the dataset ‘Financial calendar’ and 3 of the 4 rows of the dataset ‘Share prices’, so it waits until the deletion is confirmed');
  });

  test('a row a person has said yes to removing in another way is no deletion here', () => {
    const five = days(5);
    const keys = five.slice(0, 3).map((date) => rowKey(site.datasets['share-price'], { date, close: 1 }));
    const granted = { rows: { 'share-price': keys } };
    const report = guard({ [PRICES]: priceFile(five) }, { [PRICES]: priceFile(five.slice(3)) }, { granted });
    assert.equal(report.stop, false);
    assert.deepEqual(report.datasets, []);
    assert.deepEqual(report.granted, { posts: [], dated: [], rows: { 'share-price': keys } }, 'it says what of the yes it removed');
    const more = guard({ [PRICES]: priceFile(five) }, { [PRICES]: priceFile(five.slice(4)) }, { granted });
    assert.deepEqual(more.datasets.map(({ count, total }) => ({ count, total })), [{ count: 1, total: 5 }], 'one row more, of five');
    const none = guard({ [PRICES]: priceFile(five) }, { [PRICES]: priceFile(five) }, { granted });
    assert.deepEqual(none.granted, { posts: [], dated: [], rows: {} }, 'a build that removes none of it uses none of it');
  });

  // The service counts a data source's run against what is left once what the yes covers is gone, and
  // the guard against all the site still shows, which is never fewer.
  test('stops on no removal beside a yes that the service would not have asked an Admin about', () => {
    let stops = 0;
    for (let shown = 1; shown <= 9; shown += 1) {
      for (let yes = 0; yes <= shown; yes += 1) {
        for (let more = 0; yes + more <= shown; more += 1) {
          const dates = days(shown);
          const granted = { rows: { 'share-price': dates.slice(0, yes).map((date) => rowKey(site.datasets['share-price'], { date, close: 1 })) } };
          const { stop } = guard({ [PRICES]: priceFile(dates) }, { [PRICES]: priceFile(dates.slice(yes + more)) }, { granted });
          if (!stop) continue;
          stops += 1;
          assert.equal(mostOf(more, shown - yes), true, `${more} removed beside a yes to ${yes}, of ${shown}`);
        }
      }
    }
    assert.ok(stops > 0);
  });

  test('a post a person has said yes to removing in another way, by its key, is no deletion here', () => {
    const present = ['pages/a.md', 'pages/b.md', 'pages/c.md'];
    const result = { files: [], keep: [], ledger: { posts: { a1: { path: null, paths: ['pages/a.md'] }, b1: { path: null, paths: ['pages/b.md'] }, c1: { path: null, paths: ['pages/c.md'] } } } };
    const report = deletion(present, result, { granted: { posts: ['a1', 'b1'] } });
    assert.equal(report.stop, false);
    assert.deepEqual(report.paths, ['pages/c.md']);
    assert.deepEqual(report.granted, { posts: ['a1', 'b1'], dated: [], rows: {} });
    assert.equal(deletion(present, result, { granted: { posts: ['a1'] } }).stop, true, 'two of three left to say yes to');
  });

  test('a post a person has said yes to dating ahead is no deletion here while it waits for its date, and is one where it goes for good', () => {
    const present = ['pages/a.md', 'pages/b.md', 'pages/c.md'];
    const result = (state) => ({ files: [], keep: ['pages/c.md'], posts: [{ file: 'pages/a1.md', state }], ledger: { posts: { a1: { path: null, paths: ['pages/a.md'] }, b1: { path: null, paths: ['pages/b.md'] }, c1: { path: 'pages/c.md', paths: ['pages/c.md'] } } } });
    const granted = { posts: ['b1'], dated: ['a1'] };
    const waits = deletion(present, result('waiting'), { granted });
    assert.deepEqual([waits.stop, waits.paths, waits.granted], [false, [], { posts: ['b1'], dated: ['a1'], rows: {} }]);
    const goes = deletion(present, { ...result('waiting'), posts: [] }, { granted });
    assert.deepEqual([goes.stop, goes.paths, goes.granted], [false, ['pages/a.md'], { posts: ['b1'], dated: [], rows: {} }]);
    assert.equal(deletion(present, { ...result('waiting'), posts: [] }, { granted: { dated: ['a1', 'b1'] } }).stop, true, 'two of three withdrawn that the yes was given to dates for');
  });

  test('stops a build whose dataset\'s source file has gone missing', () => {
    const first = run({ [PRICES]: priceSource(days(3)) }, site);
    const present = first.files.filter(({ path }) => path === PRICES);
    const empty = run({}, site);
    const report = deletion([], empty, { datasets: present, declared: site.datasets });
    assert.equal(report.stop, true);
    assert.deepEqual(report.datasets.map(({ name, count, total }) => ({ name, count, total })), [{ name: 'share-price', count: 3, total: 3 }]);
  });
});
