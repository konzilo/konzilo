// The editor's *Datasets* page (ADR 0077): a dataset at a time, its rows as a table, a row added,
// changed or removed with its state, and a CSV file taken in to replace the rows or add to them by
// key; each save one commit of the dataset's source file by the editor's own credential, checked
// first as the intake checks it, and refused where the file has changed since the page read it.

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { readDataset, sourceRows, sourceText } from '../src/format/datasets.js';
import { siteDescription } from '../src/site-description.js';

const page = { label: 'Page', plural: 'Pages', collection: 'pages', address: '/{slug}/', elements: ['paragraph'] };
const prices = {
  label: 'Share prices',
  columns: [
    { name: 'date', type: 'date', required: true, label: 'Date' },
    { name: 'share', type: 'string', required: true, label: 'Share' },
    { name: 'close', type: 'number', required: true, label: 'Closing price' },
    { name: 'halted', type: 'boolean', label: 'Halted' },
  ],
  key: ['date', 'share'],
};
const calendar = {
  label: 'Calendar',
  columns: [
    { name: 'at', type: 'moment', required: true, label: 'Date and time' },
    { name: 'event', type: 'string', required: true, label: 'Event', translated: true },
  ],
  key: 'at',
};
const one = siteDescription({ language: 'en_GB', types: { notice: page }, datasets: { 'share-price': prices, calendar } });
const two = siteDescription({ languages: ['en_GB', 'sv_SE'], types: { notice: page }, datasets: { 'share-price': prices, calendar } });
const csv = (...lines) => `${lines.join('\n')}\n`;

describe('a dataset\'s source file as the editor writes it', () => {
  test('is the content file\'s exact form with each row\'s state after the declared columns', () => {
    const text = csv(
      'share,date,close,halted,_date,_status',
      'KNZ B,2026-11-02,"98.250",TRUE,,published',
      'KNZ A,2026-11-03,113,,2026-11-03 08:30+01:00,scheduled',
      'KNZ A,2026-11-02,+112.5,0,,',
    );
    const { rows } = sourceRows(text, one.datasets['share-price'], one.languages);
    assert.equal(sourceText(one.datasets['share-price'], one.languages, rows), csv(
      'date,share,close,halted,_status,_date',
      '2026-11-02,KNZ A,112.5,false,draft,',
      '2026-11-02,KNZ B,98.25,true,published,',
      '2026-11-03,KNZ A,113,,scheduled,2026-11-03T07:30:00Z',
    ));
  });

  test('writes a translated column as a column per language on a site in several', () => {
    const { rows } = sourceRows(csv('at,event.en_GB,event.sv_SE,_status', '2027-02-11T07:00:00Z,"Report, 2026",Rapport,published'), two.datasets.calendar, two.languages);
    assert.equal(sourceText(two.datasets.calendar, two.languages, rows), csv('at,event.en_GB,event.sv_SE,_status,_date', '2027-02-11T07:00:00Z,"Report, 2026",Rapport,published,'));
  });
});

describe('a dataset\'s file read', () => {
  test('by semicolons, as a spreadsheet in Swedish writes one, where it is told to', () => {
    const { rows, problems, header } = readDataset(csv('at;event;_status', '2027-02-11T07:00:00Z;"Report; 2026";published'), one.datasets.calendar, one.languages, { states: true, separator: ';' });
    assert.deepEqual(problems, []);
    assert.deepEqual(header, ['at', 'event', '_status']);
    assert.deepEqual(rows.map(({ values, state }) => [values, state]), [[{ at: '2027-02-11T07:00:00Z', event: 'Report; 2026' }, { status: 'published', date: null }]]);
  });
});
