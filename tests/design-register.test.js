// The *Design* page in the editor's menu (ADR 0100): put there once the service tells the one signed in
// which design the site has, which it tells an Admin alone, so that neither an Editor nor a Reviewer
// has a way to the page.

import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';

registerHooks({
  load: (url, context, next) => (url.endsWith('.css') ? { format: 'module', source: '', shortCircuit: true } : next(url, context)),
});
const { registerDesign } = await import('../src/cms/design/register.js');

test('the page is put in the menu for an Admin alone', async () => {
  const registered = [];
  const answers = { 'token ebba': 403, 'token rut': 401, 'token anna': 200 };
  const ask = async (address, { headers }) => new Response(JSON.stringify({ now: { standard: true }, before: null, build: null, most: 1 }), { status: answers[headers.authorization] });
  let signedIn = 'token ebba';
  const looks = [];
  registerDesign({ registerCustomPage: (page) => registered.push(page) }, { credential: () => signedIn, ask, later: (look) => looks.push(look) });
  const next = async () => {
    for (let turn = 0; turn < 20 && looks.length === 0; turn += 1) await new Promise(setImmediate);
    await looks.shift()?.();
  };
  for (const who of ['token rut', 'token anna']) {
    signedIn = who;
    await next();
    if (who === 'token rut') assert.deepEqual(registered, []);
  }
  await next();
  assert.deepEqual(registered.map(({ id, label }) => [id, label]), [['design', 'Design']]);
  assert.equal(typeof registered[0].component, 'function');
});
