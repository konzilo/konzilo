// Coming versions on the *Deleted* page and in a post's History (ADR 0098, ADR 0077, ADR 0074,
// ADR 0078), in a site in Compose, in each browser engine, with an Admin and an Editor signed in.
// A coming version the Editor deletes in its form is listed, named by its post's title as a
// coming version, and restored as a draft that names its post; one whose post is not published
// then says that it waits for its post, on the *Publishing* page and in its post's form, where a
// person lands who leaves its form, or deletes it there. One that went out is in no row. A post
// deleted with two coming versions leaves three rows, each coming version says that its post is
// deleted too, and each is restored by itself, staying where its post is still gone: a person who
// leaves its form then lands in the list of the type's posts. The post's History shows a
// coming version's going out as one revision, with the Editor who saved the version, not the
// machine account that made the save, and compares it with the revision before it. In one engine
// an Admin purges a deleted coming version, and neither repository, cloned anew, holds anything
// of it.

import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { after, before, beforeEach, describe, test } from 'node:test';

import { ENGINES, openEditor, seeded, signIn } from './lib/editor.js';
import { makeSite } from './lib/site.js';

const USER = 'sveltia-cms.user';
const WITHIN = 60_000;
// A build reads a save within the minute, and the version writer saves straight after it.
const BUILT_WITHIN = 300_000;
// A purge waits for Forgejo to let go of what went.
const PURGED_WITHIN = 600_000;
const COMING = 'Articles (coming versions)';

