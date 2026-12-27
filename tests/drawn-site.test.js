// A site drawn in its design (ADR 0100), as Astro builds it from its own files: every page loads the
// design's stylesheet, with each value as the design has it and its typefaces beside it, and after it
// what Konzilo makes of the values and draws with, and then the site's own styles.

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { DEFAULT_DESIGN } from '../src/design/whole.js';
import { astroConfig, astroEnvironment, nodeSync } from './lib/astro.js';
import { paragraphs, post, siteSettingsArgs, writeContent } from './lib/content.js';

const core = fileURLToPath(new URL('../', import.meta.url));
const astro = join(core, 'node_modules/astro/bin/astro.mjs');
const integration = join(core, 'src/astro/index.js');
const component = (name) => JSON.stringify(join(core, 'src/astro', name));

const description = {
  types: { post: { label: 'Article', plural: 'Articles', collection: 'articles', address: '/{slug}/', elements: ['paragraph'] } },
};

const article = [
  '---',
  "import { getCollection, render } from 'astro:content';",
  `import Head from ${component('Head.astro')};`,
  'export async function getStaticPaths() {',
  "  return (await getCollection('articles')).map((entry) => ({ params: { slug: entry.id }, props: { entry } }));",
  '}',
  'const { entry } = Astro.props;',
  'const { Content } = await render(entry);',
  '---',
  '<html lang="en"><head><meta charset="utf-8" /><Head entry={entry} /></head><body><main><Content /></main></body></html>',
  '',
].join('\n');

function write(repository, path, contents) {
  mkdirSync(dirname(join(repository, path)), { recursive: true });
  writeFileSync(join(repository, path), contents);
}

// A site repository with Astro and Konzilo's package installed, its integration given `options`.
function siteRepository(options, files = {}) {
  const repository = mkdtempSync(join(tmpdir(), `konzilo-drawn-site-${process.pid}-`));
  mkdirSync(join(repository, 'node_modules'));
  for (const name of readdirSync(join(core, 'node_modules'))) symlinkSync(join(core, 'node_modules', name), join(repository, 'node_modules', name));
  const sources = {
    'astro.config.mjs': astroConfig(integration, options),
    'src/content.config.mjs': `import { collections as konziloCollections } from ${JSON.stringify(integration)};\n\nexport const collections = konziloCollections();\n`,
    'site-description.json': JSON.stringify(description),
    'src/pages/index.astro': `---\nimport Head from ${component('Head.astro')};\n---\n<html lang="en"><head><meta charset="utf-8" /><Head title="Start" /></head><body><main><h1>Start</h1></main></body></html>\n`,
    'src/pages/[slug].astro': article,
    ...files,
  };
  for (const [path, contents] of Object.entries(sources)) write(repository, path, contents);
  siteSettingsArgs(repository);
  const exported = writeContent(repository, [post({ ID: 1, slug: 'first', title: 'First', body: paragraphs('One.') })]);
  assert.equal(exported.status, 0, exported.stderr);
  return repository;
}

const build = (repository, args = []) => {
  const built = nodeSync([astro, 'build', ...args], { cwd: repository, encoding: 'utf8', env: astroEnvironment });
  assert.equal(built.status, 0, `${built.stdout}\n${built.stderr}`);
  return built;
};

// The addresses of the stylesheets a built page links, in the order it links them.
const linkedIn = (dist, page) => [...readFileSync(join(dist, page), 'utf8').matchAll(/<link rel="stylesheet" href="([^"]+)"/g)].map(([, href]) => href);

