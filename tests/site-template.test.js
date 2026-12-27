// The site template (site-template/files/), drawn with Konzilo's components in
// the default design and built by Astro as a new site repository has it, from
// content files the intake's command
// writes: its header shows the site's logo, linking to the start page, named by
// the logo's alt text, or a placeholder with the site's title beside it where
// there is no logo, and each
// page's <title> takes the title, among Konzilo's search and
// sharing tags in its head, with the links to the site's icons;
// its footer shows the publisher's details after the footer text, or none of
// them without a publisher's name. Its 404 page, 404.html, shows
// the page an Admin chose in the site's frame, or the core's plain text in
// the site's language. An article shows its headline, its meta line after its
// standfirst, by its type's format: its date, its category and its authors in
// the order the editor gave them, each linked to its page where its taxonomy
// has pages, and its topics, and a canvas has
// neither header nor footer. On a
// site in several
// languages its frame shows the menu, the settings and the title of the
// page's language.

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { previewDrawn } from '../src/astro/preview-drawn.js';
import { DRAWN_MESSAGE } from '../src/cms/preview/paths.js';
import { DEFAULT_DESIGN } from '../src/design/whole.js';
import { copyDemoContent, demoContentOf } from '../src/demo-content.js';
import { demoSource } from '../src/demo-source.js';
import { siteDescription } from '../src/site-description.js';
import { astroEnvironment, nodeSync, watchingConfig } from './lib/astro.js';
import { drawItself } from './lib/own-directives.js';
import { paragraphs, post, term, writeContent } from './lib/content.js';
import { drawing, plainImage, sharp, shortHash } from './lib/images.js';
import { run, sourcePost } from './lib/intake.js';
import { unprinted } from './lib/html.js';

const template = fileURLToPath(new URL('../site-template/files/', import.meta.url));
const core = fileURLToPath(new URL('../', import.meta.url));
const astro = join(core, 'node_modules/astro/bin/astro.mjs');

// The demo model's posts, as a build hands them out: an article
// by two authors, the one first who is not first by name, in a category below
// another, with two topics, and a page.
const posts = [
  post({
    ID: 1,
    slug: 'harbour-lights',
    title: 'Harbour lights',
    modified: '2026-10-02 09:00:00',
    body: paragraphs('The lantern keeps the harbour.'),
    terms: {
      authors: [term('rafael-berg', 'Rafael Berg', { taxonomy: 'authors' }), term('ines-holm', 'Ines Holm', { taxonomy: 'authors', description: 'Writes of the northern harbours.' })],
      category: [term('local', 'Local news', { taxonomy: 'category', parent: 'news' })],
      topics: [term('lanterns', 'Lanterns', { taxonomy: 'topics' }), term('harbours', 'Harbours', { taxonomy: 'topics' })],
    },
    term_parents: { category: [term('news', 'News', { taxonomy: 'category', description: 'What happened.' })] },
  }),
  post({ ID: 2, type: 'page', slug: 'about', title: 'About', modified: '2026-10-02 09:00:00', body: paragraphs('About us.') }),
];

// A site repository as `new-site` makes one from the template, its node
// modules the core's, with the core itself as the Konzilo package. The core's
// hidden folders in node_modules stay out, Vite's cache of a dev server among
// them, which each repository keeps for itself (lib/astro.js).
function siteRepository() {
  const repository = mkdtempSync(join(tmpdir(), `konzilo-template-${process.pid}-`));
  for (const file of ['astro.config.mjs', 'site-description.json']) cpSync(join(template, file), join(repository, file));
  cpSync(join(template, 'src'), join(repository, 'src'), { recursive: true });
  for (const file of readdirSync(join(repository, 'src'), { recursive: true })) {
    const path = join(repository, 'src', file);
    if (path.endsWith('.astro') || path.endsWith('.mjs')) writeFileSync(path, readFileSync(path, 'utf8').replaceAll('@NAME@', 'lantern'));
  }
  const modules = join(repository, 'node_modules');
  mkdirSync(join(modules, '@konzilo'), { recursive: true });
  for (const name of readdirSync(join(core, 'node_modules'))) {
    if (!name.startsWith('.')) symlinkSync(join(core, 'node_modules', name), join(modules, name));
  }
  symlinkSync(core, join(modules, '@konzilo/core'));
  mkdirSync(join(repository, 'content'));
  return repository;
}

// Export the posts with the site settings, as a build does, then build: the
// built page at a path, null for a file the build did not write, and
// `warnings`, none.
function build(repository, identity, { given = posts, settings: own = {}, menu = [], files = {} } = {}) {
  const file = join(repository, 'site-settings.json');
  writeFileSync(file, JSON.stringify({ menus: { main: menu }, settings: { footerText: 'Open every day.', ...own }, redirects: [], identity }));
  const exported = writeContent(repository, given);
  assert.equal(exported.status, 0, exported.stderr);
  // Content files of the test's own, as the intake writes them, over those.
  for (const [path, contents] of Object.entries(files)) {
    mkdirSync(join(repository, 'content', path, '..'), { recursive: true });
    writeFileSync(join(repository, 'content', path), contents);
  }
  const built = nodeSync([astro, 'build'], { cwd: repository, encoding: 'utf8', env: astroEnvironment });
  assert.equal(built.status, 0, built.stderr + built.stdout);
  const page = (path) => (existsSync(join(repository, 'dist', path)) ? unprinted(readFileSync(join(repository, 'dist', path), 'utf8')) : null);
  return page;
}

const header = (html) => /<header [^>]*class="kz-header"[^>]*>(.*?)<\/header>/s.exec(html)?.[1];
// A page's main content, without what stands beside it in the page's <main>, the related posts.
const main = (html) => /<main [^>]*class="kz-page-main"[^>]*>(.*?)<\/main>/s.exec(html)?.[1].replace(/<section [^>]*data-konzilo-beside.*$/s, '');
// "Recommended reading", the section beside an article's main content.
const recommended = (html) => /<section [^>]*data-konzilo-beside[^>]*>(.*?)<\/section>/s.exec(html ?? '')?.[1] ?? null;
// The publisher the site template's demo content gives, whose details its footer shows.
const demoPublisher = JSON.parse(readFileSync(new URL('../site-template/demo-content/settings.json', import.meta.url), 'utf8')).search.publisher;

const footer = (html) => /<footer [^>]*class="kz-footer"[^>]*>(.*?)<\/footer>/s.exec(html)?.[1];
const head = (html) => /<head>(.*?)<\/head>/s.exec(html)?.[1];
const title = (html) => /<title>(.*?)<\/title>/s.exec(html)?.[1];
// A meta line's markup, without what the design marks its parts by.
const metaLine = (html) => /<p class="kz-article-meta"[^>]*><span class="kz-article-line">(.*?)<\/span>(?:<span class="kz-article-topics">.*?)?<\/p>/s.exec(html ?? '')?.[1].replace(/<\/?span[^>]*>| class="[^"]*"/g, '');
// A page's title, its <h1>.
const heading = (html) => /<h1 [^>]*>(.*?)<\/h1>/s.exec(html ?? '')?.[1];
// The posts a list links, each by its address and its headline.
const listed = (html) => [...(html ?? '').matchAll(/<a class="kz-(?:card|content)-link" href="([^"]*)"[^>]*>([^<]*)<\/a>/g)].map(([, href, name]) => [href, name]);

// The links of the main menu in the header, each its address and its words.
const menuLinks = (html) => [...(/<ul class="kz-megamenu-links">.*?<\/ul>/s.exec(header(html) ?? '')?.[0] ?? '').matchAll(/<a href="([^"]*)"[^>]*><span [^>]*>([^<]*)<\/span>/g)].map(([, href, words]) => `${href} ${words}`);

// A page of the test's own at `path` under src/pages/, which writes what siteMenu() gives the
// main menu of its language as JSON, read back from the built page at `built` by `menuOf`.
function menuPage(repository, path) {
  const file = join(repository, 'src/pages', path);
  mkdirSync(join(file, '..'), { recursive: true });
  writeFileSync(file, [
    '---',
    "import { siteMenu } from '@konzilo/core/astro/site-settings';",
    "const menu = await siteMenu('main', Astro.url);",
    '---',
    '<pre id="menu" set:html={JSON.stringify(menu)}></pre>',
    '',
  ].join('\n'));
  return file;
}

const menuOf = (html) => JSON.parse(/<pre id="menu"[^>]*>(.*?)<\/pre>/s.exec(html)[1]);

// The publisher's details in a footer, each line as a visitor reads it.
const details = (html) => /<address\b[^>]*>(.*?)<\/address>/s.exec(html)?.[1].split('<br>').map((line) => line.replace(/<[^>]+>/g, '').replaceAll('&#39;', "'").trim());
// The link the header leads to the start page by: where it leads, its name, and what it shows.
const identity = (html) => {
  const [, attributes, shown] = /<a ([^>]*class="kz-header-identity"[^>]*)>(.*?)<\/a>/s.exec(header(html) ?? '') ?? [];
  const given = (name, text = attributes) => new RegExp(`(?:^| )${name}="([^"]*)"`).exec(text ?? '')?.[1];
  return { href: given('href'), name: given('aria-label'), logos: [...(shown ?? '').matchAll(/<img ([^>]*)>/g)].map(([, image]) => given('src', image)), title: /<span class="kz-brand-name"><span>(.*?)<\/span>/s.exec(shown ?? '')?.[1] };
};
// The default design's logos, as a build serves them.
const PLACEHOLDER = /^\/_astro\/design\.[0-9a-f]+\/konzilo-default\/logo(?:-dark)?\.svg$/;

// A privacy policy is a page, which may place the right to object beside what it says of the
// counting (ADR 0049); an article and a canvas have no need of it.
test('lets a page place the right to object, and neither an article nor a canvas', () => {
  const declared = JSON.parse(readFileSync(join(template, 'site-description.json'), 'utf8'));
  const result = run({
    'pages/aaaaaaaaaaaa.md': sourcePost({ title: 'Privacy policy', slug: 'privacy-policy', status: 'published' }, '::consent-objection'),
    'articles/bbbbbbbbbbbb.md': sourcePost({ title: 'News', slug: 'news', status: 'published', headline: 'News' }, '::consent-objection'),
    'canvases/cccccccccccc.md': sourcePost({ title: 'Landing', slug: 'landing', status: 'published' }, '::consent-objection'),
  }, declared);
  assert.deepEqual(result.refusals.map(({ post, name, block }) => [post.type, name, block.name]).sort(), [
    ['article', 'refusal.element-not-taken', 'consent-objection'],
    ['canvas', 'refusal.element-not-taken', 'consent-objection'],
  ]);
});

