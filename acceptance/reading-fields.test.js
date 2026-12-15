// The fields above a post's body that ask the service before they can say what they hold, in real
// Sveltia on its test repository, with no Compose, in the three browser engines: *Published with*
// (ADR 0084), *Share links* (ADR 0032) and, on a type of the site's own, *Publishing* (ADR 0031).
// With the publish status, the file of publishing sets, the post's share links, its coming versions
// (ADR 0098) and the form's lock each answered late, a saved post's form shows each field in its place from its first drawing,
// with a line that says it is reading, its controls switched off, and marked busy; each field
// keeps the room it is first drawn in until all have read, and in a form whose other fields take
// their room at once the body's field stands in one place in it; and a form drawn anew by a choice
// of where the preview stands shows at once what was last read. The service, the live preview and
// Forgejo are this test's own stand-ins.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { cmsConfig } from '../src/cms/config.js';
import { siteDescription } from '../src/site-description.js';
import { ENGINES, openNew } from './lib/editor.js';
import { openFieldPage } from './lib/field-page.js';

const core = fileURLToPath(new URL('../', import.meta.url));
// Stand-ins for Forgejo and the live preview, each on a port every engine asks.
const FORGEJO = 'http://localhost:4499';
const PREVIEW = 'http://localhost:3';
const PLACE = { forgejo: FORGEJO, repository: 'a/b', clientId: 'c', site: 'http://localhost:2', preview: PREVIEW };
// How late each answer comes at the least, in milliseconds.
const LATE = 600;

const NO_SHARES = { shares: [], kinds: ['open', 'personal'], days: 3, personal: true };
const HINT = 'A share link lets someone without an account read this post as it was last saved, with the published site around it, for 3 days, until it is revoked, or until the post is published.';
const FREE = 'This post has gone out, so it is free of every publishing set: its later changes go out alone, and it cannot be published with other posts.';

