// A small site's static build with vacancies and offices (ADR 0089): a vacancy's page holds its
// JobPosting, its place the office it chooses as a Place with the office's name and address, and
// that office's own node; a contact page whose post list lists offices, and a page
// of the site's own whose template lists them by listedPosts(), hold each office they show; an
// office of a type with an address is its own page's main entity; a list's offices are in the
// graph of a page that draws the list alone, not of a later page of a list drawn on the first page
// alone, nor of a page whose component holds the list but draws nothing of its body; a vacancy's page and an
// office's own page whose body holds questions and answers (ADR 0090) name the job posting or the
// office first, then the questions; an article's page holds no office; a vacancy whose chosen
// office the intake left out holds no JobPosting; and the build's log names a published office
// that no page's graph holds.

import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { astroConfig, astroEnvironment, nodeSync, ORIGIN } from './lib/astro.js';

const core = fileURLToPath(new URL('../', import.meta.url));
const astro = join(core, 'node_modules/astro/bin/astro.mjs');
const integration = join(core, 'src/astro/index.js');
const HOME = `${ORIGIN}/`;

const site = {
  language: 'en_GB',
  timeZone: 'Europe/Stockholm',
  // A component that holds questions and answers, as Konzilo's accordion does.
  components: { 'site-faq': { label: 'Questions', form: 'container', body: 'blocks', questions: true }, 'site-fold': { label: 'Fold', form: 'container', body: 'blocks' } },
  types: {
    vacancy: {
      label: 'Vacancy', plural: 'Vacancies', collection: 'vacancies', address: '/jobs/{slug}/', elements: ['paragraph', 'heading', 'site-faq'], structuredDataTypes: ['JobPosting'],
      fields: { date: {}, lastDay: { label: 'Last day', type: 'date', control: 'date' }, office: { label: 'Office', type: 'post', control: 'post', postTypes: ['office'], most: 1 } },
      structuredData: { validThrough: 'lastDay', jobLocation: { office: 'office' } },
    },
    office: { label: 'Office', plural: 'Offices', collection: 'offices', elements: ['paragraph'], structuredDataTypes: ['LocalBusiness'], fields: { city: { label: 'City', type: 'string', control: 'text' } }, structuredData: { address: { addressLocality: 'city' } } },
    branch: { label: 'Branch', plural: 'Branches', collection: 'branches', address: '/branches/{slug}/', elements: ['paragraph', 'heading', 'site-faq'], structuredDataTypes: ['LocalBusiness'], fields: { city: { label: 'City', type: 'string', control: 'text' } }, structuredData: { address: { addressLocality: 'city' } } },
    info: { label: 'Information', plural: 'Information', collection: 'info', address: '/{slug}/', elements: ['paragraph', 'post-list', 'site-fold'], structuredDataTypes: ['ContactPage', 'WebPage'] },
    note: { label: 'Note', plural: 'Notes', collection: 'notes', address: '/notes/{slug}/', elements: ['paragraph'], structuredDataTypes: ['BlogPosting'], fields: { date: {} } },
  },
  presentations: { list: { label: 'List', options: {} } },
};

// A content file, a day or a moment written bare, as the intake writes it.
const yaml = (value) => (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}/.test(value) ? value : JSON.stringify(value));
const post = (title, fields = {}, body = 'Text.') => ['---', `title: ${JSON.stringify(title)}`, ...Object.entries(fields).map(([name, value]) => `${name}: ${yaml(value)}`), '---', '', body, ''].join('\n');
const route = (collection, entry = 'entry') => [
  '---',
  "import Body from '@konzilo/core/astro/Body.astro';",
  "import Page from '../../layouts/Page.astro';",
  "import { getCollection, render } from 'astro:content';",
  'export async function getStaticPaths() {',
  `  return (await getCollection('${collection}')).map((${entry}) => ({ params: { slug: ${entry}.id }, props: { entry: ${entry} } }));`,
  '}',
  'const { entry } = Astro.props;',
  'const { Content } = await render(entry);',
  '---',
  '<Page entry={entry}><h1>{entry.data.title}</h1><Body post={entry}><Content /></Body></Page>',
  '',
].join('\n');