describe('the site template, built by Astro', () => {
  let repository;
  let logo;

  before(() => {
    repository = siteRepository();
    logo = join(repository, 'lantern.svg');
    writeFileSync(logo, drawing({ width: 240, height: 60 }));
  });

  after(() => {
    rmSync(repository, { recursive: true, force: true });
  });

  test('shows the logo in the header, linking to the start page, named by its alt text, and the title in each page\'s <title>', () => {
    const page = build(repository, { title: 'Lantern &amp; Co', logo: { id: 12, original: logo, alt: 'A lantern by the harbour' }, icon: null });

    const { href, name, logos, title: beside } = identity(page('index.html'));
    assert.deepEqual([href, name, beside], ['/', 'A lantern by the harbour', undefined]);
    assert.match(logos[0], new RegExp(`^/_astro/logo-${shortHash(drawing({ width: 240, height: 60 }))}\\.[^"]+\\.svg$`));
    assert.equal(new Set(logos).size, 1, 'one logo, on light grounds and on dark');
    assert.doesNotMatch(page('index.html'), /design\.[0-9a-f]+\/konzilo-default\/logo/, 'and the placeholder nowhere');
    assert.equal(title(page('index.html')), 'Lantern &amp; Co');
    // An article's title tag is what its teaser shows, its main headline, with the site's
    // separator and its name, and a page's what its teaser shows, its title.
    assert.equal(title(page('harbour-lights/index.html')), 'Harbour lights – Lantern &amp; Co');
    assert.equal(title(page('pages/about/index.html')), 'About – Lantern &amp; Co');
  });

  test('names the link by the title where the logo has no alt text, and shows a placeholder with the title beside it where there is no logo', () => {
    const plain = build(repository, { title: 'Lantern', logo: { id: 12, original: logo, alt: '' }, icon: null });
    assert.equal(identity(plain('index.html')).name, 'Lantern');

    const without = build(repository, { title: 'Lantern', logo: null, icon: null });
    const shown = identity(without('index.html'));
    assert.deepEqual([shown.href, shown.name, shown.title], ['/', 'Lantern', 'Lantern']);
    assert.equal(shown.logos.length, 2, 'for light grounds and for dark');
    for (const address of shown.logos) {
      assert.match(address, PLACEHOLDER);
      assert.doesNotMatch(without(address.slice(1)), /<text|<title|<desc|aria-label/, 'it holds no words');
    }
  });

  // What tells a machine whose the site is knows of no placeholder: its structured data and icons.
  test('keeps the placeholder in the frame, out of the structured data and the icons', () => {
    const page = build(repository, { title: 'Lantern', logo: null, icon: null }, { settings: { search: { publisher: { name: 'Lantern Bay AB' } } } });
    for (const path of ['index.html', 'harbour-lights/index.html']) {
      const graph = JSON.parse(/<script type="application\/ld\+json">(.*?)<\/script>/s.exec(page(path))[1])['@graph'];
      assert.equal(graph.some((node) => 'logo' in node), false, path);
      assert.doesNotMatch(head(page(path)), /logo(?:-dark)?\.svg|rel="(?:icon|apple-touch-icon|manifest)"/, path);
    }
    assert.equal(page('icon.svg'), null);
    assert.equal(page('site.webmanifest'), null);
  });

  // The site's name is its title alone: the template keeps no name of
  // its own, such as the one `new-site` gave its repository.
  test('shows no name of its own while the site has no title, and an empty link to the start page nowhere', () => {
    const untitled = build(repository, { title: '', logo: null, icon: null });
    assert.doesNotMatch(untitled('index.html').replaceAll('/harbour-lights/', ''), /lantern(?! keeps the harbour)|@NAME@/i);
    assert.deepEqual([identity(untitled('index.html')).name, identity(untitled('index.html')).title], ['Home', undefined]);

    const logoAlone = build(repository, { title: '', logo: { id: 12, original: logo, alt: '' }, icon: null });
    assert.doesNotMatch(header(logoAlone('index.html')), /lantern|@NAME@/i);
    assert.deepEqual([identity(logoAlone('index.html')).href, identity(logoAlone('index.html')).name], ['/', 'Home']);
  });

  // What a design's `header.identity` shows of the brand, with a name and without, is held in
  // design-frame.test.js, for each; a build holds that a site without a title is built at all.
  test('shows its logo in the header and the footer where it has no title and its design shows the name, and says "undefined" nowhere', () => {
    const design = (identity) => ({ 'design/design.json': JSON.stringify({ konzilo: DEFAULT_DESIGN.konzilo, settings: { header: { identity } } }) });
    for (const [shows, own, address] of [
      ['name', { id: 12, original: logo, alt: '' }, /^\/_astro\/logo-[^"]+\.svg$/],
      ['both', null, /^\/_astro\/design\.[0-9a-f]+\/konzilo-default\/logo\.svg$/],
    ]) {
      const page = build(repository, { title: '', logo: own, icon: null }, { files: design(shows) });
      for (const path of ['index.html', 'harbour-lights/index.html', 'pages/about/index.html', '404.html', 'search/index.html']) {
        const { logos, name, title: beside } = identity(page(path));
        assert.deepEqual([name, beside], ['Home', undefined], `${shows}, ${path}`);
        assert.match(logos[0], address, `${shows}, ${path}`);
        const brand = /<span class="kz-brand"[^>]*>(.*?)<\/span><\/span>/s.exec(footer(page(path)))?.[1] ?? '';
        assert.match(brand, /<img [^>]*alt="Home"/, `${shows}, ${path}`);
        assert.doesNotMatch(brand, /kz-brand-name/, `${shows}, ${path}`);
        assert.doesNotMatch(page(path).replace(/<script\b.*?<\/script>/gs, ''), /undefined/, `${shows}, ${path}`);
      }
    }
    rmSync(join(repository, 'content/design'), { recursive: true });
  });

  test('shows the cookie declaration after the body of the post chosen as the cookie policy, a page or an article, and of no other', () => {
    const identity = { title: 'Lantern', logo: null, icon: null };
    const page = build(repository, identity, { settings: { legalPages: { cookiePolicy: '2' } } });
    assert.match(main(page('pages/about/index.html')), /<p>About us\.<\/p>\s*<div class="kz-declaration"/);
    assert.doesNotMatch(page('harbour-lights/index.html'), /kz-declaration"/);

    const article = build(repository, identity, { settings: { legalPages: { cookiePolicy: '1' } } });
    assert.match(main(article('harbour-lights/index.html')), /<p>The lantern keeps the harbour\.<\/p>\s*<div class="kz-declaration"/);
    assert.doesNotMatch(article('pages/about/index.html'), /kz-declaration"/);
  });

  test('loads the design and what draws the components on every page, the start page\'s list among what they reach', () => {
    const page = build(repository, { title: 'Lantern', logo: null, icon: null });
    const styles = (html) => [
      ...[...html.matchAll(/<link [^>]*rel="stylesheet"[^>]*href="\/([^"]+)"/g)].map(([, file]) => page(file)),
      ...[...html.matchAll(/<style[^>]*>(.*?)<\/style>/gs)].map(([, css]) => css),
    ].join('');
    for (const path of ['index.html', 'harbour-lights/index.html', 'pages/about/index.html', '404.html']) {
      assert.match(styles(page(path)), /--kz-theme-primary: #0F5C4D;/, path);
      assert.match(styles(page(path)), /\.kz-header-identity\{/, path);
    }
    assert.match(main(page('index.html')), /<div class="kz-post-list" data-konzilo-presentation="cards">/);
  });

  test('shows an article\'s headline and its topics, outside its body text\'s own lists', () => {
    const page = build(repository, { title: 'Lantern', logo: null, icon: null })('harbour-lights/index.html');
    const topics = /<span class="kz-article-topics">(.*?)<\/p>/s.exec(page)?.[1];
    assert.deepEqual([...topics.matchAll(/<span class="kz-pill">(.*?)<\/span>/g)].map(([, topic]) => topic), ['Harbours', 'Lanterns']);
    assert.ok(page.indexOf(topics) < page.indexOf('kz-body-text'), 'above the body text');
    assert.equal(heading(page), 'Harbour lights');
  });

  test('shows an article\'s meta line by the article\'s format after its headline, its authors in the order the editor gave them, as its structured data names them', () => {
    const page = build(repository, { title: 'Lantern', logo: null, icon: null })('harbour-lights/index.html');
    const line = metaLine(main(page));
    assert.equal(line, 'Published on <time datetime="2026-10-01T08:00:00.000Z">1 October 2026</time> in Local news by Rafael Berg, Ines Holm', 'no links while the taxonomies have no pages');
    assert.match(main(page), /<\/h1><\/hgroup><p class="kz-article-meta"/, 'after the headline');
    const graph = JSON.parse(/<script type="application\/ld\+json">(.*?)<\/script>/s.exec(page)[1])['@graph'];
    const people = graph.find((node) => node['@type'] === 'Article').author.map(({ '@id': id }) => graph.find((node) => node['@id'] === id));
    assert.deepEqual(people, [
      { '@type': 'Person', '@id': 'https://www.example.com/#author-rafael-berg', name: 'Rafael Berg' },
      { '@type': 'Person', '@id': 'https://www.example.com/#author-ines-holm', name: 'Ines Holm' },
    ]);
  });

  test('links each author in the meta line to the author\'s page once the authors declare an address, which shows the biography and what the author wrote', () => {
    const description = join(repository, 'site-description.json');
    const declared = readFileSync(description, 'utf8');
    try {
      const read = JSON.parse(declared);
      writeFileSync(description, JSON.stringify({ ...read, taxonomies: { ...read.taxonomies, authors: { address: '/authors/{slug}/' } } }));
      const page = build(repository, { title: 'Lantern', logo: null, icon: null });
      assert.match(metaLine(main(page('harbour-lights/index.html'))), / by <a href="\/authors\/rafael-berg\/">Rafael Berg<\/a>, <a href="\/authors\/ines-holm\/">Ines Holm<\/a>$/);
      const author = main(page('authors/ines-holm/index.html'));
      assert.equal(heading(author), 'Ines Holm');
      assert.match(author, /<\/h1>.*?Writes of the northern harbours\./s);
      assert.deepEqual(listed(author), [['/harbour-lights/', 'Harbour lights']]);
      const graph = JSON.parse(/<script type="application\/ld\+json">(.*?)<\/script>/s.exec(page('harbour-lights/index.html'))[1])['@graph'];
      assert.equal(graph.find((node) => node['@id'] === 'https://www.example.com/#author-ines-holm').url, 'https://www.example.com/authors/ines-holm/');
    } finally {
      writeFileSync(description, declared);
    }
  });

  test('shows a page\'s meta line after its heading where an Admin gives pages a format, and none where pages have none', () => {
    const identity = { title: 'Lantern', logo: null, icon: null };
    assert.equal(metaLine(main(build(repository, identity)('pages/about/index.html'))), undefined);
    const page = build(repository, identity, { settings: { metaLine: { types: { page: { format: 'Kept by the friends of the harbour' } } } } })('pages/about/index.html');
    assert.equal(metaLine(main(page)), 'Kept by the friends of the harbour');
    assert.match(main(page), /<\/h1><\/hgroup><p class="kz-article-meta"/);
  });

  test('draws a canvas without the header and the footer, which an article and a page have', () => {
    const landing = post({ ID: 3, type: 'canvas', slug: 'spring', title: 'Spring', modified: '2026-10-02 09:00:00', body: paragraphs('A landing page alone.') });
    const page = build(repository, { title: 'Lantern', logo: null, icon: null }, { given: [...posts, landing] });
    const shown = page('landing/spring/index.html');
    assert.match(shown, /A landing page alone\./);
    assert.equal(header(shown), undefined);
    assert.equal(footer(shown), undefined);
    assert.match(shown, /<title>Spring – Lantern<\/title>/, 'with Konzilo\'s head still');
    for (const path of ['harbour-lights/index.html', 'pages/about/index.html']) {
      assert.ok(header(page(path)), path);
      assert.ok(footer(page(path)), path);
    }
  });

  test('puts Konzilo\'s search and sharing tags in each page\'s head, the post\'s for a post\'s page and the start page\'s for the start page', () => {
    const page = build(repository, { title: 'Lantern', logo: null, icon: null });
    const canonical = (html) => /<link rel="canonical" href="([^"]*)"/.exec(html)?.[1];
    const description = (html) => /<meta name="description" content="([^"]*)"/.exec(html)?.[1];

    assert.equal(canonical(page('index.html')), 'https://www.example.com/');
    assert.equal(canonical(page('harbour-lights/index.html')), 'https://www.example.com/harbour-lights/');
    assert.equal(canonical(page('pages/about/index.html')), 'https://www.example.com/pages/about/');
    assert.equal(description(page('harbour-lights/index.html')), 'The lantern keeps the harbour.');
    assert.match(page('harbour-lights/index.html'), /<meta property="og:type" content="article">/);
    assert.match(page('pages/about/index.html'), /<meta property="og:type" content="website">/);
    assert.equal([...page('harbour-lights/index.html').matchAll(/<title>/g)].length, 1);
  });

  test('links the icons made from the site icon in each page\'s head, through Konzilo\'s Head', () => {
    const icon = join(repository, 'icon.svg');
    writeFileSync(icon, drawing({ width: 100, height: 100 }));
    const page = build(repository, { title: 'Lantern', logo: null, icon: { id: 13, original: icon } });

    for (const path of ['index.html', 'harbour-lights/index.html', 'pages/about/index.html']) {
      const links = [...head(page(path)).matchAll(/<link [^>]*rel="(?:icon|apple-touch-icon|manifest)"[^>]*>/g)].map(([link]) => /href="([^"]+)"/.exec(link)[1]);
      assert.deepEqual(links, ['/favicon.ico', '/icon.svg', '/apple-touch-icon.png', '/site.webmanifest'], path);
    }
    assert.equal(JSON.parse(page('site.webmanifest')).name, 'Lantern');
  });

  test('gives the manifest and each page\'s theme-color the design\'s primary and base colours', () => {
    const icon = join(repository, 'icon.svg');
    writeFileSync(icon, drawing({ width: 100, height: 100 }));
    const page = build(repository, { title: 'Lantern', logo: null, icon: { id: 13, original: icon } });

    const manifest = JSON.parse(page('site.webmanifest'));
    assert.deepEqual([manifest.theme_color, manifest.background_color], ['#0f5c4d', '#ffffff']);
    for (const path of ['index.html', 'harbour-lights/index.html', 'pages/about/index.html']) {
      assert.deepEqual([...head(page(path)).matchAll(/<meta name="theme-color" content="([^"]*)">/g)].map(([, colour]) => colour), ['#0f5c4d'], path);
    }
  });

  // What e-handelslagen asks a site that offers services to show,
  // from the publisher of the search and sharing settings.
  test('shows the publisher\'s name, organisation number, postal address, email, VAT number, trade register and supervisory authority in every page\'s footer, after the footer text', () => {
    const publisher = {
      name: 'Lantern Bay AB', organisationNumber: '556677-8899', vatNumber: 'SE556677889901', tradeRegister: demoPublisher.tradeRegister,
      supervisoryAuthority: 'Finansinspektionen\nBox 7821\n103 97 Stockholm', street: 'Harbour Road 1', postalCode: '123 45', locality: 'Lantern Bay', country: 'SE',
      email: 'hello@example.com', telephone: '+46 8 123 456',
    };
    const page = build(repository, { title: 'Lantern', logo: null, icon: null }, { settings: { search: { publisher } } });
    for (const path of ['index.html', 'harbour-lights/index.html', 'pages/about/index.html']) {
      const shown = footer(page(path));
      assert.deepEqual(details(shown), [
        'Lantern Bay AB',
        'Organisation number 556677-8899',
        'Harbour Road 1, 123 45 Lantern Bay, Sweden',
        'hello@example.com',
        'VAT number SE556677889901',
        'Registered in Bolagsverket\'s trade register',
        'Supervisory authority Finansinspektionen, Box 7821, 103 97 Stockholm',
      ], path);
      assert.match(shown, /<a href="mailto:hello@example\.com">hello@example\.com<\/a>/);
      assert.ok(shown.indexOf('Open every day.') < shown.indexOf('<address'), 'the details come after the footer text');
    }

    // The name is the site's title by default; a detail left empty is not shown.
    const titled = build(repository, { title: 'Lantern', logo: null, icon: null }, { settings: { search: { publisher: { locality: 'Lantern Bay' } } } });
    assert.deepEqual(details(footer(titled('index.html'))), ['Lantern', 'Lantern Bay']);
  });

  // What names the frame's menu and labels the details is in the site's language.
  test('labels the publisher\'s details and names the menu in the site\'s language', () => {
    const description = join(repository, 'site-description.json');
    const declared = readFileSync(description, 'utf8');
    // The register's name in Swedish, as the setting's help gives it.
    const publisher = { name: 'Lantern Bay AB', organisationNumber: '556677-8899', vatNumber: 'SE556677889901', tradeRegister: 'Bolagsverkets handelsregister', supervisoryAuthority: 'Finansinspektionen' };
    try {
      writeFileSync(description, JSON.stringify({ ...JSON.parse(declared), language: 'sv_SE' }));
      const page = build(repository, { title: 'Lantern', logo: null, icon: null }, { settings: { search: { publisher }, legalPages: { privacyPolicy: '2' } }, menu: [{ ID: 11, type: 'custom', url: '/pages/about/', title: 'Om oss', menu_item_parent: '0', menu_order: '1' }] });
      const shown = page('index.html');
      assert.deepEqual(details(footer(shown)), ['Lantern Bay AB', 'Organisationsnummer 556677-8899', 'Momsregistreringsnummer SE556677889901', 'Registrerad i Bolagsverkets handelsregister', 'Tillsynsmyndighet Finansinspektionen']);
      assert.match(header(shown), /<nav [^>]*aria-label="Huvudmeny"/);
      assert.match(footer(shown), /<a href="\/pages\/about\/">About<\/a>/, 'the legal page');
    } finally {
      writeFileSync(description, declared);
    }
  });

  test('shows none of the publisher\'s details without a publisher\'s name', () => {
    const page = build(repository, { title: null, logo: null, icon: null }, { settings: { search: { publisher: { organisationNumber: '556677-8899', email: 'hello@example.com' } } } });

    assert.doesNotMatch(footer(page('index.html')), /<address|556677-8899|hello@example\.com/);
  });

  test('gives a template each menu entry\'s line of description through siteMenu(), and none for an entry without one', () => {
    const probe = menuPage(repository, 'menu.astro');
    try {
      const menu = [
        { ID: 11, type: 'custom', url: '/pages/about/', title: 'About us', description: 'Who we are, and how to reach us.', menu_item_parent: '0', menu_order: '1' },
        { ID: 12, type: 'custom', url: '/harbour-lights/', title: 'Harbour lights', menu_item_parent: '0', menu_order: '2' },
      ];
      const page = build(repository, { title: 'Lantern', logo: null, icon: null }, { menu });
      assert.deepEqual(menuOf(page('menu/index.html')), [
        { title: 'About us', url: '/pages/about/', description: 'Who we are, and how to reach us.', items: [] },
        { title: 'Harbour lights', url: '/harbour-lights/', items: [] },
      ]);
    } finally {
      rmSync(probe);
    }
  });

  test('builds the chosen 404 page as 404.html, its title and body in the site\'s frame with its menu, and gives it no page of its own', () => {
    const notFound = post({
      ID: 3,
      type: 'page',
      slug: 'not-found',
      title: 'Not found',
      modified: '2026-10-02 09:00:00',
      body: '## Nothing here\n\n- Try the menu',
    });
    const menu = [{ ID: 11, type: 'custom', url: '/pages/about/', title: 'About us', menu_item_parent: '0', menu_order: '1' }];
    const page = build(repository, { title: 'Lantern', logo: null, icon: null }, { given: [...posts, notFound], settings: { notFound: { page: '3' } }, menu });

    const html = page('404.html');
    assert.equal(title(html), 'Not found – Lantern');
    assert.equal(heading(html), 'Not found');
    assert.match(html, /<h2[^>]*>Nothing here<\/h2>/);
    assert.match(html, /<li>Try the menu<\/li>/);
    assert.match(header(html), /<nav [^>]*aria-label="Main menu"[^>]*>.*<a href="\/pages\/about\/"><span [^>]*>About us<\/span><\/a>/s);
    assert.equal(page('pages/not-found/index.html'), null);
    // Nor is it in the sitemap, which lists the types' collections.
    assert.match(page('sitemap.xml'), /\/pages\/about\//);
    assert.doesNotMatch(page('sitemap.xml'), /not-found/);
  });

  // Its body goes through Konzilo's Body, as every other page's does: a post
  // list by its presentation and a form by the site's form component.
  test('renders the chosen 404 page\'s post list by its presentation and its form by the site\'s component', () => {
    const notFound = post({
      ID: 3,
      type: 'page',
      slug: 'not-found',
      title: 'Not found',
      modified: '2026-10-02 09:00:00',
      body: 'Read the latest instead.\n\n::post-list{type="article" number="3" presentation="rows"}\n\n::form{name="contact"}',
    });
    const page = build(repository, { title: 'Lantern', logo: null, icon: null }, { given: [...posts, notFound], settings: { notFound: { page: '3' } } });

    const shown = main(page('404.html'));
    assert.deepEqual(listed(shown), [['/harbour-lights/', 'Harbour lights']]);
    assert.match(shown, /<form class="kz-form" id="konzilo-form-contact" method="post" action="\/_konzilo\/forms\/contact"/);
    assert.doesNotMatch(shown, /data-directive/);
  });

  // Its file lies at the content folder's root, not in a collection's
  // folder, so its images' addresses climb no folder.
  test('builds the core\'s plain text as 404.html where no page is chosen, in the site\'s language, whatever language its editors work in', () => {
    const english = build(repository, { title: 'Lantern', logo: null, icon: null })('404.html');
    assert.equal(title(english), 'Page not found – Lantern');
    assert.match(english, /<html lang="en-GB">/);
    assert.match(english, /<p>There is no page at this address\./);

    const description = join(repository, 'site-description.json');
    const declared = readFileSync(description, 'utf8');
    try {
      writeFileSync(description, JSON.stringify({ ...JSON.parse(declared), language: 'sv_SE', interfaceLanguage: 'en' }));
      const swedish = build(repository, { title: 'Lantern', logo: null, icon: null })('404.html');
      assert.equal(title(swedish), 'Sidan finns inte – Lantern');
      assert.match(swedish, /<p>Det finns ingen sida på den här adressen\./);
      assert.match(header(swedish), /<input [^>]*type="search"[^>]*aria-label="Sök"/, 'search');
      assert.match(swedish, /"name":"Startsida"/, 'the breadcrumbs');
    } finally {
      writeFileSync(description, declared);
    }
  });

  // The page an Admin chooses as the start page (ADR 0033): drawn at / by the template's start
  // route, through Body, in the site's frame, with the start page's head and the page's own
  // search fields over it, and at no other address; where every part of the site that speaks
  // of the start page speaks of it.
  test('draws the page an Admin chose as the start page at /, through Body, in the frame, as the start page everywhere, and at no other address', () => {
    const welcome = post({
      ID: 4,
      type: 'page',
      slug: 'welcome',
      title: 'Welcome',
      modified: '2026-10-05 09:00:00',
      body: 'Read the latest.\n\n::post-list{type="article" number="3" presentation="rows"}\n\n::form{name="contact"}',
      meta: { breadcrumb: ['Front'], seo_description: ['The lantern by the harbour.'] },
    });
    const page = build(repository, { title: 'Lantern', logo: null, icon: null }, { given: [...posts, welcome], settings: { startPage: { page: '4' } } });

    const home = page('index.html');
    assert.equal(title(home), 'Lantern', 'the start page\'s title tag, its template\'s');
    assert.match(home, /<meta name="description" content="The lantern by the harbour\.">/, 'the page\'s own over the template');
    assert.match(home, /<link rel="canonical" href="https:\/\/www\.example\.com\/">/);
    assert.equal(identity(home).title, 'Lantern');
    assert.equal(heading(main(home)), 'Welcome');
    assert.deepEqual(listed(main(home)), [['/harbour-lights/', 'Harbour lights']]);
    assert.match(main(home), /<form class="kz-form" id="konzilo-form-contact"/);
    assert.doesNotMatch(main(home), /aria-label="Breadcrumbs"/);
    // Its own address leads to /, a redirect page there for a host that reads no rules.
    assert.match(page('_redirects'), /^\/pages\/welcome\/ \/ 301$/m);
    assert.match(page('pages/welcome/index.html'), /<meta http-equiv="refresh" content="0;url=\/">/);
    // The sitemap lists / once, with the page's last change; the Markdown alternate is the
    // page's; the other pages' breadcrumbs begin with its name in breadcrumbs.
    const sitemap = page('sitemap.xml');
    assert.equal([...sitemap.matchAll(/<loc>https:\/\/www\.example\.com\/<\/loc>/g)].length, 1, sitemap);
    assert.match(sitemap, /<loc>https:\/\/www\.example\.com\/<\/loc>\n {4}<lastmod>2026-10-05T09:00:00Z<\/lastmod>/);
    assert.doesNotMatch(sitemap, /welcome/);
    assert.match(page('index.md'), /^---\ntitle: "Welcome"\ncanonical_url: "https:\/\/www\.example\.com\/"\ndate: 2026-10-01\n---\n\n# Welcome\n\nRead the latest\./);
    assert.equal(page('pages/welcome.md'), null);
    assert.equal([...page('llms.txt').matchAll(/index\.md/g)].length, 1);
    assert.match(page('pages/about/index.html'), /"name":"Front"/);
  });

  // An article chosen as the start page stays in its feed, at /, by the same guid, so that a
  // feed reader sees no new item.
  test('keeps an article chosen as the start page in its feed, at / and by its ID', () => {
    const page = build(repository, { title: 'Lantern', logo: null, icon: null }, { settings: { startPage: { page: '1' } } });
    assert.equal(heading(main(page('index.html'))), 'Harbour lights');
    assert.match(page('feed/index.rss'), /<link>https:\/\/www\.example\.com\/<\/link>\s*<pubDate>[^<]+<\/pubDate>\s*<guid isPermaLink="false">https:\/\/www\.example\.com\/\?p=1<\/guid>/);
  });

  // A canvas has neither header nor footer, at / too, and its list with pages of its own has
  // its later pages below /page/, as a post's has below its address.
  test('draws a canvas chosen as the start page without header and footer, and its list\'s later pages at /page/2/ and on', () => {
    const older = post({ ID: 6, slug: 'older-lights', title: 'Older lights', date: '2026-09-01 08:00:00', modified: '2026-09-01 08:00:00', body: paragraphs('An older story.') });
    const landing = post({ ID: 5, type: 'canvas', slug: 'landing', title: 'Landing', modified: '2026-10-05 09:00:00', body: '::post-list{type="article" number="1" pages="true" presentation="rows"}' });
    const page = build(repository, { title: 'Lantern', logo: null, icon: null }, { given: [...posts, older, landing], settings: { startPage: { page: '5' } } });

    const titles = (html) => listed(main(html)).map(([, one]) => one);
    assert.equal(header(page('index.html')), undefined);
    assert.equal(footer(page('index.html')), undefined);
    assert.doesNotMatch(main(page('index.html')), /<h1/);
    assert.deepEqual(titles(page('index.html')), ['Harbour lights']);
    assert.deepEqual(titles(page('page/2/index.html')), ['Older lights']);
    assert.match(page('page/2/index.html'), /<link rel="canonical" href="https:\/\/www\.example\.com\/page\/2\/">/);
    assert.match(page('page/2/index.html'), /<meta name="robots" content="noindex">/);
    assert.match(page('_redirects'), /^\/page\/1\/ \/ 301$/m);
    assert.match(page('landing/landing/index.html'), /<meta http-equiv="refresh" content="0;url=\/">/);
  });

  test('builds its own start page again once no page is chosen', () => {
    const page = build(repository, { title: 'Lantern', logo: null, icon: null });
    assert.equal(heading(main(page('index.html'))), 'Lantern');
    assert.deepEqual(listed(main(page('index.html'))), [['/harbour-lights/', 'Harbour lights']]);
    assert.equal(page('page/2/index.html'), null);
    assert.equal([...page('sitemap.xml').matchAll(/<loc>https:\/\/www\.example\.com\/<\/loc>\n {2}<\/url>/g)].length, 1, 'with no last change');
  });

  // A page whose post list has pages of its own: Harbour lights
  // and twelve older stories, newest first, five a page, at /pages/news/,
  // /page/2/ and /page/3/.
  test("builds a page's list with pages at its later pages, each with the presentation's pager, from page 2 noindex and canonical to itself", () => {
    const category = { category: [term('local', 'Local news', { taxonomy: 'category' })] };
    const modified = '2026-10-02 09:00:00';
    const articles = Array.from({ length: 12 }, (_, i) => post({
      ID: 10 + i,
      slug: `story-${i + 1}`,
      title: `Story ${i + 1}`,
      date: `2026-09-${String(i + 1).padStart(2, '0')} 08:00:00`,
      modified: modified,
      body: paragraphs('A story.'),
      terms: category,
    }));
    const news = post({
      ID: 30,
      type: 'page',
      slug: 'news',
      title: 'News',
      modified: modified,
      body: '::post-list{type="article" number="5" pages="true" presentation="rows"}',
    });
    const page = build(repository, { title: 'Lantern', logo: null, icon: null }, { given: [...posts, ...articles, news] });

    const titles = (path) => listed(main(page(path))).map(([, one]) => one);
    assert.deepEqual(titles('pages/news/index.html'), ['Harbour lights', 'Story 12', 'Story 11', 'Story 10', 'Story 9']);
    assert.deepEqual(titles('pages/news/page/2/index.html'), ['Story 8', 'Story 7', 'Story 6', 'Story 5', 'Story 4']);
    assert.deepEqual(titles('pages/news/page/3/index.html'), ['Story 3', 'Story 2', 'Story 1']);
    assert.equal(page('pages/news/page/4/index.html'), null);

    const pager = /<nav class="kz-pager" aria-label="Pages">.*?<\/nav>/s.exec(main(page('pages/news/page/2/index.html')))?.[0];
    assert.match(pager, /<a href="\/pages\/news\/page\/2\/" aria-label="Page 2" aria-current="page">2<\/a>/);
    assert.match(pager, /<a href="\/pages\/news\/" rel="prev">Previous page<\/a>/);
    const canonical = (html) => /<link rel="canonical" href="([^"]*)"/.exec(html)?.[1];
    const robots = (html) => /<meta name="robots" content="([^"]*)"/.exec(html)?.[1];
    assert.equal(canonical(page('pages/news/index.html')), 'https://www.example.com/pages/news/');
    assert.equal(robots(page('pages/news/index.html')), undefined);
    assert.equal(canonical(page('pages/news/page/2/index.html')), 'https://www.example.com/pages/news/page/2/');
    assert.equal(robots(page('pages/news/page/2/index.html')), 'noindex');
    assert.match(page('_redirects'), /^\/pages\/news\/page\/1\/ \/pages\/news\/ 301$/m);
    assert.doesNotMatch(page('sitemap.xml'), /\/page\/\d/);
  });

  // "Recommended reading" under an article: up to three articles that share its topics or its category,
  // ranked by Konzilo's relatedPosts(), as cards under a heading in the page's language, and
  // neither heading nor list where none shares a term (ADR 0068, ADR 0070).
  test('shows up to three related articles under an article as cards, ranked, under a heading, and nothing where none shares its terms', () => {
    const modified = '2026-10-02 09:00:00';
    const topic = (slug, name) => term(slug, name, { taxonomy: 'topics' });
    const story = (ID, slug, title, date, topics) => post({ ID, slug, title, date, modified, body: paragraphs('A story.'), terms: { topics } });
    const given = [
      ...posts,
      story(60, 'two-topics', 'Two topics', '2026-09-20 08:00:00', [topic('lanterns', 'Lanterns'), topic('harbours', 'Harbours')]),
      story(61, 'one-topic', 'One topic', '2026-09-25 08:00:00', [topic('lanterns', 'Lanterns')]),
      story(62, 'older-one-topic', 'An older one', '2026-08-01 08:00:00', [topic('harbours', 'Harbours')]),
      story(63, 'oldest-one-topic', 'The oldest one', '2026-01-01 08:00:00', [topic('harbours', 'Harbours')]),
      story(64, 'apart', 'Apart', '2026-09-28 08:00:00', [topic('meadows', 'Meadows')]),
    ];
    const page = build(repository, { title: 'Lantern', logo: null, icon: null }, { given });
    const shown = recommended(page('harbour-lights/index.html'));
    assert.match(shown, /<h2 [^>]*>Recommended reading<\/h2>/);
    assert.match(shown, /<div class="kz-card-grid kz-cards">/);
    assert.deepEqual(listed(shown), [['/two-topics/', 'Two topics'], ['/one-topic/', 'One topic'], ['/older-one-topic/', 'An older one']]);
    assert.doesNotMatch(page('harbour-lights.md'), /Two topics/, 'beside the article\'s main content, which its Markdown alternate holds alone');
    assert.equal(recommended(page('apart/index.html')), null, 'none shares its terms');
    assert.doesNotMatch(page('apart/index.html'), /Recommended reading/);
  });

  // The main image across the page, as a hero's is, and a card's, each in the default design's
  // widths for its context, no wider than its master, with the context's sizes (ADR 0022).
  test('serves an article\'s main image in the widths of a hero and a card\'s in a card\'s, each with its sizes', async () => {
    const disk = join(repository, 'originals');
    mkdirSync(disk, { recursive: true });
    writeFileSync(join(disk, 'lantern.webp'), await plainImage(sharp, { width: 2000, height: 1250, format: 'webp' }));
    writeFileSync(join(disk, 'pier.webp'), await plainImage(sharp, { width: 1000, height: 700, format: 'webp' }));
    const modified = '2026-10-02 09:00:00';
    const lanterns = [term('lanterns', 'Lanterns', { taxonomy: 'topics' })];
    const pictured = (ID, slug, file) => post({ ID, slug, title: slug, date: '2026-09-20 08:00:00', modified, body: paragraphs('A story.'), terms: { topics: lanterns }, meta: { thumbnail: [String(ID)], image_alt: [`The ${slug}`] }, attachments: { [ID]: { original: join(disk, file) } } });
    const page = build(repository, { title: 'Lantern', logo: null, icon: null }, { given: [...posts, pictured(70, 'lantern', 'lantern.webp'), pictured(71, 'pier', 'pier.webp')] });
    const attributes = (tag) => Object.fromEntries([...tag.matchAll(/([a-z-]+)="([^"]*)"/g)].map(([, name, value]) => [name, value]));
    const widths = (image) => image.srcset.split(', ').map((candidate) => Number(candidate.split(' ')[1].replace('w', '')));

    const featured = attributes(/<section class="[^"]*kz-article-opening.*?(<img[^>]*>)/s.exec(main(page('lantern/index.html')))[1]);
    assert.deepEqual(widths(featured), [360, 509, 720, 1018, 1440, 2000]);
    // The opening is two thirds of the window high, which a picture of 1.6:1 covers at 106.7vh across.
    assert.equal(featured.sizes, 'max(100vw, 106.6667vh)');
    assert.equal(featured.alt, 'The lantern');
    const card = attributes(/<img[^>]*>/.exec(recommended(page('lantern/index.html')))[0]);
    assert.deepEqual(widths(card), [360, 509, 720, 1000]);
    assert.match(card.sizes, /^\(min-width: 89\.9983rem\) 35\.9375rem, /);
    assert.equal(card.alt, 'The pier');
  });

  // The sample type of the site's own, a report, whose field `documents` names documents.
  test('shows a report\'s documents as a list of links, each with its type and size, in the order its field lists them, and no list for a report that names none', async () => {
    const facts = (title, size) => `${JSON.stringify({ title, type: 'pdf', size, pages: 4, hash: 'b'.repeat(64), cover: null }, null, 2)}\n`;
    const report = (title, documents) => ['---', `title: ${JSON.stringify(title)}`, 'date: 2026-03-01T08:00:00Z', ...(documents ? [`documents: ${JSON.stringify(documents)}`] : []), '---', '', 'The year in figures.', ''].join('\n');
    const page = build(repository, { title: 'Lantern', logo: null, icon: null }, {
      files: {
        'documents/annual-report-2026.json': facts('Annual report 2026', 2418204),
        'documents/annex.json': facts('Annex', 48213),
        'reports/annual.md': report('Annual report', ['/documents/annual-report-2026.pdf', '/documents/annex.pdf']),
        'reports/quiet.md': report('A quiet year'),
      },
    });
    const list = /<ul>(.*?)<\/ul>/s.exec(main(page('reports/annual/index.html')))?.[1];
    assert.deepEqual(list?.match(/<li>.*?<\/li>/gs), [
      '<li><a href="/documents/annual-report-2026.pdf">Annual report 2026</a> <span class="kz-content-file">PDF, 2.4\u00a0MB</span></li>',
      '<li><a href="/documents/annex.pdf">Annex</a> <span class="kz-content-file">PDF, 48\u00a0kB</span></li>',
    ]);
    assert.equal(heading(main(page('reports/quiet/index.html'))), 'A quiet year');
    assert.doesNotMatch(main(page('reports/quiet/index.html')), /<ul>/);
  });

  // Term pages: with the categories at /category/{slug}/, News
  // has its page, with its description, Harbour lights from its child Local
  // news, and eleven stories of its own, newest first, nine a page; the topics
  // still have none.
  test('builds a page for each category once the categories declare an address, its posts newest first with pages, and none for a topic', () => {
    const description = join(repository, 'site-description.json');
    const declared = readFileSync(description, 'utf8');
    const modified = '2026-10-02 09:00:00';
    const stories = Array.from({ length: 11 }, (_, i) => post({
      ID: 40 + i,
      slug: `story-${i + 1}`,
      title: `Story ${i + 1}`,
      date: `2026-09-${String(i + 1).padStart(2, '0')} 08:00:00`,
      modified: modified,
      body: paragraphs('A story.'),
      terms: { category: [term('news', 'News', { taxonomy: 'category', description: 'What happened.' })] },
    }));
    try {
      const read = JSON.parse(declared);
      writeFileSync(description, JSON.stringify({ ...read, taxonomies: { ...read.taxonomies, category: { ...read.taxonomies.category, address: '/category/{slug}/' } } }));
      const page = build(repository, { title: 'Lantern', logo: null, icon: null }, { given: [...posts, ...stories] });

      const titles = (path) => listed(main(page(path))).map(([, one]) => one);
      assert.equal(heading(main(page('category/news/index.html'))), 'News');
      assert.match(main(page('category/news/index.html')), /<\/h1>.*?What happened\./s);
      assert.deepEqual(titles('category/news/index.html'), ['Harbour lights', ...Array.from({ length: 8 }, (_, i) => `Story ${11 - i}`)]);
      assert.deepEqual(titles('category/news/page/2/index.html'), ['Story 3', 'Story 2', 'Story 1']);
      assert.deepEqual(titles('category/local/index.html'), ['Harbour lights']);
      assert.equal(title(page('category/news/index.html')), 'News – Lantern');
      assert.equal(page('topic/lanterns/index.html'), null);
      assert.match(page('sitemap.xml'), /<loc>https:\/\/www\.example\.com\/category\/news\/<\/loc>/);
      assert.match(metaLine(main(page('harbour-lights/index.html'))), / in <a href="\/category\/local\/">Local news<\/a> by /, 'the meta line links the category to its page');
    } finally {
      writeFileSync(description, declared);
    }
  });
  // A page of the test's own, insert.astro, which writes what siteSettings() gives the setting
  // `callout` as JSON and renders the entry siteInsert() gives through Body in an <aside>.
  const insertPage = (repository) => {
    const probe = join(repository, 'src/pages/insert.astro');
    writeFileSync(probe, [
      '---',
      "import Body from '@konzilo/core/astro/Body.astro';",
      "import { siteInsert, siteSettings } from '@konzilo/core/astro/site-settings';",
      "import { render } from 'astro:content';",
      'const settings = (await siteSettings(Astro.url)) ?? {};',
      "const entry = await siteInsert('callout', Astro.url);",
      'const Content = entry ? (await render(entry)).Content : null;',
      '---',
      '<pre id="chosen" set:html={JSON.stringify(settings.callout ?? null)}></pre>',
      '{entry && <aside class="body-text"><Body post={entry}><Content /></Body></aside>}',
      '',
    ].join('\n'));
    return probe;
  };
  const chosenOf = (html) => JSON.parse(/<pre id="chosen"[^>]*>(.*?)<\/pre>/s.exec(html)[1]);
  const callout = (body = paragraphs('Join us.')) => post({ ID: 30, type: 'callout', slug: 'join-us', title: 'Join us', body });
  const calloutType = { label: 'Callout', plural: 'Callouts', collection: 'callouts', elements: ['paragraph', 'list', 'image'] };

  test('gives a template the post an insert setting chooses, whose body it renders through Body with its links, lists and images, and nothing once none is chosen', async () => {
    const description = join(repository, 'site-description.json');
    const declared = readFileSync(description, 'utf8');
    const probe = insertPage(repository);
    const harbour = await plainImage(sharp, { width: 1200, height: 800, format: 'webp' });
    const chosenPost = callout(paragraphs('Read [about us](/pages/about/).', '- Lanterns\n- Harbours', '![The harbour at dusk](../media/harbour-3f9a1c2b7d.webp)'));
    try {
      const read = JSON.parse(declared);
      writeFileSync(description, JSON.stringify({
        ...read,
        types: { ...read.types, callout: calloutType },
        settings: { ...read.settings, callout: { label: 'Callout', type: 'insert', control: 'insert', postType: 'callout' } },
      }));
      const chosen = build(repository, { title: 'Lantern', logo: null, icon: null }, { given: [...posts, chosenPost], settings: { callout: { title: 'Join us', file: 'callouts/join-us.md' } }, files: { 'media/harbour-3f9a1c2b7d.webp': harbour } });
      const html = chosen('insert/index.html');
      assert.deepEqual(chosenOf(html), { title: 'Join us', collection: 'callouts', id: 'join-us' });
      const aside = /<aside class="body-text"[^>]*>(.*?)<\/aside>/s.exec(html)[1];
      assert.match(aside, /<p>Read <a href="\/pages\/about\/">about us<\/a>\.<\/p>/);
      assert.match(aside, /<li>Lanterns<\/li>\s*<li>Harbours<\/li>/);
      assert.match(aside, /<img [^>]*src="\/_astro\/harbour-3f9a1c2b7d[^"]*"[^>]*alt="The harbour at dusk"|<img [^>]*alt="The harbour at dusk"[^>]*src="\/_astro\/harbour-3f9a1c2b7d/, 'its image, served from the build');
      assert.equal(chosen('callouts/join-us/index.html'), null, 'an insert has no page of its own');
      const none = build(repository, { title: 'Lantern', logo: null, icon: null }, { given: [...posts, chosenPost], files: { 'media/harbour-3f9a1c2b7d.webp': harbour } });
      assert.equal(chosenOf(none('insert/index.html')), null);
      assert.doesNotMatch(none('insert/index.html'), /<aside/);
    } finally {
      writeFileSync(description, declared);
      rmSync(probe);
    }
  });

  // A settings.json the intake refused to replace keeps the insert chosen before, as when a
  // developer changes the setting's postType: the build leaves it out, and the site is built.
  test('leaves out a kept insert whose file is outside the collection of the setting\'s type, and builds', () => {
    const description = join(repository, 'site-description.json');
    const declared = readFileSync(description, 'utf8');
    const probe = insertPage(repository);
    try {
      const read = JSON.parse(declared);
      writeFileSync(description, JSON.stringify({
        ...read,
        types: { ...read.types, callout: calloutType, banner: { label: 'Banner', plural: 'Banners', collection: 'banners', elements: ['paragraph'] } },
        settings: { ...read.settings, callout: { label: 'Callout', type: 'insert', control: 'insert', postType: 'banner' } },
      }));
      const kept = build(repository, { title: 'Lantern', logo: null, icon: null }, { given: [...posts, callout()], settings: { callout: { title: 'Join us', file: 'callouts/join-us.md' } } });
      assert.equal(chosenOf(kept('insert/index.html')), null);
      assert.doesNotMatch(kept('insert/index.html'), /<aside/);
      assert.match(kept('harbour-lights/index.html'), /The lantern keeps the harbour\./, 'the rest of the site is built');
    } finally {
      writeFileSync(description, declared);
      rmSync(probe);
    }
  });
});

