// What a site's templates are given of a post's field of the type `post` (ADR 0088): the field as
// its content file holds it, each choice's title, address and content file; chosenPosts(), the
// chosen posts' entries in the order chosen, each with its address; and a post list filtered by such
// a field, by a chosen post's content file and by `this`, the post the list sits in, as a small
// site's static build gives them, on a site in one language and in each language of a site in two.

import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { astroConfig, astroEnvironment, nodeSync } from './lib/astro.js';

const core = fileURLToPath(new URL('../', import.meta.url));
const astro = join(core, 'node_modules/astro/bin/astro.mjs');
const integration = join(core, 'src/astro/index.js');

const site = {
  language: 'en_GB',
  types: {
    study: {
      label: 'Case study', plural: 'Case studies', collection: 'studies', address: '/cases/{slug}/', elements: ['paragraph'],
      fields: {
        industry: { label: 'Industry', type: 'post', control: 'post', postTypes: ['industry'], most: 1, required: true },
        speakers: { label: 'Speakers', type: 'post', control: 'post', postTypes: ['speaker', 'industry'] },
      },
    },
    industry: { label: 'Industry', plural: 'Industries', collection: 'industries', address: '/industries/{slug}/', elements: ['paragraph', 'post-list'] },
    speaker: { label: 'Speaker', plural: 'Speakers', collection: 'speakers', elements: ['paragraph'], fields: { role: { label: 'Role', type: 'string', control: 'text' } } },
  },
  presentations: { list: { label: 'List', options: {} } },
};

// The usage example in the header of src/astro/chosen-posts.js, each line as it is written there.
const EXAMPLE = readFileSync(join(core, 'src/astro/chosen-posts.js'), 'utf8').split('\n').filter((line) => line.startsWith('//   ')).map((line) => line.slice('//   '.length));

const post = (title, fields = {}, body = 'Text.') => ['---', `title: ${JSON.stringify(title)}`, ...Object.entries(fields).map(([name, value]) => `${name}: ${JSON.stringify(value)}`), '---', '', body, ''].join('\n');
const energy = { title: 'Energy', url: '/industries/energy/', file: 'industries/energy.md' };
const retail = { title: 'Retail', url: '/industries/retail/', file: 'industries/retail.md' };
const ada = { title: 'Ada Lind', file: 'speakers/ada-lind.md' };

const files = {
  'astro.config.mjs': astroConfig(integration, { presentations: { list: './src/components/List.astro' } }),
  'src/content.config.mjs': `import { collections as konziloCollections } from ${JSON.stringify(integration)};\n\nexport const collections = konziloCollections();\n`,
  'site-description.json': JSON.stringify(site),
  'src/components/List.astro': [
    '---',
    'const { posts } = Astro.props;',
    '---',
    '<pre class="listed" set:html={JSON.stringify(posts.map(({ entry }) => entry.data.title))}></pre>',
    '',
  ].join('\n'),
  'src/pages/industries/[slug].astro': [
    '---',
    "import Body from '@konzilo/core/astro/Body.astro';",
    "import { getCollection, render } from 'astro:content';",
    'export async function getStaticPaths() {',
    "  return (await getCollection('industries')).map((entry) => ({ params: { slug: entry.id }, props: { entry } }));",
    '}',
    'const { entry } = Astro.props;',
    'const { Content } = await render(entry);',
    '---',
    '<html><head><title>{entry.data.title}</title></head><body><main><Body post={entry}><Content /></Body></main></body></html>',
    '',
  ].join('\n'),
  'src/pages/cases/[slug].astro': [
    '---',
    "import { chosenPosts } from '@konzilo/core/astro/chosen-posts';",
    "import { getCollection } from 'astro:content';",
    'export async function getStaticPaths() {',
    "  return (await getCollection('studies')).map((entry) => ({ params: { slug: entry.id }, props: { entry } }));",
    '}',
    'const { entry } = Astro.props;',
    ...EXAMPLE.filter((line) => line.startsWith('const ')),
    "const chosen = (await chosenPosts(entry, 'speakers')).map((one) => ({ title: one.entry.data.title, role: one.entry.data.role ?? null, url: one.url }));",
    '---',
    '<html><head><title>{entry.data.title}</title></head><body>',
    '<pre id="field" set:html={JSON.stringify(entry.data.industry)}></pre>',
    '<pre id="chosen" set:html={JSON.stringify(chosen)}></pre>',
    ...EXAMPLE.filter((line) => !line.startsWith('const ') && !line.startsWith('import ')),
    '</body></html>',
    '',
  ].join('\n'),
  'content/industries/energy.md': post('Energy', {}, '::post-list{type="study" where="industry=this" order="title" presentation="list"}\n\n::post-list{type="study" where="industry!=this" order="title" presentation="list"}'),
  'content/industries/retail.md': post('Retail', {}, '::post-list{type="study" where="industry=industries/energy.md" order="title" presentation="list"}'),
  'content/speakers/ada-lind.md': post('Ada Lind', { role: 'Engineer' }, 'She speaks.'),
  'content/studies/wind.md': post('Wind at sea', { industry: energy, speakers: [ada, retail] }),
  'content/studies/shops.md': post('Shops', { industry: retail }),
  'content/studies/sun.md': post('Sun', { industry: energy }),
};

