// A library entry's file downloaded from its form (ADR 0063), in a site in Compose, by an Admin in
// each engine and an Editor in Chromium: one click on Download in an image library entry's form saves
// its original, and in a document library entry's its file, a PDF and an image the source keeps in
// Git LFS, each under its own name, its bytes those uploaded, read through Forgejo with the editor's
// own sign-in, beside its icon, drawn as Sveltia draws its own. The libraries' lists offer no
// download.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, describe, test } from 'node:test';

import { DRAWN, ENGINES, iconOf, openEditor, seeded, signIn } from './lib/editor.js';
import { makeSite } from './lib/site.js';
import { sharp } from '../tests/lib/images.js';
import { pdfOf } from '../tests/lib/pdf.js';

const USER = 'sveltia-cms.user';
const IMAGE = 'image-library/d1a000000001.json';
const PDF_ENTRY = 'document-library/d0c000000001.json';
const PNG_ENTRY = 'document-library/d0c000000002.json';

describe('a library entry\'s file, downloaded from its form', () => {
  let site;
  let token;
  const sessions = {};
  const originals = {};

  const get = async (url, init) => {
    try {
      return await fetch(url, init);
    } catch (error) {
      if (!['ECONNRESET', 'UND_ERR_SOCKET'].includes(error.cause?.code)) throw error;
      return fetch(url, init);
    }
  };
  const api = (path, init = {}) => get(`${site.origin.git}/api/v1${path}`, { ...init, headers: { authorization: `token ${token}`, ...(init.body ? { 'content-type': 'application/json' } : {}) } });
  // A file's blob in the source as Git holds it, a pointer where it is in LFS.
  const blobOf = async (path) => {
    const { sha } = await (await api(`/repos/${site.name}/source/contents/${path}`)).json();
    return Buffer.from((await (await api(`/repos/${site.name}/source/git/blobs/${sha}`)).json()).content, 'base64');
  };

  before(async () => {
    site = await makeSite({ name: `accept-download-${process.pid}`, people: 'anna:admin,ebba:editor' });
    site.up('--build');
    token = site.state('instance-token');
    originals['media/harbour-0123456789.webp'] = await sharp({ create: { width: 320, height: 200, channels: 3, background: '#2060a0' } }).webp({ quality: 80 }).toBuffer();
    originals['documents/annual-report-0123456789.pdf'] = pdfOf({ pages: 3 });
    originals['documents/price-chart-0123456789.png'] = await sharp({ create: { width: 64, height: 48, channels: 3, background: '#a02020' } }).png().toBuffer();
    const files = [
      [IMAGE, JSON.stringify({ src: '/media/harbour-0123456789.webp', alt: 'A harbour' })],
      [PDF_ENTRY, JSON.stringify({ title: 'Annual report', slug: 'annual-report', file: '/documents/annual-report-0123456789.pdf', pages: 3 })],
      [PNG_ENTRY, JSON.stringify({ title: 'Price chart', slug: 'price-chart', file: '/documents/price-chart-0123456789.png', pages: null })],
      ...Object.entries(originals),
    ];
    const saved = await api(`/repos/${site.name}/source/contents?sudo=anna`, {
      method: 'POST',
      body: JSON.stringify({ message: 'Add an image and two documents', files: files.map(([path, contents]) => ({ operation: 'create', path, content: Buffer.from(contents).toString('base64') })) }),
    });
    assert.ok(saved.ok, `the save: ${saved.status} ${await saved.text()}`);
    for (const login of ['anna', 'ebba']) {
      const session = await openEditor('chromium', site);
      try {
        await signIn(session, site, seeded(site, login));
        await session.page.getByText('Articles').first().waitFor({ timeout: 60_000 });
        sessions[login] = await session.page.evaluate((key) => localStorage.getItem(key), USER);
      } finally {
        await session.browser.close();
      }
    }
  }, { timeout: 1_200_000 });

  after(() => site?.remove());

  test('the source keeps each file in Git LFS', async () => {
    for (const path of Object.keys(originals)) assert.match((await blobOf(path)).toString(), /^version https:\/\/git-lfs\.github\.com\/spec\/v1\n/, path);
  });

  for (const engine of Object.keys(ENGINES)) {
    // An Editor's in Chromium alone: what a role may read is the service's (ADR 0014).
    for (const [login, role] of [['anna', 'an Admin'], ['ebba', 'an Editor']].filter(([who]) => who === 'anna' || engine === 'chromium')) {
      describe(`by ${role}, in ${engine}`, () => {
        let session;
        const page = () => session.page;
        const go = (hash) => page().evaluate((to) => {
          window.location.hash = to;
        }, hash);
        // What one click on Download in the field `key` of the entry `form` saves: its name and its
        // bytes.
        const downloaded = async (form, key) => {
          await go(`#/collections/${form}`);
          const download = page().locator(`.field[data-key-path="${key}"]`).getByRole('button', { name: 'Download', exact: true });
          await download.waitFor({ timeout: 60_000 });
          const [saved] = await Promise.all([page().waitForEvent('download', { timeout: 60_000 }), download.click()]);
          return { name: saved.suggestedFilename(), bytes: readFileSync(await saved.path()) };
        };

        before(async () => {
          session = await openEditor(engine, site);
          await page().evaluate(([key, user]) => localStorage.setItem(key, user), [USER, sessions[login]]);
          await page().reload();
          await page().getByText('Articles').first().waitFor({ timeout: 60_000 });
          // The reload stops what the first load was still reading, which Firefox and WebKit report;
          // what counts is what the downloads bring.
          session.seen.errors.length = 0;
        }, { timeout: 300_000 });

        after(() => session?.browser.close());

        test('draws its icon before its words, a glyph of Material Symbols, as Sveltia draws its own', { timeout: 120_000 }, async () => {
          await go('#/collections/image-library/entries/d1a000000001');
          const download = page().locator('.field[data-key-path="src"]').getByRole('button', { name: 'Download', exact: true });
          await download.waitFor({ timeout: 60_000 });
          assert.deepEqual(await iconOf(download), DRAWN);
        });

        test('saves an image\'s original under its name', { timeout: 120_000 }, async () => {
          const { name, bytes } = await downloaded('image-library/entries/d1a000000001', 'src');
          assert.equal(name, 'harbour-0123456789.webp');
          assert.ok(bytes.equals(originals['media/harbour-0123456789.webp']), 'the original, byte for byte');
        });

        test('saves a document\'s PDF and an image document\'s file under their names', { timeout: 120_000 }, async () => {
          let saved = await downloaded('document-library/entries/d0c000000001', 'file');
          assert.equal(saved.name, 'annual-report-0123456789.pdf');
          assert.ok(saved.bytes.equals(originals['documents/annual-report-0123456789.pdf']), 'the PDF, byte for byte');
          saved = await downloaded('document-library/entries/d0c000000002', 'file');
          assert.equal(saved.name, 'price-chart-0123456789.png');
          assert.ok(saved.bytes.equals(originals['documents/price-chart-0123456789.png']), 'the PNG, byte for byte');
        });

        test('offers no download in the libraries\' lists, and asked nothing outside the site', { timeout: 120_000 }, async () => {
          for (const [collection, title] of [['image-library', 'A harbour'], ['document-library', 'Annual report']]) {
            await go(`#/collections/${collection}`);
            await page().locator('[role=row]').filter({ hasText: title }).first().waitFor({ timeout: 30_000 });
            assert.equal(await page().getByRole('button', { name: 'Download', exact: true }).count(), 0, collection);
          }
          assert.deepEqual(session.seen.refused, []);
          assert.deepEqual(session.seen.outside, []);
          assert.deepEqual(session.seen.errors, []);
        });
      });
    }
  }
});
