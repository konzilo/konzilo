// The start page an Admin chooses on a site in several languages (ADR 0033, ADR 0042): one choice,
// the post by its ID, in the main language's settings, and each language's start page the chosen
// post's translation in it, its file `start/<tag>.<type>.md`, at that language's prefix. A language
// whose translation cannot serve has the site's own start page, and the settings page says so.

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { run, sourcePost, written } from './lib/intake.js';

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
    assert.deepEqual(said(draft), ['the post chosen as the start page has no translation in sv-SE that can serve, so the site shows its own start page in sv-SE; publish the translation, or choose another']);
    assert.match(written(draft)['start/en-GB.page.md'], /title: "Welcome"/);
    assert.equal(written(draft)['start/sv-SE.page.md'], undefined);
  });

  test('a translation taken to a draft after it served leaves its language the site\'s own start page, and the post\'s address before leads nowhere new', () => {
    const draft = run({ ...files, [`pages/sv-SE/${ID}.md`]: swedish({ status: 'draft' }) }, site, { ledger: result.ledger });
    assert.deepEqual(said(draft), ['the post chosen as the start page has no translation in sv-SE that can serve, so the site shows its own start page in sv-SE; publish the translation, or choose another']);
    assert.equal(written(draft)['start/sv-SE.page.md'], undefined);
    assert.match(written(draft)['start/en-GB.page.md'], /title: "Welcome"/);
  });

  test('a translation deleted leaves its language the site\'s own start page, and the settings page says so', () => {
    const { [`pages/sv-SE/${ID}.md`]: _gone, ...rest } = files;
    const deleted = run(rest, site, { ledger: result.ledger });
    assert.deepEqual(said(deleted), ['the post chosen as the start page has no translation in sv-SE that can serve, so the site shows its own start page in sv-SE; publish the translation, or choose another']);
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
