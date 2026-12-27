// What a release answers by an address someone keeps, by its files and its redirects, which an
// update's trial is compared with the live site by (ADR 0013).

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, before, test } from 'node:test';

import { addressesIn, answersIn, lackingIn, rulesIn } from '../src/trial/addresses.js';

let folder;
let count = 0;
before(() => {
  folder = mkdtempSync(join(tmpdir(), `konzilo-trial-addresses-${process.pid}-`));
});
after(() => rmSync(folder, { recursive: true, force: true }));

function pagesWith(...files) {
  const pages = join(folder, `release-${(count += 1)}`, 'pages');
  for (const file of files) {
    mkdirSync(dirname(join(pages, file)), { recursive: true });
    writeFileSync(join(pages, file), 'x');
  }
  return pages;
}

test('gives each page and feed at its folder\'s address, and every other file at its own', () => {
  const pages = pagesWith('index.html', 'news/index.html', 'news/one/index.html', 'news/one.md', 'news/feed/index.rss', '404.html', 'sitemap.xml', 'robots.txt', 'llms.txt', 'documents/prices.pdf', 'files/café.zip', 'favicon.ico', '.well-known/security.txt');
  assert.deepEqual(addressesIn(pages), ['/', '/.well-known/security.txt', '/404.html', '/documents/prices.pdf', '/favicon.ico', '/files/café.zip', '/llms.txt', '/news/', '/news/feed/', '/news/one.md', '/news/one/', '/robots.txt', '/sitemap.xml']);
});

// Nobody keeps an address the next build may give another name.
test('leaves out what no one asks for by an address that stays', () => {
  const pages = pagesWith(
    'index.html',
    // The build's own files, named by what they hold.
    '_astro/card.Ca4fSUPt_2vz14C.webp', 'static/app.BqX3kd9_.js', 'static/logo-908319c58a.svg',
    // The core's own.
    '_konzilo/consent/en.js', '_konzilo/form-not-sent.html',
    // Parts of a sitemap, as many as its addresses need.
    'sitemap-1.xml', 'sitemap-12.xml',
  );
  assert.deepEqual(addressesIn(pages), ['/']);
  const kept = ['/files/report-2025final.pdf', '/images/icon-1024x1024.png', '/images/apple-touch-icon-precomposed.png', '/sitemap-news.xml'];
  assert.deepEqual(addressesIn(pagesWith(...kept.map((one) => one.slice(1)))), [...kept].sort());
});

test('reads the redirects of a release, and says whether they answer an address, by its query too', () => {
  const pages = pagesWith('index.html');
  assert.deepEqual(rulesIn(dirname(pages)), [], 'a release with none');
  writeFileSync(join(dirname(pages), '_redirects'), '/old/ /new/ 301\n/p?id=12 /new/ 301\n/caf%C3%A9/ /new/ 302\n/gone/ 410\n/never/ 404\n^/news/([0-9]+)$ /news/$1/ 301\n');
  const rules = rulesIn(dirname(pages));
  assert.deepEqual(rules.slice(0, 4), [{ from: '/old/', to: '/new/', status: '301' }, { from: '/p?id=12', to: '/new/', status: '301' }, { from: '/caf%C3%A9/', to: '/new/', status: '302' }, { from: '/gone/', status: '410' }]);
  const answers = answersIn(rules);
  for (const path of ['/old/', '/old', '/gone/', '/news/12', '/café/', '/caf%C3%A9/']) assert.equal(answers(path), true, path);
  for (const path of ['/never/', '/p', '/other/', '/news/one']) assert.equal(answers(path), false, path);
  assert.deepEqual([answers('/p', 'id=12'), answers('/p', 'id=13'), answers('/old/', 'id=13')], [true, false, true]);
});

test('says which of some addresses a release neither has nor answers, a redirect\'s and a pattern\'s among them', () => {
  const pages = pagesWith('index.html', 'news/index.html', 'files/café.zip');
  writeFileSync(join(dirname(pages), '_redirects'), '/old/ /news/ 301\n/p?id=12 /news/ 301\n^/a/([0-9]+)$ /news/$1/ 301\n');
  assert.deepEqual(lackingIn(pages, ['/news/', '/files/café.zip', '/old/', '/p?id=12', '/a/7', '^/a/([0-9]+)$']), []);
  assert.deepEqual(lackingIn(pages, ['/calendar/january/', '/news/', '/p?id=13', '^/b/(.*)$']), ['/calendar/january/', '/p?id=13', '^/b/(.*)$']);
});
