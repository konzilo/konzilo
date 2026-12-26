// Link notes and a paged list's printed line on a site Astro builds and its dev
// server answers (link-notes.js, ADR 0085): every page a build writes, a
// share link's build below a base of its own and the dev server's answers,
// the live preview's among them, give the links of their main content as
// notes and a paged list's page as a line, which neither the Markdown
// alternate nor llms-full.txt holds; and a site that turns the notes off in
// konzilo({ linkNotes: false }) has none of them in a build, a share link's
// build or the live preview, but keeps the line.

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { astroConfig, astroEnvironment, nodeSync } from './lib/astro.js';
import { postFile, settingsFile } from './lib/content.js';
import { PRINT_STYLE } from '../src/astro/link-notes.js';

const core = fileURLToPath(new URL('../', import.meta.url));
const astro = join(core, 'node_modules/astro/bin/astro.mjs');
const integration = join(core, 'src/astro/index.js');

const site = {
  language: 'en_GB',
  types: {
    post: {
      label: 'Article', plural: 'Articles', collection: 'articles', address: '/{slug}/', elements: ['paragraph', 'footnotes', 'embed', 'post-list'],
      fields: { date: {}, categories: { taxonomy: 'category' } },
    },
  },
  taxonomies: {
    category: { label: 'Category', plural: 'Categories', collection: 'categories', address: '/category/{slug}/' },
  },
  presentations: { list: { label: 'List', options: {} } },
};

const LAYOUT = [
  '---',
  `import Head from ${JSON.stringify(join(core, 'src/astro/Head.astro'))};`,
  'const { entry, page } = Astro.props;',
  '---',
  '<html lang="en-GB"><head><meta charset="utf-8" /><Head entry={entry} page={page} /></head><body>',
  '<header><a href="/">The Quiet Lantern</a></header>',
  '<main><nav aria-label="Breadcrumbs"><a href="/">Home</a></nav><slot /></main>',
  '<footer><a href="/privacy/">Privacy</a></footer>',
  '</body></html>',
  '',
].join('\n');

const DESIGN = {
  'src/layouts/Page.astro': LAYOUT,
  'src/components/List.astro': [
    '---',
    `import Pager from ${JSON.stringify(join(core, 'src/astro/Pager.astro'))};`,
    'const { posts, pager } = Astro.props;',
    '---',
    '<ul class="list">{posts.map(({ entry, url }) => <li><a href={url}>{entry.data.title}</a></li>)}</ul>',
    '{pager && <Pager pager={pager} />}',
    '',
  ].join('\n'),
  // A term's page, one post a page, whose presentation draws its pager itself.
  'src/components/TermPage.astro': [
    '---',
    `import { termPages } from ${JSON.stringify(join(core, 'src/astro/post-lists.js'))};`,
    "import Page from '../layouts/Page.astro';",
    'export async function getStaticPaths({ routePattern }) {',
    '  return termPages(routePattern, { number: 1 });',
    '}',
    'const { term, page, posts, pager } = Astro.props;',
    '---',
    '<Page entry={term} page={page}><h1>{term.data.name}</h1><ul>{posts.map(({ entry, url }) => <li><a href={url}>{entry.data.title}</a></li>)}</ul>',
    '{pager && <div class="konzilo-pager"><ol>{pager.items.map((item) => item.gap ? <li>…</li> : <li><a href={item.url} aria-current={item.current ? "page" : undefined}>{item.number}</a></li>)}</ol></div>}',
    '</Page>',
    '',
  ].join('\n'),
  'src/pages/[...slug].astro': [
    '---',
    "import { getCollection, render } from 'astro:content';",
    `import { postPages } from ${JSON.stringify(join(core, 'src/astro/post-lists.js'))};`,
    `import Body from ${JSON.stringify(join(core, 'src/astro/Body.astro'))};`,
    "import Page from '../layouts/Page.astro';",
    'export async function getStaticPaths() {',
    "  return (await postPages((await getCollection('articles')).filter(({ id }) => id !== '/'))).map(({ entry, page, param }) => ({ params: { slug: param }, props: { entry, page } }));",
    '}',
    'const { entry, page } = Astro.props;',
    'const { Content } = await render(entry);',
    '---',
    '<Page entry={entry} page={page}><article><h1>{entry.data.title}</h1><Body post={entry} page={page}><Content /></Body></article></Page>',
    '',
  ].join('\n'),
  // The start page an Admin chose, with its list's later pages at /page/2/ and on.
  'src/pages/[...start].astro': [
    '---',
    "import { render } from 'astro:content';",
    `import { startPages } from ${JSON.stringify(join(core, 'src/astro/site-languages.js'))};`,
    `import Body from ${JSON.stringify(join(core, 'src/astro/Body.astro'))};`,
    "import Page from '../layouts/Page.astro';",
    'export function getStaticPaths() {',
    "  return startPages('start');",
    '}',
    'const { entry, page } = Astro.props;',
    'const { Content } = await render(entry);',
    '---',
    '<Page entry={entry} page={page}><h1>{entry.data.title}</h1><Body post={entry} page={page}><Content /></Body></Page>',
    '',
  ].join('\n'),
  // A page of the site's own without a <main>.
  'src/pages/bare.astro': '<html lang="en-GB"><head><meta charset="utf-8" /></head><body><p><a href="/harbour/">The harbour</a></p></body></html>\n',
};