describe('coming versions on the Deleted page and in a post\'s History', () => {
  let site;
  let token;
  let template;
  const sessions = {};
  // What each engine works on, made before any browser opens, so that one build reads it all.
  const made = {};
  let purged;

  const get = async (url, init) => {
    try {
      return await fetch(url, init);
    } catch (error) {
      if (!['ECONNRESET', 'UND_ERR_SOCKET'].includes(error.cause?.code)) throw error;
      return fetch(url, init);
    }
  };
  const repository = () => `/repos/${site.name}/source`;
  const api = async (path, init = {}, { allow = [] } = {}) => {
    const answer = await get(`${site.origin.git}/api/v1${path}`, { ...init, headers: { authorization: `token ${token}`, ...(init.body ? { 'content-type': 'application/json' } : {}) } });
    assert.ok(answer.ok || allow.includes(answer.status), `${path}: ${answer.status}`);
    const text = await answer.text();
    return answer.ok && text ? JSON.parse(text) : { status: answer.status };
  };
  const base64 = (text) => Buffer.from(text).toString('base64');
  // A source file as the branch holds it, { text, sha }, or null where it holds none.
  const fileOf = async (path) => {
    const held = await api(`${repository()}/contents/${path}`, {}, { allow: [404] });
    return held.content === undefined ? null : { text: Buffer.from(held.content, 'base64').toString(), sha: held.sha };
  };
  // One save from outside the editor, as `login`, whose push the feed names.
  const changeAs = (login, files, message = 'A save from outside the editor') => api(`${repository()}/contents?sudo=${login}`, { method: 'POST', body: JSON.stringify({ branch: 'main', message, files }) });
  const head = async () => (await api(`${repository()}/branches/main`)).commit.id;
  const until = async (what, check, within = BUILT_WITHIN, every = 1000) => {
    const deadline = Date.now() + within;
    for (;;) {
      const found = await check();
      if (found) return found;
      assert.ok(Date.now() < deadline, `waited in vain for ${what}`);
      await new Promise((go) => setTimeout(go, every));
    }
  };
  const inBuilder = (...command) => site.compose('exec', '-T', 'builder', ...command);
  // Until a build has read the source as it stands and is done, the version writer's save after
  // it among what it does: its record, as the builder keeps it.
  const built = () => until('a build of the source as it stands', async () => {
    const now = await head();
    try {
      const read = JSON.parse(inBuilder('cat', '/control/published.json'));
      return read.source === now && !inBuilder('ls', '/control').split('\n').includes('building') && read;
    } catch {
      return null;
    }
  }, BUILT_WITHIN, 2000);
  const allGone = (paths) => until(`the removal of ${paths.join(', ')}`, async () => (await Promise.all(paths.map(fileOf))).every((held) => held === null));
  // What the service says of a file's revisions, to whoever may write.
  const revisionsOf = async (path) => {
    const answer = await get(`${site.origin.admin}/_konzilo/revisions?path=${encodeURIComponent(path)}`, { headers: { authorization: `token ${JSON.parse(sessions.anna).token}` } });
    return answer.ok ? (await answer.json()).revisions : [];
  };
  // A repository cloned anew from Forgejo, inside the copy, where Git reaches it: every path any
  // commit of any branch holds, and each commit and file that holds `marker`.
  const clonedAnew = (name, marker) => {
    const out = site.compose('run', '--rm', '--no-deps', '-T', '--entrypoint', 'sh', 'purge', '-c', [
      'set -e',
      'cd /tmp',
      `H="Authorization: Basic $(printf 'konzilo:%s' "$(cat /secret/token)" | base64 -w0)"`,
      `git -c http.extraHeader="$H" clone --quiet --mirror http://forgejo:3000/${site.name}/${name}.git r`,
      'cd r',
      'echo "#paths"',
      'git log --all --format= --name-only | sort -u',
      'echo "#marked"',
      `for commit in $(git rev-list --all); do git grep -l -F -e '${marker}' "$commit" -- || true; done`,
    ].join('\n'));
    const [, paths = '', marked = ''] = out.split(/^#(?:paths|marked)$/m);
    return { paths: new Set(paths.split('\n').filter(Boolean)), marked: marked.split('\n').filter(Boolean) };
  };

  const newId = () => randomBytes(6).toString('hex');
  // A post of the demo's kind under an ID, a title and a slug of its own, as a file to create.
  const postOf = (title, status = 'published') => {
    const id = newId();
    const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    let text = template.replace(/^title: .*$/m, `title: ${JSON.stringify(title)}`).replace(/^status: .*$/m, `status: ${status}`);
    text = /^slug: /m.test(text) ? text.replace(/^slug: .*$/m, `slug: ${slug}`) : text.replace(/^title: .*$/m, (line) => `${line}\nslug: ${slug}`);
    text = text.replace(/^headline: .*$/m, `headline: ${JSON.stringify(title)}`);
    return { id, path: `articles/${id}.md`, title, text };
  };
  // A coming version of `post`, with a title and a body of its own, as a file to create.
  const versionOf = (post, title, status, body, more = '') => {
    const id = newId();
    const [, fields] = /^---\n([\s\S]*?)\n---\n/.exec(post.text);
    const kept = fields.split('\n').filter((line) => !/^(?:status|title):/.test(line)).join('\n');
    return { id, path: `articles-coming/${id}.md`, title, text: `---\ntitle: ${JSON.stringify(title)}\n${kept}\nversionOf: "${post.id}"\nstatus: ${status}\n${more}---\n\n${body}\n` };
  };
  const created = ({ path, text }) => ({ operation: 'create', path, content: base64(text) });
  const removed = async (path) => ({ operation: 'delete', path, sha: (await fileOf(path)).sha });

  const pageOf = async (engine, login) => {
    const session = await openEditor(engine, site);
    session.page.on('dialog', (dialog) => dialog.accept());
    await session.page.evaluate(([key, user]) => localStorage.setItem(key, user), [USER, sessions[login]]);
    await session.page.reload();
    await session.page.getByText('Articles').first().waitFor({ timeout: WITHIN });
    return session;
  };
  const go = (page, hash) => page.evaluate((to) => {
    window.location.hash = to;
  }, hash);
  const name = (page) => page.getByRole('textbox', { name: 'Working name', exact: true });
  const toList = async (page) => {
    await go(page, '#/collections/articles');
    await name(page).waitFor({ state: 'detached' });
  };
  const openForm = async (page, collection, id) => {
    await go(page, `#/collections/${collection}/entries/${id}`);
    await name(page).waitFor({ timeout: WITHIN });
  };
  // Where a person lands who leaves a coming version's form: Sveltia's way back from it, and its
  // way on after a deletion, lead to the list of its collection, which leads on.
  const landsIn = (page, hash) => page.waitForFunction((to) => window.location.hash === to, hash, { timeout: WITHIN });
  const leaveVersion = (page) => go(page, '#/collections/articles-coming');
  // A post's coming version as the post's form lists it.
  const listed = (page, { id }) => page.locator(`section.field[data-key-path="konzilo-coming-versions"] li[data-version="${id}"]`);
  // The *Deleted* page, its list read anew, of one type where one is named.
  const deletedPage = async (page, type = null) => {
    await page.goto(`${site.origin.admin}/#/pages/deleted`);
    await page.reload();
    const deleted = page.locator('.konzilo-deleted');
    await deleted.getByLabel('Type').waitFor({ timeout: WITHIN });
    if (type) await deleted.getByLabel('Type').selectOption({ label: type });
    await page.waitForFunction(() => !document.querySelector('.konzilo-deleted-state[role="status"]')?.textContent.startsWith('Reading'), null, { timeout: WITHIN });
    await deleted.locator('table, .konzilo-deleted-state').first().waitFor({ timeout: WITHIN });
    return deleted;
  };
  const rowOf = (deleted, { path }) => deleted.locator(`tr[data-path="${path}"]`);
  const comingName = (post) => `Coming version of ‘${post.title}’`;
  // A deleted entry read, and restored from there: its form opens.
  const restore = async (page, deleted, entry, title, collection) => {
    await rowOf(deleted, entry).getByRole('button', { name: title, exact: true }).click();
    const read = page.getByRole('article', { name: title });
    await read.waitFor({ timeout: WITHIN });
    const words = await read.textContent();
    await read.getByRole('button', { name: 'Restore', exact: true }).click();
    await page.waitForURL(new RegExp(`#/collections/${collection}/entries/${entry.id}$`), { timeout: WITHIN });
    await name(page).waitFor({ timeout: WITHIN });
    return words;
  };
  // The row of a coming version in the *Publishing* page's part of them, which says how it stands.
  const onPublishing = async (page, { id }) => {
    await page.getByRole('radio', { name: 'Publishing' }).click({ timeout: WITHIN });
    return page.getByRole('table', { name: 'Coming versions' }).locator('tr', { has: page.locator(`a[href="#/collections/articles-coming/entries/${id}"]`) });
  };
  const historyOf = async (page) => {
    const panel = page.locator('.konzilo-history');
    if (await panel.count() === 0) await page.locator('.sidebar [aria-label="History"]').first().click();
    await panel.locator('.konzilo-history-list').waitFor({ timeout: WITHIN });
    return panel;
  };

  before(async () => {
    site = await makeSite({ name: `accept-coming-deleted-${process.pid}`, people: 'anna:admin,ebba:editor' });
    site.up('--build');
    token = site.state('instance-token');
    for (const { name: file, path } of await api(`${repository()}/contents/articles`)) {
      if (!file.endsWith('.md')) continue;
      const { text } = await fileOf(path);
      if (/^status: "?published"?$/m.test(text) && !/^translationKey:/m.test(text)) {
        template = text;
        break;
      }
    }
    assert.ok(template, 'the demo content holds a published article');
    for (const login of ['anna', 'ebba']) {
      const session = await openEditor('chromium', site);
      try {
        await signIn(session, site, seeded(site, login));
        await session.page.getByText('Articles').first().waitFor({ timeout: WITHIN });
        sessions[login] = await session.page.evaluate((key) => localStorage.getItem(key), USER);
      } finally {
        await session.browser.close();
      }
    }
  }, { timeout: 1_200_000 });

  // For each engine: a post whose coming version goes out; a post with two coming versions, which
  // is then deleted; and a post that is not published, with a coming version. And, for the purge,
  // a post with a coming version that waits for a moment far ahead, which the Editor deletes.
  before(async () => {
    const posts = [];
    const versions = [];
    for (const engine of Object.keys(ENGINES)) {
      const out = postOf(`Went out ${engine} ${process.pid}`);
      const gone = postOf(`Deleted with two ${engine} ${process.pid}`);
      const unpublished = postOf(`Unpublished ${engine} ${process.pid}`, 'draft');
      made[engine] = {
        out,
        gone,
        unpublished,
        wentOut: versionOf(out, `${out.title}, renewed`, 'published', `The offer is open in ${engine}.`),
        first: versionOf(gone, `${gone.title}, first`, 'draft', 'A first draft.'),
        second: versionOf(gone, `${gone.title}, second`, 'draft', 'A second draft.'),
        thrown: versionOf(unpublished, `${unpublished.title}, thrown away`, 'published', 'Thrown away, and wanted back.'),
      };
      posts.push(out, gone, unpublished);
      versions.push(made[engine].wentOut, made[engine].first, made[engine].second, made[engine].thrown);
    }
    const marker = `coming-purge-marker-${process.pid}`;
    const kept = postOf(`Kept through a purge ${process.pid}`);
    purged = { post: kept, marker, version: versionOf(kept, `${kept.title}, with a secret`, 'scheduled', `A paragraph that says ${marker}.`, 'moment: 2099-01-01T08:00:00Z\n') };
    await changeAs('ebba', [...posts, kept].map(created));
    await built();
    await changeAs('ebba', [...versions, purged.version].map(created));
    // Each published coming version of a published post goes out, and is brought into its post.
    await allGone(Object.values(made).map(({ wentOut }) => wentOut.path));
    await built();
    await changeAs('ebba', await Promise.all([...Object.values(made).map(({ gone }) => gone.path), purged.version.path].map(removed)), 'A deletion');
    // Each deleted post takes its coming versions with it, by the version writer's save.
    await allGone(Object.values(made).flatMap(({ first, second }) => [first.path, second.path]));
    await built();
  }, { timeout: 1_200_000 });

  after(() => site?.remove());

  for (const engine of Object.keys(ENGINES)) {
    describe(engine, () => {
      let anna;
      let ebba;

      before(async () => {
        anna = await pageOf(engine, 'anna');
        ebba = await pageOf(engine, 'ebba');
      }, { timeout: 300_000 });

      after(async () => {
        await anna?.browser.close();
        await ebba?.browser.close();
      });

      beforeEach(async () => {
        for (const { page } of [anna, ebba]) {
          await page.goto(`${site.origin.admin}/#/collections/articles`);
          await page.reload();
          await page.getByText('Articles').first().waitFor({ timeout: WITHIN });
        }
      });

      test('lists a coming version deleted in its form by its post\'s title, and none that went out, and restores it as a draft that names its post and waits for it', { timeout: 900_000 }, async () => {
        const { unpublished, thrown, wentOut } = made[engine];

        // The Editor throws the coming version away, in its form.
        await openForm(ebba.page, 'articles-coming', thrown.id);
        await ebba.page.getByRole('button', { name: 'Show Editor Options' }).click();
        await ebba.page.getByRole('menuitem', { name: /Delete/ }).click();
        await ebba.page.getByRole('alertdialog').getByRole('button', { name: 'Delete', exact: true }).click();
        await allGone([thrown.path]);
        // The way on from a deleted coming version leads to its post's form, a draft's here.
        await landsIn(ebba.page, `#/collections/articles/entries/${unpublished.id}`);
        await ebba.page.waitForFunction((title) => [...document.querySelectorAll('input')].some((one) => one.value === title), unpublished.title, { timeout: WITHIN });
        await toList(ebba.page);

        // Listed among its type's coming versions, by its post's title, with who deleted it.
        const deleted = await deletedPage(anna.page, COMING);
        const row = rowOf(deleted, thrown);
        await row.waitFor({ timeout: WITHIN });
        assert.equal(await row.getByRole('rowheader').textContent(), comingName(unpublished));
        const [type, when, who] = await row.getByRole('cell').allTextContents();
        assert.equal(type, COMING);
        assert.match(when, /\d{1,2} \w+ \d{4}/);
        assert.equal(who, 'ebba', 'the account that pushed the deletion');
        assert.equal(await rowOf(deleted, wentOut).count(), 0, 'one that went out was never deleted');

        // Read, and restored: a draft under its own ID, which names its post.
        const words = await restore(anna.page, deleted, thrown, comingName(unpublished), 'articles-coming');
        assert.match(words, /Articles \(coming versions\)\. Deleted on .* by ebba\./);
        assert.match(words, /Restoring saves it again as a draft, under its own ID, naming its post, and opens its form\./);
        assert.match(words, /waits while its post is not published\./);
        assert.equal(await name(anna.page).inputValue(), thrown.title);
        const restored = (await fileOf(thrown.path)).text;
        assert.match(restored, /^status: "?draft"?$/m, 'a draft, where it was published');
        assert.match(restored, new RegExp(`^versionOf: "?${unpublished.id}"?$`, 'm'));
        await anna.page.locator('.konzilo-version-of').getByText(`This is a coming version of ‘${unpublished.title}’.`).waitFor({ timeout: BUILT_WITHIN });
        assert.equal(await anna.page.getByRole('radio', { name: 'Draft' }).isChecked(), true);

        // A person who leaves its form lands in its post's form, which lists it, though the post
        // is a draft and has no line of a published post's.
        await leaveVersion(anna.page);
        await landsIn(anna.page, `#/collections/articles/entries/${unpublished.id}`);
        await anna.page.waitForFunction((title) => [...document.querySelectorAll('input')].some((one) => one.value === title), unpublished.title, { timeout: WITHIN });
        await listed(anna.page, thrown).getByRole('link', { name: 'Draft', exact: true }).waitFor({ timeout: WITHIN });
        assert.equal(await anna.page.locator('[data-key-path="group-status.status"]').getByRole('radio', { name: 'Draft', exact: true }).isChecked(), true);

        // Published again while its post is not, it says that it waits for its post.
        await toList(anna.page);
        const held = await fileOf(thrown.path);
        await changeAs('ebba', [{ operation: 'update', path: thrown.path, sha: held.sha, content: base64(held.text.replace(/^status: .*$/m, 'status: published')) }]);
        const record = await built();
        assert.equal(record.posts[thrown.path].why, 'post-unpublished');
        const waiting = await onPublishing(anna.page, thrown);
        await waiting.getByText('Waits for its post to be published.').waitFor({ timeout: BUILT_WITHIN });
        assert.equal(await waiting.getByRole('link', { name: unpublished.title }).count(), 1, 'named by its post there too');
        // And so does the list in its post's form.
        await openForm(anna.page, 'articles', unpublished.id);
        await listed(anna.page, thrown).getByRole('link', { name: /^Waits for its post/ }).waitFor({ timeout: BUILT_WITHIN });
        await toList(anna.page);
      });

      test('leaves three rows of a post deleted with two coming versions, and restores each coming version by itself, which stays while its post is gone', { timeout: 900_000 }, async () => {
        const { gone, first, second } = made[engine];
        let deleted = await deletedPage(anna.page);
        for (const one of [gone, first, second]) await rowOf(deleted, one).waitFor({ timeout: WITHIN });
        assert.equal(await rowOf(deleted, gone).getByRole('rowheader').textContent(), gone.title);
        assert.equal((await rowOf(deleted, gone).getByRole('cell').allTextContents())[2], 'ebba');
        for (const one of [first, second]) {
          const row = rowOf(deleted, one);
          assert.equal(await row.getByRole('button', { name: comingName(gone), exact: true }).count(), 1, 'named by its post, as its last revision had it');
          assert.equal(await row.locator('.konzilo-deleted-also').textContent(), 'Its post is deleted too.');
          const [type, , who] = await row.getByRole('cell').allTextContents();
          assert.equal(type, COMING);
          assert.equal(who, 'The deletion of its post', 'not the machine account that removed it');
        }

        // The first, restored by itself while its post is still deleted.
        const words = await restore(anna.page, deleted, first, comingName(gone), 'articles-coming');
        assert.match(words, /Articles \(coming versions\)\. Deleted with its post on /);
        assert.match(words, /Its post is deleted too\. Until the post is restored, a restored coming version has no post to replace, and says so\./);
        assert.equal(await name(anna.page).inputValue(), first.title);
        // Its post is gone, so a person who leaves its form lands in the list of the type's posts,
        // and not in a form of a post that is not there.
        await leaveVersion(anna.page);
        await landsIn(anna.page, '#/collections/articles');
        await name(anna.page).waitFor({ state: 'detached' });
        const record = await built();
        assert.equal(record.posts[first.path].why, 'no-post');
        assert.notEqual(await fileOf(first.path), null, 'no save removes it again');

        // Its post and the other coming version are still deleted, and the other comes back alone.
        deleted = await deletedPage(anna.page);
        await rowOf(deleted, gone).waitFor({ timeout: WITHIN });
        assert.equal(await rowOf(deleted, first).count(), 0);
        await restore(anna.page, deleted, second, comingName(gone), 'articles-coming');
        await leaveVersion(anna.page);
        await landsIn(anna.page, '#/collections/articles');
        await name(anna.page).waitFor({ state: 'detached' });
        await built();
        for (const one of [first, second]) {
          const text = (await fileOf(one.path))?.text ?? '';
          assert.match(text, /^status: "?draft"?$/m, `${one.path} stands, a draft`);
          assert.match(text, new RegExp(`^versionOf: "?${gone.id}"?$`, 'm'));
        }
        assert.equal(await fileOf(gone.path), null, 'and its post is deleted still');

        // Each says that its post is not there: in the list of how publishing stands, and in its form.
        for (const one of [first, second]) await (await onPublishing(anna.page, one)).getByText('Its post is no longer there, so it never goes live.').waitFor({ timeout: BUILT_WITHIN });
        await openForm(anna.page, 'articles-coming', first.id);
        await anna.page.locator('.konzilo-version-of [data-no-post]').waitFor({ timeout: BUILT_WITHIN });
        await toList(anna.page);
      });

      test('shows in the post\'s History that a coming version went out, with the Editor who saved it, and compares it with the revision before it', { timeout: 600_000 }, async () => {
        const { out, wentOut } = made[engine];
        // Forgejo records who pushed a moment after the push.
        const [latest, earlier] = await until('the version writer\'s save in the History', async () => {
          const revisions = await revisionsOf(out.path);
          return revisions[0]?.wentOut?.by ? revisions : null;
        }, WITHIN);
        assert.equal(latest.account.login, 'version-writer');
        assert.equal(latest.wentOut.by.login, 'ebba');

        await openForm(anna.page, 'articles', out.id);
        assert.equal(await name(anna.page).inputValue(), wentOut.title, 'the post\'s form holds what went out');
        const panel = await historyOf(anna.page);
        const revisions = panel.locator('.konzilo-history-list > li');
        const first = revisions.first();
        await first.getByText(/^A coming version went out on \d{1,2} \w+ \d{4} at /).waitFor({ timeout: WITHIN });
        assert.equal(await first.getAttribute('data-commit'), latest.commit);
        assert.equal(await first.locator('.konzilo-history-who').textContent(), 'saved last by ebba');
        assert.doesNotMatch(await first.textContent(), /version-writer|by a coming version that went out/);
        assert.equal(await first.locator('time').getAttribute('datetime'), latest.wentOut.at, 'the moment it went out');
        assert.equal(await revisions.nth(1).getAttribute('data-commit'), earlier.commit);
        assert.equal(await revisions.nth(1).locator('.konzilo-history-who').textContent(), 'by ebba');

        // Compared with the revision before it, by the keyboard: what the coming version changed.
        await first.getByRole('button', { name: /^Compare the coming version that went out on .* with the revision before it$/ }).focus();
        await anna.page.keyboard.press('Enter');
        const dialog = anna.page.getByRole('dialog', { name: 'Compare revisions' });
        await dialog.waitFor();
        // The dialog's two menus, *From* and *To*.
        const [from, to] = [0, 1].map((at) => dialog.locator('.konzilo-history-picks select').nth(at));
        assert.equal(await from.inputValue(), earlier.commit);
        assert.equal(await to.inputValue(), latest.commit);
        assert.match(await to.locator('option:checked').textContent(), /^A coming version that went out on .*, saved last by ebba$/);
        const title = dialog.locator('.konzilo-history-field[data-change="changed"]').filter({ has: anna.page.getByRole('heading', { name: 'Name and address › Working name' }) });
        assert.match(await title.textContent(), /Added: .*renewed/, 'marked word by word');
        await anna.page.keyboard.press('Escape');
        await dialog.waitFor({ state: 'hidden' });
        await toList(anna.page);
      });

      if (engine === 'chromium') {
        test('an Admin purges a deleted coming version by its post\'s title, and nothing of it is left in either repository\'s history', { timeout: 1_200_000 }, async () => {
          const { post, version, marker } = purged;
          const title = post.title;
          assert.ok(clonedAnew('source', marker).marked.length > 0, 'the source\'s history holds it before the purge');
          assert.ok(clonedAnew('content', version.id).marked.length > 0, 'and so does a ledger of the content repository\'s');

          // An Editor has no way to purge it.
          const editors = await deletedPage(ebba.page, COMING);
          await rowOf(editors, version).waitFor({ timeout: WITHIN });
          assert.equal(await ebba.page.getByRole('button', { name: /^Purge .* for good…$/ }).count(), 0);
          await toList(ebba.page);

          const deleted = await deletedPage(anna.page, COMING);
          const row = rowOf(deleted, version);
          await row.waitFor({ timeout: WITHIN });
          await row.getByRole('button', { name: `Purge the coming version of ‘${title}’ for good…` }).focus();
          await anna.page.keyboard.press('Enter');
          const dialog = anna.page.getByRole('dialog', { name: `Purge the coming version of ‘${title}’ for good?` });
          await dialog.waitFor();
          assert.match(await dialog.textContent(), /Every revision of it goes from the history\. Its post stays as it is\./);
          assert.match(await dialog.textContent(), /There is no way back/);
          await dialog.getByRole('button', { name: 'I mean it: go on' }).focus();
          await anna.page.keyboard.press('Enter');
          const box = dialog.getByRole('textbox', { name: `To purge it for good, write the title of its post, ‘${title}’:` });
          await box.waitFor();
          await box.focus();
          await anna.page.keyboard.type(title);
          await anna.page.waitForFunction(() => [...document.querySelectorAll('.konzilo-purge-dialog button')].some((one) => one.textContent === 'Purge for good' && !one.disabled), null, { timeout: 10_000 });
          await anna.page.keyboard.press('Enter');
          const now = dialog.getByRole('button', { name: 'Purge for good now' });
          await now.waitFor({ timeout: WITHIN });
          await now.focus();
          await anna.page.keyboard.press('Enter');
          await anna.page.getByText(`The coming version of ‘${title}’ was purged for good.`).waitFor({ timeout: PURGED_WITHIN });
          await anna.page.waitForFunction(() => !document.querySelector('.konzilo-deleted-state[role="status"]')?.textContent.startsWith('Reading'), null, { timeout: WITHIN });
          await anna.page.locator('.konzilo-deleted table, .konzilo-deleted-state').first().waitFor({ timeout: WITHIN });
          assert.equal(await rowOf(anna.page.locator('.konzilo-deleted'), version).count(), 0, 'the page lists it no more');

          // Nothing of it in either repository cloned anew, and its post is as it was.
          const source = clonedAnew('source', marker);
          assert.ok(!source.paths.has(version.path), 'no commit of the source holds its file');
          assert.deepEqual(source.marked, []);
          assert.ok(source.paths.has(post.path));
          assert.deepEqual(clonedAnew('content', marker).marked, []);
          assert.deepEqual(clonedAnew('content', version.id).marked, [], 'no ledger remembers it');
          assert.equal((await fileOf(post.path)).text, post.text);
          await built();
        });
      }

      test('asks nothing outside this copy of the site, and breaks no policy', () => {
        for (const session of [anna, ebba]) {
          assert.deepEqual(session.seen.outside, []);
          assert.deepEqual(session.seen.refused, []);
        }
      });
    });
  }
});
