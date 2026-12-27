// Forgejo's API over one source repository, in memory, as far as a design's store asks it: a branch,
// the trees and files of any commit, the commits that changed a file, and a commit of several files,
// each held to the version it is given. An original below `media/` is in Git LFS, so its file is a
// pointer unless it is asked for as media.

import { createHash } from 'node:crypto';
import { text } from 'node:stream/consumers';

const blob = (bytes) => createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex');
const pointer = (bytes) => Buffer.from(`version https://git-lfs.github.com/spec/v1\noid sha256:${createHash('sha256').update(bytes).digest('hex')}\nsize ${bytes.length}\n`);

/**
 * @param {Record<string, string | Buffer>} files The files of the first commit.
 * @returns A stand-in: `get`, in the place of fetch; `files()`, the branch's files as text;
 *   `bytes(path)`; `push(changes, about)`, a commit of someone else's, `null` for a file removed;
 *   `log()`, the messages, and `commits()`, the commits, newest first; `before(times, act)`, which
 *   acts just before the next saves are taken, as many as `times`; and `known(more)`, what a design's
 *   store is told of who pushed what, as Forgejo's feed has it, where Ada and the instance's account
 *   are the Admins and no build has been made.
 */
export function sourceForgejo(files = {}) {
  const commits = [];
  let clock = Date.parse('2027-03-01T08:00:00Z');
  let between = null;
  const add = (tree, message, login) => {
    clock += 60_000;
    const sha = createHash('sha1').update(`${commits.length} ${message}`).digest('hex');
    commits.push({ sha, tree, message, login, at: new Date(clock).toISOString() });
    return sha;
  };
  const head = () => commits.at(-1);
  const treeOf = (sha) => commits.find((one) => one.sha === sha || (sha === 'main' && one === head()))?.tree;
  const push = (changes, { message = 'A save', login = 'ada' } = {}) => {
    const tree = new Map(head()?.tree);
    for (const [path, content] of Object.entries(changes)) {
      if (content === null) tree.delete(path);
      else tree.set(path, Buffer.from(content));
    }
    return add(tree, message, login);
  };
  push(files, { message: 'The first save', login: 'konzilo' });

  const answer = (status, body) => new Response(Buffer.isBuffer(body) ? body : JSON.stringify(body ?? {}), { status, headers: { 'content-type': 'application/json' } });
  const entry = (path, bytes) => ({ path, type: 'blob', sha: blob(path.includes('media/') ? pointer(bytes) : bytes), size: bytes.length });

  const trees = new Map();
  function treeAnswer(id, recursive) {
    const [tree, folder] = trees.get(id) ?? [treeOf(id), ''];
    if (tree === undefined) return answer(404);
    const inside = [...tree].filter(([path]) => path.startsWith(folder)).map(([path, bytes]) => [path.slice(folder.length), bytes]);
    if (recursive) return answer(200, { tree: inside.map(([path, bytes]) => entry(path, bytes)), truncated: false });
    const found = new Map();
    for (const [path, bytes] of inside) {
      const [first, ...rest] = path.split('/');
      if (rest.length === 0) found.set(first, entry(first, bytes));
      else if (!found.has(first)) {
        const sha = createHash('sha1').update(`tree ${id} ${folder}${first}`).digest('hex');
        trees.set(sha, [tree, `${folder}${first}/`]);
        found.set(first, { path: first, type: 'tree', sha });
      }
    }
    return answer(200, { tree: [...found.values()], truncated: false });
  }

  const same = (a, b) => (a === undefined || b === undefined ? a === b : a.equals(b));
  function save({ branch, message, files: changes }) {
    if (branch !== 'main') return answer(404);
    const tree = new Map(head().tree);
    for (const { operation, path, sha, content } of changes) {
      const held = tree.get(path);
      if (operation === 'create' && held !== undefined) return answer(422, { message: `repository file already exists [path: ${path}]` });
      if (operation !== 'create' && held === undefined) return answer(404, { message: `repository file does not exist [path: ${path}]` });
      if (operation !== 'create' && entry(path, held).sha !== sha) return answer(409, { message: 'sha does not match' });
      if (operation === 'delete') tree.delete(path);
      else tree.set(path, Buffer.from(content, 'base64'));
    }
    // Forgejo gives every file that was saved back in its answer, whole, before the commit.
    const given = changes.map(({ operation, path }) => (operation === 'delete' ? null : { ...entry(path, tree.get(path)), type: 'file', encoding: 'base64', content: tree.get(path).toString('base64') }));
    return answer(201, { files: given, commit: { sha: add(tree, message, 'ada') } });
  }

  async function get(address, { method = 'GET', headers = {}, body } = {}) {
    const url = new URL(address);
    if (headers.authorization !== 'token secret') return answer(401);
    const path = decodeURIComponent(url.pathname.replace('/api/v1/repos/harbour/source', ''));
    const ref = url.searchParams.get('ref') ?? 'main';
    if (method === 'POST' && path === '/contents') {
      if (between !== null) {
        between.times -= 1;
        const { act } = between;
        if (between.times === 0) between = null;
        await act();
      }
      return save(JSON.parse(typeof body === 'string' ? body : await text(body)));
    }
    if (method !== 'GET') return answer(405);
    if (path === '/branches/main') return answer(200, { commit: { id: head().sha } });
    if (path.startsWith('/git/trees/')) return treeAnswer(path.slice('/git/trees/'.length), url.searchParams.get('recursive') === 'true');
    const [limit, page] = [Number(url.searchParams.get('limit')), Number(url.searchParams.get('page') ?? 1)];
    const described = (one) => ({
      sha: one.sha,
      created: one.at,
      author: { login: one.login },
      commit: { message: one.message, author: { name: one.login, date: one.at } },
      parents: commits.indexOf(one) === 0 ? [] : [{ sha: commits[commits.indexOf(one) - 1].sha }],
    });
    if (path.startsWith('/git/commits/')) {
      const found = commits.find(({ sha }) => sha === path.slice('/git/commits/'.length));
      return found === undefined ? answer(404) : answer(200, described(found));
    }
    if (path === '/commits' && url.searchParams.has('not')) {
      const [from, not] = ['sha', 'not'].map((name) => commits.findIndex(({ sha }) => sha === url.searchParams.get(name)));
      if (from === -1 || not === -1) return answer(404);
      return answer(200, commits.slice(not + 1, from + 1).reverse().slice((page - 1) * limit, page * limit).map(described));
    }
    if (path === '/commits') {
      // Every commit, or a file's, or each that changed a file of a folder, as Git lists them by a path.
      const asked = url.searchParams.get('path');
      const below = (tree) => new Map([...tree ?? []].filter(([one]) => one === asked || one.startsWith(`${asked}/`)));
      const alike = (one, other) => one.size === other.size && [...one].every(([at, bytes]) => same(bytes, other.get(at)));
      const upTo = commits.findIndex(({ sha }) => sha === url.searchParams.get('sha'));
      const changed = (upTo === -1 ? commits : commits.slice(0, upTo + 1)).filter((one, index) => asked === null || !alike(below(one.tree), below(commits[index - 1]?.tree))).reverse();
      if (changed.length === 0) return answer(404);
      return answer(200, changed.slice((page - 1) * limit, page * limit).map(described));
    }
    for (const kind of ['raw', 'media', 'contents']) {
      if (!path.startsWith(`/${kind}/`)) continue;
      const file = path.slice(kind.length + 2);
      const bytes = treeOf(ref)?.get(file);
      if (bytes === undefined) return answer(404);
      if (kind === 'contents') return answer(200, { ...entry(file, bytes), type: 'file' });
      return answer(200, kind === 'raw' && file.startsWith('media/') ? pointer(bytes) : bytes);
    }
    return answer(404);
  }

  return {
    get,
    push,
    files: () => Object.fromEntries([...head().tree].map(([path, bytes]) => [path, bytes.toString('utf8')])),
    bytes: (path) => head().tree.get(path),
    log: () => commits.map(({ message }) => message).reverse(),
    commits: () => commits.map(({ sha }) => sha).reverse(),
    known: (more = {}) => ({
      pushersOf: async (saves) => Object.fromEntries(saves.map(({ sha }) => [sha, commits.find((one) => one.sha === sha)?.login ?? null])),
      admins: async () => ['konzilo', 'ada'],
      built: () => null,
      ...more,
    }),
    before: (times, act) => {
      between = { times, act };
    },
  };
}
