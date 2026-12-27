// The start page an Admin chooses on a site in several languages (ADR 0033, ADR 0042): one choice,
// the post by its ID, in the main language's settings, and each language's start page the chosen
// post's translation in it, its file `start/<tag>.<type>.md`, at that language's prefix. A language
// whose translation cannot serve has the site's own start page, and the settings page says so.

import assert from 'node:assert/strict';
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { demoSource, sourceFrom } from '../src/demo-source.js';
import { imagesFrom } from '../src/intake/images.js';
import { intake } from '../src/intake/index.js';
import { searchDocuments } from '../src/search.js';
import { astroEnvironment, nodeSync, ORIGIN } from './lib/astro.js';
import { unprinted } from './lib/html.js';
import { namedImages, NOW, run, sourcePost, written } from './lib/intake.js';
import { declared, POSTS, TWO_LANGUAGES, TWO_LANGUAGES_DEMO, twoLanguages } from './lib/two-languages.js';

const core = fileURLToPath(new URL('../', import.meta.url));
const template = join(core, 'site-template/files');
const astro = join(core, 'node_modules/astro/bin/astro.mjs');

const site = {
  languages: ['en_GB', 'sv_SE'],
  images: { smallestWidth: 400, displayWidth: 1280 },
  types: {
    page: { label: 'Page', plural: 'Pages', collection: 'pages', hierarchical: true, address: { en_GB: '/pages/{path}/', sv_SE: '/sidor/{path}/' }, elements: ['paragraph', 'image'] },
    story: { label: 'Article', plural: 'Articles', collection: 'articles', address: { en_GB: '/articles/{slug}/', sv_SE: '/artiklar/{slug}/' }, elements: ['paragraph'] },
  },
};

const ID = 'welcomewelco';
const english = (fields = {}, body = 'Welcome.\n\n![A map](/media/map-aaaaaaaaaa.jpg)') => sourcePost({ title: 'Welcome', slug: 'welcome', status: 'published', ...fields }, body);
const swedish = (fields = {}) => sourcePost({ title: 'Välkommen', slug: 'valkommen', status: 'published', ...fields }, 'Välkommen.');
const files = {
  'settings.json': { startPage: { page: ID } },
  [`pages/en-GB/${ID}.md`]: english(),
  [`pages/sv-SE/${ID}.md`]: swedish(),
  'articles/sv-SE/aaaaaaaaaaaa.md': sourcePost({ title: 'En artikel', slug: 'en-artikel', status: 'published' }, `En [länk](konzilo:${ID}).`),
};
const said = (result) => result.warnings.filter(({ setting }) => setting === 'startPage.page').map(({ reason }) => reason);

