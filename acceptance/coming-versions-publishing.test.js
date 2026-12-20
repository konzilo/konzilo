// A coming version's publish status and the *Publishing* page's part of the coming versions (ADR
// 0098), in a site in Compose, with the coming versions written into the source as files: the
// service answers each one's status under its own path, apart from the posts', a draft's, a
// scheduled one's with what would refuse it, a held-back and a failed one's, and one that waits
// for its post; it answers a post's coming versions in the order of their moments, drafts last,
// each with who saved it last; and in Chromium the *Publishing* page has no part of
// coming versions while the site has none, then lists them in a part of their own after the posts,
// each by its post's title, the scheduled one with its foreseen refusal and the failed one among
// the posts too, and the link chooser of a body finds the post and no coming version of it.
//
// The copy starts with the two coming versions of the core's demo content, a draft and a scheduled
// one (ADR 0025), which no form has saved: the service answers them, and the *Publishing* page
// lists them, as the seed wrote them. An Admin then deletes both, so that the site has none.

import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';

import { sourcePost } from '../tests/lib/intake.js';
import { ENGINES, openEditor, seeded, signIn } from './lib/editor.js';
import { makeSite } from './lib/site.js';

const USER = 'sveltia-cms.user';
// The post the coming versions are of, which the demo content publishes.
const TITLE = 'Quiet harbours and the lantern';
// The coming versions of that post, each by its own ID, and the moments of the two that have one.
const DRAFT = 'cvdraft00000';
const SCHEDULED = 'cvscheduled0';
const HELD = 'cvheldback00';
const FAILED = 'cvfailed0000';
const FIRST = '2031-03-01T08:00:00Z';
const LATER = '2031-06-01T08:00:00Z';
// A draft post that holds the publishing set of one of them, and an unpublished post with a
// scheduled coming version of its own.
const HOLDER = 'cvholder0000';
const UNPUBLISHED = 'cvunpubl0000';
const WAITING = 'cvwaiting000';
const coming = (id) => `articles-coming/${id}.md`;
// A body the site refuses: a form, which an article does not take.
const REFUSED = '::form{name="contact"}';
const REFUSAL = /this kind of post cannot hold /;

