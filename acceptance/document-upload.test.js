// A PDF uploaded into the document library (ADR 0063), in a real browser of each engine, alone on a
// page with no Sveltia and no Compose, under the admin host's policy: PDF.js counts its pages and
// draws its first page, which becomes a WebP cover beside it; a JPEG, a PNG or a WebP is added as
// it is, with no page count and no cover; a file of any other type, and one over 100 MB, is refused
// before anything is added, as is a corrected file of another type than the document's; a corrected
// PDF draws a new cover, and keeps one the editor chose, saying so. What arrives is read with sharp.
// Compose has the upload through Forgejo.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, describe, test } from 'node:test';

import { ENGINES } from './lib/editor.js';
import { openFieldPage } from './lib/field-page.js';
import { sharp } from '../tests/lib/images.js';
import { pdfOf } from '../tests/lib/pdf.js';

const BLUE = [0.2, 0.4, 0.8];
const RED = [0.8, 0.1, 0.1];
const near = (seen, wanted, by = 6) => seen.every((value, at) => Math.abs(value - wanted[at]) <= by);
const middleOf = async (bytes) => {
  const { data, info } = await sharp(bytes).raw().toBuffer({ resolveWithObject: true });
  const at = (Math.floor(info.height / 2) * info.width + Math.floor(info.width / 2)) * info.channels;
  return { size: [info.width, info.height], colour: [...data.subarray(at, at + 3)] };
};

