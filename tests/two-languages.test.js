// The site in two languages the suites share (tests/lib/two-languages.js), as ADR 0014's *Every
// collection saves and builds* takes the demo content in one: its content as source files, as an
// editor's saves in two languages leave them, one file in each language's folder under one ID; through
// the intake, which gives back every file, each language's with the translation key it shares; and
// built by Astro in the site template, each page under its language's prefix with the other as its
// `hreflang` alternate and in the sitemap. acceptance/languages.test.js saves in Sveltia through
// Forgejo and builds in Compose.

import assert from 'node:assert/strict';
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { JSDOM } from 'jsdom';

import { consentInput } from '../src/astro/consent.js';
import { authorsOf } from '../src/astro/helpers.js';
import { catalogueFor, text } from '../src/catalogues.js';
import { consentMarkup, cookieDeclarationMarkup } from '../src/consent/markup.js';
import { demoSource, sourceFrom } from '../src/demo-source.js';
import { imagesFrom } from '../src/intake/images.js';
import { intake } from '../src/intake/index.js';
import { astroEnvironment, nodeSync, ORIGIN } from './lib/astro.js';
import { unprinted } from './lib/html.js';
import { namedImages, NOW } from './lib/intake.js';
import { FEEDS, FORM, MOVED_FEED, NOT_FOUND, POSTS, PUBLISHER, SEARCH, TERMS, TITLE, translated, TWO_LANGUAGES_DEMO, twoLanguages } from './lib/two-languages.js';

const core = fileURLToPath(new URL('../', import.meta.url));
const template = join(core, 'site-template/files');
const astro = join(core, 'node_modules/astro/bin/astro.mjs');
const LEDGER = '.post-ids.json';

const walk = (folder) => readdirSync(folder).flatMap((name) => {
  const path = join(folder, name);
  return statSync(path).isDirectory() ? walk(path) : [path];
});
const published = new Map(walk(TWO_LANGUAGES_DEMO).map((path) => [relative(TWO_LANGUAGES_DEMO, path), readFileSync(path)]));
const site = twoLanguages();
const source = demoSource(site, TWO_LANGUAGES_DEMO).map(({ path, content }) => ({ path, contents: content }));
const sourceText = (path) => source.find((file) => file.path === path)?.contents;
const field = (text, key) => new RegExp(`^${key}: "?([^"\\n]*)"?$`, 'm').exec(text)?.[1];
// The source file of a post, by its title, in its collection's folder for its language.
const sourceOf = (title) => source.find(({ path, contents }) => path.endsWith('.md') && field(contents, 'title') === title);

const throughIntake = async (files = source) => intake({
  files,
  site,
  // The day the fixture's consent revision says it was written.
  now: NOW,
  images: await imagesFrom(source.filter(({ path }) => path.startsWith('media/'))),
});

