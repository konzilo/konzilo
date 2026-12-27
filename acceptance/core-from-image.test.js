// A site that lists neither the core nor Astro among its packages, run in Compose with the core and
// Astro from the builder's image (ADR 0011): the site template's site, with two packages of its own
// that name Astro as a peer, one required and one optional, as Konzilo Design names it, a page that
// says where the site, the core and each package find Astro, a data source and a script of its own
// that import the core. The build, the live preview, which is Astro's dev server and reloads after a
// change to a component, the data source and the script each take the image's core and Astro, all
// of them find one Astro, the image's, npm installs no second one in any work copy, and a second
// start with nothing changed installs nothing. What an install makes among the site's code, in a
// workspace's folder and in public/, stays there from start to start; what a person's own install or
// build leaves in that folder starts no install, and no node_modules comes from it; and a change to the
// workspace's source does start one, so that the site is built with what it now makes. What is taken
// out of the site's code is gone from the site at the next start, also from a copy that an earlier
// release made, which is installed once more.

import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { after, before, describe, test } from 'node:test';

import { ENGINES } from './lib/editor.js';
import { handIn, serviceRuns } from './lib/own-server.js';
import { makeSite, throughForgejo } from './lib/site.js';

// Where the image keeps the core, and the Astro its dependencies hold.
const CORE = '/konzilo';
const ASTRO = '/konzilo/node_modules/astro/package.json';
// An article of the core's demo content, which the site has as its own.
const ARTICLE = '/golden-harbours-and-the-harbour/';
const ARTICLE_TITLE = 'Golden harbours and the harbour';

// What each of the site's two packages says of where it finds Astro, by its own import.
const ASTRO_FILE = "import { fileURLToPath } from 'node:url';\n\nexport const astroFile = () => fileURLToPath(import.meta.resolve('astro/package.json'));\n";
const PACKAGES = { 'peer-required': {}, 'peer-optional': { peerDependenciesMeta: { astro: { optional: true } } } };

// What npm and install scripts make among the site's code: a workspace that needs another version of
// a package than the site, which npm keeps in the workspace's folder, and whose dist/ its `prepare`
// writes; and a package whose postinstall writes a file into the site's public/.
const INSTALLED = {
  'packages/tint-1/package.json': JSON.stringify({ name: 'tint', version: '1.0.0', type: 'module', exports: './index.js' }),
  'packages/tint-1/index.js': "export default 'one';\n",
  'packages/tint-2/package.json': JSON.stringify({ name: 'tint', version: '2.0.0', type: 'module', exports: './index.js' }),
  'packages/tint-2/index.js': "export default 'two';\n",
  'workspaces/mark/package.json': JSON.stringify({ name: 'mark', version: '1.0.0', type: 'module', exports: './dist/index.js', scripts: { prepare: 'node make.js' }, dependencies: { tint: 'file:../../packages/tint-1' } }),
  'workspaces/mark/make.js': "import { mkdirSync, writeFileSync } from 'node:fs';\n\nmkdirSync('dist', { recursive: true });\nwriteFileSync('dist/index.js', \"import tint from 'tint';\\n\\nexport default `made with ${tint}`;\\n\");\n",
  'packages/worker/package.json': JSON.stringify({ name: 'worker', version: '1.0.0', scripts: { postinstall: 'node put.js' } }),
  'packages/worker/put.js': "const { mkdirSync, writeFileSync } = require('node:fs');\n\nmkdirSync(`${process.env.INIT_CWD}/public`, { recursive: true });\nwriteFileSync(`${process.env.INIT_CWD}/public/worker.txt`, 'put there by a package\\n');\n",
};
const MADE = ['public/worker.txt', 'workspaces/mark/dist/index.js', 'workspaces/mark/node_modules/tint/package.json'];

