// A row of a dataset editors write has a post's states (ADR 0076, ADR 0069): a draft, published, or
// published at a set moment, written in its source file's `_status` and `_date`. Only the rows on
// the site's way reach the content file, which holds no state; a scheduled row's moment brings a
// build; and the live preview shows each row at its moment, a draft row as it shows a draft post.

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { readDatasets } from '../src/intake/datasets.js';
import { siteDescription } from '../src/site-description.js';
import { NOW, run, written } from './lib/intake.js';

const page = { label: 'Page', plural: 'Pages', collection: 'pages', address: '/{slug}/', elements: ['paragraph'] };
const prices = {
  label: 'Key figures',
  columns: [
    { name: 'quarter', type: 'string', required: true, label: 'Quarter' },
    { name: 'sales', type: 'number', required: true, label: 'Sales' },
  ],
  key: 'quarter',
};
const site = { language: 'en_GB', types: { notice: page }, datasets: { figures: prices } };

const SOURCE = 'datasets/figures.csv';
const csv = (...lines) => `${lines.join('\n')}\n`;

// The moments around the build's, NOW, 2026-11-03T12:00:00Z.
const LATER = '2026-11-05T07:00:00Z';
const EARLIER = '2026-11-01T07:00:00Z';

const contentOf = (result) => written(result)[SOURCE];
const rowWarnings = (result) => result.warnings.filter(({ file }) => file === SOURCE).map(({ row, column, name, values }) => ({ row, column: column?.name, name, values }));

describe('a row of a dataset editors write', () => {
  const states = csv(
    'quarter,sales,_status,_date',
    '2026-Q1,10,published,',
    '2026-Q2,11,draft,',
    `2026-Q3,12,scheduled,${LATER}`,
  );

  test('reaches the content file published, and scheduled once its moment has come, never as a draft', () => {
    assert.equal(contentOf(run({ [SOURCE]: states }, site)), csv('quarter,sales', '2026-Q1,10'));
    const first = run({ [SOURCE]: states }, site);
    const at = run({ [SOURCE]: states }, site, { now: new Date(LATER), ledger: first.ledger });
    assert.deepEqual(at.refusals, []);
    assert.equal(contentOf(at), csv('quarter,sales', '2026-Q1,10', '2026-Q3,12'));
    assert.deepEqual(rowWarnings(at), [], 'a row brought out on time says nothing');
  });
});

