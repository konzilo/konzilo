// A site's design (ADR 0100), against real Compose projects: `konzilo design import` refuses a design
// with a fault, saving nothing, and gives the site another, one commit by the instance's account that
// names the file and whoever's Git the computer has, from which the site is built with every post as it
// was, the design in its content repository with each value byte for byte, and its logo, its logo for
// dark backgrounds and its icon in the settings. `export` carries the logo an Admin chose since, and
// imported again takes the place of another design, logo included, and gives the same pages, byte for
// byte. `previous` brings the one before back, and again the one it replaced, and before the first
// import Konzilo's default design; one that differs in its logo alone is a design of its own. Of two
// imports at once, made while a build runs, one stands whole. A design the site cannot be built in
// leaves visitors the site as it was, and an Admin is told. The export, imported into a fresh site,
// gives the same pages and the same export, and an archive of the site brings its design along. A
// design too heavy to look through is refused in words, by the command and by the service for editors,
// which answers all the while and is the same process afterwards, in the memory its container has.

import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { text } from 'node:stream/consumers';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

import { unzip, zipFiles } from '../src/design/zip.js';
import { wordsIn } from '../src/refusals.js';
import { machineNeeded, makeSite, siteIn } from './lib/site.js';

const core = fileURLToPath(new URL('../', import.meta.url));
const FONT = readFileSync(join(core, 'src/design/default/typefaces/MonaSansMono-VF.woff2'));
const drawing = (color, side = 8) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${side} 8"><path fill="${color}" d="M0 0h8v8H0z"/></svg>\n`;
// Values of every form a design has them in, which the site is to hold as they stand.
const VALUES = {
  '--kz-page-background-light': '#FDFCF7',
  '--kz-page-text-light': 'oklch(25%  0.02 60)',
  '--kz-space-band': 'clamp(2rem, 1rem + 5vw, 6rem)',
  '--kz-space-column-gap': 'calc(var(--kz-space-band) / 2)',
};
const design = (color, { values = VALUES, tool } = {}) => zipFiles([
  { name: 'harbour/design.json', content: JSON.stringify({ konzilo: '0.45', values, assets: { logo: 'logos/mark.svg', 'logo-dark': 'logos/dark.svg', icon: 'icon.svg', typefaces: [{ family: 'Quay Mono', weight: '200 900', upright: 'typefaces/quay.woff2', license: 'typefaces/OFL.txt' }] }, ...(tool ? { tool } : {}) }) },
  { name: 'harbour/logos/mark.svg', content: drawing(color, 24) },
  { name: 'harbour/logos/dark.svg', content: drawing(color, 25) },
  { name: 'harbour/icon.svg', content: drawing(color) },
  { name: 'harbour/typefaces/quay.woff2', content: FONT },
  { name: 'harbour/typefaces/OFL.txt', content: 'SIL Open Font License 1.1\n' },
]);

// A picture like a photograph, of 24 megapixels, and one just below the most a design's picture has, of
// the kind that takes the most memory to open; and a drawing whose many parts and styles take seconds.
const blur = async (width, height) => sharp(await sharp({ create: { width: width / 8, height: height / 8, channels: 3, noise: { type: 'gaussian', mean: 128, sigma: 40 } } }).blur(1.2).png().toBuffer()).resize(width, height);
const photograph = async () => (await blur(6000, 4000)).jpeg({ quality: 82, progressive: true }).toBuffer();
const vast = async () => (await blur(8000, 6000)).jpeg({ quality: 70, progressive: true, chromaSubsampling: '4:4:4' }).toBuffer();
const intricate = (parts) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8"><style>${Array.from({ length: parts }, (_, at) => `.a${at}{fill:red}`).join('')}</style>${Array.from({ length: parts }, (_, at) => `<path class="a${at}" d="M0 0L${at} 1L2 ${at}z"/>`).join('')}</svg>`;
const HEAVY = 'looking through the design took too much time or memory, as a very large picture or an intricate drawing does; save the picture with fewer pixels, or the drawing with fewer parts or as PNG, and import the design with the new file';

