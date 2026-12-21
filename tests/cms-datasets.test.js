// The editor's *Datasets* page (ADR 0077): a dataset at a time, its rows as a table, a row added,
// changed or removed with its state, and a CSV file taken in to replace the rows or add to them by
// key; each save one commit of the dataset's source file by the editor's own credential, checked
// first as the intake checks it, and refused where the file has changed since the page read it.

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { readDataset, sourceRows, sourceText } from '../src/format/datasets.js';
import { cmsConfig } from '../src/cms/config.js';
import { readDatasetFile, saveDataset } from '../src/cms/datasets/client.js';
import { AT_ONCE, formOf, importOf, pageOf, rowsFound, rowsWithForm, rowsWithout, shownCells } from '../src/cms/datasets/rows.js';
import { interfaceLanguage, useInterfaceLanguage } from '../src/cms/interface-language.js';
import { wordsShown } from '../src/cms/refusals.js';
import { zoneNote } from '../src/cms/time-zone.js';
import { siteDescription } from '../src/site-description.js';
import { pause, rulesForgejo, SIGNED_IN, SOURCE } from './lib/rules-forgejo.js';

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

  test('shows and takes a moment in the browser\'s time zone, where the site\'s is another, and names both under the control', () => {
    const was = process.env.TZ;
    process.env.TZ = 'Europe/London';
    try {
      const { rows: timed } = sourceRows(csv('at,event,_status,_date', '2027-06-11T07:00:05Z,Report,scheduled,2027-06-10T23:30:00Z'), one.datasets.calendar, one.languages);
      assert.deepEqual(formOf(timed[0], one.datasets.calendar, one.languages), { cells: { at: '2027-06-11T08:00:05', event: 'Report' }, status: 'scheduled', date: '2027-06-11T00:30' });
      const form = { cells: { date: '2026-07-01', share: 'KNZ A', close: '110', halted: '' }, status: 'scheduled', date: '2026-07-04T08:30' };
      assert.equal(rowsWithForm(rows, { form, was: null }, dataset, one.languages).row.state.date, '2026-07-04T07:30:00Z');
      useInterfaceLanguage('en');
      assert.equal(zoneNote('Europe/Stockholm'), 'In your browser’s time zone, Europe/London, which is not the site’s, Europe/Stockholm.');
    } finally {
      if (was === undefined) delete process.env.TZ;
      else process.env.TZ = was;
    }
  });

  test('holds each value as its cell writes it, and the state\'s moment in the browser\'s time zone', () => {
    const { rows: timed } = sourceRows(csv('at,event,_status,_date', '2027-02-11T07:00:05Z,Report,scheduled,2027-02-10T23:30:00Z'), one.datasets.calendar, one.languages);
    assert.deepEqual(formOf(timed[0], one.datasets.calendar, one.languages, ZONE), { cells: { at: '2027-02-11T08:00:05', event: 'Report' }, status: 'scheduled', date: '2027-02-11T00:30' });
    assert.deepEqual(formOf(null, dataset, one.languages, ZONE), { cells: { date: '', share: '', close: '', halted: '' }, status: 'draft', date: '' });
  });

  test('is added, its moments taken in the browser\'s time zone, and the rows kept in key order', () => {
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

  test('shows a number with the interface language\'s decimal mark, and takes it or a point, the file keeping a point', () => {
    const was = interfaceLanguage();
    try {
      useInterfaceLanguage('sv');
      assert.equal(formOf(rows[0], dataset, one.languages, ZONE).cells.close, '112,5');
      for (const [typed, written] of [['12,5', '12.5'], ['12.5', '12.5'], [' -0,25 ', '-0.25']]) {
        const form = { cells: { date: '2026-11-05', share: 'KNZ A', close: typed, halted: '' }, status: 'draft', date: '' };
        const made = rowsWithForm(rows, { form, was: null }, dataset, one.languages, ZONE);
        assert.equal(sourceText(dataset, one.languages, made.rows).split('\n')[3], `2026-11-05,KNZ A,${written},,draft,`, typed);
      }
      const refused = rowsWithForm(rows, { form: { cells: { date: '2026-11-05', share: 'KNZ A', close: '1,5,0', halted: '' }, status: 'draft', date: '' }, was: null }, dataset, one.languages, ZONE);
      assert.deepEqual(refused.problem.reason, { name: 'refusal.value-number', values: { value: '1,5,0' } }, 'naming the value as typed');
      useInterfaceLanguage('en');
      assert.equal(formOf(rows[0], dataset, one.languages, ZONE).cells.close, '112.5');
      const comma = rowsWithForm(rows, { form: { cells: { date: '2026-11-05', share: 'KNZ A', close: '12,5', halted: '' }, status: 'draft', date: '' }, was: null }, dataset, one.languages, ZONE);
      assert.equal(comma.problem.reason.name, 'refusal.value-number', 'in English a comma is no decimal mark');
    } finally {
      useInterfaceLanguage(was);
    }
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
    assert.deepEqual(made.counts, { taken: 2, added: 2, replaced: 0, removed: 2, restated: 0 });
  });

  test('gives the chosen state to new rows alone, a row it replaces keeping its own, whether it adds or replaces', () => {
    const added = importOf(bytes(csv('date,share,close,halted', '2026-11-02,KNZ B,98.5,', '2026-11-03,KNZ C,7,')), rows, dataset, one.languages, { mode: 'add', state: { status: 'draft', date: null } });
    assert.deepEqual(shown(added), ['2026-11-02 KNZ A 112.5 published', '2026-11-02 KNZ B 98.5 published', '2026-11-03 KNZ C 7 draft']);
    assert.deepEqual(added.counts, { taken: 2, added: 1, replaced: 1, removed: 0, restated: 0 });
    const replaced = importOf(bytes(csv('date,share,close,halted', '2026-11-02,KNZ A,112.75,', '2026-11-03,KNZ A,113,')), rows, dataset, one.languages, { mode: 'replace', state: { status: 'draft', date: null } });
    assert.deepEqual(shown(replaced), ['2026-11-02 KNZ A 112.75 published', '2026-11-03 KNZ A 113 draft']);
    assert.deepEqual(replaced.counts, { taken: 2, added: 2, replaced: 0, removed: 2, restated: 0 });
  });

  test('adds to the rows by key, a row whose key is there replacing it, and keeps the states the file names', () => {
    const made = importOf(bytes(csv('date,share,close,halted,_status', '2026-11-02,KNZ B,98.5,,draft', '2026-11-03,KNZ A,113,,draft')), rows, dataset, one.languages, { mode: 'add', state: { status: 'published', date: null } });
    assert.deepEqual(shown(made), ['2026-11-02 KNZ A 112.5 published', '2026-11-02 KNZ B 98.5 draft', '2026-11-03 KNZ A 113 draft']);
    assert.deepEqual(made.counts, { taken: 2, added: 1, replaced: 1, removed: 0, restated: 1 }, 'the row it replaces changes its state, from published to a draft');
  });

  test('is refused before anything is saved where it does not fit, naming the line, the row and the column', () => {
    const made = importOf(bytes(csv('date,share,close,halted', '2026-11-03,KNZ A,113,', '2026-11-04,KNZ A,n/a,')), rows, dataset, one.languages, { mode: 'add', state: { status: 'draft', date: null } });
    assert.deepEqual(made.problems.map(({ reason, line, row, column }) => [reason.name, line, row, column.name]), [['refusal.value-number', 3, '2026-11-04 / KNZ A', 'close']]);
    assert.deepEqual(importOf(bytes(csv('date,share,price,halted', '2026-11-03,KNZ A,113,')), rows, dataset, one.languages, { mode: 'add', state: { status: 'draft', date: null } }).problems.map(({ reason }) => reason.name), ['refusal.dataset-column-undeclared', 'refusal.dataset-column-missing']);
  });

  test('reads a decimal comma in a file split by semicolons, as a Swedish spreadsheet saves one, and only there', () => {
    const made = importOf(bytes(csv('date;share;close;halted', '2026-11-03;KNZ A;113,25;', '2026-11-03;KNZ B;-0,5;')), rows, dataset, one.languages, { mode: 'replace', state: { status: 'draft', date: null } });
    assert.deepEqual(shown(made), ['2026-11-03 KNZ A 113.25 draft', '2026-11-03 KNZ B -0.5 draft']);
    const twice = importOf(bytes(csv('date;share;close;halted', '2026-11-03;KNZ A;1,250,5;')), rows, dataset, one.languages, { mode: 'replace', state: { status: 'draft', date: null } });
    assert.deepEqual(twice.problems.map(({ reason }) => reason), [{ name: 'refusal.value-number', values: { value: '1,250,5' } }]);
    const commas = importOf(bytes(csv('date,share,close,halted', '2026-11-03,KNZ A,113,25,')), rows, dataset, one.languages, { mode: 'replace', state: { status: 'draft', date: null } });
    assert.deepEqual(commas.problems.map(({ reason }) => reason.name), ['refusal.dataset-row-width'], 'in a file split by commas a comma divides values');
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

  test('shows a number as the interface language writes it, grouped and with its decimal mark and minus sign, every digit kept', () => {
    const { rows: figures } = sourceRows(csv('date,share,close,halted,_status', '2026-01-01,A,12345.5,,draft', '2026-01-02,B,-0.000001234567,,draft', '2026-01-03,C,1234567890.25,,draft'), dataset, one.languages);
    const was = interfaceLanguage();
    try {
      useInterfaceLanguage('sv');
      assert.deepEqual(figures.map((row) => shownCells(row, dataset, one.languages, 'UTC')[2]), ['12\u00a0345,5', '\u22120,000001234567', '1\u00a0234\u00a0567\u00a0890,25']);
      assert.deepEqual(rowsFound(figures, '12 345,5', dataset, one.languages, 'UTC').map(({ values }) => values.share), ['A'], 'found as typed, with a plain space');
      assert.deepEqual(rowsFound(figures, '-0,0000012', dataset, one.languages, 'UTC').map(({ values }) => values.share), ['B'], 'and with a hyphen for the minus');
      useInterfaceLanguage('en');
      assert.deepEqual(figures.map((row) => shownCells(row, dataset, one.languages, 'UTC')[2]), ['12,345.5', '-0.000001234567', '1,234,567,890.25']);
    } finally {
      useInterfaceLanguage(was);
    }
  });
});

describe('the dataset\'s source file, through Forgejo with the editor\'s credential', () => {
  const dataset = one.datasets['share-price'];
  const PATH = 'datasets/share-price.csv';
  const TEXT = csv('date,share,close,halted,_status,_date', '2026-11-02,KNZ A,112.5,false,published,');
  const saving = (forgejo, read, rows, more = {}) => saveDataset({ ...SOURCE, ask: forgejo.ask, pause, dataset, languages: one.languages, sha: read.sha, rows, message: 'Add the row', latestSave: async () => ({ account: { name: 'ebba' }, moment: '2026-12-05T10:00:00Z' }), ...more });

  test('is read into its rows, with the version it is at, and as none where there is no file', async () => {
    const read = await readDatasetFile({ ...SOURCE, get: rulesForgejo({ text: TEXT, path: PATH }).ask, dataset, languages: one.languages });
    assert.equal(read.sha, 'sha-1');
    assert.deepEqual(read.rows.map(({ values }) => values.share), ['KNZ A']);
    assert.deepEqual(await readDatasetFile({ ...SOURCE, get: rulesForgejo({ path: PATH }).ask, dataset, languages: one.languages }), { sha: null, rows: [], problems: [] });
    const broken = await readDatasetFile({ ...SOURCE, get: rulesForgejo({ text: csv('date,share,close,halted', '2026-11-02,KNZ A,x,'), path: PATH }).ask, dataset, languages: one.languages });
    assert.deepEqual([broken.sha, broken.rows, broken.problems.map(({ reason }) => reason.name)], ['sha-1', [], ['refusal.value-number']]);
  });

  test('is saved by one commit in the exact form, with the editor\'s credential, over the version the page read', async () => {
    const forgejo = rulesForgejo({ text: TEXT, path: PATH });
    const read = await readDatasetFile({ ...SOURCE, get: forgejo.ask, dataset, languages: one.languages });
    const made = rowsWithForm(read.rows, { form: { cells: { date: '2026-11-03', share: 'KNZ A', close: '113', halted: '' }, status: 'published', date: '' }, was: null }, dataset, one.languages, 'UTC');
    assert.deepEqual(await saving(forgejo, read, made.rows), { saved: true });
    assert.equal(forgejo.commits.length, 1);
    const [commit] = forgejo.commits;
    assert.equal(commit.message, 'Add the row');
    assert.deepEqual(commit.files.map(({ operation, path, sha }) => [operation, path, sha]), [['update', PATH, 'sha-1']]);
    assert.equal(forgejo.file().text, csv('date,share,close,halted,_status,_date', '2026-11-02,KNZ A,112.5,false,published,', '2026-11-03,KNZ A,113,,published,'));
    assert.ok(forgejo.asked.every(({ authorization }) => authorization === SIGNED_IN));
  });

  test('makes the file where there is none', async () => {
    const forgejo = rulesForgejo({ path: PATH });
    const read = await readDatasetFile({ ...SOURCE, get: forgejo.ask, dataset, languages: one.languages });
    const made = rowsWithForm(read.rows, { form: { cells: { date: '2026-11-03', share: 'KNZ A', close: '113', halted: '' }, status: 'draft', date: '' }, was: null }, dataset, one.languages, 'UTC');
    assert.deepEqual(await saving(forgejo, read, made.rows), { saved: true });
    assert.deepEqual(forgejo.commits[0].files.map(({ operation, sha }) => [operation, sha]), [['create', undefined]]);
  });

  test('is refused where the file was saved since the page read it, naming who saved it and when', async () => {
    const forgejo = rulesForgejo({ text: TEXT, path: PATH, between: () => ({ text: `${TEXT}2026-11-04,KNZ A,1,,draft,\n` }) });
    const read = await readDatasetFile({ ...SOURCE, get: forgejo.ask, dataset, languages: one.languages });
    const answer = await saving(forgejo, read, read.rows);
    assert.deepEqual(answer, { refusal: { name: 'datasets.refusedLater', values: { account: 'ebba', moment: { moment: '2026-12-05T10:00:00.000Z' } } } });
    assert.equal(forgejo.commits.length, 0);
  });

  test('is made again where Forgejo turned it away, and done where it went in all the same', async () => {
    const turned = rulesForgejo({ text: TEXT, path: PATH, answers: [409, 201] });
    const read = await readDatasetFile({ ...SOURCE, get: turned.ask, dataset, languages: one.languages });
    assert.deepEqual(await saving(turned, read, []), { saved: true });
    assert.equal(turned.commits.length, 1);
    const inAnyway = rulesForgejo({ text: TEXT, path: PATH, answers: ['in'] });
    const again = await readDatasetFile({ ...SOURCE, get: inAnyway.ask, dataset, languages: one.languages });
    assert.deepEqual(await saving(inAnyway, again, []), { saved: true });
    assert.equal(inAnyway.commits.length, 1);
  });
});

// A dataset holds at most 100,000 rows and 10,000,000 bytes, and Forgejo's contents API gives a file
// of more than 10,485,760 bytes as empty, with its size.
describe('a dataset larger than one may be', () => {
  const dataset = one.datasets['share-price'];
  const PATH = 'datasets/share-price.csv';
  const HEAD = 'date,share,close,halted,_status,_date';
  const wide = (count, bytes) => csv(HEAD, ...Array.from({ length: count }, (_, at) => `2026-11-02,${String(at).padStart(2, '0')}${'x'.repeat(bytes - 2)},1,,published,`));
  const long = (count) => csv(HEAD, ...Array.from({ length: count }, (_, at) => `2026-11-02,${String(at).padStart(6, '0')},1,,published,`));
  const at = (text, more = {}) => rulesForgejo({ text, path: PATH, ...more });
  const read = (forgejo) => readDatasetFile({ ...SOURCE, get: forgejo.ask, dataset, languages: one.languages });
  const saved = (forgejo, sha, rows) => saveDataset({ ...SOURCE, ask: forgejo.ask, pause, dataset, languages: one.languages, sha, rows, message: 'Change the rows', latestSave: async () => null });
  const adding = { form: { cells: { date: '2026-11-03', share: 'New', close: '1', halted: '' }, status: 'draft', date: '' }, was: null };

  test('is read whole where Forgejo gives its file as empty with a size, and never taken for one with no rows', async () => {
    const forgejo = at(wide(12, 1_000_000));
    const given = await read(forgejo);
    assert.deepEqual([given.sha, given.rows.length, given.problems, given.past], ['sha-1', 12, [], { name: 'refusal.dataset-bytes', values: { bytes: { number: 12_000_204 }, most: { number: 10_000_000 } } }]);
    await assert.rejects(read(at(wide(12, 1_000_000), { raw: false })), /Forgejo answered 500/);
    assert.deepEqual((await read(at(''))).rows, [], 'a file that is empty is one with no rows');
  });

  test('is not saved past either limit, whoever asks for it, nothing written, and the refusal says which, how large and what to do', async () => {
    const full = at(long(100_000));
    const { sha, rows } = await read(full);
    const made = rowsWithForm(rows, adding, dataset, one.languages, 'UTC');
    const rowsPast = { name: 'datasets.pastRows', values: { rows: { number: 100_001 }, most: { number: 100_000 } } };
    assert.deepEqual(made.problem.reason, rowsPast);
    assert.deepEqual(importOf(new TextEncoder().encode(csv('date,share,close,halted', '2026-11-03,New,1,')), rows, dataset, one.languages, { mode: 'add', state: null }), { refusal: rowsPast });
    assert.deepEqual(await saved(full, sha, [...rows, { ...rows[0], values: { ...rows[0].values, share: 'New' } }]), { past: rowsPast });
    assert.equal(full.commits.length, 0);

    const heavy = at(wide(9, 1_100_000));
    const held = await read(heavy);
    const more = importOf(new TextEncoder().encode(wide(1, 1_100_000)), held.rows.slice(1), dataset, one.languages, { mode: 'add', state: null });
    assert.equal(more.rows.length, 9, 'one that fits is taken in');
    const past = importOf(new TextEncoder().encode(wide(10, 1_100_000)), held.rows, dataset, one.languages, { mode: 'replace', state: null });
    assert.equal(past.refusal.name, 'datasets.pastBytes');
    assert.deepEqual(past.refusal.values, { bytes: { number: 11_000_174 }, most: { number: 10_000_000 } });
    assert.match(wordsShown(past.refusal), /would take 11,000,174 bytes, and a dataset takes at most 10,000,000; remove other rows to make room, or take in a CSV file that replaces the rows with fewer$/);
    const { rows: ten } = sourceRows(wide(10, 1_100_000), dataset, one.languages, { anySize: true });
    assert.equal((await saved(heavy, held.sha, ten)).past.name, 'datasets.pastBytes');
    assert.equal(heavy.commits.length, 0);
  });

  test('is made smaller, and saved once it fits', async () => {
    const forgejo = at(wide(12, 1_000_000));
    const { sha, rows } = await read(forgejo);
    assert.equal((await saved(forgejo, sha, rows.slice(1))).past.name, 'datasets.pastBytes', 'one row fewer is still too many');
    assert.equal(forgejo.commits.length, 0);
    assert.deepEqual(await saved(forgejo, sha, rows.slice(3)), { saved: true });
    assert.deepEqual(forgejo.commits[0].files.map(({ operation, path, sha: over }) => [operation, path, over]), [['update', PATH, 'sha-1']]);
    const now = await read(forgejo);
    assert.deepEqual([now.rows.length, now.past], [9, undefined]);
  });
});

describe('the editor\'s configuration', () => {
  const place = { forgejo: 'http://localhost:4403', repository: 'lantern/source', clientId: 'the-client', site: 'http://localhost:4401' };
  const declared = {
    languages: ['en_GB', 'sv_SE'],
    interfaceLanguage: 'sv',
    types: { notice: page },
    datasets: {
      'share-price': { ...prices, label: { en: 'Share prices', sv: 'Aktiekurser' }, source: 'exchange' },
      calendar: { ...calendar, columns: [calendar.columns[0], { ...calendar.columns[1], label: { en: 'Event', sv: 'Händelse' } }] },
    },
    sources: { exchange: { label: { en: 'The exchange', sv: 'Börsen' }, module: 'sources/exchange.js', datasets: ['share-price'], every: 60, staleAfter: 120 } },
  };

  test('hands the page each declared dataset in the interface language, the site\'s languages and who writes each', () => {
    const { konzilo } = cmsConfig(siteDescription(declared), place);
    assert.deepEqual(konzilo.datasets.languages, [{ locale: 'en_GB', tag: 'en-GB' }, { locale: 'sv_SE', tag: 'sv-SE' }]);
    assert.deepEqual(konzilo.datasets.declared.map(({ name, label, source }) => [name, label, source]), [['share-price', 'Aktiekurser', { name: 'exchange', label: 'Börsen' }], ['calendar', 'Calendar', null]]);
    assert.deepEqual(konzilo.datasets.declared[1].columns, [
      { name: 'at', type: 'moment', required: true, label: 'Date and time', translated: false },
      { name: 'event', type: 'string', required: true, label: 'Händelse', translated: true },
    ]);
    assert.deepEqual(konzilo.datasets.declared[1].key, ['at']);
  });

  test('hands it nothing on a site that declares no dataset', () => {
    assert.equal(cmsConfig(siteDescription({ language: 'en_GB', types: { notice: page } }), place).konzilo.datasets, undefined);
  });

  test('says that the site declares a data source, which the Sources page shows, and nothing where it declares none', () => {
    assert.equal(cmsConfig(siteDescription(declared), place).konzilo.sources, true);
    assert.equal(cmsConfig(siteDescription({ language: 'en_GB', types: { notice: page } }), place).konzilo.sources, undefined);
  });
});