describe('the site in two languages the suites share', () => {
  test('is seeded as an editor\'s saves leave it: each post\'s translations in their languages\' folders under one ID, a post without one under its own', () => {
    for (const [type, { en_GB: english, sv_SE: swedish }] of translated()) {
      const one = sourceOf(english.title);
      const other = sourceOf(swedish.title);
      const [, collection, id] = /^([a-z]+)\/en-GB\/([0-9a-f]{12})\.md$/.exec(one?.path ?? '') ?? [];
      assert.ok(id, `${type}: ${one?.path}`);
      assert.equal(other?.path, `${collection}/sv-SE/${id}.md`, type);
    }
    const alone = sourceOf(POSTS.alone.en_GB.title);
    assert.match(alone.path, /^articles\/en-GB\/[0-9a-f]{12}\.md$/);
    assert.equal(source.filter(({ path }) => path.endsWith(alone.path.slice('articles/en-GB/'.length))).length, 1, 'and no file in another language shares its ID');
  });

  test('is seeded with a child page\'s parent as its parent\'s ID, which both languages share', () => {
    const parent = sourceOf(POSTS.page.en_GB.title).path.split('/').at(-1).slice(0, -'.md'.length);
    for (const { title } of Object.values(POSTS.child)) assert.equal(field(sourceOf(title).contents, 'parent'), parent, title);
  });

  test('is seeded with each term in each language\'s folder under one ID, by its name there', () => {
    const categories = source.filter(({ path }) => path.startsWith('categories/'));
    assert.deepEqual(categories.map(({ path }) => path.replace(/[0-9a-f]{12}/, 'ID')), ['categories/en-GB/ID.json', 'categories/sv-SE/ID.json']);
    assert.equal(categories[0].path.split('/').at(-1), categories[1].path.split('/').at(-1));
    assert.deepEqual(categories.map(({ contents }) => JSON.parse(contents).name), ['Harbours', 'Hamnar']);
  });

  test('is seeded with each term\'s files under one ID, which a post names it by, whatever its slug in each language', () => {
    const topics = source.filter(({ path }) => path.startsWith('topics/'));
    const lamps = Object.values(TERMS.topic).map(({ name }) => topics.find(({ contents }) => JSON.parse(contents).name === name));
    assert.equal(lamps[0].path.split('/').at(-1), lamps[1].path.split('/').at(-1));
    assert.deepEqual(lamps.map(({ contents }) => JSON.parse(contents).slug), ['lamps', 'lyktor']);
    const id = lamps[0].path.split('/').at(-1).slice(0, -'.json'.length);
    assert.match(sourceOf(POSTS.article.sv_SE.title).contents, new RegExp(`\ntopics: \\["${id}"\\]\n`));
  });

  test('is seeded with the page for addresses not found in each language\'s folder under one ID, which the settings choose, each with its links by ID', () => {
    const files = Object.values(NOT_FOUND).map(({ title }) => sourceOf(title));
    const [, id] = /^pages\/en-GB\/([0-9a-f]{12})\.md$/.exec(files[0]?.path ?? '') ?? [];
    assert.ok(id, files[0]?.path);
    assert.equal(files[1]?.path, `pages/sv-SE/${id}.md`);
    assert.equal(source.some(({ path }) => /^pages\/[0-9a-f]{12}\.md$/.test(path)), false, 'and none outside a language\'s folder');
    assert.deepEqual(JSON.parse(sourceText('settings.json')).notFound, { page: id });
    const about = sourceOf(POSTS.page.en_GB.title).path.split('/').at(-1).slice(0, -'.md'.length);
    for (const { contents } of files) {
      assert.equal(field(contents, 'status'), 'published');
      assert.match(contents, new RegExp(`\\]\\(konzilo:${about}\\)`));
    }
  });

  test('is seeded with its title and each translated setting by locale in its one settings file, the core\'s too', () => {
    const settings = JSON.parse(sourceText('settings.json'));
    assert.deepEqual(settings.title, TITLE);
    assert.deepEqual(settings.footerText, { en_GB: 'The lamps are lit at dusk, every day of the year.', sv_SE: 'Lyktorna tänds i skymningen, varje dag året om.' });
    const { en_GB: english, sv_SE: swedish } = PUBLISHER;
    assert.deepEqual(settings.search.publisher, {
      name: english.name,
      tradeRegister: { en_GB: english.tradeRegister, sv_SE: swedish.tradeRegister },
      supervisoryAuthority: { en_GB: english.supervisoryAuthority },
      street: english.street,
      postalCode: english.postalCode,
      locality: { en_GB: english.locality, sv_SE: swedish.locality },
      country: 'SE',
    }, 'and the publisher\'s details written in each language by locale, the others once');
    assert.equal(source.some(({ path }) => path.startsWith('settings/')), false);
  });

  test('is seeded with a term\'s image by its place in the media folder, as the editor writes it, each language\'s file with its own alt text', () => {
    const authors = source.filter(({ path }) => path.startsWith('authors/')).map(({ contents }) => JSON.parse(contents));
    assert.deepEqual(authors.map(({ image }) => image.src), ['/media/lamps-on-the-quay-737b017c8a.webp', '/media/lamps-on-the-quay-737b017c8a.webp']);
    assert.deepEqual(authors.map(({ image }) => image.alt), [TERMS.author.en_GB.alt, TERMS.author.sv_SE.alt]);
  });

  test('goes through the intake and gives back every file, byte for byte where the format decides the bytes, each translation with the key it shares', async () => {
    const result = await throughIntake();
    assert.deepEqual(result.refusals, []);
    assert.deepEqual(result.warnings, []);
    const got = new Map(result.files.map(({ path, contents }) => [path, Buffer.from(contents)]));
    got.delete(LEDGER);
    assert.deepEqual([...got.keys()].sort(), [...published.keys()].sort());
    // A raster is re-encoded from its original, which demo content holds as its master.
    for (const [path, bytes] of published) if (!path.endsWith('.webp')) assert.equal(got.get(path).toString(), bytes.toString(), path);
    for (const [type, languages] of translated()) {
      const keys = Object.values(languages).map(({ file }) => field(got.get(file).toString(), 'translationKey'));
      assert.match(keys[0], /^[0-9a-f]{16}$/, type);
      assert.equal(keys[1], keys[0], type);
    }
    assert.equal(field(got.get(POSTS.alone.en_GB.file).toString(), 'translationKey'), undefined);
  });

  // An article's byline is told its authors by authorsOf(), each the term's file its post names,
  // the one in the post's language.
  test('gives each translation of the article its author\'s biography and portrait\'s alt text in its own language', async () => {
    const result = await throughIntake();
    const got = new Map(result.files.map(({ path, contents }) => [path, contents.toString()]));
    const getEntries = async (references) => references.map(({ collection, id }) => ({ id, collection, data: JSON.parse(got.get(`${collection}/${id}.json`)) }));
    for (const [locale, { file }] of Object.entries(POSTS.article)) {
      const named = JSON.parse(/^authors: (.*)$/m.exec(got.get(file))[1]);
      const [author] = await authorsOf({ id: file, collection: 'articles', data: { authors: named.map((id) => ({ collection: 'authors', id })) } }, { site, getEntries });
      assert.equal(author.entry.data.description, TERMS.author[locale].description, locale);
      assert.equal(author.entry.data.image.alt, TERMS.author[locale].alt, locale);
    }
  });

  test('is a fixed point: what the intake writes, as source files again, gives the same', () => {
    const images = namedImages();
    const first = intake({ files: source, site, now: NOW, images });
    const again = sourceFrom(site, first.files.filter(({ path }) => path !== LEDGER && path !== 'consent.json').map(({ path, contents }) => ({ path, content: contents })));
    const second = intake({ files: again.map(({ path, content }) => ({ path, contents: content })), site, now: NOW, images });
    assert.deepEqual(second.refusals, []);
    const text = (result) => result.files.filter(({ path }) => path !== LEDGER && !path.startsWith('media/')).map(({ path, contents }) => [path, contents]);
    assert.deepEqual(text(second), text(first));
  });

  // A slug is each translation's own, unique within its language (ADR 0042).
  describe('with a translation\'s slug changed in one language', () => {
    const swedish = sourceOf(POSTS.article.sv_SE.title);
    const english = sourceOf(POSTS.article.en_GB.title);
    const withSlug = (slug, more = []) => [...source.map((file) => (file === swedish ? { ...file, contents: file.contents.replace(/^slug: .*$/m, `slug: "${slug}"`) } : file)), ...more];
    const run = (files, ledger = null) => intake({ files, site, now: NOW, images: namedImages(), ledger });
    const written = (result) => Object.fromEntries(result.files.map(({ path, contents }) => [path, String(contents)]));

    test('leaves an old address in that language alone, and the other language as it was', () => {
      const first = run(source);
      const second = run(withSlug('kajens-lyktor'), first.ledger);
      assert.deepEqual(second.refusals, []);
      const files = written(second);
      assert.equal(files[POSTS.article.sv_SE.file], undefined);
      assert.match(files['articles/sv-SE/kajens-lyktor.md'], new RegExp(`\\noldAddresses: \\["${POSTS.article.sv_SE.address}"\\]\\n`));
      assert.equal(files[POSTS.article.en_GB.file], written(first)[POSTS.article.en_GB.file]);
    });

    test('may share its slug with a translation in another language, though not with another post in its own', () => {
      const shared = run(withSlug('lamps-on-the-quay'));
      assert.deepEqual(shared.refusals, []);
      assert.match(written(shared)['articles/sv-SE/lamps-on-the-quay.md'], /^title: "Lyktorna på kajen"$/m);
      const other = { path: swedish.path.replace(/[0-9a-f]{12}(?=\.md$)/, 'abcdefabcdef'), contents: english.contents.replace(/^translationKey: .*\n/m, '').replace(/^title: .*$/m, 'title: "Andra lyktor"') };
      // The post taken first keeps the address.
      const clash = run(withSlug('lamps-on-the-quay', [other]), run(source).ledger);
      assert.deepEqual(clash.refusals.map((refusal) => [refusal.post?.id, refusal.field?.name, refusal.name]), [['abcdefabcdef', 'slug', 'refusal.address-held']]);
    });
  });

  // The core's own services are described in each page's language, from its catalogue (ADR 0066);
  // a site's own keep what the site gives.
  describe('with a YouTube video in the Swedish article and a service the site declares', () => {
    const swedish = sourceOf(POSTS.article.sv_SE.title);
    const pixel = { id: 'pixel', name: 'Pixel', category: 'marketing', provider: { name: 'Pixel AB', country: 'SE', privacyPolicy: 'https://pixel.example.com/privacy' }, purpose: 'Counts the visits of an advertisement.', storage: [], hosts: { images: ['https://pixel.example.com'] }, transfers: [] };
    const files = [
      ...source.map((file) => (file === swedish ? { ...file, contents: `${file.contents}\nhttps://www.youtube.com/watch?v=Kz3pQ8vXw1A\n` } : file)),
      { path: 'services.json', contents: JSON.stringify({ services: [pixel] }) },
    ];
    const result = intake({ files, site, now: NOW, images: namedImages() });
    const written = (path) => JSON.parse(String(result.files.find((file) => file.path === path).contents));
    const say = (element) => element?.textContent.replace(/\s+/g, ' ').trim();
    // Each service's name, purpose and why it is necessary, as the banner's dialog and the cookie
    // declaration of a page in `tag` show them.
    const shown = (tag) => {
      const input = consentInput(written('consent.json'), written(`settings/${tag}.json`), { languageTag: tag });
      const dialog = new JSDOM(consentMarkup(input)).window.document;
      const declaration = new JSDOM(cookieDeclarationMarkup(input)).window.document;
      const facts = (list) => Object.fromEntries([...list.querySelectorAll('dt')].map((term) => [say(term), say(term.nextElementSibling)]));
      return {
        dialog: Object.fromEntries([...dialog.querySelectorAll('.konzilo-consent-service')].map((service) => {
          const { [text(catalogueFor(tag), 'site.consent.purpose')]: purpose, [text(catalogueFor(tag), 'site.consent.necessity')]: necessity } = facts(service.querySelector('dl'));
          return [say(service.querySelector('.konzilo-consent-service-name')), { purpose, necessity }];
        })),
        declaration: Object.fromEntries([...declaration.querySelectorAll('.konzilo-declaration-service')].map((service) => {
          const { [text(catalogueFor(tag), 'site.consent.declaration.purpose')]: purpose, [text(catalogueFor(tag), 'site.consent.declaration.necessity')]: necessity } = facts(service.querySelector('dl'));
          return [say(service.querySelector('[id$="-name"]')), { purpose, necessity }];
        })),
      };
    };

    test('describes the core\'s services on a Swedish page in Swedish, and the site\'s own in its words', () => {
      assert.deepEqual(result.refusals, []);
      const expected = {
        Samtycke: {
          purpose: 'Kommer ihåg vilka kategorier och tjänster du har tillåtit, och när, så att webbplatsen respekterar ditt val.',
          necessity: 'Utan den kunde webbplatsen inte hålla sig till ditt val, och skulle fråga dig på varje sida.',
        },
        YouTube: { purpose: 'Spelar upp videor från YouTube på sidan.', necessity: undefined },
        Pixel: { purpose: 'Counts the visits of an advertisement.', necessity: undefined },
      };
      const { dialog, declaration } = shown('sv-SE');
      assert.deepEqual(dialog, expected);
      assert.deepEqual(declaration, expected);
    });

    test('describes them on an English page in English, as the registry holds them', () => {
      const expected = {
        Consent: {
          purpose: 'Remembers which categories and services you allowed, and when, so that the site respects your choice.',
          necessity: 'Without it the site could not keep to your choice, and would ask you on every page.',
        },
        YouTube: { purpose: 'Plays videos from YouTube in the page.', necessity: undefined },
        Pixel: { purpose: 'Counts the visits of an advertisement.', necessity: undefined },
      };
      const { dialog, declaration } = shown('en-GB');
      assert.deepEqual(dialog, expected);
      assert.deepEqual(declaration, expected);
    });
  });

  describe('built by Astro in the site template', () => {
    let repository;
    let page;

    before(async () => {
      repository = mkdtempSync(join(tmpdir(), 'konzilo-two-languages-'));
      cpSync(join(template, 'astro.config.mjs'), join(repository, 'astro.config.mjs'));
      cpSync(join(TWO_LANGUAGES_DEMO, '..', 'site-description.json'), join(repository, 'site-description.json'));
      cpSync(join(template, 'src'), join(repository, 'src'), { recursive: true });
      for (const file of readdirSync(join(repository, 'src'), { recursive: true })) {
        const path = join(repository, 'src', file);
        if (path.endsWith('.astro') || path.endsWith('.mjs')) writeFileSync(path, readFileSync(path, 'utf8').replaceAll('@NAME@', 'lantern'));
      }
      // A term's page links the search page its list gives, as a presentation that filters would.
      const termPage = join(repository, 'src/components/TermPage.astro');
      writeFileSync(termPage, readFileSync(termPage, 'utf8').replace('<h1>{term.data.name}</h1>', '<h1>{term.data.name}</h1>\n    <a class="list-search" href={Astro.props.list.search}>Search</a>'));
      const modules = join(repository, 'node_modules');
      mkdirSync(join(modules, '@konzilo'), { recursive: true });
      for (const name of readdirSync(join(core, 'node_modules'))) symlinkSync(join(core, 'node_modules', name), join(modules, name));
      symlinkSync(core, join(modules, '@konzilo/core'));
      // A YouTube video in the Swedish article, for which the banner asks consent.
      const swedish = sourceOf(POSTS.article.sv_SE.title);
      const result = await throughIntake(source.map((file) => (file === swedish ? { ...file, contents: `${file.contents}\nhttps://www.youtube.com/watch?v=Kz3pQ8vXw1A\n` } : file)));
      assert.deepEqual(result.refusals, []);
      for (const { path, contents } of result.files) {
        const file = join(repository, 'content', path);
        mkdirSync(dirname(file), { recursive: true });
        writeFileSync(file, contents);
      }
      const built = nodeSync([astro, 'build'], { cwd: repository, encoding: 'utf8', env: astroEnvironment });
      assert.equal(built.status, 0, built.stderr + built.stdout);
      page = (path) => {
        try {
          return unprinted(readFileSync(join(repository, 'dist', path), 'utf8'));
        } catch {
          return null;
        }
      };
    });

    after(() => rmSync(repository, { recursive: true, force: true }));

    const alternates = (html) => [...html.matchAll(/<link rel="alternate" hreflang="([^"]+)" href="([^"]+)"/g)].map(([, tag, href]) => [tag, href]).sort();
    const at = (address) => page(`${address.slice(1)}index.html`);

    test('builds every post under its language\'s prefix, in its language, with each translation as its hreflang alternate and the English as x-default', () => {
      for (const [type, { en_GB: english, sv_SE: swedish }] of translated()) {
        const pair = [['en-GB', `${ORIGIN}${english.address}`], ['sv-SE', `${ORIGIN}${swedish.address}`], ['x-default', `${ORIGIN}${english.address}`]];
        for (const [one, lang] of [[english, 'en-GB'], [swedish, 'sv-SE']]) {
          const html = at(one.address);
          assert.ok(html, `${type}: ${one.address}`);
          assert.match(html, new RegExp(`<html lang="${lang}"`), one.address);
          assert.match(html, new RegExp(one.title), one.address);
          assert.deepEqual(alternates(html), pair.sort(), one.address);
        }
      }
    });

    test('builds a post without a translation in its language alone, with no alternates', () => {
      const html = at(POSTS.alone.en_GB.address);
      assert.match(html, /The winter ferry/);
      assert.deepEqual(alternates(html), []);
      assert.equal(page('sv/artiklar/the-winter-ferry/index.html'), null);
    });

    test('shows each language\'s title and menu in its own pages', () => {
      assert.match(at(POSTS.page.en_GB.address), new RegExp(TITLE.en_GB));
      assert.match(at(POSTS.page.sv_SE.address), new RegExp(TITLE.sv_SE));
      assert.match(at(POSTS.child.sv_SE.address), /href="\/sv\/sidor\/om-oss\/"/);
    });

    // The publisher's place, register and supervisory authority are each language's own, in the
    // footer and in the structured data's postal address, and one missing in a language is absent
    // there (ADR 0052); its country is one code, named in each page's language in the footer and
    // written as the code in the structured data.
    test('shows the publisher\'s place, register and supervisory authority in each language\'s footer and structured data, and none where the language has none, and its country by name in the footer and by its code in the structured data', () => {
      const footer = (html) => /<address class="publisher">([\s\S]*?)<\/address>/.exec(html)?.[1] ?? '';
      const address = (html) => JSON.parse(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/.exec(html)[1])['@graph'].find((node) => node['@id']?.endsWith('#publisher')).address;
      const english = at(POSTS.page.en_GB.address);
      const swedish = at(POSTS.page.sv_SE.address);
      assert.match(footer(english), /<p>Kajen 1, 411 04 Gothenburg, Sweden<\/p>/);
      assert.match(footer(english), /<p>Registered in the Swedish Companies Registration Office’s trade register<\/p>/);
      assert.match(footer(english), /<p>Supervisory authority The Harbour Authority of Gothenburg<\/p>/);
      assert.match(footer(swedish), /<p>Kajen 1, 411 04 Göteborg, Sverige<\/p>/);
      assert.match(footer(swedish), /<p>Registrerad i Bolagsverkets handelsregister<\/p>/);
      assert.doesNotMatch(footer(swedish), /Tillsynsmyndighet|Harbour Authority/, 'no other language\'s supervisory authority');
      assert.deepEqual(address(english), { '@type': 'PostalAddress', streetAddress: 'Kajen 1', postalCode: '411 04', addressLocality: 'Gothenburg', addressCountry: 'SE' });
      assert.deepEqual(address(swedish), { '@type': 'PostalAddress', streetAddress: 'Kajen 1', postalCode: '411 04', addressLocality: 'Göteborg', addressCountry: 'SE' });
    });

    test('draws the contact form on each language\'s page in that language: its name, its fields\' labels, help texts and options, and a label\'s link to a page in that language', () => {
      for (const locale of ['en_GB', 'sv_SE']) {
        const html = at(POSTS.page[locale].address);
        const form = /<form [^>]*aria-label="([^"]*)"[^>]*>([\s\S]*?)<\/form>/.exec(html);
        assert.ok(form, locale);
        const [, name, inside] = form;
        const words = (pattern) => [...inside.matchAll(pattern)].map(([, one]) => one.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim());
        const expected = FORM[locale];
        assert.equal(name, expected.label, locale);
        for (const label of expected.fields) assert.ok(words(/<(?:label|legend)[^>]*>([\s\S]*?)<\/(?:label|legend)>/g).some((one) => one.startsWith(label)), `${locale}: ${label}`);
        assert.deepEqual(words(/<p class="konzilo-form-help"[^>]*>([\s\S]*?)<\/p>/g), [expected.help], locale);
        assert.deepEqual([...inside.matchAll(/<input type="radio"[^>]*value="([^"]*)"/g)].map(([, one]) => one), expected.options, locale);
        assert.deepEqual([...inside.matchAll(/<a href="([^"]*)"/g)].map(([, one]) => one), [expected.link], locale);
      }
    });

    test('answers each translation\'s other address with its own page: a redirect to it, or the page shown there', () => {
      const { en_GB: english, sv_SE: swedish } = POSTS.article;
      const rules = readFileSync(join(repository, 'dist/_redirects'), 'utf8');
      assert.match(rules, new RegExp(`^${english.other.address} ${english.address} ${english.other.answer}$`, 'm'));
      assert.doesNotMatch(rules, new RegExp(`^${swedish.other.address} `, 'm'), 'a page shown there is no rule');
      const shown = at(swedish.other.address);
      assert.match(shown, /<html lang="sv-SE"/);
      assert.match(shown, new RegExp(swedish.title));
      assert.match(shown, new RegExp(`<link rel="canonical" href="${ORIGIN}${swedish.address}"`));
    });

    test('builds a term\'s page in each language a post holds it in, at its slug there, with its posts in that language and each page as the other\'s alternate', () => {
      for (const [taxonomy, { en_GB: english, sv_SE: swedish }] of Object.entries(TERMS).filter(([, one]) => Object.keys(one).length === 2)) {
        const pair = [['en-GB', `${ORIGIN}${english.address}`], ['sv-SE', `${ORIGIN}${swedish.address}`], ['x-default', `${ORIGIN}${english.address}`]];
        for (const [one, lang, other] of [[english, 'en-GB', swedish], [swedish, 'sv-SE', english]]) {
          const html = at(one.address);
          assert.ok(html, `${taxonomy}: ${one.address}`);
          assert.match(html, new RegExp(`<html lang="${lang}"`), one.address);
          assert.match(html, new RegExp(`<h1>${one.name}</h1>`), one.address);
          assert.deepEqual(alternates(html), pair.sort(), one.address);
          assert.match(html, new RegExp(`<a href="${other.address}" hreflang="${lang === 'en-GB' ? 'sv-SE' : 'en-GB'}"`), `${one.address}: the language switcher`);
        }
      }
      assert.match(at(TERMS.category.sv_SE.address), new RegExp(POSTS.article.sv_SE.title));
      assert.doesNotMatch(at(TERMS.category.sv_SE.address), new RegExp(POSTS.alone.en_GB.title));
      assert.match(at(TERMS.category.en_GB.address), new RegExp(POSTS.alone.en_GB.title));
    });

    test('shows each language\'s description and alt text on a term\'s page there, and none where the term has no description in its language', () => {
      for (const [taxonomy, languages] of Object.entries(TERMS)) {
        for (const [locale, one] of Object.entries(languages)) {
          const html = at(one.address);
          if (one.description) assert.match(html, new RegExp(`<p class="term-description">${one.description}</p>`), `${taxonomy}: ${one.address}`);
          else assert.doesNotMatch(html, /class="term-description"/, `${taxonomy}: ${one.address}`);
          if (one.alt) assert.match(html, new RegExp(`<meta property="og:image:alt" content="${one.alt}"`), `${taxonomy}: ${one.address}`);
          for (const [other, them] of Object.entries(languages)) {
            if (other !== locale && them.description) assert.doesNotMatch(html, new RegExp(them.description), `${taxonomy}: ${one.address} shows no other language's`);
          }
        }
      }
    });

    test('builds no page for a term in a language no post holds it in, and gives its page in the other no alternate', () => {
      const html = at(TERMS.alone.en_GB.address);
      assert.match(html, /<h1>Ferries<\/h1>/);
      assert.deepEqual(alternates(html), []);
      assert.doesNotMatch(html, /class="language-switcher"/);
      for (const slug of ['ferries', 'farjor']) assert.equal(page(`sv/topic/${slug}/index.html`), null);
    });

    // The canvas in each language holds two lists of articles, each naming the topic by its slug in
    // the canvas's language: the first includes it, the second excludes it and shows what the first
    // showed all the same.
    test('lists, in a list naming a term, the posts that hold it in the list\'s language, and leaves them out of one excluding it', () => {
      const lists = (html) => [...html.matchAll(/<ul class="post-list">(.*?)<\/ul>|<p class="post-list-empty">(.*?)<\/p>/gs)]
        .map(([, items, empty]) => (items === undefined ? empty : [...items.matchAll(/<a href="([^"]+)">([^<]+)<\/a>/g)].map(([, href, title]) => [title, href])));
      const article = (one) => [one.title, one.address];
      assert.deepEqual(lists(at(POSTS.canvas.en_GB.address)), [[article(POSTS.article.en_GB)], [article(POSTS.alone.en_GB)]]);
      assert.deepEqual(lists(at(POSTS.canvas.sv_SE.address)), [[article(POSTS.article.sv_SE)], 'Inget att visa ännu.']);
    });

    test('leads a link and the meta line to a term to its page in the post\'s language', () => {
      assert.match(at(POSTS.article.sv_SE.address), new RegExp(`<a href="${TERMS.category.sv_SE.address}">hamnarna</a>`));
      assert.match(at(POSTS.article.en_GB.address), new RegExp(`<a href="${TERMS.category.en_GB.address}">the harbours</a>`));
      assert.match(at(POSTS.article.sv_SE.address), new RegExp(`href="${TERMS.author.sv_SE.address}"`));
    });

    test('lists each term\'s page in the sitemap with its page in the other language as its alternate', () => {
      const sitemap = readFileSync(join(repository, 'dist/sitemap.xml'), 'utf8');
      for (const [taxonomy, { en_GB: english, sv_SE: swedish }] of Object.entries(TERMS).filter(([, one]) => Object.keys(one).length === 2)) {
        for (const one of [english, swedish]) {
          const entry = new RegExp(`<url>\\s*<loc>${ORIGIN}${one.address}</loc>.*?</url>`, 's').exec(sitemap)?.[0];
          assert.ok(entry, `${taxonomy}: ${one.address}`);
          for (const [tag, other] of [['en-GB', english], ['sv-SE', swedish]]) assert.match(entry, new RegExp(`hreflang="${tag}" href="${ORIGIN}${other.address}"`), `${one.address} ${tag}`);
        }
      }
      assert.match(sitemap, new RegExp(`<loc>${ORIGIN}${TERMS.alone.en_GB.address}</loc>`));
      assert.doesNotMatch(sitemap, /\/sv\/topic\/(ferries|farjor)\//);
    });

    test('lists each page in the sitemap with its translation as its alternate', () => {
      const sitemap = readFileSync(join(repository, 'dist/sitemap.xml'), 'utf8');
      for (const [type, { en_GB: english, sv_SE: swedish }] of translated()) {
        for (const one of [english, swedish]) {
          const entry = new RegExp(`<url>\\s*<loc>${ORIGIN}${one.address}</loc>.*?</url>`, 's').exec(sitemap)?.[0];
          assert.ok(entry, `${type}: ${one.address}`);
          for (const [tag, other] of [['en-GB', english], ['sv-SE', swedish]]) assert.match(entry, new RegExp(`hreflang="${tag}" href="${ORIGIN}${other.address}"`), `${one.address} ${tag}`);
        }
      }
      assert.match(sitemap, new RegExp(`<loc>${ORIGIN}${POSTS.alone.en_GB.address}</loc>`));
    });

    // The search page's and a feed's address may be given in each language, as a type's may.
    const switcher = (html) => [...(/<nav class="language-switcher"[^>]*>(.*?)<\/nav>/s.exec(html)?.[1] ?? '').matchAll(/<li[^>]*>(.*?)<\/li>/gs)].map(([, item]) => item.replace(/ data-astro-[^=]+="[^"]*"/g, '').trim());
    const redirects = () => readFileSync(join(repository, 'dist/_redirects'), 'utf8').split('\n');
    const rss = (address) => page(`${address.slice(1)}index.rss`);
    const feedLinks = (html) => [...html.matchAll(/<link rel="alternate" type="application\/rss\+xml" href="([^"]*)"/g)].map(([, href]) => href);

    test('builds each language\'s search page at its own words after its prefix, and switches between them', () => {
      assert.match(at(SEARCH.en_GB), /<html lang="en-GB"/);
      assert.match(at(SEARCH.sv_SE), /<html lang="sv-SE"/);
      assert.equal(page('sv/search/index.html'), null);
      assert.match(at(SEARCH.sv_SE), /<form role="search" method="get" action="\/sv\/sok\/">/);
      assert.match(at(POSTS.article.sv_SE.address), /<form class="konzilo-search-box" role="search" method="get" action="\/sv\/sok\/">/);
      assert.deepEqual(switcher(at(SEARCH.en_GB)), [
        '<span aria-current="page" lang="en-GB">English</span>',
        `<a href="${SEARCH.sv_SE}" hreflang="sv-SE" lang="sv-SE">Svenska</a>`,
      ]);
    });

    test('leads the main language\'s search page\'s address without a prefix to it, and nothing from another language\'s', () => {
      assert.ok(redirects().includes(`/search/ ${SEARCH.en_GB} 301`), redirects().join('\n'));
      assert.equal(redirects().some((line) => line.startsWith('/sok/ ')), false);
      assert.equal(page('sok/index.html'), null);
    });

    test('builds each language\'s feeds at its own words after its prefix, a term\'s beside its page, and links them in that language\'s pages', () => {
      for (const [owner, addresses] of Object.entries(FEEDS)) {
        for (const [locale, address] of Object.entries(addresses)) {
          assert.match(rss(address) ?? '', new RegExp(`<atom:link href="${ORIGIN}${address}"`), `${owner} ${locale}`);
        }
      }
      assert.equal(rss('/sv/category/hamnar/feed/'), null);
      assert.ok(FEEDS.category.sv_SE.startsWith(TERMS.category.sv_SE.address));
      assert.deepEqual(feedLinks(at(POSTS.article.sv_SE.address)), [`${ORIGIN}${FEEDS.article.sv_SE}`]);
      assert.deepEqual(feedLinks(at(POSTS.article.en_GB.address)), [`${ORIGIN}${FEEDS.article.en_GB}`]);
      assert.deepEqual(feedLinks(at(TERMS.category.sv_SE.address)), [`${ORIGIN}${FEEDS.category.sv_SE}`, `${ORIGIN}${FEEDS.article.sv_SE}`]);
    });

    test('leads the main language\'s feeds\' addresses without a prefix to them, and nothing from another language\'s', () => {
      assert.ok(redirects().includes(`/feed/ ${FEEDS.article.en_GB} 301`), redirects().join('\n'));
      assert.ok(redirects().includes(`/category/harbours/feed/ ${FEEDS.category.en_GB} 301`), redirects().join('\n'));
      assert.equal(redirects().some((line) => line.startsWith('/flode/ ') || line.startsWith('/kategori/')), false);
    });

    test('answers the site\'s own rule from a feed\'s old address under a language\'s prefix, now free, to its new one', () => {
      assert.ok(redirects().includes(`${MOVED_FEED.from} ${MOVED_FEED.to} 301`), redirects().join('\n'));
    });

    // The core's own services are named in each page's language (ADR 0066), through the consent
    // collection's schema the banner reads.
    test('names the core\'s services in the banner of each language\'s pages in that language', () => {
      const names = (html) => [...html.matchAll(/<[^>]*class="konzilo-consent-service-name"[^>]*>([^<]*)</g)].map(([, name]) => name.trim());
      assert.deepEqual(names(at(POSTS.page.sv_SE.address)), ['Samtycke', 'YouTube']);
      assert.deepEqual(names(at(POSTS.page.en_GB.address)), ['Consent', 'YouTube']);
      assert.match(at(POSTS.page.sv_SE.address), /Spelar upp videor från YouTube på sidan\./);
      assert.match(at(POSTS.page.en_GB.address), /Plays videos from YouTube in the page\./);
    });

    test('holds, for the Privacy texts page, the facts of the core\'s services the registry names as texts of the catalogues', () => {
      const held = JSON.parse(page('_consent.json'));
      assert.deepEqual(held.registry.serviceTexts.consent.name, { text: 'site.service.consent.name' });
    });

    test('gives a term\'s list the search page in the term\'s language', () => {
      assert.match(at(TERMS.category.sv_SE.address), new RegExp(`<a class="list-search" href="${SEARCH.sv_SE}"`));
      assert.match(at(TERMS.category.en_GB.address), new RegExp(`<a class="list-search" href="${SEARCH.en_GB}"`));
    });
  });
});
