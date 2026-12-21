// Unpublishing a post (ADR 0098), as the editor does it, against stand-ins for Forgejo, the lock and
// Sveltia's check of the latest save: the post's source file saved at once as a draft, with nothing
// else changed, by one commit made with what Sveltia signed in with, under the form's lock, and
// only where the form is no older than its entry's latest save.

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { unpublishPost } from '../src/cms/post-status/unpublish.js';

const API = 'http://git/api/v1';
const POST = 'articles/aaaaaaaaaaaa.md';
const TEXT = '---\ntitle: The meadow\nstatus: published\ndate: 2026-11-01T08:00:00.000Z\n---\nGrass, and the word status: published.\n';
const AS_DRAFT = '---\ntitle: The meadow\nstatus: draft\ndate: 2026-11-01T08:00:00.000Z\n---\nGrass, and the word status: published.\n';

// Forgejo as it stands: the files on the branch, and how each commit is answered in turn, `in` for
// one answered with a failure that went in all the same.
const forgejo = ({ files = { [POST]: TEXT }, answers = [], meanwhile = () => {} } = {}) => {
  const asked = [];
  const commits = [];
  const ask = async (address, init = {}) => {
    const url = new URL(address);
    asked.push({ method: init.method ?? 'GET', path: `${url.pathname}${url.search}`, authorization: init.headers?.authorization, cache: init.cache });
    const json = (body, status = 200) => ({ ok: status < 400, status, json: async () => body });
    if (url.pathname === '/api/v1/repos/org/source/contents' && init.method === 'POST') {
      const body = JSON.parse(init.body);
      const status = answers.shift() ?? 201;
      if (status === 201 || status === 'in') {
        commits.push(body);
        for (const { path, content, sha } of body.files) {
          assert.equal(sha, `sha of ${files[path]}`, 'the version of the file that was read');
          files[path] = Buffer.from(content, 'base64').toString();
        }
      } else meanwhile(files);
      return json({}, status === 'in' ? 502 : status);
    }
    const path = decodeURIComponent(url.pathname.slice('/api/v1/repos/org/source/contents/'.length));
    return Object.hasOwn(files, path) ? json({ content: Buffer.from(files[path]).toString('base64'), sha: `sha of ${files[path]}` }) : json({}, 404);
  };
  return { ask, asked, commits, files };
};

const unpublish = (git, more = {}) => unpublishPost({
  path: POST,
  collection: 'articles',
  api: API,
  repository: 'org/source',
  branch: 'main',
  credential: () => 'token ebba',
  beforeSave: async () => null,
  older: async () => false,
  latestSave: async () => null,
  ask: git.ask,
  pause: async () => {},
  ...more,
});

describe('unpublishing a post', () => {
  test('saves its file as a draft, with nothing else changed, in one commit by the one signed in', async () => {
    const git = forgejo();
    assert.deepEqual(await unpublish(git), { unpublished: true });
    assert.equal(git.files[POST], AS_DRAFT);
    assert.equal(git.commits.length, 1);
    assert.equal(git.commits[0].branch, 'main');
    assert.equal(git.commits[0].message, 'Unpublish articles “aaaaaaaaaaaa”');
    assert.deepEqual(git.commits[0].files.map(({ operation, path }) => [operation, path]), [['update', POST]]);
    assert.ok(git.asked.every(({ authorization, cache }) => authorization === 'token ebba' && cache === 'no-store'));
  });

  test('saves a post that went out at its moment, whose file still says scheduled, as a draft too', async () => {
    const git = forgejo({ files: { [POST]: TEXT.replace('status: published', 'status: scheduled') } });
    assert.deepEqual(await unpublish(git), { unpublished: true });
    assert.equal(git.files[POST], AS_DRAFT);
  });

  test('says of a file Forgejo gives as empty with its size that it could not be read, and not that the post is unpublished', async () => {
    const git = forgejo();
    const ask = async (address, init) => {
      const answer = await git.ask(address, init);
      return { ...answer, json: async () => ({ ...await answer.json(), content: '', size: 11_000_000 }) };
    };
    await assert.rejects(unpublish(git, { ask }), /Forgejo gave nothing of a file of 11000000 bytes/);
    assert.equal(git.commits.length, 0);
  });

  test('saves a translation\'s own file on a site in several languages', async () => {
    const path = 'articles/sv-SE/aaaaaaaaaaaa.md';
    const git = forgejo({ files: { [path]: TEXT, 'articles/en-GB/aaaaaaaaaaaa.md': TEXT } });
    assert.deepEqual(await unpublish(git, { path }), { unpublished: true });
    assert.equal(git.files[path], AS_DRAFT);
    assert.equal(git.files['articles/en-GB/aaaaaaaaaaaa.md'], TEXT);
  });

  test('saves nothing where this tab no longer holds the form\'s lock, and says why', async () => {
    const git = forgejo();
    const refusal = { name: 'lock.refusedTakenOver', values: { name: 'Anna' } };
    assert.deepEqual(await unpublish(git, { beforeSave: async () => refusal }), { refusal });
    assert.deepEqual(git.asked, []);
    assert.equal(git.files[POST], TEXT);
  });

  test('saves nothing from a form older than the entry\'s latest save, naming the account that pushed it and when', async () => {
    const git = forgejo();
    const latest = { account: { login: 'anna', name: 'Anna Admin' }, moment: '2026-12-15T10:00:00Z' };
    assert.deepEqual(await unpublish(git, { older: async () => true, latestSave: async (path) => (path === POST ? latest : null) }), {
      refusal: { name: 'postStatus.notUnpublishedLater', values: { account: 'Anna Admin', moment: { moment: '2026-12-15T10:00:00.000Z' } } },
    });
    assert.deepEqual(await unpublish(git, { older: async () => true, latestSave: async () => ({ account: null, moment: '2026-12-15T10:00:00Z' }) }), {
      refusal: { name: 'postStatus.notUnpublishedLaterAt', values: { moment: { moment: '2026-12-15T10:00:00.000Z' } } },
    });
    assert.deepEqual(await unpublish(git, { older: async () => true }), { refusal: { name: 'postStatus.notUnpublishedLaterUnnamed' } });
    assert.deepEqual(git.commits, []);
  });

  test('says that the post is gone where its file is', async () => {
    const git = forgejo({ files: {} });
    assert.deepEqual(await unpublish(git), { refusal: { name: 'postStatus.notUnpublishedGone' } });
  });

  test('tries again where another commit came first, on the file as it then stands', async () => {
    const git = forgejo({ answers: [409, 422] });
    assert.deepEqual(await unpublish(git), { unpublished: true });
    assert.equal(git.commits.length, 1);
    assert.equal(git.files[POST], AS_DRAFT);
  });

  test('is done where a save answered with a failure went in all the same', async () => {
    const git = forgejo({ answers: ['in'] });
    assert.deepEqual(await unpublish(git), { unpublished: true });
    assert.equal(git.commits.length, 1);
  });

  test('gives up after four tries, and where Forgejo refuses the one signed in', async () => {
    await assert.rejects(unpublish(forgejo({ answers: [409, 409, 409, 409] })), /Forgejo answered 409 to the unpublishing/);
    await assert.rejects(unpublish(forgejo({ answers: [403] })), (error) => error.status === 403);
  });

  test('saves nothing where nobody is signed in', async () => {
    const git = forgejo();
    await assert.rejects(unpublish(git, { credential: () => null }), /nobody is signed in/);
    assert.deepEqual(git.asked, []);
  });
});
