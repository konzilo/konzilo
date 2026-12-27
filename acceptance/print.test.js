// What a page prints, from the static build of a site made from the site template, which has
// none of the design system's styles (ADR 0085, ADR 0014): three pages the suite writes into the
// site's own content, an article several sheets long, content-format.md's tour page, *Every
// element in one file*, and a post list with three pages, printed in Chromium, the print layout
// by emulated print media and the PDF by Chromium's own. Each prints with nothing wider than the
// sheet, no closed `details`, nothing hidden that is not a control, its links' notes matching its
// links and a list of their addresses, and no blank sheet; the list's page 2 without its pager,
// with its line. On screen the notes and the line show nothing and are not in the accessibility
// tree. Once a visitor has allowed an embed's service, paper still holds its address, which the
// screen does not show. A second part plants each fault once, and the check finds it. The
// engines' differences on paper are the design system's print tests' (konzilo/konzilo-design#46).

import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, extname, join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { astroEnvironment, nodeSync } from '../tests/lib/astro.js';
import { contentFormat, markedExamples } from '../tests/lib/content-format.js';
import { plainImage, sharp } from '../tests/lib/images.js';
import { ENGINES } from './lib/editor.js';
import { blankSheets, printFaults, SHEET_WIDTH } from './lib/print.js';

const core = fileURLToPath(new URL('../', import.meta.url));
const template = join(core, 'site-template/files');
const astro = join(core, 'node_modules/astro/bin/astro.mjs');
const ORIGIN = astroEnvironment.KONZILO_ORIGIN;

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json' };

// An article several sheets long: sections of paragraphs, each linking a page of the site, another
// site, a file and once more the first page, with a footnote whose text links too.
function longArticle() {
  const sections = Array.from({ length: 12 }, (_, at) => [
    `## The ${['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth', 'eleventh', 'twelfth'][at]} crossing`,
    `The ferry left the quay at dawn and the keeper watched it go, as she had watched every crossing since the light was lit. The water lay flat under a grey sky, and the gulls followed the wake out past the breakwater. Read [about the crossing](/pages/contact/) or the [harbour authority's notes](https://harbours.example/crossing-${at + 1}), and the [timetable](/documents/timetable-${at + 1}.pdf).`,
    'By noon the wind had turned, and the boat came back low in the water with nets and crates. The keeper wrote the hour in her log, as she wrote every hour, and trimmed the wick against the evening. Nothing on the coast moved without her knowing it, and nothing was lost that she could have seen.',
    `She thought of the [first crossing](/pages/contact/) again, and of the [lighthouse society](https://www.lighthouses.org/) that kept its records${at === 0 ? '[^1]' : ''}.`,
  ].join('\n\n')).join('\n\n');
  return [
    '---',
    'title: "A long crossing"',
    'date: 2026-01-25T08:00:00Z',
    'modified: 2026-01-25T08:00:00Z',
    'headline: "A long crossing"',
    'standfirst: "Twelve crossings of the harbour, as the keeper logged them."',
    'authors: ["rafael-berg"]',
    'category: ["meadows"]',
    'topics: ["rivers"]',
    '---',
    '',
    sections,
    '',
    '[^1]: As the [society\'s yearbook](https://www.lighthouses.org/yearbook) tells it.',
    '',
  ].join('\n');
}

// Three short articles under a topic of their own, and a page that lists them one a page.
const LISTED = ['Alder', 'Birch', 'Cedar'];
const listedArticle = (title, day) => [
  '---',
  `title: "${title}"`,
  `date: 2026-01-0${day}T08:00:00Z`,
  `modified: 2026-01-0${day}T08:00:00Z`,
  `headline: "${title}"`,
  'authors: ["ines-holm"]',
  'category: ["orchards"]',
  'topics: ["print-check"]',
  '---',
  '',
  `${title} grows by the harbour.`,
  '',
].join('\n');
const LIST_PAGE = [
  '---',
  'title: "Trees by the harbour"',
  'date: 2026-01-10T08:00:00Z',
  'modified: 2026-01-10T08:00:00Z',
  '---',
  '',
  'Every tree that grows by the harbour, one a page.',
  '',
  '::post-list{type="article" include="topics:print-check" order="title" number="1" pages="true" presentation="rows"}',
  '',
].join('\n');