const HARBOUR = [
  'Read [about the keeper](/about-the-keeper/) and the [Fresnel lens](https://www.lighthouses.org/fresnel)[^1], then [the keeper again](/about-the-keeper/).',
  'Write to [the keeper](mailto:keeper@example.com) or go [to the end](#the-end).',
  'https://www.youtube.com/watch?v=Kz3pQ8vXw1A',
  '::post-list{type="post" include="category:quiet" order="title" number="1" pages="true" presentation="list"}',
  '[^1]: As the [lens makers](https://lens.example/) tell it.',
].join('\n\n');

const files = {
  'content/articles/harbour.md': postFile({ title: 'Harbour lights', date: new Date('2026-10-01T08:00:00Z'), categories: ['news'], body: HARBOUR }),
  'content/articles/about-the-keeper.md': postFile({ title: 'About the keeper', date: new Date('2026-10-02T08:00:00Z'), categories: ['news'], body: 'She keeps the light.' }),
  ...Object.fromEntries(['one', 'two', 'three'].map((slug, at) => [`content/articles/${slug}.md`, postFile({ title: `Quiet ${slug}`, date: new Date(`2026-10-0${at + 3}T08:00:00Z`), categories: ['quiet'], body: 'Quiet.' })])),
  'content/start.post.md': postFile({ title: 'Welcome', date: new Date('2026-09-01T08:00:00Z'), categories: ['news'], body: 'The quiet ones.\n\n::post-list{type="post" include="category:quiet" order="title" number="1" pages="true" presentation="list"}' }),
  'content/categories/news.json': `${JSON.stringify({ name: 'News' })}\n`,
  'content/categories/quiet.json': `${JSON.stringify({ name: 'Quiet' })}\n`,
  'content/settings.json': settingsFile(site, { identity: { title: 'The Quiet Lantern' }, groups: { ai: { types: { post: { llmsFull: true } } } } }),
};

const OPTIONS = { presentations: { list: './src/components/List.astro' }, termPage: './src/components/TermPage.astro' };

const repositories = [];
after(() => {
  for (const repository of repositories) rmSync(repository, { recursive: true, force: true });
});

// A site repository of the design and the content, with the core's npm
// package as a site installs it, and `options` for the integration.
function siteRepository(options = OPTIONS) {
  const repository = mkdtempSync(join(tmpdir(), 'konzilo-link-notes-'));
  repositories.push(repository);
  mkdirSync(join(repository, 'node_modules/@konzilo'), { recursive: true });
  for (const entry of readdirSync(join(core, 'node_modules'))) {
    if (!entry.startsWith('.')) symlinkSync(join(core, 'node_modules', entry), join(repository, 'node_modules', entry));
  }
  symlinkSync(core, join(repository, 'node_modules/@konzilo/core'));
  const all = {
    'astro.config.mjs': astroConfig(integration, options),
    'src/content.config.mjs': `import { collections as konziloCollections } from ${JSON.stringify(integration)};\n\nexport const collections = konziloCollections();\n`,
    'site-description.json': JSON.stringify(site),
    ...DESIGN,
    ...files,
  };
  for (const [path, contents] of Object.entries(all)) {
    mkdirSync(dirname(join(repository, path)), { recursive: true });
    writeFileSync(join(repository, path), contents);
  }
  return repository;
}