describe('the start page an Admin chooses on a site in several languages', () => {
  const result = run(files, site);

  test('is the chosen post\'s translation in each language, its file in start/ by its language and type, at the language\'s prefix', () => {
    assert.deepEqual(result.refusals, []);
    assert.deepEqual(said(result), []);
    const english = written(result)['start/en-GB.page.md'];
    const swedish = written(result)['start/sv-SE.page.md'];
    assert.match(english, /^---\ntitle: "Welcome"\nslug: "welcome"\n/);
    assert.match(english, /!\[A map\]\(\.\.\/media\/map-aaaaaaaaaa\.webp\)/);
    assert.match(swedish, /^---\ntitle: "Välkommen"\nslug: "valkommen"\n/);
    // Each the other's translation, by the key they share.
    const key = (text) => /\ntranslationKey: "([0-9a-f]{16})"\n/.exec(text)?.[1];
    assert.ok(key(english));
    assert.equal(key(swedish), key(english));
    assert.equal(written(result)['pages/en-GB/welcome.md'], undefined);
    assert.equal(written(result)['pages/sv-SE/valkommen.md'], undefined);
    assert.equal(result.ledger.posts[`en-GB/${ID}`].path, 'start/en-GB.page.md');
    assert.equal(result.ledger.posts[`en-GB/${ID}`].address, '/en/');
    assert.equal(result.ledger.posts[`sv-SE/${ID}`].address, '/sv/');
    assert.equal(result.ledger.chosen.startPage, ID);
  });

  test('is where a link to it leads, in the link\'s language', () => {
    assert.match(written(result)['articles/sv-SE/en-artikel.md'], /En \[länk\]\(\/sv\/\)\./);
  });

  // Translations go out together unless an editor uncouples them (ADR 0084), and a draft holds
  // back the others till then.
  test('a translation that is a draft leaves its language the site\'s own start page, and the settings page says so', () => {
    const draft = run({ ...files, [`pages/en-GB/${ID}.md`]: english({ translationsTogether: false }), [`pages/sv-SE/${ID}.md`]: swedish({ status: 'draft', translationsTogether: false }) }, site);
    assert.deepEqual(draft.refusals, []);
    assert.deepEqual(said(draft), ['the post chosen as the start page has no translation in Swedish (Sweden) that can serve, so the site shows its own start page in Swedish (Sweden); publish the translation, or choose another']);
    assert.match(written(draft)['start/en-GB.page.md'], /title: "Welcome"/);
    assert.equal(written(draft)['start/sv-SE.page.md'], undefined);
  });

  test('a translation taken to a draft after it served leaves its language the site\'s own start page, and the post\'s address before leads nowhere new', () => {
    const draft = run({ ...files, [`pages/sv-SE/${ID}.md`]: swedish({ status: 'draft' }) }, site, { ledger: result.ledger });
    assert.deepEqual(said(draft), ['the post chosen as the start page has no translation in Swedish (Sweden) that can serve, so the site shows its own start page in Swedish (Sweden); publish the translation, or choose another']);
    assert.equal(written(draft)['start/sv-SE.page.md'], undefined);
    assert.match(written(draft)['start/en-GB.page.md'], /title: "Welcome"/);
  });

  test('a translation deleted leaves its language the site\'s own start page, and the settings page says so', () => {
    const { [`pages/sv-SE/${ID}.md`]: _gone, ...rest } = files;
    const deleted = run(rest, site, { ledger: result.ledger });
    assert.deepEqual(said(deleted), ['the post chosen as the start page has no translation in Swedish (Sweden) that can serve, so the site shows its own start page in Swedish (Sweden); publish the translation, or choose another']);
    assert.equal(written(deleted)['start/sv-SE.page.md'], undefined);
  });

  test('a translation refused keeps the file it was last published with, at its language\'s prefix', () => {
    const refused = run({ ...files, [`pages/sv-SE/${ID}.md`]: sourcePost({ title: 'Välkommen', slug: 'valkommen', status: 'published' }, '# Not allowed') }, site, { ledger: result.ledger });
    assert.equal(refused.refusals.length, 1);
    assert.equal(written(refused)['start/sv-SE.page.md'], undefined);
    assert.ok(refused.keep.includes('start/sv-SE.page.md'));
    assert.equal(refused.ledger.posts[`sv-SE/${ID}`].address, '/sv/');
  });

  test('a choice none of whose translations can serve is none, and the settings page says so once', () => {
    const none = run({ ...files, [`pages/en-GB/${ID}.md`]: english({ status: 'draft' }), [`pages/sv-SE/${ID}.md`]: swedish({ status: 'draft' }) }, site);
    assert.deepEqual(said(none), ['the post chosen as the start page cannot serve, so the site shows its own start page; publish it, or choose another']);
    assert.equal(Object.keys(written(none)).some((path) => path.startsWith('start/')), false);
  });

  test('goes back to each translation\'s own address once no longer chosen, the start page\'s addresses before among its old addresses', () => {
    const { 'settings.json': _settings, ...own } = files;
    const before = run(own, site);
    assert.equal(before.ledger.posts[`sv-SE/${ID}`].address, '/sv/sidor/valkommen/');
    const chosen = run(files, site, { ledger: before.ledger });
    assert.match(written(chosen)['start/sv-SE.page.md'], /\noldAddresses: \["\/sv\/sidor\/valkommen\/"\]\n/);
    const again = run(own, site, { ledger: chosen.ledger });
    assert.equal(Object.keys(written(again)).some((path) => path.startsWith('start/')), false);
    assert.match(written(again)['pages/sv-SE/valkommen.md'], /title: "Välkommen"/);
    assert.equal(again.ledger.posts[`sv-SE/${ID}`].address, '/sv/sidor/valkommen/');
  });
});