// A site repository as `new-site` makes one from the template, its node modules the core's, with
// the core itself as the Konzilo package, given the demo content as a first build gives it, and
// the three pages, with a master for each image the tour names.
async function siteRepository() {
  const repository = realpathSync(mkdtempSync(join(tmpdir(), 'konzilo-print-')));
  for (const file of ['astro.config.mjs', 'site-description.json', 'package.json']) cpSync(join(template, file), join(repository, file));
  cpSync(join(template, 'src'), join(repository, 'src'), { recursive: true });
  const modules = join(repository, 'node_modules');
  mkdirSync(join(modules, '@konzilo'), { recursive: true });
  for (const name of readdirSync(join(core, 'node_modules'))) {
    if (name !== '@konzilo' && !name.startsWith('.')) symlinkSync(join(core, 'node_modules', name), join(modules, name));
  }
  symlinkSync(core, join(modules, '@konzilo/core'));
  // Demo content is for a local copy alone.
  const copied = nodeSync([join(core, 'bin/konzilo-demo-content.js')], { cwd: repository, encoding: 'utf8', env: { ...astroEnvironment, KONZILO_ORIGIN: 'http://localhost:4321' } });
  assert.equal(copied.status, 0, copied.stderr + copied.stdout);
  const content = join(repository, 'content');
  const tour = markedExamples(contentFormat()).checked.find((example) => example.attributes.tour);
  const files = {
    'articles/a-long-crossing.md': longArticle(),
    [tour.attributes.file]: `${tour.text}\n`,
    'pages/trees-by-the-harbour.md': LIST_PAGE,
    'topics/print-check.json': `${JSON.stringify({ name: 'Print check' }, null, 2)}\n`,
    ...Object.fromEntries(LISTED.map((title, at) => [`articles/${title.toLowerCase()}.md`, listedArticle(title, at + 1)])),
  };
  for (const [path, contents] of Object.entries(files)) {
    mkdirSync(dirname(join(content, path)), { recursive: true });
    writeFileSync(join(content, path), contents);
  }
  for (const [, master] of tour.text.matchAll(/media\/([a-z0-9-]+\.webp)/g)) {
    writeFileSync(join(content, 'media', master), await plainImage(sharp, { width: 1200, height: 800, format: 'webp' }));
  }
  return { repository, tour: `/${tour.attributes.file.replace(/\.md$/, '/')}` };
}

