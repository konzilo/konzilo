// A stand-in for Forgejo's API holding the source's `redirects.json`, or the file at `path`, as
// `text`, or none, for the editor's saves of the site's redirect rules (ADR 0036) and of its
// publishing sets (ADR 0084). Each commit is answered in turn as
// `answers` says: 201 saves it, `in` saves it and answers 502 all the same, and any other status
// saves nothing. `between(file)` runs before each read after the first, and may give the file
// another's commit made meanwhile, as { text }. `tree`: the paths of the branch's other files, as
// its recursive tree lists them, or null for a tree Forgejo will not give. The root folder's
// listing holds the file where there is one. `asked` notes each request and its answer's status.

import assert from 'node:assert/strict';

export const API = 'http://git/api/v1';
export const SIGNED_IN = 'token anna';
export const SOURCE = { api: API, repository: 'org/source', branch: 'main', credential: () => SIGNED_IN };

const fromBase64 = (content) => Buffer.from(content, 'base64').toString();
const toBase64 = (text) => Buffer.from(text).toString('base64');

export const pause = async () => {};

export function rulesForgejo({ text = null, answers = [], between = () => null, path = 'redirects.json', tree = null } = {}) {
  const asked = [];
  const commits = [];
  let file = text === null ? null : { text, sha: 'sha-1' };
  let reads = 0;
  const ask = async (address, init = {}) => {
    const url = new URL(address);
    const request = { method: init.method ?? 'GET', path: `${url.pathname}${url.search}`, authorization: init.headers?.authorization };
    asked.push(request);
    const json = (body, status = 200) => {
      request.status = status;
      return { ok: status < 400, status, json: async () => body };
    };
    if (url.pathname === '/api/v1/repos/org/source/contents' && (init.method ?? 'GET') === 'GET') {
      assert.equal(url.searchParams.get('ref'), 'main');
      return json(file === null ? [] : [{ name: path, path, type: 'file', sha: file.sha }]);
    }
    if (url.pathname === `/api/v1/repos/org/source/contents/${path}` && (init.method ?? 'GET') === 'GET') {
      assert.equal(url.searchParams.get('ref'), 'main');
      if (reads++ > 0) {
        const meanwhile = between(file);
        if (meanwhile) file = { text: meanwhile.text, sha: `sha-other-${reads}` };
      }
      return file === null ? json({}, 404) : json({ content: toBase64(file.text), sha: file.sha, encoding: 'base64' });
    }
    if (url.pathname === '/api/v1/repos/org/source/git/trees/main' && tree !== null) {
      const paths = [...tree, ...(file === null ? [] : [path])];
      return json({ tree: paths.map((one) => ({ path: one, type: 'blob', sha: `sha-${one}` })), truncated: false });
    }
    if (url.pathname === '/api/v1/repos/org/source/contents' && init.method === 'POST') {
      const body = JSON.parse(init.body);
      const status = answers.shift() ?? 201;
      if (status === 201 || status === 'in') {
        commits.push(body);
        const [one] = body.files;
        file = { text: fromBase64(one.content), sha: `sha-${commits.length + 1}` };
      }
      return json({}, status === 'in' ? 502 : status);
    }
    throw new Error(`nothing to say of ${url.pathname}`);
  };
  return { ask, asked, commits, file: () => file };
}