// Waits in a container for the process a design is read in, and says how willing the kernel is to end it
// first where the memory runs out: a thousand is the most there is.
const FIRST_TO_END = `
const { readdirSync, readFileSync } = require('node:fs');
const read = (file) => { try { return readFileSync(file, 'utf8'); } catch { return ''; } };
const until = Date.now() + 30000;
const look = () => {
  const found = readdirSync('/proc').filter((name) => /^[0-9]+$/.test(name) && Number(name) !== process.pid && read('/proc/' + name + '/cmdline').includes('apart/child.js')).map((name) => Number(read('/proc/' + name + '/oom_score_adj')));
  if (found.includes(1000) || Date.now() > until) process.stdout.write(JSON.stringify(found));
  else setTimeout(look, 20);
};
look();
`;

const wait = (ms) => new Promise((go) => setTimeout(go, ms));
async function until(what, check, within = 300_000) {
  const deadline = Date.now() + within;
  for (;;) {
    const found = await check();
    if (found) return found;
    assert.ok(Date.now() < deadline, `waited in vain for ${what}`);
    await wait(1000);
  }
}

// The hash of every file of the release in use, by its path, where a site's own origins and its posts'
// IDs, which its feeds name, are written alike, so that two sites' are compared.
const PAGES = `
const { readdirSync, readFileSync } = require('node:fs');
const { join, relative } = require('node:path');
const { createHash } = require('node:crypto');
const root = '/public/current/pages';
const files = readdirSync(root, { recursive: true, withFileTypes: true }).filter((one) => one.isFile()).map((one) => relative(root, join(one.parentPath, one.name))).sort();
const origins = process.argv.slice(1);
process.stdout.write(JSON.stringify(Object.fromEntries(files.map((file) => {
  let bytes = readFileSync(join(root, file));
  if (/\\.(?:html|xml|rss|txt|json|md|css|js|webmanifest)$/.test(file) || !file.includes('.')) bytes = origins.reduce((text, origin, at) => text.replaceAll(origin, 'origin-' + at).replaceAll(origin.replaceAll('/', '\\\\/'), 'origin-' + at), bytes.toString('utf8')).replace(/\\/\\?p=\\w+/g, '/?p=');
  return [file, createHash('sha256').update(bytes).digest('hex')];
}))));
`;