const FILES = {
  ...INSTALLED,
  ...Object.fromEntries(Object.entries(PACKAGES).flatMap(([name, meta]) => [
    [`packages/${name}/package.json`, JSON.stringify({ name, version: '1.0.0', type: 'module', exports: { '.': './index.js', './Badge.astro': './Badge.astro' }, files: ['index.js', 'Badge.astro'], peerDependencies: { astro: '>=6' }, ...meta })],
    [`packages/${name}/index.js`, ASTRO_FILE],
    [`packages/${name}/Badge.astro`, `---\nconst { text } = Astro.props;\n---\n<span class="${name}-badge">${name}: {text}</span>\n`],
  ])),
  // Where the site's own code, the core and each package find Astro, with each package's component.
  'src/components/OneAstro.astro': [
    '---',
    "import { createRequire } from 'node:module';",
    "import { realpathSync } from 'node:fs';",
    "import { astroFile as required } from 'peer-required';",
    "import { astroFile as optional } from 'peer-optional';",
    "import RequiredBadge from 'peer-required/Badge.astro';",
    "import OptionalBadge from 'peer-optional/Badge.astro';",
    "import mark from 'mark';",
    "import tint from 'tint';",
    '',
    'const fromSite = createRequire(`${process.cwd()}/package.json`);',
    'const files = {',
    "  site: realpathSync(fromSite.resolve('astro/package.json')),",
    "  core: realpathSync(createRequire(fromSite.resolve('@konzilo/core/astro')).resolve('astro/package.json')),",
    '  required: realpathSync(required()),',
    '  optional: realpathSync(optional()),',
    '};',
    '---',
    '<p id="component-mark">first</p>',
    '<RequiredBadge text="drawn" />',
    '<OptionalBadge text="drawn" />',
    '<p>The mark is {mark}, the site {tint}.</p>',
    '<pre id="astro-files">{JSON.stringify(files)}</pre>',
    '',
  ].join('\n'),
  'src/pages/one-astro.astro': "---\nimport OneAstro from '../components/OneAstro.astro';\n---\n<html lang=\"en\"><head><meta charset=\"utf-8\"><title>One Astro</title></head><body><h1>One Astro</h1><OneAstro /></body></html>\n",
  // What a person takes out of the site's code later: a page, a file it links to and the component
  // it is drawn by.
  'src/pages/going.astro': "---\nimport Going from '../components/Going.astro';\n---\n<html lang=\"en\"><head><meta charset=\"utf-8\"><title>Going</title></head><body><Going /></body></html>\n",
  'src/components/Going.astro': '<h1>Soon gone</h1><a href="/going.txt">The same as text</a>\n',
  'public/going.txt': 'Soon gone\n',
  // A script of the site's own that imports the core.
  'scripts/core-check.mjs': [
    "import { createRequire } from 'node:module';",
    "import { realpathSync } from 'node:fs';",
    "import { fileURLToPath } from 'node:url';",
    "import * as lists from '@konzilo/core/post-lists';",
    '',
    "const core = realpathSync(fileURLToPath(import.meta.resolve('@konzilo/core/post-lists')));",
    "const astro = realpathSync(createRequire(core).resolve('astro/package.json'));",
    "const own = realpathSync(fileURLToPath(import.meta.resolve('astro/package.json')));",
    'process.stdout.write(JSON.stringify({ core, astro, own, exports: Object.keys(lists).length }));',
    '',
  ].join('\n'),
  // A data source of the site's own that imports the core and a package of its own.
  'sources/proof.js': [
    "import { realpathSync } from 'node:fs';",
    "import { fileURLToPath } from 'node:url';",
    "import * as lists from '@konzilo/core/post-lists';",
    "import { astroFile } from 'peer-required';",
    '',
    'export function read({ now }) {',
    "  const core = realpathSync(fileURLToPath(import.meta.resolve('@konzilo/core/post-lists')));",
    "  return { posts: [{ key: 'proof', type: 'report', title: 'From the image', date: now.toISOString(), fields: null, body: `core ${core} astro ${realpathSync(astroFile())} exports ${Object.keys(lists).length}` }] };",
    '}',
    '',
  ].join('\n'),
};

// What the page says of where each finds Astro.
const filesOf = (html) => JSON.parse(html.match(/<pre id="astro-files">([^<]*)<\/pre>/)[1].replaceAll('&quot;', '"'));
const ONE = { site: ASTRO, core: ASTRO, required: ASTRO, optional: ASTRO };

