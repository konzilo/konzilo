// Questions and answers a template draws (ADR 0090): a template, or a component of the site's, hands the
// core the questions it draws outside the body by Questions.astro, and the page's one graph holds
// them with the body's in one FAQPage, in the page's order: a template's after the body's, unless
// it says that they stand before the body, and those of several in the order they stand. A
// template's questions alone make the page an FAQPage; a page with none is unchanged. It holds on a
// built page, on a site in two languages, and in the live preview's dev server.

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { astroConfig, astroEnvironment, nodeSync, ORIGIN } from './lib/astro.js';

const core = fileURLToPath(new URL('../', import.meta.url));
const astro = join(core, 'node_modules/astro/bin/astro.mjs');
const integration = join(core, 'src/astro/index.js');

const site = {
  language: 'en_GB',
  timeZone: 'Europe/Stockholm',
  // A component that holds questions and answers, as Konzilo's accordion does.
  components: { 'site-faq': { label: 'Questions', form: 'container', body: 'blocks', questions: true } },
  types: {
    info: { label: 'Information', plural: 'Information', collection: 'info', address: '/{slug}/', elements: ['paragraph', 'heading', 'site-faq'], structuredDataTypes: ['WebPage'] },
  },
};

// A content file of a post, and a body of one questions component of one item.
const post = (title, body = 'Text.', fields = {}) => ['---', `title: ${JSON.stringify(title)}`, ...Object.entries(fields).map(([name, value]) => `${name}: ${JSON.stringify(value)}`), '---', '', body, ''].join('\n');
const faq = (question, answer) => [':::site-faq', `## ${question}`, '', answer, ':::'].join('\n');

// What the template draws on each page, by the post's slug: its questions after the body, before
// it, or both, each a list of { question, answer } as a design's accordion holds them, its answer
// HTML.
const DRAWN = {
  both: { after: [{ question: 'Can I bring a dog?', answer: '<p>On a <em>short</em> lead, if it is < 20 kg.</p>' }] },
  before: { before: [{ question: 'When do you open?', answer: 'At eight.' }], after: [{ question: 'Where is the shop?', answer: 'By the quay.' }] },
  alone: { after: [{ question: 'Is it free?', answer: 'Yes.' }, { question: 'Do I book?', answer: 'No.' }] },
};

const route = [
  '---',
  "import Body from '@konzilo/core/astro/Body.astro';",
  "import Questions from '@konzilo/core/astro/Questions.astro';",
  "import Page from '../layouts/Page.astro';",
  "import { getCollection, render } from 'astro:content';",
  'export async function getStaticPaths() {',
  "  return (await getCollection('info')).map((entry) => ({ params: { slug: entry.id }, props: { entry } }));",
  '}',
  'const { entry } = Astro.props;',
  'const { Content } = await render(entry);',
  `const drawn = ${JSON.stringify(DRAWN)}[entry.id.split('/').at(-1)] ?? {};`,
  '---',
  '<Page entry={entry}><h1>{entry.data.title}</h1>',
  '{drawn.before && <aside><Questions items={drawn.before} beforeBody /></aside>}',
  '<Body post={entry}><Content /></Body>',
  '{drawn.after && <aside><Questions items={drawn.after} /></aside>}',
  '</Page>',
  '',
].join('\n');

const design = {
  'src/components/Faq.astro': '<div class="faq"><slot /></div>\n',
  'src/layouts/Page.astro': "---\nimport Head from '@konzilo/core/astro/Head.astro';\nconst { entry = null } = Astro.props;\n---\n<html lang=\"en-GB\"><head><meta charset=\"utf-8\" /><Head entry={entry} /></head><body><main><slot /></main></body></html>\n",
  'src/pages/[...slug].astro': route,
};

const files = {
  'astro.config.mjs': astroConfig(integration, { directives: { 'site-faq': './src/components/Faq.astro' } }),
  'src/content.config.mjs': `import { collections as konziloCollections } from ${JSON.stringify(integration)};\n\nexport const collections = konziloCollections();\n`,
  'site-description.json': JSON.stringify(site),
  ...design,
  'content/info/both.md': post('Both', `Read on.\n\n${faq('Is there parking?', 'By the harbour.')}`),
  'content/info/before.md': post('Before', faq('Is there parking?', 'By the harbour.')),
  'content/info/alone.md': post('Alone'),
  'content/info/none.md': post('None'),
};

// A site of `given` files in a folder of its own, removed after the suite.
function siteRepository(given) {
  const repository = mkdtempSync(join(tmpdir(), `konzilo-template-questions-${process.pid}-`));
  mkdirSync(join(repository, 'node_modules/@konzilo'), { recursive: true });
  for (const name of readdirSync(join(core, 'node_modules'))) {
    if (name !== '@konzilo' && !name.startsWith('.')) symlinkSync(join(core, 'node_modules', name), join(repository, 'node_modules', name));
  }
  symlinkSync(core, join(repository, 'node_modules/@konzilo/core'));
  for (const [path, contents] of Object.entries(given)) {
    mkdirSync(dirname(join(repository, path)), { recursive: true });
    writeFileSync(join(repository, path), contents);
  }
  return repository;
}

// The site of `given` files, built before the suite's tests: its build's result, and each page's
// HTML by its path.
function builtSite(given) {
  let repository;
  const built = { result: null, page: (path) => readFileSync(join(repository, 'dist', path, 'index.html'), 'utf8') };
  before(() => {
    repository = siteRepository(given);
    built.result = nodeSync([astro, 'build'], { cwd: repository, encoding: 'utf8', env: astroEnvironment });
  });
  after(() => {
    rmSync(repository, { recursive: true, force: true });
  });
  return built;
}

