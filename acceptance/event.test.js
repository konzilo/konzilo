// The event fixture (tests/lib/event-site.js, ADR 0089) in each browser engine: its form in
// Sveltia, on the test repository, names its fields and options in the developer's words alone,
// with no schema.org word, refuses a save without the start search engines require, names the
// browser's zone under each moment, and writes the event's start and end in UTC with its place,
// its online address and its status by its option's value; and its built pages, served as they
// are built, show each event's start by longMoment() in the site's zone whatever zone the visitor
// is in, and hold its Event, in a hall, online and at an office.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { cmsConfig } from '../src/cms/config.js';
import { frontMatterOf } from '../src/cms/groups/source.js';
import { siteDescription } from '../src/site-description.js';
import { buildEventSite, eventSite } from '../tests/lib/event-site.js';
import { ENGINES, openNew } from './lib/editor.js';
import { openFieldPage } from './lib/field-page.js';

const core = fileURLToPath(new URL('../', import.meta.url));
const SCHEMA_WORDS = /schema\.org|EventScheduled|EventCancelled|EventMovedOnline|EventPostponed|EventRescheduled|InStock|SoldOut|VirtualLocation|startDate|eventStatus/;

// The fixture's built pages, served from its `dist` on a port of their own.
async function serveBuilt(dist) {
  const types = { '.html': 'text/html; charset=utf-8', '.xml': 'application/xml', '.txt': 'text/plain' };
  const server = createServer((request, response) => {
    const asked = normalize(decodeURIComponent(new URL(request.url, 'http://x').pathname));
    const path = join(dist, asked.endsWith('/') ? `${asked}index.html` : asked);
    try {
      const body = readFileSync(path);
      response.writeHead(200, { 'Content-Type': types[extname(path)] ?? 'application/octet-stream' }).end(body);
    } catch {
      response.writeHead(404).end();
    }
  });
  await new Promise((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });
  return { origin: `http://127.0.0.1:${server.address().port}`, close: () => new Promise((resolve) => server.close(resolve)) };
}

let built;
let served;

before(async () => {
  built = buildEventSite();
  assert.equal(built.result.status, 0, built.result.stderr + built.result.stdout);
  served = await serveBuilt(built.dist);
}, { timeout: 600_000 });

after(async () => {
  await served?.close();
  built?.remove();
});

