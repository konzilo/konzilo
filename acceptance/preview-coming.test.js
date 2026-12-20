// A coming version in the live preview (ADRs 0032, 0098), in a site made from the site template in
// Compose, in Chromium. As a Reviewer reads it in a tab of its own: at now the post as
// it is published, with its coming versions listed in the toolbar and no link to a form; a
// scheduled one's entry, which shows the page as the version has it at its moment, with a post
// scheduled before it out too, and its moment on the timeline, named by its post's title; and a
// draft's entry, which shows the page with that draft on and no other. As an Editor meets it: a
// saved draft the site refuses, named with its refusal where its entry leads, and the toolbar's
// link there, which leads to the version's form, from which the way back leads to the post's form,
// where the post's coming versions are listed; the
// pane beside that form, which draws the post's page from the form, at the post's address, a
// refused component marked on it and counted beside Save, while the public page stays as it is;
// and the pane beside the post's own form, which shows the post as that form holds it, also while
// a coming version has gone out in the preview. The section component is this test's own.

import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';

import { idOf } from '../src/demo-source.js';
import { ENGINES } from './lib/editor.js';
import { askedOfPage, readOfPage } from './lib/pane-page.js';
import { makeSite, openEditor, runUnder, seeded, signIn, throughForgejo } from './lib/site.js';

// Free of the product's ceilings, which are not what this file proves (ADR 0014).
runUnder('free');

const ON_THE_PAGE = 60_000;
const STARTS_WITHIN = 240_000;

// A section with one setting of two values, which the draft coming version writes a third of.
const COMPONENTS = { section: { label: 'Section', form: 'container', body: 'blocks', attributes: { surface: { type: 'string', label: 'Surface', values: ['page', 'raised'], default: 'page' } } } };
const SECTION = '<section class="site-section" data-surface={Astro.props.surface} data-konzilo-block={Astro.props["data-konzilo-block"]}><slot /></section>\n';
const REFUSED_SECTION = ':::section{surface="dim"}\n\nWords in a section.\n\n:::';

// Each engine's own post and its coming versions, so that what one leaves in the preview is no
// other's: the published post, a post scheduled an hour before the scheduled coming version, that
// version, and three drafts, the first with a refused component, and two the site takes, of which
// the one chosen sorts first by its path, so that a rule that took the other, or every draft, would
// show the other. Each moment as a browser in Stockholm says it. Chromium's alone, which alone runs them.
const OF = Object.fromEntries(Object.keys(ENGINES).filter((name) => name === 'chromium').map((engine, index) => [engine, {
  post: `a303a000000${index}`,
  earlier: `a303b000000${index}`,
  scheduled: `c303a000000${index}`,
  draft: `c303b000000${index}`,
  second: `c303c000000${index}`,
  third: `c303d000000${index}`,
  address: `/the-offer-in-${engine}/`,
  earlierAddress: `/before-the-offer-in-${engine}/`,
  at: `2099-03-0${index + 1}T08:00:00Z`,
  earlierAt: `2099-03-0${index + 1}T07:00:00Z`,
  shownAt: `${index + 1} March 2099 at 09:00 CET`,
  earlierShownAt: `${index + 1} March 2099 at 08:00 CET`,
  title: `The offer in ${engine}`,
  earlierTitle: `Before the offer in ${engine}`,
  draftTitle: `The offer, soon, in ${engine}`,
  secondTitle: `The offer, closed, in ${engine}`,
  thirdTitle: `The offer, reopened, in ${engine}`,
  // What each page's main headline says.
  published: `No offer is open, in ${engine}`,
  open: `The offer is open, in ${engine}`,
  soon: `The offer opens soon, in ${engine}`,
  closed: `The offer has closed, in ${engine}`,
  reopened: `The offer has reopened, in ${engine}`,
  typed: `The offer opens on Monday, in ${engine}`,
  urgent: `No offer is open today, in ${engine}`,
}]));

