// A route a test puts in a page's way for a while (acceptance/lib/routes.js): taken away, it
// settles only once each request it took has been answered, and takes no request after.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { routed } from '../acceptance/lib/routes.js';

// A stand-in for a Playwright page, which hands each request to the handler last routed for it.
const page = () => {
  const routes = [];
  return {
    routes,
    route: async (url, handler) => routes.push({ url, handler }),
    unroute: async (url, handler) => routes.splice(routes.findIndex((one) => one.url === url && one.handler === handler), 1),
    ask: (url) => routes.findLast((one) => one.url === url)?.handler({ url }, { url }),
  };
};

test('takes a route away once the request it is answering has been answered', async () => {
  const target = page();
  const said = [];
  let answer;
  const route = await routed(target, '**/status', () => new Promise((go) => {
    answer = () => {
      said.push('answered');
      go();
    };
  }));
  void target.ask('**/status');
  await new Promise((go) => setImmediate(go));
  const off = route.off().then(() => said.push('off'));
  await new Promise((go) => setImmediate(go));
  assert.deepEqual(said, [], 'not off while it answers');
  answer();
  await off;
  assert.deepEqual(said, ['answered', 'off']);
  assert.equal(target.routes.length, 0);
});

test('settles where a handler failed, as Playwright says of it to the test', async () => {
  const target = page();
  const route = await routed(target, '**/status', async () => {
    throw new Error('the page was closed');
  });
  await assert.rejects(target.ask('**/status'), /the page was closed/);
  await route.off();
  assert.equal(target.routes.length, 0);
});
