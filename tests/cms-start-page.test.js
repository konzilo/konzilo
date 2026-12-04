// The check at Save of the start page an Admin chooses on a site in several languages (ADR 0033,
// ADR 0042): refused until the chosen page has a source file in every language, whatever its
// status, naming the languages it lacks.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { cmsConfig } from '../src/cms/config.js';
import { lackingTranslations, languageNamed, startPageChoice } from '../src/cms/start-page/check.js';
import { siteDescription } from '../src/site-description.js';
import { declared, twoLanguages } from './lib/two-languages.js';

const place = { forgejo: 'http://localhost:4403', repository: 'lantern/source', clientId: 'the-client', site: 'http://localhost:4401' };

test('looks for a translation of the chosen page in each language\'s folder of the pages, the main language\'s first', () => {
  assert.deepEqual(startPageChoice(cmsConfig(twoLanguages(), place)), { folder: 'pages', locales: ['en-GB', 'sv-SE'] });
});

test('checks nothing on a site in one language', () => {
  const one = declared();
  delete one.languages;
  one.language = 'en_GB';
  for (const type of [...Object.values(one.types), ...Object.values(one.taxonomies ?? {})]) if (type.address && typeof type.address === 'object') type.address = type.address.en_GB;
  assert.equal(startPageChoice(cmsConfig(siteDescription(one), place)), null);
});

test('names each language in which the chosen page has no source file, and none where it has one in each', async () => {
  const choice = { folder: 'pages', locales: ['en-GB', 'sv-SE'] };
  const folders = { 'pages/en-GB': ['b04b12f03adf.md', 'aaaaaaaaaaaa.md'], 'pages/sv-SE': ['b04b12f03adf.md'] };
  const namesIn = async (folder) => folders[folder] ?? null;
  assert.deepEqual(await lackingTranslations('b04b12f03adf', choice, namesIn), []);
  assert.deepEqual(await lackingTranslations('aaaaaaaaaaaa', choice, namesIn), ['sv-SE']);
  assert.deepEqual(await lackingTranslations('none00000000', choice, namesIn), ['en-GB', 'sv-SE']);
  assert.deepEqual(await lackingTranslations('b04b12f03adf', choice, async (folder) => (folder === 'pages/sv-SE' ? null : folders[folder])), ['sv-SE'], 'a language with no folder at all');
});

test('names a language as a reader of the editor\'s language knows it, by its whole tag only where another of the site\'s shares its language', () => {
  assert.equal(languageNamed('sv-SE', ['en-GB', 'sv-SE'], 'en-GB'), 'Swedish');
  assert.equal(languageNamed('sv-SE', ['en-GB', 'sv-SE'], 'sv-SE'), 'svenska');
  assert.equal(languageNamed('en-US', ['en-GB', 'en-US'], 'en-GB'), 'American English');
});
