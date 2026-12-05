// The *Sources* page in the editor's menu (ADR 0079): put there once the service gives the one
// signed in the sources, which it gives an Admin alone, so that an Editor has no way to the page;
// asked again once the browser holds another sign-in, and after a while where it could not tell.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { registerSources } from '../src/cms/sources/register.js';

test('the page is put in the menu for an Admin alone, the service asked again for each sign-in', async () => {
  const registered = [];
  const CMS = { registerCustomPage: (page) => registered.push(page) };
  const asked = [];
  const answers = { 'token ebba': 403, 'token anna': 200, 'token down': 500 };
  const ask = async (address, { headers }) => {
    asked.push(headers.authorization);
    const status = answers[headers.authorization];
    return { ok: status < 400, status, json: async () => ({ sources: [] }) };
  };
  let signedIn = null;
  const looks = [];
  const later = (look, ms) => looks.push({ look, ms });
  const next = async () => {
    const { look, ms } = looks.shift();
    await look();
    return ms;
  };
  registerSources(CMS, { timeZone: 'Europe/Stockholm', credential: () => signedIn, ask, later });
  await new Promise(setImmediate);
  assert.deepEqual(asked, [], 'nothing asked before a sign-in');
  signedIn = 'token ebba';
  await next();
  await next();
  assert.deepEqual(asked, ['token ebba'], 'an Editor is asked about once');
  assert.deepEqual(registered, [], 'and has no way to the page');
  signedIn = 'token down';
  await next();
  assert.equal(looks[0].ms, 30_000, 'a service that cannot tell is asked again after a while');
  signedIn = 'token anna';
  await next();
  assert.deepEqual(asked, ['token ebba', 'token down', 'token anna']);
  assert.deepEqual(registered.map(({ id, label, icon }) => ({ id, label, icon })), [{ id: 'sources', label: 'Sources', icon: 'database' }]);
  assert.equal(typeof registered[0].component, 'function');
  assert.equal(looks.length, 0, 'and nothing is looked at after');
});
