// Every refusal and warning the catalogues have words for: each has a case, which names
// what it is about, the post and the block or the field, or the file with the entry or the
// setting in it, and carries its reason by its name and values, which give the words an
// editor can act on in each interface language, and British English for the command line.
// A refusal or a warning the catalogues gain needs its case here.

import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { CATALOGUES } from '../src/catalogues.js';
import { checkBody } from '../src/format/body.js';
import { embedOf } from '../src/format/embeds.js';
import rules from '../src/format/rules.json' with { type: 'json' };
import { carryingWords, messageIn, PARTS, partsIn, placeIn, reasonIn, withoutWords } from '../src/refusals.js';
import { readDatasets } from '../src/intake/datasets.js';
import { reader } from '../src/intake/reader.js';
import { sha256 } from '../src/intake/source.js';
import { siteDescription } from '../src/site-description.js';
import { named as refusalOf, say } from '../src/intake/words.js';
import { namedImages, run, sourcePost } from './lib/intake.js';
import { lastRelease } from './lib/last-release.js';

const site = Object.freeze({
  language: 'en_GB',
  images: { smallestWidth: 400, displayWidth: 1280 },
  search: { address: '/search/' },
  types: {
    story: {
      label: 'Article',
      plural: 'Articles',
      collection: 'articles',
      address: '/{slug}/',
      feed: '/feed/',
      elements: ['paragraph', 'heading', 'list', 'quote', 'code', 'table', 'footnotes', 'embed', 'image', 'gallery', 'post-list', 'form', 'inline-math', 'block-math'],
      fields: {
        date: {},
        excerpt: {},
        categories: { taxonomy: 'category', most: 2 },
        image: {},
        seo: {},
        readingTime: { label: 'Reading time', type: 'integer', control: 'number' },
        tone: { label: 'Tone', type: 'string', control: 'select', options: ['calm', 'loud'] },
      },
    },
    brief: {
      label: 'Brief',
      plural: 'Briefs',
      collection: 'briefs',
      address: '/briefs/{slug}/',
      elements: ['paragraph'],
      fields: { excerpt: { required: true }, image: { required: true }, tags: { taxonomy: 'tag', required: true } },
      structuredDataTypes: ['NewsArticle', 'BlogPosting'],
    },
    page: { label: 'Page', plural: 'Pages', collection: 'pages', hierarchical: true, address: '/pages/{path}/', elements: ['paragraph', 'post-list', 'consent-objection'] },
    guide: { label: 'Guide', plural: 'Guides', collection: 'guides', hierarchical: true, address: '/guides/{path}/', elements: ['paragraph'] },
    note: { label: 'Note', plural: 'Notes', collection: 'notes', elements: ['paragraph'] },
  },
  taxonomies: {
    category: { label: 'Category', plural: 'Categories', collection: 'categories', hierarchical: true, address: '/category/{path}/' },
    tag: { label: 'Tag', plural: 'Tags', collection: 'tags' },
  },
  presentations: {
    list: { label: 'List', options: { date: { label: 'Date', type: 'boolean', control: 'toggle' } } },
    cards: { label: 'Cards', options: { size: { label: 'Size', type: 'string', control: 'select', options: ['small', 'large'] }, heading: { label: 'Heading', type: 'string', control: 'text', required: true } } },
  },
  menus: { main: { label: 'Main menu' } },
  settings: {
    seats: { label: 'Seats', type: 'integer', control: 'number', required: true },
    contactPage: { label: 'Contact page', type: 'post', control: 'post' },
    ratio: { label: 'Ratio', type: 'number', control: 'number' },
    open: { label: 'Open', type: 'boolean', control: 'toggle' },
    opens: { label: 'Opens', type: 'date', control: 'date' },
  },
  forms: {
    contact: { label: 'Contact us', fields: [{ name: 'email', label: 'Email', kind: 'email', required: true }] },
    booking: { label: 'Book a call', button: 'Book', editable: ['button'], fields: [{ name: 'email', label: 'Email', kind: 'email', required: true }] },
  },
});

// A site with the built-in article, whose authors have images.
const withAuthors = Object.freeze({ language: 'en_GB', images: { smallestWidth: 400, displayWidth: 1280 }, types: { article: { collection: 'articles', address: '/{slug}/', elements: ['paragraph'] } } });

const settled = { seats: 40 };
const article = (fields = {}, body = '') => sourcePost({ title: 'An article', slug: 'an-article', status: 'published', ...fields }, body);
const inArticle = (body) => run({ 'articles/aaaaaaaaaaaa.md': article({}, body), 'settings.json': settled }, site);
const withFiles = (files, options) => run({ 'settings.json': settled, ...files }, site, options);
const onePost = (fields, body) => withFiles({ 'articles/aaaaaaaaaaaa.md': article(fields, body) });
const pagePost = (id, fields, body = '') => [`pages/${id}.md`, sourcePost({ title: `Page ${id}`, slug: id, status: 'published', ...fields }, body)];
const table = (inner) => `<table>\n${inner}\n</table>`;

// A body check with a reader that reads otherwise than Sätteri, to reach what it cannot.
function withReader(tree, source = 'x') {
  const hands = { reader: { tree }, rules, embedOf, elements: Object.keys(rules.elements), link: (id) => ({ href: `/${id}/` }), image: (address) => ({ src: address }) };
  const { problems, warnings } = checkBody(source, hands);
  const shaped = (one) => refusalOf({ file: 'pages/x.md', block: { path: one.path, name: one.name }, reason: one.reason });
  return { refusals: problems.map(shaped), warnings: warnings.map(shaped) };
}

const inBlock = (name) => ({ block: name });

// A setting of one of Konzilo's components on a value it does not take, each with a reason of its
// own (konzilo-components.json), and the block that is refused.
const ofSetting = (component, attribute, value) => {
  const element = component === 'list' ? 'list-directive' : component;
  const body = `:::${component}{${attribute}="${value}"}\n\n## One\n\n- Two\n\n:::`;
  return [() => run({ 'notes/aaaaaaaaaaaa.md': sourcePost({ title: 'Settings', status: 'published' }, body) }, { language: 'en_GB', types: { note: { ...note, elements: ['paragraph', 'heading', 'list', element] } } }), inBlock(element)];
};

// A redirect rule of the site's, and a pattern with a target.
const withRule = (rule) => withFiles({ 'redirects.json': { rules: [rule] } });
const withPattern = (pattern) => withRule({ pattern, to: '/x/$1', status: 301 });

// A service an Admin declares, as the site can publish it but for what is changed.
const PROVIDER = Object.freeze({ name: 'P Inc', country: 'IE', privacyPolicy: 'https://p.example.com/privacy' });
const STORED = Object.freeze({ name: 'pixel-id', kind: 'cookie', lifetime: 'P1D', party: 'third' });
const service = (changes = {}) => ({ id: 'pixel', name: 'Pixel', category: 'marketing', provider: PROVIDER, purpose: 'Counts visits.', storage: [STORED], hosts: { images: ['https://pixel.example.com'] }, transfers: [], ...changes });
const declaring = (...services) => withFiles({ 'services.json': { services } });
const hosting = (host, options) => withFiles({ 'services.json': { services: [service({ hosts: { images: [host] } })] } }, options);

// A site whose reports name documents of the document library, an entry of it, and the seam's
// facts of its original (intake-documents.test.js).
const reports = Object.freeze({
  language: 'en_GB',
  types: { report: { label: 'Report', plural: 'Reports', collection: 'reports', address: '/reports/{slug}/', elements: ['paragraph'], fields: { file: { label: 'File', type: 'document', control: 'document', most: 1 } } } },
});
const PDF_BYTES = Buffer.from('%PDF-1.7\n%%EOF\n');
const documentEntry = (more = {}) => ({ title: 'Annual report', slug: 'annual-report', file: '/documents/annual-report.pdf', pages: 1, ...more });
const originalOf = (bytes = PDF_BYTES, size = bytes.length) => (path) => (path === 'documents/annual-report.pdf' ? { hash: 'a'.repeat(64), size, head: () => bytes, contents: () => bytes } : null);
const withDocument = ({ entry = documentEntry(), file = 'd0c000000001', more = {}, documents = originalOf() } = {}) => run({ 'document-library/d0c000000001.json': entry, 'reports/aaaaaaaaaaaa.md': sourcePost({ title: 'A report', slug: 'a-report', status: 'published', file }), ...more }, reports, { documents });

// A site whose events start and may end at a moment, online (ADR 0089).
const events = Object.freeze({
  language: 'en_GB',
  types: {
    event: {
      label: 'Event', plural: 'Events', collection: 'events', address: '/events/{slug}/', elements: ['paragraph'], structuredDataTypes: ['Event'],
      fields: { starts: { label: 'Starts', type: 'moment', control: 'moment' }, ends: { label: 'Ends', type: 'moment', control: 'moment' }, stream: { label: 'Stream', type: 'string', control: 'text' } },
      structuredData: { startDate: 'starts', endDate: 'ends', location: { url: 'stream' } },
    },
  },
});

// A site whose vacancies are job postings, each at an office or remote (ADR 0089).
const vacancies = Object.freeze({
  language: 'en_GB',
  types: {
    vacancy: {
      label: 'Vacancy', plural: 'Vacancies', collection: 'vacancies', address: '/jobs/{slug}/', elements: ['paragraph'], structuredDataTypes: ['JobPosting'],
      fields: { date: {}, office: { label: 'Office', type: 'post', control: 'post', postTypes: ['office'], most: 1 }, remote: { label: 'Remote', type: 'boolean', control: 'toggle' }, countries: { label: 'Countries', type: 'string', control: 'text' } },
      structuredData: { jobLocation: { office: 'office' }, jobLocationType: 'remote', applicantLocationRequirements: 'countries' },
    },
    office: { label: 'Office', plural: 'Offices', collection: 'offices', elements: ['paragraph'], structuredDataTypes: ['LocalBusiness'], fields: { city: { label: 'City', type: 'string', control: 'text' } }, structuredData: { address: { addressLocality: 'city' } } },
  },
});

// A site whose case studies choose industries and speakers by a field of the type `post`
// (intake-post-fields.test.js), in one language or in two, and a run of a study that chooses `value`.
const studies = (languages = { language: 'en_GB' }) => ({
  ...languages,
  types: {
    study: { label: 'Case study', plural: 'Case studies', collection: 'studies', address: '/cases/{slug}/', elements: ['paragraph'], fields: { industry: { label: 'Industry', type: 'post', control: 'post', postTypes: ['industry', 'speaker'], most: 1 } } },
    industry: { label: 'Industry', plural: 'Industries', collection: 'industries', address: '/industries/{slug}/', elements: ['paragraph'] },
    speaker: { label: 'Speaker', plural: 'Speakers', collection: 'speakers', elements: ['paragraph'] },
    note,
  },
});
const published = (title, more = {}) => sourcePost({ title, slug: title.toLowerCase(), status: 'published', ...more });
const choosing = (value, more = {}) => run({ 'studies/cccccccccccc.md': published('Wind', { industry: value }), 'industries/aaaaaaaaaaaa.md': published('Energy'), 'speakers/bbbbbbbbbbbb.md': published('Ada'), 'notes/dddddddddddd.md': published('Memo'), ...more }, studies());
const choosingInTwo = (value, more = {}) => run({ 'studies/en-GB/cccccccccccc.md': published('Wind', { industry: value }), 'studies/sv-SE/cccccccccccc.md': published('Vind', { industry: value }), 'industries/en-GB/aaaaaaaaaaaa.md': published('Energy'), 'speakers/en-GB/bbbbbbbbbbbb.md': published('Ada'), ...more }, studies({ languages: ['en_GB', 'sv_SE'] }));
const ofStudy = (file = 'studies/cccccccccccc.md') => ({ file, field: 'industry' });
// A post list in an industry's body of the studies, by a condition on their field `industry`.
const listing = (where, more = {}) => {
  const described = studies();
  const industries = { ...described.types.industry, elements: ['paragraph', 'post-list'] };
  const notes = { ...described.types.note, elements: ['paragraph', 'post-list'] };
  return run({ 'industries/aaaaaaaaaaaa.md': published('Energy'), 'industries/ffffffffffff.md': sourcePost({ title: 'Retail', slug: 'retail', status: 'published' }, `::post-list{type="study" presentation="list" where="${where}"}`), ...more }, { ...described, types: { ...described.types, industry: industries, note: notes }, presentations: { list: { label: 'List' } } });
};

// By the words' key: what makes them, and what they must name.
// A site with one dataset, in one language or in two, and a run of its file, a row a line after
// its header: on a site in two, the translated column is one per language.
const DATASET = 'datasets/prices.csv';
const pricesDataset = {
  label: 'Prices',
  columns: [
    { name: 'date', type: 'date', required: true, label: 'Date' },
    { name: 'close', type: 'number', required: true, label: 'Close' },
    { name: 'at', type: 'moment', label: 'At' },
    { name: 'note', type: 'string', required: true, label: 'Note', translated: true },
  ],
  key: 'date',
};
const note = { label: 'Note', plural: 'Notes', collection: 'notes', elements: ['paragraph'] };
const withDataset = (...rows) => run({ [DATASET]: `date,close,at,note\n${rows.map((row) => `${row}\n`).join('')}` }, { language: 'en_GB', types: { note }, datasets: { prices: pricesDataset } });
const withDatasetInTwo = (...rows) => run({ [DATASET]: `date,close,at,note.en_GB,note.sv_SE\n${rows.map((row) => `${row}\n`).join('')}` }, { languages: ['en_GB', 'sv_SE'], types: { note }, datasets: { prices: pricesDataset } });
const ofDataset = (more = {}) => ({ file: DATASET, dataset: { name: 'prices', label: 'Prices' }, ...more });
// A run of its file with each row's state, `_status` and `_date`, after its declared columns.
const withStates = (...rows) => run({ [DATASET]: `date,close,at,note,_status,_date\n${rows.map((row) => `${row}\n`).join('')}` }, { language: 'en_GB', types: { note }, datasets: { prices: pricesDataset } });
// The same dataset written by a data source, which no site can declare yet, so it is given as the
// checked description holds it.
const fromSource = (header) => {
  const checked = siteDescription({ language: 'en_GB', types: { note }, datasets: { prices: pricesDataset } });
  return readDatasets([{ path: DATASET, contents: `${header}\n` }], { ...checked, datasets: { prices: { ...checked.datasets.prices, source: 'exchange' } } });
};

// A site whose data source, the stock exchange, writes notes and the prices, and a note it wrote.
const sourced = { language: 'en_GB', types: { note }, datasets: { prices: { ...pricesDataset, source: 'exchange' } }, sources: { exchange: { label: 'Stock exchange', module: 'sources/exchange.js', types: ['note'], datasets: ['prices'], every: 15, staleAfter: 60 } } };
const NOTE = 'notes/aaaaaaaaaaaa.md';
const sourceNote = () => sourcePost({ title: 'A note', status: 'published', source: { name: 'exchange', item: 'note-1', version: 'v' } }, 'Text.');
const pushed = (login) => ({ by: login, admin: false, reviewer: false, feedReader: false });
const unnamed = pushed(null);

// A run in which the checkout says `name`, with its values, of one file: `kind`, refusals or warnings.
const AMISS = 'articles/a file';
const ofCheckout = (kind, name, values) => run({}, site, { amiss: { refusals: [], warnings: [], [kind]: [{ path: AMISS, reason: say(name, values) }] } });

