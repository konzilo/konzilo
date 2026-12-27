// Datasets: rows of declared columns a site holds as one CSV file (ADR 0025, ADR 0027). The site
// description declares each under `datasets`; the intake reads its source file,
// `datasets/<name>.csv`, checks each row against the declaration, and writes the content file in
// one exact form, or refuses the dataset whole, keeping the file last published.

import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';

import { writeContent } from '../src/intake/content-folder.js';
import { siteDescription } from '../src/site-description.js';
import { run, written } from './lib/intake.js';

const page = { label: 'Page', plural: 'Pages', collection: 'pages', address: '/{slug}/', elements: ['paragraph'] };

// A site in one language with a dataset of every column type and a key of two columns.
const prices = {
  label: { en: 'Share prices', sv: 'Aktiekurser' },
  columns: [
    { name: 'date', type: 'date', required: true, label: 'Date' },
    { name: 'share', type: 'string', required: true, label: 'Share' },
    { name: 'close', type: 'number', required: true, label: 'Closing price' },
    { name: 'volume', type: 'integer', label: 'Volume' },
    { name: 'halted', type: 'boolean', label: 'Halted' },
    { name: 'checked', type: 'moment', label: 'Checked' },
    { name: 'note', type: 'string', label: 'Note', translated: true },
  ],
  key: ['date', 'share'],
};
const site = { language: 'en_GB', types: { notice: page }, datasets: { 'share-price': prices } };

// The same dataset on a site in two languages.
const twoLanguages = { languages: ['en_GB', 'sv_SE'], types: { notice: page }, datasets: { 'share-price': prices } };

const refused = (declared, problem) => assert.throws(() => siteDescription(declared), (error) => error.message.includes(problem) || assert.fail(error.message));
const withDataset = (dataset, name = 'share-price') => ({ ...site, datasets: { [name]: dataset } });
const withColumns = (columns, key = ['date']) => withDataset({ label: 'Prices', columns, key });

