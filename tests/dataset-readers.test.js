// What reads a dataset (ADR 0060, content-format.md, *Datasets*): the moment its rows last changed,
// which the ledger keeps; dataset(), which gives a template its columns and its rows typed in the
// page's language; a site's component's attribute of the type `dataset`, which takes the datasets
// the site declares and which the intake refuses for any other; the editor, which offers them by
// their labels; and search, which gets no dataset's rows but as a page renders them.

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';

import { JSDOM } from 'jsdom';
import { dataset } from '../src/astro/index.js';
import { handsFor, refusalsOf } from '../src/cms/body/check.js';
import { useComponents } from '../src/cms/body/components.js';
import { controlFor } from '../src/cms/body/dialog.js';
import { cmsConfig } from '../src/cms/config.js';
import { reader } from '../src/intake/reader.js';
import { searchDocuments } from '../src/search.js';
import { siteDescription } from '../src/site-description.js';
import { everyElement, NOW, pageFile, pagePath, pageSource, run, written } from './lib/intake.js';

const notice = { label: 'Notice', plural: 'Notices', collection: 'notices', address: '/{slug}/', elements: ['paragraph'] };

const prices = {
  label: { en: 'Share prices', sv: 'Aktiekurser' },
  columns: [
    { name: 'date', type: 'date', required: true, label: { en: 'Date', sv: 'Datum' } },
    { name: 'close', type: 'number', required: true, label: 'Closing price' },
    { name: 'volume', type: 'integer', label: 'Volume' },
    { name: 'halted', type: 'boolean', label: 'Halted' },
    { name: 'checked', type: 'moment', label: 'Checked' },
    { name: 'note', type: 'string', label: 'Note', translated: true },
  ],
  key: 'date',
};
const site = { language: 'en_GB', types: { notice }, datasets: { 'share-price': prices } };

const SOURCE = 'datasets/share-price.csv';
const csv = (...lines) => `${lines.join('\n')}\n`;
const HEADER = 'date,close,volume,halted,checked,note';
const STATED = `${HEADER},_status`;
const LATER = new Date('2026-11-04T09:00:00Z');

describe('the moment a dataset\'s rows last changed', () => {
  test('is the build\'s that first writes them, kept in the ledger by the dataset\'s name', () => {
    const result = run({ [SOURCE]: csv(STATED, '2026-11-03,12.5,,,,,published') }, site);
    const { source, published } = result.ledger.datasets['share-price'];
    assert.deepEqual(result.ledger.datasets, { 'share-price': { source, published, changed: '2026-11-03T12:00:00Z' } });
    assert.match(source, /^[0-9a-f]{64}$/);
    assert.match(published, /^[0-9a-f]{64}$/);
    assert.notEqual(source, published);
  });

  test('stays while the rows stay, whatever the source file\'s form, and moves when a row changes', () => {
    const first = run({ [SOURCE]: csv(STATED, '2026-11-03,12.5,,,,,published') }, site);
    const same = run({ [SOURCE]: csv(STATED, '2026-11-03,"12.50",,,,,published') }, site, { now: LATER, ledger: first.ledger });
    assert.equal(same.ledger.datasets['share-price'].changed, '2026-11-03T12:00:00Z');
    const changed = run({ [SOURCE]: csv(STATED, '2026-11-03,12.75,,,,,published') }, site, { now: LATER, ledger: first.ledger });
    assert.equal(changed.ledger.datasets['share-price'].changed, '2026-11-04T09:00:00Z');
  });

  test('stays while a draft row is added, since the rows published stay, and sits beside the rows seen waiting', () => {
    const first = run({ [SOURCE]: csv(STATED, '2026-11-03,12.5,,,,,published') }, site);
    const drafted = run({ [SOURCE]: csv(STATED, '2026-11-03,12.5,,,,,published', '2026-11-04,13,,,,,draft') }, site, { now: LATER, ledger: first.ledger });
    assert.equal(drafted.ledger.datasets['share-price'].changed, '2026-11-03T12:00:00Z');
    assert.notEqual(drafted.ledger.datasets['share-price'].source, first.ledger.datasets['share-price'].source);
    const scheduled = run({ [SOURCE]: csv(`${STATED},_date`, '2026-11-03,12.5,,,,,published,', '2026-11-05,14,,,,,scheduled,2026-11-05T08:00:00Z') }, site, { now: LATER, ledger: first.ledger });
    const entry = scheduled.ledger.datasets['share-price'];
    assert.deepEqual(Object.keys(entry), ['source', 'published', 'changed', 'awaited']);
    assert.equal(entry.changed, '2026-11-03T12:00:00Z');
    assert.deepEqual(entry.awaited, [{ row: ['2026-11-05'], at: '2026-11-05T08:00:00Z' }]);
  });

  test('stays while the dataset is refused, and leaves with a dataset the site no longer declares', () => {
    const first = run({ [SOURCE]: csv(STATED, '2026-11-03,12.5,,,,,published') }, site);
    const refused = run({ [SOURCE]: csv(STATED, '2026-11-03,twelve,,,,,published') }, site, { now: LATER, ledger: first.ledger });
    assert.deepEqual(refused.ledger.datasets, first.ledger.datasets);
    const gone = run({}, { ...site, datasets: {} }, { now: LATER, ledger: first.ledger });
    assert.equal(gone.ledger.datasets, undefined);
  });

  test('is in the ledger\'s file', () => {
    const result = run({ [SOURCE]: csv(STATED, '2026-11-03,12.5,,,,,published') }, site);
    const ledger = JSON.parse(result.files.find((file) => file.path === '.post-ids.json').contents);
    assert.equal(ledger.datasets['share-price'].changed, NOW.toISOString().replace('.000', ''));
  });
});