const cases = {
  'document-gone': [() => withDocument({ file: 'd0c00000000f' }), { field: 'file' }],
  'document-entry': [() => withDocument({ entry: documentEntry({ pages: 0 }) }), { field: 'file' }],
  'document-files': [() => run({ 'document-library/d0c000000001.json': documentEntry({ file: { en_GB: '/documents/annual-report.pdf', sv_SE: '/documents/arsredovisning.pdf' } }), 'reports/en-GB/aaaaaaaaaaaa.md': sourcePost({ title: 'A report', slug: 'a-report', status: 'published', file: 'd0c000000001' }) }, { ...reports, language: undefined, languages: ['en_GB', 'sv_SE'] }, { documents: originalOf() }), { field: 'file' }],
  'document-slug': [() => withDocument({ more: { 'document-library/d0c000000002.json': documentEntry({ title: 'Another' }) } }), { field: 'file' }],
  'document-slug-long': [() => withDocument({ entry: documentEntry({ slug: 'a'.repeat(241) }) }), { field: 'file' }],
  'document-original': [() => withDocument({ documents: () => null }), { field: 'file' }],
  'document-large': [() => withDocument({ documents: originalOf(PDF_BYTES, 100_000_001) }), { field: 'file' }],
  'document-kind': [() => withDocument({ documents: originalOf(Buffer.from('PK\x03\x04')) }), { field: 'file' }],
  'document-type': [() => run({ 'document-library/d0c000000001.json': documentEntry(), 'reports/aaaaaaaaaaaa.md': sourcePost({ title: 'A report', slug: 'a-report', status: 'published', file: 'd0c000000001' }) }, reports, { documents: originalOf(Buffer.from('\x89PNG\r\n\x1a\n', 'latin1')), ledger: { posts: {}, documents: { d0c000000001: { address: null, addresses: ['/documents/annual-report.pdf'] } } } }), { field: 'file' }],
  'document-name-type': [() => withDocument({ documents: originalOf(Buffer.from('\x89PNG\r\n\x1a\n', 'latin1')) }), { field: 'file' }],
  'document-plain': [() => withDocument({ documents: () => ({ plain: true }) }), { field: 'file' }],
  'document-pointer': [() => withDocument({ documents: (path) => ({ ...originalOf()(path), head: () => null }) }), { field: 'file' }],
  'documents-most': [() => withDocument({ file: ['d0c000000001', 'd0c000000002'] }), { field: 'file' }],
  'field-post-id': [() => choosing({ id: 'aaaaaaaaaaaa' }), ofStudy()],
  'field-post-most': [() => choosing(['aaaaaaaaaaaa', 'bbbbbbbbbbbb']), ofStudy()],
  'field-post-no-page': [() => choosing('aaaaaaaaaaaa', { 'industries/aaaaaaaaaaaa.md': published('Energy', { status: 'draft' }) }), ofStudy(), 'warning'],
  'field-post-unpublished': [() => choosing('bbbbbbbbbbbb', { 'speakers/bbbbbbbbbbbb.md': published('Ada', { status: 'draft' }) }), ofStudy(), 'warning'],
  'field-post-gone': [() => choosing('eeeeeeeeeeee'), { ...ofStudy(), values: { field: { field: 'Industry' }, id: 'eeeeeeeeeeee' } }, 'warning'],
  'field-post-type': [() => choosing('dddddddddddd'), ofStudy(), 'warning'],
  'field-post-language': [() => choosingInTwo('aaaaaaaaaaaa'), ofStudy('studies/sv-SE/cccccccccccc.md'), 'warning'],
  'field-post-translation': [() => choosingInTwo('bbbbbbbbbbbb'), ofStudy('studies/sv-SE/cccccccccccc.md'), 'warning'],
  'link-document-fragment': [() => withDocument({ file: null, more: { 'reports/aaaaaaaaaaaa.md': sourcePost({ title: 'A report', slug: 'a-report', status: 'published' }, 'See [page 2](konzilo:d0c000000001#page=2).') } }), inBlock('paragraph')],
  'reference-document': [() => run({ 'document-library/d0c000000001.json': documentEntry(), 'menus/main.json': { items: [{ post: 'd0c000000001' }] } }, { ...reports, menus: { main: { label: 'Main menu' } } }, { documents: originalOf() }), { entry: '1' }],
  'element-not-taken': [() => withFiles({ 'guides/aaaaaaaaaaaa.md': sourcePost({ title: 'G', slug: 'g', status: 'published' }, '## A heading') }), inBlock('heading')],
  'inline-element': [() => inArticle('## A heading[^1]\n\n[^1]: Its note.'), inBlock('heading')],
  'soft-break': [() => inArticle('One line\nand the next'), inBlock('paragraph')],
  'raw-html': [() => inArticle('<div>Raw</div>'), inBlock('paragraph')],
  'raw-unclosed': [() => inArticle('Some <strong>bold'), inBlock('paragraph')],
  construct: [() => withReader(() => ({ children: [{ type: 'descriptionList', position: { start: { line: 1 } } }] })), inBlock('descriptionList')],
  'constructs.thematicBreak': [() => inArticle('Before\n\n***\n\nAfter'), inBlock('thematicBreak')],
  'constructs.linkReference': [() => inArticle('A [link][the-one].\n\n[the-one]: /x/'), inBlock('paragraph')],
  'constructs.imageReference': [() => inArticle('An ![image][the-one]\n\n[the-one]: /x/'), inBlock('paragraph')],
  'constructs.definition': [() => inArticle('[unused]: /x/'), inBlock('definition')],
  'heading-level': [() => inArticle('# A title'), inBlock('heading')],
  'heading-empty': [() => inArticle('## <a id="x"></a>'), inBlock('heading')],
  'anchor-form': [() => inArticle('## <a id="Not Good"></a>A heading'), inBlock('heading')],
  'anchor-place': [() => inArticle('Text <a id="x"></a> beside an anchor'), inBlock('paragraph')],
  'anchor-twice': [() => inArticle('## <a id="x"></a>One\n\n## <a id="x"></a>Two'), inBlock('heading')],
  'anchor-taken': [() => inArticle('## <a id="footnote-label"></a>One'), inBlock('heading')],
  'list-start': [() => inArticle('3. Starts at three'), inBlock('list')],
  'list-loose': [() => inArticle('- One\n\n- Two'), inBlock('list')],
  'list-item-empty': [() => inArticle('-\n- Two'), inBlock('list')],
  'list-item-blocks': [() => inArticle('- One\n\n  ```\n  code\n  ```'), inBlock('list')],
  'quote-empty': [() => inArticle('>'), inBlock('quote')],
  'quote-block': [() => inArticle('> ```\n> code\n> ```'), inBlock('quote')],
  'citation-place': [() => inArticle('> <cite>Someone</cite>\n>\n> And words after'), inBlock('quote')],
  'code-empty': [() => inArticle('```\n\n```'), inBlock('code')],
  'math-empty': [() => inArticle('$$\n\n$$'), inBlock('block-math')],
  'math-block-place': [() => inArticle('Text and $$x^2$$ beside it'), inBlock('paragraph')],
  'math-unreadable': [() => inArticle('A formula, $\\foo + 1$, here'), inBlock('paragraph')],
  'math-deep': [() => inArticle(`A formula, $${'\\sqrt{'.repeat(200)}x${'}'.repeat(200)}$, here`), inBlock('paragraph')],
  'math-unfinished': [() => inArticle('A formula, $\\frac{1}{$, here'), inBlock('paragraph')],
  'code-language': [() => inArticle('```js\nlet x;\n```'), inBlock('code'), 'warning'],
  'table-columns': [() => inArticle(table('<thead>\n<tr><th colspan="1001">A</th></tr>\n</thead>')), inBlock('table')],
  'table-row': [() => inArticle('| A |\n| --- |\n| 1 | 2 |'), inBlock('table')],
  'table-no-header': [() => inArticle('|  |\n| --- |\n| 1 |'), inBlock('table')],
  'table-header-rows': [() => inArticle(table('<thead>\n<tr><th>A</th></tr>\n<tr><th>B</th></tr>\n</thead>')), inBlock('table')],
  'table-header-plain': [() => inArticle(table('<thead>\n<tr><td>A</td></tr>\n</thead>')), inBlock('table')],
  'table-header-outside': [() => inArticle(table('<thead>\n<tr><th>A</th></tr>\n</thead>\n<tbody>\n<tr><th>1</th></tr>\n</tbody>')), inBlock('table')],
  'table-empty': [() => inArticle(table('<thead>\n<tr></tr>\n</thead>')), inBlock('table')],
  'table-spans': [() => inArticle(table('<thead>\n<tr><th>A</th><th>B</th></tr>\n</thead>\n<tbody>\n<tr><td colspan="3">1</td></tr>\n</tbody>')), inBlock('table')],
  'table-align': [() => inArticle(table('<caption>C</caption>\n<thead>\n<tr><th style="text-align: left">A</th></tr>\n</thead>\n<tbody>\n<tr><td style="text-align: right">1</td></tr>\n</tbody>')), inBlock('table')],
  'table-shape': [() => inArticle(table('<thead>\n<tr><th><span>A</span></th></tr>\n</thead>')), inBlock('table')],
  'table-cell-attribute': [() => inArticle(table('<thead>\n<tr><th class="x">A</th></tr>\n</thead>')), inBlock('table')],
  'table-figure': [() => inArticle(`<figure>\n${table('<thead>\n<tr><th>A</th></tr>\n</thead>')}\n<p>More</p>\n<figcaption>Source</figcaption>\n</figure>`), inBlock('table')],
  'table-note': [() => inArticle(`<figure>\n${table('<thead>\n<tr><th>A</th></tr>\n</thead>')}\n<figcaption>Source:\nus</figcaption>\n</figure>`), inBlock('table')],
  'link-title': [() => inArticle('A [link](https://example.com/ "with a title")'), inBlock('paragraph')],
  'link-address': [() => inArticle('A [link](ftp://example.com/)'), inBlock('paragraph')],
  'link-fragment': [() => inArticle('A [link](#the-start)'), inBlock('paragraph')],
  'link-admin': [() => run({ 'articles/aaaaaaaaaaaa.md': article({}, 'To [sign in](https://admin.example.com/).'), 'settings.json': settled }, site, { adminHost: 'admin.example.com' }), inBlock('paragraph')],
  'image-alone': [() => inArticle('Text and ![an image](/media/a.png)'), inBlock('image')],
  'image-place': [() => inArticle('> ![an image](/media/a.png)'), inBlock('image')],
  'image-alt': [() => inArticle('![](/media/a.png)'), inBlock('image')],
  'image-alt-lines': [() => inArticle('![one\ntwo](/media/a.png)'), inBlock('image')],
  'image-title': [() => inArticle('![an image](/media/a.png "a title")'), inBlock('image')],
  'image-display-width': [() => inArticle('![an image](/media/a.png "width=0")'), inBlock('image')],
  'image-focal-point': [() => inArticle('![an image](/media/a.png "focus=1.5,0")'), inBlock('image')],
  'image-link-alt': [() => inArticle('- [![](/media/a.png)](/x/)'), inBlock('list')],
  'embed-place': [() => inArticle('> https://vimeo.com/76979871'), inBlock('embed')],
  'embed-caption': [() => inArticle('<https://vimeo.com/76979871>\\\nA caption'), inBlock('embed')],
  'directive-unknown': [() => inArticle('::chart{data="x"}'), inBlock('paragraph')],
  'directive-form': [() => inArticle(':::form{name="contact"}\n:::'), inBlock('form')],
  'directive-label': [() => inArticle('::form[a label]{name="contact"}'), inBlock('form')],
  'directive-attribute': [() => inArticle('::form{name="contact" colour="red"}'), inBlock('form')],
  'directive-required': [() => inArticle('::form'), inBlock('form')],
  'directive-value': [() => inArticle('::post-list{type="story" presentation="list" pages="perhaps"}'), inBlock('post-list')],
  'list-direction': [() => inArticle('::post-list{type="story" presentation="list" direction="sideways"}'), inBlock('post-list')],
  'list-offset': [() => inArticle('::post-list{type="story" presentation="list" offset="-1"}'), inBlock('post-list')],
  'list-number': [() => inArticle('::post-list{type="story" presentation="list" number="101"}'), inBlock('post-list')],
  'form-name': [() => inArticle('::form{name="order"}'), inBlock('form')],
  'form-button': [() => inArticle('::form{name="contact" button="Write to us"}'), inBlock('form')],
  'list-paged-twice': [() => inArticle('::post-list{type="story" pages="true" presentation="list"}\n\n::post-list{type="story" pages="true" presentation="list"}'), inBlock('post-list')],
  'list-first-page': [() => inArticle('::post-list{type="story" pages="true" firstPage="true" presentation="list"}'), inBlock('post-list')],
  'list-type': [() => inArticle('::post-list{type="nothing" presentation="list"}'), inBlock('post-list')],
  'list-presentation': [() => inArticle('::post-list{type="story" presentation="slides"}'), inBlock('post-list')],
  'list-option': [() => inArticle('::post-list{type="story" presentation="list" colour="red"}'), inBlock('post-list')],
  'list-option-value': [() => inArticle('::post-list{type="story" presentation="list" date="perhaps"}'), inBlock('post-list')],
  'list-option-choice': [() => inArticle('::post-list{type="story" presentation="cards" size="huge" heading="H"}'), inBlock('post-list')],
  'list-option-required': [() => inArticle('::post-list{type="story" presentation="cards"}'), inBlock('post-list')],
  'list-terms': [() => inArticle('::post-list{type="story" presentation="list" include="nonsense"}'), inBlock('post-list')],
  'list-taxonomy': [() => inArticle('::post-list{type="story" presentation="list" include="colour:red"}'), inBlock('post-list')],
  'list-taxonomy-twice': [() => withFiles({ 'articles/aaaaaaaaaaaa.md': article({}, '::post-list{type="story" presentation="list" include="category:tttttttttttt category:tttttttttttt"}'), 'categories/tttttttttttt.json': { name: 'News', slug: 'news' } }), inBlock('post-list')],
  'list-where': [() => inArticle('::post-list{type="story" presentation="list" where="nonsense"}'), inBlock('post-list')],
  'list-where-field': [() => inArticle('::post-list{type="story" presentation="list" where="colour=red"}'), inBlock('post-list')],
  'list-where-operator': [() => inArticle('::post-list{type="story" presentation="list" where="tone<calm"}'), inBlock('post-list')],
  'list-where-value': [() => inArticle('::post-list{type="story" presentation="list" where="readingTime=many"}'), inBlock('post-list')],
  'list-where-choice': [() => inArticle('::post-list{type="story" presentation="list" where="tone=quiet"}'), inBlock('post-list')],
  'list-where-post': [() => listing('industry=not an id'), { file: 'industries/ffffffffffff.md', ...inBlock('post-list') }],
  'list-where-this': [() => listing('industry=aaaaaaaaaaaa', { 'notes/dddddddddddd.md': sourcePost({ title: 'Memo', slug: 'memo', status: 'published' }, '::post-list{type="study" presentation="list" where="industry=this"}') }), { file: 'notes/dddddddddddd.md', ...inBlock('post-list') }],
  'list-post-none': [() => listing('industry=eeeeeeeeeeee'), { file: 'industries/ffffffffffff.md', ...inBlock('post-list') }, 'warning'],
  'list-related': [() => inArticle('::post-list{type="note" order="related" presentation="list"}'), inBlock('post-list')],
  'list-related-post': [() => withFiles(Object.fromEntries([pagePost('aaaaaaaaaaaa', {}, '::post-list{type="story" order="related" presentation="list"}')])), inBlock('post-list')],
  'list-related-not-found': [() => withFiles({ 'settings.json': { ...settled, notFound: { page: 'aaaaaaaaaaaa' } }, 'articles/aaaaaaaaaaaa.md': article({}, '::post-list{type="story" order="related" presentation="list"}') }), inBlock('post-list')],
  'list-related-direction': [() => inArticle('::post-list{type="story" order="related" direction="ascending" presentation="list"}'), inBlock('post-list')],
  'list-order': [() => inArticle('::post-list{type="story" order="colour" presentation="list"}'), inBlock('post-list')],
  'link-target': [() => inArticle('<a href="/x/" target="_self">A link</a> here'), inBlock('paragraph')],
  'link-rel': [() => inArticle('<a href="/x/" rel="me">A link</a> here'), inBlock('paragraph')],
  'embed-host': [() => inArticle('https://example.com/video'), inBlock('embed')],
  'embed-address': [() => ({ refusals: [refusalOf({ file: 'pages/x.md', reason: embedOf('https://[', rules).reason })] }), { file: 'pages/x.md' }],
  // Each service's own words, for an address of its that is none of its forms.
  ...Object.fromEntries(Object.entries(rules.embeds.services).map(([key, service]) => [`embed-${key}`, [() => inArticle(`https://${service.hosts[0]}/nothing-of-its`), inBlock('embed')]])),
  'footnote-twice': [() => inArticle('One[^1] and again[^1].\n\n[^1]: The note.'), inBlock('paragraph')],
  'footnote-unmarked': [() => inArticle('No mark.\n\n[^1]: The note.'), inBlock('footnotes')],
  'footnote-empty': [() => inArticle('A claim[^1].\n\n[^1]:'), inBlock('footnotes')],
  'footnote-blocks': [() => inArticle('A claim[^1].\n\n[^1]: One paragraph.\n\n    And another.'), inBlock('footnotes')],
  'footnote-place': [() => inArticle('A <a href="/x/" rel="ugc">link[^1]</a> here.\n\n[^1]: The note.'), inBlock('paragraph')],
  'read-back': [() => {
    // A reader that reads a source one way, and every written body as nothing.
    let reads = 0;
    return withReader((text) => {
      reads += 1;
      return reads === 1 ? reader.tree(text) : { children: [] };
    }, 'Hello world');
  }, inBlock('paragraph')],

  'body-deep': [() => inArticle(`${'> '.repeat(200)}Deep`), inBlock('quote')],
  'body-marks': [() => inArticle('a:b '.repeat(100_000)), inBlock('paragraph')],

  'source-frontmatter': [() => withFiles({ 'articles/aaaaaaaaaaaa.md': 'No frontmatter at all' }), { line: 1 }],
  'source-yaml': [() => withFiles({ 'articles/aaaaaaaaaaaa.md': '---\ntitle: "x\nstatus: [\n---\n\nBody\n' }), { line: true }],
  'source-json': [() => withFiles({ 'menus/main.json': '{ not json' }), { file: 'menus/main.json' }],
  'source-deep': [() => withFiles({ 'menus/main.json': `${'['.repeat(200)}${']'.repeat(200)}` }), { file: 'menus/main.json' }],
  'source-key': [() => withFiles({ 'menus/main.json': '{ "toString": 1 }' }), { file: 'menus/main.json' }],
  'source-large': [() => onePost({}, 'Words. '.repeat(300_000)), { line: 1 }],
  'file-large': [() => withFiles({ 'menus/main.json': `{"items":[]}${' '.repeat(10_000_000)}` }), { file: 'menus/main.json' }],
  // What a checkout says of a file it cannot hold, or of Git's settings (source-pushed.test.js).
  'file-name': [() => ofCheckout('refusals', 'refusal.file-name'), { file: AMISS }],
  'file-name-long': [() => ofCheckout('refusals', 'refusal.file-name-long', { most: { number: 255 } }), { file: AMISS }],
  'file-path-long': [() => ofCheckout('refusals', 'refusal.file-path-long', { most: { number: 1000 } }), { file: AMISS }],
  'git-settings': [() => ofCheckout('warnings', 'warning.git-settings'), { file: AMISS }, 'warning'],
  'source-broke': [() => withFiles({ 'articles/aaaaaaaaaaaa.md': article({}, 'Words.') }, { reader: { ...reader, tree: () => { throw new Error('broke'); } } }), { file: 'articles/aaaaaaaaaaaa.md' }],
  status: [() => onePost({ status: 'perhaps' }), { field: 'status' }],
  'scheduled-date': [() => onePost({ status: 'scheduled' }), { field: 'status' }],
  'scheduled-passed': [() => onePost({ status: 'scheduled', date: '2026-01-01T00:00:00Z' }), { post: true, field: 'date' }, 'warning'],
  'triggers-date': [() => onePost({ status: 'scheduled', date: '2026-12-01T00:00:00Z', triggers: [[{ moment: '2026-12-01T00:00:00Z' }]] }), { field: 'triggers' }],
  'triggers-shape': [() => onePost({ status: 'scheduled', triggers: 'soon' }), { field: 'triggers' }],
  'trigger-moment': [() => onePost({ status: 'scheduled', triggers: [[{ moment: 'soon' }]] }), { field: 'triggers' }],
  'trigger-since': [() => onePost({ status: 'scheduled', triggers: [[{ published: [[{ type: 'story' }]] }]] }), { field: 'triggers' }],
  'trigger-type': [() => onePost({ status: 'scheduled', triggers: [[{ published: [[{ type: 'essay' }]], since: '2026-11-01T00:00:00Z' }]] }), { field: 'triggers' }],
  'trigger-window': [() => onePost({ status: 'scheduled', triggers: [[{ published: [[{ from: '2026-12-02T00:00:00Z', to: '2026-12-01T00:00:00Z' }]], since: '2026-11-01T00:00:00Z' }]] }), { field: 'triggers' }],
  // A video's service that did not answer in time, as the builder's run hands it (video-facts.test.js).
  'video-unanswered': [() => {
    const contents = article({}, 'https://vimeo.com/76979871');
    return withFiles({ 'articles/aaaaaaaaaaaa.md': contents }, { videos: () => ({ source: sha256(contents), videos: { 'https://vimeo.com/76979871': { unanswered: true } } }) });
  }, { post: true, values: { address: 'https://vimeo.com/76979871', service: 'Vimeo' } }, 'warning'],
  'feed-dropped': [() => onePost({ feed: { item: 'release-1', version: 'v', dropped: ['table', 'quote'] } }, 'Text.'), { post: true }, 'warning'],
  'feed-text-only': [() => onePost({ feed: { item: 'release-1', version: 'v', textOnly: true } }, 'Text.'), { post: true }, 'warning'],
  'triggers-passed': [() => onePost({ status: 'scheduled', triggers: [[{ moment: '2026-10-01T00:00:00Z' }], [{ moment: '2026-10-02T00:00:00Z' }]] }), { post: true, field: 'triggers' }, 'warning'],
  // A coming version's own (ADR 0098), each under the version's file.
  'scheduled-moment': [() => withFiles({ 'articles/aaaaaaaaaaaa.md': article(), 'articles-coming/cccccccccccc.md': article({ versionOf: 'aaaaaaaaaaaa', status: 'scheduled' }) }), { file: 'articles-coming/cccccccccccc.md', field: 'status' }],
  'triggers-moment': [() => withFiles({ 'articles/aaaaaaaaaaaa.md': article(), 'articles-coming/cccccccccccc.md': article({ versionOf: 'aaaaaaaaaaaa', status: 'scheduled', moment: '2026-12-01T00:00:00Z', triggers: [[{ moment: '2026-12-01T00:00:00Z' }], [{ moment: '2026-12-02T00:00:00Z' }]] }) }), { file: 'articles-coming/cccccccccccc.md', field: 'triggers' }],
  'version-status': [() => withFiles({ 'articles/aaaaaaaaaaaa.md': article(), 'articles-coming/cccccccccccc.md': article({ versionOf: 'aaaaaaaaaaaa', status: 'pending' }) }), { file: 'articles-coming/cccccccccccc.md', field: 'status', values: { status: 'pending' } }],
  'version-date-after': [() => withFiles({ 'articles/aaaaaaaaaaaa.md': article(), 'articles-coming/cccccccccccc.md': article({ versionOf: 'aaaaaaaaaaaa', status: 'scheduled', moment: '2026-01-01T00:00:00Z', date: '2026-01-02T00:00:00Z' }) }), { file: 'articles-coming/cccccccccccc.md', field: 'date', values: { date: { moment: '2026-01-02T00:00:00Z' }, moment: { moment: '2026-01-01T00:00:00Z' } } }],
  'version-post-made': [() => withFiles({ 'articles/aaaaaaaaaaaa.md': article({ feed: { item: 'release-1', version: 'v' } }, 'Text.'), 'articles-coming/cccccccccccc.md': article({ versionOf: 'aaaaaaaaaaaa' }) }), { file: 'articles-coming/cccccccccccc.md', values: { title: 'An article' } }],
  'admin-legal-version': [() => withFiles({
    'settings.json': { ...settled, legalPages: { privacyPolicy: 'cccccccccccc' } },
    ...Object.fromEntries([pagePost('cccccccccccc', { slug: 'privacy' })]),
    'pages-coming/dddddddddddd.md': sourcePost({ title: 'Privacy', slug: 'privacy', versionOf: 'cccccccccccc', status: 'draft' }),
  }, { changes: { 'pages-coming/dddddddddddd.md': { by: 'editor@example.com', admin: false } } }), { file: 'pages-coming/dddddddddddd.md', values: { by: 'editor@example.com' } }],
  'version-passed': [() => withFiles({ 'articles/aaaaaaaaaaaa.md': article(), 'articles-coming/cccccccccccc.md': article({ versionOf: 'aaaaaaaaaaaa', status: 'scheduled', moment: '2026-01-01T00:00:00Z' }) }), { file: 'articles-coming/cccccccccccc.md', field: 'moment' }, 'warning'],
  'version-triggers-passed': [() => withFiles({ 'articles/aaaaaaaaaaaa.md': article(), 'articles-coming/cccccccccccc.md': article({ versionOf: 'aaaaaaaaaaaa', status: 'scheduled', triggers: [[{ moment: '2026-10-01T00:00:00Z' }], [{ moment: '2026-10-02T00:00:00Z' }]] }) }), { file: 'articles-coming/cccccccccccc.md', field: 'triggers' }, 'warning'],
  'language-folder': [() => run({
    'articles/sv-SE/aaaaaaaaaaaa.md': article({}, 'Text.'),
    'articles/de-DE/bbbbbbbbbbbb.md': article({ slug: 'annat' }, 'Text.'),
  }, { languages: ['sv_SE', 'en_GB'], types: { story: { label: 'A', plural: 'As', collection: 'articles', address: '/{slug}/', elements: ['paragraph'] } } }), { post: true }],
  'admin-file': [() => withFiles({ 'menus/main.json': { items: [] } }, { changes: { 'menus/main.json': { by: 'editor@example.com', admin: false } } }), { file: 'menus/main.json' }],
  'admin-legal-gone': [() => {
    const legal = { 'settings.json': { ...settled, legalPages: { privacyPolicy: 'cccccccccccc' } } };
    const first = run({ ...legal, 'pages/cccccccccccc.md': sourcePost({ title: 'Privacy', slug: 'privacy', status: 'published' }, 'Text.') }, site);
    return run(legal, site, { ledger: first.ledger, changes: { 'pages/cccccccccccc.md': { by: 'editor@example.com', admin: false } } });
  }, { post: true }],
  'admin-legal': [() => withFiles({
    'settings.json': { ...settled, legalPages: { privacyPolicy: 'cccccccccccc' } },
    ...Object.fromEntries([pagePost('cccccccccccc', { slug: 'privacy' })]),
  }, { changes: { 'pages/cccccccccccc.md': { by: 'editor@example.com', admin: false } } }), { post: true }],
  // A push no one is known to have made: Forgejo's feed never named it, or no longer waited for (ADR 0008).
  'pusher-unconfirmed': [() => withFiles({ 'menus/main.json': { items: [] } }, { changes: { 'menus/main.json': { by: null, admin: false } } }), { file: 'menus/main.json' }],
  'pusher-unconfirmed-gone': [() => {
    const legal = { 'settings.json': { ...settled, legalPages: { privacyPolicy: 'cccccccccccc' } } };
    const first = run({ ...legal, 'pages/cccccccccccc.md': sourcePost({ title: 'Privacy', slug: 'privacy', status: 'published' }, 'Text.') }, site);
    return run(legal, site, { ledger: first.ledger, changes: { 'pages/cccccccccccc.md': { by: null, admin: false } } });
  }, { post: true }],
  reviewer: [() => withFiles({ 'articles/aaaaaaaaaaaa.md': article() }, { changes: { 'articles/aaaaaaaaaaaa.md': { by: 'reviewer@example.com', admin: false, reviewer: true } } }), { post: true }],
  'feed-post': [() => withFiles({ 'articles/aaaaaaaaaaaa.md': article({ feed: { item: 'release-1', version: 'v' } }) }, { changes: { 'articles/aaaaaaaaaaaa.md': { by: 'editor@example.com', admin: false, reviewer: false, feedReader: false } } }), { post: true }],
  'feed-post-gone': [() => {
    const path = 'articles/aaaaaaaaaaaa.md';
    const first = withFiles({ [path]: article({ feed: { item: 'release-1', version: 'v' } }) }, { changes: { [path]: { by: 'feed-reader', admin: false, reviewer: false, feedReader: true } } });
    return withFiles({}, { ledger: first.ledger, changes: { [path]: { by: 'editor@example.com', admin: false, reviewer: false, feedReader: false } } });
  }, { post: true }],
  'source-post': [() => run({ [NOTE]: sourceNote() }, sourced, { changes: { [NOTE]: pushed('ebba') } }), { post: true, values: { by: 'ebba', source: { field: 'Stock exchange' } } }],
  'source-post-gone': [() => {
    const first = run({ [NOTE]: sourceNote() }, sourced, { changes: { [NOTE]: pushed('source-exchange') } });
    return run({}, sourced, { ledger: first.ledger, changes: { [NOTE]: pushed('ebba') } });
  }, { post: true }],
  'source-dataset': [() => run({ [DATASET]: 'date,close,at,note\n2026-11-03,12,,Low\n' }, sourced, { changes: { [DATASET]: pushed('ebba') } }), ofDataset({ values: { by: 'ebba', source: { field: 'Stock exchange' }, file: DATASET } })],
  'source-document-unconfirmed': [() => run({ 'document-library/d0c000000001.json': documentEntry(), 'reports/aaaaaaaaaaaa.md': sourcePost({ title: 'A report', slug: 'a-report', status: 'published', file: 'd0c000000001' }) }, reports, { documents: originalOf(), ledger: { posts: {}, entries: { d0c000000001: { added: true, unnamed: ['p1'] } } }, changes: { 'document-library/d0c000000001.json': pushed('source-exchange') } }), { post: true, field: 'file', values: { by: 'source-exchange', file: 'document-library/d0c000000001.json', entry: 'document-library/d0c000000001.json' } }],
  // The same changes, by a push no one is known to have made (ADR 0008).
  'feed-post-unconfirmed': [() => withFiles({ 'articles/aaaaaaaaaaaa.md': article({ feed: { item: 'release-1', version: 'v' } }) }, { changes: { 'articles/aaaaaaaaaaaa.md': unnamed } }), { post: true, values: {} }],
  'feed-post-release-unconfirmed': [() => {
    const path = 'articles/aaaaaaaaaaaa.md';
    const first = withFiles({ [path]: article({ feed: { item: 'release-1', version: 'v' } }) }, { changes: { [path]: { by: 'feed-reader', admin: false, reviewer: false, feedReader: true } } });
    return withFiles({ [path]: article({ title: 'Edited' }) }, { ledger: first.ledger, changes: { [path]: { by: 'edith', admin: false, reviewer: false, feedReader: false, release: { commit: 'c1', waits: false } } } });
  }, { post: true, values: {} }],
  'feed-post-gone-unconfirmed': [() => {
    const path = 'articles/aaaaaaaaaaaa.md';
    const first = withFiles({ [path]: article({ feed: { item: 'release-1', version: 'v' } }) }, { changes: { [path]: { by: 'feed-reader', admin: false, reviewer: false, feedReader: true } } });
    return withFiles({}, { ledger: first.ledger, changes: { [path]: unnamed } });
  }, { post: true, values: {} }],
  'source-post-unconfirmed': [() => run({ [NOTE]: sourceNote() }, sourced, { changes: { [NOTE]: unnamed } }), { post: true, values: { source: { field: 'Stock exchange' } } }],
  'source-post-gone-unconfirmed': [() => {
    const first = run({ [NOTE]: sourceNote() }, sourced, { changes: { [NOTE]: pushed('source-exchange') } });
    return run({}, sourced, { ledger: first.ledger, changes: { [NOTE]: unnamed } });
  }, { post: true, values: { source: { field: 'Stock exchange' } } }],
  'source-dataset-unconfirmed': [() => run({ [DATASET]: 'date,close,at,note\n2026-11-03,12,,Low\n' }, sourced, { changes: { [DATASET]: unnamed } }), ofDataset({ values: { source: { field: 'Stock exchange' }, file: DATASET } })],
  'source-account': [() => withFiles({ 'menus/main.json': { items: [] } }, { changes: { 'menus/main.json': pushed('source-exchange') } }), { file: 'menus/main.json', values: { by: 'source-exchange', file: 'menus/main.json' } }],
  'original-address': [() => onePost({ originalAddress: 'news.example.com/1' }), { post: true }],
  'title-empty': [() => onePost({ title: '' }), { field: 'title' }],
  'title-markup': [() => onePost({ title: 'A <b>bold</b> title' }), { field: 'title' }],
  slug: [() => onePost({ slug: 'Not A Slug' }), { field: 'slug' }],
  'slug-empty': [() => onePost({ title: '!!!', slug: '' }), { field: 'slug' }],
  'slug-long': [() => onePost({ slug: 'a'.repeat(241) }), { field: 'slug' }],
  'field-one-of': [() => run({ 'vacancies/aaaaaaaaaaaa.md': sourcePost({ title: 'Engineer', slug: 'engineer', status: 'published' }) }, vacancies), { field: 'office' }],
  'field-order': [() => run({ 'events/aaaaaaaaaaaa.md': sourcePost({ title: 'Lantern night', slug: 'lanterns', status: 'published', stream: 'https://stream.example.com/', starts: '2027-02-05T17:30:00Z', ends: '2027-02-05T17:00:00Z' }) }, events), { field: 'ends' }],
  'field-required': [() => withFiles({ 'briefs/aaaaaaaaaaaa.md': sourcePost({ title: 'B', slug: 'b', status: 'published', image: { src: '/media/a.png', alt: 'A' } }) }), { field: 'excerpt' }],
  'field-moment': [() => onePost({ date: 'soon' }), { field: 'date' }],
  'field-text': [() => onePost({ excerpt: { a: 1 } }), { field: 'excerpt' }],
  'field-markup': [() => onePost({ excerpt: 'An <em>excerpt</em>' }), { field: 'excerpt' }],
  'field-value': [() => onePost({ readingTime: { a: 1 } }), { field: 'readingTime' }],
  'value-choice': [() => onePost({ tone: 'quiet' }), { field: 'tone' }],
  'value-integer': [() => onePost({ readingTime: 'many' }), { field: 'readingTime' }],
  'value-country': [() => withFiles({ 'settings.json': { ...settled, search: { publisher: { country: 'Sweden' } } } }), { setting: 'search.publisher.country' }],
  'value-number': [() => withFiles({ 'settings.json': { ...settled, ratio: 'a half' } }), { setting: 'ratio' }],
  'value-boolean': [() => withFiles({ 'settings.json': { ...settled, open: 'perhaps' } }), { setting: 'open' }],
  'value-date': [() => withFiles({ 'settings.json': { ...settled, opens: 'soon' } }), { setting: 'opens' }],
  'value-least': [() => withFiles({ 'settings.json': { ...settled, tagManager: { manager: 'Matomo', address: 'https://matomo.example.com/', site: 0 } } }), { setting: 'tagManager.site' }],
  'value-most': [() => withFiles({ 'settings.json': { ...settled, imageUpload: { quality: 101 } } }), { setting: 'imageUpload.quality' }],
  'template-variable': [() => withFiles({ 'settings.json': { ...settled, search: { home: { title: '{{ nothing.here }}' } } } }), { setting: 'search.home.title' }],
  'meta-line-variable': [() => withFiles({ 'settings.json': { ...settled, metaLine: { types: { story: { format: 'By {authors} on {date}' } } } } }), { setting: 'metaLine.types.story.format' }],
  'format-matomo-address': [() => withFiles({ 'settings.json': { ...settled, tagManager: { address: 'http://matomo.example.com/' } } }), { setting: 'tagManager.address' }],
  'format-matomo-container': [() => withFiles({ 'settings.json': { ...settled, tagManager: { container: 'nope' } } }), { setting: 'tagManager.container' }],
  'format-domain': [() => withFiles({ 'settings.json': { ...settled, tagManager: { cookieDomain: 'Example.COM' } } }), { setting: 'tagManager.cookieDomain' }],
  'format-time-zone': [() => withFiles({ 'settings.json': { ...settled, tagManager: { timeZone: 'Mars' } } }), { setting: 'tagManager.timeZone' }],
  'format-privacy-policy': [() => withFiles({ 'settings.json': { ...settled, tagManager: { provider: { privacyPolicy: 'www.example.com/privacy/' } } } }), { setting: 'tagManager.provider.privacyPolicy' }],
  'format-country': [() => withFiles({ 'settings.json': { ...settled, tagManager: { provider: { country: 'Sweden' } } } }), { setting: 'tagManager.provider.country' }],
  'departure-service': [() => run({ 'settings.json': settled }, { ...site, consent: { departures: [{ departure: 'necessaryService', service: 'nothing', reason: 'It must.' }] } }), { file: 'site-description.json', setting: 'consent.departures.1' }, 'warning'],
  'departure-tracker': [() => run({ 'settings.json': settled }, { ...site, consent: { departures: [{ departure: 'statisticsWithoutStorageBeforeConsent', reason: 'Every visit counts.', privacySignals: 'ignore' }] } }), { file: 'site-description.json', setting: 'consent.departures.1' }, 'warning'],
  'consent-objection-none': [() => withFiles({ 'pages/aaaaaaaaaaaa.md': sourcePost({ title: 'Privacy policy', slug: 'privacy-policy', status: 'published' }, '::consent-objection') }), inBlock('consent-objection'), 'warning'],
  'image-required': [() => withFiles({ 'briefs/aaaaaaaaaaaa.md': sourcePost({ title: 'B', slug: 'b', status: 'published', excerpt: 'E' }) }), { field: 'image' }],
  'image-gone': [() => run({ 'articles/aaaaaaaaaaaa.md': article({ image: { src: '/media/gone.png', alt: 'Gone' } }), 'settings.json': settled }, site, { images: () => null }), { field: 'image' }],
  'image-outside': [() => inArticle('![an image](https://example.com/a.png)'), inBlock('image')],
  'image-small': [() => run({ 'articles/aaaaaaaaaaaa.md': article({ image: { src: '/media/a.png', alt: 'Small' } }), 'settings.json': settled }, site, { images: namedImages({ width: 100, height: 100 }) }), { field: 'image' }],
  'image-narrow': [() => run({ 'articles/aaaaaaaaaaaa.md': article({ image: { src: '/media/a.png', alt: 'Narrow' } }), 'settings.json': settled }, site, { images: namedImages({ width: 800, height: 600 }) }), { field: 'image' }, 'warning'],
  'icon-square': [() => run({ 'settings.json': { ...settled, icon: { src: '/media/wide.png' } } }, site, { images: namedImages({ width: 800, height: 600 }) }), { setting: 'icon' }],
  'icon-small': [() => run({ 'settings.json': { ...settled, icon: { src: '/media/site-icon.png' } } }, site, { images: namedImages({ width: 100, height: 100 }) }), { setting: 'icon' }],
  'seo-shape': [() => onePost({ seo: 'none' }), { field: 'seo' }],
  'seo-flag': [() => onePost({ search: { noindex: 'yes' } }), { field: 'search.noindex' }],
  'seo-text': [() => onePost({ search: { title: { a: 1 } } }), { field: 'search.title' }],
  'seo-schema': [() => onePost({ structured: { schema: 'Blog' } }), { field: 'structured.schema' }],
  'seo-image-alt': [() => onePost({ sharing: { image: { src: '/media/a.png' } } }), { field: 'sharing.image' }],
  'focal-point': [() => onePost({ sharing: { image: { src: '/media/a.png', alt: 'A', focalPoint: { x: 0.5 } } } }), { field: 'sharing.image' }],
  'seo-canonical': [() => onePost({ search: { canonical: '/the-original/' } }), { field: 'search.canonical' }],
  'terms-most': [() => onePost({ categories: ['aaaaaaaaaaaa', 'bbbbbbbbbbbb', 'cccccccccccc'] }), { field: 'categories' }],
  'other-shape': [() => onePost({ otherAddresses: 'none' }), { field: 'otherAddresses' }],
  'other-address': [() => onePost({ otherAddresses: [{ address: 'not a path' }] }), { field: 'otherAddresses' }],
  'other-answer': [() => onePost({ otherAddresses: [{ address: '/x/', answer: 404 }] }), { field: 'otherAddresses' }],
  'other-show-query': [() => onePost({ otherAddresses: [{ address: '/x/?a=1', answer: 'show' }] }), { field: 'otherAddresses' }],
  'other-no-address': [() => withFiles({ 'notes/aaaaaaaaaaaa.md': sourcePost({ title: 'N', slug: 'n', status: 'published', otherAddresses: [{ address: '/x/' }] }) }), { field: 'otherAddresses' }],
  'other-held': [() => withFiles({
    'articles/aaaaaaaaaaaa.md': article({ otherAddresses: [{ address: '/another/' }] }),
    'articles/bbbbbbbbbbbb.md': article({ title: 'Another', slug: 'another' }),
  }), { field: 'otherAddresses' }],
  'other-rule': [() => withFiles({ 'articles/aaaaaaaaaaaa.md': article({ otherAddresses: [{ address: '/x/' }] }), 'redirects.json': { rules: [{ from: '/x/', to: '/y/', status: 301 }] } }), { field: 'otherAddresses' }],
  'other-copy': [() => run({
    'articles/sv-SE/aaaaaaaaaaaa.md': article({ slug: 'ett', otherAddresses: [{ address: '/campaign/' }] }),
    'articles/en-GB/aaaaaaaaaaaa.md': article({ slug: 'one', otherAddresses: [{ address: '/campaign/' }] }),
  }, { languages: ['sv_SE', 'en_GB'], types: { story: { label: 'A', plural: 'As', collection: 'articles', address: { sv_SE: '/a/{slug}/', en_GB: '/b/{slug}/' }, elements: ['paragraph'] } } }), { post: true, field: 'otherAddresses' }, 'warning'],
  'other-start': [() => withFiles({ 'settings.json': { ...settled, startPage: { page: 'aaaaaaaaaaaa' } }, 'articles/aaaaaaaaaaaa.md': article({ otherAddresses: [{ address: '/x/', answer: 'show' }] }) }), { field: 'otherAddresses' }],
  'term-main': [() => run({
    'articles/sv-SE/aaaaaaaaaaaa.md': article({ categories: ['tttttttttttt'] }),
    'categories/en-GB/tttttttttttt.json': { name: 'News' },
  }, { languages: ['sv_SE', 'en_GB'], taxonomies: { category: { label: 'C', plural: 'Cs', collection: 'categories' } }, types: { story: { label: 'A', plural: 'As', collection: 'articles', address: '/{slug}/', elements: ['paragraph'], fields: { categories: { taxonomy: 'category' } } } } }), { field: 'categories' }],
  'term-name': [() => withFiles({ 'articles/aaaaaaaaaaaa.md': article({ categories: ['tttttttttttt'] }), 'categories/tttttttttttt.json': { slug: 'news' } }), { field: 'categories' }],
  'term-markup': [() => withFiles({ 'articles/aaaaaaaaaaaa.md': article({ categories: ['tttttttttttt'] }), 'categories/tttttttttttt.json': { name: 'A <b>term</b>' } }), { field: 'categories' }],
  'term-image-none': [() => withFiles({ 'articles/aaaaaaaaaaaa.md': article({ categories: ['tttttttttttt'] }), 'categories/tttttttttttt.json': { name: 'News', image: { src: '/media/news-aaaaaaaaaa.jpg', alt: 'News' } } }), { field: 'categories' }],
  'term-image-alt': [() => run({ 'articles/aaaaaaaaaaaa.md': article({ headline: 'A', authors: ['tttttttttttt'] }), 'authors/tttttttttttt.json': { name: 'Ada', image: { src: '/media/ada-aaaaaaaaaa.jpg' } } }, withAuthors), { field: 'authors' }],
  'term-image': [() => run({ 'articles/aaaaaaaaaaaa.md': article({ headline: 'A', authors: ['tttttttttttt'] }), 'authors/tttttttttttt.json': { name: 'Ada', image: { src: '/media/gone.jpg', alt: 'Ada' } } }, withAuthors, { images: () => null }), { field: 'authors' }],
  'term-admin': [() => run({ 'articles/aaaaaaaaaaaa.md': article({ categories: ['tttttttttttt'] }), 'categories/tttttttttttt.json': { name: 'Admin' } }, { language: 'en_GB', taxonomies: { category: { label: 'C', plural: 'Cs', collection: 'categories', address: '/{slug}/' } }, types: { story: { label: 'A', plural: 'As', collection: 'articles', address: '/a/{slug}/', elements: ['paragraph'], fields: { categories: { taxonomy: 'category' } } } } }), { field: 'categories' }],
  'term-slug': [() => withFiles({ 'articles/aaaaaaaaaaaa.md': article({ categories: ['tttttttttttt'] }), 'categories/tttttttttttt.json': { name: 'News', slug: 'Bad Slug' } }), { field: 'categories' }],
  'term-slug-long': [() => withFiles({ 'articles/aaaaaaaaaaaa.md': article({ categories: ['tttttttttttt'] }), 'categories/tttttttttttt.json': { name: 'News', slug: 'a'.repeat(241) } }), { field: 'categories' }],
  'term-address-long': [() => withFiles({ 'articles/aaaaaaaaaaaa.md': article({ categories: ['tttttttttt08'] }), ...Object.fromEntries(Array.from({ length: 9 }, (_, step) => [`categories/tttttttttt0${step}.json`, { name: 'News', slug: `${step}${'a'.repeat(239)}`, ...(step > 0 ? { parent: `tttttttttt0${step - 1}` } : {}) }])) }), { field: 'categories' }],
  'term-slug-twice': [() => withFiles({
    'articles/aaaaaaaaaaaa.md': article({ categories: ['uuuuuuuuuuuu'] }),
    'categories/tttttttttttt.json': { name: 'News' },
    'categories/uuuuuuuuuuuu.json': { name: 'News' },
  }), { field: 'categories' }],
  'term-language': [() => run({
    'articles/sv-SE/aaaaaaaaaaaa.md': article({ categories: ['tttttttttttt'] }),
    'categories/sv-SE/tttttttttttt.json': { name: 'Nyheter' },
    'categories/de-DE/tttttttttttt.json': { name: 'Neues' },
  }, { languages: ['sv_SE', 'en_GB'], taxonomies: { category: { label: 'C', plural: 'Cs', collection: 'categories' } }, types: { story: { label: 'A', plural: 'As', collection: 'articles', address: '/{slug}/', elements: ['paragraph'], fields: { categories: { taxonomy: 'category' } } } } }), { field: 'categories' }],
  'term-differs': [() => run({
    'articles/sv-SE/aaaaaaaaaaaa.md': article({ categories: ['tttttttttttt'] }),
    'categories/sv-SE/pppppppppppp.json': { name: 'Allt' },
    'categories/en-GB/pppppppppppp.json': { name: 'All' },
    'categories/sv-SE/tttttttttttt.json': { name: 'Nyheter', description: 'Det nya', parent: 'pppppppppppp' },
    'categories/en-GB/tttttttttttt.json': { name: 'News', description: 'What is new' },
  }, { languages: ['sv_SE', 'en_GB'], taxonomies: { category: { label: 'C', plural: 'Cs', collection: 'categories', hierarchical: true } }, types: { story: { label: 'A', plural: 'As', collection: 'articles', address: '/{slug}/', elements: ['paragraph'], fields: { categories: { taxonomy: 'category' } } } } }), { field: 'categories' }],
  'term-alt-translation': [() => run({
    'articles/en-GB/aaaaaaaaaaaa.md': article({ headline: 'A', authors: ['tttttttttttt'] }),
    'authors/sv-SE/tttttttttttt.json': { name: 'Ada', image: { src: '/media/ada-aaaaaaaaaa.jpg', alt: 'Ada på kajen' } },
    'authors/en-GB/tttttttttttt.json': { name: 'Ada', image: { src: '/media/ada-aaaaaaaaaa.jpg' } },
  }, { ...withAuthors, language: undefined, languages: ['sv_SE', 'en_GB'] }), { file: 'authors/en-GB/tttttttttttt.json' }, 'warning'],
  'term-image-differs': [() => run({
    'articles/en-GB/aaaaaaaaaaaa.md': article({ headline: 'A', authors: ['tttttttttttt'] }),
    'authors/sv-SE/tttttttttttt.json': { name: 'Ada', image: { src: '/media/ada-aaaaaaaaaa.jpg', alt: 'Ada på kajen' } },
    'authors/en-GB/tttttttttttt.json': { name: 'Ada', image: { src: '/media/other-bbbbbbbbbb.jpg', alt: 'Ada on the quay' } },
  }, { ...withAuthors, language: undefined, languages: ['sv_SE', 'en_GB'] }), { file: 'authors/en-GB/tttttttttttt.json' }, 'warning'],
  'term-focal-point-differs': [() => run({
    'articles/en-GB/aaaaaaaaaaaa.md': article({ headline: 'A', authors: ['tttttttttttt'] }),
    'authors/sv-SE/tttttttttttt.json': { name: 'Ada', image: { src: '/media/ada-aaaaaaaaaa.jpg', alt: 'Ada på kajen', focalPoint: { x: 0.25, y: 0.5 } } },
    'authors/en-GB/tttttttttttt.json': { name: 'Ada', image: { src: '/media/ada-aaaaaaaaaa.jpg', alt: 'Ada on the quay', focalPoint: { x: 0.75, y: 0.5 } } },
  }, { ...withAuthors, language: undefined, languages: ['sv_SE', 'en_GB'] }), { file: 'authors/en-GB/tttttttttttt.json' }, 'warning'],
  'term-parent': [() => withFiles({ 'articles/aaaaaaaaaaaa.md': article({ categories: ['tttttttttttt'] }), 'categories/tttttttttttt.json': { name: 'News', parent: 'gone00000000' } }), { field: 'categories' }],
  'term-loop': [() => withFiles({ 'articles/aaaaaaaaaaaa.md': article({ categories: ['tttttttttttt'] }), 'categories/tttttttttttt.json': { name: 'News', parent: 'tttttttttttt' } }), { field: 'categories' }],
  'term-gone': [() => onePost({ categories: ['gone00000000'] }), { field: 'categories' }],
  'term-translation': [() => run({
    'articles/en-GB/aaaaaaaaaaaa.md': article({ categories: ['tttttttttttt'] }),
    'categories/sv-SE/tttttttttttt.json': { name: 'Nyheter' },
  }, { languages: ['sv_SE', 'en_GB'], taxonomies: { category: { label: 'C', plural: 'Cs', collection: 'categories' } }, types: { story: { label: 'A', plural: 'As', collection: 'articles', address: '/{slug}/', elements: ['paragraph'], fields: { categories: { taxonomy: 'category' } } } } }), { file: true }, 'warning'],
  'alike-differs': [() => run({
    'articles/sv-SE/aaaaaaaaaaaa.md': article({ edition: 'first' }),
    'articles/en-GB/aaaaaaaaaaaa.md': article({ edition: 'second' }),
  }, { languages: ['sv_SE', 'en_GB'], types: { story: { label: 'A', plural: 'As', collection: 'articles', address: '/{slug}/', elements: ['paragraph'], fields: { edition: { label: 'Edition', type: 'string', control: 'select', options: ['first', 'second'] } } } } }), { file: 'articles/en-GB/aaaaaaaaaaaa.md', field: 'edition' }, 'warning'],
  'translation-lacks': [() => run({
    'articles/sv-SE/aaaaaaaaaaaa.md': article({ note: 'En not' }),
    'articles/en-GB/aaaaaaaaaaaa.md': article(),
  }, { languages: ['sv_SE', 'en_GB'], types: { story: { label: 'A', plural: 'As', collection: 'articles', address: '/{slug}/', elements: ['paragraph'], fields: { note: { label: 'Note', type: 'string', control: 'text', required: true } } } } }), { file: 'articles/en-GB/aaaaaaaaaaaa.md', field: 'note' }, 'warning'],
  'list-term-gone': [() => inArticle('::post-list{type="story" include="category:gone00000000" presentation="list"}'), inBlock('post-list'), 'warning'],
  'reference-no-address': [() => withFiles({ 'articles/aaaaaaaaaaaa.md': article({}, 'A [note](konzilo:nnnnnnnnnnnn).'), 'notes/nnnnnnnnnnnn.md': sourcePost({ title: 'N', slug: 'n', status: 'published' }) }), inBlock('paragraph')],
  'reference-term': [() => withFiles({ 'articles/aaaaaaaaaaaa.md': article({}, 'A [tag](konzilo:tttttttttttt).'), 'tags/tttttttttttt.json': { name: 'A tag' } }), inBlock('paragraph')],
  'link-gone': [() => inArticle('A [lost link](konzilo:gone00000000).'), inBlock('paragraph'), 'warning'],
  'link-no-page': [() => withFiles({ 'articles/aaaaaaaaaaaa.md': article({}, 'A [draft](konzilo:bbbbbbbbbbbb).'), 'articles/bbbbbbbbbbbb.md': sourcePost({ title: 'The draft', slug: 'the-draft', status: 'draft' }) }), inBlock('paragraph'), 'warning'],
  'link-language': [() => run({
    'articles/sv-SE/aaaaaaaaaaaa.md': article({ slug: 'en' }, 'En [länk](konzilo:en-GB/bbbbbbbbbbbb).'),
    'articles/sv-SE/bbbbbbbbbbbb.md': article({ slug: 'mal' }),
    'articles/en-GB/bbbbbbbbbbbb.md': article({ slug: 'target' }),
  }, { languages: ['sv_SE', 'en_GB'], types: { story: { label: 'A', plural: 'As', collection: 'articles', address: '/{slug}/', elements: ['paragraph'] } } }), inBlock('paragraph'), 'warning'],
  'parent-missing': [() => withFiles(Object.fromEntries([pagePost('cccccccccccc', { parent: 'gone00000000' })])), { field: 'parent' }],
  'parent-type': [() => withFiles(Object.fromEntries([pagePost('cccccccccccc', { parent: 'gggggggggggg' }), ['guides/gggggggggggg.md', sourcePost({ title: 'G', slug: 'g', status: 'published' })]])), { field: 'parent' }],
  'parent-loop': [() => withFiles(Object.fromEntries([pagePost('cccccccccccc', { parent: 'dddddddddddd' }), pagePost('dddddddddddd', { parent: 'cccccccccccc' })])), { field: 'parent' }],
  'parent-refused': [() => withFiles(Object.fromEntries([pagePost('cccccccccccc', { parent: 'dddddddddddd' }), pagePost('dddddddddddd', { title: '<b>Refused</b>' })])), { field: 'parent' }],
  'address-held': [() => withFiles({ 'articles/aaaaaaaaaaaa.md': article(), 'articles/bbbbbbbbbbbb.md': article({ title: 'Another' }) }), { field: 'slug' }],
  'address-long': [() => withFiles(Object.fromEntries(Array.from({ length: 9 }, (_, step) => pagePost(`cccccccccc0${step}`, { slug: `${step}${'a'.repeat(239)}`, ...(step > 0 ? { parent: `cccccccccc0${step - 1}` } : {}) })))), { field: 'slug' }],
  'address-reserved': [() => onePost({ slug: '_astro' }), { field: 'slug' }],
  'address-feed': [() => onePost({ slug: 'feed' }), { field: 'slug' }],
  'address-search': [() => onePost({ slug: 'search' }), { field: 'slug' }],
  'address-admin': [() => onePost({ slug: 'admin' }), { field: 'slug' }],
  'address-list': [() => withFiles(Object.fromEntries([
    pagePost('cccccccccccc', { slug: 'news' }, '::post-list{type="story" pages="true" presentation="list"}'),
    pagePost('dddddddddddd', { slug: 'page' }),
    pagePost('eeeeeeeeeeee', { slug: 'two', parent: 'dddddddddddd', title: 'Two' }),
    pagePost('ffffffffffff', { slug: 'page', parent: 'cccccccccccc', title: 'Below' }),
    pagePost('999999999999', { slug: '2', parent: 'ffffffffffff', title: 'Second page' }),
  ])), { field: 'slug' }],
  'address-term': [() => run({
    'pages/aaaaaaaaaaaa.md': sourcePost({ title: 'Topics', slug: 'topics', status: 'published' }),
    'pages/bbbbbbbbbbbb.md': sourcePost({ title: 'Clash', slug: 'clash', parent: 'aaaaaaaaaaaa', status: 'published' }),
    'stories/cccccccccccc.md': sourcePost({ title: 'Story', slug: 'story', status: 'published', topics: ['tttttttttttt'] }),
    'topics/tttttttttttt.json': { name: 'Clash', slug: 'clash' },
  }, {
    types: {
      post: { label: 'P', plural: 'Ps', collection: 'pages', hierarchical: true, address: '/{path}/', elements: ['paragraph'] },
      story: { label: 'S', plural: 'Ss', collection: 'stories', address: '/stories/{slug}/', elements: ['paragraph'], fields: { topics: { taxonomy: 'topic' } } },
    },
    taxonomies: { topic: { label: 'T', plural: 'Ts', collection: 'topics', address: '/topics/{slug}/' } },
  }), { field: 'slug' }],
  'set-twice': [() => run({
    'articles/sv-SE/aaaaaaaaaaaa.md': article({ slug: 'ett', translationKey: '3a1dace55ce438b2' }),
    'articles/sv-SE/bbbbbbbbbbbb.md': article({ slug: 'tva', translationKey: '3a1dace55ce438b2' }),
  }, { languages: ['sv_SE', 'en_GB'], types: { story: { label: 'A', plural: 'As', collection: 'articles', address: '/{slug}/', elements: ['paragraph'] } } }), {}],
  'publishing-sets': [() => withFiles({ 'publishing-sets.json': { sets: [{ members: ['aaaaaaaaaaaa'] }] } }), { file: 'publishing-sets.json' }],
  'not-found-none': [() => withFiles({ 'settings.json': { ...settled, notFound: { page: 'gone00000000' } } }), { setting: 'notFound.page' }, 'warning'],
  'start-page-none': [() => withFiles({ 'settings.json': { ...settled, startPage: { page: 'gone00000000' } } }), { setting: 'startPage.page' }, 'warning'],
  'start-page-not-found': [() => withFiles({ 'settings.json': { ...settled, startPage: { page: 'aaaaaaaaaaaa' }, notFound: { page: 'aaaaaaaaaaaa' } }, 'articles/aaaaaaaaaaaa.md': article() }), { setting: 'startPage.page' }, 'warning'],
  'start-page-language': [() => run({ 'settings.json': { startPage: { page: 'aaaaaaaaaaaa' } }, 'articles/sv-SE/aaaaaaaaaaaa.md': article() }, { languages: ['sv_SE', 'en_GB'], types: { story: { label: 'A', plural: 'As', collection: 'articles', address: '/{slug}/', elements: ['paragraph'] } } }), { file: 'settings.json', setting: 'startPage.page' }, 'warning'],
  'setting-pattern': [() => withFiles({ 'settings.json': { ...settled, ai: { excludedPaths: '([' } } }), { setting: 'ai.excludedPaths' }],
  'setting-shape': [() => withFiles({ 'settings.json': { seats: { a: 1 } } }), { setting: 'seats' }],
  'setting-required': [() => withFiles({ 'settings.json': {} }), { setting: 'seats' }],
  'setting-no-page': [() => withFiles({ 'settings.json': { ...settled, contactPage: 'gone00000000' } }), { setting: 'contactPage' }, 'warning'],
  'setting-translation': [() => run({
    'settings.json': { contactPage: 'cccccccccccc' },
    'pages/sv-SE/cccccccccccc.md': sourcePost({ title: 'Kontakt', slug: 'kontakt', status: 'published' }),
  }, { languages: ['sv_SE', 'en_GB'], settings: { contactPage: { label: 'C', type: 'post', control: 'post' } }, types: { post: { label: 'P', plural: 'Ps', collection: 'pages', address: '/{slug}/', elements: ['paragraph'] } } }), { setting: 'contactPage' }, 'warning'],
  'setting-insert-type': [() => run({
    'settings.json': { callout: 'cccccccccccc' },
    'pages/sv-SE/cccccccccccc.md': sourcePost({ title: 'Kontakt', slug: 'kontakt', status: 'published' }),
  }, { languages: ['sv_SE', 'en_GB'], settings: { callout: { label: 'C', type: 'insert', control: 'insert', postType: 'note' } }, types: { post: { label: 'P', plural: 'Ps', collection: 'pages', address: '/{slug}/', elements: ['paragraph'] }, note: { label: 'N', plural: 'Ns', collection: 'notes', elements: ['paragraph'] } } }), { setting: 'callout' }, 'warning'],
  'setting-insert-unpublished': [() => run({ 'settings.json': { callout: 'gone00000000' } }, { languages: ['sv_SE', 'en_GB'], settings: { callout: { label: 'C', type: 'insert', control: 'insert', postType: 'note' } }, types: { post: { label: 'P', plural: 'Ps', collection: 'pages', address: '/{slug}/', elements: ['paragraph'] }, note: { label: 'N', plural: 'Ns', collection: 'notes', elements: ['paragraph'] } } }), { setting: 'callout' }, 'warning'],
  'setting-insert-translation': [() => run({
    'settings.json': { callout: 'nnnnnnnnnnnn' },
    'notes/sv-SE/nnnnnnnnnnnn.md': sourcePost({ title: 'Kom', slug: 'kom', status: 'published' }),
  }, { languages: ['sv_SE', 'en_GB'], settings: { callout: { label: 'C', type: 'insert', control: 'insert', postType: 'note' } }, types: { post: { label: 'P', plural: 'Ps', collection: 'pages', address: '/{slug}/', elements: ['paragraph'] }, note: { label: 'N', plural: 'Ns', collection: 'notes', elements: ['paragraph'] } } }), { setting: 'callout' }, 'warning'],
  'menu-shape': [() => withFiles({ 'menus/main.json': { items: ['not an entry'] } }), { entry: '1' }],
  'menu-no-page': [() => withFiles({ 'menus/main.json': { items: [{ post: 'gone00000000' }] } }), { entry: '1' }, 'warning'],
  'menu-url': [() => withFiles({ 'menus/main.json': { items: [{ title: 'Bad', url: 'javascript:alert(1)' }] } }), { entry: '1' }],
  'menu-title': [() => withFiles({ 'menus/main.json': { items: [{ url: '/x/' }] } }), { entry: '1' }],
  'menu-nowhere': [() => withFiles({ 'menus/main.json': { items: [{ title: 'Nowhere', items: [{ title: 'Below', url: '/x/' }] }, { title: 'Alone' }] } }), { entry: '2' }],
  'menu-description': [() => withFiles({ 'menus/main.json': { items: [{ title: 'Home', url: '/', description: 'A <em>warm</em> welcome.' }] } }), { entry: '1' }],
  'rule-shape': [() => withFiles({ 'redirects.json': { rules: ['not a rule'] } }), { entry: '1' }],
  'rule-pattern-post': [() => withFiles({ 'redirects.json': { rules: [{ from: '^/a/(.*)$', post: 'cccccccccccc', status: 301 }] } }), { entry: '1' }],
  'rule-pattern-long': [() => withFiles({ 'redirects.json': { rules: [{ pattern: `^/${'a'.repeat(600)}$`, to: '/x/', status: 301 }] } }), { entry: '1' }],
  'rule-twice': [() => withFiles({ 'redirects.json': { rules: [{ from: '/a/', to: '/x/', status: 301 }, { from: '/a', to: '/y/', status: 301 }] } }), { entry: '2' }],
  'rule-patterns': [() => withFiles({ 'redirects.json': { rules: Array.from({ length: 101 }, (_, i) => ({ pattern: `^/p${i}/(.*)$`, to: '/x/$1', status: 301 })) } }), { entry: '101' }],
  'rule-source': [() => withFiles({ 'redirects.json': { rules: [{ from: 'not a path', to: '/x/', status: 301 }] } }), { entry: '1' }],
  'released-shape': [() => withFiles({ 'redirects.json': { rules: [], released: { post: 'aaaaaaaaaaaa', address: '/a/' } } }), { setting: 'released' }],
  'released-entry': [() => withFiles({ 'redirects.json': { rules: [], released: [{ post: 'aaaaaaaaaaaa', address: '/a/' }, { post: 'aaaaaaaaaaaa', address: 'not a path' }] } }), { setting: 'released', entry: '2' }],
  'released-twice': [() => withFiles({ 'redirects.json': { rules: [], released: [{ post: 'aaaaaaaaaaaa', address: '/a/' }, { post: 'aaaaaaaaaaaa', address: '/a' }] } }), { setting: 'released', entry: '2' }],
  'rule-reserved': [() => withFiles({ 'redirects.json': { rules: [{ from: '/_konzilo/a/', to: '/x/', status: 301 }] } }), { entry: '1' }],
  'rule-admin': [() => withFiles({ 'redirects.json': { rules: [{ from: '/admin', to: '/x/', status: 301 }] } }), { entry: '1' }],
  'rule-parameters': [() => withFiles({ 'redirects.json': { rules: [{ from: `/a/?${Array.from({ length: 11 }, (_, i) => `p${i}=1`).join('&')}`, to: '/x/', status: 301 }] } }), { entry: '1' }],
  'rule-status': [() => withFiles({ 'redirects.json': { rules: [{ from: '/a/', to: '/x/', status: 200 }] } }), { entry: '1' }],
  'rule-target': [() => withFiles({ 'redirects.json': { rules: [{ from: '/a/', to: 'http://example.com/', status: 301 }] } }), { entry: '1' }],
  'rule-loop': [() => withFiles({ 'redirects.json': { rules: [{ from: '/a/', to: '/b/', status: 301 }, { from: '/b/', to: '/a/', status: 301 }] } }), { entry: '1' }],
  'rule-chain': [() => withFiles({ 'redirects.json': { rules: [{ from: '/a/', to: '/b/', status: 301 }, { from: '/b/', to: '/c/', status: 301 }] } }), { entry: '1' }, 'warning'],
  'rule-start': [() => withFiles({ 'redirects.json': { rules: [{ from: '/a/', to: '/', status: 301 }] } }), { entry: '1' }, 'warning'],
  'rule-post-off': [() => withFiles({ 'redirects.json': { rules: [{ from: '/a/', post: 'gone00000000', status: 301 }] } }), { file: 'redirects.json' }, 'warning'],
  'rule-shadowed': [() => withFiles({ 'articles/aaaaaaaaaaaa.md': article(), 'redirects.json': { rules: [{ from: '/an-article/', to: '/x/', status: 301 }] } }), { file: 'redirects.json' }, 'warning'],
  // The grammar of a pattern (format/patterns.js).
  'pattern-start': [() => withPattern('blog/(.*)$'), { entry: '1' }],
  'pattern-encoded': [() => withPattern('^/café/(.*)$'), { entry: '1' }],
  'pattern-character': [() => withPattern('^/a"b/(.*)$'), { entry: '1' }],
  'pattern-brace': [() => withPattern('^/a{x}/(.*)$'), { entry: '1' }],
  'pattern-repeat-most': [() => withPattern('^/a{1001}/(.*)$'), { entry: '1' }],
  'pattern-repeat-range': [() => withPattern('^/a{5,2}/(.*)$'), { entry: '1' }],
  'pattern-repeat-nothing': [() => withPattern('^*a/(.*)$'), { entry: '1' }],
  'pattern-repeat-counted': [() => withPattern('^/(a{2}){3}/(.*)$'), { entry: '1' }],
  'pattern-repeat-twice': [() => withPattern('^/a**/(.*)$'), { entry: '1' }],
  'pattern-lookaround': [() => withPattern('^/(?=a)(.*)$'), { entry: '1' }],
  'pattern-named-group': [() => withPattern('^/(?<rest>.*)$'), { entry: '1' }],
  'pattern-group-kind': [() => withPattern('^/(?i)(.*)$'), { entry: '1' }],
  'pattern-unopened': [() => withPattern('^/a)/(.*)$'), { entry: '1' }],
  'pattern-caret': [() => withPattern('^/a^/(.*)$'), { entry: '1' }],
  'pattern-escape-end': [() => withPattern('^/(.*)\\'), { entry: '1' }],
  'pattern-backreference': [() => withPattern('^/(a)/\\1$'), { entry: '1' }],
  'pattern-escape': [() => withPattern('^/\\q/(.*)$'), { entry: '1' }],
  'pattern-unclosed': [() => withPattern('^/(a/(.*)$'), { entry: '1' }],
  'pattern-class-unclosed': [() => withPattern('^/(.*)[a'), { entry: '1' }],
  'pattern-class-escape': [() => withPattern('^/[\\q]/(.*)$'), { entry: '1' }],
  'pattern-class-nested': [() => withPattern('^/[[:alpha:]]/(.*)$'), { entry: '1' }],
  'pattern-class-empty': [() => withPattern('^/[]a]/(.*)$'), { entry: '1' }],
  'pattern-class-range': [() => withPattern('^/[\\d-z]/(.*)$'), { entry: '1' }],
  'pattern-class-backwards': [() => withPattern('^/[z-a]/(.*)$'), { entry: '1' }],
  // A service an Admin declares in services.json (format/declared-services.js).
  'service-shape': [() => declaring('not a service'), { file: 'services.json', entry: '1' }],
  'service-id': [() => declaring(service({ id: 'Not an id' })), { setting: 'Not an id.id' }],
  'service-core': [() => declaring(service({ id: 'vimeo' })), { setting: 'vimeo.id' }],
  'service-twice': [() => declaring(service(), service({ name: 'Another' })), { setting: 'pixel.id' }],
  'service-name': [() => declaring(service({ name: ' ' })), { setting: 'pixel.name' }],
  'service-necessary': [() => declaring(service({ category: 'necessary' })), { setting: 'pixel.category' }],
  'service-category': [() => declaring(service({ category: 'advertising' })), { setting: 'pixel.category' }],
  'service-missing': [() => declaring(service({ category: undefined })), { setting: 'pixel.category' }],
  'service-provider': [() => declaring(service({ provider: 'P Inc' })), { setting: 'pixel.provider' }],
  'service-provider-name': [() => declaring(service({ provider: { ...PROVIDER, name: '' } })), { setting: 'pixel.provider.name' }],
  'service-country': [() => declaring(service({ provider: { ...PROVIDER, country: 'Ireland' } })), { setting: 'pixel.provider.country' }],
  'service-privacy-policy': [() => declaring(service({ provider: { ...PROVIDER, privacyPolicy: 'http://p.example.com/privacy' } })), { setting: 'pixel.provider.privacyPolicy' }],
  'service-provider-part': [() => declaring(service({ provider: { ...PROVIDER, email: 'p@example.com' } })), { setting: 'pixel.provider.email' }],
  'service-purpose': [() => declaring(service({ purpose: '' })), { setting: 'pixel.purpose' }],
  'service-storage': [() => declaring(service({ storage: 'a cookie' })), { setting: 'pixel.storage' }],
  'service-storage-item': [() => declaring(service({ storage: ['a cookie'] })), { setting: 'pixel.storage.1' }],
  'service-storage-name': [() => declaring(service({ storage: [{ ...STORED, name: '' }] })), { setting: 'pixel.storage.1.name' }],
  'service-storage-kind': [() => declaring(service({ storage: [{ ...STORED, kind: 'flash' }] })), { setting: 'pixel.storage.1.kind' }],
  'service-storage-lifetime': [() => declaring(service({ storage: [{ ...STORED, lifetime: 'forever' }] })), { setting: 'pixel.storage.1.lifetime' }],
  'service-storage-party': [() => declaring(service({ storage: [{ ...STORED, party: 'second' }] })), { setting: 'pixel.storage.1.party' }],
  'service-storage-part': [() => declaring(service({ storage: [{ ...STORED, domain: 'example.com' }] })), { setting: 'pixel.storage.1.domain' }],
  'service-transfers': [() => declaring(service({ transfers: 'US' })), { setting: 'pixel.transfers' }],
  'service-transfer': [() => declaring(service({ transfers: ['US'] })), { setting: 'pixel.transfers.1' }],
  'service-safeguards': [() => declaring(service({ transfers: [{ country: 'US', safeguards: ['trust'] }] })), { setting: 'pixel.transfers.1.safeguards' }],
  'service-transfer-part': [() => declaring(service({ transfers: [{ country: 'US', safeguards: ['scc'], since: 2020 }] })), { setting: 'pixel.transfers.1.since' }],
  'service-part': [() => declaring(service({ colour: 'red' })), { setting: 'pixel.colour' }],
  'service-hosts': [() => declaring(service({ hosts: 'https://pixel.example.com' })), { setting: 'pixel.hosts' }],
  'service-hosts-kind': [() => declaring(service({ hosts: { sockets: ['https://pixel.example.com'] } })), { setting: 'pixel.hosts.sockets' }],
  'service-hosts-list': [() => declaring(service({ hosts: { images: 'https://pixel.example.com' } })), { setting: 'pixel.hosts.images' }],
  'service-host-any': [() => hosting('*'), { setting: 'pixel.hosts.images.1' }],
  'service-host-http': [() => hosting('http://pixel.example.com'), { setting: 'pixel.hosts.images.1' }],
  'service-host-scheme': [() => hosting('ftp://pixel.example.com'), { setting: 'pixel.hosts.images.1' }],
  'service-host-https-alone': [() => hosting('https://'), { setting: 'pixel.hosts.images.1' }],
  'service-host-path': [() => hosting('https://pixel.example.com/count'), { setting: 'pixel.hosts.images.1' }],
  'service-host-query': [() => hosting('https://pixel.example.com?count'), { setting: 'pixel.hosts.images.1' }],
  'service-host-fragment': [() => hosting('https://pixel.example.com#count'), { setting: 'pixel.hosts.images.1' }],
  'service-host-user': [() => hosting('https://someone@pixel.example.com'), { setting: 'pixel.hosts.images.1' }],
  'service-host-port': [() => hosting('https://pixel.example.com:8443'), { setting: 'pixel.hosts.images.1' }],
  'service-host-letters': [() => hosting('https://bücher.example'), { setting: 'pixel.hosts.images.1' }],
  'service-host-wildcard': [() => hosting('https://pixel.*.example.com'), { setting: 'pixel.hosts.images.1' }],
  'service-host-name': [() => hosting('https://localhost'), { setting: 'pixel.hosts.images.1' }],
  'service-host-public': [() => hosting('https://*.co.uk'), { setting: 'pixel.hosts.images.1' }],
  'service-host-public-each': [() => hosting('https://*.kawasaki.jp'), { setting: 'pixel.hosts.images.1' }],
  'service-host-shared': [() => hosting('https://*.github.io'), { setting: 'pixel.hosts.images.1' }],
  'service-host-shared-each': [() => hosting('https://*.compute.amazonaws.com'), { setting: 'pixel.hosts.images.1' }],
  'service-host-admin': [() => hosting('https://admin.example.com', { adminHost: 'admin.example.com' }), { setting: 'pixel.hosts.images.1' }],
  'service-host-admin-under': [() => hosting('https://*.example.com', { adminHost: 'admin.example.com' }), { setting: 'pixel.hosts.images.1' }],
  'service-host-site': [() => hosting('https://www.example.com', { publicHosts: ['www.example.com'] }), { setting: 'pixel.hosts.images.1' }],
  'service-host-site-under': [() => hosting('https://*.example.com', { publicHosts: ['www.example.com'] }), { setting: 'pixel.hosts.images.1' }],
  'publisher-missing': [() => withFiles({}), { setting: 'search.publisher.name' }, 'warning'],
  'publisher-country-missing': [() => withFiles({ 'settings.json': { ...settled, search: { publisher: { name: 'The Lantern AB', street: 'Quay 1' } } } }), { setting: 'search.publisher.country' }, 'warning'],
  'schema-not-offered': [() => withFiles({ 'settings.json': { ...settled, search: { types: { brief: { schema: 'WebPage' } } } } }), { setting: 'search.types.brief.schema' }, 'warning'],
  'legal-missing': [() => withFiles({ 'articles/aaaaaaaaaaaa.md': article({}, 'https://vimeo.com/76979871') }), { setting: 'legalPages.privacyPolicy' }, 'warning'],
  'key-undeclared': [() => onePost({ colour: 'red' }), { file: 'articles/aaaaaaaaaaaa.md', values: { key: 'colour' } }, 'warning'],
  'value-moment': [() => withDataset('2026-11-03,12,soon,Low'), ofDataset({ row: '2026-11-03', line: 2, column: { name: 'at', label: 'At' } })],
  'dataset-quote': [() => withDataset('2026-11-03,12,,"Low'), ofDataset({ line: 2 })],
  'dataset-semicolons': [() => run({ [DATASET]: 'date;close;at;note\n2026-11-03;12,5;;Low\n' }, { language: 'en_GB', types: { note }, datasets: { prices: pricesDataset } }), ofDataset({ line: 1 })],
  'dataset-line-break': [() => withDataset('2026-11-03,12,,"Low', 'and high"'), ofDataset({ row: '2026-11-03', line: 2, column: { name: 'note', label: 'Note' } })],
  'dataset-required': [() => withDataset('2026-11-03,,,Low'), ofDataset({ row: '2026-11-03', line: 2, column: { name: 'close', label: 'Close' } })],
  'dataset-translation': [() => withDatasetInTwo('2026-11-03,12,,Low,'), ofDataset({ row: '2026-11-03', line: 2, column: { name: 'note', label: 'Note' }, values: { language: { language: 'sv-SE' } } })],
  'dataset-column-undeclared': [() => run({ [DATASET]: 'date,close,at,note,open\n' }, { language: 'en_GB', types: { note }, datasets: { prices: pricesDataset } }), ofDataset({ line: 1, values: { column: 'open' } })],
  'dataset-column-missing': [() => run({ [DATASET]: 'date,close,at\n' }, { language: 'en_GB', types: { note }, datasets: { prices: pricesDataset } }), ofDataset({ line: 1, column: { name: 'note', label: 'Note' } })],
  'dataset-column-twice': [() => run({ [DATASET]: 'date,close,at,note,date\n' }, { language: 'en_GB', types: { note }, datasets: { prices: pricesDataset } }), ofDataset({ line: 1, column: { name: 'date', label: 'Date' } })],
  'dataset-row-width': [() => withDataset('2026-11-03,12'), ofDataset({ row: '2026-11-03', line: 2, values: { values: 2, columns: 4 } })],
  'dataset-key-twice': [() => withDataset('2026-11-03,12,,Low', '2026-11-03,13,,High'), ofDataset({ row: '2026-11-03', line: 3, values: { line: 2 } })],
  'dataset-rows': [() => withDataset(...Array.from({ length: 100_001 }, (_, i) => `${new Date(Date.UTC(2000, 0, 1) + i * 86_400_000).toISOString().slice(0, 10)},1,,x`)), ofDataset({ values: { rows: { number: 100_001 }, most: { number: 100_000 } } })],
  'dataset-bytes': [() => withDataset(...Array.from({ length: 1_100 }, (_, i) => `${new Date(Date.UTC(2000, 0, 1) + i * 86_400_000).toISOString().slice(0, 10)},1,,${'x'.repeat(10_000)}`)), ofDataset({})],
  'dataset-state-source': [() => fromSource('date,close,at,note,_status'), ofDataset({ line: 1, column: { name: '_status' }, values: { column: '_status' } })],
  'row-status': [() => withStates('2026-11-03,12,,Low,perhaps,'), ofDataset({ row: '2026-11-03', line: 2, column: { name: '_status' }, values: { status: 'perhaps' } })],
  'row-scheduled-date': [() => withStates('2026-11-03,12,,Low,scheduled,'), ofDataset({ row: '2026-11-03', line: 2, column: { name: '_date' } })],
  'row-scheduled-passed': [() => withStates('2026-11-03,12,,Low,scheduled,2026-01-01T00:00:00Z'), ofDataset({ row: '2026-11-03', column: { name: '_date' }, values: { moment: { moment: '2026-01-01T00:00:00Z' } } }), 'warning'],
  'dataset-name': [() => run({ 'notes/aaaaaaaaaaaa.md': sourcePost({ title: 'Prices', status: 'published' }, '::site-chart{dataset="price"}') }, { language: 'en_GB', types: { note: { ...note, elements: ['paragraph', 'site-chart'] } }, components: { 'site-chart': { label: 'Chart', form: 'leaf', body: 'none', attributes: { dataset: { type: 'dataset', label: 'Dataset', required: true } } } }, datasets: { prices: pricesDataset } }), inBlock('site-chart')],
  'component-hero-surface': ofSetting('hero', 'surface', 'plaid'),
  'component-hero-height': ofSetting('hero', 'height', 'tall'),
  'component-hero-logo-colors': ofSetting('hero', 'logoColors', 'two'),
  'component-section-surface': ofSetting('section', 'surface', 'plaid'),
  'component-section-anchor': ofSetting('section', 'anchor', 'Opening Hours'),
  'component-section-body': ofSetting('section', 'body', 'rows'),
  'component-section-align': ofSetting('section', 'align', 'middle'),
  'component-section-type': ofSetting('section', 'type', 'banner'),
  'component-aside-anchor': ofSetting('aside', 'anchor', 'In Short'),
  'component-callout-status': ofSetting('callout', 'status', 'danger'),
  'component-callout-style': ofSetting('callout', 'style', 'dashed'),
  'component-list-type': ofSetting('list', 'type', 'numbers'),
  'component-list-markers': ofSetting('list', 'markers', 'stars'),
  'component-list-colors': ofSetting('list', 'colors', 'two'),
  'component-cards-type': ofSetting('cards', 'type', 'team'),
  'component-cards-markers': ofSetting('cards', 'markers', 'years'),
  'component-cards-picture': ofSetting('cards', 'picture', 'above'),
  'component-cards-symbol': ofSetting('cards', 'symbol', 'corner'),
  'component-accordion-first': ofSetting('accordion', 'first', 'ajar'),
  'component-accordion-expand': ofSetting('accordion', 'expand', 'three'),
  'dataset-no-status': [() => run({ [DATASET]: 'date,close,at,note\n2026-11-03,12,,Low\n' }, { language: 'en_GB', types: { note }, datasets: { prices: pricesDataset } }), ofDataset({}), 'warning'],
  'dataset-undeclared': [() => run({ 'datasets/other.csv': 'a\n1\n' }, { language: 'en_GB', types: { note } }), { file: 'datasets/other.csv', values: { dataset: 'other' } }, 'warning'],
  'dataset-file-name': [() => run({ 'datasets/Other.csv': 'a\n1\n' }, { language: 'en_GB', types: { note } }), { file: 'datasets/Other.csv', values: { dataset: 'Other' } }, 'warning'],
};