// What a test asks of a site.
function reach(site) {
  const reached = {
    konzilo: (...args) => {
      const { status, stdout, stderr } = spawnSync(process.execPath, [join(core, 'bin/konzilo.js'), ...args], { cwd: site.directory, env: { ...site.env, GIT_CONFIG_GLOBAL: join(site.directory, '../git-config') }, encoding: 'utf8', maxBuffer: 1 << 26 });
      return { status, stdout, stderr };
    },
    async api(path, init = {}) {
      const answer = await fetch(`${site.origin.git}/api/v1/repos/${site.name}${path}`, { ...init, headers: { authorization: `token ${reached.token}`, ...(init.body ? { 'content-type': 'application/json' } : {}) } });
      assert.ok(answer.ok, `${path}: ${answer.status}`);
      return answer.json();
    },
    head: async () => (await reached.api('/source/branches/main')).commit,
    textOf: async (path, repository = 'source') => Buffer.from((await reached.api(`/${repository}/contents/${path}`)).content, 'base64').toString(),
    paths: async (repository = 'source') => Object.fromEntries((await reached.api(`/${repository}/git/trees/main?recursive=true&per_page=1000`)).tree.filter(({ type }) => type === 'blob').map(({ path, sha }) => [path, sha])),
    record: () => {
      try {
        return JSON.parse(site.compose('exec', '-T', 'builder', 'cat', '/control/published.json'));
      } catch {
        return {};
      }
    },
    // The build of the source as it is now, done, every post of it published as it is to be.
    async built() {
      const { id } = await reached.head();
      const record = await until(`a build of ${id.slice(0, 12)}`, () => {
        const found = reached.record();
        return found.source === id && found;
      });
      const refused = Object.entries(record.posts ?? {}).filter(([, post]) => post.refusals?.length > 0);
      assert.deepEqual([refused, record.refusals ?? [], record.reason ?? null, record.outcome], [[], [], null, 'live']);
      return record;
    },
    pages: () => JSON.parse(site.compose('exec', '-T', 'builder', 'node', '-e', PAGES, site.origin.site, site.origin.admin)),
    // An original, whose bytes Git LFS holds, as text.
    original: async (src) => {
      const answer = await fetch(`${site.origin.git}/api/v1/repos/${site.name}/source/media${src}`, { headers: { authorization: `token ${reached.token}` } });
      assert.ok(answer.ok, `${src}: ${answer.status}`);
      return answer.text();
    },
    // The stylesheet that holds the design's values, as the start page links it.
    async drawnIn() {
      const page = await (await fetch(`${site.origin.site}/`)).text();
      for (const [, href] of page.matchAll(/<link rel="stylesheet" href="([^"]+)"/g)) {
        const address = new URL(href, site.origin.site);
        const css = await (await fetch(address)).text();
        if (css.includes('@layer kz-design.values {')) return { address, css };
      }
      throw new Error('the start page links no stylesheet of a design');
    },
    settings: async () => JSON.parse(await reached.textOf('settings.json')),
    // Whether the editor's body field, as its next load has it, is drawn with `values`.
    async fieldHas(values) {
      const css = await (await fetch(`${site.origin.admin}/body.css`)).text();
      return Object.entries(values).every(([name, value]) => css.includes(`${name}: ${value};`));
    },
  };
  return reached;
}

