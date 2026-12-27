// The editor's pages that are an Admin's alone in its menu (ADR 0079, ADR 0100): put there once the
// service says that the one signed in is an Admin, so that an Editor has no way to them; asked again
// once the browser holds another sign-in, and after a while where the service could not tell.

import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';

registerHooks({
  load: (url, context, next) => (url.endsWith('.css') ? { format: 'module', source: '', shortCircuit: true } : next(url, context)),
});
const { onceAdmin } = await import('../src/cms/admin-menu.js');
const { registerDesign } = await import('../src/cms/design/register.js');
const { registerSources } = await import('../src/cms/sources/register.js');

test('the pages are put in the menu for an Admin alone, the service asked again for each sign-in', async () => {
  const registered = [];
  const CMS = { registerCustomPage: (page) => registered.push(page) };
  const asked = [];
  const answers = { 'token ebba': { admin: false }, 'token anna': { admin: true } };
  const ask = async (address, { headers }) => {
    asked.push([address, headers.authorization]);
    const answer = answers[headers.authorization];
    return new Response(JSON.stringify(answer ?? {}), { status: answer ? 200 : 502 });
  };
  let signedIn = null;
  const looks = [];
  const next = async () => {
    const { look, ms } = looks.shift();
    await look();
    return ms;
  };
  onceAdmin(() => {
    registerSources(CMS, { timeZone: 'Europe/Stockholm' });
    registerDesign(CMS, { timeZone: 'Europe/Stockholm' });
  }, { credential: () => signedIn, ask, later: (look, ms) => looks.push({ look, ms }) });
  await new Promise(setImmediate);
  assert.deepEqual(asked, [], 'nothing asked before a sign-in');
  signedIn = 'token ebba';
  await next();
  await next();
  assert.deepEqual(asked, [['/_konzilo/is-admin', 'token ebba']], 'an Editor is asked about once');
  assert.deepEqual(registered, [], 'and has no way to the pages');
  signedIn = 'token down';
  await next();
  assert.equal(looks[0].ms, 30_000, 'a service that cannot tell is asked again after a while');
  signedIn = 'token anna';
  await next();
  assert.deepEqual(asked.map(([, who]) => who), ['token ebba', 'token down', 'token anna']);
  assert.deepEqual(registered.map(({ id, label, icon }) => ({ id, label, icon })), [{ id: 'sources', label: 'Sources', icon: 'database' }, { id: 'design', label: 'Design', icon: 'palette' }]);
  for (const { component } of registered) assert.equal(typeof component, 'function');
  assert.equal(looks.length, 0, 'and nothing is looked at after');
});
