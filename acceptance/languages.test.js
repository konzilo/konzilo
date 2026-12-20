// A site in two languages in Compose, the suites' own in British English and Swedish
// (tests/lib/two-languages.js), as its own demo content (ADR 0025): the seed takes it into Forgejo,
// and the first build publishes it in both languages. In Chromium, an editor then saves a new entry of
// every collection in both languages through Forgejo, and each language's source file is
// `<collection>/<tag>/<ID>.md`, or `.json` for a term, under one ID; the intake writes each language's
// content file with the translation key they share, each at its own slug, made from its own title,
// and the build each page under its language's prefix at that slug, with the other as its
// `hreflang` alternate, the English as `x-default`, and both in the sitemap (ADR 0042); a term has
// a slug of its own in each language, and its page there at it. Each translation's status is its
// own: an uncoupled post saved with its Swedish a draft has its English page live and its Swedish
// absent. A field of the site's own is written per language or held the same in each: the site is
// given some on its report and its article, and one held the same in each is written in the English
// pane, read-only in the Swedish, and saved into both files. A term's description and its image's
// alt text are each language's own, read on the author's pages, and its image is
// chosen in the English pane, its alt text written in each. The publisher's place, register and
// supervisory authority are written in each language on the settings page, one given once read as
// each language's and saved so, and each language's footer shows its own, and its country, chosen
// once, by its own name in each. A document whose title is one text is listed by it, and its form
// shows it in each language's field. tests/two-languages.test.js holds the same content to the
// intake and Astro.

import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';

import { readCsv } from '../tests/lib/csv.js';
import { pdfOf } from '../tests/lib/pdf.js';
import { declared, FORM, POSTS, PUBLISHER, TERMS, TITLE, translated, writeTwoLanguages } from '../tests/lib/two-languages.js';
import { ENGINES, openNew } from './lib/editor.js';
import { saveSeen } from './lib/saved.js';
import { makeSite, openEditor, runUnder, signIn } from './lib/site.js';

// Free of the product's ceilings, which are not what this file proves (ADR 0014).
runUnder('free');

// What an editor writes in each language, by collection: a category, and a post of every type, the
// article in that category.
const NEW = Object.freeze({
  categories: { en_GB: 'Ferries', sv_SE: 'Färjor' },
  articles: { en_GB: 'Lamps in the snow', sv_SE: 'Lyktor i snön' },
  pages: { en_GB: 'Opening hours', sv_SE: 'Öppettider' },
  canvases: { en_GB: 'Winter on the quay', sv_SE: 'Vinter på kajen' },
  reports: { en_GB: 'The oil count', sv_SE: 'Oljeräkningen' },
});
// Each post's slug in each language, made from its own title there (ADR 0042).
const SLUG = Object.freeze({
  articles: { en_GB: 'lamps-in-the-snow', sv_SE: 'lyktor-i-snon' },
  pages: { en_GB: 'opening-hours', sv_SE: 'oppettider' },
  canvases: { en_GB: 'winter-on-the-quay', sv_SE: 'vinter-pa-kajen' },
  reports: { en_GB: 'the-oil-count', sv_SE: 'oljerakningen' },
});
// Each type's address in each language, before its slug, as the fixture declares it.
const ADDRESS = Object.freeze({
  articles: { en_GB: '/en/articles/', sv_SE: '/sv/artiklar/' },
  pages: { en_GB: '/en/pages/', sv_SE: '/sv/sidor/' },
  canvases: { en_GB: '/en/landing/', sv_SE: '/sv/landning/' },
  reports: { en_GB: '/en/reports/', sv_SE: '/sv/rapporter/' },
});
const TAG = Object.freeze({ en_GB: 'en-GB', sv_SE: 'sv-SE' });
// The new category's slug in each language: the one an editor writes in the Swedish pane, and the
// English one made from its name; and its page's address in each, at the category's address there.
const SWEDISH_SLUG = 'farjorna';
const CATEGORY = Object.freeze({ en_GB: '/en/category/ferries/', sv_SE: `/sv/kategori/${SWEDISH_SLUG}/` });
// A language's pane of the form, once the second language is shown beside the first.
const paneOf = (page, locale) => page.locator(`.pane[data-locale="${TAG[locale]}"]`);

// Fields of the site's own on the report and the article, none saying how it is held, so each is
// held as its kind is: a text per language, every other kind the same in each (ADR 0042).
const OWN_FIELDS = Object.freeze({
  report: {
    subtitle: { label: 'Subtitle', type: 'string', control: 'text' },
    edition: { label: 'Edition', type: 'string', control: 'select', options: ['first', 'second'] },
    lamps: { label: 'Lamps', type: 'integer', control: 'number' },
    lit: { label: 'Lit', type: 'boolean', control: 'toggle' },
    counted: { label: 'Counted', type: 'date', control: 'date' },
  },
  article: {
    mood: { label: 'Mood', type: 'string', control: 'text' },
    rating: { label: 'Rating', type: 'integer', control: 'number' },
  },
});
// The fixture's description with them.
const withOwnFields = () => {
  const given = declared();
  for (const [type, fields] of Object.entries(OWN_FIELDS)) given.types[type].fields = { ...given.types[type].fields, ...fields };
  return given;
};
// The controls in a field's section, below its label and menu, that an editor could change.
const changeable = (section) => section.evaluate((root) => [...root.querySelectorAll('.field-wrapper :is(input:not([type="hidden"]), textarea, select, button, [role="radio"], [role="switch"], [role="checkbox"], [role="combobox"], [role="spinbutton"], [role="textbox"], [contenteditable="true"])')]
  .filter((one) => !(one.hidden || one.type === 'file' || one.disabled || one.readOnly || one.getAttribute('aria-disabled') === 'true' || one.getAttribute('aria-readonly') === 'true' || one.closest('[aria-disabled="true"], [aria-readonly="true"], [inert]'))).length);

