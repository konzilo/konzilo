// A dataset as a small site's static build gives it (ADR 0060): dataset() in a template, its rows
// typed in the page's language and the moment they last changed, as the usage example in the
// header of src/astro/datasets.js has it; a site's component placed in a body, handed the dataset
// its attribute of the type `dataset` names as the dataset itself, in the page's language; and no
// copy of a dataset's rows of its own in what the build writes, its Markdown alternates and
// llms-full.txt among them, but as a page renders them; and the moment a data source last
// succeeded, as lastSuccess() gives it a template, so that a page says how new its figures are, as
// the usage example in the header of src/astro/sources.js has it (ADR 0079).

import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { astroConfig, astroEnvironment, nodeSync } from './lib/astro.js';
import { settingsFile } from './lib/content.js';

const core = fileURLToPath(new URL('../', import.meta.url));
const astro = join(core, 'node_modules/astro/bin/astro.mjs');
const integration = join(core, 'src/astro/index.js');

// A site in two languages whose pages place a chart, a component of its own that names a
// dataset, and whose report page reads the financial calendar itself.
const site = {
  languages: ['en_GB', 'sv_SE'],
  types: {
    notice: { label: 'Notice', plural: 'Notices', collection: 'notices', address: '/notices/{slug}/', elements: ['paragraph', 'site-chart'] },
  },
  components: {
    'site-chart': { label: 'Chart', form: 'leaf', body: 'none', attributes: { dataset: { type: 'dataset', label: 'Dataset', required: true }, caption: { type: 'string', label: 'Caption' } } },
  },
  datasets: {
    'share-price': {
      label: { en: 'Share price', sv: 'Aktiekurs' },
      columns: [
        { name: 'date', type: 'date', required: true, label: { en: 'Date', sv: 'Datum' } },
        { name: 'close', type: 'number', required: true, label: { en: 'Closing price', sv: 'Stängningskurs' } },
      ],
      key: 'date',
    },
    calendar: {
      label: { en: 'Financial calendar', sv: 'Finansiell kalender' },
      columns: [
        { name: 'at', type: 'moment', required: true, label: { en: 'Date and time', sv: 'Datum och tid' } },
        { name: 'event', type: 'string', required: true, label: { en: 'Event', sv: 'Händelse' }, translated: true },
      ],
      key: 'at',
    },
    // Declared with a column `margin` since its file was last written, and without `region`, while
    // the editor's file lacks `margin` and the dataset is refused: its last file stays.
    figures: {
      label: 'Key figures',
      columns: [
        { name: 'quarter', type: 'string', required: true, label: 'Quarter' },
        { name: 'sales', type: 'number', required: true, label: 'Sales' },
        { name: 'margin', type: 'number', label: 'Margin' },
      ],
      key: 'quarter',
    },
  },
  sources: {
    exchange: { label: 'Exchange', module: 'sources/exchange.js', types: ['notice'], every: 15, staleAfter: 60 },
  },
};

// When each data source last succeeded, as the builder tells the site's build.
const SUCCESSES = JSON.stringify({ exchange: '2026-12-01T16:30:00.000Z' });

// The usage example in the header of src/astro/datasets.js, each line as it is written there.
const exampleOf = (module) => readFileSync(join(core, module), 'utf8').split('\n').filter((line) => line.startsWith('//   ')).map((line) => line.slice('//   '.length));
const EXAMPLE = exampleOf('src/astro/datasets.js');
// The usage example in the header of src/astro/sources.js, each line as it is written there.
const AS_OF = exampleOf('src/astro/sources.js');

const notice = (title, body) => ['---', `title: ${JSON.stringify(title)}`, '---', '', body, ''].join('\n');