describe('a row of a dataset editors write, by its moment', () => {
  test('is published at once with a warning where its moment had passed when the site first read it', () => {
    const result = run({ [SOURCE]: csv('quarter,sales,_status,_date', `2026-Q3,12,scheduled,${EARLIER}`) }, site);
    assert.deepEqual(result.refusals, []);
    assert.equal(contentOf(result), csv('quarter,sales', '2026-Q3,12'));
    assert.deepEqual(rowWarnings(result), [{ row: '2026-Q3', column: '_date', name: 'warning.row-scheduled-passed', values: { moment: { moment: EARLIER } } }]);
    assert.match(result.warnings.find(({ file }) => file === SOURCE).message, /^The dataset ‘Key figures’ \(figures\), the row 2026-Q3, the column _date: the row is scheduled for 1 November 2026 at .+, which had already passed when the site first read it, so it is published at once$/);
  });

  test('waits for a moment ahead when published too, as a post does', () => {
    const result = run({ [SOURCE]: csv('quarter,sales,_status,_date', `2026-Q3,12,published,${LATER}`, `2026-Q1,10,published,${EARLIER}`) }, site);
    assert.equal(contentOf(result), csv('quarter,sales', '2026-Q1,10'));
    assert.deepEqual(rowWarnings(result), []);
  });

  test('brings a build at the earliest moment a row waits for, beside the scheduled posts\'', () => {
    const result = run({
      [SOURCE]: csv('quarter,sales,_status,_date', `2026-Q3,12,scheduled,${LATER}`, '2026-Q4,13,scheduled,2026-11-04T09:00:00Z', '2026-Q2,11,draft,2026-11-03T13:00:00Z'),
      'pages/aaaaaaaaaaaa.md': '---\ntitle: "Later"\nstatus: scheduled\ndate: 2026-11-06T00:00:00Z\n---\n\nHi.\n',
    }, site);
    assert.equal(result.next, '2026-11-04T09:00:00Z', 'a draft row asks for no build');
    assert.deepEqual(result.datasets, [{ file: SOURCE, name: 'figures', label: 'Key figures', state: 'live', waiting: [{ at: '2026-11-04T09:00:00Z', rows: 1 }, { at: LATER, rows: 1 }] }]);
  });

  test('is remembered in the ledger while it waits for its moment, by its key', () => {
    const result = run({ [SOURCE]: csv('quarter,sales,_status,_date', `2026-Q3,12,scheduled,${LATER}`) }, site);
    assert.deepEqual(result.ledger.datasets.figures.awaited, [{ row: ['2026-Q3'], at: LATER }]);
    assert.match(result.ledger.datasets.figures.source, /^[0-9a-f]{64}$/);
    const moved = run({ [SOURCE]: csv('quarter,sales,_status,_date', `2026-Q3,12,scheduled,${EARLIER}`) }, site, { now: new Date(LATER), ledger: result.ledger });
    assert.equal(rowWarnings(moved).length, 1, 'a row moved to a moment passed was not seen waiting for it');
  });

  test('leaves the ledger once its moment has come and it is published, and says nothing at a later build', () => {
    const first = run({ [SOURCE]: csv('quarter,sales,_status,_date', `2026-Q3,12,scheduled,${LATER}`) }, site);
    const at = run({ [SOURCE]: csv('quarter,sales,_status,_date', `2026-Q3,12,scheduled,${LATER}`) }, site, { now: new Date(LATER), ledger: first.ledger });
    assert.equal(contentOf(at), csv('quarter,sales', '2026-Q3,12'));
    assert.deepEqual(rowWarnings(at), []);
    assert.equal(at.ledger.datasets.figures.awaited, undefined, 'no row waits any more');
    // A later build, with the content file the build at its moment wrote: the row is on the site
    // already, so it is not first read with its moment passed.
    const added = csv('quarter,sales,_status,_date', `2026-Q3,12,scheduled,${LATER}`, `2026-Q4,13,scheduled,${EARLIER}`);
    const later = run({ [SOURCE]: added }, site, { now: new Date('2026-11-06T00:00:00Z'), ledger: at.ledger, datasetFiles: [{ path: SOURCE, contents: contentOf(at) }] });
    assert.equal(contentOf(later), csv('quarter,sales', '2026-Q3,12', '2026-Q4,13'));
    assert.deepEqual(rowWarnings(later).map(({ row }) => row), ['2026-Q4'], 'only the row first read now');
  });

  test('a draft row a live preview shows is out from its moment, or from now where it has none', () => {
    const source = csv('quarter,sales,_status,_date', '2026-Q1,10,draft,', `2026-Q2,11,draft,${LATER}`);
    const before = run({ [SOURCE]: source }, site, { preview: [SOURCE] });
    assert.equal(contentOf(before), csv('quarter,sales', '2026-Q1,10'));
    assert.equal(before.next, LATER);
    const after = run({ [SOURCE]: source }, site, { preview: [SOURCE], now: new Date(LATER) });
    assert.equal(contentOf(after), csv('quarter,sales', '2026-Q1,10', '2026-Q2,11'));
    assert.deepEqual(rowWarnings(after), []);
  });

  test('a share link\'s build shows no draft row, since it shows its own post alone as a draft', () => {
    const result = run({ [SOURCE]: csv('quarter,sales,_status,_date', '2026-Q1,10,draft,', '2026-Q2,11,published,'), 'pages/aaaaaaaaaaaa.md': '---\ntitle: "Shared"\n---\n\nHi.\n' }, site, { share: 'pages/aaaaaaaaaaaa.md' });
    assert.equal(contentOf(result), csv('quarter,sales', '2026-Q2,11'));
  });

  test('a row that names no status is a draft, as a post is, and a file without the columns holds drafts alone', () => {
    assert.equal(contentOf(run({ [SOURCE]: csv('quarter,sales,_status', '2026-Q1,10,') }, site)), csv('quarter,sales'));
    assert.equal(contentOf(run({ [SOURCE]: csv('quarter,sales', '2026-Q1,10') }, site)), csv('quarter,sales'));
  });
});

describe('a source file without the column _status', () => {
  test('is warned of where it has rows, since each is then a draft and none is published', () => {
    const result = run({ [SOURCE]: csv('quarter,sales', '2026-Q1,10', '2026-Q2,11') }, site);
    assert.equal(contentOf(result), csv('quarter,sales'));
    assert.deepEqual(rowWarnings(result), [{ row: undefined, column: undefined, name: 'warning.dataset-no-status', values: {} }]);
    assert.match(result.warnings.find(({ file }) => file === SOURCE).message, /^The dataset ‘Key figures’ \(figures\): the file has no column _status/);
  });

  test('is not warned of where it has no rows, or has the column with drafts alone', () => {
    assert.deepEqual(rowWarnings(run({ [SOURCE]: csv('quarter,sales') }, site)), []);
    assert.deepEqual(rowWarnings(run({ [SOURCE]: csv('quarter,sales,_status', '2026-Q1,10,draft') }, site)), []);
  });

  test('is not warned of in a dataset a data source writes, whose rows have no state', () => {
    const checked = siteDescription(site);
    const sourced = { ...checked, datasets: { figures: { ...checked.datasets.figures, source: 'exchange' } } };
    assert.deepEqual(readDatasets([{ path: SOURCE, contents: csv('quarter,sales', '2026-Q1,10') }], sourced, { now: NOW }).warnings, []);
  });
});