for (const [engineName, engine] of Object.entries(ENGINES)) {
  describe(`the fields above a post's body that read from the service, in ${engineName}`, () => {
    let site;
    let page;
    let seen;
    // How the stand-ins answer for the publish status, the file of publishing sets and a post's
    // share links: `down`, with a failure, which no field keeps anything of; else with `posts` and
    // no set and no link, each answer held back while `held` is set, LATE at the least and until
    // it is let go, and with them the answer that the tab holds a form's lock, which is never down.
    const service = { down: false, held: null, posts: [] };

    const answered = async (route, what, answer, { always = false } = {}) => {
      if (service.down && !always) return route.fulfill({ status: 503, json: {} });
      const { held } = service;
      if (held !== null) {
        held.asked.add(what);
        await Promise.all([new Promise((go) => setTimeout(go, LATE)), held.go]);
      }
      // A form that has gone meanwhile has taken its request with it.
      return route.fulfill(answer).catch(() => {});
    };
    // Holds every answer back from now on, until `letGo()`.
    const holdBack = () => {
      let letGo;
      const go = new Promise((done) => {
        letGo = done;
      });
      const held = { go, asked: new Set() };
      service.held = held;
      return {
        // Once each of `what` has been asked for, and is held back.
        async asked(...what) {
          for (let tries = 0; what.some((one) => !held.asked.has(one)) && tries < 100; tries += 1) await page.waitForTimeout(100);
          assert.deepEqual(what.filter((one) => !held.asked.has(one)), [], 'asked for, and held back');
        },
        letGo() {
          service.held = null;
          letGo();
        },
      };
    };

    // A field of the form that is shown, by its path, alone or in a group of the core's.
    const fieldAt = (path) => page.locator(`section.field:not([data-left])[data-key-path="${path}"], section.field:not([data-left]) [data-key-path="${path}"]`);
    const body = () => fieldAt('body');
    const set = () => fieldAt('group-status.publishedWith');
    const links = () => fieldAt('konzilo-shares');
    const publishing = () => fieldAt('publishing');
    // The fields that are marked busy, by their paths.
    const busy = () => page.locator('section.field:not([data-left]) [aria-busy="true"]').evaluateAll((all) => all.map((one) => one.closest('[data-key-path]').dataset.keyPath));
    const noneBusy = () => page.waitForFunction(() => document.querySelector('section.field:not([data-left]) [aria-busy="true"]') === null);

    // Where the body's field stands, at each frame from the first it is drawn in. `places`: each
    // place its top has stood in under the top of the form's first field, in order, which is where
    // the form's fields put it; `tops`: and in the window, where the line above a form whose lock
    // is asked for puts it too, which goes once the lock is answered for (ADR 0073). `changed`: each field above it, alone or in a group
    // of the core's, that came, went or changed its height after the first frame, by its path. A
    // field of the form that is left is marked first, and is not looked at.
    const watchBody = () => page.evaluate(() => {
      const watched = { places: [], tops: [], changed: [], frames: 0, next: null };
      window.bodyWatched = watched;
      let heights = null;
      const rounded = (number) => Math.round(number * 10) / 10;
      const look = () => {
        const field = document.querySelector('section.field[data-key-path="body"]:not([data-left])');
        if (field) {
          watched.frames += 1;
          const top = rounded(field.getBoundingClientRect().top);
          const place = rounded(top - field.parentElement.querySelector(':scope > section.field:not([data-left])').getBoundingClientRect().top);
          if (watched.tops.at(-1) !== top) watched.tops.push(top);
          if (watched.places.at(-1) !== place) watched.places.push(place);
          const now = new Map();
          for (const above of field.parentElement.querySelectorAll(':scope > section.field:not([data-left]), :scope > section.field:not([data-left]) [data-key-path]')) {
            if (above === field) break;
            now.set(above.dataset.keyPath, rounded(above.getBoundingClientRect().height));
          }
          for (const path of new Set([...(heights ?? now).keys(), ...now.keys()])) {
            const [was, is] = [(heights ?? now).get(path), now.get(path)];
            if (was !== is) watched.changed.push({ path, was: was ?? null, is: is ?? null, frame: watched.frames });
          }
          heights = now;
        }
        watched.next = requestAnimationFrame(look);
      };
      look();
    });
    const bodyWatched = () => page.evaluate(() => {
      cancelAnimationFrame(window.bodyWatched.next);
      return window.bodyWatched;
    });
    // The three fields each kept the room they were first drawn in, and so did the status and the
    // list of the post's coming versions, which a published post's form shows (ADR 0098); `whole`: and the body's field
    // stood in one place in the form, in a form whose other fields take their room at once, which
    // an article's do not: its image's, its terms' and its standfirst's take theirs a frame or
    // more after the form is drawn, whatever the service answers.
    const THREE = ['group-status.publishedWith', 'konzilo-shares', 'publishing', 'group-status.status', 'konzilo-coming-versions'];
    const stoodStill = async ({ whole = false } = {}) => {
      const { places, tops, changed, frames } = await bodyWatched();
      const told = `the top of the body's field stood at ${places.join(', then ')} in the form, and at ${tops.join(', then ')} in the window; above it changed ${changed.map(({ path, was, is, frame }) => `${path} from ${was} to ${is} in frame ${frame}`).join('; ') || 'no field'}`;
      assert.ok(frames > 0, 'the body\'s field was looked at');
      assert.deepEqual(changed.filter(({ path }) => THREE.includes(path)), [], told);
      if (whole) assert.equal(places.length, 1, told);
    };

    const notice = () => page.getByText('Entry saved.');
    const idShown = async () => /\/entries\/([^/?#]+)/.exec(await page.evaluate(() => window.location.hash))?.[1] ?? null;
    // A post saved with the service down, so that no form has read anything of it, and its ID.
    const saved = async (collection, fill) => {
      service.down = true;
      await openNew(page, collection);
      await fill();
      await notice().first().waitFor({ state: 'detached' });
      await page.getByRole('button', { name: 'Save', exact: true }).click();
      await notice().first().waitFor();
      const id = await idShown();
      assert.ok(id, 'the post is saved');
      await page.evaluate((hash) => {
        window.location.hash = hash;
      }, `#/collections/${collection}`);
      await page.locator('section.field').first().waitFor({ state: 'detached' });
      service.down = false;
      return id;
    };
    // The saved post's form, opened from the list, watched from its first drawing.
    const open = async (collection, id) => {
      await watchBody();
      await page.evaluate((hash) => {
        window.location.hash = hash;
      }, `#/collections/${collection}/entries/${id}`);
      await body().waitFor();
    };
    const statusOf = (collection, id, type, title, more = {}) => ({ file: `${collection}/${id}.md`, version: 'v1', status: 'draft', stillShown: false, id, type, title, ...more });

    before(async () => {
      const declared = JSON.parse(readFileSync(`${core}site-template/files/site-description.json`, 'utf8'));
      // A type of the site's own, whose form has *Publishing*, with nothing else above its body
      // than its name, its status and its share links.
      declared.types.note = { label: 'Note', plural: 'Notes', collection: 'notes', address: '/notes/{slug}/', elements: ['paragraph'], fields: {} };
      const config = cmsConfig(siteDescription(declared), PLACE);
      site = await openFieldPage({ engine, forgejo: FORGEJO, config: { ...config, backend: { ...config.backend, name: 'test-repo' } } });
      let context;
      // As wide as an editor's window most often is, and tall enough that Sveltia, which draws a
      // field only once it is in view, draws the whole form at once.
      ({ page, seen, context } = await site.newPage({ viewport: { width: 1400, height: 2400 } }));
      const origin = new URL(page.url()).origin;
      await context.route('**/_konzilo/status', (route) => answered(route, 'the status', { json: { posts: service.posts, others: { refusals: [], warnings: [] }, reason: null, at: '2026-12-01T12:00:00Z' } }));
      await context.route((url) => url.pathname === '/_konzilo/shares', (route) => answered(route, 'the links', { json: NO_SHARES }));
      // A site with no coming version.
      await context.route((url) => url.pathname === '/_konzilo/coming-versions', (route) => answered(route, 'the versions', { json: { versions: [] } }));
      // A form's lock, which the tab is given.
      await context.route((url) => url.pathname.startsWith('/_konzilo/locks/'), (route) => (route.request().method() === 'PUT'
        ? answered(route, 'the lock', { json: { since: '2026-12-01T12:00:00Z' } }, { always: true })
        : route.continue()));
      // A source that holds no file of publishing sets.
      await context.route(`${FORGEJO}/api/v1/**`, (route) => answered(route, 'the sets', { json: [] }));
      // A live preview that takes each draft and shows a page.
      await context.route(`${PREVIEW}/**`, (route) => {
        const asked = route.request();
        const headers = { 'access-control-allow-origin': origin, 'access-control-allow-credentials': 'true', 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': 'POST' };
        if (asked.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
        if (asked.url().endsWith('/session')) return route.fulfill({ status: 200, headers, json: {} });
        if (asked.url().endsWith('/draft')) return route.fulfill({ status: 200, headers, json: { address: '/a-page/', refusals: [] } });
        return route.fulfill({ status: 200, contentType: 'text/html', body: '<h1>The page</h1>', headers: { 'content-security-policy': `frame-ancestors ${origin}` } });
      });
      await page.getByRole('button', { name: 'Work with Test Repository' }).click();
      await page.getByText('Articles', { exact: true }).first().waitFor();
      // The service and Forgejo are asked with what Sveltia signed in with.
      await page.evaluate(() => localStorage.setItem('sveltia-cms.user', JSON.stringify({ ...JSON.parse(localStorage.getItem('sveltia-cms.user') ?? '{}'), token: 'a-token' })));
    }, { timeout: 120_000 });

    after(() => site?.close());

    test('a saved draft article\'s form shows Published with and Share links reading, switched off and busy, each in the room it keeps once it has read', async () => {
      const id = await saved('articles', async () => {
        await page.getByRole('textbox', { name: 'Working name', exact: true }).fill('The report');
        await page.getByRole('textbox', { name: 'Main headline', exact: true }).fill('The report');
      });
      service.posts = [statusOf('articles', id, 'article', 'The report'), statusOf('articles', 'pressrelease', 'article', 'The press release')];
      const held = holdBack();
      await open('articles', id);

      // Each field stands as it most often does once read, says that it reads, and offers nothing.
      await set().getByText('Reading the publishing set…').waitFor();
      await links().getByText('Reading the share links…').waitFor();
      assert.deepEqual((await busy()).sort(), ['group-status.publishedWith', 'konzilo-shares']);
      const pick = set().getByRole('combobox', { name: 'Add a post' });
      assert.equal(await pick.isDisabled(), true);
      assert.equal(await set().getByRole('button', { name: 'Add', exact: true }).isDisabled(), true);
      assert.equal(await set().getByText('The posts listed go out together with this one').count(), 1, 'its explanation is there from the first');
      assert.deepEqual(await links().getByRole('radio').evaluateAll((all) => all.map((one) => one.disabled)), [true, true]);
      assert.equal(await links().getByRole('button', { name: 'Make a share link' }).isDisabled(), true);
      assert.equal(await set().locator('[aria-live], [role="status"], [role="alert"]').count() + await links().locator('[aria-live], [role="status"], [role="alert"]').count(), 0, 'no reading line is a live region');
      await held.asked('the lock', 'the status', 'the sets', 'the links');

      held.letGo();
      await noneBusy();
      await set().getByText('This post is published alone.').waitFor();
      await links().getByText(HINT).waitFor();
      await links().getByText('No share links yet.').waitFor();
      assert.equal(await page.locator('[data-reading]').count(), 0);
      // The picker is on once the tab holds the form's lock too.
      await set().locator('select:enabled').waitFor();
      assert.deepEqual(await pick.locator('option').evaluateAll((all) => all.map((one) => one.textContent)), ['Choose a post', 'The press release (Article)']);
      assert.deepEqual(await links().getByRole('radio').evaluateAll((all) => all.map((one) => one.disabled)), [false, false]);
      assert.equal(await links().getByRole('button', { name: 'Make a share link' }).isDisabled(), false);
      await stoodStill();
    });

    test('the same form drawn anew by a choice of where the preview stands shows at once what it last read, with its controls on, reads again, and takes an answer that differs, each field in the room it had', async () => {
      // The service has heard of one post more since.
      service.posts = [...service.posts, statusOf('articles', 'appendix', 'article', 'The appendix')];
      const held = holdBack();
      await page.getByRole('button', { name: 'Show Editor Options' }).click();
      await page.locator('section.field').evaluateAll((fields) => {
        for (const field of fields) field.dataset.left = '';
      });
      await watchBody();
      await page.getByRole('menuitemradio', { name: 'Preview: off' }).click();
      await page.locator('section.field[data-left]').first().waitFor({ state: 'detached' });
      await body().waitFor();

      await set().getByText('This post is published alone.').waitFor();
      await links().getByText('No share links yet.').waitFor();
      await held.asked('the status', 'the sets', 'the links');
      assert.equal(await page.locator('[data-reading]').count(), 0);
      assert.deepEqual(await busy(), []);
      const pick = set().getByRole('combobox', { name: 'Add a post' });
      assert.equal(await pick.isDisabled(), false);
      assert.deepEqual(await pick.locator('option').evaluateAll((all) => all.map((one) => one.textContent)), ['Choose a post', 'The press release (Article)']);
      assert.equal(await links().getByRole('button', { name: 'Make a share link' }).isDisabled(), false);

      held.letGo();
      await pick.locator('option', { hasText: 'The appendix (Article)' }).waitFor({ state: 'attached' });
      await stoodStill();

      await page.getByRole('button', { name: 'Show Editor Options' }).click();
      await page.locator('section.field').evaluateAll((fields) => {
        for (const field of fields) field.dataset.left = '';
      });
      await page.getByRole('menuitemradio', { name: 'Preview: beside' }).click();
      await page.locator('section.field[data-left]').first().waitFor({ state: 'detached' });
      await body().waitFor();
    });

    test('a saved draft page\'s form, whose other fields take their room at once, stands wholly still from its first drawing until the fields have read', async () => {
      const id = await saved('pages', () => page.getByRole('textbox', { name: 'Title', exact: true }).fill('The guide'));
      service.posts = [...service.posts, statusOf('pages', id, 'page', 'The guide')];
      const held = holdBack();
      await open('pages', id);
      await set().getByText('Reading the publishing set…').waitFor();
      await links().getByText('Reading the share links…').waitFor();
      await held.asked('the lock', 'the status', 'the sets', 'the links');
      held.letGo();
      await noneBusy();
      await set().getByText('This post is published alone.').waitFor();
      await links().getByText('No share links yet.').waitFor();
      await stoodStill({ whole: true });
    });

    test('a saved post of a type of the site\'s own shows Publishing reading and busy too, and its form stands wholly still until all three have read', async () => {
      const id = await saved('notes', () => page.getByRole('textbox', { name: 'Title', exact: true }).fill('The figures'));
      service.posts = [...service.posts, statusOf('notes', id, 'note', 'The figures')];
      const held = holdBack();
      await open('notes', id);

      await publishing().getByText('Reading how publishing stands…').waitFor();
      await set().getByText('Reading the publishing set…').waitFor();
      await links().getByText('Reading the share links…').waitFor();
      assert.deepEqual((await busy()).sort(), ['group-status.publishedWith', 'konzilo-shares', 'publishing']);
      assert.equal(await publishing().locator('[aria-live], [role="status"], [role="alert"]').count(), 0, 'its reading line is no live region');

      held.letGo();
      await noneBusy();
      // Its status, in the one line it most often takes: the post's own, as the service answers
      // it, in the one pane of a site in one language.
      await publishing().getByRole('status').waitFor();
      assert.equal(await publishing().getByRole('status').locator('p').count(), 1);
      await publishing().getByRole('status').getByText('A draft, which is not on the site.').waitFor();
      await set().getByText('This post is published alone.').waitFor();
      await links().getByText('No share links yet.').waitFor();
      assert.equal(await page.locator('[data-reading]').count(), 0);
      await stoodStill({ whole: true });
    });

    test('a saved post that has gone out, whose form says published, keeps the room of the one line Published with then says, and its form stands wholly still', async () => {
      const id = await saved('pages', async () => {
        await page.getByRole('textbox', { name: 'Title', exact: true }).fill('The news');
        await page.getByRole('radio', { name: 'Published' }).click();
      });
      service.posts = [...service.posts, statusOf('pages', id, 'page', 'The news', { status: 'live', stillShown: true, wentOut: true, address: '/the-news/' })];
      const held = holdBack();
      await open('pages', id);

      await set().getByText('Reading the publishing set…').waitFor();
      // The list of its coming versions reads too, in the room of the line that says it has none,
      // under the line of its status, whose acts stand switched off until the lock is answered for.
      const versions = page.locator('section.field:not([data-left])[data-key-path="konzilo-coming-versions"]');
      await versions.getByText('Reading the coming versions…').waitFor();
      assert.deepEqual((await busy()).sort(), ['group-status.publishedWith', 'konzilo-coming-versions']);
      assert.equal(await versions.locator('[aria-live], [role="status"], [role="alert"]').count(), 0, 'its reading line is no live region');
      const acts = fieldAt('group-status.status').getByRole('button');
      assert.deepEqual(await acts.evaluateAll((all) => all.map((one) => [one.textContent, one.disabled])), [['New coming version', true], ['Unpublish', true]]);
      assert.equal(await set().getByRole('combobox').count(), 0, 'it offers nothing');
      // A published post's links need no reading.
      await links().getByText('A published post is shared by its address on the site.').waitFor();

      held.letGo();
      await noneBusy();
      await set().getByText(FREE).waitFor();
      assert.equal(await set().getByRole('combobox').count(), 0);
      await versions.getByText('This post has no coming version.').waitFor();
      await fieldAt('group-status.status').locator('button:enabled').first().waitFor();
      assert.deepEqual(await acts.evaluateAll((all) => all.map((one) => [one.textContent, one.disabled])), [['New coming version', false], ['Unpublish', false]]);
      await stoodStill({ whole: true });
    });

    // A post that went out at its moment, whose file still says scheduled, is shown published once
    // the status is read (ADR 0098): the fields that follow the status stand as a published post's
    // from the first, and none comes or goes.
    test('a saved post that went out at its moment, whose file still says scheduled, keeps the room of a published post\'s fields while the status is read, and its form stands wholly still', async () => {
      // Saved scheduled for a minute ago: the form takes a moment that lies ahead at Save, so the
      // page's clock stands a day back while it saves.
      const at = await page.evaluate(() => {
        const then = new Date(Date.now() - 60_000);
        const two = (number) => String(number).padStart(2, '0');
        return `${then.getFullYear()}-${two(then.getMonth() + 1)}-${two(then.getDate())}T${two(then.getHours())}:${two(then.getMinutes())}`;
      });
      const id = await saved('pages', async () => {
        await page.getByRole('textbox', { name: 'Title', exact: true }).fill('The launch');
        await page.getByRole('radio', { name: 'Scheduled' }).click();
        await fieldAt('group-status.date').locator('input[type="datetime-local"]').fill(at);
        await page.evaluate(() => {
          const Real = Date;
          const back = (now) => now - 86_400_000;
          window.konziloRealDate = Real;
          window.Date = class extends Real {
            constructor(...given) {
              super(...(given.length > 0 ? given : [back(Real.now())]));
            }

            static now() {
              return back(Real.now());
            }
          };
        });
      });
      await page.evaluate(() => {
        window.Date = window.konziloRealDate;
      });
      service.posts = [...service.posts, statusOf('pages', id, 'page', 'The launch', { status: 'live', stillShown: true, wentOut: true, address: '/the-launch/' })];
      const held = holdBack();
      await open('pages', id);

      await set().getByText('Reading the publishing set…').waitFor();
      assert.equal(await set().getByRole('combobox').count(), 0, 'it offers nothing');
      await links().getByText('A published post is shared by its address on the site.').waitFor();
      assert.equal(await fieldAt('group-status.triggers').count(), 0, 'no triggers');
      await held.asked('the lock', 'the status', 'the sets');

      held.letGo();
      await noneBusy();
      await set().getByText(FREE).waitFor();
      await fieldAt('group-status.status').locator('button:enabled').first().waitFor();
      assert.deepEqual(await fieldAt('group-status.status').getByRole('button').evaluateAll((all) => all.map((one) => one.textContent)), ['New coming version', 'Unpublish'], 'shown published');
      assert.equal(await fieldAt('group-status.triggers').count(), 0);
      await stoodStill({ whole: true });
    });

    test('has asked nothing outside, and broken no policy', () => {
      assert.deepEqual(seen.outside, []);
      assert.deepEqual(seen.refused, []);
      assert.deepEqual(seen.errors, []);
    });
  });
}
