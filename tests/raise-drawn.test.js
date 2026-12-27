// How a raise tells that a site's pages are drawn by the names Konzilo has now (raise/lib/drawn.js).

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { formerlyNamed } from '../raise/lib/drawn.js';

// A site that answers each address of `answers`, { address: [type, body] }.
const siteOf = (answers) => ({
  origin: { site: 'http://site' },
  get: async (address) => {
    const [type, body] = answers[new URL(address).pathname] ?? ['text/plain', ''];
    return new Response(body, { status: body === '' ? 404 : 200, headers: { 'content-type': type } });
  },
});
const MEETS = [{ address: '/' }, { address: '/hill/' }, { address: '/gone/' }, { address: '/hill.pdf' }];
const page = (name) => ['text/html; charset=utf-8', `<link rel="stylesheet" href="/_astro/a.css?v=1&amp;w"><p class="${name}" data-konzilo-form="kn-card">kn-card</p>`];

test('names each class and custom property of before on the pages it met and in their stylesheets', async () => {
  const pdf = ['application/pdf', '.kn-card'];
  assert.deepEqual(await formerlyNamed(siteOf({ '/': page('kz-form'), '/hill/': page('konzilo-form'), '/hill.pdf': pdf, '/_astro/a.css': ['text/css', '.kz-form { color: var(--kn-text); }'] }), MEETS), [
    'the page /hill/ has konzilo-form',
    'the stylesheet /_astro/a.css has --kn-text',
  ]);
  assert.deepEqual(await formerlyNamed(siteOf({ '/': page('kz-form'), '/hill/': page('site-form'), '/_astro/a.css': ['text/css', '.kz-form { color: red; }'] }), MEETS), []);
});

test('proves nothing of a site whose pages have no stylesheet', async () => {
  await assert.rejects(formerlyNamed(siteOf({ '/': ['text/html', '<p></p>'] }), MEETS), /no page the site shows has a stylesheet/);
});