describe('a coming version in the live preview', () => {
  let site;
  let token;

  const get = async (url, init) => {
    try {
      return await fetch(url, init);
    } catch (error) {
      if (!['ECONNRESET', 'UND_ERR_SOCKET'].includes(error.cause?.code)) throw error;
      return fetch(url, init);
    }
  };
  const until = async (check, within = ON_THE_PAGE) => {
    const deadline = Date.now() + within;
    for (;;) {
      try {
        return await check();
      } catch (error) {
        if (Date.now() > deadline) throw error;
        await new Promise((go) => setTimeout(go, 250));
      }
    }
  };
  // The public site's page at an address.
  const onTheSite = async (address) => (await get(`${site.origin.site}${address}`)).text();

  before(async () => {
    site = await makeSite({ name: `accept-preview-coming-${process.pid}`, people: 'anna:admin,ebba:editor,rut:reviewer' });
    // An article takes a section, which the site draws by a component of its own.
    const described = join(site.directory, 'site-description.json');
    const description = JSON.parse(readFileSync(described, 'utf8'));
    description.components = COMPONENTS;
    description.types.article = { ...description.types.article, elements: [...description.types.article.elements, 'section'] };
    writeFileSync(described, `${JSON.stringify(description, null, 2)}\n`);
    writeFileSync(join(site.directory, 'src/components/Section.astro'), SECTION);
    const configured = join(site.directory, 'astro.config.mjs');
    const config = readFileSync(configured, 'utf8');
    const directives = "directives: { form: './src/components/Form.astro' }";
    assert.ok(config.includes(directives), 'the template gives its form component through directives');
    writeFileSync(configured, config.replace(directives, "directives: { form: './src/components/Form.astro', section: './src/components/Section.astro' }"));
    site.up('--build');
    token = site.state('instance-token');

    // Saved as the Editor saves, from the source of an article of the demo content.
    const contents = `${site.origin.git}/api/v1/repos/${site.name}/source/contents`;
    const headers = { authorization: `token ${token}`, 'content-type': 'application/json' };
    const save = async (path, text) => {
      const answer = await get(`${contents}/${path}?sudo=ebba`, { method: 'POST', headers, body: JSON.stringify({ content: Buffer.from(text).toString('base64'), message: 'A save' }) });
      assert.equal(answer.status, 201, path);
    };
    const golden = Buffer.from((await (await get(`${contents}/articles/${idOf('articles', 'golden-harbours-and-the-harbour')}.md`, { headers })).json()).content, 'base64').toString('utf8');
    const article = ({ title, headline, slug, status, date, more = '', body = '' }) => golden
      .replace(/^title: .*$/m, `title: ${JSON.stringify(title)}`)
      .replace(/^headline: .*$/m, `headline: ${JSON.stringify(headline)}`)
      .replace(/^slug: .*$/m, `slug: ${JSON.stringify(slug)}`)
      .replace(/^status: .*$/m, `status: ${JSON.stringify(status)}`)
      .replace(/^date: .*$/m, (line) => (date ? `date: ${date}` : line))
      // A teaser's headline follows an eyebrow, which would stand before the title.
      .replace(/^eyebrow: .*\n/m, '')
      .replace(/^---\n/, `---\n${more}`)
      .concat(body);
    for (const [engine, of] of Object.entries(OF)) {
      const slug = `the-offer-in-${engine}`;
      const version = (given) => article({ slug, ...given, more: `versionOf: ${JSON.stringify(of.post)}\n${given.more ?? ''}` });
      await save(`articles/${of.post}.md`, article({ title: of.title, headline: of.published, slug, status: 'published' }));
      await save(`articles/${of.earlier}.md`, article({ title: of.earlierTitle, headline: of.earlierTitle, slug: `before-the-offer-in-${engine}`, status: 'scheduled', date: of.earlierAt }));
      await save(`articles-coming/${of.scheduled}.md`, version({ title: `The offer, open, in ${engine}`, headline: of.open, status: 'scheduled', more: `moment: ${of.at}\n` }));
      await save(`articles-coming/${of.draft}.md`, version({ title: of.draftTitle, headline: of.soon, status: 'draft', body: `\n${REFUSED_SECTION}\n` }));
      await save(`articles-coming/${of.second}.md`, version({ title: of.secondTitle, headline: of.closed, status: 'draft' }));
      await save(`articles-coming/${of.third}.md`, version({ title: of.thirdTitle, headline: of.reopened, status: 'draft' }));
    }
    // Until the public site has each post as it is published.
    for (const of of Object.values(OF)) await until(async () => assert.ok((await onTheSite(of.address)).includes(of.published), `${of.address} is not on the public site yet`), 300_000);
  }, { timeout: 1_200_000 });

  after(() => site?.remove());

  const paneOf = (page) => page.frameLocator('iframe.preview');
  const frameOf = (page) => paneOf(page).frameLocator('iframe');
  // What the page in a form's pane says in its main headline, read as acceptance/lib/pane-page.js
  // reads a page that may be drawn again, and the address the pane's frame is at.
  const headlinesIn = (page) => readOfPage(frameOf(page), frameOf(page).locator('h1'), (all) => all.map((one) => one.textContent.trim()));
  const paneShows = (page, headline, within = ON_THE_PAGE) => until(async () => assert.deepEqual(await headlinesIn(page), [headline]), within);
  const paneAddress = async (page) => new URL(await paneOf(page).locator('iframe').getAttribute('src'));
  // What each mark on the pane's page says.
  const marksIn = (page) => askedOfPage(frameOf(page), () => frameOf(page).locator('konzilo-preview-marks .layer').evaluateAll((layers) => layers.map((layer) => layer.textContent.trim())));

  // The toolbar of a page in a tab of its own: what it says of the page, the moment it shows, the
  // post's coming versions as it lists them, each by its words with whether it is the one shown,
  // and the timeline.
  const toolbar = (page) => page.getByRole('region', { name: 'Live preview' });
  const listed = (page) => toolbar(page).getByRole('list', { name: 'Coming versions:' }).getByRole('link');
  const toolbarOn = async (page) => {
    await toolbar(page).waitFor({ timeout: ON_THE_PAGE });
    return {
      says: (await toolbar(page).locator('.says').textContent()).trim(),
      moment: await toolbar(page).getByRole('combobox', { name: 'The site at' }).inputValue(),
      coming: await listed(page).evaluateAll((all) => all.map((link) => [link.textContent.trim(), link.getAttribute('aria-current')])),
      timeline: await toolbar(page).getByRole('combobox', { name: 'The site at' }).locator('option').evaluateAll((all) => all.map((one) => one.textContent)),
      edits: await toolbar(page).getByRole('link', { name: 'Edit this page' }).count(),
    };
  };
  // A page in a tab once its main headline says `headline`, the preview starting or its moment
  // being prepared meanwhile, which each such page waits for by itself.
  const tabShows = (page, headline, within = ON_THE_PAGE) => page.getByRole('heading', { level: 1, name: headline, exact: true }).waitFor({ timeout: within });
  // What a page in a tab answers with, once it is no notice that the page is being prepared.
  const answeredAt = (page, path) => until(async () => {
    const answer = await page.goto(`${site.origin.preview}${path}`);
    assert.notEqual(answer.status(), 503, `${path} is still being prepared`);
    return answer.status();
  });

  // Chromium alone: what the preview shows of a coming version, and to whom, is the service's (ADR 0014).
  for (const engine of Object.keys(ENGINES).filter((name) => name === 'chromium')) {
    describe(`in ${engine}`, () => {
      const of = OF[engine];
      const entries = [[of.shownAt, null], [`Draft: ‘${of.draftTitle}’`, null], [`Draft: ‘${of.secondTitle}’`, null], [`Draft: ‘${of.thirdTitle}’`, null]];
      const current = (at) => entries.map(([words], index) => [words, index === at ? 'page' : null]);

      test('a Reviewer reads the post as published at now, a scheduled coming version at its moment and a draft by choosing it, and is led to no form', { timeout: 600_000 }, async () => {
        const browser = await ENGINES[engine].launch();
        try {
          const page = await (await browser.newContext({ locale: 'en-GB', timezoneId: 'Europe/Stockholm' })).newPage();
          await page.goto(`${site.origin.preview}${of.address}`);
          assert.ok(page.url().startsWith(`${site.origin.git}/user/login`), page.url());
          await throughForgejo(page, site, page.waitForURL((url) => url.origin === site.origin.preview, { timeout: 120_000 }), seeded(site, 'rut'));

          // Now: the post as it is published, with its coming versions listed, a scheduled one by
          // its moment first, and its moment on the timeline, named by its post's title.
          await tabShows(page, of.published, STARTS_WITHIN);
          const now = await toolbarOn(page);
          assert.match(now.says, /^Published/);
          assert.equal(now.moment, 'now');
          assert.deepEqual(now.coming, entries);
          assert.ok(now.timeline.includes(`${of.earlierShownAt}: ${of.earlierTitle}`), now.timeline.join(' | '));
          assert.ok(now.timeline.includes(`${of.shownAt}: ${of.title} (coming version)`), now.timeline.join(' | '));
          assert.equal(now.edits, 0, 'a Reviewer is led to no form');
          assert.equal(await answeredAt(page, of.earlierAddress), 404, 'the post scheduled before it is not out now');

          // The scheduled one's entry: the page as the version has it, at its moment, with the post
          // scheduled before it out too.
          await page.goto(`${site.origin.preview}${of.address}`);
          await tabShows(page, of.published);
          await listed(page).filter({ hasText: of.shownAt }).click();
          await tabShows(page, of.open);
          assert.equal(new URL(page.url()).pathname, of.address, 'at the post\'s address');
          const then = await toolbarOn(page);
          assert.equal(then.says, `Coming version, scheduled: goes out ${of.shownAt}`);
          assert.equal(then.moment, of.at);
          assert.deepEqual(then.coming, current(0));
          assert.equal(then.edits, 0);
          assert.equal(await answeredAt(page, of.earlierAddress), 200);
          await tabShows(page, of.earlierTitle);

          // A draft's entry: the page with that draft on, now, and the other draft the site takes,
          // which would be the post by any rule that put more than the one chosen on, on nowhere.
          await page.goto(`${site.origin.preview}${of.address}`);
          await tabShows(page, of.open);
          await listed(page).filter({ hasText: of.secondTitle }).click();
          await tabShows(page, of.closed);
          assert.equal(new URL(page.url()).pathname, of.address);
          const chosen = await toolbarOn(page);
          assert.equal(chosen.says, 'Draft coming version');
          assert.equal(chosen.moment, 'now');
          assert.deepEqual(chosen.coming, current(2));
          assert.equal(chosen.edits, 0);
          assert.equal(await page.getByText(of.reopened).count(), 0, 'the other draft is not on');
          assert.equal(await page.getByText(of.open).count(), 0);

          // And back to the page without it: the post as it is published.
          await toolbar(page).getByRole('link', { name: 'Show the page without it' }).click();
          await tabShows(page, of.published);
          assert.deepEqual((await toolbarOn(page)).coming, entries);

          // The public site has had none of it.
          const live = await onTheSite(of.address);
          assert.ok(live.includes(of.published));
          for (const words of [of.open, of.soon, of.closed, of.reopened]) assert.ok(!live.includes(words), words);
          assert.equal((await get(`${site.origin.site}${of.earlierAddress}`)).status, 404);
        } finally {
          await browser.close();
        }
      });

      test('an Editor is led from the page shown with a coming version to its form, whose pane draws the post\'s page from the form with a refused component marked and counted, and the post\'s own form\'s pane shows the post as that form holds it', { timeout: 900_000 }, async () => {
        const session = await openEditor(engine, site, { timeZone: 'Europe/Stockholm' });
        try {
          await signIn(session, site, seeded(site, 'ebba'));
          await session.page.getByText('Articles').first().waitFor({ timeout: 60_000 });

          // In a tab of the live preview, signed in to Forgejo already: the entry of the draft the
          // site refuses, for the section it holds, leads to a page that names the refusal, by the
          // post's title, and from it the toolbar leads to the draft's form, in the same tab.
          const page = await session.context.newPage();
          // A form left with changes unsaved asks first, and the test leaves it.
          page.on('dialog', (dialog) => dialog.accept());
          await page.goto(`${site.origin.preview}${of.address}`);
          await tabShows(page, of.published, STARTS_WITHIN);
          await listed(page).filter({ hasText: of.draftTitle }).click();
          await tabShows(page, 'This coming version cannot be published yet');
          assert.equal(new URL(page.url()).pathname, of.address);
          assert.match(await page.locator('main').textContent(), new RegExp(`what is saved of this coming version of ‘${of.title}’`));
          assert.equal(await page.locator('main li').count(), 1, 'its one refusal');
          assert.equal((await toolbarOn(page)).says, 'Draft coming version');
          const form = `${site.origin.admin}/#/collections/articles-coming/entries/${of.draft}`;
          assert.equal(await toolbar(page).getByRole('link', { name: 'Edit this page' }).getAttribute('href'), form);
          await toolbar(page).getByRole('link', { name: 'Edit this page' }).click();
          await page.waitForURL(form);
          const headline = page.getByRole('textbox', { name: 'Main headline', exact: true });
          await headline.waitFor({ timeout: ON_THE_PAGE });
          assert.equal(await headline.inputValue(), of.soon);

          // Sveltia's way back from that form leads to the post's form, in a tab that came to the
          // coming version from the live preview: it says that the post is published, and lists
          // the post's coming versions, by which the draft's form opens again.
          await page.getByRole('button', { name: 'Cancel Editing' }).click();
          await page.waitForFunction((hash) => window.location.hash === hash, `#/collections/articles/entries/${of.post}`, { timeout: ON_THE_PAGE });
          await page.waitForFunction((words) => [...document.querySelectorAll('input')].some((input) => input.value === words), of.published, { timeout: ON_THE_PAGE });
          await page.locator('[data-key-path="group-status.status"]').getByRole('group', { name: 'Status' }).getByText('Published', { exact: true }).waitFor({ timeout: ON_THE_PAGE });
          const versions = page.locator('section.field[data-key-path="konzilo-coming-versions"]');
          for (const id of [of.scheduled, of.draft, of.second]) await versions.locator(`li[data-version="${id}"]`).waitFor({ timeout: ON_THE_PAGE });
          await versions.locator(`li[data-version="${of.draft}"]`).getByRole('link').click();
          await page.waitForFunction((hash) => window.location.hash === hash, `#/collections/articles-coming/entries/${of.draft}`, { timeout: ON_THE_PAGE });
          await page.waitForFunction((words) => [...document.querySelectorAll('input')].some((input) => input.value === words), of.soon, { timeout: ON_THE_PAGE });
          assert.equal(await headline.inputValue(), of.soon);

          // Its pane: the post's page, drawn from the form, at the post's address, with the refused
          // component marked on it and counted beside Save.
          await paneShows(page, of.soon, STARTS_WITHIN);
          const shown = await paneAddress(page);
          assert.equal(shown.pathname, of.address);
          assert.equal(shown.searchParams.get('konzilo-version'), `articles-coming/${of.draft}`);
          await until(async () => assert.deepEqual(await marksIn(page), ['1 problem']));
          await page.locator('.konzilo-refusals-button').filter({ hasText: '1 problem on the page' }).waitFor({ timeout: ON_THE_PAGE });

          // A change typed in the form shows on the post's page in the pane, and the public page is
          // as it was.
          await headline.fill(of.typed);
          await paneShows(page, of.typed);
          assert.equal((await paneAddress(page)).pathname, of.address);
          await until(async () => assert.deepEqual(await marksIn(page), ['1 problem']));
          const live = await onTheSite(of.address);
          assert.ok(live.includes(of.published));
          for (const words of [of.typed, of.soon]) assert.ok(!live.includes(words), words);

          // The second draft set to published in its own form, and not saved: the preview shows the
          // post as that coming version from now, as it shows every draft being edited.
          const other = await session.context.newPage();
          await other.goto(`${site.origin.admin}/#/collections/articles-coming/entries/${of.second}`);
          await other.getByRole('textbox', { name: 'Main headline', exact: true }).waitFor({ timeout: ON_THE_PAGE });
          await paneShows(other, of.closed, STARTS_WITHIN);
          await other.getByRole('radio', { name: 'Published' }).click();
          const atNow = async () => {
            const answer = await session.context.request.get(`${site.origin.preview}${of.address}`, { headers: { accept: 'text/html' } });
            return { status: answer.status(), page: await answer.text() };
          };
          await until(async () => {
            const { status, page: drawn } = await atNow();
            assert.equal(status, 200);
            assert.ok(drawn.includes(of.closed), 'a tab at now shows the post as the coming version set to published');
          });

          // The post's own form, opened with that coming version out in the preview: its pane shows
          // the post as the form holds it, with a change typed in it, and no coming version.
          await page.evaluate((hash) => {
            window.location.hash = hash;
          }, `#/collections/articles/entries/${of.post}`);
          await page.waitForFunction((words) => [...document.querySelectorAll('input')].some((input) => input.value === words), of.published, { timeout: ON_THE_PAGE });
          await paneShows(page, of.published);
          const own = await paneAddress(page);
          assert.equal(own.pathname, of.address);
          assert.equal(own.searchParams.get('konzilo-version'), `articles/${of.post}`);
          await page.getByRole('textbox', { name: 'Main headline', exact: true }).fill(of.urgent);
          await paneShows(page, of.urgent);
          assert.ok((await atNow()).page.includes(of.closed), 'while a tab at now goes on showing the coming version');
          assert.ok((await onTheSite(of.address)).includes(of.published));

          assert.deepEqual(session.seen.refused, []);
          assert.deepEqual(session.seen.outside, []);
        } finally {
          await session.browser.close();
        }
      });
    });
  }
});
