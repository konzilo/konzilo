// A refusal at Save names the language it is about on a site in several languages, the main
// language's too, as the editor's switcher names it, so that an editor with two forms side by side
// knows which pane to change (ADR 0064); a site in one language names none.

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { refusalAtSave } from '../src/cms/body/pre-save.js';
import { refusalsList } from '../src/cms/form-refusals/list.js';
import { emptyAtSave } from '../src/cms/groups/at-save.js';
import { aboutLanguage } from '../src/cms/refusals.js';

// An entry as Sveltia hands one to `preSave`, published in each language: its own data, the main
// language's unless it has no file, at `path`, and each other language's under `i18n`.
const entry = ({ path, body, others = {} }) => {
  const data = (text) => ({ get: (key) => (key === 'data' ? { status: 'published', body: text } : undefined) });
  const held = { path, data: data(body).get('data'), i18n: new Map(Object.entries(others).map(([locale, text]) => [locale, data(text)])) };
  return { get: (key) => held[key] };
};
const HEADING = 'this kind of post cannot hold a heading; take it out, or ask the site’s developer to allow it';
const body = { elements: [], forms: [], editable: [] };
// The site's languages, as the editor's configuration has them.
const I18N = { default_locale: 'en-GB', locales: ['en-GB', 'sv-SE'] };
// The refusal's reason, one refusal a line, by a list of refusals no preview answers into.
const refusalOf = async (...given) => (await refusalAtSave(...given, refusalsList())).reason;

describe('a refusal at Save names its language', () => {
  test('on a site in several, each body\'s refusal by its language, the main language\'s among them', async () => {
    const both = entry({ path: 'articles/en-GB/a1b2c3d4e5f6.md', body: '# Big\n', others: { 'sv-SE': '# Stor\n' } });
    assert.equal(await refusalOf(both, { ...body, i18n: I18N }), `English (UK): Block 1: ${HEADING}\nSwedish (Sweden): Block 1: ${HEADING}`);
  });

  test('takes the entry\'s own data as the language of its file, where the main language has none', async () => {
    const swedishAlone = entry({ path: 'articles/sv-SE/a1b2c3d4e5f6.md', body: '# Stor\n' });
    assert.equal(await refusalOf(swedishAlone, { ...body, i18n: I18N }), `Swedish (Sweden): Block 1: ${HEADING}`);
  });

  test('on a site in one language, names none', async () => {
    assert.equal(await refusalOf(entry({ path: 'articles/a1b2c3d4e5f6.md', body: '# Big\n' }), { ...body, i18n: null }), `Block 1: ${HEADING}`);
    assert.equal(aboutLanguage(null, 'Title needs to be filled in.'), 'Title needs to be filled in.');
  });

  // A group's required field left empty, in an entry as Sveltia hands one, its values as plain
  // objects, which the check reads as it reads Sveltia's.
  const named = ({ path, title, others = {} }) => ({
    get: (key) => (key === 'path' ? path : key === 'i18n' ? new Map(Object.keys(others).map((locale) => [locale, {}])) : undefined),
    getIn: (keys) => {
      if (keys.join('/') === 'data/parts') return { title };
      if (keys[0] === 'i18n' && keys.slice(2).join('/') === 'data/parts' && Object.hasOwn(others, keys[1])) return { title: others[keys[1]] };
      return undefined;
    },
  });
  const PARTS = [{ name: 'parts', i18n: true, fields: [{ name: 'title', label: 'Title', required: true }] }];

  test('names each language a group\'s required field is left empty in, the main language\'s too', () => {
    const entry = named({ path: 'articles/en-GB/a1b2c3d4e5f6.md', title: '', others: { 'sv-SE': '' } });
    assert.equal(emptyAtSave(entry, PARTS, I18N), 'English (UK): Title needs to be filled in.\nSwedish (Sweden): Title needs to be filled in.');
    assert.equal(emptyAtSave(named({ path: 'articles/en-GB/a1b2c3d4e5f6.md', title: 'Lamps', others: { 'sv-SE': '' } }), PARTS, I18N), 'Swedish (Sweden): Title needs to be filled in.');
    assert.equal(emptyAtSave(named({ path: 'articles/en-GB/a1b2c3d4e5f6.md', title: 'Lamps', others: { 'sv-SE': 'Lyktor' } }), PARTS, I18N), null);
  });

  // Sveltia reads `translate` as it reads `true`, and so does every check of the core's.
  test('checks a group written in each language in each, whether its i18n says true or translate', () => {
    const translate = [{ ...PARTS[0], i18n: 'translate' }];
    assert.equal(emptyAtSave(named({ path: 'articles/en-GB/a1b2c3d4e5f6.md', title: 'Lamps', others: { 'sv-SE': '' } }), translate, I18N), 'Swedish (Sweden): Title needs to be filled in.');
  });

  test('names no language for a group\'s required field on a site in one, nor for an entry held in no language', () => {
    assert.equal(emptyAtSave(named({ path: 'articles/a1b2c3d4e5f6.md', title: '' }), PARTS, null), 'Title needs to be filled in.');
    assert.equal(emptyAtSave(named({ path: 'images/a1b2c3d4e5f6.json', title: '' }), PARTS, I18N), 'Title needs to be filled in.');
  });

  test('names a language by its name in the interface language, standing first', () => {
    assert.equal(aboutLanguage('sv-SE', 'Title needs to be filled in.'), 'Swedish (Sweden): Title needs to be filled in.');
  });
});
