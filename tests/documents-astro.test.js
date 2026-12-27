// What a site's templates are given of a document (ADR 0022): documentOf(), a published
// document's address, title, type, size, page count and cover, its cover in the widths and sizes of
// a card, and null for an address that is no published document; and each post a post list hands its presentation, given its
// documents, in the order its type declares its fields of the type `document` and each lists
// them, each with its size as written, an empty list for a post that names none, as a small
// site's static build gives them.

import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { astroConfig, astroEnvironment, nodeSync } from './lib/astro.js';
import { plainImage, sharp } from './lib/images.js';

const core = fileURLToPath(new URL('../', import.meta.url));
const astro = join(core, 'node_modules/astro/bin/astro.mjs');
const integration = join(core, 'src/astro/index.js');

// A site whose reports name a document as their file and others as their annexes, and whose
// listings list the reports.
const site = {
  language: 'en_GB',
  images: { smallestWidth: 300, displayWidth: 1200 },
  types: {
    report: {
      label: 'Report', plural: 'Reports', collection: 'reports', address: '/reports/{slug}/', elements: ['paragraph'],
      fields: {
        date: {},
        file: { label: 'File', type: 'document', control: 'document', most: 1 },
        annexes: { label: 'Annexes', type: 'document', control: 'document' },
      },
    },
    listing: { label: 'Listing', plural: 'Listings', collection: 'listings', address: '/{slug}/', elements: ['paragraph', 'post-list'], fields: {} },
  },
  presentations: { list: { label: 'List', options: {} } },
};

// The widths the default design draws a card in.
const CARD_WIDTHS = [360, 509, 720, 1018, 1440];
const COVER = 'annual-report-2026-cover-a1b2c3d4e5.webp';

// The usage example in the header of src/astro/documents.js, each line as it is written there.
const EXAMPLE = readFileSync(join(core, 'src/astro/documents.js'), 'utf8').split('\n').filter((line) => line.startsWith('//   ')).map((line) => line.slice('//   '.length));

const facts = (title, size, pages, cover, type = 'pdf') => `${JSON.stringify({ title, type, size, pages, hash: 'a'.repeat(64), cover }, null, 2)}\n`;

const report = (title, day, fields) => ['---', `title: ${JSON.stringify(title)}`, `date: 2026-${day}T08:00:00Z`, ...Object.entries(fields).map(([name, value]) => `${name}: ${JSON.stringify(value)}`), '---', '', 'The year in figures.', ''].join('\n');

const files = {
  'astro.config.mjs': astroConfig(integration, { presentations: { list: './src/components/List.astro' } }),
  'src/content.config.mjs': `import { collections as konziloCollections } from ${JSON.stringify(integration)};\n\nexport const collections = konziloCollections();\n`,
  'site-description.json': JSON.stringify(site),
  // The presentation writes what it is given of each post's documents.
  'src/components/List.astro': [
    '---',
    'const { posts } = Astro.props;',
    '---',
    '<pre id="listed" set:html={JSON.stringify(posts.map(({ entry, documents }) => ({ title: entry.data.title, documents })))}></pre>',
    '',
  ].join('\n'),
  'src/pages/[slug].astro': [
    '---',
    "import Body from '@konzilo/core/astro/Body.astro';",
    "import { getCollection, render } from 'astro:content';",
    'export async function getStaticPaths() {',
    "  return (await getCollection('listings')).map((entry) => ({ params: { slug: entry.id }, props: { entry } }));",
    '}',
    'const { entry } = Astro.props;',
    'const { Content } = await render(entry);',
    '---',
    '<html><head><title>{entry.data.title}</title></head><body><main><Body post={entry}><Content /></Body></main></body></html>',
    '',
  ].join('\n'),
  // The report's page asks for its file, an address that is no published document, and one
  // that is no document at all, and draws the file's cover.
  'src/pages/reports/[slug].astro': [
    '---',
    "import { documentOf } from '@konzilo/core/astro/documents';",
    "import { Image } from 'astro:assets';",
    "import { getCollection } from 'astro:content';",
    'export async function getStaticPaths() {',
    "  return (await getCollection('reports')).map((entry) => ({ params: { slug: entry.id }, props: { entry } }));",
    '}',
    'const { entry } = Astro.props;',
    'const file = entry.data.file ? await documentOf(entry.data.file) : null;',
    "const others = [await documentOf('/documents/never-published.pdf'), await documentOf('/media/' + 'x.webp'), await documentOf(undefined), await documentOf('/documents/board.pdf')];",
    'const swedish = entry.data.file ? await documentOf(entry.data.file, \'sv_SE\') : null;',
    '---',
    '<html><head><title>{entry.data.title}</title></head><body>',
    '<pre id="file" set:html={JSON.stringify(file)}></pre>',
    '<pre id="others" set:html={JSON.stringify(others)}></pre>',
    '<pre id="swedish" set:html={JSON.stringify(swedish?.sizeText ?? null)}></pre>',
    '{file?.cover && <Image class="cover" {...file.cover} />}',
    '</body></html>',
    '',
  ].join('\n'),
  // The usage example of src/astro/documents.js's header, as a template has it.
  'src/pages/example/[slug].astro': [
    '---',
    "import { documentOf, documentsOf, documentSizeText } from '@konzilo/core/astro/documents';",
    "import { Image } from 'astro:assets';",
    "import { getCollection } from 'astro:content';",
    'export async function getStaticPaths() {',
    "  return (await getCollection('reports')).map((entry) => ({ params: { slug: entry.id }, props: { entry } }));",
    '}',
    'const { entry } = Astro.props;',
    ...EXAMPLE.filter((line) => line.startsWith('const ')),
    '---',
    '<html><head><title>{entry.data.title}</title></head><body id="example">',
    ...EXAMPLE.filter((line) => !line.startsWith('const ') && !line.startsWith('import ')),
    '</body></html>',
    '',
  ].join('\n'),
  'content/documents/annual-report-2026.json': facts('Annual report 2026', 2418204, 48, { src: `../media/${COVER}`, alt: '' }),
  'content/documents/annual-report-2026-annex.json': facts('Annex: the figures', 48213, null, null),
  'content/documents/board.json': facts('The board', 1200000, null, null, 'png'),
  'content/reports/annual.md': report('Annual report', '03-01', { file: '/documents/annual-report-2026.pdf', annexes: ['/documents/annual-report-2026-annex.pdf', '/documents/board.png'] }),
  'content/reports/quiet.md': report('A quiet year', '02-01', {}),
  'content/listings/reports.md': ['---', 'title: "Reports"', '---', '', '::post-list{type="report" order="title" presentation="list"}', ''].join('\n'),
};

