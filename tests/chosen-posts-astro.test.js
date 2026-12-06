// What a site's templates are given of a post's field of the type `post` (ADR 0088): the field as
// its content file holds it, each choice's title, address and content file; chosenPosts(), the
// chosen posts' entries in the order chosen, each with its address; and a post list filtered by such
// a field, by a chosen post's content file and by `this`, the post the list sits in, as a small
// site's static build gives them.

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
    "import Body from '@kntnt/konzilo/astro/Body.astro';",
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
    "import { chosenPosts } from '@kntnt/konzilo/astro/chosen-posts';",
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

describe('a field of the type post, as a site\'s templates are given it', () => {
  let repository;
  let built;
  const page = (path) => {
    const file = join(repository, 'dist', path, 'index.html');
    return existsSync(file) ? readFileSync(file, 'utf8') : '';
  };
  const unescaped = (text) => text.replaceAll('&quot;', '"').replaceAll('&amp;', '&');
  const json = (html, id) => JSON.parse(unescaped(new RegExp(`<pre id="${id}"[^>]*>(.*?)</pre>`, 's').exec(html)[1]));
  const lists = (html) => [...html.matchAll(/<pre class="listed"[^>]*>(.*?)<\/pre>/gs)].map(([, text]) => JSON.parse(unescaped(text)));

  before(() => {
    repository = mkdtempSync(join(tmpdir(), 'konzilo-chosen-'));
    mkdirSync(join(repository, 'node_modules/@kntnt'), { recursive: true });
    for (const name of readdirSync(join(core, 'node_modules'))) {
      if (name !== '@kntnt' && !name.startsWith('.')) symlinkSync(join(core, 'node_modules', name), join(repository, 'node_modules', name));
    }
    symlinkSync(core, join(repository, 'node_modules/@kntnt/konzilo'));
    for (const [path, contents] of Object.entries(files)) {
      mkdirSync(dirname(join(repository, path)), { recursive: true });
      writeFileSync(join(repository, path), contents);
    }
    built = nodeSync([astro, 'build'], { cwd: repository, encoding: 'utf8', env: astroEnvironment });
  });

  after(() => {
    rmSync(repository, { recursive: true, force: true });
  });

  test('builds', () => {
    assert.equal(built.status, 0, built.stderr + built.stdout);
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
