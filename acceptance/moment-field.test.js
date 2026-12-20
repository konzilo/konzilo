// A field of the type `moment` in Sveltia, in each browser engine: a day and a time of day taken in
// the browser's time zone, named under the control, written in UTC and shown back in that zone, as
// the post's own date is (triggers.test.js), with a warning where the browser's zone is not the
// site's; a required one left empty stops the save, naming it (ADR 0083).

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { cmsConfig } from '../src/cms/config.js';
import { frontMatterOf } from '../src/cms/groups/source.js';
import { siteDescription } from '../src/site-description.js';
import { ENGINES, openNew } from './lib/editor.js';
import { openFieldPage } from './lib/field-page.js';

const core = fileURLToPath(new URL('../', import.meta.url));

// The template's site, in Stockholm, with a type of its own whose posts start and end at a moment.
const event = {
  label: 'Event',
  plural: 'Events',
  collection: 'events',
  address: '/events/{slug}/',
  elements: ['paragraph'],
  fields: {
    starts: { label: 'Starts', type: 'moment', control: 'moment', required: true },
    ends: { label: 'Ends', type: 'moment', control: 'moment' },
  },
};

for (const [engineName, engine] of Object.entries(ENGINES)) {
  describe(`a field of the type moment in Sveltia, in ${engineName}`, () => {
    let site;
    let page;
    let seen;

    // One file of the test repository, by its path, read again where WebKit's read fails while
    // Sveltia is still at the file.
    const fileAt = async (path, tries = 10) => {
      try {
        return await page.evaluate(async (parts) => {
          let folder = await (await navigator.storage.getDirectory()).getDirectoryHandle('sveltia-cms-test');
          for (const name of parts.slice(0, -1)) folder = await folder.getDirectoryHandle(name);
          return (await (await folder.getFileHandle(parts.at(-1))).getFile()).text();
        }, path.split('/'));
      } catch (error) {
        if (tries <= 1) throw error;
        await page.waitForTimeout(300); // for Sveltia to be done with the file
        return fileAt(path, tries - 1);
      }
    };
    const control = (name) => page.locator(`[data-key-path="${name}"] input[type="datetime-local"]`).first();
    // What the save wrote of the post, where the test repository keeps its files in the browser's
    // own file system, which Playwright's WebKit has not (form.test.js): null there.
    const readable = engineName !== 'webkit';
    const saved = async () => {
      const notice = page.getByText('Entry saved.');
      await notice.first().waitFor({ state: 'detached' });
      await page.getByRole('button', { name: 'Save', exact: true }).click();
      await notice.first().waitFor();
      const id = /\/entries\/([^/?#]+)/.exec(await page.evaluate(() => window.location.hash))[1];
      return { id, held: readable ? frontMatterOf(await fileAt(`events/${id}.md`)) : null };
    };

    before(async () => {
      const template = JSON.parse(readFileSync(`${core}site-template/files/site-description.json`, 'utf8'));
      const declared = { ...template, timeZone: 'Europe/Stockholm', types: { ...template.types, event } };
      const config = cmsConfig(siteDescription(declared), { forgejo: 'http://localhost:1', repository: 'a/b', clientId: 'c', site: 'http://localhost:2' });
      site = await openFieldPage({ engine, config: { ...config, backend: { name: 'test-repo' } } });
      ({ page, seen } = await site.newPage({ timeZone: 'Europe/Stockholm', viewport: { width: 1400, height: 1200 } }));
      await page.getByRole('button', { name: 'Work with Test Repository' }).click();
      await page.getByText('Events', { exact: true }).first().waitFor();
    }, { timeout: 120_000 });

    after(() => site?.close());

    test('takes a moment in the browser\'s zone, names the zone under the control, writes it in UTC and shows it back', async () => {
      await openNew(page, 'events');
      await page.getByRole('textbox', { name: 'Title', exact: true }).fill('Lantern night');
      // A required moment left empty stops the save, naming it.
      await control('starts').scrollIntoViewIfNeeded();
      await page.getByRole('button', { name: 'Save', exact: true }).click();
      await page.getByText('Starts needs to be filled in.', { exact: false }).first().waitFor();

      // 09:00 in Stockholm in winter is 08:00 in UTC, and in summer 07:00.
      await control('starts').fill('2999-01-01T09:00');
      await control('ends').fill('2999-07-01T09:00');
      for (const name of ['starts', 'ends']) {
        await page.locator(`[data-key-path="${name}"]`).getByText('In your browser’s time zone, Europe/Stockholm.', { exact: true }).first().waitFor();
      }
      const { id, held } = await saved();
      if (held) {
        assert.match(String(held.starts), /^2999-01-01T08:00:00(?:\.000)?Z$/);
        assert.match(String(held.ends), /^2999-07-01T07:00:00(?:\.000)?Z$/);
      }

      // Opened again, it shows the moment in the browser's zone.
      await openNew(page, 'events');
      await page.evaluate((hash) => {
        window.location.hash = hash;
      }, `#/collections/events/entries/${id}`);
      await page.waitForFunction(() => [...document.querySelectorAll('input')].some((one) => one.value === 'Lantern night'));
      assert.equal(await control('starts').inputValue(), '2999-01-01T09:00');
      assert.equal(await control('ends').inputValue(), '2999-07-01T09:00');
    });

    test('warns under the control where the browser\'s zone is not the site\'s, naming both', async () => {
      const own = await site.newPage({ timeZone: 'Europe/London', viewport: { width: 1400, height: 1200 } });
      try {
        await own.page.getByRole('button', { name: 'Work with Test Repository' }).click();
        await openNew(own.page, 'events');
        const warning = 'In your browser’s time zone, Europe/London, which is not the site’s, Europe/Stockholm.';
        for (const name of ['starts', 'ends']) {
          await own.page.locator(`[data-key-path="${name}"]`).getByText(warning, { exact: true }).first().waitFor();
        }
      } finally {
        await own.context.close();
      }
    });

    test('has asked nothing outside, and broken no policy', () => {
      assert.deepEqual(seen.outside, []);
      assert.deepEqual(seen.refused, []);
    });
  });
}