// A body of one questions component, one item: its question as its heading and its answer below.
const questions = (question, answer) => [':::site-faq', `## ${question}`, '', answer, ':::'].join('\n');

const files = {
  'astro.config.mjs': astroConfig(integration, { presentations: { list: './src/components/List.astro' }, directives: { 'site-faq': './src/components/Faq.astro', 'site-fold': './src/components/Fold.astro' } }),
  'src/content.config.mjs': `import { collections as konziloCollections } from ${JSON.stringify(integration)};\n\nexport const collections = konziloCollections();\n`,
  'site-description.json': JSON.stringify(site),
  'src/components/Faq.astro': '<div class="faq"><slot /></div>\n',
  // A component that draws nothing of its body.
  'src/components/Fold.astro': '<div class="fold"></div>\n',
  'src/components/List.astro': "---\nconst { posts } = Astro.props;\n---\n<ul>{posts.map(({ entry }) => <li>{entry.data.title}</li>)}</ul>\n",
  'src/layouts/Page.astro': "---\nimport Head from '@konzilo/core/astro/Head.astro';\nconst { entry = null, title } = Astro.props;\n---\n<html lang=\"en-GB\"><head><meta charset=\"utf-8\" /><Head entry={entry} title={title} /></head><body><main><slot /></main></body></html>\n",
  'src/pages/jobs/[slug].astro': route('vacancies'),
  'src/pages/branches/[slug].astro': route('branches'),
  'src/pages/notes/[slug].astro': route('notes'),
  // The route of a type whose post's list has pages of its own builds them by postPages().
  'src/pages/[...slug].astro': [
    '---',
    "import Body from '@konzilo/core/astro/Body.astro';",
    "import { postPages } from '@konzilo/core/astro/post-lists';",
    "import Page from '../layouts/Page.astro';",
    "import { getCollection, render } from 'astro:content';",
    'export async function getStaticPaths() {',
    "  return (await postPages(await getCollection('info'))).map(({ entry, page, param }) => ({ params: { slug: param }, props: { entry, page } }));",
    '}',
    'const { entry, page } = Astro.props;',
    'const { Content } = await render(entry);',
    '---',
    '<Page entry={entry}><h1>{entry.data.title}</h1><Body post={entry} page={page}><Content /></Body></Page>',
    '',
  ].join('\n'),
  // A page of the site's own whose template lists the first office by listedPosts().
  'src/pages/offices.astro': [
    '---',
    "import { listedPosts } from '@konzilo/core/astro/post-lists';",
    "import Page from '../layouts/Page.astro';",
    "const offices = await listedPosts({ type: 'office', order: 'title', number: 1 });",
    '---',
    '<Page title="Our offices"><ul>{offices.map(({ entry }) => <li>{entry.data.title}</li>)}</ul></Page>',
    '',
  ].join('\n'),
  'content/offices/malmo.md': post('Malmö', { city: 'Malmö' }),
  'content/offices/stockholm.md': post('Stockholm', { city: 'Stockholm' }),
  'content/offices/uppsala.md': post('Uppsala', { city: 'Uppsala' }),
  'content/branches/lund.md': post('Lund', { city: 'Lund' }),
  'content/branches/ystad.md': post('Ystad', { city: 'Ystad' }, questions('Is there parking?', 'By the harbour.')),
  'content/info/contact.md': post('Contact', {}, '::post-list{type="office" order="title" number="2" presentation="list"}'),
  // The first office in a list drawn on the first page alone, above a list of branches with a page
  // for each.
  'content/info/paged.md': post('Paged', {}, ['::post-list{type="office" order="title" number="1" firstPage="true" presentation="list"}', '', '::post-list{type="branch" order="title" number="1" pages="true" presentation="list"}'].join('\n')),
  // The first office in a list in a component that draws nothing of its body, and the next below it.
  'content/info/folded.md': post('Folded', {}, [':::site-fold', '::post-list{type="office" order="title" number="1" presentation="list"}', ':::', '', '::post-list{type="office" order="title" number="1" presentation="list"}'].join('\n')),
  'content/vacancies/keeper.md': post('Keeper', { date: '2026-12-01T08:00:00Z', lastDay: '2027-01-31', office: { title: 'Stockholm', file: 'offices/stockholm.md' } }, `The lamp wants tending.\n\n${questions('Why apply?', 'For the light.')}`),
  'content/vacancies/engineer.md': post('Engineer', { date: '2026-12-01T08:00:00Z', lastDay: '2027-01-31', office: { title: 'Stockholm', file: 'offices/stockholm.md' } }),
  // A vacancy whose chosen office the intake left out, as a draft or one deleted is.
  'content/vacancies/designer.md': post('Designer', { date: '2026-12-01T08:00:00Z' }),
  'content/notes/tide.md': post('Tide', { date: '2026-10-05T06:00:00Z' }),
};