// The JSON-LD scripts of a page's HTML, each parsed.
const scripts = (html) => [...html.matchAll(/<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)].map(([, json]) => JSON.parse(json));
// Every node of a page's structured data typed FAQPage, alone or beside another type.
const faqPages = (html) => scripts(html).flatMap((script) => script['@graph'] ?? [script]).filter((node) => [node['@type']].flat().includes('FAQPage'));
const asked = (name, text) => ({ '@type': 'Question', name, acceptedAnswer: { '@type': 'Answer', text } });

function assertQuestions(html, path) {
  const [page, ...more] = faqPages(html);
  assert.equal(more.length, 0, 'one FAQPage');
  assert.equal(page['@id'], `${ORIGIN}/${path}/#webpage`);
  assert.deepEqual(page['@type'], ['WebPage', 'FAQPage']);
  return page.mainEntity;
}

// The four pages' tests, `page(path)` giving a page's HTML by its path.
function assertOnePage(page) {
  test('a page whose body and template both hold questions has one FAQPage, the body\'s first, then the template\'s', async () => {
    const html = await page('both');
    assert.deepEqual(assertQuestions(html, 'both'), [asked('Is there parking?', 'By the harbour.'), asked('Can I bring a dog?', '<p>On a <em>short</em> lead, if it is < 20 kg.</p>')]);
    assert.equal(scripts(html).length, 1, 'the page\'s one graph, and no script of the template\'s');
    assert.doesNotMatch(html, /data-konzilo-questions/);
  });

  test('a template\'s questions that stand before the body come before the body\'s, and those after it after', async () => {
    assert.deepEqual(assertQuestions(await page('before'), 'before'), [asked('When do you open?', 'At eight.'), asked('Is there parking?', 'By the harbour.'), asked('Where is the shop?', 'By the quay.')]);
  });

  test('a template\'s questions alone make the page an FAQPage', async () => {
    assert.deepEqual(assertQuestions(await page('alone'), 'alone'), [asked('Is it free?', 'Yes.'), asked('Do I book?', 'No.')]);
  });

  test('a page with no questions is unchanged', async () => {
    const html = await page('none');
    assert.deepEqual(faqPages(html), []);
    assert.equal(scripts(html)[0]['@graph'].find((node) => node['@id'] === `${ORIGIN}/none/#webpage`)['@type'], 'WebPage');
  });
}

describe('questions a template draws, on a built page', () => {
  const built = builtSite(files);

  test('builds', () => {
    assert.equal(built.result.status, 0, built.result.stderr + built.result.stdout);
  });

  assertOnePage(async (path) => built.page(path));
});

// The same site in two languages, each post in its language's folder.
const inTwo = {
  ...files,
  'site-description.json': JSON.stringify({ ...site, language: undefined, languages: ['en_GB', 'sv_SE'] }),
  'content/info/en-GB/both.md': post('Both', `Read on.\n\n${faq('Is there parking?', 'By the harbour.')}`, { translationKey: 'a1a1a1a1a1a1a1a1' }),
  'content/info/sv-SE/both.md': post('Båda', `Läs vidare.\n\n${faq('Finns det parkering?', 'Vid hamnen.')}`, { translationKey: 'a1a1a1a1a1a1a1a1' }),
};
for (const path of ['content/info/both.md', 'content/info/before.md', 'content/info/alone.md', 'content/info/none.md']) delete inTwo[path];

describe('questions a template draws, on a site in two languages', () => {
  const built = builtSite(inTwo);

  test('builds', () => {
    assert.equal(built.result.status, 0, built.result.stderr + built.result.stdout);
  });

  test('each language\'s page has one FAQPage, its body\'s questions first, then the template\'s', () => {
    for (const [path, body] of [['en-GB/both', asked('Is there parking?', 'By the harbour.')], ['sv-SE/both', asked('Finns det parkering?', 'Vid hamnen.')]]) {
      const [page, ...more] = faqPages(built.page(path));
      assert.equal(more.length, 0);
      assert.deepEqual(page.mainEntity, [body, asked('Can I bring a dog?', '<p>On a <em>short</em> lead, if it is < 20 kg.</p>')]);
    }
  });
});

const freePort = () => new Promise((resolve, reject) => {
  const probe = createServer().listen(0, '127.0.0.1', () => {
    const { port } = probe.address();
    probe.close(() => resolve(port));
  });
  probe.on('error', reject);
});

async function until(check, within) {
  const end = Date.now() + within;
  for (;;) {
    try {
      if (await check()) return;
    } catch {
      // Not answering yet.
    }
    if (Date.now() > end) throw new Error('the dev server did not answer in time');
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
}

describe('questions a template draws, in the live preview\'s dev server', () => {
  let repository;
  let server;
  let origin;

  before(async () => {
    repository = siteRepository(files);
    const port = await freePort();
    origin = `http://127.0.0.1:${port}`;
    server = spawn(process.execPath, [astro, 'dev', '--host', '127.0.0.1', '--port', String(port), '--ignore-lock'], { cwd: repository, env: { ...astroEnvironment, KONZILO_PREVIEW: '1' }, stdio: 'ignore', detached: true });
    await until(async () => (await (await fetch(`${origin}/none/`)).text()).includes('>None</h1>'), 90_000);
  });

  after(() => {
    try {
      process.kill(-server.pid);
    } catch {
      // It has ended already.
    }
    rmSync(repository, { recursive: true, force: true });
  });

  assertOnePage(async (path) => (await fetch(`${origin}/${path}/`)).text());
});