// The build's files, as the public host serves them.
function serve(dist) {
  const server = createServer((request, response) => {
    const path = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
    let file = join(dist, path);
    if (existsSync(file) && statSync(file).isDirectory()) file = join(file, 'index.html');
    if (!file.startsWith(dist) || !existsSync(file)) {
      response.writeHead(404).end();
      return;
    }
    response.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' }).end(readFileSync(file));
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

describe('a printed page of the site template, in Chromium', () => {
  let repository;
  let server;
  let origin;
  let browser;
  let pages;
  const started = Date.now();
  let built;

  before(async () => {
    const made = await siteRepository();
    repository = made.repository;
    const run = nodeSync([astro, 'build'], { cwd: repository, encoding: 'utf8', env: astroEnvironment });
    assert.equal(run.status, 0, run.stderr + run.stdout);
    built = Date.now();
    server = await serve(join(repository, 'dist'));
    origin = `http://127.0.0.1:${server.address().port}`;
    browser = await ENGINES.chromium.launch();
    pages = {
      article: { path: '/a-long-crossing/', pagedList: null },
      tour: { path: made.tour, pagedList: null },
      list: { path: '/pages/trees-by-the-harbour/page/2/', pagedList: { page: 2, count: 3, address: `${ORIGIN}/pages/trees-by-the-harbour/` } },
    };
  });

  after(async () => {
    await browser?.close();
    if (server) await new Promise((resolve) => server.close(resolve));
    if (repository) rmSync(repository, { recursive: true, force: true });
  });

  // The page at `path` in a window as wide as the sheet, once its scripts have run.
  async function opened(path) {
    const page = await browser.newPage({ viewport: { width: SHEET_WIDTH, height: 1000 } });
    await page.goto(`${origin}${path}`, { waitUntil: 'load' });
    return page;
  }

  test('prints each of the three pages without a fault, its notes matching its links, and no blank sheet', async (t) => {
    const looked = [];
    for (const [name, { path, pagedList }] of Object.entries(pages)) {
      const page = await opened(path);
      try {
        const { faults, elements } = await printFaults(page, { origin: ORIGIN, pagedList });
        const notes = await page.locator('main .kz-link-note').count();
        const { blank, sheets } = await blankSheets(await page.pdf({ format: 'A4' }));
        assert.deepEqual(faults, [], `${name}, ${path}`);
        assert.deepEqual(blank, [], `${name}, ${path}: blank sheets`);
        looked.push(`${name} (${path}): ${elements} elements, ${notes} link notes, ${sheets} sheets`);
        if (name === 'article') {
          assert.ok(sheets >= 3, `the article is ${sheets} sheets long`);
          assert.ok(notes > 30, `the article has ${notes} link notes`);
        }
      } finally {
        await page.close();
      }
    }
    t.diagnostic(`looked at ${looked.join('; ')}; built in ${Math.round((built - started) / 1000)} s, printed in ${Math.round((Date.now() - built) / 1000)} s`);
  });

  test('shows nothing of the notes and the line on screen, and keeps them out of the accessibility tree', async () => {
    for (const path of [pages.article.path, pages.list.path]) {
      const page = await opened(path);
      try {
        await page.emulateMedia({ media: 'screen' });
        const written = page.locator('.kz-link-note, .kz-link-notes, .kz-printed-page');
        assert.ok(await written.count() > 0, path);
        for (const one of await written.all()) assert.equal(await one.isVisible(), false, path);
        const tree = await page.locator('main').ariaSnapshot();
        assert.doesNotMatch(tree, /\[1\]|Links|of the list at/, path);
        if (path === pages.list.path) assert.ok(await page.locator('.kz-pager').isVisible(), 'the pager shows on screen');
      } finally {
        await page.close();
      }
    }
  });

  test('prints an embed\'s address once a visitor has allowed its service, and shows it not on screen', async () => {
    const page = await browser.newPage({ viewport: { width: SHEET_WIDTH, height: 1000 } });
    try {
      // The player's service answers nothing of its own.
      await page.route((url) => url.origin !== origin, (route) => route.fulfill({ status: 200, contentType: 'text/html', body: '' }));
      await page.goto(`${origin}${pages.tour.path}`, { waitUntil: 'load' });
      await page.locator('.kz-consent-banner button[data-konzilo-consent-action="accept"]').click();
      await page.locator('figure.kz-embed > iframe').first().waitFor({ state: 'attached' });
      const kept = page.locator('figure.kz-embed > iframe + a.kz-embed-printed-address');
      assert.ok(await kept.count() > 0, 'a loaded player keeps its address');
      await page.emulateMedia({ media: 'screen' });
      for (const one of await kept.all()) assert.equal(await one.isVisible(), false, 'not on screen');
      assert.doesNotMatch(await page.locator('main').ariaSnapshot(), /youtube\.com\/watch/, 'nor in the accessibility tree');
      const { faults } = await printFaults(page, { origin: ORIGIN });
      assert.deepEqual(faults, []);
      await page.emulateMedia({ media: 'print' });
      assert.deepEqual(await kept.evaluateAll((all) => all.map((one) => [one.getClientRects().length > 0, one.textContent])), [[true, 'https://www.youtube.com/watch?v=Kz3pQ8vXw1A']]);
    } finally {
      await page.close();
    }
  });

  test('prints a line of code longer than the sheet is wide whole', async () => {
    const page = await opened(pages.article.path);
    try {
      await page.locator('.kz-body-text').first().evaluate((body) => {
        const code = document.createElement('pre');
        code.className = 'astro-code';
        code.style.overflowX = 'auto';
        code.append(Object.assign(document.createElement('code'), { textContent: `one-long-word-${'x'.repeat(300)} and more ${'words '.repeat(60)}` }));
        body.prepend(code);
      });
      const { faults } = await printFaults(page, { origin: ORIGIN });
      assert.deepEqual(faults, []);
    } finally {
      await page.close();
    }
  });

  // Each fault the check fails on, planted once in a page that prints without one.
  const PLANTED = [
    ['anything wider than the sheet', 'article', (main) => { main.insertAdjacentHTML('beforeend', '<pre style="white-space: pre">' + 'x'.repeat(400) + '</pre>'); }, /wider than the sheet|outside the sheet|cut off at/],
    ['a details still closed', 'article', (main) => { main.insertAdjacentHTML('afterbegin', '<details><summary>More</summary><p>Hidden on paper.</p></details>'); }, /<details> is closed on paper/],
    ['content hidden on paper that is no control', 'article', (main) => {
      const style = document.createElement('style');
      style.textContent = '@media print { .planted { display: none } }';
      document.head.append(style);
      main.insertAdjacentHTML('afterbegin', '<p class="planted">A paragraph paper leaves out.</p>');
    }, /<p\.planted>, shown on screen, is hidden on paper/],
    ['a link without its note', 'article', (main) => { main.querySelector('.kz-link-note').remove(); }, /is not followed by its note \[1\]/],
    ['a note with the wrong number', 'article', (main) => { main.querySelectorAll('.kz-link-note')[1].textContent = '[9]'; }, /is not followed by its note \[2\]/],
    ['a list of addresses that does not match', 'article', (main) => { main.querySelector('.kz-link-notes-item').remove(); }, /the list of addresses holds/],
    ['a pager printed', 'list', () => { document.querySelector('.kz-pager').style.setProperty('display', 'block', 'important'); }, /<nav\.kz-pager> prints/],
    ['a paged list\'s line missing', 'list', () => { document.querySelector('.kz-printed-page').remove(); }, /prints 0 lines, not one/],
    ['a paged list\'s line naming the wrong page', 'list', () => { const line = document.querySelector('.kz-printed-page'); line.textContent = line.textContent.replace('Page 2', 'Page 3'); }, /line says "Page 3 of 3/],
    ['a paged list\'s line naming the wrong count', 'list', () => { const line = document.querySelector('.kz-printed-page'); line.textContent = line.textContent.replace('of 3', 'of 4'); }, /line says "Page 2 of 4/],
    ['a paged list\'s line naming the wrong address', 'list', () => { const line = document.querySelector('.kz-printed-page'); line.textContent = line.textContent.replace('trees-by-the-harbour', 'trees'); }, /line says "Page 2 of 3 of the list at .*\/pages\/trees\/"/],
  ];

  for (const [fault, name, plant, said] of PLANTED) {
    test(`fails on ${fault}`, async () => {
      const page = await opened(pages[name].path);
      try {
        await page.evaluate(`(${plant})(document.querySelector('main'))`);
        const { faults } = await printFaults(page, { origin: ORIGIN, pagedList: pages[name].pagedList });
        assert.ok(faults.some((one) => said.test(one)), JSON.stringify(faults));
      } finally {
        await page.close();
      }
    });
  }

  test('fails on a blank sheet', async () => {
    const page = await opened(pages.article.path);
    try {
      await page.evaluate(() => document.querySelector('main').insertAdjacentHTML('afterbegin', '<div style="break-before: page; break-after: page; height: 1px"></div>'));
      const { blank } = await blankSheets(await page.pdf({ format: 'A4' }));
      assert.ok(blank.length > 0, 'a sheet with nothing on it');
    } finally {
      await page.close();
    }
  });
});