for (const [name, engine] of Object.entries(ENGINES)) {
  describe(`a document uploaded into the document library, in ${name}`, () => {
    let site;
    let page;
    let seen;

    const call = (method, ...args) => page.evaluate(([one, values]) => globalThis.documentPage[one](...values), [method, args]);
    const fileField = () => page.locator('.the-document-file');
    const coverField = () => page.locator('.the-document-cover');
    const record = () => call('record');
    const until = (check) => page.waitForFunction(check, null, { timeout: 60_000 });

    before(async () => {
      site = await openFieldPage({ engine });
      ({ page, seen } = await site.newPage());
    }, { timeout: 120_000 });

    after(() => site?.close());

    test('has its pages counted, and its first page made a WebP cover beside it', async () => {
      await call('open');
      const pdf = pdfOf({ pages: 3, first: BLUE });
      await fileField().locator('input[type=file]').setInputFiles({ name: 'Annual report 2026.pdf', mimeType: 'application/pdf', buffer: pdf });
      await until(() => globalThis.documentPage.record().covers.length === 1);
      const { added, files, covers, pages } = await record();
      assert.deepEqual(added.map(({ into, type }) => [into, type]), [['file', 'application/pdf'], ['cover', 'image/webp']]);
      assert.match(added[0].name, /^annual-report-2026-[0-9a-f]{10}\.pdf$/, 'named as an uploaded original is');
      assert.ok(Buffer.from(added[0].bytes, 'base64').equals(pdf), 'the PDF as it was chosen');
      assert.match(added[1].name, /^annual-report-2026-[0-9a-f]{10}\.webp$/);
      assert.deepEqual(pages, [3]);
      assert.equal(files.length, 1);
      assert.match(files[0], /^blob:/);
      assert.equal(covers.length, 1);
      assert.match(covers[0].src, /^blob:/);
      assert.equal(covers[0].own, undefined);
      assert.equal(covers[0].alt, undefined, 'its alt text empty');
      const cover = await middleOf(Buffer.from(added[1].bytes, 'base64'));
      assert.deepEqual(cover.size, [Math.round(595 * 1600 / 842), 1600], 'drawn at the upload\'s longest side');
      assert.ok(near(cover.colour, BLUE.map((one) => Math.round(one * 255))), `the first page's colour, not ${cover.colour}`);
      assert.match(await fileField().textContent(), /3 pages/);
      assert.match(await coverField().textContent(), /Made from the first page/);
      assert.deepEqual(seen.errors, []);
      assert.deepEqual(seen.refused, []);
    });

    test('adds an image file as it is, unconverted, with no page count and no cover', async () => {
      await call('open');
      const photo = await sharp({ create: { width: 640, height: 480, channels: 3, background: '#2060a0' } }).png().toBuffer();
      await fileField().locator('input[type=file]').setInputFiles({ name: 'Price chart.png', mimeType: 'image/png', buffer: photo });
      await until(() => globalThis.documentPage.record().files.length === 1);
      const { added, files, covers, pages } = await record();
      assert.deepEqual(added.map(({ into, type }) => [into, type]), [['file', 'image/png']]);
      assert.match(added[0].name, /^price-chart-[0-9a-f]{10}\.png$/, 'named as an uploaded original is, ending in its type');
      assert.ok(Buffer.from(added[0].bytes, 'base64').equals(photo), 'the image as it was chosen, unconverted');
      assert.match(files[0], /^blob:/);
      assert.deepEqual(pages, [null]);
      assert.deepEqual(covers, [], 'no cover, of which there was none');
      assert.match(await fileField().textContent(), /PNG/);
      assert.doesNotMatch(await fileField().textContent(), /page/);
      assert.equal(await coverField().locator('.konzilo-document-cover').isHidden(), true, 'and no cover field');
      assert.deepEqual(seen.errors, []);
      assert.deepEqual(seen.refused, []);
    });

    test('takes a corrected image of its own type, and refuses one of another type', async () => {
      await call('open', { value: '/documents/price-chart-0123456789.webp' });
      assert.equal(await coverField().locator('.konzilo-document-cover').isHidden(), true, 'an image document has no cover field');
      const png = await sharp({ create: { width: 64, height: 64, channels: 3, background: '#a02020' } }).png().toBuffer();
      await fileField().locator('input[type=file]').setInputFiles({ name: 'Price chart.png', mimeType: 'image/png', buffer: png });
      await fileField().getByRole('alert').filter({ hasText: 'A corrected file keeps the document’s type, since its address ends in it, and this file is a PNG, not a WebP.' }).waitFor();
      const webp = await sharp({ create: { width: 64, height: 64, channels: 3, background: '#a02020' } }).webp().toBuffer();
      await fileField().locator('input[type=file]').setInputFiles({ name: 'Price chart.webp', mimeType: 'image/webp', buffer: webp });
      await until(() => globalThis.documentPage.record().files.length === 1);
      const { added } = await record();
      assert.deepEqual(added.map(({ into, type }) => [into, type]), [['file', 'image/webp']]);
      assert.ok(Buffer.from(added[0].bytes, 'base64').equals(webp));
    });

    test('refuses a file of no type the site takes, and one over 100 MB, before anything is added', async () => {
      await call('open');
      await call('choose', { head: '<!doctype html>', name: 'report.pdf' });
      await fileField().getByRole('alert').filter({ hasText: 'The file is of none of the types the site takes as a document: PDF, JPEG, PNG and WebP.' }).waitFor();
      await call('choose', { size: 100_000_001 });
      await fileField().getByRole('alert').filter({ hasText: /^The file is larger than the 100\sMB the site takes\.$/ }).waitFor();
      const { added, files, pages } = await record();
      assert.deepEqual([added, files, pages], [[], [], []]);
    });

    test('draws a new cover for a corrected file, and keeps the editor\'s own, saying so', async () => {
      await call('open', { value: '/documents/annual-report-0123456789.pdf', pages: 48, cover: { src: '/media/annual-report-aaaaaaaaaa.webp', alt: 'The cover' } });
      assert.match(await fileField().textContent(), /annual-report-0123456789\.pdf.*48 pages/);
      const correct = fileField().getByRole('button', { name: 'Choose a corrected file…' });
      assert.equal(await correct.isVisible(), true);
      await fileField().locator('input[type=file]').setInputFiles({ name: 'Annual report 2026.pdf', mimeType: 'application/pdf', buffer: pdfOf({ pages: 1, first: RED }) });
      await until(() => globalThis.documentPage.record().covers.length === 1);
      let { covers, pages, added } = await record();
      assert.deepEqual(pages, [1]);
      assert.match(covers[0].src, /^blob:/, 'a new cover, of the new first page');
      assert.equal(covers[0].alt, 'The cover', 'its alt text kept');
      assert.ok(near((await middleOf(Buffer.from(added[1].bytes, 'base64'))).colour, RED.map((one) => Math.round(one * 255))));

      await call('open', { value: '/documents/annual-report-0123456789.pdf', pages: 48, cover: { src: '/media/my-own-cover-bbbbbbbbbb.webp', own: true } });
      await fileField().locator('input[type=file]').setInputFiles({ name: 'Annual report 2026.pdf', mimeType: 'application/pdf', buffer: pdfOf({ pages: 2, first: RED }) });
      await coverField().getByRole('status').filter({ hasText: 'Your own cover was kept.' }).waitFor({ timeout: 60_000 });
      ({ covers, pages, added } = await record());
      assert.deepEqual(pages, [2]);
      assert.deepEqual(covers, [], 'the cover stays as it was');
      assert.deepEqual(added.map(({ into }) => into), ['file'], 'and no picture of the first page is added');
      assert.match(await coverField().textContent(), /An image of your own/);
    });

    test('takes an image of the editor\'s own as the cover, converted as any image is, and its alt text', async () => {
      await call('open', { value: '/documents/annual-report-0123456789.pdf', pages: 48, cover: { src: '/media/annual-report-aaaaaaaaaa.webp' } });
      const photo = await sharp({ create: { width: 1200, height: 900, channels: 3, background: '#208060' } }).jpeg().toBuffer();
      await coverField().locator('input[type=file]').setInputFiles({ name: 'Our cover.jpg', mimeType: 'image/jpeg', buffer: photo });
      await until(() => globalThis.documentPage.record().covers.length === 1);
      const { covers, added } = await record();
      assert.deepEqual(added.map(({ into, type }) => [into, type]), [['cover', 'image/webp']]);
      assert.match(added[0].name, /^our-cover-[0-9a-f]{10}\.webp$/);
      assert.equal(covers[0].own, true);
      await coverField().getByRole('textbox', { name: 'Alt text' }).fill('A green field');
      assert.deepEqual((await record()).covers.at(-1), { src: covers[0].src, alt: 'A green field', own: true });
      assert.match(await coverField().getByRole('textbox', { name: 'Alt text' }).getAttribute('aria-describedby'), /./, 'with why it may stay empty');
      assert.deepEqual(seen.errors, []);
      assert.deepEqual(seen.refused, []);
      assert.deepEqual(seen.outside, []);
    });

    test('saves a saved entry\'s file under its name, read from the source, and an unsaved entry\'s as it stands', async () => {
      const download = () => fileField().getByRole('button', { name: 'Download', exact: true });
      const downloaded = async () => {
        const [saved] = await Promise.all([page.waitForEvent('download', { timeout: 60_000 }), download().click()]);
        return { name: saved.suggestedFilename(), bytes: readFileSync(await saved.path()) };
      };
      const pdf = pdfOf({ pages: 2, first: BLUE });
      await call('open', { value: '/documents/annual-report-0123456789.pdf', pages: 2, originals: { 'documents/annual-report-0123456789.pdf': pdf.toString('base64') } });
      let saved = await downloaded();
      assert.equal(saved.name, 'annual-report-0123456789.pdf');
      assert.ok(saved.bytes.equals(pdf), 'the PDF, byte for byte');
      assert.deepEqual((await record()).read, ['documents/annual-report-0123456789.pdf']);
      assert.equal(await coverField().getByRole('button', { name: 'Download' }).count(), 0, 'the cover offers none');

      await call('open');
      assert.equal(await download().isVisible(), false, 'nothing to download before a file is chosen');
      const photo = await sharp({ create: { width: 64, height: 48, channels: 3, background: '#2060a0' } }).png().toBuffer();
      await fileField().locator('input[type=file]').setInputFiles({ name: 'Price chart.png', mimeType: 'image/png', buffer: photo });
      await until(() => globalThis.documentPage.record().files.length === 1);
      saved = await downloaded();
      assert.match(saved.name, /^price-chart-[0-9a-f]{10}\.png$/, 'under the name it was given');
      assert.ok(saved.bytes.equals(photo), 'the file as it was chosen');
      assert.deepEqual((await record()).read, [], 'nothing asked of the source');

      await call('open', { value: '/documents/gone-0123456789.pdf' });
      await download().click();
      await fileField().getByRole('alert').filter({ hasText: 'The file could not be downloaded just now.' }).waitFor();
      assert.deepEqual(seen.errors, []);
      assert.deepEqual(seen.refused, []);
    });
  });
}