describe('a row\'s state that the site cannot read', () => {
  const refusedFor = (source) => {
    const result = run({ [SOURCE]: source }, site);
    assert.equal(contentOf(result), undefined, 'no new file');
    assert.deepEqual(result.keep, [SOURCE]);
    return result.refusals.map(({ row, column, line, name, values }) => ({ row, column, line, name, values }));
  };

  test('refuses the dataset, naming the row and the column, whatever the row\'s state', () => {
    assert.deepEqual(refusedFor(csv('quarter,sales,_status,_date', '2026-Q1,10,maybe,', '2026-Q2,11,draft,soon', '2026-Q3,12,scheduled,')), [
      { row: '2026-Q1', column: { name: '_status' }, line: 2, name: 'refusal.row-status', values: { status: 'maybe' } },
      { row: '2026-Q2', column: { name: '_date' }, line: 3, name: 'refusal.value-moment', values: { value: 'soon' } },
      { row: '2026-Q3', column: { name: '_date' }, line: 4, name: 'refusal.row-scheduled-date', values: {} },
    ]);
  });

  test('refuses a header that names a state column twice', () => {
    assert.deepEqual(refusedFor(csv('quarter,sales,_status,_status', '2026-Q1,10,draft,draft')), [
      { row: undefined, column: { name: '_status' }, line: 1, name: 'refusal.dataset-column-twice', values: { column: '_status' } },
    ]);
  });
});

describe('a dataset a data source writes', () => {
  // No data source can be declared yet, so the site is given as the checked description holds it.
  const checked = siteDescription(site);
  const sourced = { ...checked, datasets: { figures: { ...checked.datasets.figures, source: 'exchange' } } };

  test('publishes every row at the next build', () => {
    const result = readDatasets([{ path: SOURCE, contents: csv('quarter,sales', '2026-Q1,10', '2026-Q2,11') }], sourced, { now: NOW });
    assert.deepEqual(result.refusals, []);
    assert.deepEqual(result.files, [{ path: SOURCE, contents: csv('quarter,sales', '2026-Q1,10', '2026-Q2,11') }]);
  });

  test('refuses a state in its source file, naming the column', () => {
    const result = readDatasets([{ path: SOURCE, contents: csv('quarter,sales,_status', '2026-Q1,10,published') }], sourced, { now: NOW });
    assert.deepEqual(result.files, []);
    assert.deepEqual(result.keep, [SOURCE]);
    assert.deepEqual(result.refusals.map(({ column, line, name, values }) => ({ column, line, name, values })), [
      { column: { name: '_status' }, line: 1, name: 'refusal.dataset-state-source', values: { column: '_status' } },
    ]);
  });
});

describe('a dataset a Reviewer changed', () => {
  const accepted = csv('quarter,sales,_status', '2026-Q1,10,published');
  const changed = csv('quarter,sales,_status', '2026-Q1,99,published');
  const first = run({ [SOURCE]: accepted }, site);
  const byReviewer = { [SOURCE]: { by: 'rut', admin: false, reviewer: true } };

  test('is refused whole and keeps its last file, as a post a Reviewer changed is', () => {
    const result = run({ [SOURCE]: changed }, site, { ledger: first.ledger, changes: byReviewer });
    assert.equal(contentOf(result), undefined);
    assert.deepEqual(result.keep, [SOURCE]);
    assert.deepEqual(result.refusals.map(({ dataset, file, name, values }) => ({ dataset, file, name, values })), [
      { dataset: { name: 'figures', label: 'Key figures' }, file: SOURCE, name: 'refusal.reviewer', values: { by: 'rut', file: SOURCE } },
    ]);
    assert.deepEqual(result.ledger.datasets, first.ledger.datasets, 'what was last accepted stays');
  });

  test('is refused where a Reviewer took its source file away', () => {
    const result = run({}, site, { ledger: first.ledger, changes: byReviewer });
    assert.deepEqual(result.keep, [SOURCE]);
    assert.equal(result.refusals[0].name, 'refusal.reviewer');
  });

  test('is taken where it is back at what was last accepted, and an Editor\'s change is', () => {
    assert.deepEqual(run({ [SOURCE]: accepted }, site, { ledger: first.ledger, changes: byReviewer }).refusals, []);
    const editor = run({ [SOURCE]: changed }, site, { ledger: first.ledger, changes: { [SOURCE]: { by: 'ebba', admin: false, reviewer: false } } });
    assert.deepEqual(editor.refusals, []);
    assert.equal(contentOf(editor), csv('quarter,sales', '2026-Q1,99'));
  });
});