// The live preview draws a post of a type without an address, an insert, alone on a page of its
// own, its body in the site's body class and body styles, with its components, as the pane shows
// it while it is edited; Astro's dev server answers it itself, never the endpoint (ADR 0082).
// A site with templates of its own that draws one of Konzilo's components itself (ADR 0060): only the
// drawing is the site's.
describe('the site template of a site that draws the hero itself, with the demo content', () => {
  let repository;
  let declared;
  const NOW = new Date('2026-11-20T12:00:00Z');
  const hero = ':::hero{surface="inverse" height="half"}\n\n## A light on the quay\n\nLit every night.\n\n:::\n\n:::aside\n\n## The lamps\n\nThere are forty.\n\n:::';
  // The other eleven of Konzilo's components in one body.
  const others = [
    '::::section{surface="tint"}', '::breadcrumbs', '::eyebrow[Every evening]', '## The rounds', ':::list{type="values"}', '- **40** lamps', ':::', '::small[Counted in May.]', '::::',
    ':::aside', '## The oil', 'It comes by boat.', ':::', ':::callout{status="warning"}', '### Mind the steps', 'They are wet.', ':::', ':::sidenote', 'Forty of them.', ':::', '::::cards', '### The keeper', 'Lights them.', '### The boat', 'Brings the oil.', '::::',
    ':::accordion', '### When are they lit?', 'At dusk.', ':::', ':::tabs', '### Summer', 'Late.', '### Winter', 'Early.', ':::',
    ':::choice', '### By foot', 'Along the wall.', '### By boat', 'Past the light.', ':::', ':::toc', '## The first lamp', 'By the steps.', '## The last lamp', 'By the slip.', ':::',
  ].join('\n\n');
  // The demo content as source files, beside a page and a canvas that open
  // with a hero and hold a fact box.
  const sources = (body = hero) => Object.fromEntries([
    ...demoSource(siteDescription(declared), demoContentOf(repository), { now: NOW }).map(({ path, content }) => [path, content]),
    ['pages/aaaaaaaaaaaa.md', sourcePost({ title: 'The quay', slug: 'the-quay', status: 'published', date: '2026-11-01T08:00:00Z' }, body)],
    ['pages/cccccccccccc.md', sourcePost({ title: 'The rounds', slug: 'the-rounds', status: 'published', date: '2026-11-01T08:00:00Z' }, others)],
    ['canvases/bbbbbbbbbbbb.md', sourcePost({ title: 'The lamps', slug: 'the-lamps', status: 'published', date: '2026-11-01T08:00:00Z' }, body)],
  ]);

  before(() => {
    repository = siteRepository();
    declared = JSON.parse(readFileSync(join(repository, 'site-description.json'), 'utf8'));
    drawItself(repository, { hero: './src/components/Hero.astro' });
    writeFileSync(join(repository, 'src/components/Hero.astro'), [
      '---',
      "import { designedPage } from '@konzilo/core/astro/design';",
      'const { surface, height } = Astro.props;',
      'const { title } = await designedPage(Astro);',
      '---',
      '<header class="kz-band kz-hero own-hero" data-surface={surface} data-height={height}><h1>{title}</h1><slot /></header>',
      '',
    ].join('\n'));
  });

  after(() => {
    rmSync(repository, { recursive: true, force: true });
  });

  test('draws the site\'s own on every page that holds one, and every other of Konzilo\'s components as Konzilo does', () => {
    rmSync(join(repository, 'content'), { recursive: true });
    copyDemoContent(repository, join(repository, 'content'), { now: NOW });
    const page = (title, body = hero) => `---\ntitle: "${title}"\ndate: 2026-11-01T08:00:00Z\nmodified: 2026-11-01T08:00:00Z\n---\n\n${body}\n`;
    for (const [path, contents] of Object.entries({ 'pages/the-quay.md': page('The quay'), 'canvases/the-lamps.md': page('The lamps'), 'pages/the-rounds.md': page('The rounds', others) })) writeFileSync(join(repository, 'content', path), contents);
    const built = nodeSync([astro, 'build'], { cwd: repository, encoding: 'utf8', env: astroEnvironment });
    assert.equal(built.status, 0, built.stderr + built.stdout);

    const dist = join(repository, 'dist');
    const pages = readdirSync(dist, { recursive: true }).filter((path) => path.endsWith('.html')).map((path) => [path, readFileSync(join(dist, path), 'utf8')]);
    const own = pages.filter(([, html]) => html.includes('own-hero"'));
    // An article's opening, which its fields give, is the template's and no component of a body's.
    assert.deepEqual(pages.filter(([, html]) => /class="kz-band kz-hero"/.test(html)).map(([path]) => path), [], 'no page has Konzilo\'s');
    for (const [path, html] of own) assert.equal(html.match(/<h1\b/g).length, 1, `${path} has the one heading of the page the component wrote`);
    for (const path of ['landing/the-lamps/index.html', 'pages/the-quay/index.html']) {
      const html = own.find(([found]) => found === path)?.[1];
      assert.ok(html, `${path} has the site's own`);
      assert.match(html, /<header class="kz-band kz-hero own-hero" data-surface="inverse" data-height="half">\s*<h1>The (?:quay|lamps)<\/h1>\s*<h2 [^>]*>A light on the quay<\/h2>\s*<p>Lit every night\.<\/p>\s*<\/header>/, path);
      assert.match(html, /<aside class="kz-fact-box"/, `${path} has Konzilo's fact box`);
    }
    const rounds = pages.find(([path]) => path === 'pages/the-rounds/index.html')[1];
    for (const name of ['section', 'fact-box', 'callout', 'sidenote', 'value-list', 'card', 'accordion', 'tabs', 'choice', 'toc', 'heading-group-eyebrow', 'fine-print', 'breadcrumbs']) assert.match(rounds, new RegExp(`class="(?:[^"]* )?kz-${name}[ "]`), name);
    assert.doesNotMatch(rounds, /data-directive=/, 'none is left as the core\'s plain rendering');
  });

  test('keeps every post of the demo content valid, and refuses a hero with what Konzilo\'s takes not', () => {
    const taken = run(sources(), declared, { now: NOW });
    assert.deepEqual(taken.refusals, []);
    assert.ok(taken.files.length > 10);
    const refused = run(sources(hero.replace('inverse', 'plaid')), declared, { now: NOW });
    assert.deepEqual(refused.refusals.map(({ post, name, block }) => [post.type, name, block.name]).sort(), [
      ['canvas', 'refusal.component-hero-surface', 'hero'],
      ['page', 'refusal.component-hero-surface', 'hero'],
    ]);
  });
});