// The site in two languages the suites share (tests/lib/two-languages.js), its page "About us",
// "Om oss" in Swedish, chosen as the start page, through the intake and built by Astro in the site
// template.
describe('the start page an Admin chooses on the site in two languages the suites share', () => {
  const shared = twoLanguages();
  const fixture = demoSource(shared, TWO_LANGUAGES_DEMO).map(({ path, content }) => ({ path, contents: content }));
  const field = (text, key) => new RegExp(`^${key}: "?([^"\\n]*)"?$`, 'm').exec(text)?.[1];
  const about = (title) => fixture.find(({ path, contents }) => path.startsWith('pages/') && field(contents, 'title') === title);
  const chosen = about(POSTS.page.en_GB.title).path.split('/').at(-1).slice(0, -'.md'.length);
  // The source with the page chosen, each file as `change` leaves it.
  const sourceWith = (change = (file) => file) => fixture.map((file) => {
    if (file.path !== 'settings.json') return change(file);
    return { path: file.path, contents: `${JSON.stringify({ ...JSON.parse(file.contents), startPage: { page: chosen } }, null, 2)}\n` };
  });
  // Its Swedish translation a draft, uncoupled from the English, which so goes out alone.
  const swedishDraft = (file) => {
    if (!file.path.startsWith('pages/') || !file.path.endsWith(`/${chosen}.md`)) return file;
    const status = file.path.startsWith('pages/sv-SE/') ? 'draft' : 'published';
    return { ...file, contents: file.contents.replace('status: "published"\n', `status: "${status}"\ntranslationsTogether: false\n`) };
  };

  // The site repository at `repository`, its content what the intake makes of `source`, built.
  async function built(repository, source) {
    cpSync(join(template, 'astro.config.mjs'), join(repository, 'astro.config.mjs'));
    cpSync(join(TWO_LANGUAGES, 'site-description.json'), join(repository, 'site-description.json'));
    cpSync(join(template, 'src'), join(repository, 'src'), { recursive: true });
    for (const file of readdirSync(join(repository, 'src'), { recursive: true })) {
      const path = join(repository, 'src', file);
      if (path.endsWith('.astro') || path.endsWith('.mjs')) writeFileSync(path, readFileSync(path, 'utf8').replaceAll('@NAME@', 'lantern'));
    }
    const modules = join(repository, 'node_modules');
    mkdirSync(join(modules, '@konzilo'), { recursive: true });
    for (const name of readdirSync(join(core, 'node_modules'))) symlinkSync(join(core, 'node_modules', name), join(modules, name));
    symlinkSync(core, join(modules, '@konzilo/core'));
    const result = intake({ files: source, site: shared, now: NOW, images: await imagesFrom(source.filter(({ path }) => path.startsWith('media/'))) });
    for (const { path, contents } of result.files) {
      const file = join(repository, 'content', path);
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, contents);
    }
    const done = nodeSync([astro, 'build'], { cwd: repository, encoding: 'utf8', env: astroEnvironment });
    assert.equal(done.status, 0, done.stderr + done.stdout);
    return result;
  }

  const page = (repository, address) => {
    try {
      return unprinted(readFileSync(join(repository, 'dist', address.slice(1), 'index.html'), 'utf8'));
    } catch {
      return null;
    }
  };
  const alternates = (html) => [...html.matchAll(/<link rel="alternate" hreflang="([^"]+)" href="([^"]+)"/g)].map(([, tag, href]) => [tag, href]).sort();
  const starts = [['en-GB', `${ORIGIN}/en/`], ['sv-SE', `${ORIGIN}/sv/`], ['x-default', `${ORIGIN}/en/`]].sort();

  // Compose's seed reads published content back as source files (ADR 0025), each language's start
  // page as the chosen post's translation there, under the ID its translations share.
  test('is read back as source files that give the same content files, the choice in the settings', () => {
    const images = namedImages();
    const first = intake({ files: sourceWith(), site: shared, now: NOW, images });
    assert.deepEqual(first.refusals, []);
    const content = first.files.filter(({ path }) => path !== '.post-ids.json' && path !== 'consent.json').map(({ path, contents }) => ({ path, content: contents }));
    assert.ok(content.some(({ path }) => path === 'start/sv-SE.page.md'));
    const again = sourceFrom(shared, content);
    assert.equal(JSON.parse(again.find(({ path }) => path === 'settings.json').content).startPage.page, chosen);
    assert.ok(again.some(({ path }) => path === `pages/sv-SE/${chosen}.md`));
    const second = intake({ files: again.map(({ path, content: contents }) => ({ path, contents })), site: shared, now: NOW, images });
    assert.deepEqual(second.refusals, []);
    const text = (result) => result.files.filter(({ path }) => path !== '.post-ids.json' && !path.startsWith('media/')).map(({ path, contents }) => [path, contents]);
    assert.deepEqual(text(second), text(first));
  });

  describe('with a translation in each language', () => {
    let repository;
    let result;

    before(async () => {
      repository = mkdtempSync(join(tmpdir(), `konzilo-start-languages-${process.pid}-`));
      result = await built(repository, sourceWith());
    });

    after(() => rmSync(repository, { recursive: true, force: true }));

    test('is published with nothing refused or warned of', () => {
      assert.deepEqual(result.refusals, []);
      assert.deepEqual(result.warnings.filter(({ setting }) => setting === 'startPage.page'), []);
    });

    test('shows each language\'s translation at its prefix, each the other\'s hreflang alternate and the English x-default', () => {
      for (const [address, title, lang] of [['/en/', POSTS.page.en_GB.title, 'en-GB'], ['/sv/', POSTS.page.sv_SE.title, 'sv-SE']]) {
        const html = page(repository, address);
        assert.match(html, new RegExp(`<html lang="${lang}"`), address);
        assert.match(html, new RegExp(`<h1 [^>]*>${title}</h1>`), address);
        assert.deepEqual(alternates(html), starts, address);
      }
      assert.equal(page(repository, POSTS.page.sv_SE.address), null);
      assert.match(page(repository, POSTS.child.sv_SE.address), /Gillet/);
    });

    test('lists each language\'s start page in the sitemap, with the other as its alternate', () => {
      const sitemap = readFileSync(join(repository, 'dist/sitemap.xml'), 'utf8');
      for (const address of ['/en/', '/sv/']) {
        const entry = new RegExp(`<url>\\s*<loc>${ORIGIN}${address}</loc>.*?</url>`, 's').exec(sitemap)?.[0];
        assert.ok(entry, address);
        assert.match(entry, /<lastmod>/, address);
        for (const [tag, href] of starts) assert.match(entry, new RegExp(`hreflang="${tag}" href="${href}"`), `${address} ${tag}`);
      }
      assert.doesNotMatch(sitemap, new RegExp(`<loc>${ORIGIN}${POSTS.page.sv_SE.address}</loc>`));
    });

    test('is found by search in each language, in its own', () => {
      const { documents } = searchDocuments({ site: declared(), content: join(repository, 'content') });
      const found = documents.filter(({ address }) => address === '/en/' || address === '/sv/').map(({ address, title, language }) => [address, title, language]);
      assert.deepEqual(found, [['/en/', POSTS.page.en_GB.title, 'en_GB'], ['/sv/', POSTS.page.sv_SE.title, 'sv_SE']]);
    });
  });

  describe('with its Swedish translation a draft', () => {
    let repository;
    let result;

    before(async () => {
      repository = mkdtempSync(join(tmpdir(), `konzilo-start-languages-draft-${process.pid}-`));
      result = await built(repository, sourceWith(swedishDraft));
    });

    after(() => rmSync(repository, { recursive: true, force: true }));

    test('is accepted, and the settings page says Swedish has the site\'s own start page', () => {
      assert.deepEqual(result.refusals, []);
      assert.deepEqual(result.warnings.filter(({ setting }) => setting === 'startPage.page').map(({ reason }) => reason), ['the post chosen as the start page has no translation in Swedish (Sweden) that can serve, so the site shows its own start page in Swedish (Sweden); publish the translation, or choose another']);
    });

    test('shows the English at /en/ and the site\'s own start page at /sv/, still each other\'s alternates', () => {
      assert.match(page(repository, '/en/'), new RegExp(`<h1 [^>]*>${POSTS.page.en_GB.title}</h1>`));
      const swedish = page(repository, '/sv/');
      assert.doesNotMatch(swedish, new RegExp(POSTS.page.sv_SE.title));
      assert.match(swedish, new RegExp(POSTS.article.sv_SE.title));
      for (const address of ['/en/', '/sv/']) assert.deepEqual(alternates(page(repository, address)), starts, address);
    });
  });
});