describe('the coming versions\' publish status, and their part of the Publishing page', () => {
  let site;
  let token;
  let user;
  let post;
  let other;
  let ebba;

  const get = async (url, init) => {
    try {
      return await fetch(url, init);
    } catch (error) {
      if (!['ECONNRESET', 'UND_ERR_SOCKET'].includes(error.cause?.code)) throw error;
      return fetch(url, init);
    }
  };
  const repository = () => `/repos/${site.name}/source`;
  const api = async (path, init = {}) => {
    const answer = await get(`${site.origin.git}/api/v1${path}`, { ...init, headers: { authorization: `token ${token}`, ...(init.body ? { 'content-type': 'application/json' } : {}) } });
    assert.ok(answer.ok, `${path}: ${answer.status}`);
    const text = await answer.text();
    return text ? JSON.parse(text) : null;
  };
  const textOf = async (path) => Buffer.from((await api(`${repository()}/contents/${path}`)).content, 'base64').toString();
  // What the service answers whoever may write, at `path`.
  const asked = async (path) => {
    const answer = await get(`${site.origin.admin}${path}`, { headers: { authorization: `token ${token}` } });
    assert.equal(answer.status, 200, path);
    return answer.json();
  };
  const status = () => asked('/_konzilo/status');
  // The answer of how publishing stands, once `holds(answer)`, or as it was when the time was up.
  const statusOnce = async (holds, { within = 120_000 } = {}) => {
    const deadline = Date.now() + within;
    for (;;) {
      const answer = await status();
      if (holds(answer) || Date.now() > deadline) return answer;
      await new Promise((go) => setTimeout(go, 500));
    }
  };
  const comingIn = (answer, id) => answer.coming.find(({ file }) => file === coming(id));

  // The post's source file as a coming version of it: what the post holds, with a status of its
  // own, the post's ID, and its moment and its body where it has its own.
  const versionOf = (text, { status: own, moment, body }) => {
    const [, front, rest] = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(text);
    const lines = front.split('\n').filter((line) => !/^status:/.test(line));
    return `---\n${[...lines, `status: ${own}`, `versionOf: ${post.id}`, ...(moment ? [`moment: ${moment}`] : [])].join('\n')}\n---\n${body ?? rest}`;
  };

  // The editor in `engine`, signed in as the Editor who signed in before, on its *Publishing* page.
  const onPublishing = async (engine) => {
    const session = await openEditor(engine, site);
    session.page.on('dialog', (dialog) => dialog.accept());
    await session.page.evaluate(([key, held]) => localStorage.setItem(key, held), [USER, user]);
    await session.page.reload();
    await session.page.getByRole('radio', { name: 'Publishing' }).click({ timeout: 60_000 });
    await session.page.getByRole('row', { name: new RegExp(`^${TITLE}`) }).getByText('Live on the site.').waitFor({ timeout: 60_000 });
    return session;
  };
  const part = (page) => page.getByRole('table', { name: 'Coming versions' });
  const rowOf = (page, id) => part(page).locator('tr', { has: page.locator(`a[href="#/collections/articles-coming/entries/${id}"]`) });

  before(async () => {
    site = await makeSite({ name: `accept-coming-${process.pid}`, people: 'anna:admin,ebba:editor' });
    site.up('--build');
    token = site.state('instance-token');
    const session = await openEditor('chromium', site);
    try {
      await signIn(session, site, seeded(site, 'ebba'));
      await session.page.getByText('Articles').first().waitFor({ timeout: 60_000 });
      user = await session.page.evaluate((key) => localStorage.getItem(key), USER);
    } finally {
      await session.browser.close();
    }
    const account = await api('/users/ebba');
    ebba = account.full_name || account.login;
    const live = (await statusOnce(({ posts }) => posts.some((one) => one.title === TITLE && one.status === 'live'))).posts.filter((one) => one.type === 'article' && one.status === 'live');
    post = live.find((one) => one.title === TITLE);
    other = live.find((one) => one.title !== TITLE && /^[A-Z][a-z]+ [a-z]+ and the [a-z]+$/.test(one.title));
    assert.ok(post && other, 'the demo content publishes the post and another article of plain paragraphs');
  }, { timeout: 1_200_000 });

  after(() => site?.remove());

  describe('with the coming versions of the core\'s demo content, as the seed wrote them', () => {
    // The two, by their status.
    const demo = async () => {
      const answer = await statusOnce(({ coming: all }) => all.length === 2 && all.some(({ at }) => at));
      return { answer, draft: answer.coming.find((one) => one.status === 'draft'), scheduled: answer.coming.find((one) => one.status === 'scheduled') };
    };

    test('the service answers the two, each by its page\'s title, apart from the posts: a draft, and one scheduled for thirty days after the seeding, which its post\'s coming versions hold too', async () => {
      const { answer, draft, scheduled } = await demo();
      assert.deepEqual([draft, scheduled].map((one) => one && { folder: one.file.split('/')[0], type: one.type, title: one.title, dateByMoment: one.dateByMoment }), [
        { folder: 'pages-coming', type: 'page', title: 'Patient harbours and the lantern', dateByMoment: false },
        { folder: 'pages-coming', type: 'page', title: 'Early lanterns and the library', dateByMoment: false },
      ]);
      assert.equal(answer.coming.length, 2);
      assert.deepEqual(answer.posts.filter(({ file }) => file.startsWith('pages-coming/')), [], 'no coming version among the posts');
      for (const one of [draft, scheduled]) {
        const page = answer.posts.find(({ file }) => file === `pages/${one.versionOf}.md`);
        assert.deepEqual({ status: page?.status, title: page?.title }, { status: 'live', title: one.title }, 'its page is left as it is');
      }
      // The seed notes when it was done, after it had written the demo content.
      const seededAt = new Date(site.state('seeded')).getTime();
      const at = new Date(scheduled.at).getTime();
      const DAY = 86_400_000;
      assert.ok(at <= seededAt + 30 * DAY && at > seededAt + 29 * DAY, `${scheduled.at}, seeded ${new Date(seededAt).toISOString()}`);
      assert.deepEqual(scheduled.foreseen ?? [], [], 'nothing would refuse it');
      const { versions } = await asked(`/_konzilo/coming-versions?collection=pages&post=${scheduled.versionOf}`);
      assert.deepEqual(versions.map(({ id, collection, languages }) => ({ id, collection, languages: languages.map(({ language, status: own, moment, dateByMoment }) => ({ language, status: own, moment: new Date(moment).getTime(), dateByMoment })) })), [
        { id: scheduled.id, collection: 'pages-coming', languages: [{ language: null, status: 'scheduled', moment: at, dateByMoment: false }] },
      ]);
    }, { timeout: 180_000 });

    test('the Publishing page lists the two in the part of the coming versions, each by its page\'s title, leading to its form, in chromium', async () => {
      const { draft, scheduled } = await demo();
      const session = await onPublishing('chromium');
      try {
        const { page } = session;
        await part(page).waitFor({ timeout: 30_000 });
        const row = (one) => part(page).locator('tr', { has: page.locator(`a[href="#/collections/pages-coming/entries/${one.id}"]`) });
        await row(draft).getByText('A draft, which is not on the site.').waitFor();
        assert.equal(await row(draft).getByRole('link').textContent(), 'Patient harbours and the lantern');
        await row(scheduled).getByText(/^Scheduled: goes live .+\.$/).waitFor();
        assert.equal(await row(scheduled).getByText('It will be refused').count(), 0);
        assert.equal(await row(scheduled).getByRole('link').textContent(), 'Early lanterns and the library');
        assert.equal(await part(page).locator('tbody tr').count(), 2);
        assert.deepEqual(session.seen.refused, []);
        assert.deepEqual(session.seen.outside, []);
      } finally {
        await session.browser.close();
      }
    });
  });

  describe('where the site has no coming version', () => {
    // An Admin deletes the demo content's two, in one save.
    before(async () => {
      const held = await api(`${repository()}/contents/pages-coming`);
      assert.equal(held.length, 2, 'the demo content\'s two');
      await api(`${repository()}/contents?sudo=anna`, {
        method: 'POST',
        body: JSON.stringify({ message: 'Delete the coming versions', files: held.map(({ path, sha }) => ({ operation: 'delete', path, sha })) }),
      });
      await statusOnce(({ coming: all }) => all.length === 0);
    });

    test('the service answers none', async () => {
      assert.deepEqual((await status()).coming, []);
      assert.deepEqual(await asked(`/_konzilo/coming-versions?collection=articles&post=${post.id}`), { versions: [] });
    });

    // Chromium alone: the Publishing page shows what the service answers (ADR 0014).
    for (const engine of Object.keys(ENGINES).filter((name) => name === 'chromium')) {
      test(`the Publishing page has no part of coming versions, in ${engine}`, async () => {
        const session = await onPublishing(engine);
        try {
          const { page } = session;
          assert.equal(await page.locator('section[data-coming]').count(), 0);
          assert.equal(await page.getByRole('heading', { name: 'Coming versions' }).count(), 0);
          assert.deepEqual(session.seen.refused, []);
          assert.deepEqual(session.seen.outside, []);
        } finally {
          await session.browser.close();
        }
      });
    }
  });

  describe('with coming versions in the source', () => {
    before(async () => {
      const text = await textOf(post.file);
      const category = (await api(`${repository()}/contents/categories`))[0].name.replace(/\.json$/, '');
      const article = (title, fields) => sourcePost({ title, slug: title.toLowerCase().replaceAll(' ', '-'), date: '2026-01-01T10:00:00Z', headline: title, category: [category], ...fields }, 'Plain words.');
      const files = {
        [coming(DRAFT)]: versionOf(text, { status: 'draft' }),
        [coming(SCHEDULED)]: versionOf(text, { status: 'scheduled', moment: FIRST, body: `${REFUSED}\n` }),
        [coming(HELD)]: versionOf(text, { status: 'scheduled', moment: LATER }),
        [coming(FAILED)]: versionOf(text, { status: 'published', body: `${REFUSED}\n` }),
        [`articles/${HOLDER}.md`]: article('A press release', { status: 'draft' }),
        [`articles/${UNPUBLISHED}.md`]: article('Not out yet', { status: 'draft' }),
        [coming(WAITING)]: article('Not out yet', { status: 'scheduled', moment: FIRST, versionOf: UNPUBLISHED }),
        'publishing-sets.json': `${JSON.stringify({ sets: [{ members: [{ post: HELD }, { post: HOLDER }] }] }, null, 2)}\n`,
      };
      // One save, as the Editor, so that one build reads them all.
      await api(`${repository()}/contents?sudo=ebba`, {
        method: 'POST',
        body: JSON.stringify({ message: 'Coming versions', files: Object.entries(files).map(([path, contents]) => ({ operation: 'create', path, content: Buffer.from(contents).toString('base64') })) }),
      });
    });

    test('the service answers each one\'s status under its own path, apart from the posts: a draft, a scheduled one with what would refuse it, a held-back one, a failed one, and one that waits for its post', async () => {
      // The check of what waits runs after the build, and Forgejo records who pushed a moment after.
      const answer = await statusOnce(({ coming: all }) => comingIn({ coming: all }, SCHEDULED)?.foreseen?.length > 0 && comingIn({ coming: all }, FAILED)?.status === 'failed' && all.every(({ saved }) => saved?.account));
      assert.deepEqual(answer.coming.map(({ file }) => file).sort(), [DRAFT, FAILED, HELD, SCHEDULED, WAITING].map(coming).sort());
      assert.deepEqual(answer.posts.filter(({ file }) => file.startsWith('articles-coming/')), [], 'no coming version among the posts');
      const draft = comingIn(answer, DRAFT);
      assert.deepEqual({ status: draft.status, title: draft.title, versionOf: draft.versionOf, type: draft.type, id: draft.id }, { status: 'draft', title: TITLE, versionOf: post.id, type: 'article', id: DRAFT });
      const scheduled = comingIn(answer, SCHEDULED);
      assert.deepEqual({ status: scheduled.status, at: new Date(scheduled.at).toISOString() }, { status: 'scheduled', at: new Date(FIRST).toISOString() });
      assert.deepEqual(scheduled.foreseen.map(({ name, foreseen }) => ({ name, foreseen })), [{ name: 'refusal.element-not-taken', foreseen: true }]);
      const held = comingIn(answer, HELD);
      assert.deepEqual({ status: held.status, holder: held.heldBy.id, why: held.heldBy.why }, { status: 'held-back', holder: HOLDER, why: 'draft' });
      const failed = comingIn(answer, FAILED);
      assert.deepEqual({ status: failed.status, refusals: failed.refusals.map(({ name }) => name) }, { status: 'failed', refusals: ['refusal.element-not-taken'] });
      const waiting = comingIn(answer, WAITING);
      assert.deepEqual({ status: waiting.status, at: new Date(waiting.at).toISOString(), versionOf: waiting.versionOf }, { status: 'waiting-for-post', at: new Date(FIRST).toISOString(), versionOf: UNPUBLISHED });
      for (const one of answer.coming) assert.equal(one.saved.account.login, 'ebba', one.file);
      assert.equal(answer.posts.find(({ file }) => file === post.file).status, 'live', 'the post is left as it is');
    }, { timeout: 180_000 });

    test('the service answers the post\'s coming versions in the order of their moments, drafts last, each with its status, its moment and its last save', async () => {
      const { versions } = await asked(`/_konzilo/coming-versions?collection=articles&post=${post.id}`);
      assert.deepEqual(versions.map(({ id, collection, languages }) => ({ id, collection, languages: languages.map(({ language, status: own, moment, dateByMoment, saved }) => ({ language, status: own, moment, dateByMoment, by: saved.account.login })) })), [
        { id: SCHEDULED, collection: 'articles-coming', languages: [{ language: null, status: 'scheduled', moment: FIRST, dateByMoment: false, by: 'ebba' }] },
        { id: HELD, collection: 'articles-coming', languages: [{ language: null, status: 'held-back', moment: LATER, dateByMoment: false, by: 'ebba' }] },
        { id: FAILED, collection: 'articles-coming', languages: [{ language: null, status: 'failed', moment: null, dateByMoment: false, by: 'ebba' }] },
        { id: DRAFT, collection: 'articles-coming', languages: [{ language: null, status: 'draft', moment: null, dateByMoment: false, by: 'ebba' }] },
      ]);
      assert.ok(Date.parse(versions[0].languages[0].saved.moment) > Date.now() - 3_600_000, 'saved within the hour');
    });

    // Chromium alone: the Publishing page and the link chooser list what is there (ADR 0014).
    for (const engine of Object.keys(ENGINES).filter((name) => name === 'chromium')) {
      test(`the Publishing page lists them in a part of their own after the posts, each by its post's title, with a foreseen refusal and the last save, and a failed one among the posts too, in ${engine}`, async () => {
        const session = await onPublishing(engine);
        try {
          const { page } = session;
          await part(page).waitFor({ timeout: 30_000 });
          assert.equal(await page.getByRole('heading', { name: 'Coming versions' }).count(), 1);
          assert.deepEqual(await part(page).getByRole('columnheader').allTextContents(), ['Post', 'Status', 'Last saved']);
          assert.equal(await page.locator('table').evaluateAll((tables) => tables.map((table) => table.getAttribute('aria-labelledby') !== null).join()), 'false,true', 'after the posts');

          const draft = rowOf(page, DRAFT);
          await draft.getByText('A draft, which is not on the site.').waitFor();
          assert.equal(await draft.getByRole('link').textContent(), TITLE);
          assert.match(await draft.getByRole('cell').last().textContent(), new RegExp(` by ${ebba}$`));

          const scheduled = rowOf(page, SCHEDULED);
          await scheduled.getByText(/^Scheduled: goes live .+ It will be refused on .+:$/).waitFor();
          await scheduled.getByText(REFUSAL).waitFor();
          assert.equal(await scheduled.getByRole('link').textContent(), TITLE);

          await rowOf(page, HELD).getByText('Held back: waits for its publishing set, since ‘A press release’ is still a draft.').waitFor();
          await rowOf(page, WAITING).getByText(/^Waits for its post to be published, and goes out .+ at the earliest\.$/).waitFor();
          assert.equal(await rowOf(page, WAITING).getByRole('link').textContent(), 'Not out yet');

          // The failed one stands in its own part, and among the posts, named as a coming version.
          await rowOf(page, FAILED).getByText('Could not be published. The post is left as it is.').waitFor();
          const among = page.locator('table').first().getByRole('row', { name: new RegExp(`^Coming version of ‘${TITLE}’`) });
          await among.getByText('Could not be published. The post is left as it is.').waitFor();
          await among.getByText(REFUSAL).waitFor();
          assert.equal(await among.getByRole('link').getAttribute('href'), `#/collections/articles-coming/entries/${FAILED}`);
          assert.equal(await page.locator('table').first().getByRole('link', { name: TITLE, exact: true }).count(), 1, 'the post stands once among the posts');
          assert.deepEqual(session.seen.refused, []);
          assert.deepEqual(session.seen.outside, []);
        } finally {
          await session.browser.close();
        }
      });

      test(`the link chooser of a body finds the post and no coming version of it, in ${engine}`, async () => {
        const session = await onPublishing(engine);
        try {
          const { page } = session;
          await page.evaluate((hash) => {
            window.location.hash = hash;
          }, `#/collections/articles/entries/${other.id}`);
          const editor = page.locator('.konzilo-body-visual .ProseMirror');
          await editor.waitFor({ timeout: 30_000 });
          const paragraph = editor.locator('> p').first();
          await paragraph.click();
          await paragraph.evaluate((element) => {
            const range = document.createRange();
            range.setStart(element.firstChild, 0);
            range.setEnd(element.firstChild, 3);
            const selection = document.getSelection();
            selection.removeAllRanges();
            selection.addRange(range);
          });
          await page.locator('.milkdown-toolbar [aria-label="Link"]').click();
          const editing = page.locator('.milkdown-link-edit[data-show="true"]');
          const address = editing.locator('input.input-area');
          await address.pressSequentially('Quiet harbours', { delay: 30 });
          await editing.getByRole('option', { name: new RegExp(TITLE) }).first().waitFor({ timeout: 30_000 });
          const found = await editing.getByRole('option').allTextContents();
          assert.equal(found.filter((one) => one.includes(TITLE)).length, 1, `the post once, among ${JSON.stringify(found)}`);
          await editing.getByRole('option', { name: new RegExp(TITLE) }).click();
          assert.equal(await address.inputValue(), `konzilo:${post.id}`, 'and it is the post');
          await address.press('Escape');
          assert.deepEqual(session.seen.refused, []);
          assert.deepEqual(session.seen.outside, []);
        } finally {
          await session.browser.close();
        }
      });
    }
  });
});
