// The site's status address (ADR 0003, ADR 0031), in a site in Compose, by plain HTTP as a monitor
// asks it: `200` and `ok` for a site with no backup destination, with the admin host's headers, no
// cookie, nothing any other method may do, and `404` at an address mistyped, where the editor's page
// would have a monitor take it for well; within a minute of a post pushed outside the editor
// that the site refuses, `503` and `build-refused`, with nothing of the post, and `ok` once it is put
// right; `backup-failed` while the backup's program cannot start, as where it cannot read the SSH key a
// destination names; `program-down` once the service for visitors has been gone for a minute; and, from the web
// server itself, while the service that answers there is gone, when the editor's other addresses
// answer as they did.

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';

import { fileIn, makeSite } from './lib/site.js';
import { until } from './lib/waits.js';

const STATUS = '/_konzilo/health';
// A build, and the minute the service may take to start it.
const BUILT_WITHIN = 240_000;
// A post the site refuses, whose title, address and text no one but its people may know.
const FILE = 'articles/a33900000001.md';
const SECRET = 'The merger nobody knows of';

describe('the site\'s status address, in Compose', () => {
  let site;
  let token;

  const ask = (init) => fetch(`${site.origin.admin}${STATUS}`, { redirect: 'manual', ...init });
  const said = async () => {
    const answer = await ask();
    return `${answer.status} ${await answer.text()}`;
  };
  // Settles once the address says `what`, and says what it said last where it never does.
  const says = async (what, within) => {
    let last;
    await until(`the status address to say ${JSON.stringify(what)}`, async () => (last = await said()) === what, { within, every: 500 })
      .catch((error) => assert.fail(`${error.message}, where it said ${JSON.stringify(last)}`));
  };
  const api = async (path, init = {}) => {
    const answer = await fetch(`${site.origin.git}/api/v1${path}`, { ...init, headers: { authorization: `token ${token}`, ...(init.body ? { 'content-type': 'application/json' } : {}) } });
    assert.ok(answer.ok, `${path}: ${answer.status}`);
    return answer.json();
  };
  const contents = (path) => `/repos/${site.name}/source/contents/${path}`;
  // A save from outside the editor, as the Editor, over the version `sha` where the file is there.
  const save = (text, sha) => api(`${contents(FILE)}?sudo=ebba`, { method: sha ? 'PUT' : 'POST', body: JSON.stringify({ content: Buffer.from(text).toString('base64'), message: 'A save', ...(sha ? { sha } : {}) }) });

  before(async () => {
    site = await makeSite({ name: `accept-status-address-${process.pid}`, people: 'anna:admin,ebba:editor' });
    site.up('--build');
    token = site.state('instance-token');
    await says('200 ok\n', BUILT_WITHIN);
  }, { timeout: 1_200_000 });

  after(() => site?.remove());

  test('says ok to anyone while all is well, of a site with no backup destination, as the admin host answers, and to no one who asks for more', async () => {
    assert.deepEqual(JSON.parse(fileIn(site, 'backup', '/backup-control/state.json')).destinations, []);
    const editor = await fetch(`${site.origin.admin}/`);
    for (const method of ['GET', 'HEAD']) {
      const answer = await ask({ method });
      assert.equal(answer.status, 200, method);
      assert.equal(await answer.text(), method === 'GET' ? 'ok\n' : '', method);
      assert.deepEqual(['content-type', 'cache-control', 'set-cookie', 'etag'].map((name) => answer.headers.get(name)), ['text/plain; charset=utf-8', 'no-store', null, null], method);
      for (const name of ['content-security-policy', 'referrer-policy', 'x-content-type-options']) {
        assert.ok(editor.headers.get(name), name);
        assert.equal(answer.headers.get(name), editor.headers.get(name), name);
      }
    }
    for (const method of ['POST', 'PUT', 'DELETE', 'OPTIONS']) {
      const answer = await ask({ method });
      assert.deepEqual([answer.status, answer.headers.get('allow'), await answer.text()], [405, 'GET, HEAD', ''], method);
    }
    assert.equal((await fetch(`${site.origin.site}${STATUS}`)).status, 404, 'on the admin host alone');
    for (const path of [`${STATUS}/`, `${STATUS}x`, '/_konzilo/heath', '/_konzilo/', '/_konzilo']) {
      const answer = await fetch(`${site.origin.admin}${path}`, { redirect: 'manual' });
      assert.deepEqual([answer.status, await answer.text()], [404, ''], path);
    }
  });

  test('says that the build refused something within a minute of a refused post pushed outside the editor, with nothing of it, and ok once it is put right', { timeout: 600_000 }, async () => {
    const [article] = (await api(contents('articles'))).filter(({ name }) => name.endsWith('.md'));
    const [, head, body] = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(Buffer.from((await api(contents(article.path))).content, 'base64').toString());
    const kept = head.split('\n').filter((line) => !/^(title|headline|slug|status):/.test(line)).join('\n');
    const post = (text) => `---\ntitle: ${SECRET}\nheadline: ${SECRET}\nslug: the-merger\nstatus: published\n${kept}\n---\n${text}`;
    const { content: { sha } } = await save(post('::form{name="contact"}\n'));
    // The whole answer, so that nothing of the post is in it.
    await says('503 build-refused\n', 60_000);
    await save(post(body), sha);
    await says('200 ok\n', BUILT_WITHIN);
    assert.equal((await fetch(`${site.origin.site}/the-merger/`, { redirect: 'manual' })).status, 200, 'the post is out');
  });

  test('says that the backup failed while its program cannot start, and ok once it can', { timeout: 600_000 }, async () => {
    const files = mkdtempSync(join(tmpdir(), 'konzilo-status-address-'));
    const at = (name) => join(files, name);
    for (const name of ['key', 'known-hosts']) writeFileSync(at(name), `${name}\n`);
    // A folder where the key should be, which no program reads as a file: Docker on a Mac mounts no
    // file that its user may not read.
    mkdirSync(at('ssh-key'));
    const destination = {
      KONZILO_BACKUP_1: 'sftp:backup@backup.invalid:/site',
      KONZILO_BACKUP_KEY_FILE: at('key'),
      KONZILO_BACKUP_SSH_KEY_FILE: at('ssh-key'),
      KONZILO_BACKUP_KNOWN_HOSTS_FILE: at('known-hosts'),
    };
    const start = () => site.compose('up', '--detach', '--no-deps', 'backup');
    try {
      Object.assign(site.env, destination);
      start();
      await says('503 backup-failed\n', 60_000);
    } finally {
      for (const name of Object.keys(destination)) delete site.env[name];
      start();
      rmSync(files, { recursive: true, force: true });
    }
    await says('200 ok\n', 60_000);
  });

  test('says that a program is down once the service for visitors has been gone for a minute, and ok once it is back', { timeout: 600_000 }, async () => {
    const from = Date.now();
    site.compose('stop', 'visitors');
    try {
      await says('503 program-down\n', 120_000);
      assert.ok(Date.now() - from >= 60_000, 'not for a program that only starts again');
    } finally {
      site.compose('start', 'visitors');
    }
    await says('200 ok\n', 60_000);
  });

  test('says so from the web server while the service that answers there is gone, and leaves the editor\'s other addresses as they were', { timeout: 600_000 }, async () => {
    site.compose('stop', 'editors');
    try {
      const answer = await ask();
      assert.deepEqual([answer.status, await answer.text()], [503, 'program-down\n']);
      assert.deepEqual(['content-type', 'cache-control', 'x-content-type-options', 'referrer-policy', 'set-cookie'].map((name) => answer.headers.get(name)), ['text/plain; charset=utf-8', 'no-store', 'nosniff', 'no-referrer', null]);
      const other = await fetch(`${site.origin.admin}/_konzilo/status`);
      assert.deepEqual([other.status, await other.text()], [502, '']);
      assert.equal((await fetch(`${site.origin.admin}/`)).status, 200);
    } finally {
      site.compose('start', 'editors');
    }
    await says('200 ok\n', 60_000);
  });
});
