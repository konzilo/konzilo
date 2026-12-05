// The editor's *Datasets* page (ADR 0077): a dataset at a time, its rows as a table, a row added,
// changed or removed with its state, and a CSV file taken in to replace the rows or add to them by
// key; each save one commit of the dataset's source file by the editor's own credential, checked
// first as the intake checks it, and refused where the file has changed since the page read it.

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { readDataset, sourceRows, sourceText } from '../src/format/datasets.js';
import { AT_ONCE, formOf, importOf, pageOf, rowsFound, rowsWithForm, rowsWithout } from '../src/cms/datasets/rows.js';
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

describe('a row in the page\'s form', () => {
  const dataset = one.datasets['share-price'];
  const { rows } = sourceRows(csv('date,share,close,halted,_status,_date', '2026-11-02,KNZ A,112.5,false,published,', '2026-11-02,KNZ B,98.25,,draft,'), dataset, one.languages);
  const ZONE = 'Europe/Stockholm';
  const keyOf = (date, share) => JSON.stringify([date, share]);

  test('holds each value as its cell writes it, and the state\'s moment in the site\'s time zone', () => {
    const { rows: timed } = sourceRows(csv('at,event,_status,_date', '2027-02-11T07:00:05Z,Report,scheduled,2027-02-10T23:30:00Z'), one.datasets.calendar, one.languages);
    assert.deepEqual(formOf(timed[0], one.datasets.calendar, one.languages, ZONE), { cells: { at: '2027-02-11T08:00:05', event: 'Report' }, status: 'scheduled', date: '2027-02-11T00:30' });
    assert.deepEqual(formOf(null, dataset, one.languages, ZONE), { cells: { date: '', share: '', close: '', halted: '' }, status: 'draft', date: '' });
  });

  test('is added, its moments taken in the site\'s time zone, and the rows kept in key order', () => {
    const form = { cells: { date: '2026-11-01', share: 'KNZ A', close: '110', halted: '' }, status: 'scheduled', date: '2026-11-04T08:30' };
    const made = rowsWithForm(rows, { form, was: null }, dataset, one.languages, ZONE);
    assert.equal(sourceText(dataset, one.languages, made.rows), csv(
      'date,share,close,halted,_status,_date',
      '2026-11-01,KNZ A,110,,scheduled,2026-11-04T07:30:00Z',
      '2026-11-02,KNZ A,112.5,false,published,',
      '2026-11-02,KNZ B,98.25,,draft,',
    ));
  });

  test('is changed in its place, its key with it', () => {
    const form = { ...formOf(rows[1], dataset, one.languages, ZONE), status: 'published' };
    form.cells = { ...form.cells, date: '2026-11-03', close: '99' };
    const made = rowsWithForm(rows, { form, was: keyOf('2026-11-02', 'KNZ B') }, dataset, one.languages, ZONE);
    assert.deepEqual(made.rows.map(({ values, state }) => [values.date, values.share, values.close, state.status]), [['2026-11-02', 'KNZ A', 112.5, 'published'], ['2026-11-03', 'KNZ B', 99, 'published']]);
  });

  test('is refused as the intake refuses it, naming the row and the column', () => {
    const form = { cells: { date: '2026-11-05', share: 'KNZ A', close: '1,5', halted: '' }, status: 'published', date: '' };
    const { problem } = rowsWithForm(rows, { form, was: null }, dataset, one.languages, ZONE);
    assert.deepEqual({ ...problem, column: problem.column.name }, { reason: { name: 'refusal.value-number', values: { value: '1,5' } }, row: '2026-11-05 / KNZ A', column: 'close' });
    const scheduled = rowsWithForm(rows, { form: { ...form, cells: { ...form.cells, close: '1.5' }, status: 'scheduled' }, was: null }, dataset, one.languages, ZONE);
    assert.equal(scheduled.problem.reason.name, 'refusal.row-scheduled-date');
    assert.equal(scheduled.problem.column.name, '_date');
  });

  test('is refused where another row has its key', () => {
    const form = { cells: { date: '2026-11-02', share: 'KNZ B', close: '1', halted: '' }, status: 'draft', date: '' };
    const { problem } = rowsWithForm(rows, { form, was: keyOf('2026-11-02', 'KNZ A') }, dataset, one.languages, ZONE);
    assert.deepEqual(problem, { reason: { name: 'datasets.keyTaken', values: {} }, row: '2026-11-02 / KNZ B' });
  });

  test('is removed by its key', () => {
    assert.deepEqual(rowsWithout(rows, keyOf('2026-11-02', 'KNZ A'), dataset).map(({ values }) => values.share), ['KNZ B']);
  });
});

