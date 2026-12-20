// The save that brings a coming version that has gone out into its post's own source file
// (ADR 0098), in a site made by `new-site`, in Compose: a scheduled coming version goes out at its
// moment, and one save by the version writer, the machine account the seed made, gives the post's
// file the version's content, published and dated by that moment, and removes the version's file;
// the build of that save writes the same content file and makes no release; a legal page's coming
// version an Admin saved is brought into the page's file, and the page stays published, where an
// Editor's is refused and nothing is saved; a coming version whose post was deleted is removed;
// and, in Chromium, a form of the post that was open meanwhile is refused at Save as
// older than the latest save, in words that say a coming version went out. What is asked of
// Forgejo is asked with the instance's credential, in a person's name where the person matters.

import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { after, before, describe, test } from 'node:test';

import { idOf } from '../src/demo-source.js';
import { ENGINES, openEditor, seeded, signIn } from './lib/editor.js';
import { makeSite } from './lib/site.js';

const USER = 'sveltia-cms.user';

describe('a coming version that has gone out', () => {
  let site;
  let token;
  let stored;
  let articles;

  const get = async (url, init) => {
    try {
      return await fetch(url, init);
    } catch (error) {
      if (!['ECONNRESET', 'UND_ERR_SOCKET'].includes(error.cause?.code)) throw error;
      return fetch(url, init);
    }
  };
  const repository = (name = 'source') => `/repos/${site.name}/${name}`;
  // Forgejo's answer, or null where it has no such thing.
  const api = async (path, init = {}) => {
    const answer = await get(`${site.origin.git}/api/v1${path}`, { ...init, headers: { authorization: `token ${token}`, ...(init.body ? { 'content-type': 'application/json' } : {}) } });
    if (answer.status === 404) return null;
    assert.ok(answer.ok, `${path}: ${answer.status}`);
    const text = await answer.text();
    return text ? JSON.parse(text) : null;
  };
  const service = async (path) => {
    const answer = await get(`${site.origin.admin}${path}`, { headers: { authorization: `token ${token}` } });
    return { status: answer.status, body: await answer.json() };
  };
  const until = async (what, check, within = 300_000, every = 1000) => {
    const deadline = Date.now() + within;
    for (;;) {
      const found = await check();
      if (found) return found;
      assert.ok(Date.now() < deadline, `waited in vain for ${what}`);
      await new Promise((go) => setTimeout(go, every));
    }
  };
  // The build's record, as the builder keeps it.
  const record = () => {
    try {
      return JSON.parse(site.compose('exec', '-T', 'builder', 'cat', '/control/published.json'));
    } catch {
      return {};
    }
  };
  const head = async () => (await api(`${repository()}/branches/main`)).commit;
  // A source file as the branch holds it, { text, sha }, or null where it holds none.
  const fileOf = async (path, name = 'source') => {
    const held = await api(`${repository(name)}/contents/${path}`);
    return held && { text: Buffer.from(held.content, 'base64').toString(), sha: held.sha };
  };
  // A file made, as `login`, and the commit that made it.
  const make = async (login, path, text) => (await api(`${repository()}/contents/${path}?sudo=${login}`, { method: 'POST', body: JSON.stringify({ content: Buffer.from(text).toString('base64'), message: 'A save' }) })).commit.sha;
  // A file saved anew, as `login`, and the commit that saved it.
  const change = async (login, path, text) => (await api(`${repository()}/contents/${path}?sudo=${login}`, { method: 'PUT', body: JSON.stringify({ content: Buffer.from(text).toString('base64'), sha: (await fileOf(path)).sha, message: 'A save' }) })).commit.sha;
  const remove = async (login, path) => api(`${repository()}/contents/${path}?sudo=${login}`, { method: 'DELETE', body: JSON.stringify({ sha: (await fileOf(path)).sha, message: 'A deletion' }) });
  // The page the public site answers at `address`, which it does.
  const onTheSite = async (address) => {
    const answer = await get(`${site.origin.site}${address}`);
    assert.equal(answer.status, 200, `${address} answers ${answer.status}`);
    return answer.text();
  };
  // Whether the public site answers at `address` with a page that holds `words`.
  const shows = async (address, words) => {
    const answer = await get(`${site.origin.site}${address}`);
    return answer.status === 200 && (await answer.text()).includes(words);
  };
  const addressOf = (text) => `/${/^slug: "?([^"\n]+)"?$/m.exec(text)[1]}/`;
  const newId = () => randomBytes(6).toString('hex');
  // A coming version of the post whose file holds `text`, with a body of its own and these keys.
  const comingOf = (text, id, keys, body) => {
    const [, fields] = /^---\n([\s\S]*?)\n---\n/.exec(text);
    const kept = fields.split('\n').filter((line) => !/^status:/.test(line)).join('\n');
    return `---\n${kept}\nversionOf: "${id}"\n${Object.entries(keys).map(([key, value]) => `${key}: ${value}`).join('\n')}\n---\n\n${body}\n`;
  };
  // The version writer's save that removed the coming version's file: the branch's commit after it.
  const saveThatRemoved = (version) => until(`the save that removes ${version}`, async () => (await fileOf(version)) === null && head());
  // The build of the commit `sha`, as the builder recorded it.
  const buildOf = (sha) => until(`a build of ${sha.slice(0, 12)}`, () => {
    const now = record();
    return now.source === sha && now;
  });
  const filesOf = async (sha) => (await api(`${repository()}/git/commits/${sha}`)).files.map(({ filename }) => filename).sort();

  before(async () => {
    site = await makeSite({ name: `accept-version-save-${process.pid}`, people: 'anna:admin,ebba:editor' });
    site.up('--build');
    token = site.state('instance-token');
    const start = (await head()).id;
    await until('the first build', () => record().source === start && record().outcome === 'live', 600_000, 2000);
    // The published articles, which alone a coming version replaces.
    articles = [];
    for (const { name, path } of await api(`${repository()}/contents/articles`)) {
      if (name.endsWith('.md') && /^status: "?published"?$/m.test((await fileOf(path)).text)) articles.push(name.replace(/\.md$/, ''));
    }
    assert.ok(articles.length >= 5, `the demo content holds ${articles.length} published articles`);
    const session = await openEditor('chromium', site);
    try {
      await signIn(session, site, seeded(site, 'anna'));
      await session.page.getByText('Articles').first().waitFor({ timeout: 60_000 });
      stored = await session.page.evaluate((key) => localStorage.getItem(key), USER);
    } finally {
      await session.browser.close();
    }
  }, { timeout: 1_200_000 });

  after(() => site?.remove());

  test('a scheduled one that went out at its moment is brought into its post\'s file by one save of the version writer, dated by that moment, and the build of that save writes the same content file and makes no release', async () => {
    const id = articles[0];
    const path = `articles/${id}.md`;
    const version = `articles-coming/${newId()}.md`;
    const words = 'The lantern is lit from this moment on.';
    const post = await fileOf(path);
    const address = addressOf(post.text);
    // Scheduled for a moment years ahead, which no build reaches, it waits.
    const AHEAD = '2031-03-01T08:00:00Z';
    const waits = await buildOf(await make('ebba', version, comingOf(post.text, id, { status: 'scheduled', moment: AHEAD, dateByMoment: true }, words)));
    assert.equal(waits.posts[version].state, 'waiting');
    assert.equal(waits.posts[version].at, AHEAD);
    assert.ok(!(await onTheSite(address)).includes(words), 'visitors read the post as it was published until the moment');
    assert.equal((await fileOf(path)).sha, post.sha, 'and nothing is saved before it');

    // Saved again for a moment near at hand, five seconds before the start of a minute, at which the
    // service's clock asks for a build: it goes out as from that moment, whether the build of this
    // save finds the moment ahead or passed.
    const moment = new Date(Math.ceil((Date.now() + 15_000) / 60_000) * 60_000 - 5000).toISOString().replace('.000Z', 'Z');
    const made = await change('ebba', version, comingOf(post.text, id, { status: 'scheduled', moment, dateByMoment: true }, words));
    await until('the version on the site', () => shows(address, words), 300_000);
    const saved = await saveThatRemoved(version);
    assert.equal(saved.message.trim(), `Bring a coming version that went out into its post\n\n${path}: ${version} went out at ${moment}, saved last by ebba`);
    assert.deepEqual(await filesOf(saved.id), [version, path].sort(), 'one commit holds both');
    const brought = (await fileOf(path)).text;
    assert.ok(brought.includes(words));
    assert.match(brought, /^status: "?published"?$/m);
    assert.match(brought, new RegExp(`^date: ${moment}$`, 'm'));
    assert.doesNotMatch(brought, /^(?:versionOf|moment|dateByMoment):/m);
    const { body: history } = await until('the version writer in the History', async () => {
      const answer = await service(`/_konzilo/revisions?path=${encodeURIComponent(path)}`);
      return answer.body.revisions?.[0]?.commit === saved.id && answer.body.revisions[0].account && answer;
    }, 60_000);
    assert.equal(history.revisions[0].account.login, 'version-writer');

    const next = await buildOf(saved.id);
    assert.equal(next.outcome, 'live');
    assert.equal(next.posts[path].state, 'live');
    assert.equal(next.posts[version], undefined);
    assert.ok(next.release.name.endsWith(`-${made.slice(0, 12)}`), `the release in use is still the one the version went out in, ${next.release.name}`);
    const file = `articles${address.replace(/\/$/, '')}.md`;
    const [written] = await api(`${repository('content')}/commits?path=${encodeURIComponent(file)}&limit=1&stat=false&verification=false&files=false`);
    assert.equal(written.commit.message.trim(), `Publish ${made.slice(0, 12)}`, 'the content file is as the build that took the version out wrote it');
    assert.match((await fileOf(file, 'content')).text, new RegExp(`^date: ${moment}$`, 'm'));
    assert.ok((await onTheSite(address)).includes(words));
  }, { timeout: 900_000 });

  test('a legal page\'s coming version an Admin saved is brought into the page\'s file, and the page stays published, where an Editor\'s is refused and nothing is saved', async () => {
    const id = idOf('pages', 'privacy-policy');
    const path = `pages/${id}.md`;
    assert.equal(JSON.parse((await fileOf('settings.json')).text).legalPages.privacyPolicy, id);
    const page = await fileOf(path);
    const address = '/pages/privacy-policy/';

    const editors = `pages-coming/${newId()}.md`;
    const refused = await buildOf(await make('ebba', editors, comingOf(page.text, id, { status: 'published' }, 'An Editor wrote this policy.')));
    assert.deepEqual(refused.posts[editors].refusals.map(({ name }) => name), ['refusal.admin-legal-version']);
    assert.equal((await fileOf(path)).sha, page.sha);
    assert.notEqual(await fileOf(editors), null, 'the refused coming version stays where it is');
    await remove('anna', editors);

    const admins = `pages-coming/${newId()}.md`;
    const words = 'An Admin wrote this policy anew.';
    await make('anna', admins, comingOf(page.text, id, { status: 'published' }, words));
    const saved = await saveThatRemoved(admins);
    assert.match(saved.message, new RegExp(`^${path}: ${admins} went out at \\S+, saved last by anna$`, 'm'));
    assert.ok((await fileOf(path)).text.includes(words));
    const next = await buildOf(saved.id);
    assert.equal(next.posts[path].state, 'live');
    assert.deepEqual(next.posts[path].refusals, []);
    assert.equal(next.outcome, 'live');
    const shown = await onTheSite(address);
    assert.ok(shown.includes(words));
    assert.ok(!shown.includes('An Editor wrote this policy.'));
  }, { timeout: 900_000 });

  test('a coming version whose post was deleted is removed by the version writer', async () => {
    const id = newId();
    const path = `articles/${id}.md`;
    const version = `articles-coming/${newId()}.md`;
    const text = (await fileOf(`articles/${articles[1]}.md`)).text.replace(/^title: .*$/m, 'title: "A short-lived article"').replace(/^slug: .*$/m, 'slug: "a-short-lived-article"');
    await make('ebba', path, text);
    const there = await buildOf(await make('ebba', version, comingOf(text, id, { status: 'draft' }, 'A draft of what it would say.')));
    assert.equal(there.posts[path].state, 'live');
    assert.equal(there.posts[version].state, 'off');
    assert.notEqual(await fileOf(version), null, 'a draft is left alone while its post stands');

    await remove('ebba', path);
    const saved = await saveThatRemoved(version);
    assert.equal(saved.message.trim(), `Remove a coming version whose post is gone\n\n${version}: its post is gone`);
    assert.deepEqual(await filesOf(saved.id), [version]);
    assert.equal((await buildOf(saved.id)).outcome, 'live');
  }, { timeout: 900_000 });

  // Chromium alone: the refusal at Save is the server's verdict on a newer push (ADR 0014).
  for (const engine of Object.keys(ENGINES).filter((name) => name === 'chromium')) {
    describe(engine, () => {
      let anna;
      // Each engine its own article, so that what one leaves behind is no other's.
      const id = () => articles[2 + Object.keys(ENGINES).indexOf(engine)];

      before(async () => {
        anna = await openEditor(engine, site);
        // A page left with changes unsaved asks first, and the suite leaves it.
        anna.page.on('dialog', (dialog) => dialog.accept());
        await anna.page.evaluate(([key, user]) => localStorage.setItem(key, user), [USER, stored]);
        await anna.page.reload();
        await anna.page.getByText('Articles').first().waitFor({ timeout: 60_000 });
      }, { timeout: 300_000 });

      after(async () => {
        await anna?.browser.close();
      });

      test('a form of the post that was open while its coming version went out is refused at Save, in words that say so, and the post\'s file keeps what went out', async () => {
        const path = `articles/${id()}.md`;
        const version = `articles-coming/${newId()}.md`;
        const words = `The harbour opens in ${engine}.`;
        await anna.page.evaluate((to) => {
          window.location.hash = to;
        }, `#/collections/articles/entries/${id()}`);
        const name = anna.page.getByRole('textbox', { name: 'Working name' });
        await name.waitFor({ timeout: 30_000 });
        await name.fill(`Anna's change in ${engine}`);

        await make('ebba', version, comingOf((await fileOf(path)).text, id(), { status: 'published' }, words));
        const saved = await saveThatRemoved(version);
        await anna.page.getByRole('button', { name: 'Save', exact: true }).click();

        const refusal = anna.page.getByRole('alertdialog').filter({ hasText: 'Reload' });
        await refusal.waitFor({ timeout: 30_000 });
        assert.match(await refusal.textContent(), /A coming version that went out saved this entry on \d{1,2} \w+ \d{4} at \d{2}:\d{2} \S+, after you opened it\./);
        assert.equal(await refusal.getByRole('button', { name: /Save Anyway/ }).count(), 0);
        const text = (await fileOf(path)).text;
        assert.ok(text.includes(words), 'what went out stands');
        assert.doesNotMatch(text, /Anna's change/);
        assert.equal((await head()).id, saved.id, 'and nothing was saved over it');

        await refusal.getByRole('button', { name: 'Reload' }).click();
        await anna.page.locator('.konzilo-lock-line').filter({ hasText: 'These are your unsaved changes from' }).waitFor({ timeout: 15_000 });
        await anna.page.evaluate(() => {
          window.location.hash = '#/collections/articles';
        });
        await name.waitFor({ state: 'detached' });
        await buildOf(saved.id);
      }, { timeout: 600_000 });

      test('asks nothing outside this copy of the site, and breaks no policy', () => {
        assert.deepEqual(anna.seen.outside, []);
        assert.deepEqual(anna.seen.refused, []);
      });
    });
  }
});