// What the seam says, which a test of its own holds (intake-images.test.js).
const inSeam = new Set(['image-moving', 'image-kind', 'image-large', 'image-broken', 'image-pixels', 'image-heavy', 'image-pointer', 'svg', 'svg-heavy']);
// What a design is refused by, which is about no post or file of the intake's: a test of its own has
// a case for each (design-refusals.test.js).
const ofDesign = (name) => name.startsWith('refusal.design-');

// The refusals and warnings the catalogues name, by the words' key in each area: each text that
// is no part of another, as `refusal.heading-level.short` is of `refusal.heading-level`.
const partOf = (name) => PARTS.map((part) => `.${part}`).filter((end) => name.endsWith(end)).map((end) => name.slice(0, -end.length)).find((whole) => Object.hasOwn(CATALOGUES.en, whole));
const named = Object.keys(CATALOGUES.en).filter((name) => /^(?:refusal|warning)\./.test(name) && partOf(name) === undefined);
const nameOf = (key, kind) => `${kind}.${key}`;

test('every refusal and warning of the catalogues has its case', () => {
  const covered = Object.entries(cases).map(([key, [, , kind = 'refusal']]) => nameOf(key, kind));
  assert.deepEqual(named.filter((name) => !covered.includes(name) && !inSeam.has(name.replace(/^\w+\./, '')) && !ofDesign(name)), []);
  assert.deepEqual(covered.filter((name) => !named.includes(name)), []);
});

