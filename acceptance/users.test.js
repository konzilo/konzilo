// The *Users* page (ADR 0008), in a site in Compose, in Chromium (ADR 0014): an Admin sees the
// people with a role, a person the local copy puts back at every start marked, and adds a colleague
// as an Editor; Forgejo's one mail to them lands in the local copy's mailbox, which the page links
// to, as does its notice once they have set up a second factor; its
// link leads to choosing a password, the proxy leads on from Forgejo's closed root to the editor,
// whose sign-in through Forgejo has them set up a second factor first, and the new Editor, by one
// click beside their recovery key, is in the editor and saves, with no second sign-in, which the
// source holds and the page then shows as signed in. The Admin then removes the Editor, who is
// listed again only among the removed accounts; the Editor's next save is refused,
// and their earlier save still names them in the form's *History*. The Admin then deletes the
// removed account, which a wrong typed name does not, after which the save still names them, also
// once the service has started again, and the username and the address make a new account.
// Before that, the button that sends a new link to everyone who has not signed in yet is not
// offered while everyone has, and once three people who have not are given a role, it sends each of
// them one, which lands in the mailbox, and says so. The way on beside the recovery key goes
// in WebKit and Firefox too, an Editor in one and a Reviewer, told where the preview is, in the
// other.

import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';

import { totp } from '../src/totp.js';
import { ENGINES, reported } from './lib/editor.js';
import { mailsTo as mailboxMailsTo } from './lib/mailbox.js';
import { makeSite, openEditor, runUnder, seeded, signIn, usedCode } from './lib/site.js';

// Free of the product's ceilings, which are not what this file proves (ADR 0014).
runUnder('free');

const ERIK = { login: 'erik', name: 'Erik Editor', email: 'erik@example.org' };
const PASSWORD = 'A-new-colleague-chose-this-1';