const unescaped = (text) => text.replaceAll('&quot;', '"').replaceAll('&amp;', '&');
const json = (html, id) => JSON.parse(unescaped(new RegExp(`<pre id="${id}"[^>]*>(.*?)</pre>`, 's').exec(html)[1]));
const lists = (html) => [...html.matchAll(/<pre class="listed"[^>]*>(.*?)<\/pre>/gs)].map(([, text]) => JSON.parse(unescaped(text)));

// A site of `files` in a folder of its own, built before the suite's tests and removed after them:
// { built, page(path) }, `built` the build's result once it has run, and page() the HTML it wrote
// at `path`, empty where it wrote none.
function builtSite(files) {
  let repository;
  const site = {
    built: null,
    page: (path) => {
      const file = join(repository, 'dist', path, 'index.html');
      return existsSync(file) ? readFileSync(file, 'utf8') : '';
    },
  };
  before(() => {
    repository = mkdtempSync(join(tmpdir(), `konzilo-chosen-${process.pid}-`));
    mkdirSync(join(repository, 'node_modules/@konzilo'), { recursive: true });
    for (const name of readdirSync(join(core, 'node_modules'))) {
      if (name !== '@konzilo' && !name.startsWith('.')) symlinkSync(join(core, 'node_modules', name), join(repository, 'node_modules', name));
    }
    symlinkSync(core, join(repository, 'node_modules/@konzilo/core'));
    for (const [path, contents] of Object.entries(files)) {
      mkdirSync(dirname(join(repository, path)), { recursive: true });
      writeFileSync(join(repository, path), contents);
    }
    site.built = nodeSync([astro, 'build'], { cwd: repository, encoding: 'utf8', env: astroEnvironment });
  });
  after(() => {
    rmSync(repository, { recursive: true, force: true });
  });
  return site;
}

describe('a field of the type post, as a site\'s templates are given it', () => {
  const built = builtSite(files);
  const page = built.page;

  test('builds', () => {
    assert.equal(built.built.status, 0, built.built.stderr + built.built.stdout);
  });

  test('gives the field as its content file holds it', () => {
    assert.deepEqual(json(page('cases/wind'), 'field'), energy);
  });

  test('gives chosenPosts() the chosen posts\' entries in the order chosen, each with its address, null for a type without one', () => {
    assert.deepEqual(json(page('cases/wind'), 'chosen'), [
      { title: 'Ada Lind', role: 'Engineer', url: null },
      { title: 'Retail', role: null, url: '/industries/retail/' },
    ]);
    assert.deepEqual(json(page('cases/shops'), 'chosen'), []);
  });

  test('builds the usage example its module\'s header gives', () => {
    assert.match(page('cases/wind'), /<a href="\/industries\/energy\/">Energy<\/a>/);
  });

  test('lists the posts whose field chooses this post, and those whose field does not', () => {
    assert.deepEqual(lists(page('industries/energy')), [['Sun', 'Wind at sea'], ['Shops']]);
  });

  test('lists the posts whose field chooses the post a condition names by its content file', () => {
    assert.deepEqual(lists(page('industries/retail')), [['Sun', 'Wind at sea']]);
  });
});