// The values a reason is given in quotation marks of their own, as JSON writes a text.
const codeQuoted = (value) => (typeof value === 'string' ? (/^".*"$/s.test(value) ? [value] : []) : value && typeof value === 'object' ? Object.values(value).flatMap(codeQuoted) : []);

const asPattern = (words) => new RegExp(`^${words.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\\\{\w+\\\}/g, '[\\s\\S]*')}$`);

for (const [key, [make, about, kind = 'refusal']] of Object.entries(cases)) {
  const name = nameOf(key, kind);
  test(`${key}: ${(CATALOGUES.en[name] ?? '').slice(0, 70)}`, () => {
    const result = make();
    const list = kind === 'warning' ? result.warnings : result.refusals;
    const found = list.find((one) => one.name === name);
    assert.ok(found, `no such ${kind} in ${JSON.stringify([...(result.refusals ?? []), ...(result.warnings ?? [])].map((one) => one.name ?? one.reason ?? one))}`);
    // The command line's words are British English, and each interface language has its own.
    assert.match(found.reason, asPattern(CATALOGUES.en[name]));
    // A value is quoted by the words, in each language's own marks, never by the code.
    assert.deepEqual(codeQuoted(found.values), [], JSON.stringify(found.values));
    assert.equal(reasonIn('en', found), found.reason);
    assert.match(reasonIn('sv', found), asPattern(CATALOGUES.sv[name]));
    assert.equal(messageIn('en', found), found.message);
    assert.deepEqual(JSON.parse(JSON.stringify(found)), found, 'it travels as JSON');
    for (const [part, value] of Object.entries(about)) {
      if (part === 'block') assert.equal(found.block?.name, value, JSON.stringify(found));
      else if (part === 'field') assert.equal(found.field?.name, value, JSON.stringify(found));
      else if (value === true) assert.ok(found[part] !== undefined, `names no ${part}: ${JSON.stringify(found)}`);
      else assert.deepEqual(found[part], value, JSON.stringify(found));
    }
  });
}