describe('a site in two languages, in Compose', () => {
  let site;
  let token;
  let session;
  // Each new entry's ID, by collection, as the editor's address shows it once saved.
  const saved = {};

  const get = async (url, init) => {
    try {
      return await fetch(url, init);
    } catch (error) {
      if (!['ECONNRESET', 'UND_ERR_SOCKET'].includes(error.cause?.code)) throw error;
      return fetch(url, init);
    }
  };
  // The instance's credential, read as an operator could, to look at what was saved and published.
  const api = async (path) => {
    const answer = await get(`${site.origin.git}/api/v1${path}`, { headers: { authorization: `token ${token}` } });
    assert.equal(answer.status, 200, path);
    return answer.json();
  };
  // The source repository's files, read at once: an editor's save has written them before Sveltia
  // says so. The content repository's are read with contentFile alone.
  const sourceNames = async (folder) => (await api(`/repos/${site.name}/source/contents/${folder}`)).map(({ name }) => name).sort();
  const sourceText = async (path) => Buffer.from((await api(`/repos/${site.name}/source/contents/${path}`)).content, 'base64').toString();
  // A file of a repository once it is there, or null when the time is up: a source file once saved,
  // and a content file once the build has pushed it, which it does after the release is live, so
  // that a page a visitor already meets may have no content file yet.
  const fileOf = async (repository, path, within = 30_000) => {
    const deadline = Date.now() + within;
    for (;;) {
      const answer = await get(`${site.origin.git}/api/v1/repos/${site.name}/${repository}/contents/${path}`, { headers: { authorization: `token ${token}` } });
      if (answer.status === 200) return Buffer.from((await answer.json()).content, 'base64').toString();
      if (Date.now() > deadline) return null;
      await new Promise((go) => setTimeout(go, 500));
    }
  };
  const sourceFile = (path) => fileOf('source', path);
  const contentFile = async (path) => {
    const body = await fileOf('content', path, 120_000);
    assert.ok(body !== null, `${path} in the content repository`);
    return body;
  };
  // What a visitor meets at an address once it holds `words`, or what it held when the time was up.
  const onTheSite = async (address, words, within = 120_000) => {
    const deadline = Date.now() + within;
    for (;;) {
      const answer = await get(`${site.origin.site}${address}`);
      const body = await answer.text();
      if (answer.status === 200 && body.includes(words)) return body;
      if (Date.now() > deadline) return `${answer.status} ${body}`;
      await new Promise((go) => setTimeout(go, 500));
    }
  };
  const alternates = (html) => [...html.matchAll(/<link rel="alternate" hreflang="([^"]+)" href="([^"]+)"/g)].map(([, tag, href]) => [tag, new URL(href).pathname]).sort();
  const field = (body, key) => new RegExp(`^${key}: "?([^"\\n]*)"?$`, 'm').exec(body)?.[1];

  before(async () => {
    site = await makeSite({ name: `accept-languages-${process.pid}` });
    writeTwoLanguages(site.directory, { description: withOwnFields() });
    site.up('--build');
    token = site.state('instance-token');
  }, { timeout: 900_000 });

  after(async () => {
    await session?.browser.close();
    site?.remove();
  });

  test('holds the site\'s content as source files, each post\'s translations under one ID in their languages\' folders', async () => {
    for (const collection of ['articles', 'pages', 'canvases', 'reports']) {
      const english = await sourceNames(`${collection}/en-GB`);
      const swedish = await sourceNames(`${collection}/sv-SE`);
      for (const name of swedish) assert.match(name, /^[0-9a-f]{12}\.md$/);
      assert.ok(swedish.length > 0 && swedish.every((name) => english.includes(name)), `${collection}: ${english} ${swedish}`);
    }
    assert.deepEqual(JSON.parse(await sourceText('settings.json')).title, TITLE);
  });

  test('publishes it in both languages, each page the other\'s alternate, and sends the root to the main language\'s start', async () => {
    for (const [type, { en_GB: english, sv_SE: swedish }] of translated()) {
      for (const one of [english, swedish]) {
        const html = await onTheSite(one.address, one.title);
        assert.match(html, new RegExp(one.title), `${type}: ${one.address}`);
        assert.deepEqual(alternates(html), [['en-GB', english.address], ['sv-SE', swedish.address], ['x-default', english.address]], one.address);
      }
    }
    assert.deepEqual(alternates(await onTheSite(POSTS.alone.en_GB.address, POSTS.alone.en_GB.title)), []);
    const root = await get(`${site.origin.site}/`, { redirect: 'manual' });
    assert.equal(root.status, 301);
    assert.equal(new URL(root.headers.get('location'), site.origin.site).pathname, '/en/');
  });

  // A term's description and its image's alt text are each language's own (ADR 0042): the author's
  // page in each language shows its biography there, and shares its portrait with its alt text
  // there, read as a visitor reads it; the category's Swedish page, whose term has
  // a description in English alone, shows none.
  // Chromium alone: a visitor's page as the build made it is the server's (ADR 0014).
  for (const [engine, browserType] of Object.entries(ENGINES).filter(([name]) => name === 'chromium')) {
    test(`shows each language's biography and portrait's alt text on the author's page there, in ${engine}`, async () => {
      const browser = await browserType.launch();
      try {
        const page = await browser.newPage();
        for (const one of [...Object.values(TERMS.author), ...Object.values(TERMS.category)]) {
          await onTheSite(one.address, `<h1>${one.name}</h1>`);
          await page.goto(`${site.origin.site}${one.address}`);
          assert.equal(await page.locator('h1').textContent(), one.name, one.address);
          const description = page.locator('.term-description');
          if (one.description) assert.equal(await description.textContent(), one.description, one.address);
          else assert.equal(await description.count(), 0, `${one.address} shows no other language's description`);
          if (one.alt) assert.equal(await page.locator('meta[property="og:image:alt"]').getAttribute('content'), one.alt, one.address);
        }
      } finally {
        await browser.close();
      }
    });
  }

  // A form's texts are each language's (ADR 0045, ADR 0066): the contact form on the page in each
  // language is drawn in that language, sent with JavaScript, and the Swedish without too, a
  // choice from that language's options, and kept in the words the visitor read, beside the
  // language; the Submissions page's CSV has a column for each field, headed by the main
  // language's label, and each submission's language after its form.
  describe('a visitor\'s form in each language', () => {
    // What the service keeps of the contact form, newest first, read through its store in its own
    // container.
    const kept = () => JSON.parse(site.compose('exec', '-T', 'visitors', 'node', '--no-warnings', '--input-type=module', '-e', [
      "import { openStore } from '/konzilo/src/service/store.js';",
      "const store = openStore('/service-data/service.sqlite');",
      "console.log(JSON.stringify(store.submissions('contact')));",
      'store.close();',
    ].join('\n')));
    const sent = [];

    // The page in `locale` in a browser of `engine`, its form checked as drawn in that language,
    // filled in with the language's second option and `words` for a message, and sent.
    const sendIn = async (engine, locale, { javaScript = true } = {}) => {
      const expected = FORM[locale];
      const address = POSTS.page[locale].address;
      const words = `${engine} ${locale} ${javaScript ? 'with' : 'without'} JavaScript`;
      await onTheSite(address, expected.label);
      const browser = await ENGINES[engine].launch();
      try {
        const context = await browser.newContext({ javaScriptEnabled: javaScript, locale: TAG[locale] });
        const page = await context.newPage();
        await page.goto(`${site.origin.site}${address}`);
        const form = page.getByRole('form', { name: expected.label });
        await form.waitFor();
        await form.getByRole('textbox', { name: expected.fields[0] }).fill(`Ada in ${engine}`);
        await form.getByRole('textbox', { name: expected.fields[1] }).fill('ada@example.com');
        await form.getByRole('radio', { name: expected.options[1] }).check();
        await form.getByRole('textbox', { name: expected.fields[3] }).fill(words);
        await form.getByRole('checkbox', { name: expected.fields[4] }).check();
        assert.equal(await form.getByRole('link').getAttribute('href'), expected.link, `${engine}: ${locale}`);
        // The service holds a message sent within three seconds of its form's token as spam, as
        // no person sends one sooner, and gives the token's time in whole seconds.
        if (javaScript) await page.waitForTimeout(3500);
        await form.locator('button[type="submit"]').click();
        const outcome = page.locator('#konzilo-form-contact-sent');
        await outcome.waitFor({ state: 'visible' });
        assert.equal((await outcome.textContent()).trim(), locale === 'sv_SE' ? 'Tack! Ditt meddelande är skickat.' : 'Thank you. Your message has been sent.', `${engine}: ${locale}`);
        sent.push({ words, locale });
      } finally {
        await browser.close();
      }
    };

    // Chromium alone: compose.test.js sends a visitor's form in every engine (ADR 0014).
    for (const engine of Object.keys(ENGINES).filter((name) => name === 'chromium')) {
      test(`is drawn and sent in each language in ${engine}`, async () => {
        for (const locale of ['en_GB', 'sv_SE']) await sendIn(engine, locale);
        if (engine === 'chromium') await sendIn(engine, 'sv_SE', { javaScript: false });
      }, { timeout: 300_000 });
    }

    test('is kept in the words the visitor read, beside the language, and downloads as CSV with a column for each field and the language after the form', async () => {
      assert.ok(sent.length > 0, 'something sent');
      const submissions = kept().filter(({ spam }) => spam === null).reverse();
      assert.deepEqual(submissions.map(({ language, fields }) => [language, fields.find(({ name }) => name === 'message').value]), sent.map(({ words, locale }) => [TAG[locale], words]));
      for (const { language, fields } of submissions) {
        const locale = language === 'sv-SE' ? 'sv_SE' : 'en_GB';
        assert.deepEqual(fields.map(({ label }) => label), FORM[locale].fields, language);
        assert.equal(fields.find(({ name }) => name === 'topic').value, FORM[locale].options[1], language);
      }

      const authorization = { authorization: `token ${token}` };
      assert.deepEqual(await (await get(`${site.origin.admin}/_konzilo/submissions`, { headers: authorization })).json(), {
        forms: [{ name: 'contact', label: { en_GB: FORM.en_GB.label, sv_SE: FORM.sv_SE.label }, count: submissions.length }],
        severalLanguages: true,
      });
      const csv = await (await get(`${site.origin.admin}/_konzilo/submissions/contact.csv?separator=comma&language=sv`, { headers: authorization })).text();
      const [header, ...rows] = readCsv(csv.replace(/^﻿/, ''), ',');
      assert.deepEqual(header, ['Skickat (UTC)', 'Formulär', 'Språk', ...FORM.en_GB.fields]);
      assert.deepEqual(rows.map((row) => [row[1], row[2], row[5], row[6]]), [...sent].reverse().map(({ words, locale }) => [FORM.sv_SE.label, TAG[locale], FORM[locale].options[1], words]));

      // The Submissions page names the form in the interface language and each submission's
      // language under its moment.
      const reader = await openEditor('chromium', site);
      try {
        await signIn(reader, site);
        await reader.page.getByRole('radio', { name: 'Submissions', exact: true }).click();
        await reader.page.getByRole('combobox', { name: 'Form' }).waitFor();
        assert.equal(await reader.page.getByRole('option', { name: `${FORM.en_GB.label} (${submissions.length})` }).count(), 1);
        for (const { words } of sent) await reader.page.getByText(words, { exact: true }).waitFor();
        const languages = await reader.page.locator('dt:text-is("Language") + dd').allTextContents();
        assert.deepEqual(languages, [...sent].reverse().map(({ locale }) => (locale === 'sv_SE' ? 'Swedish (Sweden)' : 'English (UK)')));
        assert.deepEqual(reader.seen.errors, []);
      } finally {
        await reader.browser.close();
      }
    }, { timeout: 300_000 });
  });

  test('saves a new entry of every collection in both languages through Forgejo, each language\'s file in its folder under one ID', async () => {
    session = await openEditor('chromium', site, { timeZone: 'Europe/Stockholm' });
    await signIn(session, site);
    const { page } = session;
    await page.getByText('Articles').first().waitFor();
    const pane = (locale) => paneOf(page, locale);
    for (const [collection, titles] of Object.entries(NEW)) {
      const term = collection === 'categories';
      await openNew(page, collection, term ? 'section.field[data-key-path="name"] input' : undefined);
      // The form shows the second language beside the first once it is chosen.
      await page.getByRole('radio', { name: /Swedish/ }).last().click();
      for (const [locale, title] of Object.entries(titles)) {
        const own = pane(locale);
        await own.waitFor();
        if (term) {
          await own.locator('section.field[data-key-path="name"] input').fill(title);
          // A term's slug is its own in each language: the Swedish one written, the English one
          // left to be made from its name.
          if (locale === 'sv_SE') await own.locator('section.field[data-key-path="slug"] input').fill(SWEDISH_SLUG);
          continue;
        }
        if (collection === 'articles') {
          await own.getByRole('textbox', { name: 'Working name', exact: true }).fill(title);
          await own.getByRole('textbox', { name: 'Main headline', exact: true }).fill(title);
        } else {
          await own.getByRole('textbox', { name: 'Title', exact: true }).fill(title);
        }
        await own.locator('.konzilo-body-visual .ProseMirror').click();
        await page.keyboard.type(`${title}.`);
      }
      if (!term) {
        // A post's terms are the same in every language, chosen in the main one's pane, and its
        // status each translation's own.
        if (collection === 'articles') {
          const category = pane('en_GB').locator('section.field[data-key-path="group-terms.category"]').getByRole('radio', { name: NEW.categories.en_GB });
          await category.scrollIntoViewIfNeeded();
          await category.click();
        }
        for (const locale of Object.keys(titles)) {
          const published = pane(locale).getByRole('radio', { name: 'Published' });
          await published.scrollIntoViewIfNeeded();
          await published.click();
        }
      }
      await page.getByRole('button', { name: 'Save', exact: true }).click();
      await page.waitForFunction(() => /\/entries\/[0-9a-f]{12}/.test(window.location.hash));
      saved[collection] = /\/entries\/([0-9a-f]{12})/.exec(await page.evaluate(() => window.location.hash))[1];

      const extension = term ? 'json' : 'md';
      for (const [locale, title] of Object.entries(titles)) {
        const body = await sourceFile(`${collection}/${TAG[locale]}/${saved[collection]}.${extension}`);
        assert.ok(body, `${collection} in ${locale}`);
        assert.ok(term ? JSON.parse(body).name === title : field(body, 'title') === title, `${collection} in ${locale}: ${body}`);
        if (!term) assert.equal(field(body, 'slug'), SLUG[collection][locale], `${collection} in ${locale}`);
      }
    }
    assert.deepEqual(session.seen.errors, []);
    assert.deepEqual(session.seen.refused, []);
    assert.deepEqual(session.seen.outside, []);
  });

  test('publishes each in both languages, at each language\'s own slug, each content file with the translation key it shares, and each page the other\'s alternate and in the sitemap', async () => {
    assert.equal(Object.keys(saved).length, Object.keys(NEW).length, 'every entry was saved');
    for (const [collection, prefixes] of Object.entries(ADDRESS)) {
      const at = Object.fromEntries(Object.entries(prefixes).map(([locale, prefix]) => [locale, `${prefix}${SLUG[collection][locale]}/`]));
      for (const [locale, title] of Object.entries(NEW[collection])) {
        const html = await onTheSite(at[locale], title);
        assert.match(html, new RegExp(`<html lang="${TAG[locale]}"`), `${collection}: ${at[locale]}: ${html.slice(0, 200)}`);
        assert.deepEqual(alternates(html), [['en-GB', at.en_GB], ['sv-SE', at.sv_SE], ['x-default', at.en_GB]], at[locale]);
      }
      const keys = [];
      for (const locale of Object.keys(prefixes)) keys.push(field(await contentFile(`${collection}/${TAG[locale]}/${SLUG[collection][locale]}.md`), 'translationKey'));
      assert.match(keys[0], /^[0-9a-f]{16}$/, collection);
      assert.equal(keys[1], keys[0], collection);
      const sitemap = await (await get(`${site.origin.site}/sitemap.xml`)).text();
      for (const address of Object.values(at)) {
        const entry = new RegExp(`<url>\\s*<loc>[^<]*${address}</loc>.*?</url>`, 's').exec(sitemap)?.[0];
        assert.ok(entry, `${address} in the sitemap`);
        for (const [locale, other] of Object.entries(at)) assert.match(entry, new RegExp(`hreflang="${TAG[locale]}" href="[^"]*${other}"`), address);
      }
    }
    // The category the article holds has a content file in each language, by its slug there, the
    // two tied by the key they share, and a page in each, the other its alternate (#203).
    const article = await contentFile(`articles/sv-SE/${SLUG.articles.sv_SE}.md`);
    assert.match(article, new RegExp(`^category: \\["sv-SE/${SWEDISH_SLUG}"\\]$`, 'm'));
    const files = {};
    for (const [locale, address] of Object.entries(CATEGORY)) files[locale] = JSON.parse(await contentFile(`categories/${TAG[locale]}/${address.split('/').at(-2)}.json`));
    for (const [locale, name] of Object.entries(NEW.categories)) assert.equal(files[locale].name, name);
    assert.match(files.en_GB.translationKey, /^[0-9a-f]{16}$/);
    assert.equal(files.sv_SE.translationKey, files.en_GB.translationKey);
    for (const [locale, address] of Object.entries(CATEGORY)) {
      const html = await onTheSite(address, NEW.categories[locale]);
      assert.match(html, new RegExp(`<h1>${NEW.categories[locale]}</h1>`), address);
      assert.deepEqual(alternates(html), [['en-GB', CATEGORY.en_GB], ['sv-SE', CATEGORY.sv_SE], ['x-default', CATEGORY.en_GB]], address);
    }
  });

  // Each translation's status is its own (ADR 0042): with its translations uncoupled, a post whose
  // Swedish translation is still a draft has its English page live, and its Swedish absent.
  test('publishes an uncoupled post\'s English translation while its Swedish is a draft, the Swedish absent', async () => {
    const { page } = session;
    const titles = { en_GB: 'The night watch', sv_SE: 'Nattvakten' };
    await openNew(page, 'articles');
    await page.getByRole('radio', { name: /Swedish/ }).last().click();
    for (const [locale, title] of Object.entries(titles)) {
      await paneOf(page, locale).waitFor();
      await paneOf(page, locale).getByRole('textbox', { name: 'Working name', exact: true }).fill(title);
      await paneOf(page, locale).getByRole('textbox', { name: 'Main headline', exact: true }).fill(title);
    }
    const published = paneOf(page, 'en_GB').getByRole('radio', { name: 'Published' });
    await published.scrollIntoViewIfNeeded();
    await published.click();
    await paneOf(page, 'en_GB').getByRole('checkbox', { name: 'Publish the translations together' }).uncheck();
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await page.waitForFunction(() => /\/entries\/[0-9a-f]{12}/.test(window.location.hash));
    const id = /\/entries\/([0-9a-f]{12})/.exec(await page.evaluate(() => window.location.hash))[1];
    const english = await sourceFile(`articles/en-GB/${id}.md`);
    const swedish = await sourceFile(`articles/sv-SE/${id}.md`);
    assert.equal(field(english, 'status'), 'published');
    assert.equal(field(swedish, 'status'), 'draft');
    const at = { en_GB: `${ADDRESS.articles.en_GB}${field(english, 'slug')}/`, sv_SE: `${ADDRESS.articles.sv_SE}${field(swedish, 'slug')}/` };
    const html = await onTheSite(at.en_GB, titles.en_GB);
    assert.match(html, new RegExp(titles.en_GB), at.en_GB);
    assert.deepEqual(alternates(html), [], 'no alternate in a language it is absent in');
    assert.equal((await get(`${site.origin.site}${at.sv_SE}`)).status, 404, at.sv_SE);
    const sitemap = await (await get(`${site.origin.site}/sitemap.xml`)).text();
    assert.ok(sitemap.includes(at.en_GB) && !sitemap.includes(at.sv_SE), 'the sitemap lists the English alone');
    assert.deepEqual(session.seen.errors, []);
    assert.deepEqual(session.seen.refused, []);
  });

  // A field of the site's own is written per language or held the same in each (ADR 0042): a text
  // is the Swedish pane's own, and a select, a number, a yes or no and a date are written in the
  // English pane, read-only in the Swedish, which says where each is written, and saved into both
  // languages' files.
  test('writes a text of the site\'s own per language, and holds a select, a number, a yes or no and a date the same in each, read-only in the second language, saying where it is written', async () => {
    const { page } = session;
    const titles = { en_GB: 'The wick count', sv_SE: 'Veckräkningen' };
    const subtitles = { en_GB: 'Every wick, counted', sv_SE: 'Varje veke, räknad' };
    await openNew(page, 'reports');
    await page.getByRole('radio', { name: /Swedish/ }).last().click();
    const section = (locale, name) => paneOf(page, locale).locator(`section.field[data-key-path="${name}"]`);
    // Sveltia mounts a field further down only as it comes into view, so the pane is scrolled down
    // until it is there.
    const reach = async (locale, name) => {
      for (let tries = 0; tries < 40 && await section(locale, name).count() === 0; tries += 1) {
        await paneOf(page, locale).locator('section.field').last().scrollIntoViewIfNeeded();
        // Sveltia adds the fields near the view a moment after it moves; the loop looks again.
        await page.waitForTimeout(250);
      }
      await section(locale, name).scrollIntoViewIfNeeded();
      return section(locale, name);
    };
    for (const [locale, title] of Object.entries(titles)) {
      await paneOf(page, locale).waitFor();
      await paneOf(page, locale).getByRole('textbox', { name: 'Title', exact: true }).fill(title);
      await (await reach(locale, 'subtitle')).getByRole('textbox').fill(subtitles[locale]);
    }
    const english = (name) => section('en_GB', name);
    for (const name of ['edition', 'lamps', 'lit', 'counted']) await reach('en_GB', name);
    await english('edition').getByRole('radio', { name: 'second' }).click();
    await english('lamps').getByRole('spinbutton').fill('12');
    await english('lit').getByRole('switch').click();
    await english('counted').scrollIntoViewIfNeeded();
    await english('counted').locator('input').first().fill('2026-10-01');
    // The fixture's document library is empty, so a choice of documents offers nothing to choose in
    // either pane; tests/own-field-languages.test.js holds it the same in each.
    for (const name of ['edition', 'lamps', 'lit', 'counted']) {
      await reach('sv_SE', name);
      await english(name).scrollIntoViewIfNeeded();
      assert.equal(await changeable(section('sv_SE', name)), 0, `${name} is read-only in Swedish`);
      assert.match(await section('sv_SE', name).innerText(), /The same in every language, written in English \(UK\)\./, `${name} says in Swedish where it is written`);
      assert.ok(await changeable(english(name)) > 0, `${name} is written in English`);
      assert.doesNotMatch(await english(name).innerText(), /The same in every language/, `${name} says nothing of it in English`);
    }
    assert.ok(await changeable(section('sv_SE', 'subtitle')) > 0, 'the subtitle is Swedish\'s own');
    for (const locale of Object.keys(titles)) {
      const published = paneOf(page, locale).getByRole('radio', { name: 'Published' });
      await published.scrollIntoViewIfNeeded();
      await published.click();
    }
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await page.waitForFunction(() => /\/entries\/[0-9a-f]{12}/.test(window.location.hash));
    const id = /\/entries\/([0-9a-f]{12})/.exec(await page.evaluate(() => window.location.hash))[1];
    const files = { en_GB: await sourceFile(`reports/en-GB/${id}.md`), sv_SE: await sourceFile(`reports/sv-SE/${id}.md`) };
    for (const [locale, body] of Object.entries(files)) {
      assert.equal(field(body, 'subtitle'), subtitles[locale], `${locale}: ${body}`);
      assert.deepEqual(['edition', 'lamps', 'lit', 'counted'].map((name) => field(body, name)), ['second', '12', 'true', '2026-10-01'], `${locale}: ${body}`);
    }
    const at = `${ADDRESS.reports.sv_SE}${field(files.sv_SE, 'slug')}/`;
    await onTheSite(at, titles.sv_SE);
    const content = await contentFile(`reports/sv-SE/${field(files.sv_SE, 'slug')}.md`);
    assert.deepEqual(['subtitle', 'edition', 'lamps'].map((name) => field(content, name)), [subtitles.sv_SE, 'second', '12'], content);
    assert.deepEqual(session.seen.errors, []);
    assert.deepEqual(session.seen.refused, []);
  });

  // A built-in type's own fields that differ in their way stand in two groups, the one the same in
  // each read-only in the second language's pane, saying where it is written.
  test('shows an article\'s own fields per language in one group, and those the same in each in a group under it, read-only in Swedish, saying it is written in English', async () => {
    const { page } = session;
    await openNew(page, 'articles');
    await page.getByRole('radio', { name: /Swedish/ }).last().click();
    const group = (locale, name) => paneOf(page, locale).locator(`section.field[data-key-path="${name}"]`);
    await paneOf(page, 'sv_SE').waitFor();
    await group('sv_SE', 'group-ownAlike').scrollIntoViewIfNeeded();
    assert.match(await group('sv_SE', 'group-ownAlike').innerText(), /The same in every language, written in English \(UK\)\./);
    assert.equal(await changeable(group('sv_SE', 'group-ownAlike')), 0, 'the rating is read-only in Swedish');
    assert.ok(await changeable(group('sv_SE', 'group-own')) > 0, 'the mood is Swedish\'s own');
    assert.ok(await changeable(group('en_GB', 'group-ownAlike')) > 0, 'the rating is written in English');
    assert.equal(await group('en_GB', 'group-ownAlike').locator('.konzilo-group-alike').count(), 0, 'nothing to say where it is written');
    // Saved as a draft, so that the form is left with nothing unsaved.
    for (const [locale, title] of Object.entries({ en_GB: 'The quiet quay', sv_SE: 'Den tysta kajen' })) {
      await paneOf(page, locale).getByRole('textbox', { name: 'Working name', exact: true }).fill(title);
      await paneOf(page, locale).getByRole('textbox', { name: 'Main headline', exact: true }).fill(title);
    }
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await page.waitForFunction(() => /\/entries\/[0-9a-f]{12}/.test(window.location.hash));
    assert.deepEqual(session.seen.errors, []);
    assert.deepEqual(session.seen.refused, []);
  });

  // A term's image is chosen in the main language's form, and its alt text written in each (ADR
  // 0038): the Swedish form shows the English portrait with no choice of its own, says where it is
  // chosen and holds the Swedish alt text, which a save without refuses, naming the field and the
  // language; once written, the Swedish file holds it beside the English image and focal point.
  test('shows a term\'s image in the Swedish form as chosen in English, with its Swedish alt text, refused at Save where it has none', async () => {
    const { page } = session;
    const [name] = await sourceNames('authors/en-GB');
    const id = name.slice(0, -'.json'.length);
    const english = JSON.parse(await sourceText(`authors/en-GB/${name}`));
    await page.evaluate((hash) => {
      window.location.hash = hash;
    }, `#/collections/authors/entries/${id}`);
    await paneOf(page, 'en_GB').waitFor();
    await page.getByRole('radio', { name: /Swedish/ }).last().click();
    await paneOf(page, 'sv_SE').waitFor();
    const portrait = (locale) => paneOf(page, locale).locator('section.field[data-key-path="image"]');
    await portrait('sv_SE').scrollIntoViewIfNeeded();
    const alt = portrait('sv_SE').locator('.konzilo-pick-alt input');
    await alt.waitFor();
    assert.equal(await alt.inputValue(), TERMS.author.sv_SE.alt);
    assert.equal(await portrait('sv_SE').locator('.konzilo-pick-followed').textContent(), 'The image is the same in every language, chosen in English (UK). Its alt text is written in each language.');
    assert.equal(await portrait('sv_SE').locator('.konzilo-pick-choose:visible, .konzilo-pick-remove:visible, .konzilo-pick-focal:visible').count(), 0, 'no choice of image in Swedish');
    await portrait('sv_SE').locator('.konzilo-pick-picture img:not([hidden])').waitFor();
    assert.ok(await portrait('en_GB').locator('.konzilo-pick-choose:visible').count() > 0, 'the image is chosen in English');
    assert.equal(await portrait('en_GB').locator('.konzilo-pick-followed:visible').count(), 0);

    await alt.fill('');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    const refused = 'Portrait has no alt text in Swedish (Sweden). Describe the image in each such language’s form.';
    const dialog = page.getByRole('alertdialog');
    await dialog.getByText(refused).waitFor();
    await dialog.getByRole('button', { name: 'OK' }).click();
    assert.deepEqual(JSON.parse(await sourceText(`authors/sv-SE/${name}`)).image.alt, TERMS.author.sv_SE.alt, 'nothing is saved');
    // Sveltia logs the one refusal it showed, and nothing else.
    assert.deepEqual(session.seen.errors.map((one) => one.split('\n')[0]), [`Error: ${refused}`]);
    session.seen.errors.splice(0);

    const written = 'Mira Lunds lyktor på kajen en vinterkväll';
    await alt.fill(written);
    await saveSeen(page);
    for (let tries = 0; tries < 60 && JSON.parse(await sourceText(`authors/sv-SE/${name}`)).image.alt !== written; tries += 1) await page.waitForTimeout(500);
    assert.deepEqual(JSON.parse(await sourceText(`authors/sv-SE/${name}`)).image, { ...english.image, alt: written });
    assert.deepEqual(JSON.parse(await sourceText(`authors/en-GB/${name}`)).image, english.image, 'the English as it was');
    const html = await onTheSite(TERMS.author.sv_SE.address, written);
    assert.match(html, new RegExp(`<meta property="og:image:alt" content="${written}"`));
    assert.deepEqual(session.seen.errors, []);
    assert.deepEqual(session.seen.refused, []);
    // Back to the articles, where the next test starts.
    await page.evaluate(() => {
      window.location.hash = '#/collections/articles';
    });
    await page.getByText('Articles').first().waitFor();
  });

  // The start page an Admin chooses is one choice, in the main language's settings, refused at Save
  // until the chosen page has a translation in every language, and each language's start page is
  // the chosen page's translation in it, the other's alternate (ADR 0033, ADR 0042).
  describe('the start page an Admin chooses', () => {
    const bar = (page, name) => page.locator('button[aria-expanded]', { hasText: name }).first();
    const choose = async (title) => {
      const { page } = session;
      const left = await page.evaluate((hash) => {
        if (window.location.hash === hash) return false;
        for (const one of document.querySelectorAll('section.field')) one.dataset.left = '';
        window.location.hash = hash;
        return true;
      }, '#/collections/settings/entries/settings');
      if (left) await page.locator('section.field[data-left]').first().waitFor({ state: 'detached' });
      await page.locator('section.field[data-key-path="title"]').waitFor();
      // Sveltia draws a long form's fields as they come into view.
      const group = bar(page, 'Start page');
      for (let tries = 0; tries < 50 && await group.count() === 0; tries += 1) {
        await page.locator('section.field').last().scrollIntoViewIfNeeded();
        // Sveltia adds the fields near the view a moment after it moves; the loop looks again.
        await page.waitForTimeout(200);
      }
      await group.scrollIntoViewIfNeeded();
      if (await group.getAttribute('aria-expanded') === 'false') await group.click();
      // Sveltia draws a choice among five posts or fewer as radio buttons, and among more as a
      // list to search, which the site's 404 page and the pages these tests add bring it to.
      const field = page.locator('section.field[data-key-path="startPage.page"]');
      const box = field.getByRole('combobox');
      await field.getByRole('radio').first().or(box).waitFor();
      if (await box.count() > 0) {
        await box.scrollIntoViewIfNeeded();
        await box.click();
        await page.keyboard.type(title, { delay: 20 });
        await page.getByRole('option', { name: title, exact: true }).click();
      } else {
        const choice = field.getByRole('radio', { name: title });
        await choice.scrollIntoViewIfNeeded();
        await choice.click();
      }
      await page.getByRole('button', { name: 'Save', exact: true }).click();
    };
    // Why `address` shows no chosen start page, for the failure to say: the last build's refusals
    // and warnings of the settings, the source's head, and who Forgejo's feed says pushed it, which
    // the build's role check goes by, since a non-Admin's change to the settings is refused.
    const whyNoStart = (address) => whyNot(address).catch((error) => `${address} shows no chosen start page, and why could not be read: ${error.message}`);
    const whyNot = async (address) => {
      const record = await (await get(`${site.origin.admin}/_konzilo/status`, { headers: { authorization: `token ${token}` } })).json();
      const ofSettings = (list) => (list ?? []).filter(({ file }) => file === 'settings.json').map(({ reason, setting }) => (setting ? `${setting}: ${reason}` : reason));
      const head = (await api(`/repos/${site.name}/source/branches/main`)).commit?.id ?? 'none';
      const pushed = (await api(`/repos/${site.name}/source/activities/feeds?limit=20`)).find(({ content }) => String(content).includes(head));
      return [
        `${address} shows no chosen start page.`,
        `The last build, at ${record.at}, refused of settings.json ${JSON.stringify(ofSettings(record.others?.refusals))} and warned of ${JSON.stringify(ofSettings(record.others?.warnings))}${record.reason ? `, and failed: ${JSON.stringify(record.reason)}` : ''}.`,
        `The source's head is ${head}, which Forgejo's feed says ${pushed ? `${pushed.act_user?.login} pushed (${pushed.op_type})` : 'nobody pushed, holding no event that names it'}.`,
      ].join(' ');
    };

    test('refuses at Save a page with no Swedish translation, naming Swedish, and saves nothing', async () => {
      const { page } = session;
      // A page in English alone, saved in the source as an editor's save leaves one.
      const id = 'lamprules001';
      const answer = await get(`${site.origin.git}/api/v1/repos/${site.name}/source/contents/pages/en-GB/${id}.md`, {
        method: 'POST',
        headers: { authorization: `token ${token}`, 'content-type': 'application/json' },
        body: JSON.stringify({ content: Buffer.from('---\ntitle: "Lamp rules"\nslug: "lamp-rules"\nstatus: "published"\n---\n\nNo lamp is left unlit.\n').toString('base64'), message: 'A page in English alone' }),
      });
      assert.equal(answer.status, 201);
      await page.reload();
      await page.getByText('Articles').first().waitFor();
      const before = await sourceText('settings.json');
      await choose('Lamp rules');
      const dialog = page.getByRole('alertdialog');
      await dialog.getByText('The chosen page has no translation in Swedish (Sweden), and every language needs one for the page to be its start page. Write the translation first, or choose another page.').waitFor();
      await dialog.getByRole('button', { name: 'OK' }).click();
      assert.equal(await sourceText('settings.json'), before, 'nothing is saved');
    });

    test('saves a page with a translation in each language, and shows each language\'s at its prefix, each the other\'s alternate', async () => {
      const { page } = session;
      const saved = page.getByText('Entry saved.');
      // Sveltia shows one notice for five seconds after a save, so this save's comes once the
      // notice of the one before has gone.
      await saved.first().waitFor({ state: 'detached', timeout: 30_000 });
      await choose(POSTS.page.en_GB.title);
      await saved.first().waitFor();
      const id = JSON.parse(await sourceText('settings.json')).startPage?.page;
      assert.match(id ?? '', /^[0-9a-f]{12}$/);
      const starts = [['en-GB', '/en/'], ['sv-SE', '/sv/'], ['x-default', '/en/']];
      for (const [address, title] of [['/en/', POSTS.page.en_GB.title], ['/sv/', POSTS.page.sv_SE.title]]) {
        const html = await onTheSite(address, `<h1>${title}</h1>`);
        const shown = new RegExp(`<h1>${title}</h1>`);
        assert.match(html, shown, shown.test(html) ? address : await whyNoStart(address));
        assert.deepEqual(alternates(html), starts, address);
      }
      assert.equal((await get(`${site.origin.site}${POSTS.page.sv_SE.address}`, { redirect: 'manual' })).status, 301, 'its own address leads to its start page');
      // Sveltia logs the one refusal it showed, and nothing else.
      assert.deepEqual(session.seen.errors.map((one) => one.split('\n')[0]).map((one) => one.replace(/: The chosen page has no translation.*$/, '')), ['Error']);
      assert.deepEqual(session.seen.refused, []);
    });
  });

  // The publisher's place, register and supervisory authority are written in each language on the
  // settings page, and its country and other details once; each language's footer shows its own,
  // the country by its name in that language, and one given once, as settings saved before hold it,
  // is each language's, which the page draws in each and a save writes so (ADR 0052).
  test('offers the publisher\'s place, register and supervisory authority in each language and its country once, reads one given once as each language\'s and saves it so, and shows each language\'s in its footer', async () => {
    const { page } = session;
    const footer = async (address, words) => {
      const html = await onTheSite(address, words);
      return /<address class="publisher">([\s\S]*?)<\/address>/.exec(html)?.[1] ?? html.slice(0, 300);
    };
    assert.match(await footer(POSTS.page.en_GB.address, 'Gothenburg, Sweden'), /<p>Kajen 1, 411 04 Gothenburg, Sweden<\/p>/);
    assert.match(await footer(POSTS.page.sv_SE.address, 'Göteborg, Sverige'), /<p>Kajen 1, 411 04 Göteborg, Sverige<\/p>/);
    // The start page's saves above kept each language's details by locale.
    const before = JSON.parse(await sourceText('settings.json'));
    assert.deepEqual(before.search.publisher.locality, { en_GB: PUBLISHER.en_GB.locality, sv_SE: PUBLISHER.sv_SE.locality });
    // A register given once, as a settings file saved before the four were written per language
    // holds it.
    const { sha } = await api(`/repos/${site.name}/source/contents/settings.json`);
    const given = { ...before, search: { ...before.search, publisher: { ...before.search.publisher, tradeRegister: 'Bolagsverket' } } };
    const put = await get(`${site.origin.git}/api/v1/repos/${site.name}/source/contents/settings.json`, {
      method: 'PUT',
      headers: { authorization: `token ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ content: Buffer.from(`${JSON.stringify(given, null, 2)}\n`).toString('base64'), sha, message: 'A register given once' }),
    });
    assert.equal(put.status, 200);
    const at = (path) => page.locator(`section.field[data-key-path="search.publisher.${path}"]`);
    // The settings page reloaded from the source, opened at the publisher's details.
    const settingsPage = async () => {
      await page.evaluate((hash) => {
        for (const one of document.querySelectorAll('section.field')) one.dataset.left = '';
        window.location.hash = hash;
      }, '#/collections/settings/entries/settings');
      await page.reload();
      await page.locator('section.field[data-key-path="title"]').waitFor({ timeout: 60_000 });
      const bar = (name) => page.locator('button[aria-expanded]', { hasText: name }).first();
      const open = async (name) => {
        for (let tries = 0; tries < 50 && await bar(name).count() === 0; tries += 1) {
          await page.locator('section.field').last().scrollIntoViewIfNeeded();
          // Sveltia adds the fields near the view a moment after it moves; the loop looks again.
          await page.waitForTimeout(200);
        }
        await bar(name).scrollIntoViewIfNeeded();
        if (await bar(name).getAttribute('aria-expanded') === 'false') await bar(name).click();
      };
      await open('Search and sharing');
      await open('Publisher');
      // Sveltia draws a long form's fields only as they come into view, so the wheel is turned over
      // the form, as a person scrolls it, until the last of the publisher's details is drawn.
      const top = await at('name').boundingBox();
      await page.mouse.move(top.x + top.width / 2, Math.min(Math.max(top.y + 5, 10), page.viewportSize().height - 10));
      for (let tries = 0; tries < 40 && (await at('country').count()) === 0; tries += 1) {
        await page.mouse.wheel(0, 400);
        // Sveltia adds the fields near the view a moment after it moves; the loop looks again.
        await page.waitForTimeout(250);
      }
      await at('country').waitFor();
    };
    await settingsPage();
    for (const name of ['supervisoryAuthority', 'locality']) {
      for (const locale of ['en_GB', 'sv_SE']) assert.equal(await at(`${name}.${locale}`).count(), 1, `${name} in ${locale}`);
    }
    for (const name of ['name', 'country']) {
      assert.equal(await at(name).count(), 1, name);
      assert.equal(await at(`${name}.sv_SE`).count(), 0, `the ${name} once`);
    }
    // The register given once is drawn in each language's field before anything is saved.
    for (const locale of ['en_GB', 'sv_SE']) assert.equal(await at(`tradeRegister.${locale}`).locator('input, textarea').first().inputValue(), 'Bolagsverket', `the register given once, in ${locale}`);
    const swedishAuthority = 'Göteborgs hamnmyndighet';
    await at('supervisoryAuthority.sv_SE').locator('textarea').fill(swedishAuthority);
    await saveSeen(page);
    const after = JSON.parse(await sourceText('settings.json')).search.publisher;
    assert.deepEqual(after.supervisoryAuthority, { en_GB: PUBLISHER.en_GB.supervisoryAuthority, sv_SE: swedishAuthority });
    assert.deepEqual(after.tradeRegister, { en_GB: 'Bolagsverket', sv_SE: 'Bolagsverket' }, 'a register given once becomes each language\'s');
    assert.equal(after.country, 'SE', 'the country once, by its code');
    const swedish = await footer(POSTS.page.sv_SE.address, swedishAuthority);
    assert.match(swedish, new RegExp(`<p>Tillsynsmyndighet ${swedishAuthority}</p>`));
    assert.match(swedish, /<p>Registrerad i Bolagsverket<\/p>/);
    assert.match(await footer(POSTS.page.en_GB.address, 'Registered in Bolagsverket'), /<p>Registered in Bolagsverket<\/p>/);
    // Reloaded, the page draws the register in each language, where the Admin can read it.
    await settingsPage();
    for (const locale of ['en_GB', 'sv_SE']) {
      assert.equal(await at(`tradeRegister.${locale}`).count(), 1, `tradeRegister in ${locale}`);
      assert.equal(await at(`tradeRegister.${locale}`).locator('input, textarea').first().inputValue(), 'Bolagsverket', locale);
    }
  });

  // A document library entry whose title is one text, as Compose's seed and a data source write
  // it, has that title in every language (content-format.md): the library lists the entry by it,
  // and its form shows it in each language's field.
  test('lists a document whose title is one text by that title, and shows it in each language\'s field of its form', async () => {
    const { page } = session;
    const title = 'The lamp-oil ledger';
    const id = 'd0c0000000aa';
    const original = 'documents/lamp-oil-ledger-0123456789.pdf';
    const files = [
      [`document-library/${id}.json`, Buffer.from(`${JSON.stringify({ title, slug: 'lamp-oil-ledger', file: `/${original}`, pages: 1 }, null, 2)}\n`)],
      [original, pdfOf({ pages: 1 })],
    ];
    const put = await get(`${site.origin.git}/api/v1/repos/${site.name}/source/contents`, {
      method: 'POST',
      headers: { authorization: `token ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ message: 'A document titled once', files: files.map(([path, bytes]) => ({ operation: 'create', path, content: bytes.toString('base64') })) }),
    });
    assert.ok(put.ok, `the save: ${put.status}`);
    await page.evaluate(() => {
      window.location.hash = '#/collections/document-library';
    });
    await page.reload();
    await page.locator('[role=row]').filter({ hasText: title }).first().waitFor({ timeout: 60_000 });
    await page.evaluate((entry) => {
      window.location.hash = `#/collections/document-library/entries/${entry}`;
    }, id);
    for (const locale of ['en_GB', 'sv_SE']) {
      const input = page.locator(`section.field[data-key-path="title.${locale}"] input`);
      await input.waitFor({ timeout: 30_000 });
      assert.equal(await input.inputValue(), title, locale);
    }
  });

  // Each translation has its own other addresses (ADR 0036): the article's, in the fixture, lead to
  // its English page and show its Swedish one.
  test('answers each translation\'s other address with its own page, a redirect to it or the page shown there', async () => {
    const { en_GB: english, sv_SE: swedish } = POSTS.article;
    const moved = await get(`${site.origin.site}${english.other.address}`, { redirect: 'manual' });
    assert.equal(moved.status, english.other.answer);
    assert.equal(new URL(moved.headers.get('location'), site.origin.site).pathname, english.address);
    const shown = await onTheSite(swedish.other.address, swedish.title);
    assert.match(shown, /<html lang="sv-SE"/, shown.slice(0, 200));
  });

  test('lists each translation\'s other address on the Redirects page, each leading to that translation\'s form, where a list that repeats the other\'s address is refused at Save', async () => {
    const { page } = session;
    const { en_GB: english, sv_SE: swedish } = POSTS.article;
    await page.evaluate(() => {
      window.location.hash = '#/pages/redirects';
    });
    const table = page.getByRole('table', { name: 'The rules the site answers with, in the order it answers an address' });
    const row = (one) => table.locator(`tr[data-source="${one.other.address}"][data-kind="other"]`);
    for (const one of [english, swedish]) await row(one).waitFor({ timeout: 60_000 });
    const open = row(swedish).getByRole('link', { name: 'Open the post' });
    assert.match(await open.getAttribute('href'), /\/entries\/[0-9a-f]{12}\?_locale=sv-SE$/);
    assert.match(await row(english).getByRole('link', { name: 'Open the post' }).getAttribute('href'), /\?_locale=en-GB$/);
    await open.click();
    const pane = page.locator(`.pane[data-mode="edit"][data-locale="${TAG.sv_SE}"]`);
    await pane.waitFor({ timeout: 60_000 });
    assert.equal(await page.locator('.pane[data-mode="edit"]').first().getAttribute('data-locale'), TAG.sv_SE, 'the Swedish translation\'s form first');

    // The Swedish list holds its own address alone; one more, the English one's, is refused at Save.
    const others = pane.locator('section.field[data-key-path="otherAddresses"]');
    // Sveltia draws a long form's fields only as they come into view, so the wheel is turned over the
    // pane, as a person scrolls it, until the list is drawn. Bringing the last drawn field into view
    // may leave the next one just below the pane's edge, never drawn.
    const top = await pane.locator('section.field').first().boundingBox();
    await page.mouse.move(top.x + top.width / 2, Math.min(Math.max(top.y + 5, 10), page.viewportSize().height - 10));
    for (let tries = 0; tries < 40 && (await others.count()) === 0; tries += 1) {
      await page.mouse.wheel(0, 600);
      // Sveltia adds the fields near the view a moment after it moves; the loop looks again.
      await page.waitForTimeout(250);
    }
    await others.scrollIntoViewIfNeeded();
    await others.getByRole('button', { name: /^Add .?other address.?$/ }).click();
    const added = pane.locator('[data-key-path="otherAddresses.1.address"] input');
    await added.fill(english.other.address);
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    const dialog = page.getByRole('alertdialog');
    await dialog.getByText(`${english.other.address} is already an other address of the English (UK) translation, and an address leads to one translation alone. Take it out of the Swedish (Sweden) list or out of the English (UK) one.`).waitFor();
    await dialog.getByRole('button', { name: 'OK' }).click();
    const [, id] = /\/entries\/([0-9a-f]{12})/.exec(await page.evaluate(() => window.location.hash));
    const saved = await sourceFile(`articles/${TAG.sv_SE}/${id}.md`);
    assert.ok(saved.includes(swedish.other.address) && !saved.includes(english.other.address), `nothing is saved: ${saved}`);
  });
});
