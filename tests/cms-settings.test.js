// A setting with a default in the editor (ADR 0033): its field shows the default while the
// settings file holds no value, and choosing the default again leaves the file with none, so that
// a default the core changes reaches the site (a translated setting given once:
// tests/cms-given-once.test.js). The settings the page saves are brought through the core's
// own migration steps first, so that a form opened over settings in an older shape saves them in
// the code's.

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { fromJS } from 'immutable';

import { registerCoreSteps } from '../src/cms/settings/register.js';
import { keptValue, shownValue } from '../src/cms/settings/value.js';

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
