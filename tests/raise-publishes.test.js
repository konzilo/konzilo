// A post saved by an API and waited for until visitors meet it (raise/lib/filled.js), as the raise and
// the exit test save one, by a stand-in site whose build never shows it: waited for as long as is said,
// since a site's first build of a thousand posts takes many minutes.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { publishes } from '../raise/lib/filled.js';

const site = { origin: { site: 'https://site.test', admin: 'https://cms.test', git: 'https://git.test' }, repository: 'site/source', get: async (address) => {
  const body = address.startsWith('https://cms.test/') ? { posts: [], coming: [] } : {};
  return { ok: true, status: 200, headers: new Headers(), text: async () => JSON.stringify(body), json: async () => body };
} };

test('waits for a saved post for as long as it is told, and then says which did not come', { timeout: 20_000 }, async () => {
  await assert.rejects(publishes(site, 'token t', 'Written after leaving', { within: 50 }), /articles\/[0-9a-f]{12}\.md is undefined, not live/);
});