describe('a site that takes the core and Astro from the image', () => {
  let site;

  before(async () => {
    site = await makeSite({ name: `accept-image-${process.pid}` });
    const write = (path, text) => {
      mkdirSync(dirname(join(site.directory, path)), { recursive: true });
      writeFileSync(join(site.directory, path), text);
    };
    for (const [path, text] of Object.entries(FILES)) write(path, text);
    const manifest = JSON.parse(readFileSync(join(site.directory, 'package.json'), 'utf8'));
    manifest.dependencies = { ...Object.fromEntries([...Object.keys(PACKAGES), 'worker'].map((name) => [name, `file:./packages/${name}`])), tint: 'file:./packages/tint-2' };
    manifest.workspaces = ['workspaces/*'];
    write('package.json', `${JSON.stringify(manifest, null, 2)}\n`);
    const description = JSON.parse(readFileSync(join(site.directory, 'site-description.json'), 'utf8'));
    description.sources = { proof: { label: 'Proof', module: 'sources/proof.js', types: ['report'], every: 1440, staleAfter: 1440 } };
    write('site-description.json', `${JSON.stringify(description, null, 2)}\n`);
    site.up();
  });

  after(() => site?.remove());

  // A command in the work copy of `service`.
  const inCopy = (service, command) => site.compose('exec', '-T', service, 'sh', '-c', `cd /work/site && ${command}`);
  // The work copy of `service` once it is prepared, which the live preview finishes after its gate
  // already answers.
  const prepared = async (service) => {
    for (const deadline = Date.now() + 180_000; inCopy(service, 'test -f node_modules/.konzilo-installed-from && echo yes || true').trim() !== 'yes';) {
      assert.ok(Date.now() < deadline, `${service} prepared the site's code`);
      await new Promise((go) => setTimeout(go, 2000));
    }
  };

  test('builds the site with the image\'s Astro, which the site, the core and both of its packages find as one file', async () => {
    const answer = await fetch(`${site.origin.site}/one-astro/`);
    assert.equal(answer.status, 200);
    const html = await answer.text();
    assert.deepEqual(filesOf(html), ONE);
    for (const name of Object.keys(PACKAGES)) assert.ok(html.includes(`${name}-badge`), name);
    assert.ok(html.includes('The mark is made with one, the site two.'));
  });

  test('installs only the site\'s own packages in each work copy, with no Astro and no core but the links to the image\'s', async () => {
    for (const service of ['builder', 'preview', 'sources']) {
      await prepared(service);
      const found = inCopy(service, 'find node_modules \\( -name astro -o -name konzilo -o -path "*/@konzilo/core" \\) \\( -type d -o -type l \\) | sort').trim().split('\n');
      assert.deepEqual(found, ['node_modules/.bin/astro', 'node_modules/.bin/konzilo', 'node_modules/@konzilo/core', 'node_modules/astro'], service);
      assert.equal(inCopy(service, 'readlink node_modules/@konzilo/core node_modules/astro'), `${CORE}\n${dirname(ASTRO)}\n`, service);
      for (const name of Object.keys(PACKAGES)) assert.match(inCopy(service, `cat node_modules/${name}/package.json`), new RegExp(`"name":"${name}"`), service);
    }
  });

  test('runs a script of the site\'s own that imports the core', () => {
    const said = JSON.parse(inCopy('builder', 'node scripts/core-check.mjs'));
    assert.equal(said.core, `${CORE}/src/post-lists.js`);
    assert.equal(said.astro, ASTRO);
    assert.equal(said.own, ASTRO);
    assert.ok(said.exports > 0);
  });

  test('runs a data source of the site\'s own with the image\'s core', async () => {
    // The service runs each declared source once at its first minute, and the folder it shares
    // with `sources` holds one run at a time.
    for (const deadline = Date.now() + 180_000; Number(site.compose(...serviceRuns)) < 1;) {
      assert.ok(Date.now() < deadline, 'the service ran the source');
      await new Promise((go) => setTimeout(go, 3000));
    }
    const ran = JSON.parse(site.compose(...handIn({ name: 'proof' })));
    assert.equal(ran.failure, undefined, JSON.stringify(ran));
    assert.match(ran.answer.posts[0].body, new RegExp(`^core ${CORE}/src/post-lists\\.js astro ${ASTRO.replaceAll('.', '\\.')} exports [1-9]`));
  });

  describe('in the live preview, in Chromium', () => {
    let browser;
    let page;
    const refused = [];

    before(async () => {
      browser = await ENGINES.chromium.launch();
      page = await (await browser.newContext({ locale: 'en-GB' })).newPage();
      page.on('response', (answer) => {
        if (answer.url().startsWith(site.origin.preview) && answer.status() >= 400 && answer.status() !== 503) refused.push(`${answer.status()} ${answer.url()}`);
      });
    });

    after(() => browser?.close());

    test('draws a post and the page from Astro\'s dev server with the image\'s core and Astro, refusing none of what they load', async () => {
      await page.goto(`${site.origin.preview}${ARTICLE}`);
      await throughForgejo(page, site, page.waitForURL((url) => url.origin === site.origin.preview, { timeout: 120_000 }));
      await page.getByRole('heading', { level: 1, name: ARTICLE_TITLE }).waitFor({ timeout: 240_000 });
      await page.goto(`${site.origin.preview}/one-astro/`);
      await page.getByRole('heading', { level: 1, name: 'One Astro' }).waitFor({ timeout: 60_000 });
      assert.deepEqual(filesOf(await page.content()), ONE);
      assert.deepEqual(refused, []);
    });

    test('reloads the page after a change to a component', async () => {
      inCopy('preview', "sed -i 's/>first</>second</' src/components/OneAstro.astro");
      await page.locator('#component-mark', { hasText: 'second' }).waitFor({ timeout: 30_000 });
      assert.deepEqual(refused, []);
    });
  });

  // What an install made that is not in the copy of `service`.
  const lost = (service) => MADE.filter((path) => inCopy(service, `test -f ${path} && echo yes || true`).trim() !== 'yes');

  test('installs nothing at a second start with nothing changed but what a workspace\'s own build made, and keeps the links and what the install made among the code', () => {
    const mark = join(site.directory, 'workspaces/mark');
    for (const folder of ['dist', 'node_modules/for-the-computer']) mkdirSync(join(mark, folder), { recursive: true });
    writeFileSync(join(mark, 'dist/index.js'), "export default 'made on the computer';\n");
    writeFileSync(join(mark, 'node_modules/for-the-computer/index.js'), '');
    const record = 'stat -c %Y node_modules/.konzilo-installed-from';
    const before = Object.fromEntries(['builder', 'preview'].map((service) => [service, inCopy(service, record)]));
    site.compose('stop', 'builder', 'preview');
    site.up();
    for (const [service, made] of Object.entries(before)) {
      assert.equal(inCopy(service, record), made, service);
      assert.equal(inCopy(service, 'readlink node_modules/astro'), `${dirname(ASTRO)}\n`, service);
      assert.deepEqual(lost(service), [], service);
      assert.equal(inCopy(service, 'ls workspaces/mark/node_modules'), 'tint\n', service);
    }
  });

  // The builder's copy is here as an earlier release made it, with no word of what an install made
  // there: it is installed once more, and the others are not.
  test('has nothing public of what is taken out of the site\'s code, from the next start on, and all that an install made', async () => {
    const GOING = Object.keys(FILES).filter((path) => /going/i.test(path));
    const services = ['builder', 'preview', 'sources'];
    const statuses = async () => Promise.all(['/going/', '/going.txt', '/one-astro/'].map(async (path) => (await fetch(`${site.origin.site}${path}`)).status));
    const installs = () => services.map((service) => inCopy(service, 'stat -c %Y node_modules/.konzilo-installed-from'));
    const held = (service) => inCopy(service, `ls ${GOING.join(' ')} 2>/dev/null || true`).trim().split('\n').filter(Boolean).sort();
    const worker = async () => (await fetch(`${site.origin.site}/worker.txt`)).text();
    assert.deepEqual(await statuses(), [200, 200, 200]);
    assert.equal(await worker(), 'put there by a package\n');
    for (const service of services) assert.deepEqual(held(service), [...GOING].sort(), service);
    const before = installs();
    inCopy('builder', 'rm node_modules/.konzilo-made-by-install');
    for (const path of GOING) rmSync(join(site.directory, path));
    site.compose('stop', ...services);
    site.up();
    assert.deepEqual(await statuses(), [404, 404, 200]);
    assert.equal(await worker(), 'put there by a package\n');
    const [sitemap, found] = await Promise.all(['/sitemap.xml', '/_konzilo/search?q=gone'].map(async (path) => (await fetch(`${site.origin.site}${path}`)).text()));
    assert.match(sitemap, /<urlset/);
    assert.doesNotMatch(sitemap, /\/going/);
    assert.ok(JSON.parse(found).found >= 0, found);
    assert.doesNotMatch(found, /\/going/);
    for (const service of services) {
      for (const deadline = Date.now() + 60_000; held(service).length > 0; await new Promise((go) => setTimeout(go, 1000))) assert.ok(Date.now() < deadline, `${service} holds what was taken away`);
    }
    const after = installs();
    assert.notEqual(after[0], before[0]);
    assert.deepEqual(after.slice(1), before.slice(1));
    for (const service of services) assert.deepEqual(lost(service), [], service);
  });

  test('builds the site with what a workspace\'s scripts make of its source as it now is, from the next start on', async () => {
    const path = join(site.directory, 'workspaces/mark/make.js');
    writeFileSync(path, readFileSync(path, 'utf8').replace('made with', 'made anew with'));
    site.compose('stop', 'builder');
    site.up();
    assert.ok((await (await fetch(`${site.origin.site}/one-astro/`)).text()).includes('The mark is made anew with one, the site two.'));
  });
});