describe('the live preview\'s page of an insert', () => {
  let repository;
  let server;
  let origin;

  before(async () => {
    repository = siteRepository();
    const description = join(repository, 'site-description.json');
    const read = JSON.parse(readFileSync(description, 'utf8'));
    writeFileSync(description, JSON.stringify({ ...read, types: { ...read.types, callout: { label: 'Callout', plural: 'Callouts', collection: 'callouts', elements: ['paragraph', 'list'] } } }));
    writeFileSync(join(repository, 'site-settings.json'), JSON.stringify({ menus: {}, settings: {}, redirects: [], identity: { title: 'Lantern' } }));
    const exported = writeContent(repository, [...posts, post({ ID: 30, type: 'callout', slug: 'join-us', title: 'Join us', body: paragraphs('Read [about us](/pages/about/).', '- Lanterns\n- Harbours') })]);
    assert.equal(exported.status, 0, exported.stderr);
    const port = await new Promise((resolve, reject) => {
      const probe = createServer().listen(0, '127.0.0.1', () => {
        const { port: free } = probe.address();
        probe.close(() => resolve(free));
      }).on('error', reject);
    });
    origin = `http://127.0.0.1:${port}`;
    // In the foreground, which Astro leaves for the background when it finds itself run by an
    // agent, unless told to ignore its lock file, with the suite's watcher (lib/astro.js).
    const args = [astro, 'dev', '--host', '127.0.0.1', '--port', String(port), '--ignore-lock', ...watchingConfig(repository, `${repository}.config.mjs`)];
    server = spawn(process.execPath, args, { cwd: repository, env: { ...astroEnvironment, KONZILO_PREVIEW: '1' }, stdio: 'ignore', detached: true });
    const end = Date.now() + 90_000;
    for (;;) {
      try {
        if ((await fetch(`${origin}/pages/about/`)).ok) break;
      } catch {
        // Not answering yet.
      }
      if (Date.now() > end) throw new Error('the dev server did not answer within 90 seconds');
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
  }, { timeout: 120_000 });

  after(() => {
    // The dev server and what it started, as one process group.
    try {
      process.kill(-server.pid);
    } catch {
      // It has ended already.
    }
    rmSync(repository, { recursive: true, force: true });
    rmSync(`${repository}.config.mjs`, { force: true });
  });

  test('draws the insert\'s body alone, with its links and lists, in the class of a body\'s text, with its blocks marked for the pane', async () => {
    const answer = await fetch(`${origin}/_konzilo/preview/insert/callouts/join-us/`);
    assert.equal(answer.status, 200);
    const html = unprinted(await answer.text());
    assert.match(html, /<title>Join us<\/title>/);
    const body = /<main class="kz-body-text">(.*?)<\/main>/s.exec(html)?.[1];
    assert.match(body, /<p data-konzilo-block="0">Read <a href="\/pages\/about\/">about us<\/a>\.<\/p>/);
    assert.match(body, /<li data-konzilo-block="1\.0">Lanterns<\/li>\s*<li data-konzilo-block="1\.1">Harbours<\/li>/);
  });

  // Its page, as every page of the live preview, tells the pane once it is drawn and answers to a
  // click, whatever it still loads (ADR 0032).
  test('tells the pane once it is drawn', async () => {
    const answer = await fetch(`${origin}/_konzilo/preview/insert/callouts/join-us/`);
    const head = (await answer.text()).split('</head>')[0];
    assert.ok(head.includes(`(${previewDrawn})(${JSON.stringify(DRAWN_MESSAGE)});`), 'the page\'s word that it is drawn, in its head');
  });

  test('has no page for a post of a type with an address, nor for an insert that is not there', async () => {
    assert.equal((await fetch(`${origin}/_konzilo/preview/insert/pages/about/`)).status, 404);
    assert.equal((await fetch(`${origin}/_konzilo/preview/insert/callouts/nowhere/`)).status, 404);
  });
});

describe('Konzilo\'s form component, placed by a template and by a post\'s body', () => {
  let repository;
  let page;
  let placed;

  before(() => {
    repository = siteRepository();
    // The demo model declares no form: a contact form, whose button text an
    // editor may change, a page of the site's design that places it, and a
    // page whose body places it with an editor's text.
    const description = join(repository, 'site-description.json');
    const form = { label: 'Contact us', button: 'Write to us', editable: ['button'], fields: [{ name: 'message', label: 'Message', kind: 'textarea', required: true }] };
    writeFileSync(description, JSON.stringify({ ...JSON.parse(readFileSync(description, 'utf8')), forms: { contact: form } }));
    writeFileSync(join(repository, 'src/pages/contact.astro'), [
      '---',
      "import Site from '../layouts/Site.astro';",
      "import Form from '@konzilo/core/astro/Form.astro';",
      '---',
      '<Site title="Contact"><h1>Contact</h1><Form name="contact" /></Site>',
      '',
    ].join('\n'));
    const built = build(repository, { title: 'Lantern', logo: null, icon: null }, {
      given: [...posts, post({ ID: 3, type: 'page', slug: 'book', title: 'Book', modified: '2026-10-02 09:00:00', body: paragraphs('Book a call.', '::form{name="contact" button="Book a call"}') })],
    });
    page = built('contact/index.html');
    placed = built('pages/book/index.html');
  });

  after(() => {
    rmSync(repository, { recursive: true, force: true });
  });

  test('renders the declared form, posting to its address on the endpoint', () => {
    assert.match(page, /<form class="kz-form" id="konzilo-form-contact" method="post" action="\/_konzilo\/forms\/contact" aria-label="Contact us"/);
  });

  test('says on its button the form\'s own text where a template places it, and the editor\'s where a post\'s body does', () => {
    const button = (html) => /<button type="submit" class="kz-form-send"[^>]*>(.*?)<\/button>/s.exec(html ?? '')?.[1];
    assert.equal(button(page), 'Write to us');
    assert.equal(button(placed), 'Book a call');
  });

  test('styles it: an outcome shows when its fragment is the page\'s, the trap field stays out of sight, and what the script has not shown stays hidden', () => {
    const css = [...page.matchAll(/<style[^>]*>(.*?)<\/style>/gs)].map((match) => match[1])
      .concat([...page.matchAll(/<link rel="stylesheet" href="\/([^"]+)"/g)].map((match) => readFileSync(join(repository, 'dist', match[1]), 'utf8')))
      .join('\n');
    assert.match(css, /\.kz-form-outcome:target\s*\{[^}]*display:\s*block/);
    assert.match(css, /\.kz-form-trap\s*\{[^}]*position:\s*absolute/);
    assert.match(css, /\.kz-form[^{]*\) \[hidden\][^{]*\{[^}]*display:\s*none\s*!important/);
  });
});

// The name of a translation set.
const guid = (id) => `set-${id}`;

// A post in `locale`, of the translation set `set`, if any, beside the post's own
// meta.
function translated(fields, { locale, set } = {}) {
  return post({ modified: '2026-10-02 09:00:00', ...fields, meta: { ...fields.meta, _locale: [locale], ...(set ? { _original_post: [set] } : {}) } });
}

// An embed in a body: the address alone.
const embed = (url) => url;
const video = 'https://www.youtube.com/watch?v=Kz3pQ8vXw1A';

describe('the site template in Swedish and English, built by Astro', () => {
  let repository;
  let page;
  let built;

  // A Swedish article and its English translation, each with an embed, a
  // Swedish article with no translation, an English one with none, and a
  // Swedish page, in a category named in both languages; and a Swedish page
  // whose English translation is hidden from search engines.
  const category = { ...term('hamnar', 'Hamnar', { taxonomy: 'category' }), names: { en_GB: 'Harbours' } };
  const given = [
    translated({ ID: 1, slug: 'hamnljus', title: 'Hamnljus', body: [paragraphs('Lyktan lyser.'), embed(video)].join('\n\n'), terms: { category: [category] } }, { locale: 'sv_SE', set: guid(1) }),
    translated({ ID: 2, slug: 'harbour-lights', title: 'Harbour lights', body: [paragraphs('The lantern shines.'), embed(video)].join('\n\n'), terms: { category: [category] } }, { locale: 'en_GB', set: guid(1) }),
    translated({ ID: 3, slug: 'bara-svenska', title: 'Bara på svenska', date: '2026-09-30 08:00:00', body: paragraphs('Ingen översättning.'), terms: { category: [category] } }, { locale: 'sv_SE' }),
    translated({ ID: 4, slug: 'english-only', title: 'English only', date: '2026-10-02 08:00:00', body: paragraphs('No translation.'), terms: { category: [category] } }, { locale: 'en_GB' }),
    translated({ ID: 5, type: 'page', slug: 'om-oss', title: 'Om oss', body: paragraphs('Vi.') }, { locale: 'sv_SE' }),
    translated({ ID: 6, type: 'page', slug: 'hamnen', title: 'Hamnen', body: paragraphs('Hamnen.') }, { locale: 'sv_SE', set: guid(6) }),
    translated({ ID: 7, type: 'page', slug: 'the-harbour', title: 'The harbour', body: paragraphs('The harbour.'), meta: { seo_noindex: ['1'] } }, { locale: 'en_GB', set: guid(6) }),
  ];

  before(() => {
    repository = siteRepository();
    const file = join(repository, 'site-description.json');
    const { language, settings, ...description } = JSON.parse(readFileSync(file, 'utf8'));
    writeFileSync(file, JSON.stringify({ languages: ['sv_SE', 'en_GB'], ...description, settings: { footerText: { ...settings.footerText, translated: true } } }));
    const settingsFile = join(repository, 'site-settings.json');
    writeFileSync(settingsFile, JSON.stringify({
      menus: { main: [menuEntry(11, 'Verkstaden', '/sv/verkstaden/', 'Där lyktorna görs.')] },
      settings: { footerText: 'Öppet varje dag.' },
      redirects: [],
      identity: { title: 'Lyktan', logo: null, icon: null },
      languages: { en_GB: { title: 'The Lantern', menus: { main: [menuEntry(21, 'The workshop', '/en/workshop/', 'Where the lanterns are made.')] }, settings: { footerText: 'Open every day.' } } },
    }));
    for (const tag of ['sv', 'en']) menuPage(repository, `${tag}/menu.astro`);
    const exported = writeContent(repository, given);
    assert.equal(exported.status, 0, exported.stderr);
    built = nodeSync([astro, 'build'], { cwd: repository, encoding: 'utf8', env: astroEnvironment });
    page = (path) => (existsSync(join(repository, 'dist', path)) ? readFileSync(join(repository, 'dist', path), 'utf8') : null);
  });

  after(() => {
    rmSync(repository, { recursive: true, force: true });
  });

  const languageTag = (html) => /<html lang="([^"]*)"/.exec(html)?.[1];
  const hreflang = (html) => [...head(html).matchAll(/<link rel="alternate" hreflang="([^"]*)" href="([^"]*)">/g)].map(([, tag, href]) => [tag, href]);
  // The language button's name and the languages it offers, in the header's bar.
  const switcher = (html) => /<button aria-label="([^"]*)"[^>]*data-konzilo-trigger="language".*?<ul [^>]*data-konzilo-panel="language"[^>]*>(.*?)<\/ul>/s.exec(header(html) ?? '');
  const choices = (html) => [...(switcher(html)?.[2] ?? '').matchAll(/<li>(.*?)<\/li>/gs)].map(([, item]) => item);

  test('succeeds', () => {
    assert.equal(built.status, 0, built.stderr + built.stdout);
  });

  test('builds each post under its language\'s prefix, in its language, and no page for a translation it has not got', () => {
    assert.equal(languageTag(page('sv/hamnljus/index.html')), 'sv-SE');
    assert.equal(heading(main(page('sv/hamnljus/index.html'))), 'Hamnljus');
    assert.equal(languageTag(page('en/harbour-lights/index.html')), 'en-GB');
    assert.equal(heading(main(page('en/harbour-lights/index.html'))), 'Harbour lights');
    assert.equal(languageTag(page('sv/pages/om-oss/index.html')), 'sv-SE');
    assert.equal(page('en/bara-svenska/index.html'), null);
    assert.equal(page('en/hamnljus/index.html'), null);
    assert.equal(page('sv/english-only/index.html'), null);
    assert.equal(page('en/pages/om-oss/index.html'), null);
    assert.equal(page('harbour-lights/index.html'), null);
  });

  test('writes each article\'s meta line by the format of its language, which begins with a capital where its first words dropped', () => {
    assert.equal(metaLine(main(page('sv/hamnljus/index.html'))), 'Publicerad den <time datetime="2026-10-01T08:00:00.000Z">1 oktober 2026</time> under Hamnar');
    assert.equal(metaLine(main(page('en/harbour-lights/index.html'))), 'Published on <time datetime="2026-10-01T08:00:00.000Z">1 October 2026</time> in Harbours');
    assert.equal(metaLine(main(page('sv/pages/om-oss/index.html'))), undefined, 'a page without a format has none');
  });

  test('builds each language\'s start page under its prefix, in its language, listing that language\'s articles alone, newest first', () => {
    const swedish = page('sv/index.html');
    const english = page('en/index.html');
    assert.equal(languageTag(swedish), 'sv-SE');
    assert.equal(languageTag(english), 'en-GB');
    assert.deepEqual(listed(main(swedish)), [['/sv/hamnljus/', 'Hamnljus'], ['/sv/bara-svenska/', 'Bara på svenska']]);
    assert.deepEqual(listed(main(english)), [['/en/english-only/', 'English only'], ['/en/harbour-lights/', 'Harbour lights']]);
    assert.equal(identity(swedish).href, '/sv/');
    assert.equal(identity(english).href, '/en/');
  });

  test('leads the site\'s root to the main language\'s start page, and each Swedish post\'s address without the prefix to the post, in _redirects and as pages that send a browser on', () => {
    const lines = page('_redirects').split('\n');
    assert.ok(lines.includes('/ /sv/ 301'), page('_redirects'));
    assert.ok(lines.includes('/hamnljus/ /sv/hamnljus/ 301'), page('_redirects'));
    assert.ok(lines.includes('/pages/om-oss/ /sv/pages/om-oss/ 301'), page('_redirects'));
    assert.equal(lines.filter((line) => line.startsWith('/harbour-lights/')).length, 0);
    assert.match(page('index.html'), /<meta http-equiv="refresh" content="0;url=\/sv\/">/);
    assert.match(page('hamnljus/index.html'), /<meta http-equiv="refresh" content="0;url=\/sv\/hamnljus\/">/);
  });

  test('links a post and its translation to each other in the language switcher, each language by its own name, and the start pages to each other', () => {
    assert.equal(switcher(page('sv/hamnljus/index.html'))?.[1], 'Språk: Svenska');
    assert.deepEqual(choices(page('sv/hamnljus/index.html')), [
      '<a href="/sv/hamnljus/" lang="sv-SE" hreflang="sv-SE" aria-current="true">Svenska</a>',
      '<a href="/en/harbour-lights/" lang="en-GB" hreflang="en-GB">English</a>',
    ]);
    assert.equal(switcher(page('en/harbour-lights/index.html'))?.[1], 'Language: English');
    assert.deepEqual(choices(page('en/harbour-lights/index.html')), [
      '<a href="/sv/hamnljus/" lang="sv-SE" hreflang="sv-SE">Svenska</a>',
      '<a href="/en/harbour-lights/" lang="en-GB" hreflang="en-GB" aria-current="true">English</a>',
    ]);
    assert.deepEqual(choices(page('en/index.html')), [
      '<a href="/sv/" lang="sv-SE" hreflang="sv-SE">Svenska</a>',
      '<a href="/en/" lang="en-GB" hreflang="en-GB" aria-current="true">English</a>',
    ]);
    assert.equal(switcher(page('sv/bara-svenska/index.html')), null);
    assert.equal(switcher(page('sv/pages/om-oss/index.html')), null);
  });

  test('gives a post and its translation hreflang links to each, itself included, and x-default to the Swedish one; the start pages likewise; and none to a post without a translation', () => {
    const pair = [
      ['sv-SE', 'https://www.example.com/sv/hamnljus/'],
      ['en-GB', 'https://www.example.com/en/harbour-lights/'],
      ['x-default', 'https://www.example.com/sv/hamnljus/'],
    ];
    assert.deepEqual(hreflang(page('sv/hamnljus/index.html')), pair);
    assert.deepEqual(hreflang(page('en/harbour-lights/index.html')), pair);
    const starts = [['sv-SE', 'https://www.example.com/sv/'], ['en-GB', 'https://www.example.com/en/'], ['x-default', 'https://www.example.com/sv/']];
    assert.deepEqual(hreflang(page('sv/index.html')), starts);
    assert.deepEqual(hreflang(page('en/index.html')), starts);
    assert.deepEqual(hreflang(page('sv/bara-svenska/index.html')), []);
    assert.deepEqual(hreflang(page('en/english-only/index.html')), []);
  });

  test('says each page\'s own address and language in its search and sharing tags and its structured data', () => {
    const english = page('en/harbour-lights/index.html');
    assert.match(english, /<link rel="canonical" href="https:\/\/www\.example\.com\/en\/harbour-lights\/">/);
    assert.match(english, /<meta property="og:locale" content="en_GB">/);
    assert.match(english, /"inLanguage":"en-GB"/);
    assert.doesNotMatch(english, /"inLanguage":"sv-SE"/);
    assert.match(page('sv/hamnljus/index.html'), /<meta property="og:locale" content="sv_SE">/);
    assert.match(page('en/index.html'), /<link rel="canonical" href="https:\/\/www\.example\.com\/en\/">/);
  });

  test('shows each page\'s frame in its language: the main menu, its name, the footer text and the title, and the 404 page the main language\'s', () => {
    for (const [path, shown] of [
      ['sv/index.html', { link: '/sv/verkstaden/ Verkstaden', footer: 'Öppet varje dag.', title: 'Lyktan', menu: 'Huvudmeny' }],
      ['en/index.html', { link: '/en/workshop/ The workshop', footer: 'Open every day.', title: 'The Lantern', menu: 'Main menu' }],
      ['en/harbour-lights/index.html', { link: '/en/workshop/ The workshop', footer: 'Open every day.', title: 'Harbour lights – The Lantern', menu: 'Main menu' }],
      ['404.html', { link: '/sv/verkstaden/ Verkstaden', footer: 'Öppet varje dag.', title: 'Sidan finns inte – Lyktan', menu: 'Huvudmeny' }],
    ]) {
      assert.ok(menuLinks(page(path)).includes(shown.link), `${path}: ${header(page(path))}`);
      assert.match(header(page(path)), new RegExp(`<nav [^>]*aria-label="${shown.menu}"`), path);
      assert.match(footer(page(path)), new RegExp(`<p [^>]*>${shown.footer}</p>`), path);
      assert.equal(title(page(path)), shown.title, path);
    }
    assert.equal(languageTag(page('404.html')), 'sv-SE');
  });

  // Each article's related articles are those of its language, under a heading in it.
  test('shows the related articles under an article in its language, under a heading in it', () => {
    assert.match(recommended(page('sv/hamnljus/index.html')), /<h2 [^>]*>Rekommenderad läsning<\/h2>/);
    assert.match(recommended(page('sv/hamnljus/index.html')), /href="\/sv\/bara-svenska\/"/);
    assert.doesNotMatch(recommended(page('sv/hamnljus/index.html')), /english-only|harbour-lights/);
    assert.match(recommended(page('en/harbour-lights/index.html')), /<h2 [^>]*>Recommended reading<\/h2>/);
    assert.match(recommended(page('en/harbour-lights/index.html')), /href="\/en\/english-only\/"/);
    assert.doesNotMatch(recommended(page('en/harbour-lights/index.html')), /bara-svenska|hamnljus/);
  });

  test('gives a template each language\'s menu, with its entries\' descriptions, through siteMenu()', () => {
    assert.deepEqual(menuOf(page('sv/menu/index.html')), [{ title: 'Verkstaden', url: '/sv/verkstaden/', description: 'Där lyktorna görs.', items: [] }]);
    assert.deepEqual(menuOf(page('en/menu/index.html')), [{ title: 'The workshop', url: '/en/workshop/', description: 'Where the lanterns are made.', items: [] }]);
  });

  test('takes the theme colour from the main language\'s start page', () => {
    assert.match(head(page('en/harbour-lights/index.html')), /<meta name="theme-color" content="#0f5c4d">/);
  });

  test('lists each language\'s start page and each post at its address in the sitemap, and not the root, which leads on', () => {
    const listed = [...page('sitemap.xml').matchAll(/<loc>https:\/\/www\.example\.com([^<]*)<\/loc>/g)].map(([, path]) => path);
    assert.deepEqual(listed, ['/sv/', '/en/', '/en/english-only/', '/en/harbour-lights/', '/sv/bara-svenska/', '/sv/hamnljus/', '/sv/pages/hamnen/', '/sv/pages/om-oss/']);
  });

  test('gives each page in the sitemap its translations as alternates, itself included, and x-default the Swedish one, as its head links them; a page alone, itself; and a translation hidden from search engines neither a place nor an alternate', () => {
    const sitemap = page('sitemap.xml');
    assert.match(sitemap, /^<\?xml version="1\.0" encoding="UTF-8"\?>\n<urlset xmlns="http:\/\/www\.sitemaps\.org\/schemas\/sitemap\/0\.9" xmlns:xhtml="http:\/\/www\.w3\.org\/1999\/xhtml">\n/);
    const at = 'https://www.example.com';
    const alternates = Object.fromEntries([...sitemap.matchAll(/<url>\n {4}<loc>([^<]*)<\/loc>\n(?: {4}<lastmod>[^<]*<\/lastmod>\n)?((?: {4}<xhtml:link [^>]*\/>\n)*) {2}<\/url>/g)]
      .map(([, loc, links]) => [loc.slice(at.length), [...links.matchAll(/<xhtml:link rel="alternate" hreflang="([^"]*)" href="([^"]*)"\/>/g)].map(([, tag, href]) => [tag, href])]));
    const pair = [['sv-SE', `${at}/sv/hamnljus/`], ['en-GB', `${at}/en/harbour-lights/`], ['x-default', `${at}/sv/hamnljus/`]];
    const starts = [['sv-SE', `${at}/sv/`], ['en-GB', `${at}/en/`], ['x-default', `${at}/sv/`]];
    const alone = (path, tag, main) => [[tag, `${at}${path}`], ...(main ? [['x-default', `${at}${path}`]] : [])];
    assert.deepEqual(alternates, {
      '/sv/': starts,
      '/en/': starts,
      '/en/english-only/': alone('/en/english-only/', 'en-GB', false),
      '/en/harbour-lights/': pair,
      '/sv/bara-svenska/': alone('/sv/bara-svenska/', 'sv-SE', true),
      '/sv/hamnljus/': pair,
      '/sv/pages/hamnen/': alone('/sv/pages/hamnen/', 'sv-SE', true),
      '/sv/pages/om-oss/': alone('/sv/pages/om-oss/', 'sv-SE', true),
    });
    // The heads link the same translations: the pair each other, and the
    // pages left with themselves alone none.
    for (const path of ['sv/hamnljus/', 'en/harbour-lights/', 'sv/', 'en/']) assert.deepEqual(hreflang(page(`${path}index.html`)), alternates[`/${path}`], path);
    assert.deepEqual(hreflang(page('sv/pages/hamnen/index.html')), []);
    assert.deepEqual(hreflang(page('en/pages/the-harbour/index.html')), []);
    // Visitors still switch to it.
    assert.deepEqual(choices(page('sv/pages/hamnen/index.html')), [
      '<a href="/sv/pages/hamnen/" lang="sv-SE" hreflang="sv-SE" aria-current="true">Svenska</a>',
      '<a href="/en/pages/the-harbour/" lang="en-GB" hreflang="en-GB">English</a>',
    ]);
    assert.match(head(page('en/pages/the-harbour/index.html')), /<meta name="robots" content="noindex">/);
  });

  // A feed per language, below the prefix, and below a term's
  // address in that language, holding that language's posts alone, its
  // language the tag, its titles from the translated settings.
  test('gives each language its feeds below its prefix, with its posts alone, its language and its titles, and leads each feed\'s address without a prefix to the main language\'s', () => {
    const links = (path) => [...(page(path) ?? '').matchAll(/<link>([^<]*)<\/link>/g)].map(([, link]) => link).slice(1);
    const channel = (path) => {
      const text = page(path) ?? '';
      const tag = (name) => new RegExp(`<channel>.*?<${name}>([^<]*)</${name}>`, 's').exec(text)?.[1];
      return { title: tag('title'), link: tag('link'), language: tag('language'), self: /<atom:link href="([^"]*)"/.exec(text)?.[1] };
    };
    const swedish = ['https://www.example.com/sv/hamnljus/', 'https://www.example.com/sv/bara-svenska/'];
    const english = ['https://www.example.com/en/english-only/', 'https://www.example.com/en/harbour-lights/'];
    assert.deepEqual(links('sv/feed/index.rss'), swedish);
    // A guid by the post's ID, so that a moved post is no new item to a feed reader.
    assert.match(page('sv/feed/index.rss'), /<guid isPermaLink="false">https:\/\/www\.example\.com\/\?p=[^<]+<\/guid>/);
    assert.deepEqual(links('en/feed/index.rss'), english);
    assert.deepEqual(links('sv/category/hamnar/feed/index.rss'), swedish);
    assert.deepEqual(links('en/category/hamnar/feed/index.rss'), english);
    assert.deepEqual(channel('sv/feed/index.rss'), { title: 'Lyktan', link: 'https://www.example.com/sv/', language: 'sv-SE', self: 'https://www.example.com/sv/feed/' });
    assert.deepEqual(channel('en/feed/index.rss'), { title: 'The Lantern', link: 'https://www.example.com/en/', language: 'en-GB', self: 'https://www.example.com/en/feed/' });
    assert.equal(channel('sv/category/hamnar/feed/index.rss').title, 'Lyktan – Hamnar');
    assert.equal(channel('en/category/hamnar/feed/index.rss').title, 'The Lantern – Harbours');
    // A page links its language's feeds.
    const feeds = (path) => [...head(page(path)).matchAll(/<link rel="alternate" type="application\/rss\+xml" href="([^"]*)" title="([^"]*)">/g)].map(([, href, named]) => [href, named]);
    assert.deepEqual(feeds('sv/hamnljus/index.html'), [['https://www.example.com/sv/feed/', 'Lyktan']]);
    assert.deepEqual(feeds('en/harbour-lights/index.html'), [['https://www.example.com/en/feed/', 'The Lantern']]);
    // The addresses of the site's one-language days lead on.
    assert.equal(page('feed/index.rss'), null);
    const lines = page('_redirects').split('\n');
    assert.ok(lines.includes('/feed/ /sv/feed/ 301'), page('_redirects'));
    assert.ok(lines.includes('/category/hamnar/feed/ /sv/category/hamnar/feed/ 301'), page('_redirects'));
  });

  // An unknown address below a language's prefix gets the 404
  // page in that language; without a chosen page, the core's plain text
  // in that language, as the root's is in the main language.
  test('builds a 404 page for each language below its prefix, in its language and its frame, beside the root\'s in the main language', () => {
    assert.equal(languageTag(page('sv/404.html')), 'sv-SE');
    assert.equal(heading(main(page('sv/404.html'))), 'Sidan finns inte');
    assert.equal(languageTag(page('en/404.html')), 'en-GB');
    assert.equal(heading(main(page('en/404.html'))), 'Page not found');
    assert.match(main(page('en/404.html')), /<a href="\/en\/">Go to the start page<\/a>/);
    assert.ok(menuLinks(page('en/404.html')).includes('/en/workshop/ The workshop'));
    assert.equal(title(page('en/404.html')), 'Page not found – The Lantern');
    assert.equal(heading(main(page('404.html'))), 'Sidan finns inte');
    assert.equal(page('sv/404/index.html'), null);
    assert.equal(page('en/404/index.html'), null);
  });

  // A language's search page searches that language alone, with
  // that language's analysis; it is a page under the language's prefix.
  test('builds a search page for each language below its prefix, in its language, which searches that language alone, and leads the address without a prefix to the main language\'s', () => {
    const swedish = page('sv/search/index.html');
    const english = page('en/search/index.html');
    assert.equal(languageTag(swedish), 'sv-SE');
    assert.equal(heading(main(swedish)), 'Sök');
    assert.match(main(swedish), /data-language="sv_SE"/);
    assert.match(main(swedish), /<form role="search" method="get" action="\/sv\/search\/">/);
    assert.equal(languageTag(english), 'en-GB');
    assert.equal(heading(main(english)), 'Search');
    assert.match(main(english), /data-language="en_GB"/);
    for (const html of [swedish, english]) assert.match(head(html), /<meta name="robots" content="noindex">/);
    assert.match(header(page('en/harbour-lights/index.html')), /<form role="search" action="\/en\/search\/" method="get"/);
    assert.match(header(page('sv/hamnljus/index.html')), /<form role="search" action="\/sv\/search\/" method="get"/);
    assert.deepEqual(choices(english), [
      '<a href="/sv/search/" lang="sv-SE" hreflang="sv-SE">Svenska</a>',
      '<a href="/en/search/" lang="en-GB" hreflang="en-GB" aria-current="true">English</a>',
    ]);
    assert.deepEqual(hreflang(english), []);
    assert.equal(page('search/index.html')?.includes('url=/sv/search/'), true);
    assert.ok(page('_redirects').split('\n').includes('/search/ /sv/search/ 301'), page('_redirects'));
  });

  test('makes each post\'s Markdown alternate at its address in its language, and each language\'s start page\'s, and none of the root, which leads on', () => {
    assert.match(page('sv/hamnljus.md'), /^canonical_url: "https:\/\/www\.example\.com\/sv\/hamnljus\/"$/m);
    assert.match(page('en/harbour-lights.md'), /^canonical_url: "https:\/\/www\.example\.com\/en\/harbour-lights\/"$/m);
    assert.match(page('sv.md'), /^canonical_url: "https:\/\/www\.example\.com\/sv\/"$/m);
    assert.notEqual(page('en.md'), null);
    assert.equal(page('index.md'), null);
    assert.match(head(page('en/harbour-lights/index.html')), /<link rel="alternate" type="text\/markdown" href="https:\/\/www\.example\.com\/en\/harbour-lights\.md">/);
  });

  test('keeps a page\'s breadcrumbs within its language, from its language\'s start page, named in its language, and by default ends a page\'s with the page itself', () => {
    const levels = /<nav [^>]*aria-label="Brödsmulor"[^>]*>(.*?)<\/nav>/s.exec(main(page('sv/pages/om-oss/index.html')))?.[1];
    assert.match(levels, /^<ol role="list"><li><a href="\/sv\/">.*?Startsida<\/span><\/a><\/li><li>.*?<span aria-current="page">Om oss<\/span><\/li><\/ol>$/s);
    assert.match(page('sv/pages/om-oss/index.html'), /"@type":"BreadcrumbList".*?"item":"https:\/\/www\.example\.com\/sv\/".*?"name":"Om oss"/s);
  });

  test('writes dates in the page\'s language', () => {
    assert.match(page('sv/hamnljus/index.html'), /<time [^>]*datetime="2026-10-01T08:00:00\.000Z">1 oktober 2026<\/time>/);
    assert.match(page('en/harbour-lights/index.html'), /<time [^>]*datetime="2026-10-01T08:00:00\.000Z">1 October 2026<\/time>/);
  });

  test('asks for consent to an embed in the page\'s language', () => {
    const button = (html) => /<button type="button" class="kz-embed-allow">([^<]*)<\/button>/.exec(html)?.[1];
    assert.equal(button(page('sv/hamnljus/index.html')), 'Tillåt och spela upp');
    assert.equal(button(page('en/harbour-lights/index.html')), 'Allow and play');
    const noScript = (html) => /<p class="kz-embed-no-script">([^<]*)<\/p>/.exec(html)?.[1];
    assert.match(noScript(page('sv/hamnljus/index.html')), /^Webbplatsens skript/);
    assert.match(noScript(page('en/harbour-lights/index.html')), /^The site&#39;s script|^The site’s script/);
  });

  test('writes the logo and the icon in every language, their masters named from the language\'s settings file, and the manifest with the main language\'s title', () => {
    const file = join(repository, 'site-settings.json');
    const logo = join(repository, 'lantern.svg');
    const icon = join(repository, 'icon.svg');
    writeFileSync(logo, drawing({ width: 240, height: 60 }));
    writeFileSync(icon, drawing({ width: 100, height: 100 }));
    const own = { title: 'Lyktan', logo: { id: 12, original: logo, alt: 'En lykta' }, icon: { id: 13, original: icon } };
    writeFileSync(file, JSON.stringify({ menus: {}, settings: {}, redirects: [], identity: own, languages: { en_GB: { title: 'The Lantern' } } }));
    const again = writeContent(repository, given);
    assert.equal(again.status, 0, again.stderr);
    const rebuilt = nodeSync([astro, 'build'], { cwd: repository, encoding: 'utf8', env: astroEnvironment });
    assert.equal(rebuilt.status, 0, rebuilt.stderr + rebuilt.stdout);
    for (const path of ['sv/index.html', 'en/index.html']) {
      assert.match(identity(page(path)).logos[0], /^\/_astro\/logo-[^"]+\.svg$/, path);
      assert.equal(identity(page(path)).name, 'En lykta', path);
      assert.match(head(page(path)), /<link rel="icon" href="\/icon\.svg" type="image\/svg\+xml">/, path);
    }
    assert.equal(JSON.parse(page('site.webmanifest')).name, 'Lyktan');
  });

  test('shows the logo alone in a language the title is not given in, and the title where it is, in a design that shows the name', () => {
    const file = join(repository, 'site-settings.json');
    writeFileSync(file, JSON.stringify({ menus: {}, settings: {}, redirects: [], identity: { title: 'Lyktan', logo: null, icon: null }, languages: { en_GB: { title: '' } } }));
    const again = writeContent(repository, given);
    assert.equal(again.status, 0, again.stderr);
    const design = join(repository, 'content/design/design.json');
    mkdirSync(join(design, '..'), { recursive: true });
    writeFileSync(design, JSON.stringify({ konzilo: DEFAULT_DESIGN.konzilo, settings: { header: { identity: 'name' } } }));
    const rebuilt = nodeSync([astro, 'build'], { cwd: repository, encoding: 'utf8', env: astroEnvironment });
    rmSync(design);
    assert.equal(rebuilt.status, 0, rebuilt.stderr + rebuilt.stdout);
    const [swedish, english] = [page('sv/hamnljus/index.html'), page('en/harbour-lights/index.html')];
    assert.deepEqual([identity(swedish).name, identity(swedish).title, identity(swedish).logos], ['Lyktan', 'Lyktan', []]);
    assert.deepEqual([identity(english).name, identity(english).title, identity(english).logos.length], ['Home', undefined, 2]);
    assert.match(footer(swedish), /<span class="kz-brand-name"><span>Lyktan<\/span>/);
    assert.match(footer(english), /<img [^>]*alt="Home"/);
    for (const html of [swedish, english]) assert.doesNotMatch(html.replace(/<script\b.*?<\/script>/gs, ''), /undefined/);
  });

  // The chosen 404 page is a page in the main language, and an
  // unknown address below another language's prefix gets its translation
  // there, which has no address of its own either.
  test('builds the chosen 404 page\'s translation as its language\'s 404 page, and gives the translation no page of its own', () => {
    const file = join(repository, 'site-settings.json');
    const identity = { title: 'Lyktan', logo: null, icon: null };
    writeFileSync(file, JSON.stringify({ menus: {}, settings: { notFound: { page: '6' } }, redirects: [], identity, languages: { en_GB: { title: 'The Lantern' } } }));
    const again = writeContent(repository, given);
    assert.equal(again.status, 0, again.stderr);
    assert.ok(existsSync(join(repository, 'content', 'not-found', 'en-GB.md')));
    const rebuilt = nodeSync([astro, 'build'], { cwd: repository, encoding: 'utf8', env: astroEnvironment });
    assert.equal(rebuilt.status, 0, rebuilt.stderr + rebuilt.stdout);
    for (const path of ['404.html', 'sv/404.html']) {
      assert.equal(heading(main(page(path))), 'Hamnen', path);
      assert.match(main(page(path)), /<p>Hamnen\.<\/p>/, path);
      assert.equal(languageTag(page(path)), 'sv-SE', path);
    }
    assert.equal(heading(main(page('en/404.html'))), 'The harbour');
    assert.match(main(page('en/404.html')), /<p>The harbour\.<\/p>/);
    assert.equal(languageTag(page('en/404.html')), 'en-GB');
    assert.equal(page('sv/pages/hamnen/index.html'), null);
    assert.equal(page('en/pages/the-harbour/index.html'), null);
  });
});

// A custom link of a menu, as a build hands it out.
function menuEntry(ID, title, url, description = '') {
  return { ID, menu_order: 1, menu_item_parent: 0, type: 'custom', object: 'custom', object_id: ID, title, url, target: '', attr_title: '', description, classes: [''], xfn: '' };
}