describe('a document, as a site\'s templates are given it', () => {
  let repository;
  let built;
  const page = (path) => {
    const file = join(repository, 'dist', path, 'index.html');
    return existsSync(file) ? readFileSync(file, 'utf8') : '';
  };
  const json = (html, id) => JSON.parse(new RegExp(`<pre id="${id}"[^>]*>(.*?)</pre>`, 's').exec(html)[1].replaceAll('&quot;', '"').replaceAll('&amp;', '&'));

  before(async () => {
    repository = mkdtempSync(join(tmpdir(), `konzilo-documents-${process.pid}-`));
    mkdirSync(join(repository, 'node_modules/@konzilo'), { recursive: true });
    for (const name of readdirSync(join(core, 'node_modules'))) {
      if (name !== '@konzilo' && !name.startsWith('.')) symlinkSync(join(core, 'node_modules', name), join(repository, 'node_modules', name));
    }
    symlinkSync(core, join(repository, 'node_modules/@konzilo/core'));
    for (const [path, contents] of Object.entries(files)) {
      mkdirSync(dirname(join(repository, path)), { recursive: true });
      writeFileSync(join(repository, path), contents);
    }
    mkdirSync(join(repository, 'content/media'));
    writeFileSync(join(repository, 'content/media', COVER), await plainImage(sharp, { width: 1240, height: 1754, format: 'webp' }));
    built = nodeSync([astro, 'build'], { cwd: repository, encoding: 'utf8', env: astroEnvironment });
  });

  after(() => {
    rmSync(repository, { recursive: true, force: true });
  });

  test('builds', () => {
    assert.equal(built.status, 0, built.stderr + built.stdout);
  });

  test('gives documentOf() a published document\'s address, title, type, size, page count and cover, the cover in a card\'s widths and sizes', () => {
    const { cover, ...rest } = json(page('reports/annual'), 'file');
    assert.deepEqual(rest, { address: '/documents/annual-report-2026.pdf', title: 'Annual report 2026', type: 'PDF', size: 2418204, sizeText: '2.4\u00a0MB', pages: 48 });
    assert.equal(json(page('reports/annual'), 'swedish'), '2,4\u00a0MB', 'in the language asked for, as a locale too');
    assert.equal(cover.alt, '');
    assert.deepEqual([cover.src.width, cover.src.height], [1240, 1754]);
    assert.deepEqual(cover.widths, CARD_WIDTHS);
    assert.match(cover.sizes, /^\(min-width: 89\.9983rem\) 35\.9375rem, /);
    const image = /<img[^>]*class="cover"[^>]*>/.exec(page('reports/annual'))?.[0] ?? '';
    assert.match(image, /srcset="[^"]*360w[^"]*720w[^"]*1240w"/);
    // An empty alt text, which Astro writes as the bare attribute.
    assert.match(image, / alt(?:="")?[ >]/);
  });

  test('builds the usage example its module\'s header gives', () => {
    const example = page('example/annual');
    assert.match(example, /<a href="\/documents\/annual-report-2026\.pdf">Annual report 2026<\/a> <span>PDF, 2\.4\u00a0MB<\/span>/);
    assert.match(example, /<li><a href="\/documents\/board\.png">The board<\/a> PNG, 1\.2\u00a0MB<\/li>/);
    assert.match(example, /<span>2,4\u00a0MB<\/span>/);
  });

  test('gives documentOf() null for an address that is no published document', () => {
    assert.deepEqual(json(page('reports/annual'), 'others'), [null, null, null, null], 'an address of another type than the document\'s among them');
    assert.equal(json(page('reports/quiet'), 'file'), null);
  });

  test('hands a presentation each post\'s documents in the order its type declares the fields and each lists them, each with its size as written, and none for a post that names none', () => {
    const listed = json(page('reports'), 'listed');
    assert.deepEqual(listed.map(({ title, documents }) => [title, documents.map(({ address, title: name, type, size, pages, sizeText }) => ({ address, name, type, size, pages, sizeText }))]), [
      ['A quiet year', []],
      ['Annual report', [
        { address: '/documents/annual-report-2026.pdf', name: 'Annual report 2026', type: 'PDF', size: 2418204, pages: 48, sizeText: '2.4\u00a0MB' },
        { address: '/documents/annual-report-2026-annex.pdf', name: 'Annex: the figures', type: 'PDF', size: 48213, pages: null, sizeText: '48\u00a0kB' },
        { address: '/documents/board.png', name: 'The board', type: 'PNG', size: 1200000, pages: null, sizeText: '1.2\u00a0MB' },
      ]],
    ]);
    const [cover, none] = [listed[1].documents[0].cover, listed[1].documents[1].cover];
    assert.deepEqual(cover.widths, CARD_WIDTHS);
    assert.equal(none, null);
  });
});