describe('the site description\'s datasets', () => {
  test('take a dataset of every column type, a translated column and a key of two columns', () => {
    const checked = siteDescription(site);
    assert.deepEqual(checked.datasets['share-price'], {
      name: 'share-price',
      label: { en: 'Share prices', sv: 'Aktiekurser' },
      columns: [
        { name: 'date', type: 'date', required: true, label: 'Date', translated: false },
        { name: 'share', type: 'string', required: true, label: 'Share', translated: false },
        { name: 'close', type: 'number', required: true, label: 'Closing price', translated: false },
        { name: 'volume', type: 'integer', required: false, label: 'Volume', translated: false },
        { name: 'halted', type: 'boolean', required: false, label: 'Halted', translated: false },
        { name: 'checked', type: 'moment', required: false, label: 'Checked', translated: false },
        { name: 'note', type: 'string', required: false, label: 'Note', translated: true },
      ],
      key: ['date', 'share'],
      source: null,
    });
  });

  test('give a key of one column as a list of it', () => {
    const checked = siteDescription(withColumns([{ name: 'date', type: 'date', required: true, label: 'Date' }], 'date'));
    assert.deepEqual(checked.datasets['share-price'].key, ['date']);
  });

  test('are none where the description declares none', () => {
    assert.deepEqual(siteDescription({ language: 'en_GB', types: { notice: page } }).datasets, {});
  });

  test('refuse a dataset name that is not lower case with hyphens', () => {
    refused(withDataset(prices, 'Share_price'), "datasets.Share_price: a dataset's name must be lowercase letters and digits, with single hyphens inside, starting with a letter");
  });

  test('refuse a dataset that is no object, or holds a key of no dataset\'s', () => {
    refused({ ...site, datasets: { prices: [] } }, 'datasets.prices: must be an object');
    refused(withDataset({ ...prices, rows: [] }), 'datasets.share-price.rows: is not part of the site description');
  });

  test('refuse a dataset without a label', () => {
    refused(withDataset({ ...prices, label: undefined }), 'datasets.share-price.label: must be a non-empty string');
  });

  test('refuse a dataset without columns', () => {
    refused(withDataset({ ...prices, columns: [] }), 'datasets.share-price.columns: must list the dataset\'s columns, at least one, each an object');
  });

  test('refuse a column without a name of a field\'s form, or one named twice', () => {
    refused(withColumns([{ name: 'Date', type: 'date', required: true, label: 'Date' }], 'Date'), "datasets.share-price.columns.1.name: a column's name must be letters, digits and underscores, starting with a lowercase letter");
    refused(withColumns([{ name: 'date', type: 'date', required: true, label: 'Date' }, { name: 'date', type: 'string', label: 'Again' }]), 'datasets.share-price.columns.2.name: the dataset has a column date already');
  });

  test('refuse a column of a type no column has', () => {
    refused(withColumns([{ name: 'date', type: 'date', required: true, label: 'Date' }, { name: 'logo', type: 'image', label: 'Logo' }]), 'datasets.share-price.columns.2.type: "image" is not one of string, number, integer, boolean, date, moment');
  });

  test('refuse a column without a label, or with a key of no column\'s', () => {
    refused(withColumns([{ name: 'date', type: 'date', required: true }]), 'datasets.share-price.columns.1.label: must be a non-empty string');
    refused(withColumns([{ name: 'date', type: 'date', required: true, label: 'Date', control: 'date' }]), 'datasets.share-price.columns.1.control: is not part of the site description');
  });

  test('refuse a required or translated that is not true or false', () => {
    refused(withColumns([{ name: 'date', type: 'date', required: 'yes', label: 'Date' }]), 'datasets.share-price.columns.1.required: must be true or false');
    refused(withColumns([{ name: 'date', type: 'date', required: true, label: 'Date' }, { name: 'note', type: 'string', label: 'Note', translated: 1 }]), 'datasets.share-price.columns.2.translated: must be true or false');
  });

  test('refuse a translated column that is not a text', () => {
    refused(withColumns([{ name: 'date', type: 'date', required: true, label: 'Date' }, { name: 'close', type: 'number', label: 'Close', translated: true }]), 'datasets.share-price.columns.2.translated: only a column of the type string is translated');
  });

  test('refuse a dataset without a key, or with a key of no column, of a column not required, or of a translated one', () => {
    const columns = [
      { name: 'date', type: 'date', required: true, label: 'Date' },
      { name: 'close', type: 'number', label: 'Close' },
      { name: 'note', type: 'string', required: true, label: 'Note', translated: true },
    ];
    refused(withDataset({ label: 'Prices', columns }), 'datasets.share-price.key: must name the column, or list the columns, that make a row unique');
    refused(withColumns(columns, []), 'datasets.share-price.key: must name the column, or list the columns, that make a row unique');
    refused(withColumns(columns, 'day'), 'datasets.share-price.key: day is no column of the dataset');
    refused(withColumns(columns, ['date', 'date']), 'datasets.share-price.key: names the column date twice');
    refused(withColumns(columns, ['date', 'close']), 'datasets.share-price.key: the column close must be required to be part of the key');
    refused(withColumns(columns, ['date', 'note']), 'datasets.share-price.key: the column note is translated, and a key holds one value for every language');
  });

  test('refuse a source the site does not declare, and a dataset written by more than one', () => {
    refused(withDataset({ ...prices, source: 'stock-exchange' }), 'datasets.share-price.source: the site declares no data source stock-exchange');
    refused(withDataset({ ...prices, source: ['stock-exchange', 'editors'] }), 'datasets.share-price.source: must name the one data source that writes the dataset, or be left out for editors to write it');
  });

  test('refuse the folder of the datasets as a collection', () => {
    refused({ ...site, types: { notice: { ...page, collection: 'datasets' } } }, 'types.notice.collection: datasets is the collection of the datasets');
  });
});

// The source file of the site's dataset.
const SOURCE = 'datasets/share-price.csv';

const csv = (...lines) => `${lines.join('\n')}\n`;
const HEADER = 'date,share,close,volume,halted,checked,note';
// A source file whose rows are each published, its header and its rows after them.
const published = (header, ...rows) => csv(`${header},_status`, ...rows.map((row) => `${row},published`));