const build = (repository, ...args) => {
  const built = nodeSync([astro, 'build', ...args], { cwd: repository, encoding: 'utf8', env: astroEnvironment });
  assert.equal(built.status, 0, `${built.stdout}\n${built.stderr}`);
};

const note = (n) => `<span class="konzilo-link-note" data-konzilo-print>[${n}]</span>`;
const item = (n, address) => `<p class="konzilo-link-notes-item"><span class="konzilo-link-notes-number">[${n}]</span> ${address}</p>`;
const line = (words) => `<p class="konzilo-printed-page" data-konzilo-print>${words}</p>`;

// What a page of the harbour holds for paper: its notes, in order, its list,
// and its line, all on the public origin.
function assertHarbourNotes(html, { first = true } = {}) {
  const body = html.slice(html.indexOf('<body')).replaceAll('\n', ' ');
  assert.ok(html.includes(`<style>${PRINT_STYLE}</style></head>`), 'the core\'s rule in the head');
  assert.ok(html.includes(`about the keeper</a>${note(1)}`), body);
  assert.ok(html.includes(`Fresnel lens</a>${note(2)}`), body);
  assert.ok(html.includes(`the keeper again</a>${note(1)}`), body);
  assert.ok(html.includes(`lens makers</a>${note(4)}`), body);
  assert.equal(html.match(/konzilo-link-note"/g).length, 5, 'one number a link that takes one, the listed post among them');
  // The list's post, by title one, three, two, before the footnote.
  const listed = `https://www.example.com/${first ? 'one' : 'three'}/`;
  assert.ok(html.includes(`<a href="${listed.slice('https://www.example.com'.length)}">Quiet ${first ? 'one' : 'three'}</a>${note(3)}`) || html.includes(`">Quiet ${first ? 'one' : 'three'}</a>${note(3)}`), body);
  assert.ok(html.includes(`<div class="konzilo-link-notes" data-konzilo-print><p class="konzilo-link-notes-heading">Links</p>${item(1, 'https://www.example.com/about-the-keeper/')}${item(2, 'https://www.lighthouses.org/fresnel')}${item(3, listed)}${item(4, 'https://lens.example/')}</div></main>`), body);
  assert.ok(!/<header>.*konzilo-link-note.*<\/header>/s.test(html) && !/<footer>.*konzilo-link-note/s.test(html), 'the header and the footer take none');
}

// Markdown made from a page of the harbour, which holds none of what is written for paper.
function assertNoNotes(markdown) {
  assert.ok(markdown.includes('Read [about the keeper](https://www.example.com/about-the-keeper/) and the [Fresnel lens](https://www.lighthouses.org/fresnel)'), markdown);
  assert.doesNotMatch(markdown, /^Links$|\[\d\] https:|of the list at/m);
}

describe('a site built with astro build for https://www.example.com', () => {
  let repository;
  const read = (path, dist = 'dist') => readFileSync(join(repository, dist, path), 'utf8');

  before(() => {
    repository = siteRepository();
    build(repository);
    // A share link's build, below a base of its own.
    build(repository, '--base', '/share/abc/', '--outDir', './share-dist');
  });

  test('gives the links of a post\'s main content as notes on paper, and a list of their whole addresses closing it, but not those of its header, footer or breadcrumbs', () => {
    const html = read('harbour/index.html');
    assertHarbourNotes(html);
    // The list with pages: its first page, which says it is one of three.
    assert.ok(html.includes(`</nav>${line('Page 1 of 3 of the list at https://www.example.com/harbour/')}`), html.slice(html.indexOf('<body')));
  });

  test('prints a paged list\'s later page with a line naming its page, its count and its first page, and a term\'s later page whose pager its presentation draws', () => {
    const html = read('harbour/page/2/index.html');
    assertHarbourNotes(html, { first: false });
    assert.ok(html.includes(`</nav>${line('Page 2 of 3 of the list at https://www.example.com/harbour/')}`), html.slice(html.indexOf('<body')));
    const term = read('category/quiet/page/3/index.html');
    assert.ok(term.includes(`</ol></div>${line('Page 3 of 3 of the list at https://www.example.com/category/quiet/')}`), term.slice(term.indexOf('<body')));
    assert.ok(term.includes(`<style>${PRINT_STYLE}</style>`), 'the core\'s rule in the head');
  });

  test('prints the start page\'s later page with a line naming the start page as its list\'s first page', () => {
    const html = read('page/2/index.html');
    assert.ok(html.includes(`</nav>${line('Page 2 of 3 of the list at https://www.example.com/')}`), html.slice(html.indexOf('<body')));
    const first = read('index.html');
    assert.ok(first.includes(`</nav>${line('Page 1 of 3 of the list at https://www.example.com/')}`), first.slice(first.indexOf('<body')));
  });

  test('builds a page without a <main> as before', () => {
    const html = read('bare/index.html');
    assert.match(html, /<p><a href="\/harbour\/">The harbour<\/a><\/p>/);
    assert.doesNotMatch(html, /data-konzilo-print|<style>/);
  });

  test('keeps the notes and the line out of the Markdown alternate and llms-full.txt', () => {
    for (const text of [read('harbour.md'), read('llms-full.txt')]) assertNoNotes(text);
  });

  test('gives a share link\'s pages the same notes, each address of the site\'s own on the public origin', () => {
    assertHarbourNotes(read('harbour/index.html', 'share-dist'));
  });
});

describe('a site that turns the notes off', () => {
  test('has no number or list in any page, a share link\'s among them, but keeps a paged list\'s line', () => {
    const repository = siteRepository({ ...OPTIONS, linkNotes: false });
    build(repository);
    build(repository, '--base', '/share/abc/', '--outDir', './share-dist');
    for (const dist of ['dist', 'share-dist']) {
      const pages = readdirSync(join(repository, dist), { recursive: true }).filter((path) => path.endsWith('.html'));
      for (const path of pages) assert.doesNotMatch(readFileSync(join(repository, dist, path), 'utf8'), /class="konzilo-link-note/, `${dist}/${path}`);
      assert.ok(readFileSync(join(repository, dist, 'harbour/page/2/index.html'), 'utf8').includes(line('Page 2 of 3 of the list at https://www.example.com/harbour/')), dist);
    }
  });

  test('is refused anything but true or false', () => {
    const repository = siteRepository({ ...OPTIONS, linkNotes: 'no' });
    const built = nodeSync([astro, 'build'], { cwd: repository, encoding: 'utf8', env: astroEnvironment });
    assert.notEqual(built.status, 0);
    assert.match(`${built.stdout}\n${built.stderr}`, /linkNotes must be true or false/);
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

// Astro's dev server, as a local site and the live preview run it, and the live preview's of a
// site that turns the notes off.
for (const { preview, notes } of [{ preview: false, notes: true }, { preview: true, notes: true }, { preview: true, notes: false }]) {
  describe(`${preview ? 'the live preview\'s dev server' : 'the dev server'}${notes ? '' : ' of a site that turns the notes off'}`, () => {
    let server;
    let origin;

    before(async () => {
      const repository = siteRepository(notes ? OPTIONS : { ...OPTIONS, linkNotes: false });
      const port = await freePort();
      origin = `http://127.0.0.1:${port}`;
      const env = { ...astroEnvironment, ...(preview ? { KONZILO_PREVIEW: '1' } : {}) };
      server = spawn(process.execPath, [astro, 'dev', '--host', '127.0.0.1', '--port', String(port), '--ignore-lock'], { cwd: repository, env, stdio: 'ignore', detached: true });
      await until(async () => (await (await fetch(`${origin}/harbour/`)).text()).includes('Harbour lights'), 90_000);
    });

    after(() => {
      try {
        process.kill(-server.pid);
      } catch {
        // It has ended already.
      }
    });

    test(notes ? 'answers a page with its notes and its paged list\'s line, as a build writes them' : 'answers a page with no number or list, but its paged list\'s line', async () => {
      const html = await (await fetch(`${origin}/harbour/page/2/`)).text();
      if (notes) assertHarbourNotes(html, { first: false });
      else assert.doesNotMatch(html, /class="konzilo-link-note/);
      assert.ok(html.includes(`</nav>${line('Page 2 of 3 of the list at https://www.example.com/harbour/')}`), html.slice(html.indexOf('<body')));
    });

    if (!preview) {
      test('answers the page\'s Markdown alternate without them', async () => {
        const markdown = await (await fetch(`${origin}/harbour.md`)).text();
        assertNoNotes(markdown);
      });
    }
  });
}
