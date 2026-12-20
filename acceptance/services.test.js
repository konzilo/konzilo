// The Services form (ADR 0049, ADR 0029), in Chromium (ADR 0014): in real Sveltia on its test
// repository, an Admin declares a service, which Save gives its id from its name and writes with
// nothing left empty, and a host visitors reach the site on is stopped at Save, naming the
// service, the field and the reason, while an id once made stays as the name changes; and in a
// site in Compose, an Admin declares a service, and the next release's banner names it.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { cmsConfig } from '../src/cms/config.js';
import { declaredServices } from '../src/format/declared-services.js';
import { siteDescription } from '../src/site-description.js';
import { openFieldPage } from './lib/field-page.js';
import { makeSite, openEditor, runUnder, signIn } from './lib/site.js';

// Free of the product's ceilings, which are not what this file proves (ADR 0014).
runUnder('free');

const core = fileURLToPath(new URL('../', import.meta.url));
const declared = () => JSON.parse(readFileSync(`${core}site-template/files/site-description.json`, 'utf8'));

// Sveltia's names of a field's group and of a list's button, which hold its label between marks
// that keep its direction.
const fieldGroup = (scope, label) => scope.getByRole('group', { name: `“⁨${label}⁩” Field`, exact: true });
const addButton = (scope, label) => scope.getByRole('button', { name: `Add ⁨${label}⁩`, exact: true });

// A service as an Admin fills it in, on the Services form that `page` shows, `host` among its
// images' hosts.
async function fillService(page, { host }) {
  await addButton(page, 'service').click();
  const service = page.getByRole('group', { name: 'Item 1 of 1', exact: true }).first();
  await fieldGroup(service, 'Name').getByRole('textbox').fill('Ad Pixel');
  await fieldGroup(service, 'Category').getByRole('radio', { name: 'Marketing' }).check();
  const provider = fieldGroup(service, 'Provider');
  await fieldGroup(provider, 'Legal name').getByRole('textbox').fill('Pixel Advertising Ltd');
  await fieldGroup(provider, 'Country').getByRole('textbox').fill('IE');
  await fieldGroup(provider, 'Privacy policy').getByRole('textbox').fill('https://pixel.example.net/privacy');
  await fieldGroup(service, 'Purpose').getByRole('textbox').fill('Counts the visits an advertisement brought.');
  const storage = fieldGroup(service, 'stored items');
  await addButton(storage, 'stored item').click();
  await fieldGroup(storage, 'Name').getByRole('textbox').fill('_px');
  await fieldGroup(storage, 'Kind').getByRole('radio', { name: 'Cookie' }).check();
  await fieldGroup(storage, 'Lifetime').getByRole('textbox').fill('P3M');
  await fieldGroup(storage, 'Party').getByRole('radio', { name: 'Third party' }).check();
  const hosts = fieldGroup(service, 'Hosts');
  // A closed bar, whose button says what it does and shows the label.
  await hosts.getByRole('button', { name: 'Expand' }).filter({ hasText: 'Hosts' }).click();
  // Sveltia draws a field as it comes near the window.
  await hosts.evaluate((element) => element.scrollIntoView({ block: 'start' }));
  const images = fieldGroup(hosts, 'Images');
  await addButton(images, 'Images').click();
  await images.getByRole('textbox').fill(host);
  const transfers = fieldGroup(service, 'transfers outside the EU and EEA');
  await addButton(transfers, 'transfer').click();
  await fieldGroup(transfers, 'Country').getByRole('textbox').fill('US');
  await fieldGroup(transfers, 'Safeguards').getByRole('checkbox', { name: 'Standard contractual clauses' }).check();
}

