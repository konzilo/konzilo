// A site's migration steps in Compose (ADR 0091): a step added to the site's code runs at the
// builder's next start over every current article, as one save by the migrator, which the History
// names, and leaves every earlier revision as it was; the History, the Deleted page and a form
// opened before the step get what they show and save in the new shape; a step that throws keeps
// the release and the source as they were, names itself on Publishing, and once it is put right
// what was saved meanwhile goes out; and a step run once is never run again. What is asked of the
// service is asked with the instance's credential, as a person's form asks it.

import assert from 'node:assert/strict';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';

import { makeSite, runUnder } from './lib/site.js';

// Free of the product's ceilings, which are not what this file proves (ADR 0014).
runUnder('free');

const MOVE = `export const posts = {
  article: ({ data: { standfirst, ...data }, body }) => ({ data: standfirst === undefined ? data : { ...data, subheadline: standfirst }, body }),
};
`;
const THROWS = 'export const posts = { article: () => { throw new Error(\'no lantern to light\'); } };\n';
const MARK = 'export const posts = { article: ({ data, body }) => ({ data: { ...data, eyebrow: data.eyebrow ?? \'Marked\' }, body }) };\n';

describe('a site\'s migration steps', () => {
  let site;
  let token;
  const repository = () => `/repos/${site.name}/source`;
  const api = async (path, init = {}) => {
    const answer = await fetch(`${site.origin.git}/api/v1${path}`, { ...init, headers: { authorization: `token ${token}`, ...(init.body ? { 'content-type': 'application/json' } : {}) } });
    assert.ok(answer.ok, `${path}: ${answer.status}`);
    const text = await answer.text();
    return text ? JSON.parse(text) : null;
  };
  const service = async (path, init = {}) => {
    const answer = await fetch(`${site.origin.admin}${path}`, { ...init, headers: { authorization: `token ${token}`, ...(init.body ? { 'content-type': 'application/json' } : {}) } });
    return { status: answer.status, body: await answer.json() };
  };
  const until = async (what, check, within = 300_000) => {
    const deadline = Date.now() + within;
    for (;;) {
      const found = await check();
      if (found) return found;
      assert.ok(Date.now() < deadline, `waited in vain for ${what}`);
      await new Promise((go) => setTimeout(go, 2000));
    }
  };
  // The build's record, as the builder keeps it, or nothing while the builder starts again.
  const record = () => {
    try {
      return JSON.parse(site.compose('exec', '-T', 'builder', 'cat', '/control/published.json'));
    } catch {
      return {};
    }
  };
  const head = async () => (await api(`${repository()}/branches/main`)).commit;
  const textOf = async (path, ref = 'main') => Buffer.from((await api(`${repository()}/contents/${path}?ref=${ref}`)).content, 'base64').toString();
  const save = async (path, change) => {
    const { sha, content } = await api(`${repository()}/contents/${path}`);
    await api(`${repository()}/contents/${path}`, { method: 'PUT', body: JSON.stringify({ sha, content: Buffer.from(change(Buffer.from(content, 'base64').toString())).toString('base64'), message: 'A save' }) });
  };
  // The site's code with these steps, by name, and the builder started again, as a new image is.
  const code = (steps) => {
    const folder = join(site.directory, 'migrations');
    rmSync(folder, { recursive: true, force: true });
    mkdirSync(folder);
    for (const [name, text] of Object.entries(steps)) writeFileSync(join(folder, name), text);
    site.compose('restart', 'builder');
  };
  // The source file of each article, by the title it starts with.
  let articles;

  before(async () => {
    site = await makeSite({ name: `steps-${process.pid}` });
    site.up('--build');
    token = site.state('instance-token');
    const start = (await head()).id;
    await until('the first build', () => record().source === start && record().outcome === 'live');
    articles = {};
    for (const { path, name } of await api(`${repository()}/contents/articles?ref=main`)) {
      if (!name.endsWith('.md')) continue;
      articles[/^title: "?([^"\n]+)/m.exec(await textOf(path))[1]] = path;
    }
  }, { timeout: 1_200_000 });

  after(() => site?.remove());

  test('a step runs at the builder\'s next start over every article, as one save by the migrator, and the History, the Deleted page and a form opened before it get the new shape', async () => {
    const golden = articles['Golden harbours and the harbour'];
    const gone = articles['Quiet harbours and the lantern'];
    await api(`${repository()}/contents/${gone}`, { method: 'DELETE', body: JSON.stringify({ sha: (await api(`${repository()}/contents/${gone}`)).sha, message: 'Delete an article' }) });
    const before = (await head()).id;
    assert.match(await textOf(golden), /^standfirst: /m);

    code({ '0001-move-standfirst.js': MOVE });
    const saved = await until('the steps\' save', async () => {
      const latest = await head();
      return latest.id !== before && latest;
    });
    assert.match(saved.message, /0001-move-standfirst/);
    assert.equal(await textOf('migrations.json'), '{\n  "step": 1\n}\n');
    for (const path of Object.values(articles).filter((one) => one !== gone)) {
      const text = await textOf(path);
      assert.doesNotMatch(text, /^standfirst:/m, path);
    }
    assert.match(await textOf(golden), /^subheadline: "?The patient valley changes the small lantern\./m);
    assert.match(await textOf(golden, before), /^standfirst: /m, 'the revision before the step is as it was');
    await until('a build of the steps\' save', () => record().source === saved.id && record().outcome === 'live');

    const { body: history } = await until('the migrator in the History', async () => {
      const answer = await service(`/_konzilo/revisions?path=${encodeURIComponent(golden)}`);
      return answer.body.revisions?.[0]?.account?.login === 'migrator' && answer;
    }, 60_000);
    assert.ok(history.revisions.length >= 2);
    for (const { text } of history.revisions) {
      assert.doesNotMatch(text, /^standfirst:/m, 'a revision from before the step is in the new shape');
      assert.match(text, /^subheadline: "?The patient valley/m);
    }

    const { body: deleted } = await service('/_konzilo/deleted');
    const entry = deleted.deleted.find(({ path }) => path === gone);
    assert.ok(entry, 'the deleted article is listed');
    assert.doesNotMatch(entry.last.text, /^standfirst:/m);
    assert.match(entry.last.text, /^subheadline: /m);

    assert.deepEqual((await service('/_konzilo/steps')).body, { step: 1, reached: 1 });
    assert.deepEqual((await service(`/_konzilo/steps?at=${before}`)).body, { step: 1, reached: 0 }, 'the source had been through no step before the steps\' save');
    const stale = await service('/_konzilo/steps', { method: 'POST', body: JSON.stringify({ from: 0, files: [{ path: golden, content: { title: 'Golden harbours', standfirst: 'Still old.', body: 'Text.' } }] }) });
    assert.equal(stale.status, 200);
    assert.deepEqual(stale.body.files[0].content, { title: 'Golden harbours', subheadline: 'Still old.', body: 'Text.' });
  }, { timeout: 900_000 });

  test('a step that throws keeps the release and the source, names itself on Publishing, and once it is put right what was saved meanwhile goes out', async () => {
    const golden = articles['Golden harbours and the harbour'];
    const release = (await until('the release in use', () => record().release))?.name;
    code({ '0001-move-standfirst.js': MOVE, '0002-mark.js': THROWS });
    const failed = await until('the failed step', () => record().reason?.name === 'failure.migration-step' && record());
    assert.equal(failed.reason.values.step, '0002-mark');
    assert.match(failed.reason.values.file, /^articles\//);
    assert.equal(failed.reason.values.message, 'no lantern to light');
    assert.equal(failed.release.name, release);
    const status = await service('/_konzilo/status');
    assert.equal(status.body.reason.name, 'failure.migration-step');
    assert.equal(await textOf('migrations.json'), '{\n  "step": 1\n}\n', 'the source is as it was');

    await save(golden, (text) => text.replace(/^title: .*$/m, 'title: "Golden harbours, saved meanwhile"'));
    const meanwhile = (await head()).id;
    await until('a build that fails again', () => record().source === meanwhile && record().reason?.name === 'failure.migration-step');

    code({ '0001-move-standfirst.js': MOVE, '0002-mark.js': MARK });
    const saved = await until('the steps\' save', async () => {
      const latest = await head();
      return latest.id !== meanwhile && latest;
    });
    assert.match(saved.message, /0002-mark/);
    assert.doesNotMatch(saved.message, /0001-move-standfirst/, 'a step run once is not run again');
    const live = await until('a build of it', () => record().source === saved.id && record().outcome === 'live' && record());
    assert.notEqual(live.release.name, release);
    assert.equal(live.posts[golden].title, 'Golden harbours, saved meanwhile');
    assert.match(await textOf(golden), /^eyebrow: /m);

    site.compose('restart', 'builder');
    await until('the next start\'s build', () => record().at !== live.at && record());
    assert.equal((await head()).id, saved.id, 'no step runs again');
  }, { timeout: 900_000 });
});
