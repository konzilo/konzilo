// A data source's machine account (ADR 0007, ADR 0008, ADR 0079), in a site in Compose whose site
// description declares a source, with an Admin and an Editor signed in, in Chromium: the seed makes
// `source-<name>` with a second factor, a collaborator who may write the source and in no team, with
// a token where only the service for editors reads it, and a second start changes none of it; a post
// the source's account pushes is published, the History names the account, and its form opens
// read-only to the Admin and the Editor alike, naming the source; an Editor's change pushed outside
// the editor is refused by the build; and once the source is taken out of the site description, the
// post is a post like any other, which the Editor may change.

import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';

import { openEditor, seeded, signIn } from './lib/editor.js';
import { makeSite } from './lib/site.js';

const USER = 'sveltia-cms.user';
const ACCOUNT = 'source-exchange';
const PATH = 'reports/f00d5ce00001.md';
const ID = 'f00d5ce00001';
const released = (title) => `---\ntitle: "${title}"\nslug: "year-end-report"\nstatus: published\ndate: 2026-11-03T07:00:00Z\nsource: {"name":"exchange","item":"release-17","version":"v1"}\n---\n\nNet sales rose by 12 percent.\n`;

describe('a data source\'s machine account', () => {
  let site;
  let token;
  const sessions = {};
  let anna;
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
  // A push from outside Sveltia, as `login`, of a file made or changed.
  const pushAs = async (login, path, change) => {
    const held = await get(`${site.origin.git}/api/v1${repository()}/contents/${path}`, { headers: { authorization: `token ${token}` } });
    const { content, sha } = held.ok ? await held.json() : { content: '', sha: undefined };
    const text = change(Buffer.from(content, 'base64').toString());
    await api(`${repository()}/contents/${path}?sudo=${login}`, { method: sha ? 'PUT' : 'POST', body: JSON.stringify({ content: Buffer.from(text).toString('base64'), ...(sha ? { sha } : {}), message: 'A push from outside the editor' }) });
  };
  const credentialOf = (login) => `token ${JSON.parse(sessions[login]).token}`;
  const service = async (path, login = 'anna') => {
    const answer = await get(`${site.origin.admin}${path}`, { headers: { authorization: credentialOf(login) } });
    assert.equal(answer.status, 200, path);
    return answer.json();
  };
  const until = async (what, check, within = 240_000) => {
    const deadline = Date.now() + within;
    for (;;) {
      const found = await check();
      if (found) return found;
      assert.ok(Date.now() < deadline, `waited in vain for ${what}`);
      await new Promise((go) => setTimeout(go, 2000));
    }
  };
  const pageText = async (address) => {
    const answer = await get(`${site.origin.site}${address}`);
    return answer.status === 200 ? answer.text() : null;
  };
  const go = (page, hash) => page.evaluate((to) => {
    window.location.hash = to;
  }, hash);
  const pageOf = async (login) => {
    const session = await openEditor('chromium', site);
    await session.page.evaluate(([key, user]) => localStorage.setItem(key, user), [USER, sessions[login]]);
    await session.page.reload();
    await session.page.getByText('Articles').first().waitFor({ timeout: 60_000 });
    return session;
  };
  // What only the seed reads, the volume of the service for editors.
  const tokenOfSource = () => site.compose('run', '--rm', '--no-deps', '--entrypoint', 'cat', 'seed', `/editors-secret/${ACCOUNT}-token`).trim();
  const membersOfTeams = async () => {
    const teams = await api(`/orgs/${site.name}/teams`);
    const members = [];
    for (const team of teams) members.push(...(await api(`/teams/${team.id}/members`)).map(({ login }) => login));
    return members;
  };
  const descriptionFile = () => join(site.directory, 'site-description.json');

  before(async () => {
    site = await makeSite({ name: `accept-sources-${process.pid}`, people: 'anna:admin,ebba:editor' });
    const described = JSON.parse(readFileSync(descriptionFile(), 'utf8'));
    described.sources = { exchange: { label: { en: 'Stock exchange', sv: 'Börsen' }, module: 'sources/exchange.js', types: ['report'], every: 1440, staleAfter: 1440 } };
    writeFileSync(descriptionFile(), `${JSON.stringify(described, null, 2)}\n`);
    mkdirSync(join(site.directory, 'sources'), { recursive: true });
    writeFileSync(join(site.directory, 'sources/exchange.js'), 'export function read() {\n  return {};\n}\n');
    site.up('--build');
    token = site.state('instance-token');
    for (const login of ['anna', 'ebba']) {
      const session = await openEditor('chromium', site);
      try {
        await signIn(session, site, seeded(site, login));
        await session.page.getByText('Articles').first().waitFor({ timeout: 60_000 });
        sessions[login] = await session.page.evaluate((key) => localStorage.getItem(key), USER);
      } finally {
        await session.browser.close();
      }
    }
    anna = await pageOf('anna');
    ebba = await pageOf('ebba');
  }, { timeout: 1_200_000 });

  after(async () => {
    await anna?.browser.close();
    await ebba?.browser.close();
    site?.remove();
  });

  test('the seed makes it with a second factor, a collaborator who may write the source and in no team, and a second start changes nothing', async () => {
    assert.equal((await api(`/users/${ACCOUNT}`)).login, ACCOUNT);
    const key = site.state(`${ACCOUNT}-totp`);
    assert.match(key, /^[A-Z2-7]{16,}=*$/, 'a second factor, its key in state');
    const secret = tokenOfSource();
    assert.match(secret, /^[0-9a-f]{40}$/, 'a token, where the service for editors reads it');
    assert.equal((await api(`${repository()}/collaborators/${ACCOUNT}/permission`)).permission, 'write');
    assert.equal((await membersOfTeams()).includes(ACCOUNT), false, 'in no team');

    site.up();
    assert.equal(site.state(`${ACCOUNT}-totp`), key);
    assert.equal(tokenOfSource(), secret);
    assert.equal((await api(`${repository()}/collaborators/${ACCOUNT}/permission`)).permission, 'write');
    assert.equal((await membersOfTeams()).includes(ACCOUNT), false);
  }, { timeout: 900_000 });

  test('a post its account pushes is published, the History names the account, and its form opens read-only to an Admin and an Editor, naming the source', async () => {
    await pushAs(ACCOUNT, PATH, () => released('Year-end report'));
    const shown = await until('the post on the site', () => pageText('/reports/year-end-report/'));
    assert.match(shown, /Net sales rose by 12 percent\./);
    const { revisions } = await service(`/_konzilo/revisions?path=${encodeURIComponent(PATH)}`);
    assert.equal(revisions[0].account?.login, ACCOUNT, 'the History names the source\'s account');
    // The service knows the post as its source's by the build's record, which the builder writes
    // once the release is in place and its search index made, a moment after the page is on the
    // site, and a form opened in between opens for editing.
    await until('the build\'s record of the post', async () => (await service('/_konzilo/status')).posts.find(({ file }) => file === PATH)?.status === 'live');

    for (const { page } of [anna, ebba]) {
      // Sveltia reads the entries as it loads, and this one came after.
      await page.reload();
      await page.getByText('Articles').first().waitFor({ timeout: 60_000 });
      await go(page, `#/collections/reports/entries/${ID}`);
      await page.getByText('This post comes from the data source Stock exchange, and only that source changes it.').first().waitFor({ timeout: 30_000 });
      assert.equal(await page.getByRole('button', { name: 'Save', exact: true }).count(), 0, 'no Save');
      await go(page, '#/collections/reports');
    }
  }, { timeout: 300_000 });

  test('the build refuses an Editor\'s change to it pushed outside the editor, naming the Editor', async () => {
    await pushAs('ebba', PATH, (text) => text.replace(/^title: .*$/m, 'title: "Changed by an Editor"'));
    const refused = await until('the refusal', async () => (await service('/_konzilo/status')).posts.find(({ file }) => file === PATH)?.refusals?.find(({ name }) => name === 'refusal.source-post'));
    assert.equal(refused.values.by, 'ebba');
    assert.doesNotMatch(await pageText('/reports/year-end-report/'), /Changed by an Editor/, 'visitors still see the source\'s version');
  }, { timeout: 300_000 });

  test('once the source is taken out of the site description, its post is one an Editor may change', async () => {
    const described = JSON.parse(readFileSync(descriptionFile(), 'utf8'));
    delete described.sources;
    writeFileSync(descriptionFile(), `${JSON.stringify(described, null, 2)}\n`);
    // The builder prepares the site's code as it starts.
    site.compose('restart', 'builder');

    await pushAs('ebba', PATH, (text) => text.replace(/^title: .*$/m, 'title: "Year-end report, corrected"'));
    await until('the Editor\'s change on the site', async () => /Year-end report, corrected/.test(await pageText('/reports/year-end-report/') ?? ''), 400_000);

    await ebba.page.reload();
    await ebba.page.getByText('Articles').first().waitFor({ timeout: 60_000 });
    await go(ebba.page, `#/collections/reports/entries/${ID}`);
    const box = ebba.page.getByRole('textbox', { name: 'Title', exact: true });
    await box.waitFor({ timeout: 30_000 });
    await until('the form to edit', () => box.isEditable(), 30_000);
    assert.equal(await ebba.page.getByText('This post comes from the data source').count(), 0);
  }, { timeout: 600_000 });

  test('asks nothing outside this copy of the site, and breaks no policy', () => {
    for (const session of [anna, ebba]) {
      assert.deepEqual(session.seen.outside, []);
      assert.deepEqual(session.seen.refused, []);
    }
  });
});