const files = {
  'astro.config.mjs': astroConfig(integration, { directives: { 'site-chart': './src/components/Chart.astro' } }),
  'src/content.config.mjs': `import { collections as konziloCollections } from ${JSON.stringify(integration)};\n\nexport const collections = konziloCollections();\n`,
  'site-description.json': JSON.stringify(site),
  // The chart writes what it is handed, and draws the rows as a table.
  'src/components/Chart.astro': [
    '---',
    'const { dataset, caption } = Astro.props;',
    '---',
    '<figure class="chart"><pre class="handed" set:html={JSON.stringify(dataset)}></pre>',
    '<table><caption>{caption ?? dataset.label}</caption><tbody>{dataset.rows.map((row) => <tr><td>{row.date.toISOString().slice(0, 10)}</td><td>{row.close}</td></tr>)}</tbody></table></figure>',
    '',
  ].join('\n'),
  'src/pages/[...slug].astro': [
    '---',
    "import Body from '@konzilo/core/astro/Body.astro';",
    "import Head from '@konzilo/core/astro/Head.astro';",
    "import { getCollection, render } from 'astro:content';",
    'export async function getStaticPaths() {',
    "  return (await getCollection('notices')).map((entry) => ({ params: { slug: entry.id.startsWith('sv-SE/') ? `sv/notices/${entry.id.slice(6)}` : `en/notices/${entry.id.slice(6)}` }, props: { entry } }));",
    '}',
    'const { entry } = Astro.props;',
    'const { Content } = await render(entry);',
    '---',
    '<html><head><meta charset="utf-8" /><Head entry={entry} title={entry.data.title} /></head><body><main><Body post={entry}><Content /></Body></main></body></html>',
    '',
  ].join('\n'),
  // The report page reads the calendar in Swedish, and a name the site does not declare.
  'src/pages/report.astro': [
    '---',
    "import { dataset } from '@konzilo/core/astro';",
    "const calendar = await dataset('calendar', 'sv-SE');",
    "const figures = await dataset('figures');",
    'let refused = null;',
    "try { await dataset('calendars'); } catch (error) { refused = error.message; }",
    '---',
    '<html><head><title>Report</title></head><body>',
    '<pre id="calendar" set:html={JSON.stringify(calendar)}></pre>',
    '<pre id="refused" set:html={JSON.stringify(refused)}></pre>',
    '<pre id="figures" set:html={JSON.stringify(figures.rows)}></pre>',
    '</body></html>',
    '',
  ].join('\n'),
  // The usage example of src/astro/datasets.js's header, as a template has it.
  'src/pages/example.astro': [
    '---',
    ...EXAMPLE.filter((line) => line.startsWith('import ') || line.startsWith('const ')),
    '---',
    '<html><head><title>Example</title></head><body id="example">',
    ...EXAMPLE.filter((line) => !line.startsWith('import ') && !line.startsWith('const ')),
    '</body></html>',
    '',
  ].join('\n'),
  // The usage example of src/astro/sources.js's header, as a template has it.
  'src/pages/as-of.astro': [
    '---',
    ...AS_OF.filter((line) => line.startsWith('import ') || line.startsWith('const ')),
    '---',
    '<html><head><title>As of</title></head><body id="as-of">',
    ...AS_OF.filter((line) => !line.startsWith('import ') && !line.startsWith('const ')),
    '</body></html>',
    '',
  ].join('\n'),
  'content/datasets/share-price.csv': 'date,close\n2026-11-02,112.5\n2026-11-03,113\n',
  'content/datasets/calendar.csv': 'at,event.en_GB,event.sv_SE\n2027-02-11T07:00:00Z,"Year-end report, 2026","Bokslutskommuniké, 2026"\n',
  'content/datasets/figures.csv': 'quarter,sales,region\n2026-Q1,10,North\n2026-Q2,11,South\n',
  'content/.post-ids.json': `${JSON.stringify({ posts: {}, datasets: { 'share-price': { hash: 'a'.repeat(64), changed: '2026-11-03T18:00:00Z' }, calendar: { hash: 'b'.repeat(64), changed: '2026-11-01T08:00:00Z' } } }, null, 2)}\n`,
  // Each notice has a Markdown alternate, which llms.txt lists and llms-full.txt holds.
  'content/settings/en-GB.json': settingsFile(site, { groups: { ai: { types: { notice: { markdown: true, llms: true, llmsFull: true } } } }, locale: 'en_GB' }),
  'content/settings/sv-SE.json': settingsFile(site, { groups: { ai: { types: { notice: { markdown: true, llms: true, llmsFull: true } } } }, locale: 'sv_SE' }),
  'content/notices/en-GB/prices.md': notice('Prices', 'The closing prices.\n\n::site-chart{dataset="share-price" caption="Closing prices"}'),
  'content/notices/sv-SE/kurser.md': notice('Kurser', 'Stängningskurserna.\n\n::site-chart{dataset="share-price"}'),
};

