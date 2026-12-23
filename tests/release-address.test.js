// How the release address is asked (ADR 0011): a page at a time, no further than what is asked for,
// and no sooner than it asks for, since GitHub answers 60 requests an hour from one address, and a
// server's update timer asks every five minutes.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { AddressSilence, listedReleases } from '../src/launcher/address.js';

const ADDRESS = 'https://releases.example/list';
const NOW = Date.UTC(2026, 11, 23, 12);
const listed = (version) => ({ tag_name: `v${version}`, assets: [`kntnt-konzilo-${version}.tgz`, `konzilo-compose-${version}.tgz`].flatMap((name) => [name, `${name}.sigstore.json`]).map((name) => ({ name, browser_download_url: `${ADDRESS}/${name}` })) });

// An address that lists `pages`, each the versions of one, and `asked`, the page of each request.
function address(pages) {
  const asked = [];
  const fetch = async (url) => {
    const page = Number(new URL(url).searchParams.get('page') ?? 1);
    asked.push(page);
    return new Response(JSON.stringify(pages[page - 1].map(listed)), { headers: page < pages.length ? { link: `<${ADDRESS}?page=${page + 1}>; rel="next"` } : {} });
  };
  return { asked, fetch };
}

test('reads no page after the first that holds what is asked for, and every page where nothing is said of that', async () => {
  const pages = [['1.5.0', '1.4.3'], ['1.4.2', '1.4.1'], ['1.4.0']];
  const some = address(pages);
  const { releases } = await listedReleases({ address: ADDRESS, fetch: some.fetch, enough: (so) => so.some(({ version }) => version === '1.4.2') });
  assert.deepEqual([releases.map(({ version }) => version), some.asked], [['1.5.0', '1.4.3', '1.4.2', '1.4.1'], [1, 2]]);
  const every = address(pages);
  await listedReleases({ address: ADDRESS, fetch: every.fetch });
  assert.deepEqual(every.asked, [1, 2, 3]);
});

test('says until when an address that turns a request away asks to be left alone', async () => {
  const until = async (status, headers) => {
    const error = await listedReleases({ address: ADDRESS, now: NOW, fetch: async () => new Response('{}', { status, headers }) }).then(() => null, (one) => one);
    assert.ok(error instanceof AddressSilence);
    assert.match(error.message, new RegExp(`it answered ${status}`));
    return error.until;
  };
  assert.equal(await until(429, { 'retry-after': '90' }), NOW + 90_000);
  assert.equal(await until(503, { 'retry-after': new Date(NOW + 60_000).toUTCString() }), NOW + 60_000);
  assert.equal(await until(403, { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(NOW / 1000 + 1200) }), NOW + 1_200_000);
  assert.equal(await until(403, { 'x-ratelimit-remaining': '12', 'x-ratelimit-reset': String(NOW / 1000 + 1200) }), null);
  assert.equal(await until(500, {}), null);
  assert.equal(await until(429, { 'retry-after': 'soon' }), null);
});