describe('the Services form in Sveltia', () => {
  let site;
  let page;
  let seen;

  // The test repository's files, by path, as its private file system holds them.
  const files = () => page.evaluate(async () => {
    const root = await (await navigator.storage.getDirectory()).getDirectoryHandle('sveltia-cms-test', { create: true });
    const read = {};
    const walk = async (folder, prefix) => {
      for await (const [name, handle] of folder.entries()) {
        if (handle.kind === 'directory') await walk(handle, `${prefix}${name}/`);
        else read[`${prefix}${name}`] = await (await handle.getFile()).text();
      }
    };
    await walk(root, '');
    return read;
  });
  const save = async () => {
    const saved = page.getByText('Entry saved.');
    await saved.first().waitFor({ state: 'detached' });
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await saved.first().waitFor();
    return JSON.parse((await files())['services.json']);
  };

  before(async () => {
    const config = cmsConfig(siteDescription(declared()), { forgejo: 'http://localhost:1', repository: 'a/b', clientId: 'c', site: 'https://www.example.com' });
    site = await openFieldPage({ config: { ...config, backend: { name: 'test-repo' } } });
    ({ page, seen } = await site.newPage({ viewport: { width: 1400, height: 1200 } }));
    await page.getByRole('button', { name: 'Work with Test Repository' }).click();
    await page.getByText('Pages', { exact: true }).first().waitFor();
    await page.goto(`${new URL(page.url()).origin}/#/collections/settings/entries/services`);
    await addButton(page, 'service').waitFor();
  }, { timeout: 120_000 });

  after(() => site?.close());

  test('saves a service with its id made from its name and nothing left empty, as the build takes it', async () => {
    await fillService(page, { host: 'https://pixel.example.net' });
    const written = await save();
    assert.deepEqual(written, {
      services: [{
        id: 'ad-pixel',
        name: 'Ad Pixel',
        category: 'marketing',
        provider: { name: 'Pixel Advertising Ltd', country: 'IE', privacyPolicy: 'https://pixel.example.net/privacy' },
        purpose: 'Counts the visits an advertisement brought.',
        storage: [{ name: '_px', kind: 'cookie', lifetime: 'P3M', party: 'third' }],
        hosts: { images: ['https://pixel.example.net'] },
        transfers: [{ country: 'US', safeguards: ['scc'] }],
      }],
    });
    assert.deepEqual(declaredServices(written.services, { publicHosts: ['www.example.com'] }).problems, []);
  });

  test('stops a host visitors reach the site on at Save, naming the service, the field and the reason, and keeps the id as the name changes', async () => {
    const service = page.getByRole('group', { name: 'Item 1 of 1', exact: true }).first();
    const images = fieldGroup(fieldGroup(service, 'Hosts'), 'Images');
    // A closed bar that holds something opens by itself (ADR 0029).
    const bar = fieldGroup(service, 'Hosts').getByRole('button').filter({ hasText: 'Hosts' });
    await fieldGroup(service, 'Hosts').evaluate((element) => element.scrollIntoView({ block: 'start' }));
    if (await bar.getAttribute('aria-expanded') === 'false') await bar.click();
    await images.getByRole('textbox').fill('https://*.example.com');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    const dialog = page.getByRole('alertdialog');
    await dialog.getByText('The site cannot publish these services, so nothing has been saved.').waitFor();
    await dialog.getByText('Ad Pixel, Hosts › Images 1: takes in www.example.com, a host visitors reach the site on, whose own pages need no service.').waitFor();
    await dialog.getByRole('button', { name: 'OK' }).click();
    assert.deepEqual(JSON.parse((await files())['services.json']).services[0].hosts, { images: ['https://pixel.example.net'] }, 'nothing is saved');

    await images.getByRole('textbox').fill('https://cdn.pixel.example.net');
    await fieldGroup(service, 'Name').getByRole('textbox').fill('Ad Pixel, renamed');
    const written = await save();
    assert.deepEqual([written.services[0].id, written.services[0].name, written.services[0].hosts], ['ad-pixel', 'Ad Pixel, renamed', { images: ['https://cdn.pixel.example.net'] }]);
  });

  test('has asked nothing outside, and broken no policy', () => {
    assert.deepEqual(seen.outside, []);
    assert.deepEqual(seen.refused, []);
    // Sveltia logs the refusal it showed, and nothing else.
    assert.deepEqual(seen.errors.map((one) => one.split('\n')[0]), ['Error: Ad Pixel, Hosts › Images 1: takes in www.example.com, a host visitors reach the site on, whose own pages need no service.']);
  });
});

describe('a service an Admin declares, on a site in Compose', () => {
  let site;

  before(async () => {
    site = await makeSite({ name: `accept-services-${process.pid}` });
    site.up('--build');
  }, { timeout: 1_200_000 });

  after(() => site?.remove());

  // What a visitor would meet at an address, once it holds these words, or what it held when the
  // time was up.
  const onTheSite = async (address, words, within = 240_000) => {
    const deadline = Date.now() + within;
    for (;;) {
      const answer = await fetch(`${site.origin.site}${address}`).catch(() => null);
      const text = answer ? await answer.text() : '';
      if (answer?.status === 200 && text.includes(words)) return text;
      if (Date.now() > deadline) return `${answer?.status} ${text}`;
      await new Promise((go) => setTimeout(go, 1000));
    }
  };

  test('is named by the next release\'s banner', async () => {
    const session = await openEditor('chromium', site);
    try {
      const { page } = session;
      await signIn(session, site);
      await page.getByText('Articles').first().waitFor({ timeout: 60_000 });
      await page.evaluate(() => {
        window.location.hash = '#/collections/settings/entries/services';
      });
      await addButton(page, 'service').waitFor();
      await fillService(page, { host: 'https://pixel.example.net' });
      await page.getByRole('button', { name: 'Save', exact: true }).click();
      await page.getByText('Entry saved.').first().waitFor();

      const shown = await onTheSite('/', 'data-konzilo-consent-service="ad-pixel"');
      assert.match(shown, /data-konzilo-consent-service="ad-pixel"/);
      await page.goto(`${site.origin.site}/`);
      const banner = page.locator('.konzilo-consent-banner');
      await banner.waitFor({ state: 'visible' });
      await banner.locator('[data-konzilo-consent-action="customise"]').click();
      const dialog = page.locator('dialog.konzilo-consent-dialog');
      await dialog.waitFor({ state: 'visible' });
      assert.equal(await dialog.locator('#konzilo-consent-service-ad-pixel').textContent(), 'Ad Pixel');
      assert.deepEqual(session.seen.refused, []);
    } finally {
      await session.browser.close();
    }
  });
});