// A site of `files` in a folder of its own, built before the suite's tests and removed after them.
function builtSite(given) {
  let repository;
  const built = {
    result: null,
    graph: (path) => {
      const file = join(repository, 'dist', path, 'index.html');
      if (!existsSync(file)) return null;
      return JSON.parse(/<script type="application\/ld\+json">(.*?)<\/script>/s.exec(readFileSync(file, 'utf8'))[1])['@graph'];
    },
  };
  before(() => {
    repository = mkdtempSync(join(tmpdir(), `konzilo-mapped-${process.pid}-`));
    mkdirSync(join(repository, 'node_modules/@konzilo'), { recursive: true });
    for (const name of readdirSync(join(core, 'node_modules'))) {
      if (name !== '@konzilo' && !name.startsWith('.')) symlinkSync(join(core, 'node_modules', name), join(repository, 'node_modules', name));
    }
    symlinkSync(core, join(repository, 'node_modules/@konzilo/core'));
    for (const [path, contents] of Object.entries(given)) {
      mkdirSync(dirname(join(repository, path)), { recursive: true });
      writeFileSync(join(repository, path), contents);
    }
    built.result = nodeSync([astro, 'build'], { cwd: repository, encoding: 'utf8', env: astroEnvironment });
  });
  after(() => {
    rmSync(repository, { recursive: true, force: true });
  });
  return built;
}

const officesIn = (graph) => graph.filter((node) => node['@type'] === 'LocalBusiness').map((node) => node['@id']);
const office = (slug) => `${HOME}#office-${slug}`;
const STOCKHOLM_PLACE = { '@type': 'Place', name: 'Stockholm', address: { '@type': 'PostalAddress', addressLocality: 'Stockholm' } };