describe('a CSV file taken in', () => {
  const dataset = one.datasets['share-price'];
  const { rows } = sourceRows(csv('date,share,close,halted,_status', '2026-11-02,KNZ A,112.5,false,published', '2026-11-02,KNZ B,98.25,,published'), dataset, one.languages);
  const bytes = (text) => new TextEncoder().encode(text);
  const shown = (made) => made.rows.map(({ values, state }) => `${values.date} ${values.share} ${values.close} ${state.status}`);

  test('replaces the rows, each in the state chosen where the file names none', () => {
    const made = importOf(bytes(`﻿${csv('share;date;close;halted', 'KNZ A;2026-11-03;113;', 'KNZ B;2026-11-03;99.75;')}`.replace(/\n/g, '\r\n')), rows, dataset, one.languages, { mode: 'replace', state: { status: 'published', date: null } });
    assert.deepEqual(shown(made), ['2026-11-03 KNZ A 113 published', '2026-11-03 KNZ B 99.75 published']);
    assert.deepEqual(made.counts, { taken: 2, added: 2, replaced: 0, removed: 2 });
  });

  test('adds to the rows by key, a row whose key is there replacing it, and keeps the states the file names', () => {
    const made = importOf(bytes(csv('date,share,close,halted,_status', '2026-11-02,KNZ B,98.5,,draft', '2026-11-03,KNZ A,113,,draft')), rows, dataset, one.languages, { mode: 'add', state: { status: 'published', date: null } });
    assert.deepEqual(shown(made), ['2026-11-02 KNZ A 112.5 published', '2026-11-02 KNZ B 98.5 draft', '2026-11-03 KNZ A 113 draft']);
    assert.deepEqual(made.counts, { taken: 2, added: 1, replaced: 1, removed: 0 });
  });

  test('is refused before anything is saved where it does not fit, naming the line, the row and the column', () => {
    const made = importOf(bytes(csv('date,share,close,halted', '2026-11-03,KNZ A,113,', '2026-11-04,KNZ A,n/a,')), rows, dataset, one.languages, { mode: 'add', state: { status: 'draft', date: null } });
    assert.deepEqual(made.problems.map(({ reason, line, row, column }) => [reason.name, line, row, column.name]), [['refusal.value-number', 3, '2026-11-04 / KNZ A', 'close']]);
    assert.deepEqual(importOf(bytes(csv('date,share,price,halted', '2026-11-03,KNZ A,113,')), rows, dataset, one.languages, { mode: 'add', state: { status: 'draft', date: null } }).problems.map(({ reason }) => reason.name), ['refusal.dataset-column-undeclared', 'refusal.dataset-column-missing']);
  });

  test('is refused where it is no UTF-8 text, or holds nothing', () => {
    assert.deepEqual(importOf(Uint8Array.from([0x64, 0xff, 0x0a]), rows, dataset, one.languages, { mode: 'add', state: null }).refusal, { name: 'datasets.csvEncoding', values: {} });
    assert.deepEqual(importOf(bytes('\n'), rows, dataset, one.languages, { mode: 'add', state: null }).refusal, { name: 'datasets.csvEmpty', values: {} });
  });
});

describe('the table', () => {
  const dataset = one.datasets['share-price'];
  const many = Array.from({ length: 250 }, (_, index) => `2026-01-01,S${String(index).padStart(3, '0')},${index},,published`);
  const { rows } = sourceRows(csv('date,share,close,halted,_status', ...many), dataset, one.languages);

  test('shows the rows a page at a time, and finds rows by any value', () => {
    assert.deepEqual([pageOf(rows, 0).rows.length, pageOf(rows, 2).rows.length, pageOf(rows, 2).pages, pageOf(rows, 9).page], [AT_ONCE, 50, 3, 2]);
    assert.deepEqual(rowsFound(rows, 's24', dataset, one.languages, 'UTC').map(({ values }) => values.share), Array.from({ length: 10 }, (_, index) => `S24${index}`));
    assert.equal(rowsFound(rows, '  ', dataset, one.languages, 'UTC').length, 250);
  });
});