describe('a site with no design of its own, built', () => {
  let repository;
  let dist;
  // The stylesheet that holds the design's values, and its address.
  let address;
  let css;

  before(() => {
    repository = siteRepository(undefined);
    build(repository);
    dist = join(repository, 'dist');
    address = linkedIn(dist, 'first/index.html').find((href) => readFileSync(join(dist, href), 'utf8').includes('@layer kz-design.values {'));
    css = address && readFileSync(join(dist, address), 'utf8');
  });

  after(() => rmSync(repository, { recursive: true, force: true }));

  test('has every page load each value of the default design, byte for byte as the design has it', () => {
    assert.ok(address, 'a stylesheet of the design\'s values');
    for (const [name, value] of Object.entries(DEFAULT_DESIGN.values)) assert.ok(css.includes(`${name}: ${value};`), `${name}: ${value}`);
    assert.ok(linkedIn(dist, 'index.html').includes(address), 'on the start page too');
  });

  test('serves the design\'s typefaces, each with its licence, where the stylesheet looks for them', () => {
    const named = [...css.matchAll(/url\("([^"]+)"\)/g)].map(([, path]) => path);
    assert.equal(named.length, 4);
    for (const path of [...named, ...DEFAULT_DESIGN.assets.typefaces.map(({ license }) => `${dirname(address)}/${license}`)]) {
      const served = join(dist, path);
      assert.ok(existsSync(served), path);
      assert.deepEqual(readFileSync(served), readFileSync(join(core, 'src/design/default', path.slice(dirname(address).length + 1))), path);
    }
  });
});

const PICTURE = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8"><path d="M0 0h8v8H0z"/></svg>\n';

// The text of a file a page is served, such as a stylesheet, below the base the page is built at.
const cssAt = (dist, href, base = '/') => readFileSync(join(dist, href.slice(base.length - 1)), 'utf8');

describe('a site with a design of its own, whose own configuration adds to it', () => {
  const options = { bodyStyles: ['./src/styles/own.css'], tokens: { colors: { primary: '--own-ink' } } };
  let repository;
  let dist;
  let sheets;

  before(() => {
    repository = siteRepository(options, { 'src/styles/own.css': ':root { --own-ink: #123456; }\n.kz-body-text { --own: yes; }\n' });
    write(repository, 'content/design/design.json', JSON.stringify({ konzilo: '0.45', values: { '--kz-page-fill-light': String.raw`url("marks/pict\75 re.svg") center / cover` } }));
    write(repository, 'content/design/marks/picture.svg', PICTURE);
    build(repository, ['--base', '/preview/']);
    dist = join(repository, 'dist');
    sheets = linkedIn(dist, 'first/index.html');
  });

  after(() => rmSync(repository, { recursive: true, force: true }));

  test('has its own styles last, after the design\'s values and what draws the components of them, below its base', () => {
    const at = (text) => {
      const found = sheets.findIndex((href) => cssAt(dist, href, '/preview/').includes(text));
      return [found, found === -1 ? -1 : cssAt(dist, sheets[found], '/preview/').indexOf(text)];
    };
    // What Konzilo makes of the values and the components' styles stand in cascade layers, so which of
    // the two a stylesheet holds first says nothing.
    for (const drawing of ['kz-design.surfaces{', '.kz-footer-social']) {
      const places = [at('--kz-theme-primary: #0F5C4D;'), at(drawing), at('--own:')];
      for (const [sheet] of places) assert.notEqual(sheet, -1, JSON.stringify({ drawing, sheets, places }));
      assert.deepEqual([...places].sort(([a, b], [c, d]) => a - c || b - d), places, drawing);
    }
  });

  // A browser reads an address in a value from the stylesheet that uses the value, which stands elsewhere.
  test('leads to a picture in a value by its whole address on the site, below its base', () => {
    const [, picture] = /--kz-page-fill-light: url\("([^"]+)"\) center \/ cover;/.exec(sheets.map((href) => cssAt(dist, href, '/preview/')).join('\n')) ?? [];
    assert.match(picture ?? '', /^\/preview\/_astro\/design\.[0-9a-f]+\/marks\/picture\.svg$/);
    assert.equal(cssAt(dist, picture, '/preview/'), PICTURE);
  });

  test('takes the theme colour its tokens name from its own property, and the one they leave out from the design', () => {
    const page = readFileSync(join(dist, 'first/index.html'), 'utf8');
    assert.match(page, /<meta name="theme-color" content="#123456"/);
  });
});

