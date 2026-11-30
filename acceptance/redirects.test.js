// The *Redirects* page (ADR 0036), in a site in Compose, in Chromium (ADR 0014), with two people
// signed in, an Admin and an Editor: the Admin finds the rules the site answers with, adds one of
// the site's own in a row's form, where a rule the intake would refuse is refused with its reason
// before anything is saved, the public site answers the rule after the build, and the Admin removes
// it, after which the public site no longer does. The Admin imports rules from CSV, sees what each
// row would do first, the public site answers them after the build, and exports them back to a
// file that imports unchanged. An Editor, and anyone signed out, is told nothing.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, describe, test } from 'node:test';

import { openEditor, seeded, signIn } from './lib/editor.js';
import { makeSite } from './lib/site.js';

const USER = 'sveltia-cms.user';

describe('the Redirects page', () => {
  let site;
  let token;
  const sessions = {};
  const credentials = {};

  const get = async (url, init) => {
    try {
      return await fetch(url, init);
    } catch (error) {
      if (!['ECONNRESET', 'UND_ERR_SOCKET'].includes(error.cause?.code)) throw error;
      return fetch(url, init);
    }
  };
  // What the public host answers at an address, without following it, once it answers this.
  const answeredWith = async (address, status, { within = 120_000 } = {}) => {
    const deadline = Date.now() + within;
    for (;;) {
      const answer = await get(`${site.origin.site}${address}`, { redirect: 'manual' });
      await answer.arrayBuffer();
      if (answer.status === status || Date.now() > deadline) return answer;
      await new Promise((go) => setTimeout(go, 500));
    }
  };
  const commitsOf = async (path) => {
    const answer = await get(`${site.origin.git}/api/v1/repos/${site.name}/source/commits?path=${encodeURIComponent(path)}&limit=1&stat=false&files=false&verification=false`, { headers: { authorization: `token ${token}` } });
    return answer.json();
  };
  const listed = async (login) => {
    const answer = await get(`${site.origin.admin}/_konzilo/redirects`, { headers: login ? { authorization: credentials[login] } : {} });
    return { status: answer.status, body: await answer.json() };
  };

  const pageOf = async (login) => {
    const session = await openEditor('chromium', site);
    await session.page.evaluate(([key, user]) => localStorage.setItem(key, user), [USER, sessions[login]]);
    await session.page.reload();
    await session.page.getByText('Articles').first().waitFor({ timeout: 60_000 });
    await session.page.evaluate(() => {
      window.location.hash = '#/pages/redirects';
    });
    return session;
  };

  before(async () => {
    site = await makeSite({ name: `accept-redirects-${process.pid}`, people: 'anna:admin,ebba:editor' });
    site.up('--build');
    token = site.state('instance-token');
    for (const login of ['anna', 'ebba']) {
      const session = await openEditor('chromium', site);
      try {
        await signIn(session, site, seeded(site, login));
        await session.page.getByText('Articles').first().waitFor({ timeout: 60_000 });
        sessions[login] = await session.page.evaluate((key) => localStorage.getItem(key), USER);
        credentials[login] = `token ${JSON.parse(sessions[login]).token}`;
      } finally {
        await session.browser.close();
      }
    }
  }, { timeout: 1_200_000 });

  after(() => site?.remove());

  test('is an Admin\'s alone: an Editor is told only that, and anyone signed out nothing', async () => {
    assert.equal((await listed('ebba')).status, 403);
    assert.equal((await listed()).status, 401);
    const { status, body } = await listed('anna');
    assert.equal(status, 200);
    assert.ok(body.posts.length > 0, 'the posts a rule may lead to are listed');
    const ebba = await pageOf('ebba');
    try {
      await ebba.page.getByText('Only an Admin may see and change the site\'s redirect rules.').waitFor({ timeout: 30_000 });
      assert.equal(await ebba.page.locator('.konzilo-redirects table').count(), 0);
    } finally {
      await ebba.browser.close();
    }
  });

  test('an Admin adds a rule, refused first with the intake\'s reason, the public site answers it after the build, and the Admin removes it', async () => {
    const source = '/accepted-old/';
    const target = 'https://www.example.com/accepted/';
    assert.equal((await answeredWith(source, 404, { within: 0 })).status, 404);
    const anna = await pageOf('anna');
    const { page } = anna;
    try {
      await page.getByRole('button', { name: 'Add a rule…' }).waitFor({ timeout: 60_000 });
      await page.getByRole('button', { name: 'Add a rule…' }).click();
      const form = page.getByRole('form', { name: 'A new rule' });
      await form.getByLabel('Source', { exact: true }).fill(source);
      await form.getByLabel('Target', { exact: true }).fill('no-slash');
      await form.getByRole('button', { name: 'Save the rule' }).click();
      await page.getByRole('alert').filter({ hasText: /no-slash/ }).waitFor({ timeout: 30_000 });
      await form.getByLabel('Target', { exact: true }).fill(target);
      await form.getByRole('button', { name: 'Save the rule' }).click();
      await page.getByRole('status').filter({ hasText: `The rule from ${source} is saved` }).waitFor({ timeout: 30_000 });

      // The row is there, as the site's rule, and found by its target.
      const table = page.getByRole('table', { name: 'The rules the site answers with, in the order it answers an address' });
      const row = table.locator(`tr[data-source="${source}"][data-kind="site"]`);
      await row.waitFor({ timeout: 30_000 });
      await page.getByLabel('Find by source or target').fill('example.com/accepted');
      assert.equal(await table.locator('tbody tr').count(), 1);
      await page.getByLabel('Find by source or target').fill('');

      // The Admin's own save, which the next build serves.
      const [latest] = await commitsOf('redirects.json');
      assert.equal(latest.author?.login, 'anna');
      const redirected = await answeredWith(source, 301);
      assert.equal(redirected.status, 301);
      assert.equal(redirected.headers.get('location'), target);

      await row.getByRole('button', { name: `Remove the rule from ${source}` }).click();
      await page.getByRole('status').filter({ hasText: `The rule from ${source} is removed` }).waitFor({ timeout: 30_000 });
      await row.waitFor({ state: 'detached' });
      assert.equal((await answeredWith(source, 404)).status, 404);

      assert.deepEqual(anna.seen.outside, []);
      assert.deepEqual(anna.seen.refused, []);
    } finally {
      await anna.browser.close();
    }
  });
  test('an Admin imports rules from CSV, seeing what each row would do first, the public site answers them after the build, and the Admin exports them back to a file that imports unchanged', async () => {
    const moved = '/imported-old/';
    const gone = '/imported-gone/';
    const target = 'https://www.example.com/imported/';
    const csv = `\uFEFFfrom;status;to\r\n${moved};301;${target}\r\n${gone};410;\r\nno-slash;410;\r\n`;
    const anna = await pageOf('anna');
    const { page } = anna;
    try {
      await page.getByLabel('Import from CSV…').waitFor({ timeout: 60_000 });
      await page.getByLabel('Import from CSV…').setInputFiles({ name: 'rules.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
      const preview = page.getByRole('group', { name: 'What importing rules.csv would do' });
      await preview.getByText('2 added, 0 unchanged, 0 replacing a rule, 1 refused.').waitFor({ timeout: 30_000 });
      const verdict = (row) => preview.locator(`tr[data-row="${row}"]`).getAttribute('data-verdict');
      assert.deepEqual([await verdict(2), await verdict(3), await verdict(4)], ['added', 'added', 'refused']);
      await preview.locator('tr[data-row="4"]').getByText(/^Refused: /).waitFor();
      assert.equal((await answeredWith(moved, 404, { within: 0 })).status, 404, 'nothing changes before Import');

      await preview.getByRole('button', { name: 'Import', exact: true }).click();
      await page.getByRole('status').filter({ hasText: 'The import is saved: 2 added and 0 replaced' }).waitFor({ timeout: 30_000 });
      await preview.waitFor({ state: 'detached' });
      const [latest] = await commitsOf('redirects.json');
      assert.equal(latest.author?.login, 'anna');
      const redirected = await answeredWith(moved, 301);
      assert.equal(redirected.status, 301);
      assert.equal(redirected.headers.get('location'), target);
      assert.equal((await answeredWith(gone, 410)).status, 410);

      await page.getByRole('radio', { name: 'Commas' }).check();
      const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export as CSV' }).click()]);
      assert.match(file.suggestedFilename(), /^redirects-\d{4}-\d\d-\d\d\.csv$/);
      const exported = readFileSync(await file.path());
      const text = exported.toString('utf8');
      assert.ok(text.startsWith('\uFEFFfrom,to,status\r\n'), text);
      assert.ok(text.includes(`${moved},${target},301\r\n`), text);
      assert.ok(text.includes(`${gone},,410\r\n`), text);

      await page.getByLabel('Import from CSV…').setInputFiles({ name: 'exported.csv', mimeType: 'text/csv', buffer: exported });
      const again = page.getByRole('group', { name: 'What importing exported.csv would do' });
      await again.getByText(/^0 added, \d+ unchanged, 0 replacing a rule, 0 refused\.$/).waitFor({ timeout: 30_000 });
      assert.equal(await again.getByRole('button', { name: 'Import', exact: true }).isDisabled(), true);
      await again.getByRole('button', { name: 'Cancel' }).click();

      assert.deepEqual(anna.seen.outside, []);
      assert.deepEqual(anna.seen.refused, []);
    } finally {
      await anna.browser.close();
    }
  });
});
