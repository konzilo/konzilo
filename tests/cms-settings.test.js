// A setting with a default in the editor (ADR 0033): its field shows the default while the
// settings file holds no value, and choosing the default again leaves the file with none, so that
// a default the core changes reaches the site. A translated setting given once keeps its value
// through a save, as each language's. The settings the page saves are brought through the core's
// own migration steps first, so that a form opened over settings in an older shape saves them in
// the code's.

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { fromJS } from 'immutable';

import { cmsConfig } from '../src/cms/config.js';
import { keptGivenOnce, translatedPaths } from '../src/cms/settings/given-once.js';
import { registerCoreSteps } from '../src/cms/settings/register.js';
import { keptValue, shownValue } from '../src/cms/settings/value.js';
import { twoLanguages } from './lib/two-languages.js';

test('shows the default while the setting holds no value, and what it holds otherwise', () => {
  for (const none of [undefined, null, '']) {
    assert.equal(shownValue(none, true), true);
    assert.equal(shownValue(none, 90), 90);
    assert.equal(shownValue(none, 'The summary'), 'The summary');
  }
  assert.equal(shownValue(false, true), false, 'a switch turned off is off');
  assert.equal(shownValue(0, 90), 0);
  assert.equal(shownValue(30, 90), 30);
  assert.equal(shownValue('The whole text', 'The summary'), 'The whole text');
});

test('leaves the setting with no value when its default is chosen again, or when it is emptied, and keeps any other', () => {
  assert.equal(keptValue(true, true), '');
  assert.equal(keptValue(90, 90), '');
  assert.equal(keptValue('–', '–'), '');
  assert.equal(keptValue(false, true), false);
  assert.equal(keptValue(30, 90), 30);
  assert.equal(keptValue('|', '–'), '|');
  for (const none of [undefined, null, '']) assert.equal(keptValue(none, 90), '', 'the default again, as the site would have it');
});

// A translated setting a settings file gives once, as a plain value, is every language's (the
// intake's), as files saved before it was written per language hold it; Sveltia drops such a value
// from its form, so a save keeps it from the source as it stands, as each language's, which the
// page then draws in each (given-once.js).
describe('a translated setting given once', () => {
  const declared = cmsConfig(twoLanguages(), { forgejo: 'http://localhost:4403', repository: 'lantern/source', clientId: 'the-client', site: 'http://localhost:4401' });
  const fields = declared.collections.find((one) => one.name === 'settings').files[0].fields;
  const paths = translatedPaths(fields);

  test('is found by its path among the settings page\'s fields, the site\'s own and the core\'s', () => {
    const names = paths.map(({ path }) => path.join('.'));
    for (const name of ['footerText', 'search.publisher.locality', 'search.publisher.tradeRegister', 'search.publisher.supervisoryAuthority', 'consent.bannerTitle']) assert.ok(names.includes(name), name);
    for (const name of ['title', 'search.publisher.name', 'search.publisher.street', 'search.publisher.country']) assert.equal(names.includes(name), false, name);
  });

  test('is kept as each language\'s the form leaves empty, every language\'s where it gives the setting nothing', () => {
    const stored = { search: { publisher: { name: 'Lyktgillet', locality: 'Göteborg', tradeRegister: 'Bolagsverket', supervisoryAuthority: { en_GB: 'The Harbour Authority' } } } };
    const data = { search: { publisher: { name: 'Lyktgillet', locality: { sv_SE: 'Göteborg', en_GB: '' }, tradeRegister: { sv_SE: 'Bolagsverkets handelsregister' }, supervisoryAuthority: { en_GB: 'The Harbour Authority' } } } };
    assert.deepEqual(keptGivenOnce(data, stored, paths), [
      [['search', 'publisher', 'tradeRegister', 'en_GB'], 'Bolagsverket'],
      [['search', 'publisher', 'locality', 'en_GB'], 'Göteborg'],
    ]);
  });

  test('keeps nothing where the source gives each language its own, or none', () => {
    const data = { search: { publisher: {} } };
    assert.deepEqual(keptGivenOnce(data, { search: { publisher: { locality: { en_GB: 'Gothenburg' } } } }, paths), []);
    assert.deepEqual(keptGivenOnce(data, null, paths), []);
    assert.deepEqual(keptGivenOnce(data, { search: { publisher: { locality: '  ' } } }, paths), [], 'an empty text is none');
  });
});

// The core's own migration steps (migrations/core-settings.js) at a save of the settings page: they
// need no record, and tell by the settings themselves whether there is anything to bring forward,
// so the page runs them itself, and never asks the service for them, nor refuses a save for them.
describe('the settings page\'s save through the core\'s steps', () => {
  const LANGUAGES = [{ locale: 'en_GB', tag: 'en-GB' }, { locale: 'sv_SE', tag: 'sv-SE' }];
  const handlerOf = (languages = LANGUAGES) => {
    const handlers = {};
    registerCoreSteps({ registerEventListener: ({ name, handler }) => { handlers[name] = handler; } }, languages);
    return handlers.preSave;
  };
  const saved = async (data, path = 'settings.json') => {
    const made = await handlerOf()({ entry: fromJS({ path, data, i18n: {} }) });
    return made === undefined ? undefined : made.get('data').toJS();
  };

  test('brings a publisher\'s country written in each language to its code, where it stood', async () => {
    const data = await saved({ title: 'Lanterns', search: { publisher: { name: 'Lyktgillet AB', country: { en_GB: 'Sweden', sv_SE: 'Sverige' }, email: 'hej@lyktgillet.example' } } });
    assert.deepEqual(Object.entries(data.search.publisher), [['name', 'Lyktgillet AB'], ['country', 'SE'], ['email', 'hej@lyktgillet.example']]);
    assert.equal(data.title, 'Lanterns');
  });

  test('leaves the country empty where the step cannot tell which country a name is, and saves', async () => {
    assert.deepEqual(await saved({ search: { publisher: { name: 'Lyktgillet AB', country: { sv_SE: 'Lyktland' } } } }), { search: { publisher: { name: 'Lyktgillet AB' } } });
  });

  test('leaves settings in the code\'s shape, and any other file, as they are', async () => {
    assert.equal(await saved({ search: { publisher: { name: 'Lyktgillet AB', country: 'SE' } } }), undefined);
    assert.equal(await saved({ search: { publisher: { country: { en_GB: 'Sweden' } } } }, 'articles/aaaaaaaaaaaa.md'), undefined);
  });
});