describe('a site\'s design', { skip: machineNeeded('it runs Konzilo\'s command in the site\'s folder, and two copies of the site') }, () => {
  let work;
  let first;
  let site;
  let fresh;
  let token;
  // The pages in Konzilo's default design and in the harbour's, and the harbour's export.
  let standard;
  let harbour;
  let exported;
  const given = (name, bytes) => {
    writeFileSync(join(work, name), bytes);
    return join(work, name);
  };
  const did = (run) => {
    assert.equal(run.status, 0, run.stderr);
    return run;
  };
  const posts = (paths) => Object.fromEntries(Object.entries(paths).filter(([path]) => path.endsWith('.md')));

  before(async () => {
    work = realpathSync(mkdtempSync(join(tmpdir(), 'konzilo-design-')));
    first = await makeSite({ name: `design-${process.pid}` });
    writeFileSync(join(first.directory, '../git-config'), '[user]\n\tname = Ada Lind\n');
    // The site's own code, which will not build in a design whose tool says so.
    const config = join(first.directory, 'astro.config.mjs');
    writeFileSync(config, `${readFileSync(config, 'utf8')}
import { existsSync, readFileSync } from 'node:fs';
if (existsSync('content/design/design.json') && JSON.parse(readFileSync('content/design/design.json', 'utf8')).tool?.inputs?.breaks) throw new Error('no page is drawn in this design');
`);
    execFileSync('git', ['-c', 'user.name=Ada Lind', '-c', 'user.email=ada@example.com', 'commit', '--quiet', '--all', '--message', 'Build in no design that breaks'], { cwd: first.directory });
    first.up('--build');
    site = reach(first);
    token = first.state('instance-token');
    site.token = token;
    await site.built();
    standard = site.pages();
  }, { timeout: 1_200_000 });

  after(() => {
    fresh?.remove();
    first?.remove();
    rmSync(work, { recursive: true, force: true });
  });

  test('a design with a fault is refused, each fault said, and nothing is saved', async () => {
    const { id } = await site.head();
    const refused = site.konzilo('design', 'import', given('broken.zip', design('teal', { values: { '--kz-page-text-light': 'red; } body { display: none', '--kz-page-border-light': 'url(https://example.com/a.png)' } })));
    assert.equal(refused.status, 1, refused.stderr);
    assert.equal(refused.stderr.split('\n')[0], 'konzilo: broken.zip is not imported, and nothing is changed:');
    assert.match(refused.stderr, /^ {2}the value ‘--kz-page-text-light’ holds ‘;’/m);
    assert.match(refused.stderr, /^ {2}.*‘--kz-page-border-light’.*example\.com/m);
    assert.equal(site.konzilo('design', 'import').status, 2);
    const none = site.konzilo('design', 'previous');
    assert.deepEqual([none.status, none.stderr], [1, 'konzilo: no design is brought back, and nothing is changed:\n  the site has had no other design to bring back\n']);
    assert.equal((await site.head()).id, id);
  }, { timeout: 120_000 });

  test('a design too heavy to look through is refused in words, and the service for editors goes on answering, the same process', async () => {
    const { id } = await site.head();
    const editors = first.compose('ps', '--quiet', 'editors').trim();
    const running = () => execFileSync('docker', ['inspect', '--format', '{{.State.StartedAt}} {{.RestartCount}} {{.State.Running}}', editors], { encoding: 'utf8' });
    const asked = async (bytes) => {
      const answer = await fetch(`${first.origin.admin}/_konzilo/design/import?file=heavy.zip`, { method: 'POST', headers: { authorization: `token ${token}`, 'content-type': 'application/octet-stream' }, body: bytes });
      return [answer.status, (await answer.json()).refusals?.map((refusal) => wordsIn('en', refusal))];
    };
    const before = running();
    const [picture, photo] = await Promise.all([vast(), photograph()]);
    const heavy = zipFiles([
      { name: 'design.json', content: JSON.stringify({ konzilo: '0.45', values: { '--kz-page-background-light': 'url(vast.jpg)' }, assets: { logo: 'mark.svg' } }) },
      { name: 'mark.svg', content: intricate(3000) },
      { name: 'vast.jpg', content: picture },
    ]);

    // Its drawing takes seconds, in which the service answers others, and its picture then all the memory.
    const answers = [];
    let over = false;
    const others = (async () => {
      while (!over) {
        const start = performance.now();
        const { status } = await fetch(`${first.origin.admin}/_konzilo/status`, { headers: { authorization: `token ${token}` } });
        answers.push({ status, took: performance.now() - start });
        await wait(100);
      }
    })();
    const willing = spawn('docker', ['exec', editors, 'node', '-e', FIRST_TO_END], { stdio: ['ignore', 'pipe', 'inherit'] });
    const [refused, willingness] = await Promise.all([asked(heavy), text(willing.stdout)]);
    over = true;
    await others;
    assert.deepEqual(refused, [422, [HEAVY]]);
    assert.deepEqual(JSON.parse(willingness), [1000], 'the process that reads the design is the first the kernel ends');
    assert.ok(answers.length > 10, `${answers.length} answers meanwhile`);
    assert.deepEqual(answers.filter(({ status, took }) => status !== 200 || took > 3000), []);

    // Six photographs go through, so that a fault beside them is all that is told.
    const pictures = Array.from({ length: 6 }, (_, at) => `photo-${at}.jpg`);
    const pictured = zipFiles([
      { name: 'design.json', content: JSON.stringify({ konzilo: '0.45', values: { '--kz-page-background-light': pictures.map((name) => `url(${name})`).join(', '), '--kz-no-such-value': 'red' } }) },
      ...pictures.map((name) => ({ name, content: photo })),
    ]);
    const [status, words] = await asked(pictured);
    assert.deepEqual([status, words.length], [422, 1], words.join('\n'));
    assert.match(words[0], /‘--kz-no-such-value’/);
    assert.equal(running(), before, 'the service is the same process');

    const command = site.konzilo('design', 'import', given('heavy.zip', heavy));
    assert.deepEqual([command.status, command.stderr], [1, `konzilo: heavy.zip is not imported, and nothing is changed:\n  ${HEAVY}\n`]);
    assert.equal((await site.head()).id, id);
  }, { timeout: 240_000 });

  test('an import is one commit, from which the site is built in the design with every post as it was', async () => {
    const before = await site.paths('content');
    const settings = await site.settings();
    const done = did(site.konzilo('design', 'import', given('harbour.zip', design('teal'))));
    assert.equal(done.stderr, 'konzilo: the site has the design harbour.zip from its next build, which begins now, and with it its logo, its logo for dark backgrounds and its site icon\n');
    const head = await site.head();
    assert.equal(head.message.trim(), 'Import the design harbour.zip\n\nImported by Ada Lind');
    assert.equal(head.author.username, 'konzilo');
    await site.built();

    const after = await site.paths('content');
    assert.deepEqual(posts(after), posts(before), 'no post is written anew');
    assert.deepEqual(Object.keys(after).filter((path) => path.startsWith('design/')), ['design/design.json', 'design/typefaces/OFL.txt', 'design/typefaces/quay.woff2']);
    assert.deepEqual(JSON.parse(await site.textOf('design/design.json', 'content')).values, VALUES);
    const { logo, logoDark, icon, ...rest } = await site.settings();
    assert.deepEqual([logo.src, logoDark.src, icon.src].map((src) => src.replace(/-[0-9a-f]{10}\./, '.')), ['/media/logo.svg', '/media/logo-dark.svg', '/media/icon.svg']);
    assert.equal(logo.alt, settings.logo?.alt);
    const { logo: _, logoDark: __, icon: ___, ...restBefore } = settings;
    assert.deepEqual(rest, restBefore);

    // The site as a visitor gets it: each value as the design has it, its typeface, and both its logos.
    const { address, css } = await site.drawnIn();
    for (const [name, value] of Object.entries(VALUES)) assert.ok(css.includes(`${name}: ${value};`), `${name}: ${value}`);
    await until('the editor\'s body field in the design', () => site.fieldHas(VALUES));
    const [, typeface] = /@font-face \{[^}]*"Quay Mono"[^}]*url\("([^"]+)"\)/.exec(css) ?? [];
    assert.ok(typeface, 'the design\'s typeface');
    assert.ok(Buffer.from(await (await fetch(new URL(typeface, address))).arrayBuffer()).equals(FONT));
    assert.equal(await (await fetch(new URL('typefaces/OFL.txt', address))).text(), 'SIL Open Font License 1.1\n');
    const start = await (await fetch(`${first.origin.site}/`)).text();
    for (const name of ['logo-', 'logo-dark-']) assert.match(start, new RegExp(`<img[^>]+/_astro/${name}[0-9a-f]{10}\\.`), name);

    harbour = site.pages();
    assert.deepEqual(Object.keys(harbour).filter((path) => path.endsWith('.html')), Object.keys(standard).filter((path) => path.endsWith('.html')), 'the site has the same pages');
    assert.notDeepEqual(harbour, standard);
    assert.match(did(site.konzilo('design', 'import', join(work, 'harbour.zip'))).stderr, /has the design harbour\.zip already, so nothing is changed/);
    assert.equal((await site.head()).id, head.id);
  }, { timeout: 600_000 });

  test('an export carries the logo an Admin chose since, and imported again takes the place of another design and gives the same pages', async () => {
    const file = join(work, 'export.zip');
    assert.equal(did(site.konzilo('design', 'export', file)).stdout, `${file}\n`);
    exported = readFileSync(file);
    assert.match(site.konzilo('design', 'export', file).stderr, /exists already, and an export never writes over a file/);

    // An Admin's save of the settings page, with another logo.
    const settings = await site.api('/source/contents/settings.json');
    const saved = await site.settings();
    const chosen = { ...saved, logo: { ...saved.logo, src: '/media/chosen.svg' } };
    await site.api('/source/contents', { method: 'POST', body: JSON.stringify({ branch: 'main', message: 'Choose a logo', files: [
      { operation: 'create', path: 'media/chosen.svg', content: Buffer.from(drawing('navy', 30)).toString('base64') },
      { operation: 'update', path: 'settings.json', sha: settings.sha, content: Buffer.from(`${JSON.stringify(chosen, null, 2)}\n`).toString('base64') },
    ] }) });
    await site.built();
    const [again] = did(site.konzilo('design', 'export', work)).stdout.split('\n');
    const files = unzip(readFileSync(again));
    assert.equal(files.get('logo.svg').toString(), drawing('navy', 30));
    assert.equal(files.get('logo-dark.svg').toString(), drawing('teal', 25));

    did(site.konzilo('design', 'import', given('quarry.zip', design('gold', { values: { '--kz-page-text-light': 'black' } }))));
    await site.built();
    assert.deepEqual(JSON.parse(await site.textOf('design/design.json')).values, { '--kz-page-text-light': 'black' }, 'every value of the one before is gone');
    did(site.konzilo('design', 'import', file));
    await site.built();
    assert.deepEqual(site.pages(), harbour);
  }, { timeout: 900_000 });

  test('the design before comes back, logo and all, and asked again the one it replaced', async () => {
    const back = did(site.konzilo('design', 'previous'));
    assert.match(back.stderr, /the site has the design before, quarry\.zip, from its next build, which begins now/);
    await site.built();
    assert.deepEqual(JSON.parse(await site.textOf('design/design.json')).values, { '--kz-page-text-light': 'black' });
    await until('the editor\'s body field in the design before', () => site.fieldHas({ '--kz-page-text-light': 'black' }));
    assert.match(did(site.konzilo('design', 'previous')).stderr, /the design before, export\.zip,/);
    await site.built();
    assert.deepEqual(site.pages(), harbour);

    // A design that differs from it in the logo alone is a design of its own.
    const repainted = [...unzip(exported)].map(([name, content]) => ({ name, content: name === 'logo.svg' ? drawing('olive', 24) : content }));
    did(site.konzilo('design', 'import', given('repainted.zip', zipFiles(repainted))));
    assert.equal(await site.original((await site.settings()).logo.src), drawing('olive', 24));
    assert.match(did(site.konzilo('design', 'previous')).stderr, /the design before, export\.zip, from its next build, which begins now, and with it its logo\n/);
    await site.built();
    assert.deepEqual(site.pages(), harbour);
  }, { timeout: 600_000 });

  test('of two imports at once, made while a build runs, one stands whole', async () => {
    const files = ['one', 'two'].map((name, at) => given(`${name}.zip`, design(['crimson', 'indigo'][at], { values: { '--kz-page-text-light': ['crimson', 'indigo'][at] } })));
    did(site.konzilo('design', 'import', given('before.zip', design('grey', { values: { '--kz-page-text-light': 'grey' } }))));
    await until('a build under way', () => first.compose('exec', '-T', 'builder', 'sh', '-c', 'test ! -e /control/building || echo builds').trim() === 'builds', 60_000);
    const env = { ...first.env };
    const done = await Promise.all(files.map((file) => new Promise((resolve) => {
      const child = spawn(process.execPath, [join(core, 'bin/konzilo.js'), 'design', 'import', file], { cwd: first.directory, env, stdio: ['ignore', 'pipe', 'pipe'] });
      const said = [];
      child.stderr.on('data', (chunk) => said.push(chunk));
      child.on('close', (status) => resolve({ status, stderr: Buffer.concat(said).toString() }));
    })));
    for (const one of done) did(one);
    await site.built();
    const { values } = JSON.parse(await site.textOf('design/design.json', 'content'));
    const color = values['--kz-page-text-light'];
    assert.ok(['crimson', 'indigo'].includes(color), color);
    const { logo, icon } = await site.settings();
    assert.equal(await site.original(logo.src), drawing(color, 24));
    assert.equal(await site.original(icon.src), drawing(color));
    did(site.konzilo('design', 'import', join(work, 'export.zip')));
    await site.built();
    assert.deepEqual(site.pages(), harbour);
  }, { timeout: 900_000 });

  test('a design the site cannot be built in leaves visitors the site as it was, and an Admin is told', async () => {
    did(site.konzilo('design', 'import', given('breaks.zip', design('red', { tool: { inputs: { breaks: true } } }))));
    const { id } = await site.head();
    const failed = await until('the build that fails', () => {
      const found = site.record();
      return found.source === id && found;
    });
    assert.equal(failed.outcome, 'failed');
    assert.deepEqual(site.pages(), harbour);
    const status = await (await fetch(`${first.origin.admin}/_konzilo/status`, { headers: { authorization: `token ${token}` } })).json();
    assert.ok(status.reason?.name.startsWith('failure.'), JSON.stringify(status.reason));
    did(site.konzilo('design', 'previous'));
    await site.built();
    assert.deepEqual(site.pages(), harbour);
  }, { timeout: 600_000 });

  test('the export gives a fresh site the same pages and the same export, and an archive brings the design along', async () => {
    const folder = realpathSync(mkdtempSync(join(tmpdir(), 'konzilo-acceptance-')));
    const directory = join(folder, first.name);
    mkdirSync(folder, { recursive: true });
    execFileSync('git', ['clone', '-q', first.directory, directory]);
    fresh = await siteIn({ folder, directory, name: first.name, project: `${first.name}-b`, images: false });
    fresh.up();
    const other = reach(fresh);
    other.token = fresh.state('instance-token');
    await other.built();
    assert.deepEqual(other.pages(), standard, 'the two sites are alike before');
    did(other.konzilo('design', 'import', join(work, 'export.zip')));
    await other.built();
    assert.deepEqual(other.pages(), harbour);
    did(other.konzilo('design', 'export', join(work, 'fresh.zip')));
    assert.deepEqual([...unzip(readFileSync(join(work, 'fresh.zip')))], [...unzip(exported)], 'the same files, byte for byte');

    // Before a site's first import stands Konzilo's default design, with the logo and icon it had.
    assert.match(did(other.konzilo('design', 'previous')).stderr, /the site has Konzilo's default design from its next build/);
    await other.built();
    assert.deepEqual(other.pages(), standard);
    assert.deepEqual(Object.keys(await other.paths('content')).filter((path) => path.startsWith('design/')), []);
    assert.match(did(other.konzilo('design', 'previous')).stderr, /the design before, export\.zip,/);
    await other.built();
    assert.deepEqual(other.pages(), harbour);

    did(other.konzilo('design', 'import', given('last.zip', design('plum', { values: { '--kz-page-text-light': 'plum' } }))));
    await other.built();
    did(site.konzilo('export', '--whole', '--unlocked', '--site-only', join(work, 'site.konzilo')));
    did(other.konzilo('import', '--replace', join(work, 'site.konzilo')));
    fresh.up();
    assert.equal(await other.fieldHas(VALUES), true, 'the first editor to meet the brought site has its design in the body field');
    other.token = fresh.state('instance-token');
    await until('the brought site\'s build', () => other.record().source !== undefined);
    await other.built();
    assert.deepEqual(other.pages(), harbour);
    assert.match(did(other.konzilo('design', 'previous')).stderr, /the design before, breaks\.zip,/);
  }, { timeout: 900_000 });
});
