// A form opened before the site's code changed (ADR 0091): at Save it asks the service which
// migration step the code in use has reached, and where that is past its own code's, what it saves,
// in each language, is brought through the steps after its own before Sveltia writes it, and its
// editor is asked to reload; one whose code is the code in use saves as it is.

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { fromJS } from 'immutable';

import { broughtForward } from '../src/cms/steps/forward.js';

// An entry as Sveltia hands one to `preSave`.
const entryOf = ({ path, data, i18n = {} }) => fromJS({ path, data, i18n: Object.fromEntries(Object.entries(i18n).map(([locale, one]) => [locale, { data: one }])) });

// The service, as a stand-in: the last step of the code in use, and what it brings forward.
const serviceOf = ({ step, answer = (body) => ({ status: 200, body: { files: body.files.map(({ path, content }) => ({ path, content: { ...content, title: content.title.toUpperCase() } })) } }) }) => {
  const asked = [];
  const ask = async (address, init) => {
    asked.push({ address, method: init.method ?? 'GET', authorization: init.headers.authorization, body: init.body ? JSON.parse(init.body) : null });
    const { status, body } = init.method === 'POST' ? answer(JSON.parse(init.body)) : { status: 200, body: { step } };
    return { ok: status < 400, status, json: async () => body };
  };
  return { asked, ask };
};

describe('a form\'s save across a change of the site\'s code', () => {
  test('is left as it is where the form\'s code is the code in use', async () => {
    const { asked, ask } = serviceOf({ step: 2 });
    const entry = entryOf({ path: 'articles/aaaaaaaaaaaa.md', data: { title: 'Lamps', body: '' } });
    assert.equal(await broughtForward(entry, { own: 2, ask, credential: () => 'token mine' }), null);
    assert.deepEqual(asked.map(({ address, method }) => [address, method]), [['/_konzilo/steps', 'GET']]);
  });

  test('is brought through the steps after the form\'s own code\'s, in each language, before it is saved', async () => {
    const { asked, ask } = serviceOf({ step: 3 });
    const entry = entryOf({ path: 'articles/en-GB/aaaaaaaaaaaa.md', data: { title: 'Lamps', body: 'Text.' }, i18n: { 'sv-SE': { title: 'Lyktor', body: 'Text.' } } });
    const brought = await broughtForward(entry, { own: 1, ask, credential: () => 'token mine' });
    assert.deepEqual(asked[1], {
      address: '/_konzilo/steps',
      method: 'POST',
      authorization: 'token mine',
      body: { from: 1, files: [{ path: 'articles/en-GB/aaaaaaaaaaaa.md', content: { title: 'Lamps', body: 'Text.' } }, { path: 'articles/sv-SE/aaaaaaaaaaaa.md', content: { title: 'Lyktor', body: 'Text.' } }] },
    });
    assert.deepEqual(brought.toJS().data, { title: 'LAMPS', body: 'Text.' });
    assert.deepEqual(brought.toJS().i18n['sv-SE'].data, { title: 'LYKTOR', body: 'Text.' });
  });

  test('is refused, naming the step, where a step cannot bring it forward', async () => {
    const { ask } = serviceOf({ step: 2, answer: () => ({ status: 422, body: { failed: { step: '0002-split', file: 'articles/aaaaaaaaaaaa.md', message: 'cannot' } } }) });
    const entry = entryOf({ path: 'articles/aaaaaaaaaaaa.md', data: { title: 'Lamps', body: '' } });
    await assert.rejects(broughtForward(entry, { own: 1, ask, credential: () => 'token mine' }), (error) => error.refusal?.name === 'steps.notBrought' && error.refusal.values.step === '0002-split');
  });

  test('saves as it is where the service cannot say which step the code has reached', async () => {
    const ask = async () => {
      throw new Error('offline');
    };
    const entry = entryOf({ path: 'articles/aaaaaaaaaaaa.md', data: { title: 'Lamps', body: '' } });
    assert.equal(await broughtForward(entry, { own: 1, ask, credential: () => 'token mine' }), null);
  });
});
