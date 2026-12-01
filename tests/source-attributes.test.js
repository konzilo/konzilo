// The source repository's `.gitattributes`, which keeps every original in Git LFS (ADR 0022), and
// which the seed keeps at every start, so that a site seeded before documents had a folder stores
// an uploaded PDF in LFS too, rather than as its bytes, which the intake refuses.

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { GIT_ATTRIBUTES, keepLfsAttributes, withLfsLines } from '../src/source-attributes.js';

const MEDIA = 'media/** filter=lfs diff=lfs merge=lfs -text';
const DOCUMENTS = 'documents/** filter=lfs diff=lfs merge=lfs -text';

describe('the lines of the folders of originals', () => {
  test('are a new source\'s attributes', () => {
    assert.equal(GIT_ATTRIBUTES, `${MEDIA}\n${DOCUMENTS}\n`);
  });

  test('are added at the end where missing, the rest kept as it is', () => {
    assert.equal(withLfsLines(`${MEDIA}\n`), `${MEDIA}\n${DOCUMENTS}\n`);
    assert.equal(withLfsLines('*.psd binary'), `*.psd binary\n${MEDIA}\n${DOCUMENTS}\n`);
    assert.equal(withLfsLines(''), `${MEDIA}\n${DOCUMENTS}\n`);
  });

  test('count where the last line of the folder\'s pattern keeps it in LFS', () => {
    assert.equal(withLfsLines(`${DOCUMENTS}\n${MEDIA}\n`), null);
    assert.equal(withLfsLines(`${MEDIA}\n${DOCUMENTS}\ndocuments/** -filter\n`), `${MEDIA}\n${DOCUMENTS}\ndocuments/** -filter\n${DOCUMENTS}\n`);
  });
});

// Forgejo's contents API for the source's `main`, as a stand-in keeps it, with every commit made.
function forgejo({ attributes = null, branch = true } = {}) {
  let file = attributes === null ? null : { text: attributes, sha: 'sha-1' };
  const commits = [];
  const call = async (method, path, body) => {
    if (method === 'GET' && path === '/repos/site/source/branches/main') return branch ? { status: 200, body: { name: 'main' } } : { status: 404, body: { message: 'not found' } };
    if (path === '/repos/site/source/contents/.gitattributes?ref=main' && method === 'GET') {
      return file === null ? { status: 404, body: { message: 'not found' } } : { status: 200, body: { content: Buffer.from(file.text).toString('base64'), sha: file.sha } };
    }
    if (path === '/repos/site/source/contents/.gitattributes' && (method === 'PUT' || method === 'POST')) {
      if ((method === 'PUT') !== (file !== null) || (method === 'PUT' && body.sha !== file.sha) || body.branch !== 'main') return { status: 422, body: { message: 'refused' } };
      file = { text: Buffer.from(body.content, 'base64').toString('utf8'), sha: `sha-${commits.length + 2}` };
      commits.push(body.message);
      return { status: method === 'PUT' ? 200 : 201, body: {} };
    }
    return { status: 404, body: { message: `no ${method} ${path}` } };
  };
  return { call, commits, text: () => file?.text ?? null };
}

describe('keeping the source\'s attributes at every start', () => {
  test('adds the documents\' line to a source seeded with the media\'s alone, in one commit, and none at the next start', async () => {
    const stand = forgejo({ attributes: `${MEDIA}\n` });
    assert.equal(await keepLfsAttributes(stand.call, 'site/source'), true);
    assert.equal(stand.text(), `${MEDIA}\n${DOCUMENTS}\n`);
    assert.equal(await keepLfsAttributes(stand.call, 'site/source'), false);
    assert.deepEqual(stand.commits, ['Keep every original in Git LFS']);
  });

  test('writes them where the source has none', async () => {
    const stand = forgejo();
    await keepLfsAttributes(stand.call, 'site/source');
    assert.equal(stand.text(), GIT_ATTRIBUTES);
    assert.equal(stand.commits.length, 1);
  });

  test('leaves a source with no branch yet alone', async () => {
    const stand = forgejo({ branch: false });
    assert.equal(await keepLfsAttributes(stand.call, 'site/source'), false);
    assert.deepEqual(stand.commits, []);
  });
});