describe('the intake\'s datasets', () => {
  test('write the content file in the exact form, its rows sorted by key', () => {
    const result = run({
      [SOURCE]: published(
        HEADER,
        '2026-11-04,ABC,12.5,1000,false,2026-11-04T17:30:00Z,',
        '2026-11-03,XYZ,7,,true,,"Halted, then opened"',
        '2026-11-03,ABC,12.25,900,,,Said "low"',
      ),
    }, site);
    assert.deepEqual(result.refusals, []);
    assert.equal(written(result)[SOURCE], csv(
      HEADER,
      '2026-11-03,ABC,12.25,900,,,"Said ""low"""',
      '2026-11-03,XYZ,7,,true,,"Halted, then opened"',
      '2026-11-04,ABC,12.5,1000,false,2026-11-04T17:30:00Z,',
    ));
  });

  test('give the same bytes for the same rows in another order, with other quoting, number forms and line ends', () => {
    const one = run({ [SOURCE]: published(HEADER, '2026-11-03,ABC,12.25,900,true,2026-11-04T17:30:00Z,Low', '2026-11-04,ABC,12.5,1000,false,,') }, site);
    const other = run({
      [SOURCE]: `﻿_status,note,share,date,close,volume,halted,checked\r\npublished,"",ABC,2026-11-04,+12.500,1e3,FALSE,\r\npublished,"Low","ABC","2026-11-03",1225e-2,0900,1,2026-11-04 19:30:00+02:00\r\n`,
    }, site);
    assert.deepEqual(other.refusals, []);
    assert.equal(written(one)[SOURCE].split('\n').length, 4);
    assert.equal(written(other)[SOURCE], written(one)[SOURCE]);
  });

  test('write a number with a point and no exponent or grouping', () => {
    const result = run({ [SOURCE]: published(HEADER, '2026-11-03,A,1e21,,,,', '2026-11-04,A,0.0000001,,,,', '2026-11-05,A,-0,,,,', '2026-11-06,A,.5,,,,') }, site);
    assert.deepEqual(result.refusals, []);
    assert.equal(written(result)[SOURCE], csv(HEADER, '2026-11-03,A,1000000000000000000000,,,,', '2026-11-04,A,0.0000001,,,,', '2026-11-05,A,0,,,,', '2026-11-06,A,0.5,,,,'));
  });

  test('change one line of the content file where one row changes', () => {
    const rows = Array.from({ length: 5 }, (_, i) => `2026-11-0${i + 1},ABC,${10 + i},,,,`);
    const before = written(run({ [SOURCE]: published(HEADER, ...rows) }, site))[SOURCE].split('\n');
    rows[2] = '2026-11-03,ABC,99,,,,';
    const after = written(run({ [SOURCE]: published(HEADER, ...rows) }, site))[SOURCE].split('\n');
    assert.equal(after.length, before.length);
    assert.deepEqual(after.map((line, i) => i).filter((i) => after[i] !== before[i]), [3]);
  });

  test('write a column per language of a translated column on a site in several languages', () => {
    const result = run({ [SOURCE]: published('date,share,close,volume,halted,checked,note.en_GB,note.sv_SE', '2026-11-03,ABC,12,,,,Low,Låg') }, twoLanguages);
    assert.deepEqual(result.refusals, []);
    assert.equal(written(result)[SOURCE], csv('date,share,close,volume,halted,checked,note.en_GB,note.sv_SE', '2026-11-03,ABC,12,,,,Low,Låg'));
  });

  test('write a dataset without a source file as its header alone, and none of a dataset the site does not declare', () => {
    const result = run({ 'datasets/other.csv': csv('a', '1') }, site);
    assert.equal(written(result)[SOURCE], csv(HEADER));
    assert.equal(written(result)['datasets/other.csv'], undefined);
    assert.deepEqual(result.warnings.filter(({ file }) => file?.startsWith('datasets/')).map(({ file, name, values }) => ({ file, name, values })), [{ file: 'datasets/other.csv', name: 'warning.dataset-undeclared', values: { dataset: 'other' } }]);
  });

  test('warn of a file in the datasets\' folder whose name is no dataset\'s name, and publish none of it', () => {
    const result = run({ 'datasets/Share-price.csv': csv('a', '1'), 'datasets/share_price.csv': csv('a', '1') }, site);
    assert.equal(written(result)['datasets/Share-price.csv'], undefined);
    assert.equal(written(result)['datasets/share_price.csv'], undefined);
    assert.deepEqual(result.warnings.filter(({ file }) => file?.startsWith('datasets/')).map(({ file, name, values }) => ({ file, name, values })), [
      { file: 'datasets/Share-price.csv', name: 'warning.dataset-file-name', values: { dataset: 'Share-price' } },
      { file: 'datasets/share_price.csv', name: 'warning.dataset-file-name', values: { dataset: 'share_price' } },
    ]);
  });

  const refusedFor = (source, declared = site) => {
    const result = run({ [SOURCE]: source }, declared);
    assert.equal(written(result)[SOURCE], undefined, 'no new file');
    assert.deepEqual(result.keep, [SOURCE], 'the file last published stays');
    return result.refusals.map(({ dataset, row, column, line, name, values }) => ({ dataset: dataset?.name, row, column: column?.name, line, name, values }));
  };

  test('refuse a value that is not of its column\'s type, naming the dataset, the row, the column and the line', () => {
    assert.deepEqual(refusedFor(csv(HEADER, '2026-11-03,ABC,12,,,,', '2026-11-04,ABC,twelve,1.5,maybe,soon,')), [
      { dataset: 'share-price', row: '2026-11-04 / ABC', column: 'close', line: 3, name: 'refusal.value-number', values: { value: 'twelve' } },
      { dataset: 'share-price', row: '2026-11-04 / ABC', column: 'volume', line: 3, name: 'refusal.value-integer', values: { value: '1.5' } },
      { dataset: 'share-price', row: '2026-11-04 / ABC', column: 'halted', line: 3, name: 'refusal.value-boolean', values: { value: 'maybe' } },
      { dataset: 'share-price', row: '2026-11-04 / ABC', column: 'checked', line: 3, name: 'refusal.value-moment', values: { value: 'soon' } },
    ]);
    assert.deepEqual(refusedFor(csv(HEADER, '2026-02-30,ABC,12,,,,')), [
      { dataset: 'share-price', row: '2026-02-30 / ABC', column: 'date', line: 2, name: 'refusal.value-date', values: { value: '2026-02-30' } },
    ]);
  });

  test('refuse a text with a line break, which would take a row over more than one line', () => {
    assert.deepEqual(refusedFor(csv(HEADER, '2026-11-03,ABC,12,,,,"two', 'lines"')), [
      { dataset: 'share-price', row: '2026-11-03 / ABC', column: 'note', line: 2, name: 'refusal.dataset-line-break', values: {} },
    ]);
  });

  test('refuse a required value that is missing', () => {
    assert.deepEqual(refusedFor(csv(HEADER, '2026-11-03,ABC,,,,,')), [
      { dataset: 'share-price', row: '2026-11-03 / ABC', column: 'close', line: 2, name: 'refusal.dataset-required', values: {} },
    ]);
  });

  test('refuse a required translated column that lacks one of the site\'s languages', () => {
    const declared = { ...twoLanguages, datasets: { 'share-price': { ...prices, columns: prices.columns.map((one) => (one.name === 'note' ? { ...one, required: true } : one)) } } };
    assert.deepEqual(refusedFor(csv('date,share,close,volume,halted,checked,note.en_GB,note.sv_SE', '2026-11-03,ABC,12,,,,Low,'), declared), [
      { dataset: 'share-price', row: '2026-11-03 / ABC', column: 'note', line: 2, name: 'refusal.dataset-translation', values: { language: { language: 'sv-SE' } } },
    ]);
  });

  test('refuse a header that holds a column the declaration has not, lacks one it has, or names one twice', () => {
    assert.deepEqual(refusedFor(csv(`${HEADER},open`, '2026-11-03,ABC,12,,,,,1')), [
      { dataset: 'share-price', row: undefined, column: undefined, line: 1, name: 'refusal.dataset-column-undeclared', values: { column: 'open' } },
    ]);
    assert.deepEqual(refusedFor(csv('date,share,close,volume,halted,checked', '2026-11-03,ABC,12,,,')), [
      { dataset: 'share-price', row: undefined, column: 'note', line: 1, name: 'refusal.dataset-column-missing', values: { column: 'note' } },
    ]);
    assert.deepEqual(refusedFor(csv(`${HEADER},close`, '2026-11-03,ABC,12,,,,,12')), [
      { dataset: 'share-price', row: undefined, column: 'close', line: 1, name: 'refusal.dataset-column-twice', values: { column: 'close' } },
    ]);
  });

  test('refuse a file whose values are separated by semicolons, as a spreadsheet may save CSV, by that reason alone', () => {
    assert.deepEqual(refusedFor(csv('date;share;close;volume;halted;checked;note', '2026-11-03;ABC;12,5;;;;')), [
      { dataset: 'share-price', row: undefined, column: undefined, line: 1, name: 'refusal.dataset-semicolons', values: {} },
    ]);
  });

  test('refuse a row of more or fewer values than the header has', () => {
    assert.deepEqual(refusedFor(csv(HEADER, '2026-11-03,ABC,12')), [
      { dataset: 'share-price', row: '2026-11-03 / ABC', column: undefined, line: 2, name: 'refusal.dataset-row-width', values: { values: 3, columns: 7 } },
    ]);
  });

  test('refuse two rows that hold one key, naming the second and the line of the first', () => {
    assert.deepEqual(refusedFor(csv(HEADER, '2026-11-03,ABC,12,,,,', '2026-11-04,ABC,13,,,,', '2026-11-03,ABC,14,,,,')), [
      { dataset: 'share-price', row: '2026-11-03 / ABC', column: undefined, line: 4, name: 'refusal.dataset-key-twice', values: { line: 2 } },
    ]);
  });

  test('refuse a quoted value that is never closed', () => {
    assert.deepEqual(refusedFor(csv(HEADER, '2026-11-03,ABC,12,,,,"open')), [
      { dataset: 'share-price', row: undefined, column: undefined, line: 2, name: 'refusal.dataset-quote', values: {} },
    ]);
  });

  test('refuse a dataset over the most rows a dataset may hold, naming the limit', () => {
    const rows = Array.from({ length: 100_001 }, (_, i) => `${i},`);
    const declared = withColumns([{ name: 'n', type: 'integer', required: true, label: 'N' }, { name: 'v', type: 'string', label: 'V' }], 'n');
    assert.deepEqual(refusedFor(csv('n,v', ...rows), declared), [
      { dataset: 'share-price', row: undefined, column: undefined, line: undefined, name: 'refusal.dataset-rows', values: { rows: { number: 100_001 }, most: { number: 100_000 } } },
    ]);
  });

  test('refuse a dataset over the most bytes a dataset may hold, naming the limit', () => {
    const rows = Array.from({ length: 2_000 }, (_, i) => `${i},${'x'.repeat(5_000)}`);
    const declared = withColumns([{ name: 'n', type: 'integer', required: true, label: 'N' }, { name: 'v', type: 'string', label: 'V' }], 'n');
    const [refusal] = refusedFor(csv('n,v', ...rows), declared);
    assert.equal(refusal.name, 'refusal.dataset-bytes');
    assert.deepEqual(refusal.values.most, { number: 10_000_000 });
  });

  test('say the refusal in words naming the dataset, the row and the column', () => {
    const result = run({ [SOURCE]: csv(HEADER, '2026-11-04,ABC,twelve,,,,') }, site);
    assert.equal(result.refusals[0].message, "The dataset ‘Share prices’ (share-price), the row 2026-11-04 / ABC, the column Closing price, line 2: the site cannot publish ‘twelve’ as a number");
  });

  test('leave the posts alone when a dataset is refused', () => {
    const result = run({ [SOURCE]: published(HEADER, '2026-11-04,ABC,twelve,,,,'), 'pages/a1.md': '---\ntitle: "Hello"\nstatus: published\n---\n\nHi.\n' }, site);
    assert.ok(written(result)['pages/hello.md']);
  });
});

describe('the content folder\'s datasets', () => {
  test('lose the file of a dataset the site no longer declares, and keep a refused one\'s', () => {
    const content = mkdtempSync(join(tmpdir(), `konzilo-datasets-${process.pid}-`));
    try {
      mkdirSync(join(content, 'datasets'));
      writeFileSync(join(content, 'datasets/gone.csv'), 'a\n');
      writeFileSync(join(content, 'datasets/kept.csv'), 'b\n');
      writeFileSync(join(content, 'datasets/notes.txt'), 'mine\n');
      const { removed } = writeContent(content, { types: {}, taxonomies: {} }, { files: [{ path: SOURCE, contents: csv(HEADER) }], keep: ['datasets/kept.csv'] });
      assert.deepEqual(removed, ['datasets/gone.csv']);
      assert.equal(existsSync(join(content, 'datasets/gone.csv')), false);
      assert.equal(readFileSync(join(content, 'datasets/kept.csv'), 'utf8'), 'b\n');
      assert.equal(readFileSync(join(content, 'datasets/notes.txt'), 'utf8'), 'mine\n');
      assert.equal(readFileSync(join(content, SOURCE), 'utf8'), csv(HEADER));
    } finally {
      rmSync(content, { recursive: true, force: true });
    }
  });
});