// A build's record holds each as it is made, and the version before reads it there where an update is
// undone (ADR 0013), so each kind of value a reason is given is one it can show too.
test('every refusal and warning is said by the version before too, by what the build\'s record holds of it, as this one says it', async () => {
  const folder = mkdtempSync(join(tmpdir(), `konzilo-refusals-${process.pid}-`));
  try {
    const { messageIn: before } = await lastRelease(folder)('src/refusals.js');
    for (const [key, [make, , kind = 'refusal']] of Object.entries(cases)) {
      const { refusals = [], warnings = [] } = make();
      const found = (kind === 'warning' ? warnings : refusals).find((one) => one.name === nameOf(key, kind));
      const held = JSON.stringify(found, carryingWords);
      for (const language of Object.keys(CATALOGUES)) assert.equal(before(language, JSON.parse(held)), messageIn(language, found), `${language} ${key}`);
      assert.deepEqual(withoutWords(JSON.parse(held)), JSON.parse(JSON.stringify(found)), `${key}, as this version reads it again`);
    }
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

// A refusal of the body check is told in three parts where there is room for them, in a block's
// form: a short name of a few words, what is wrong, and what to do, each a text of the catalogues
// by the refusal's name, `refusal.heading-level.short`, `….what` and `….how`, filled with the
// refusal's values (ADR 0066). The one sentence stays what the command line, the build log and
// the publish status say.
const placeholdersOf = (words) => [...words.matchAll(/\{(\w+)\}/g)].map(([, one]) => one);

// A refusal's three parts in each catalogue, held to their form: every placeholder a value the
// refusal carries; a short name of a few words that begins with a capital or a value and ends
// without a full stop; and what is wrong and what to do as sentences of their own.
function assertToldInParts(found) {
  for (const language of Object.keys(CATALOGUES)) {
    const parts = partsIn(language, found);
    assert.ok(parts, `${language} ${found.name} has no three parts`);
    assert.deepEqual(Object.keys(parts), ['short', 'what', 'how']);
    for (const part of PARTS) {
      const words = CATALOGUES[language][`${found.name}.${part}`];
      assert.deepEqual(placeholdersOf(words).filter((one) => !Object.hasOwn(found.values, one)), [], `${language} ${found.name}.${part}`);
      assert.equal(typeof parts[part], 'string');
      assert.doesNotMatch(parts[part], /undefined|\[object/, `${language} ${found.name}.${part}`);
    }
    const short = CATALOGUES[language][`${found.name}.short`];
    assert.match(short, /^[\p{Lu}{‘”<:]/u, `${language} ${found.name}.short begins with a capital`);
    assert.doesNotMatch(short, /[.;:]$/, `${language} ${found.name}.short`);
    assert.ok(short.split(/\s+/).length <= 8, `${language} ${found.name}.short is a few words: ${short}`);
    for (const part of ['what', 'how']) {
      const words = CATALOGUES[language][`${found.name}.${part}`];
      assert.match(words, /^[\p{Lu}{‘”]/u, `${language} ${found.name}.${part} begins with a capital`);
      assert.match(words, /\.$/, `${language} ${found.name}.${part} ends its sentence`);
    }
  }
}

// What a body's image and its link to a document are refused for by what they name, as a field
// that names the same is, and an address no embed can have: each stands on its block then.
const alsoInBodies = {
  'embed-address': () => refusalOf({ file: 'pages/x.md', reason: embedOf('https://[', rules).reason }),
  'image-gone': () => run({ 'articles/aaaaaaaaaaaa.md': article({}, '![An image](/media/gone.png)'), 'settings.json': settled }, site, { images: () => null }).refusals[0],
  'image-small': () => run({ 'articles/aaaaaaaaaaaa.md': article({}, '![An image](/media/a.png)'), 'settings.json': settled }, site, { images: namedImages({ width: 100, height: 100 }) }).refusals[0],
  ...Object.fromEntries([
    ['image-kind', { kind: say('about.image-format', { format: 'GIF' }) }],
    ['image-moving', {}],
    ['image-large', {}],
    ['image-broken', {}],
    ['image-pixels', { pixels: { number: 300 }, most: { number: 268 } }],
    ['image-heavy', {}],
    ['image-pointer', {}],
    ['svg', { what: say('about.svg-script') }],
    ['svg-heavy', {}],
  ].map(([key, values]) => [key, () => run({ 'articles/aaaaaaaaaaaa.md': article({}, '![An image](/media/a.png)'), 'settings.json': settled }, site, { images: () => ({ reason: say(`refusal.${key}`, values) }) }).refusals[0]])),
  ...Object.fromEntries(Object.keys(cases).filter((key) => /^document-/.test(key)).map((key) => [key, () => {
    const found = cases[key][0]().refusals.find((one) => one.name === `refusal.${key}`);
    return { ...found, block: { path: '1', name: 'paragraph' } };
  }])),
};

test('every refusal the body check gives is told in three parts, in British English and Swedish', () => {
  const told = [];
  for (const [key, [make, , kind = 'refusal']] of Object.entries(cases)) {
    if (kind !== 'refusal') continue;
    const found = make().refusals.find((one) => one.name === nameOf(key, kind));
    if (!found?.block) continue;
    assertToldInParts(found);
    told.push(found.name);
  }
  for (const [key, make] of Object.entries(alsoInBodies)) {
    const found = make();
    assert.equal(found?.name, `refusal.${key}`);
    if (key !== 'embed-address') assert.ok(found.block, `${key} stands on a block`);
    assertToldInParts(found);
    told.push(found.name);
  }
  assert.ok(told.length > 120, String(told.length));
  // A text of three parts is a refusal's the body check gives, and no other's.
  const parted = Object.keys(CATALOGUES.en).filter((name) => /^refusal\./.test(name) && partOf(name) !== undefined).map(partOf);
  assert.deepEqual([...new Set(parted)].filter((name) => !told.includes(name)), [], 'parts of a refusal no body gives');
  for (const name of new Set(parted)) assert.equal(parted.filter((one) => one === name).length, PARTS.length, name);
});

test('a link in a body to a document whose file is gone stands on its block, and is told in three parts', () => {
  const { refusals } = withDocument({ documents: () => null, more: { 'reports/aaaaaaaaaaaa.md': sourcePost({ title: 'A report', slug: 'a-report', status: 'published' }, 'See [the report](konzilo:d0c000000001).') } });
  assert.deepEqual(refusals.map((one) => [one.name, one.block]), [['refusal.document-original', { path: '1', name: 'paragraph' }]]);
  assert.deepEqual(partsIn('en', refusals[0]), {
    short: 'The document’s file is gone',
    what: 'The file of the document Annual report, annual-report.pdf, is gone.',
    how: 'Upload it again in the document library.',
  });
});

test('a refusal that stands on no block, one in a site\'s own words and one by a name the catalogues lack have no three parts', () => {
  const [status] = onePost({ status: 'perhaps' }).refusals;
  assert.equal(partsIn('en', status), null);
  assert.equal(partsIn('en', { reason: 'words of the site\'s own check' }), null);
  assert.equal(partsIn('sv', { name: 'refusal.of-another-version', values: {} }), null);
  assert.equal(partsIn('en', null), null);
});

test('a refusal in the body is told in three parts in each interface language, beside its one sentence', () => {
  const [heading] = inArticle('# A title').refusals;
  assert.deepEqual(partsIn('en', heading), {
    short: 'Heading on level 1',
    what: 'The heading is on level 1, which the site cannot publish: the post’s title is its level 1.',
    how: 'Put the heading on a level from 2 to 6.',
  });
  assert.deepEqual(partsIn('sv', heading), {
    short: 'Rubrik på nivå 1',
    what: 'Rubriken är på nivå 1, som webbplatsen inte kan publicera: inläggets titel är dess nivå 1.',
    how: 'Lägg rubriken på en nivå från 2 till 6.',
  });
  assert.equal(heading.reason, 'the site cannot publish a heading at level 1: the post’s title is its level 1; use a level from 2 to 6');
  // The parts fill a value as the sentence does: a label by language, a list in the language's own words.
  const [form] = inArticle('::form{name="order"}').refusals;
  assert.equal(partsIn('sv', form).what, 'Webbplatsen har inget formulär som heter ”order”. Den har ”contact” och ”booking”.');
  // A short name in Swedish says who does not take a thing, which a bare passive does not.
  assert.equal(partsIn('sv', alsoInBodies['document-kind']()).short, 'Dokument av en typ webbplatsen inte tar emot');
});

// A refusal or a warning that names a language names it as an editor meets it, in each interface
// language, never by its tag.
test('a term\'s, a field\'s and a setting\'s refusals and warnings name a language by its name, never its tag', () => {
  for (const [key, kind] of [['term-main', 'refusal'], ['term-differs', 'refusal'], ['term-alt-translation', 'warning'], ['term-image-differs', 'warning'], ['term-focal-point-differs', 'warning'], ['alike-differs', 'warning'], ['translation-lacks', 'warning'], ['setting-translation', 'warning'], ['setting-insert-translation', 'warning'], ['field-post-language', 'warning'], ['field-post-translation', 'warning']]) {
    const result = cases[key][0]();
    const found = (kind === 'warning' ? result.warnings : result.refusals).find((one) => one.name === nameOf(key, kind));
    assert.doesNotMatch(found.reason, /\b[a-z]{2}[-_][A-Z]{2}\b/, key);
    assert.match(found.reason, /English \(UK\)|Swedish \(Sweden\)/, key);
    assert.match(reasonIn('sv', found), /engelska \(Storbritannien\)|svenska \(Sverige\)/, key);
  }
});

// Why a rule cannot answer with its target, which `refusal.rule-target` gives by a name of its
// own, `about.target-…`: an exact rule's target, and a pattern's.
const targets = {
  'target-missing': { from: '/a/', status: 301 },
  'target-browser': { from: '/a/', to: 'https://example.com/a b', status: 301 },
  'target-unreadable': { from: '/a/', to: 'https://[example]/', status: 301 },
  'target-site': { from: '/a/', to: 'https://someone@example.com/', status: 301 },
  'target-form': { from: '/a/', to: 'http://example.com/', status: 301 },
  'target-group-none': { pattern: '^/a/.*$', to: '/x/$1', status: 301 },
  'target-group-one': { pattern: '^/a/(.*)$', to: '/x/$2', status: 301 },
  'target-groups': { pattern: '^/a/(.*)/(.*)$', to: '/x/$3', status: 301 },
  'target-group-host': { pattern: '^/a/(.*)$', to: 'https://$1.example.com/', status: 301 },
  'target-loop': { pattern: '^/a/(.*)$', to: '/a/b/$1', status: 301 },
};

test('every reason a rule\'s target is refused for has its case', () => {
  const inCatalogue = Object.keys(CATALOGUES.en).filter((name) => name.startsWith('about.target-')).map((name) => name.slice('about.'.length));
  assert.deepEqual(inCatalogue.sort(), Object.keys(targets).sort());
});

for (const [key, rule] of Object.entries(targets)) {
  test(`a rule's target, ${key}: ${CATALOGUES.en[`about.${key}`] ?? ''}`, () => {
    const found = withRule(rule).refusals.find((one) => one.name === 'refusal.rule-target');
    assert.ok(found, JSON.stringify(withRule(rule).refusals));
    assert.equal(found.values.reason.name, `about.${key}`);
    assert.equal(found.values.source, rule.from ?? rule.pattern);
    const words = (language) => CATALOGUES[language]['refusal.rule-target'].replace('{reason}', CATALOGUES[language][`about.${key}`]);
    assert.match(found.reason, asPattern(words('en')));
    assert.match(reasonIn('sv', found), asPattern(words('sv')));
    assert.deepEqual(JSON.parse(JSON.stringify(found)), found, 'it travels as JSON');
  });
}

test('a pattern\'s answer is refused in the words of an exact rule\'s', () => {
  const status = withRule({ pattern: '^/a/(.*)$', to: '/x/$1', status: 200 }).refusals[0];
  assert.equal(status.name, 'refusal.rule-status');
  assert.equal(status.reason, 'the rule from ^/a/(.*)$ cannot answer ‘200’: it answers ‘301’, ‘302’, ‘307’, ‘308’, ‘404’ or ‘410’');
  const gone = withRule({ pattern: '^/a/(.*)$', to: '/x/$1', status: 410 }).refusals[0];
  assert.equal(gone.reason, 'the rule from ^/a/(.*)$ cannot answer so: a 410 answers without a target');
  assert.equal(reasonIn('sv', gone), 'regeln från ^/a/(.*)$ kan inte svara så: en 410 svarar utan mål');
});

test('a pattern\'s grammar and a declared service\'s problem are named in each interface language', () => {
  const [lookaround] = withPattern('^/(?=a)(.*)$').refusals;
  assert.equal(lookaround.reason, 'the pattern ^/(?=a)(.*)$ holds lookaround, which RE2 has not');
  assert.equal(reasonIn('sv', lookaround), 'mönstret ^/(?=a)(.*)$ innehåller lookaround, som RE2 saknar');
  assert.equal(messageIn('en', lookaround), 'The file redirects.json, entry 1: the pattern ^/(?=a)(.*)$ holds lookaround, which RE2 has not');
  const [kind] = declaring(service({ storage: [{ ...STORED, kind: 'flash' }] })).refusals;
  assert.equal(kind.reason, '‘flash’ is no kind of storage; the kinds are ‘cookie’, ‘localStorage’, ‘sessionStorage’ and ‘other’');
  assert.equal(reasonIn('sv', kind), '”flash” är ingen typ av lagring; typerna är ”cookie”, ”localStorage”, ”sessionStorage” och ”other”');
  assert.equal(messageIn('sv', kind), 'Filen services.json, inställningen pixel.storage.1.kind: ”flash” är ingen typ av lagring; typerna är ”cookie”, ”localStorage”, ”sessionStorage” och ”other”');
});

test('names a site\'s own label given by language in the language a refusal is shown in, British English on the command line', () => {
  const byLanguage = {
    ...site,
    language: 'sv_SE',
    types: { ...site.types, note: { ...site.types.note, plural: { en: 'Notes', sv: 'Anteckningar' } } },
    taxonomies: { ...site.taxonomies, category: { ...site.taxonomies.category, plural: { en: 'Categories', sv: 'Kategorier' } } },
  };
  const { refusals } = run({
    'settings.json': settled,
    'notes/nnnnnnnnnnnn.md': sourcePost({ title: 'A note', slug: 'a-note', status: 'published' }, 'Text.'),
    'articles/aaaaaaaaaaaa.md': article({ categories: ['aaaaaaaaaaaa', 'bbbbbbbbbbbb', 'cccccccccccc'] }),
    'articles/bbbbbbbbbbbb.md': article({ slug: 'another' }, 'A [note](konzilo:nnnnnnnnnnnn).'),
  }, byLanguage);
  const reasons = refusals.map((one) => one.reason);
  assert.ok(reasons.includes('a post takes at most 2 of its categories; choose fewer'), reasons.join('\n'));
  assert.ok(reasons.some((reason) => reason.includes('and notes have no page of their own')), reasons.join('\n'));

  // And in the editor's interface language, the post and the field it names with it.
  const most = refusals.find((one) => one.name === 'refusal.terms-most');
  assert.deepEqual(most.values, { most: 2, plural: { label: { en: 'Categories', sv: 'Kategorier' } } });
  assert.equal(reasonIn('sv', most), 'ett inlägg tar högst 2 av sina kategorier; välj färre');
  assert.equal(messageIn('sv', most), 'Inlägget "An article" (story, aaaaaaaaaaaa), fältet Kategorier: ett inlägg tar högst 2 av sina kategorier; välj färre');
  assert.equal(messageIn('en', most), 'The story ‘An article’ (aaaaaaaaaaaa), the field Categories: a post takes at most 2 of its categories; choose fewer');
  const note = refusals.find((one) => one.name === 'refusal.reference-no-address');
  assert.match(reasonIn('sv', note), /och anteckningar har ingen egen sida/);
});

// An editor reads a field as the form shows it, by its label in the interface language, which
// names it, as it stands in the form; the command line reads the British English (ADR 0066).
test('names a field by its label, the core\'s or the site\'s own, in each interface language, and in British English on the command line', () => {
  const shown = (refusal) => [placeIn('en', refusal), placeIn('sv', refusal), reasonIn('sv', refusal)];
  const title = onePost({ title: '' }).refusals.find((one) => one.name === 'refusal.title-empty');
  assert.deepEqual(title.field, { name: 'title', label: { en: 'Title', sv: 'Titel' } });
  assert.deepEqual(shown(title).slice(0, 2), ['the field Title', 'fältet Titel']);
  assert.match(title.message, /, the field Title: /);
  const moment = onePost({ date: 'soon' }).refusals.find((one) => one.name === 'refusal.field-moment');
  assert.deepEqual(shown(moment), ['the field Date', 'fältet Datum', 'webbplatsen kan inte publicera "soon" som datum och tid i fältet Datum; välj en']);
  assert.equal(moment.reason, 'the site cannot publish ‘soon’ as a date and time in the field Date; choose one');
  const canonical = onePost({ search: { canonical: 'the-original/' } }).refusals[0];
  assert.deepEqual(shown(canonical).slice(0, 2), ['the field Search: Canonical address', 'fältet Sök: Kanonisk adress']);
  const excerpt = onePost({ excerpt: 'An <em>excerpt</em>' }).refusals.find((one) => one.name === 'refusal.field-markup');
  assert.deepEqual(shown(excerpt), ['the field Excerpt', 'fältet Utdrag', 'webbplatsen kan inte publicera fältet Utdrag med HTML i; skriv det som vanlig text']);
  const own = withFiles({ 'articles/aaaaaaaaaaaa.md': article({ readingTime: { a: 1 } }) }).refusals.find((one) => one.name === 'refusal.field-value');
  assert.deepEqual(shown(own), ['the field Reading time', 'fältet Reading time', 'webbplatsen kan inte publicera detta i fältet Reading time']);
  const brief = withFiles({ 'briefs/aaaaaaaaaaaa.md': sourcePost({ title: 'B', slug: 'b', status: 'published', excerpt: 'E', image: { src: '/media/a.png', alt: 'A' } }) }).refusals.find((one) => one.name === 'refusal.field-required');
  assert.deepEqual(shown(brief), ['the field Tags', 'fältet Tags', 'webbplatsen kan inte publicera ett inlägg utan fältet Tags; fyll i det']);
  // The other addresses' label stands in Sveltia's phrases with a small letter; as a name, it
  // is as the form's heading shows it. A type's plural there describes, with a small letter.
  const other = withFiles({ 'notes/aaaaaaaaaaaa.md': sourcePost({ title: 'N', slug: 'n', status: 'published', otherAddresses: [{ address: '/x/' }] }) }).refusals.find((one) => one.name === 'refusal.other-no-address');
  assert.deepEqual(shown(other), ['the field Other addresses', 'fältet Andra adresser', 'notes har ingen egen sida, så de tar inga andra adresser; ta bort dem']);
});

test('a feed a refusal names is named in each interface language', () => {
  const feed = onePost({ slug: 'feed' }).refusals.find((one) => one.name === 'refusal.address-feed');
  assert.equal(feed.reason, 'the address /feed/ is the feed of articles; change this post’s slug');
  assert.equal(reasonIn('sv', feed), 'adressen /feed/ är flödet för articles; ändra det här inläggets slug');
});

test('a refusal in the body names its block in each interface language', () => {
  const [heading] = inArticle('# A title').refusals;
  assert.equal(heading.name, 'refusal.heading-level');
  assert.equal(heading.reason, 'the site cannot publish a heading at level 1: the post’s title is its level 1; use a level from 2 to 6');
  assert.equal(reasonIn('sv', heading), 'webbplatsen kan inte publicera en rubrik på nivå 1: inläggets titel är dess nivå 1; använd en nivå från 2 till 6');
  assert.equal(messageIn('sv', heading), `Inlägget "An article" (story, aaaaaaaaaaaa), block 1 (heading), rad ${heading.line}: ${reasonIn('sv', heading)}`);
});

// What the rule data holds in its elements: a directive's refusals, and a link's.
const body = (text) => inArticle(text).refusals.map((one) => one.reason);

test('a link\'s target and rel are refused in their own words', () => {
  assert.deepEqual(body('<a href="/x/" target="_self">A link</a> here'), ['the site cannot publish a link that opens anywhere but a new tab (target ‘_self’)']);
  assert.deepEqual(body('<a href="/x/" rel="me">A link</a> here'), ['the site cannot publish a link with the rel value ‘me’; a link’s rel may hold ‘noreferrer’, ‘noopener’, ‘nofollow’, ‘sponsored’ and ‘ugc’, each once']);
  assert.deepEqual(body('<a href="/x/" rel="ugc ugc">A link</a> here'), ['the site cannot publish a link with the rel value ‘ugc ugc’; a link’s rel may hold ‘noreferrer’, ‘noopener’, ‘nofollow’, ‘sponsored’ and ‘ugc’, each once']);
  const [rel] = inArticle('<a href="/x/" rel="me">A link</a> here').refusals;
  assert.equal(reasonIn('sv', rel), 'webbplatsen kan inte publicera en länk med rel-värdet "me"; en länks rel får innehålla ”noreferrer”, ”noopener”, ”nofollow”, ”sponsored” och ”ugc”, vart och ett en gång');
});

// Each value a list of allowed values names is quoted as a value, in each language's marks.
test('a list of allowed values quotes each value in the language\'s marks', () => {
  const [choice] = inArticle('::post-list{type="story" presentation="cards" size="huge" heading="H"}').refusals;
  assert.equal(choice.reason, 'the option ‘size’ is one of ‘small’ or ‘large’, not ‘huge’');
  assert.equal(reasonIn('sv', choice), 'alternativet ”size” är ett av ”small” eller ”large”, inte ”huge”');
  const [where] = inArticle('::post-list{type="story" presentation="list" where="tone=quiet"}').refusals;
  assert.equal(where.reason, 'the field ‘tone’ is one of ‘calm’ or ‘loud’, not ‘quiet’');
  const [kind] = declaring(service({ storage: [{ ...STORED, kind: 'flash' }] })).refusals;
  assert.equal(kind.reason, '‘flash’ is no kind of storage; the kinds are ‘cookie’, ‘localStorage’, ‘sessionStorage’ and ‘other’');
  assert.equal(reasonIn('sv', kind), '”flash” är ingen typ av lagring; typerna är ”cookie”, ”localStorage”, ”sessionStorage” och ”other”');
});

test('a declared service\'s missing value is named as missing, not quoted as a value', () => {
  const [category, kind] = declaring(service({ category: null, storage: [{ ...STORED, kind: undefined }] })).refusals;
  assert.equal(category.message, 'The file services.json, the setting pixel.category: is missing; fill it in');
  assert.equal(messageIn('sv', kind), 'Filen services.json, inställningen pixel.storage.1.kind: saknas; fyll i det');
});

test('a form the site no longer offers, and a second list with pages', () => {
  assert.deepEqual(body('::form{name="order"}'), ['the site declares no form ‘order’; it declares ‘contact’ and ‘booking’']);
  assert.deepEqual(body('::post-list{type="story" pages="true" presentation="list"}\n\n::post-list{type="story" pages="true" presentation="list"}'), ['the site cannot publish a second list with pages of its own; turn off Pages in one of them']);
});

test('a list with pages of its own shown on its first page alone is refused, naming the setting', () => {
  assert.deepEqual(body('::post-list{type="story" pages="true" firstPage="true" presentation="list"}'), ['a list with pages of its own has later pages, so it cannot be shown on the first page alone; take out the setting ‘firstPage’']);
  const [refused] = inArticle('::post-list{type="story" pages="true" firstPage="true" presentation="list"}').refusals;
  assert.equal(reasonIn('sv', refused), 'en lista med egna sidor har senare sidor, så den kan inte visas enbart på första sidan; ta bort inställningen "firstPage"');
  assert.deepEqual(body('::post-list{type="story" firstPage="true" presentation="list"}\n\n::post-list{type="story" pages="true" presentation="list"}'), []);
});

test('a form\'s button text is an editor\'s where the form allows it, and refused where it does not, or where it is empty', () => {
  assert.deepEqual(body('::form{name="booking" button="Book the assessment"}'), []);
  const { files } = inArticle('::form{name="booking" button="Book the assessment"}');
  assert.match(files.find(({ path }) => path === 'articles/an-article.md').contents, /^::form\{name="booking" button="Book the assessment"\}$/m);
  assert.deepEqual(body('::form{button="Write to us" name="contact"}'), ['the form ‘contact’ keeps its own button text, which an editor may not change; take out the setting ‘button’']);
  const [refused] = inArticle('::form{name="contact" button="Write to us"}').refusals;
  assert.equal(reasonIn('sv', refused), 'formuläret "contact" behåller sin egen knapptext, som en redaktör inte får ändra; ta bort inställningen "button"');
  assert.deepEqual(body('::form{name="booking" button=" "}'), ['the site cannot publish the setting ‘button’ with the value ‘ ’; choose another']);
  // A form the site does not declare is refused for that alone.
  assert.deepEqual(body('::form{name="order" button="Order"}'), ['the site declares no form ‘order’; it declares ‘contact’ and ‘booking’']);
});

test('an embed the rule data does not take is refused in its words', () => {
  assert.match(body('https://example.com/video')[0], /^the site cannot embed content from example\.com; it embeds content from YouTube, Vimeo/);
  assert.match(body('https://www.youtube.com/channel/x')[0], /^the site cannot embed this address from YouTube; use the address of a video or a playlist/);
});

test('names every problem in a post, in the order of its blocks', () => {
  const { refusals } = inArticle('# One\n\n- Two\n\n  three\n\n<div>Four</div>\n\n> ```\n> five\n> ```');
  assert.deepEqual(refusals.map(({ block, line }) => [block.path, block.name, line]), [
    ['1', 'heading', 7],
    ['2.1', 'list', 9],
    ['3', 'paragraph', 13],
    ['4.1', 'quote', 15],
  ]);
  for (const refusal of refusals) {
    assert.deepEqual(refusal.post, { id: 'aaaaaaaaaaaa', type: 'story', title: 'An article' });
    assert.match(refusal.message, /^The story ‘An article’ \(aaaaaaaaaaaa\), block /);
  }
});

test('a refused post leaves the rest of the site as it is', () => {
  const { refusals, files } = withFiles({
    'articles/aaaaaaaaaaaa.md': article({}, '# Refused'),
    'articles/bbbbbbbbbbbb.md': article({ title: 'Fine', slug: 'fine' }, 'Fine.'),
  });
  assert.equal(refusals.length, 1);
  assert.ok(files.some(({ path }) => path === 'articles/fine.md'));
  assert.ok(!files.some(({ path }) => path === 'articles/an-article.md'));
});

test('a reader that breaks at every post writes none anew, and leaves the site each as it was', () => {
  const files = { 'articles/aaaaaaaaaaaa.md': article({}, 'Text.'), 'settings.json': settled };
  const { ledger } = run(files, site);
  const { refusals, files: written, keep, broken } = run({ ...files, 'articles/aaaaaaaaaaaa.md': article({}, 'New text.') }, site, { ledger, reader: { tree: () => { throw new Error('the reader broke'); } } });
  assert.deepEqual(refusals.map(({ file, name }) => [file, name]), [['articles/aaaaaaaaaaaa.md', 'refusal.source-broke']]);
  assert.ok(!written.some(({ path }) => path.startsWith('articles/')));
  assert.deepEqual(keep, ['articles/an-article.md']);
  assert.deepEqual(broken.map(({ file, error }) => [file, error.message]), [['articles/aaaaaaaaaaaa.md', 'the reader broke']]);
});

test('a non-Admin may change a post, and an Admin what is an Admin\'s', () => {
  const admin = { by: 'admin@example.com', admin: true };
  const { refusals } = withFiles({
    'settings.json': { ...settled, legalPages: { privacyPolicy: 'cccccccccccc' } },
    'menus/main.json': { items: [] },
    ...Object.fromEntries([pagePost('cccccccccccc', { slug: 'privacy' })]),
    'articles/aaaaaaaaaaaa.md': article(),
  }, { changes: { 'settings.json': admin, 'menus/main.json': admin, 'pages/cccccccccccc.md': admin, 'articles/aaaaaaaaaaaa.md': { by: 'editor@example.com', admin: false } } });
  assert.deepEqual(refusals, []);
});

test('a canonical address is a whole http:// or https:// address, and anything else is refused, naming the field', () => {
  for (const given of ['the-original/', '/the-original/', '//elsewhere.example.org/the-original/', 'ftp://elsewhere.example.org/the-original/', 'mailto:keeper@example.org', 'https://', 'https://elsewhere.example.org/the original/', 'https://keeper@elsewhere.example.org/']) {
    const { refusals } = onePost({ search: { canonical: given } });
    assert.deepEqual(refusals.map(({ field, reason }) => [field.name, reason]), [['search.canonical', `the canonical address ‘${given}’ is not a whole web address; write one starting with https:// or http://, or leave it out`]], given);
  }
  for (const given of ['https://elsewhere.example.org/the-original/', 'http://elsewhere.example.org', 'https://elsewhere.example.org:8443/a/b?c=d#e']) {
    assert.deepEqual(onePost({ search: { canonical: given } }).refusals, [], given);
  }
});

test('search and sharing fields in one map, as the content file holds them, are refused, not dropped', () => {
  const { refusals } = onePost({ seo: { title: 'A title' } });
  assert.deepEqual(refusals.map((one) => /cannot read the search and sharing fields/.test(one.message)), [true]);
});