for (const [engineName, engine] of Object.entries(ENGINES)) {
  describe(`the event fixture's form in Sveltia, in ${engineName}`, () => {
    let site;
    let page;
    let seen;

    // One file of the test repository, read again where WebKit's read fails while Sveltia is still
    // at the file (moment-field.test.js).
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
    const textbox = (name) => page.getByRole('textbox', { name, exact: true });
    // Sveltia puts a long form's fields on the page only as they come into view, so this scrolls
    // the last field it has drawn into view until the field at `key` is there, and brings that into
    // view, with no wheel: opening the status's select scrolls the form's top above the window, so
    // a wheel turned where the top was would turn over the toolbar.
    const bringNear = async (key) => {
      const wanted = page.locator(`section.field[data-key-path="${key}"]`);
      for (let tries = 0; await wanted.count() === 0 && tries < 40; tries += 1) {
        await page.locator('section.field').last().scrollIntoViewIfNeeded();
        await page.waitForTimeout(250); // for Sveltia to draw the fields that came near
      }
      await wanted.scrollIntoViewIfNeeded();
    };
    // The status's select, which Sveltia draws as a combobox of its own.
    const state = () => page.locator('[data-key-path="state"] [role="combobox"]').first();
    // Playwright's WebKit keeps no file system of the browser's own for the test repository
    // (form.test.js), so what a save wrote is read in the other engines alone.
    const readable = engineName !== 'webkit';

    before(async () => {
      // The site template's, with the fixture's zone and types, as the editor's configuration.
      const template = JSON.parse(readFileSync(`${core}site-template/files/site-description.json`, 'utf8'));
      const declared = { ...template, timeZone: eventSite.timeZone, types: { ...template.types, ...eventSite.types } };
      const config = cmsConfig(siteDescription(declared), { forgejo: 'http://localhost:1', repository: 'a/b', clientId: 'c', site: 'http://localhost:2' });
      site = await openFieldPage({ engine, config: { ...config, backend: { name: 'test-repo' } } });
      ({ page, seen } = await site.newPage({ timeZone: 'Europe/Stockholm', viewport: { width: 1400, height: 1200 } }));
      await page.getByRole('button', { name: 'Work with Test Repository' }).click();
      await page.getByText('Events', { exact: true }).first().waitFor();
    }, { timeout: 120_000 });

    after(() => site?.close());

    test('names the fields and the status\'s options in the developer\'s words, with no schema.org word', async () => {
      await openNew(page, 'events');
      await state().click();
      const listbox = page.getByRole('listbox').filter({ has: page.getByRole('option', { name: 'As planned', exact: true }) });
      await listbox.waitFor();
      const options = (await listbox.getByRole('option').allTextContents()).map((one) => one.trim()).filter((one) => one !== '' && !one.startsWith('(None)'));
      assert.deepEqual(options, ['As planned', 'Cancelled', 'Moved online', 'Postponed', 'Rescheduled']);
      await page.keyboard.press('Escape');
      for (const [key, name] of [['hall', 'Hall'], ['city', 'City'], ['stream', 'Online address'], ['tickets', 'Tickets']]) {
        await bringNear(key);
        await textbox(name).waitFor();
      }
      assert.doesNotMatch(await page.locator('body').innerText(), SCHEMA_WORDS);
    });

    test('refuses a save without its start, naming it, and writes an event in a hall and online in UTC', async () => {
      await openNew(page, 'events');
      await textbox('Title').fill('Lantern night');
      await textbox('Hall').fill('The Glasshouse');
      await textbox('City').fill('Stockholm');
      await textbox('Online address').fill('https://stream.example.com/lanterns');
      await state().click();
      await page.getByRole('option', { name: 'Moved online', exact: true }).click();
      await control('starts').scrollIntoViewIfNeeded();
      await page.getByRole('button', { name: 'Save', exact: true }).click();
      await page.getByText('Starts needs to be filled in.', { exact: false }).first().waitFor();

      // 18:30 in Stockholm in winter is 17:30 in UTC.
      await control('starts').fill('2999-02-05T18:30');
      await control('ends').fill('2999-02-05T22:00');
      for (const name of ['starts', 'ends']) {
        await page.locator(`[data-key-path="${name}"]`).getByText('In your browser’s time zone, Europe/Stockholm.', { exact: true }).first().waitFor();
      }
      const notice = page.getByText('Entry saved.');
      await page.getByRole('button', { name: 'Save', exact: true }).click();
      await notice.first().waitFor();
      const id = /\/entries\/([^/?#]+)/.exec(await page.evaluate(() => window.location.hash))[1];
      if (!readable) return;
      const held = frontMatterOf(await fileAt(`events/${id}.md`));
      assert.match(String(held.starts), /^2999-02-05T17:30:00(?:\.000)?Z$/);
      assert.match(String(held.ends), /^2999-02-05T21:00:00(?:\.000)?Z$/);
      assert.equal(held.state, 'online', 'the option\'s value, never its schema.org value');
      assert.equal(held.hall, 'The Glasshouse');
      assert.equal(held.city, 'Stockholm');
      assert.equal(held.stream, 'https://stream.example.com/lanterns');
    });

    test('has asked nothing outside, and broken no policy', () => {
      assert.deepEqual(seen.outside, []);
      assert.deepEqual(seen.refused, []);
    });
  });

  describe(`the event fixture's pages, in ${engineName}`, () => {
    let browser;
    let page;

    before(async () => {
      browser = await engine.launch();
      // A visitor far from the site's zone, which the page's times do not follow.
      const context = await browser.newContext({ locale: 'en-US', timezoneId: 'America/Los_Angeles' });
      page = await context.newPage();
    }, { timeout: 120_000 });

    after(() => browser?.close());

    const graphOf = async () => JSON.parse(await page.locator('script[type="application/ld+json"]').textContent())['@graph'];
    const eventIn = (graph) => graph.find((one) => one['@type'] === 'Event');

    test('an event in a hall shows its start in the site\'s zone and holds its Event at a Place, offline', async () => {
      await page.goto(`${served.origin}/events/lanterns/`);
      assert.equal(await page.locator('time.starts').textContent(), '5 February 2027 at 18:30');
      assert.equal(await page.locator('time.starts').getAttribute('datetime'), '2027-02-05T17:30:00.000Z');
      const event = eventIn(await graphOf());
      assert.equal(event.startDate, '2027-02-05T17:30:00Z');
      assert.equal(event.endDate, '2027-02-05T21:00:00Z');
      assert.equal(event.location['@type'], 'Place');
      assert.equal(event.eventAttendanceMode, 'https://schema.org/OfflineEventAttendanceMode');
    });

    test('an event online shows its start in summer time and holds a VirtualLocation, online', async () => {
      await page.goto(`${served.origin}/events/webinar/`);
      assert.equal(await page.locator('time.starts').textContent(), '10 June 2027 at 13:00');
      const event = eventIn(await graphOf());
      assert.deepEqual(event.location, { '@type': 'VirtualLocation', url: 'https://stream.example.com/tides' });
      assert.equal(event.eventAttendanceMode, 'https://schema.org/OnlineEventAttendanceMode');
    });

    test('an event at an office holds the office as a Place with its name and address, and the office\'s own node', async () => {
      await page.goto(`${served.origin}/events/open-house/`);
      assert.equal(await page.locator('time.starts').textContent(), '1 March 2027 at 09:00');
      const graph = await graphOf();
      const office = graph.find((one) => one['@type'] === 'LocalBusiness');
      assert.deepEqual(eventIn(graph).location, { '@type': 'Place', name: office.name, address: office.address });
    });
  });
}