describe('the Users page', () => {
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
  const api = async (path) => {
    const answer = await get(`${site.origin.git}/api/v1${path}`, { headers: { authorization: `token ${token}` } });
    assert.ok(answer.ok, `${path}: ${answer.status}`);
    return answer.json();
  };
  // Asks Forgejo's API as the instance's account, which may make an account and change a team.
  const send = async (method, path, body) => {
    const answer = await get(`${site.origin.git}/api/v1${path}`, { method, headers: { authorization: `token ${token}`, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    assert.ok(answer.ok, `${method} ${path}: ${answer.status} ${await answer.text()}`);
  };
  const fileOf = async (path) => Buffer.from((await api(`/repos/${site.name}/source/contents/${path}`)).content, 'base64').toString();
  const until = async (look, what, within = 60_000) => {
    const deadline = Date.now() + within;
    for (;;) {
      const found = await look();
      if (found) return found;
      if (Date.now() > deadline) assert.fail(`no ${what} within ${within / 1000} s`);
      await new Promise((go) => setTimeout(go, 1000));
    }
  };
  // Where a page is once it has gone `to`, or a failure that says where it is instead, and what it
  // shows.
  const landed = async (page, to) => {
    try {
      await page.waitForURL(to, { timeout: 30_000 });
    } catch {
      assert.fail(`at ${page.url()} rather than ${to}: ${(await page.locator('body').innerText()).slice(0, 1500)}`);
    }
  };
  // Each mail to `address` in the local copy's mailbox; and those with the link of account recovery.
  const mailsTo = (address) => mailboxMailsTo(site.origin.mail, address);
  const recoveryMailsTo = async (address) => (await mailsTo(address)).filter(({ text }) => text.includes('/user/recover_account?code='));

  // The words of the link beside the recovery key, which the editor gives (ADR 0007).
  const GO_ON = 'I have kept my single-use recovery key – go to the editor';
  // A colleague added on the *Users* page, `person`, in `engine`, a browser of their own, which
  // `link`, the one in Forgejo's mail, opens, as a click in the mail does: they choose a password,
  // and Forgejo's closed root leads them to the editor, whose sign-in through Forgejo has them set
  // up a second factor first; beside their recovery key, one click goes on, and the window the
  // sign-in opened closes, with no second sign-in and nothing left to cancel. Their browser, the
  // editor in it.
  const goOnFromRecoveryKey = async (engine, person, link) => {
    // At the link, and not at the editor first: an editor sent elsewhere as it starts has WebKit
    // refuse it the icons it is reading from memory, and report each read as the page's error.
    const them = await openEditor(engine, site, { start: link.href });
    try {
      await them.page.locator('#password').fill(PASSWORD);
      await them.page.locator('#password').press('Enter');
      await landed(them.page, `${site.origin.admin}/`);
      const signInButton = them.page.getByRole('button', { name: /Forgejo/ });
      await signInButton.waitFor({ timeout: 30_000 });
      // Safari opened no popup for a click right after a load (ADR 0007).
      await them.page.waitForTimeout(1000);
      const [enrolling] = await Promise.all([them.context.waitForEvent('page'), signInButton.click()]);
      // What the sign-in window reports, on its way through Forgejo and back, kept apart from the
      // editor's tab.
      const inWindow = { outside: [], refused: [], errors: [] };
      them.watch(enrolling, { closing: true, into: inWindow });
      await landed(enrolling, `${site.origin.git}/user/settings/security`);
      const goOn = enrolling.getByRole('link', { name: GO_ON });
      assert.equal(await goOn.count(), 0, 'no way on before a second factor is set up');
      // The way on, Forgejo's root, which the proxy sends on to the editor, where the sign-in that
      // waits goes on: without a second factor it leads back to setting one up, and signs no one in.
      await enrolling.goto(`${site.origin.git}/`);
      await landed(enrolling, `${site.origin.git}/user/settings/security`);
      assert.match(await enrolling.locator('body').innerText(), /two-factor authentication/i, 'Forgejo asks for a second factor still');
      assert.equal(await them.page.getByText('Articles').count(), 0, 'and the editor is not signed in');
      await enrolling.goto(`${site.origin.git}/user/settings/security/two_factor/enroll`);
      const key = /Or enter the secret: ([A-Z2-7]+)/.exec(await enrolling.content())?.[1];
      assert.ok(key, 'Forgejo shows the key to enrol with');
      const code = totp(key);
      usedCode(person.login, code);
      await enrolling.locator('input[name=passcode]').fill(code);
      await enrolling.locator('input[name=passcode]').press('Enter');
      await landed(enrolling, `${site.origin.git}/user/settings/security`);
      assert.match(await enrolling.locator('body').innerText(), /single-use recovery key \([^)]+\)/i, 'Forgejo shows the recovery key once');
      // The window stays until the colleague has had the key in front of them, and goes on at their
      // click alone; the link's words are the editor's, marked as in its language.
      await goOn.waitFor({ timeout: 30_000 });
      assert.equal(await goOn.getAttribute('lang'), 'en-GB');
      // A window that went on by itself would close a moment after the way on is shown, and
      // nothing in it tells that it will not.
      await enrolling.waitForTimeout(2000);
      assert.equal(enrolling.isClosed(), false, 'the window waits for the click');
      await Promise.all([
        enrolling.waitForEvent('close', { timeout: 120_000 }).catch(async () => assert.fail(`the way on stayed at ${enrolling.url()}: ${(await enrolling.locator('body').innerText()).slice(0, 1500)}`)),
        goOn.click(),
      ]);
      assert.equal(await them.page.getByRole('button', { name: 'Cancel' }).count(), 0, 'no sign-in to cancel');
      // Forgejo's own pages, once someone is signed in, the security settings among them, start a
      // worker that asks for `/user/events`, which the proxy keeps closed (ADR 0007), and report it,
      // `worker port event error`: Forgejo's, from before the link is drawn, and nothing of the
      // editor's. A page the window leaves while that worker's script is still on its way, as this
      // test leaves three within milliseconds of their load, has WebKit stop the script, and
      // Forgejo's page reports that instead, `worker error`: of the same worker, which has nothing
      // to ask for here, so no one misses it.
      const forgejos = /^worker (?:port event error |error Event$)/;
      assert.deepEqual({ ...inWindow, errors: inWindow.errors.filter((text) => !forgejos.test(text)) }, { outside: [], refused: [], errors: [] }, 'the sign-in window reports nothing on its way on');
      return them;
    } catch (error) {
      await them.browser.close();
      throw error;
    }
  };
  // A colleague added as `role`, through the *Users* page's service, as an Admin, and the link in
  // the one mail Forgejo sends them.
  const added = async (person, role) => {
    const answer = await get(`${site.origin.admin}/_konzilo/users`, { method: 'POST', headers: { authorization: `token ${token}`, 'content-type': 'application/json' }, body: JSON.stringify({ ...person, role }) });
    assert.ok(answer.ok, `${person.login}: ${answer.status} ${await answer.text()}`);
    const [mail] = await until(async () => {
      const found = await recoveryMailsTo(person.email);
      return found.length > 0 && found;
    }, `mail to ${person.login} in the mailbox`);
    return new URL(/http\S+\/user\/recover_account\?code=\S+/.exec(mail.text)?.[0]);
  };

  before(async () => {
    site = await makeSite({ name: `accept-users-${process.pid}`, people: 'anna:admin' });
    site.up('--build');
    token = site.state('instance-token');
  }, { timeout: 1_200_000 });

  after(() => site?.remove());

  test('offers an Admin no link for everyone while everyone has signed in, and then sends one to each of the three who have not, and says so', async () => {
    const anna = await openEditor('chromium', site);
    try {
      await signIn(anna, site, seeded(site, 'anna'));
      await anna.page.getByText('Articles').first().waitFor({ timeout: 60_000 });
      await anna.page.evaluate(() => {
        window.location.hash = '#/pages/users';
      });
      await anna.page.locator('tr[data-login="anna"]').waitFor({ timeout: 30_000 });
      const everyone = anna.page.getByRole('button', { name: /^Send (?:a )?new links? to \d+ (?:person|people)$/ });
      assert.equal(await everyone.count(), 0, 'not offered while everyone has signed in');

      // Three people given a role in Forgejo itself, so that no mail has gone to them yet.
      const teams = await api(`/orgs/${site.name}/teams`);
      const waiting = [['bo', 'admins'], ['cy', 'editors'], ['di', 'reviewers']];
      for (const [login, team] of waiting) {
        await send('POST', '/admin/users', { username: login, email: `${login}@example.org`, password: `Not-${login}-known-1234`, must_change_password: false, send_notify: false });
        await send('PUT', `/teams/${teams.find(({ name }) => name === team).id}/members/${login}`);
      }
      await anna.page.reload();
      await anna.page.locator('tr[data-login="di"]').waitFor({ timeout: 60_000 });
      assert.equal(await everyone.textContent(), 'Send new links to 3 people');
      await everyone.click();
      const told = anna.page.locator('.konzilo-users [role=status], .konzilo-users [role=alert]').filter({ hasNotText: 'Working…' });
      await told.first().waitFor({ timeout: 90_000 });
      const said = (await told.allTextContents()).join(' | ');
      assert.equal(said, 'A new link to choose a password is on its way to each of the 3 who have not signed in yet.', `${said}\n${site.compose('logs', '--no-log-prefix', 'accounts', 'editors').slice(-4000)}`);
      for (const [login] of waiting) {
        const [mail] = await until(async () => {
          const found = await recoveryMailsTo(`${login}@example.org`);
          return found.length > 0 && found;
        }, `mail to ${login} in the mailbox`);
        assert.match(mail.text, /\/user\/recover_account\?code=/, login);
      }
      assert.deepEqual(reported(anna.seen), { outside: [], refused: [], errors: [] });
    } finally {
      await anna.browser.close();
    }
  }, { timeout: 600_000 });

  test('lets an Admin add an Editor, who chooses a password from Forgejo\'s mail, sets up a second factor, and saves, then remove them, whose next save is refused while their earlier one still names them, and then delete the account, after which it still does', async () => {
    assert.ok(ENGINES.chromium);
    const anna = await openEditor('chromium', site);
    let erik = null;
    try {
      await signIn(anna, site, seeded(site, 'anna'));
      await anna.page.getByText('Articles').first().waitFor({ timeout: 60_000 });
      await anna.page.evaluate(() => {
        window.location.hash = '#/pages/users';
      });
      const annaRow = anna.page.locator('tr[data-login="anna"]');
      await annaRow.waitFor({ timeout: 30_000 });
      assert.match(await annaRow.textContent(), /Admin/);
      assert.match(await annaRow.textContent(), /KONZILO_PEOPLE/, 'marked as the local copy puts her back');
      assert.equal(await anna.page.locator('tr[data-login="konzilo"]').count(), 0, 'the instance administrator is listed to nobody');

      await anna.page.getByLabel('Username').fill(ERIK.login);
      await anna.page.getByLabel('Full name').fill(ERIK.name);
      await anna.page.getByLabel('E-mail address').fill(ERIK.email);
      await anna.page.getByLabel('Role', { exact: true }).selectOption('editor');
      await anna.page.getByRole('button', { name: 'Add the colleague' }).click();
      // What the page says once the service has answered, said whole where it is not the word of an
      // added colleague, with the logs of the programs that took part.
      const told = anna.page.locator('.konzilo-users [role=status], .konzilo-users [role=alert]').filter({ hasNotText: 'Working…' });
      await told.first().waitFor({ timeout: 90_000 });
      const said = (await told.allTextContents()).join(' | ');
      assert.equal(said, `${ERIK.name} is added, and a mail with the link to choose a password is on its way to ${ERIK.email}.`, `${said}\n${site.compose('logs', '--no-log-prefix', 'accounts', 'editors').slice(-4000)}`);
      const erikRow = anna.page.locator('tr[data-login="erik"]');
      await erikRow.waitFor();
      assert.match(await erikRow.textContent(), /Editor/);
      assert.match(await erikRow.textContent(), /Not yet/);
      assert.deepEqual(reported(anna.seen), { outside: [], refused: [], errors: [] });

      // One mail, in the local copy's mailbox, which the page links to, whose link leads straight to
      // choosing a password.
      const mailbox = anna.page.locator('.konzilo-users a', { hasText: 'Open the local mailbox' });
      assert.equal(await mailbox.getAttribute('href'), site.origin.mail);
      assert.equal(await mailbox.getAttribute('target'), '_blank');
      const [mail] = await until(async () => {
        const found = await mailsTo(ERIK.email);
        return found.length > 0 && found;
      }, 'mail in the mailbox');
      assert.equal((await mailsTo(ERIK.email)).length, 1, 'one mail');
      const link = new URL(/http\S+\/user\/recover_account\?code=\S+/.exec(mail.text)?.[0]);
      assert.equal(link.origin, site.origin.git);
      assert.equal(link.pathname, '/user/recover_account');

      // The new colleague, in a browser of their own, chooses a password, and by one click beside
      // their recovery key is in the editor, with no second sign-in.
      erik = await goOnFromRecoveryKey('chromium', ERIK, link);
      await erik.page.getByText('Articles').first().waitFor({ timeout: 60_000 });
      // Forgejo's notice of the second factor just set up, in the mailbox too.
      const notice = await until(async () => (await mailsTo(ERIK.email)).find(({ subject, text }) => !text.includes('recover_account') && /\bTOTP\b|two-factor|\b2FA\b/i.test(subject)), 'notice of the second factor in the mailbox');
      assert.ok(notice.subject, 'a notice of its own');
      assert.deepEqual(reported(erik.seen), { outside: [], refused: [], errors: [] });
      const [article] = (await api(`/repos/${site.name}/source/contents/articles`)).filter(({ name }) => name.endsWith('.md')).map(({ name }) => name.replace(/\.md$/, ''));
      await erik.page.evaluate((to) => {
        window.location.hash = to;
      }, `#/collections/articles/entries/${article}`);
      const title = erik.page.getByRole('textbox', { name: 'Working name' });
      await title.waitFor({ timeout: 30_000 });
      await title.fill('Saved by the new Editor');
      await erik.page.getByRole('button', { name: 'Save', exact: true }).click();
      await until(async () => (await fileOf(`articles/${article}.md`)).includes('title: Saved by the new Editor'), 'save in the source');

      const listed = await get(`${site.origin.admin}/_konzilo/users`, { headers: { authorization: `token ${token}` } });
      const { people } = await listed.json();
      assert.deepEqual(people.find(({ login }) => login === ERIK.login), { ...ERIK, role: 'editor', signedIn: true, seeded: false });

      // The Admin removes the Editor, confirming it, and finds them only among the removed
      // accounts.
      await erikRow.waitFor({ timeout: 30_000 });
      await erikRow.getByRole('button', { name: 'Remove', exact: true }).click();
      await erikRow.getByRole('button', { name: `Remove ${ERIK.login}` }).click();
      const removed = anna.page.locator('.konzilo-users [role=status]').filter({ hasText: `${ERIK.login} is removed` });
      await removed.waitFor({ timeout: 90_000 }).catch(async () => assert.fail(`${(await anna.page.locator('.konzilo-users').innerText()).slice(0, 2000)}\n${site.compose('logs', '--no-log-prefix', 'accounts', 'editors').slice(-4000)}`));
      await erikRow.waitFor({ state: 'detached' });
      await anna.page.getByLabel('Show the removed accounts too').check();
      const removedRow = anna.page.locator(`tr[data-login="${ERIK.login}"][data-removed="true"]`);
      await removedRow.waitFor({ timeout: 30_000 });
      assert.match(await removedRow.textContent(), /Removed/);

      // The removed Editor's next save, in the tab they still have open, is refused, and the source
      // keeps their earlier save.
      const refused = erik.page.waitForResponse((response) => [401, 403].includes(response.status()), { timeout: 60_000 });
      await title.fill('Saved after the Editor was removed');
      await erik.page.getByRole('button', { name: 'Save', exact: true }).click();
      await refused;
      await new Promise((go) => setTimeout(go, 10_000));
      const kept = await fileOf(`articles/${article}.md`);
      assert.match(kept, /title: Saved by the new Editor/);
      assert.doesNotMatch(kept, /Saved after the Editor was removed/);
      await erik.browser.close();
      erik = null;

      // The Admin opens the form, which the removed Editor's closed tab may still hold, to read,
      // and its History names the Editor as the one who saved it.
      const historyNames = async (because) => {
        await anna.page.evaluate((to) => {
          window.location.hash = to;
        }, `#/collections/articles/entries/${article}`);
        const readOnly = anna.page.getByRole('button', { name: 'Read only' });
        await anna.page.getByRole('textbox', { name: 'Working name' }).waitFor({ timeout: 30_000 });
        try {
          await readOnly.waitFor({ timeout: 10_000 });
          await readOnly.click();
        } catch {
          // No other tab holds the form.
        }
        const panel = anna.page.locator('.konzilo-history');
        if (await panel.count() === 0) await anna.page.locator('.sidebar [aria-label="History"]').first().click();
        const newest = panel.locator('.konzilo-history-list > li[data-commit]').first();
        await newest.waitFor({ timeout: 30_000 });
        assert.match(await newest.textContent(), new RegExp(`by ${ERIK.name}`), because);
      };
      await historyNames('the removed Editor\'s save still names them');

      // The Admin deletes the removed account, which a username typed wrong does not.
      await anna.page.evaluate(() => {
        window.location.hash = '#/pages/users';
      });
      await annaRow.waitFor({ timeout: 30_000 });
      await anna.page.getByLabel('Show the removed accounts too').check();
      await removedRow.waitFor({ timeout: 30_000 });
      await removedRow.getByRole('button', { name: 'Delete', exact: true }).click();
      const typed = removedRow.getByLabel('Username of the account to delete');
      const deleteIt = removedRow.getByRole('button', { name: `Delete ${ERIK.login}` });
      await typed.fill(ERIK.login.toUpperCase());
      assert.equal(await deleteIt.isDisabled(), true, 'a wrong name deletes nothing');
      const wrong = await get(`${site.origin.admin}/_konzilo/users/${ERIK.login}/delete`, { method: 'POST', headers: { authorization: `token ${token}`, 'content-type': 'application/json' }, body: JSON.stringify({ confirmation: 'Erik' }) });
      assert.equal(wrong.status, 400);
      assert.equal((await api(`/users/${ERIK.login}`)).login, ERIK.login, 'the account is kept');
      await typed.fill(ERIK.login);
      await deleteIt.click();
      const deleted = anna.page.locator('.konzilo-users [role=status]').filter({ hasText: `${ERIK.login} is deleted` });
      await deleted.waitFor({ timeout: 90_000 }).catch(async () => assert.fail(`${(await anna.page.locator('.konzilo-users').innerText()).slice(0, 2000)}\n${site.compose('logs', '--no-log-prefix', 'accounts', 'editors').slice(-4000)}`));
      await removedRow.waitFor({ state: 'detached' });
      const gone = await get(`${site.origin.git}/api/v1/users/${ERIK.login}`, { headers: { authorization: `token ${token}` } });
      assert.equal(gone.status, 404, 'Forgejo has the account no more');

      // Its save still names the Editor, also once the service has started again.
      await historyNames('the deleted Editor\'s save still names them');
      site.compose('restart', 'editors');
      await until(async () => {
        try {
          return (await get(`${site.origin.admin}/_konzilo/users`, { headers: { authorization: `token ${token}` } })).status === 200;
        } catch {
          return false;
        }
      }, 'the service started again');
      await anna.page.reload();
      await anna.page.getByText('Articles').first().waitFor({ timeout: 60_000 });
      await historyNames('the deleted Editor\'s save still names them after the service started again');

      // The username and the address are free again: adding a colleague with them makes a new
      // account, whose mail Forgejo may hold back for the minutes after the first mail to the
      // address.
      await anna.page.evaluate(() => {
        window.location.hash = '#/pages/users';
      });
      await annaRow.waitFor({ timeout: 30_000 });
      await anna.page.getByLabel('Username').fill(ERIK.login);
      await anna.page.getByLabel('Full name').fill(ERIK.name);
      await anna.page.getByLabel('E-mail address').fill(ERIK.email);
      await anna.page.getByLabel('Role', { exact: true }).selectOption('editor');
      await anna.page.getByRole('button', { name: 'Add the colleague' }).click();
      await anna.page.locator('.konzilo-users [role=status], .konzilo-users [role=alert]').filter({ hasText: `${ERIK.name} is added` }).waitFor({ timeout: 90_000 })
        .catch(async () => assert.fail(`${(await anna.page.locator('.konzilo-users').innerText()).slice(0, 2000)}\n${site.compose('logs', '--no-log-prefix', 'accounts', 'editors').slice(-4000)}`));
      assert.match(await erikRow.textContent(), /Not yet/, 'a new account, which has never signed in');
    } finally {
      await anna.browser.close();
      await erik?.browser.close();
    }
  }, { timeout: 600_000 });

  // The way on beside the recovery key in Firefox and WebKit too, whose sign-in window loads the
  // editor once more on its way back to Forgejo: an Editor in WebKit, who is in the editor, and a
  // Reviewer in Firefox, who ends where a Reviewer's sign-in ends, told where the preview is.
  for (const [engine, person, role] of [
    ['webkit', { login: 'wera', name: 'Wera Editor', email: 'wera@example.org' }, 'editor'],
    ['firefox', { login: 'rut', name: 'Rut Reviewer', email: 'rut@example.org' }, 'reviewer'],
  ]) {
    test(`takes a colleague added as ${role === 'editor' ? 'an Editor' : 'a Reviewer'} on to the editor by one click beside the recovery key, in ${engine}`, async () => {
      assert.ok(ENGINES[engine]);
      const them = await goOnFromRecoveryKey(engine, person, await added(person, role));
      try {
        if (role === 'editor') {
          await them.page.getByText('Articles').first().waitFor({ timeout: 60_000 });
          assert.deepEqual(reported(them.seen), { outside: [], refused: [], errors: [] });
        } else {
          await them.page.getByText(`This account reads the site’s live preview only, and can save nothing here. The preview is at ${site.origin.preview}.`).waitFor({ timeout: 60_000 });
          assert.deepEqual(them.seen.outside, []);
          assert.deepEqual(them.seen.refused, []);
        }
      } finally {
        await them.browser.close();
      }
    }, { timeout: 600_000 });
  }
});