// A content folder of its own, with the files given by path.
function folderWith(files) {
  const folder = mkdtempSync(join(tmpdir(), `konzilo-dataset-${process.pid}-`));
  for (const [path, contents] of Object.entries(files)) {
    mkdirSync(join(folder, path, '..'), { recursive: true });
    writeFileSync(join(folder, path), contents);
  }
  return folder;
}

const ledgerWith = (datasets) => `${JSON.stringify({ posts: {}, datasets }, null, 2)}\n`;

describe('dataset(), as a template reads a dataset', () => {
  const checked = siteDescription(site);
  const twoLanguages = siteDescription({ languages: ['en_GB', 'sv_SE'], types: { notice }, datasets: { 'share-price': prices } });

  test('gives its name, its label and its columns\' in the page\'s language, its rows typed in key order, and when they last changed', async () => {
    const folder = folderWith({
      [SOURCE]: csv(HEADER, '2026-11-03,12.25,900,true,2026-11-03T17:30:00Z,"Low, then high"', '2026-11-04,12.5,,false,,'),
      '.post-ids.json': ledgerWith({ 'share-price': { hash: 'a'.repeat(64), changed: '2026-11-04T09:00:00Z' } }),
    });
    try {
      const read = await dataset('share-price', 'sv-SE', { site: checked, folder });
      assert.equal(read.name, 'share-price');
      assert.equal(read.label, 'Aktiekurser');
      assert.deepEqual(read.columns, [
        { name: 'date', type: 'date', label: 'Datum' },
        { name: 'close', type: 'number', label: 'Closing price' },
        { name: 'volume', type: 'integer', label: 'Volume' },
        { name: 'halted', type: 'boolean', label: 'Halted' },
        { name: 'checked', type: 'moment', label: 'Checked' },
        { name: 'note', type: 'string', label: 'Note' },
      ]);
      assert.deepEqual(read.rows, [
        { date: new Date('2026-11-03T00:00:00Z'), close: 12.25, volume: 900, halted: true, checked: new Date('2026-11-03T17:30:00Z'), note: 'Low, then high' },
        { date: new Date('2026-11-04T00:00:00Z'), close: 12.5, volume: null, halted: false, checked: null, note: null },
      ]);
      assert.deepEqual(read.changed, new Date('2026-11-04T09:00:00Z'));
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });

  test('gives a label in British English by default, and in the main language\'s by the page\'s address', async () => {
    const folder = folderWith({ [SOURCE]: csv(HEADER) });
    try {
      assert.equal((await dataset('share-price', undefined, { site: checked, folder })).label, 'Share prices');
      assert.equal((await dataset('share-price', new URL('https://example.com/about/'), { site: checked, folder })).columns[0].label, 'Date');
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });

  test('gives a translated column\'s value in the page\'s language on a site in several', async () => {
    const folder = folderWith({ [SOURCE]: csv('date,close,volume,halted,checked,note.en_GB,note.sv_SE', '2026-11-03,12.25,,,,Low,Lågt', '2026-11-04,12.5,,,,High,') });
    try {
      assert.deepEqual((await dataset('share-price', 'sv_SE', { site: twoLanguages, folder })).rows.map((row) => row.note), ['Lågt', null]);
      assert.deepEqual((await dataset('share-price', 'en-GB', { site: twoLanguages, folder })).rows.map((row) => row.note), ['Low', 'High']);
      assert.deepEqual((await dataset('share-price', undefined, { site: twoLanguages, folder })).rows.map((row) => row.note), ['Low', 'High'], 'the main language\'s by default');
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });

  test('gives a day as a field of the type date gives it, in the site\'s time zone', async () => {
    const behind = siteDescription({ ...site, timeZone: 'America/New_York' });
    const folder = folderWith({ [SOURCE]: csv(HEADER, '2026-11-03,12.25,,,,') });
    try {
      assert.deepEqual((await dataset('share-price', undefined, { site: behind, folder })).rows[0].date, new Date('2026-11-03T12:00:00Z'));
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });

  test('gives no rows, and no moment, for a dataset not yet published', async () => {
    const folder = folderWith({});
    try {
      const read = await dataset('share-price', undefined, { site: checked, folder });
      assert.deepEqual([read.rows, read.changed, read.columns.length], [[], null, 6]);
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });

  test('reads a file kept from an earlier declaration by its own header, while the dataset is refused', async () => {
    // The file was written when the dataset had a column `region` and `volume` was a text; the
    // declaration now has `halted`, `checked` and `note` besides, and `volume` an integer.
    const folder = folderWith({ [SOURCE]: csv('date,close,volume,region', '2026-11-03,12.25,900,North', '2026-11-04,12.5,many,South') });
    try {
      assert.deepEqual((await dataset('share-price', undefined, { site: checked, folder })).rows, [
        { date: new Date('2026-11-03T00:00:00Z'), close: 12.25, volume: 900, halted: null, checked: null, note: null },
        { date: new Date('2026-11-04T00:00:00Z'), close: 12.5, volume: null, halted: null, checked: null, note: null },
      ]);
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });

  test('throws for a file that cannot be read as CSV, naming it', async () => {
    const folder = folderWith({ [SOURCE]: csv(HEADER, '2026-11-03,12.25,,,,"Low') });
    try {
      await assert.rejects(dataset('share-price', undefined, { site: checked, folder }), /the content folder's datasets\/share-price\.csv is not as the intake writes it/);
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });

  test('gives each call rows of its own, and reads the file again once it has changed', async () => {
    const folder = folderWith({ [SOURCE]: csv(HEADER, '2026-11-03,12.25,,,,') });
    try {
      const first = await dataset('share-price', undefined, { site: checked, folder });
      first.rows[0].close = 0;
      first.rows[0].date.setUTCFullYear(1999);
      first.rows.push({});
      const again = await dataset('share-price', undefined, { site: checked, folder });
      assert.deepEqual(again.rows, [{ date: new Date('2026-11-03T00:00:00Z'), close: 12.25, volume: null, halted: null, checked: null, note: null }]);
      writeFileSync(join(folder, SOURCE), csv(HEADER, '2026-11-03,12.25,,,,', '2026-11-04,13.5,,,,'));
      assert.deepEqual((await dataset('share-price', undefined, { site: checked, folder })).rows.map((row) => row.close), [12.25, 13.5]);
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });

  test('throws for a name the site does not declare, naming it and those it declares', async () => {
    await assert.rejects(dataset('share-prices', undefined, { site: checked, folder: tmpdir() }), /the site declares no dataset ‘share-prices’; it declares ‘share-price’/);
  });
});

// A site whose chart, a component of its own, names a dataset, and whose figure names one if it
// likes.
const chart = { label: 'Chart', form: 'leaf', body: 'none', attributes: { dataset: { type: 'dataset', label: 'Dataset', required: true }, caption: { type: 'string', label: 'Caption' } } };
const figure = { label: 'Figure', form: 'container', body: 'blocks', attributes: { source: { type: 'dataset', label: 'Source' } } };
const charted = {
  ...everyElement,
  components: { 'site-chart': chart, 'site-figure': figure },
  types: { page: { ...everyElement.types.page, elements: [...everyElement.types.page.elements, 'site-chart', 'site-figure'] } },
  datasets: { 'share-price': prices, calendar: { label: 'Financial calendar', columns: [{ name: 'at', type: 'moment', required: true, label: 'Date and time' }], key: 'at' } },
};
const placed = (body, declared = charted) => {
  const result = run({ [pagePath]: pageSource(body) }, declared);
  return { refusals: result.refusals.map((one) => one.message), text: written(result)['pages/hello-world.md'] };
};

describe('a component\'s attribute of the type dataset', () => {
  test('is read from the site description as declared', () => {
    assert.deepEqual(siteDescription(charted).components['site-chart'].attributes.dataset, { type: 'dataset', label: 'Dataset', required: true });
  });

  test('takes no values, pattern, default or refusal of its own, since its values are the datasets the site declares', () => {
    for (const key of ['values', 'pattern', 'default', 'refusal']) {
      const given = { type: 'dataset', label: 'Dataset', [key]: key === 'values' ? ['share-price'] : 'share-price' };
      assert.throws(() => siteDescription({ ...charted, components: { 'site-chart': { ...chart, attributes: { dataset: given } } } }), new RegExp(`components\\.site-chart\\.attributes\\.dataset\\.${key}: an attribute of the type dataset takes the datasets the site declares`));
    }
  });

  test('builds a post that places a component naming a dataset the site declares', () => {
    const { refusals, text } = placed('::site-chart{dataset="share-price" caption="Closing prices"}\n\n:::site-figure{source="calendar"}\n\nDates to come.\n\n:::');
    assert.deepEqual(refusals, []);
    assert.equal(text, pageFile('::site-chart{dataset="share-price" caption="Closing prices"}\n\n:::site-figure{source="calendar"}\n\nDates to come.\n\n:::'));
  });

  test('refuses a post whose component names a dataset the site does not declare, naming the post, the component and the datasets it declares', () => {
    const { refusals } = placed('::site-chart{dataset="share-prices"}');
    assert.equal(refusals.length, 1);
    assert.match(refusals[0], /Hello world/);
    assert.match(refusals[0], /block 1 \(site-chart\)/);
    assert.match(refusals[0], /the site declares no dataset ‘share-prices’; it declares ‘share-price’ and ‘calendar’/);
  });

  test('refuses a dataset by none on a site that declares none', () => {
    const { refusals } = placed('::site-chart{dataset="share-price"}', { ...charted, datasets: undefined });
    assert.match(refusals[0], /the site declares no dataset ‘share-price’; it declares none/);
  });
});

describe('the editor', () => {
  const place = { site: 'https://example.com', forgejo: 'https://git.example.com', repository: 'site/source', clientId: 'id' };

  test('offers the datasets the site declares as an attribute\'s values, each by its label in the interface language', () => {
    const english = cmsConfig(siteDescription(charted), place).konzilo.components;
    assert.deepEqual(english['site-chart'].attributes.dataset, { type: 'dataset', label: 'Dataset', required: true, values: ['share-price', 'calendar'], valueLabels: { 'share-price': 'Share prices', calendar: 'Financial calendar' } });
    const swedish = cmsConfig(siteDescription(charted), { ...place, language: 'sv' }).konzilo.components;
    assert.deepEqual(swedish['site-figure'].attributes.source.valueLabels, { 'share-price': 'Aktiekurser', calendar: 'Financial calendar' });
    assert.deepEqual(english['site-chart'].attributes.caption, { type: 'string', label: 'Caption' }, 'another attribute as declared');
  });

  test('shows the datasets in the attribute\'s menu by their labels, a required one with none chosen yet', () => {
    const window = new JSDOM('<body></body>').window;
    const before = globalThis.document;
    globalThis.document = window.document;
    try {
      const setting = cmsConfig(siteDescription(charted), place).konzilo.components['site-chart'].attributes.dataset;
      const changes = [];
      const control = controlFor(window.document.body, 'dataset', setting, (name, value) => changes.push([name, value]));
      control.show(undefined);
      const options = [...window.document.querySelectorAll('option')].map((option) => [option.value, option.textContent, option.disabled]);
      assert.deepEqual(options.map(([value, text]) => [value, text]), [['', 'Choose…'], ['share-price', 'Share prices'], ['calendar', 'Financial calendar']]);
      assert.equal(options[0][2], true);
      const select = window.document.querySelector('select');
      select.value = 'calendar';
      select.dispatchEvent(new window.Event('change'));
      assert.deepEqual(changes, [['dataset', 'calendar']]);
    } finally {
      globalThis.document = before;
    }
  });

  test('refuses at once a dataset the site does not declare, and takes one it does', () => {
    const { elements } = siteDescription(charted).types.page;
    useComponents(cmsConfig(siteDescription(charted), place).konzilo.components);
    try {
      assert.deepEqual(refusalsOf('::site-chart{dataset="calendar"}', handsFor(reader, { elements })), []);
      const refusals = refusalsOf('::site-chart{dataset="prices"}', handsFor(reader, { elements }));
      assert.equal(refusals.length, 1);
      assert.equal(refusals[0].reason.name, 'refusal.dataset-name');
    } finally {
      useComponents({});
    }
  });
});

describe('search', () => {
  test('gets no dataset\'s rows from a post that places a component naming it, since its content file holds the name alone', () => {
    const searched = { ...charted, search: { address: '/search/' } };
    const content = folderWith({
      [SOURCE]: csv(HEADER, '2026-11-03,98765.25,,,,'),
      'pages/prices.md': '---\ntitle: "Prices"\n---\n\nThe closing prices.\n\n::site-chart{dataset="share-price"}\n',
    });
    try {
      const { documents } = searchDocuments({ site: searched, content });
      assert.equal(documents.length, 1);
      assert.equal(documents[0].body, 'The closing prices.');
      assert.ok(!JSON.stringify(documents).includes('98765'));
    } finally {
      rmSync(content, { recursive: true, force: true });
    }
  });
});