// Whatever `check` gives once it gives something, and a failure if it never does.
async function until(check, timeout = 90_000) {
  const deadline = Date.now() + timeout;
  for (;;) {
    const found = await Promise.resolve().then(check).catch(() => null);
    if (found) return found;
    if (Date.now() > deadline) throw new Error('It never came.');
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

const freePort = () => new Promise((resolve, reject) => {
  const server = createServer();
  server.on('error', reject);
  server.listen(0, '127.0.0.1', () => {
    const { port } = server.address();
    server.close(() => resolve(port));
  });
});

// The live preview's dev server has its content in a folder of its own, outside the site's files,
// where the intake puts the design with the rest.
describe('a dev server whose content gets a design of its own', () => {
  let repository;
  let content;
  let server;
  let origin;

  before(async () => {
    repository = siteRepository(undefined);
    content = mkdtempSync(join(tmpdir(), `konzilo-drawn-content-${process.pid}-`));
    cpSync(join(repository, 'content'), content, { recursive: true });
    const port = await freePort();
    origin = `http://127.0.0.1:${port}`;
    // In the foreground, which Astro leaves for the background when it finds itself run by an agent,
    // unless told to ignore its lock file.
    const args = [astro, 'dev', '--host', '127.0.0.1', '--port', String(port), '--ignore-lock'];
    server = spawn(process.execPath, args, { cwd: repository, env: { ...astroEnvironment, KONZILO_CONTENT: content }, stdio: 'ignore', detached: true });
    await until(async () => (await fetch(`${origin}/first/`)).ok);
  });

  after(() => {
    // The dev server and what it started, as one process group.
    try {
      process.kill(-server.pid);
    } catch {
      // It has ended already.
    }
    rmSync(repository, { recursive: true, force: true });
    rmSync(content, { recursive: true, force: true });
  });

  const pageAt = async (path) => (await fetch(`${origin}${path}`)).text();
  // The value of the design's primary theme colour on the page, which holds the design's stylesheet.
  const primary = async () => /--kz-theme-primary: ([^;]+);/.exec(await pageAt('/first/'))?.[1] ?? null;
  const drawnWith = (colour) => until(async () => (await primary()) === colour);

  // A stylesheet a page asks for holds its first drawing, and WebKit shows an empty frame meanwhile
  // each time the live preview draws the page again.
  test('gives a page the design\'s stylesheet within it, for the page to ask for none, its typefaces where they answer', async () => {
    const page = await pageAt('/first/');
    assert.doesNotMatch(page, /<link[^>]*rel="stylesheet"/);
    for (const [name, value] of Object.entries(DEFAULT_DESIGN.values)) assert.ok(page.includes(`${name}: ${value};`) || page.includes(`{ ${name}: ${value}; }`), name);
    const typefaces = [...page.matchAll(/@font-face \{[^}]*url\("([^"]+)"\)/g)].map(([, address]) => address);
    assert.ok(typefaces.length > 0);
    for (const address of typefaces) {
      assert.match(address, /^\//);
      const answer = await fetch(`${origin}${address}`);
      assert.deepEqual([answer.status, answer.headers.get('content-type')], [200, 'font/woff2'], address);
      // A page drawn again asks whether the typeface it has is still the one, and is not sent it again.
      const again = await fetch(`${origin}${address}`, { headers: { 'If-None-Match': answer.headers.get('etag') ?? '' } });
      assert.deepEqual([again.status, (await again.arrayBuffer()).byteLength], [304, 0], address);
    }
  });

  test('draws its pages in each design as it comes, with no restart by hand', async () => {
    const standing = DEFAULT_DESIGN.values['--kz-theme-primary'];
    await drawnWith(standing);
    for (const colour of ['#123456', 'oklch(40% 0.1 250)']) {
      write(content, 'design/design.json', JSON.stringify({ konzilo: DEFAULT_DESIGN.konzilo, values: { '--kz-theme-primary': colour } }));
      await drawnWith(colour);
    }
    rmSync(join(content, 'design/design.json'));
    await drawnWith(standing);
  });
});