describe('a dataset, as a site\'s templates and components are given it', () => {
  let repository;
  let built;
  const page = (path) => {
    const file = join(repository, 'dist', path, 'index.html');
    return existsSync(file) ? readFileSync(file, 'utf8') : '';
  };
  const unescaped = (text) => text.replaceAll('&quot;', '"').replaceAll('&#34;', '"').replaceAll('&amp;', '&');
  const json = (html, pattern) => JSON.parse(unescaped(pattern.exec(html)[1]));
  const every = (folder) => readdirSync(folder, { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? every(join(folder, entry.name)) : [join(folder, entry.name)]));

  before(() => {
    repository = mkdtempSync(join(tmpdir(), `konzilo-datasets-${process.pid}-`));
    mkdirSync(join(repository, 'node_modules/@konzilo'), { recursive: true });
    for (const name of readdirSync(join(core, 'node_modules'))) {
      if (name !== '@konzilo' && !name.startsWith('.')) symlinkSync(join(core, 'node_modules', name), join(repository, 'node_modules', name));
    }
    symlinkSync(core, join(repository, 'node_modules/@konzilo/core'));
    for (const [path, contents] of Object.entries(files)) {
      mkdirSync(dirname(join(repository, path)), { recursive: true });
      writeFileSync(join(repository, path), contents);
    }
    built = nodeSync([astro, 'build'], { cwd: repository, encoding: 'utf8', env: { ...astroEnvironment, KONZILO_SOURCE_SUCCESSES: SUCCESSES } });
  });

  after(() => {
    rmSync(repository, { recursive: true, force: true });
  });

  test('builds', () => {
    assert.equal(built.status, 0, built.stderr + built.stdout);
  });

  test('gives dataset() its columns and rows typed in the language asked for, and when they last changed', () => {
    assert.deepEqual(json(page('report'), /<pre id="calendar">(.*?)<\/pre>/s), {
      name: 'calendar',
      label: 'Finansiell kalender',
      columns: [{ name: 'at', type: 'moment', label: 'Datum och tid' }, { name: 'event', type: 'string', label: 'Händelse' }],
      rows: [{ at: '2027-02-11T07:00:00.000Z', event: 'Bokslutskommuniké, 2026' }],
      changed: '2026-11-01T08:00:00.000Z',
    });
    assert.match(json(page('report'), /<pre id="refused">(.*?)<\/pre>/s), /the site declares no dataset ‘calendars’; it declares ‘share-price’, ‘calendar’ and ‘figures’/);
  });

  test('gives the rows of a file kept from an earlier declaration, read by its own header', () => {
    assert.deepEqual(json(page('report'), /<pre id="figures">(.*?)<\/pre>/s), [{ quarter: '2026-Q1', sales: 10, margin: null }, { quarter: '2026-Q2', sales: 11, margin: null }]);
  });

  test('builds the usage example its module\'s header gives', () => {
    const example = page('example');
    assert.match(example, /<caption>Share price<\/caption>/);
    assert.match(example, /<th>Date<\/th><th>Closing price<\/th>/);
    assert.match(example, /<td>112\.5<\/td>/);
  });

  test('prints the moment a data source last succeeded, as the usage example of lastSuccess() writes it', () => {
    assert.match(page('as-of'), /<p>Prices as of <time datetime="2026-12-01T16:30:00\.000Z">17:30<\/time><\/p>/);
  });

  test('hands a component the dataset its attribute names, in the page\'s language, never its name alone', () => {
    const english = json(page('en/notices/prices'), /<pre class="handed"[^>]*>(.*?)<\/pre>/s);
    assert.equal(english.label, 'Share price');
    assert.deepEqual(english.columns.map(({ label }) => label), ['Date', 'Closing price']);
    assert.deepEqual(english.rows, [{ date: '2026-11-02T00:00:00.000Z', close: 112.5 }, { date: '2026-11-03T00:00:00.000Z', close: 113 }]);
    assert.equal(english.changed, '2026-11-03T18:00:00.000Z');
    assert.match(page('en/notices/prices'), /<caption>Closing prices<\/caption>/);
    const swedish = json(page('sv/notices/kurser'), /<pre class="handed"[^>]*>(.*?)<\/pre>/s);
    assert.equal(swedish.label, 'Aktiekurs');
    assert.deepEqual(swedish.columns.map(({ label }) => label), ['Datum', 'Stängningskurs']);
  });

  test('writes no copy of a dataset\'s rows of its own, but as a page renders them', () => {
    const dist = join(repository, 'dist');
    // The page that places the chart has the rows in its Markdown alternate and in llms-full.txt as
    // the page renders them, its table, and no more.
    const alternate = readFileSync(join(dist, 'en/notices/prices.md'), 'utf8');
    assert.match(alternate, /\| 2026-11-02 \| 112\.5 \|/);
    assert.match(readFileSync(join(dist, 'llms-full.txt'), 'utf8'), /\| 2026-11-02 \| 112\.5 \|/);
    const holding = every(dist).filter((file) => /\.(?:html|md|txt|csv|json|xml)$/.test(file) && readFileSync(file, 'utf8').includes('Bokslutskommuniké')).map((file) => file.slice(dist.length + 1));
    assert.deepEqual(holding.filter((file) => !file.startsWith('report/')), [], 'only the page that shows the calendar holds it');
    assert.equal(every(dist).some((file) => file.endsWith('.csv')), false);
  });
});