// The same site in two languages, each post in its language's folder and tied to its translation by
// the key they share, as the intake writes them: a field chooses the chosen post's translation in
// its post's language, and a list's condition names a post by its content file in the list's
// language, as the field writes it, so a list in each language finds the posts of its own language
// that choose this post, or the post it names (ADR 0088, ADR 0042). Each industry's page has two
// lists, by `this` and by the other industry.
const twoLanguages = { ...site, language: undefined, languages: ['en_GB', 'sv_SE'] };
const translated = (title, key, fields = {}, body = 'Text.') => post(title, { ...fields, translationKey: key }, body);
const industryLists = (named) => `::post-list{type="study" where="industry=this" order="title" presentation="list"}\n\n::post-list{type="study" where="industry=${named}" order="title" presentation="list"}`;
const energi = { title: 'Energi', url: '/sv/industries/energi/', file: 'industries/sv-SE/energi.md' };
const handel = { title: 'Handel', url: '/sv/industries/handel/', file: 'industries/sv-SE/handel.md' };
const inEnglish = { ...energy, url: '/en/industries/energy/', file: 'industries/en-GB/energy.md' };
const retailInEnglish = { ...retail, url: '/en/industries/retail/', file: 'industries/en-GB/retail.md' };

const twoLanguageFiles = {
  'astro.config.mjs': files['astro.config.mjs'],
  'src/content.config.mjs': files['src/content.config.mjs'],
  'site-description.json': JSON.stringify(twoLanguages),
  'src/components/List.astro': files['src/components/List.astro'],
  'src/pages/industries/[...slug].astro': files['src/pages/industries/[slug].astro'],
  'content/industries/en-GB/energy.md': translated('Energy', 'a1a1a1a1a1a1a1a1', {}, industryLists('industries/en-GB/retail.md')),
  'content/industries/sv-SE/energi.md': translated('Energi', 'a1a1a1a1a1a1a1a1', {}, industryLists('industries/sv-SE/handel.md')),
  'content/industries/en-GB/retail.md': translated('Retail', 'a2a2a2a2a2a2a2a2'),
  'content/industries/sv-SE/handel.md': translated('Handel', 'a2a2a2a2a2a2a2a2'),
  'content/studies/en-GB/wind.md': translated('Wind at sea', 'c1c1c1c1c1c1c1c1', { industry: inEnglish }),
  'content/studies/sv-SE/vind.md': translated('Vind till havs', 'c1c1c1c1c1c1c1c1', { industry: energi }),
  'content/studies/en-GB/shops.md': translated('Shops', 'c2c2c2c2c2c2c2c2', { industry: retailInEnglish }),
  'content/studies/sv-SE/butiker.md': translated('Butiker', 'c2c2c2c2c2c2c2c2', { industry: handel }),
  'content/studies/en-GB/sun.md': post('Sun', { industry: inEnglish }),
};

describe('a post list filtered by a field of the type post, on a site in two languages', () => {
  const built = builtSite(twoLanguageFiles);

  test('builds', () => {
    assert.equal(built.built.status, 0, built.built.stderr + built.built.stdout);
  });

  test('lists in each language the posts of that language whose field chooses this post\'s translation there', () => {
    assert.deepEqual(lists(built.page('industries/en-GB/energy'))[0], ['Sun', 'Wind at sea']);
    assert.deepEqual(lists(built.page('industries/sv-SE/energi'))[0], ['Vind till havs']);
  });

  test('lists in each language the posts of that language whose field chooses the post a condition names, by its translation\'s content file there', () => {
    assert.deepEqual(lists(built.page('industries/en-GB/energy'))[1], ['Shops']);
    assert.deepEqual(lists(built.page('industries/sv-SE/energi'))[1], ['Butiker']);
  });
});