describe('a site with vacancies and offices, built', () => {
  const built = builtSite(files);

  test('builds', () => {
    assert.equal(built.result.status, 0, built.result.stderr + built.result.stdout);
  });

  test('a vacancy\'s page holds its JobPosting, named as the page\'s main entity, its place the office it chooses as a Place, and that office\'s own node', () => {
    const graph = built.graph('jobs/engineer');
    const posting = graph.find((node) => node['@type'] === 'JobPosting');
    assert.deepEqual(graph.find((node) => node['@type'] === 'WebPage').mainEntity, { '@id': posting['@id'] });
    assert.equal(posting.validThrough, '2027-01-31T22:59:59Z');
    assert.equal(posting.datePosted, '2026-12-01T08:00:00Z');
    assert.equal(posting.description, '<p>Text.</p>');
    assert.deepEqual(posting.jobLocation, STOCKHOLM_PLACE);
    assert.deepEqual(officesIn(graph), [office('stockholm')]);
    assert.deepEqual(graph.find((node) => node['@type'] === 'LocalBusiness'), { '@type': 'LocalBusiness', '@id': office('stockholm'), name: 'Stockholm', address: { '@type': 'PostalAddress', addressLocality: 'Stockholm' }, parentOrganization: { '@id': `${HOME}#publisher` } });
  });

  test('a vacancy whose chosen office is not there holds no JobPosting', () => {
    const graph = built.graph('jobs/designer');
    assert.equal(graph.find((node) => node['@type'] === 'JobPosting'), undefined);
    assert.deepEqual(officesIn(graph), []);
  });

  test('a contact page whose post list lists offices holds each office it shows', () => {
    assert.deepEqual(officesIn(built.graph('contact')), [office('malmo'), office('stockholm')]);
  });

  test('a later page of a list with pages holds none of the offices of a list drawn on the first page alone', () => {
    assert.deepEqual(officesIn(built.graph('paged')), [office('malmo'), office('lund')]);
    assert.deepEqual(officesIn(built.graph('paged/page/2')), [office('ystad')]);
  });

  test('a page holds none of the offices of a list in a component that draws nothing of its body', () => {
    assert.deepEqual(officesIn(built.graph('folded')), [office('stockholm')]);
  });

  test('a template that lists offices by listedPosts() puts them in its page\'s graph', () => {
    assert.deepEqual(officesIn(built.graph('offices')), [office('malmo')]);
  });

  test('an office of a type with an address is its own page\'s main entity', () => {
    const graph = built.graph('branches/lund');
    assert.deepEqual(graph.find((node) => node['@type'] === 'WebPage').mainEntity, { '@id': office('lund') });
    assert.equal(graph.find((node) => node['@type'] === 'LocalBusiness').url, `${ORIGIN}/branches/lund/`);
  });

  test('a vacancy\'s page whose body holds questions names its JobPosting first, then the questions', () => {
    const graph = built.graph('jobs/keeper');
    const page = graph.find((node) => node['@id'] === `${ORIGIN}/jobs/keeper/#webpage`);
    const posting = graph.find((node) => node['@type'] === 'JobPosting');
    assert.equal(posting['@id'], `${ORIGIN}/jobs/keeper/#jobposting`);
    assert.deepEqual(posting.jobLocation, STOCKHOLM_PLACE);
    assert.deepEqual(page['@type'], ['WebPage', 'FAQPage']);
    assert.deepEqual(page.mainEntity, [{ '@id': posting['@id'] }, { '@type': 'Question', name: 'Why apply?', acceptedAnswer: { '@type': 'Answer', text: 'For the light.' } }]);
    assert.deepEqual(officesIn(graph), [office('stockholm')]);
  });

  test('an office\'s own page whose body holds questions names the office first, then the questions', () => {
    const graph = built.graph('branches/ystad');
    const page = graph.find((node) => node['@id'] === `${ORIGIN}/branches/ystad/#webpage`);
    assert.deepEqual(page['@type'], ['WebPage', 'FAQPage']);
    assert.deepEqual(page.mainEntity, [{ '@id': office('ystad') }, { '@type': 'Question', name: 'Is there parking?', acceptedAnswer: { '@type': 'Answer', text: 'By the harbour.' } }]);
    assert.deepEqual(officesIn(graph), [office('ystad')]);
  });

  test('an article\'s page holds no office', () => {
    assert.deepEqual(officesIn(built.graph('notes/tide')), []);
  });

  test('the build\'s log names the published office no page\'s graph holds, and no other', () => {
    const log = built.result.stdout + built.result.stderr;
    assert.match(log, /the office ‘Uppsala’ \(offices\/uppsala\.md\) is published, but no page lists it, chooses it as a place or is its own page, so no page’s structured data holds it/);
    for (const other of ['Malmö', 'Stockholm', 'Lund']) assert.doesNotMatch(log, new RegExp(`the office ‘${other}’`));
  });
});
