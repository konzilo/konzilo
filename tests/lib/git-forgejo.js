// Forgejo's API over a source repository that is a real one, with a history Git itself made, as far as a
// design's store asks it, and who pushed each commit, as Forgejo's feed names them. So konzilo-intake,
// which reads the repository, and the store, which reads the API, are held to the same history, one with
// merges and commits somebody crafted among them.

import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { text } from 'node:stream/consumers';

/**
 * @param {string} folder An empty folder, which becomes the repository's checkout.
 * @returns A stand-in: `get`, in the place of fetch, whose saves are Ada's; `commit(changes, about)`, a
 *   commit that no branch has yet, `null` for a file removed, on `about.on`, one commit or a merge's
 *   several, with the files of `about.as`, the first of them by default, and main where neither is said,
 *   and its ID; `push(login, commit)`, which brings main
 *   there, so that each commit new to the repository is the account's, or nobody's yet, for null;
 *   `save(login, changes, about)`, both; `head()`; `git(...args)`; `pushers`, who pushed each commit;
 *   `named(commit, login)`, the feed's late word of one; `before(act)`, which acts as the next save has been
 *   sent and before Forgejo takes it; and `checkout()`, which brings the checkout to main.
 */
export function gitForgejo(folder) {
  mkdirSync(folder, { recursive: true });
  const base = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_SYSTEM: '/dev/null', GIT_AUTHOR_NAME: 'Someone', GIT_AUTHOR_EMAIL: 'a@example.com', GIT_COMMITTER_NAME: 'Someone', GIT_COMMITTER_EMAIL: 'a@example.com' };
  // Git is given no input: on a Mac, a synchronous child has been seen to wait for the end of it for ever.
  const run = (args, { env = {}, encoding = 'utf8' } = {}) => execFileSync('git', args, { cwd: folder, stdio: ['ignore', 'pipe', 'ignore'], env: { ...base, ...env }, encoding, maxBuffer: 64 * 1024 * 1024 });
  const git = (...args) => run(args).trim();
  git('init', '--quiet', '--initial-branch=main');
  const index = { GIT_INDEX_FILE: join(folder, '.git', 'index-of-a-commit') };
  const written = join(folder, '.git', 'file-of-a-commit');
  const objectOf = (content) => {
    writeFileSync(written, content);
    return git('hash-object', '-w', '--no-filters', written);
  };
  const pushers = {};
  let clock = Date.parse('2027-03-01T08:00:00Z');
  let between = null;

  const commit = (changes, { on = [head()], as = null, message = 'A save', at } = {}) => {
    clock += 60_000;
    const parents = [on].flat().filter((one) => one !== null);
    const files = as ?? parents[0];
    run(['read-tree', files ?? '--empty'], { env: index });
    for (const [path, content] of Object.entries(changes)) {
      if (content === null) run(['update-index', '--force-remove', path], { env: index });
      else run(['update-index', '--add', '--cacheinfo', `100644,${objectOf(content)},${path}`], { env: index });
    }
    const tree = run(['write-tree'], { env: index }).trim();
    const date = new Date(at ?? clock).toISOString();
    return run(['commit-tree', tree, ...parents.flatMap((one) => ['-p', one]), '-m', message], { env: { GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date } }).trim();
  };
  function head() {
    try {
      return git('rev-parse', '--verify', '--quiet', 'refs/heads/main');
    } catch {
      return null;
    }
  }
  const push = (login, sha) => {
    git('update-ref', 'refs/heads/main', sha);
    for (const one of git('rev-list', sha).split('\n')) if (!Object.hasOwn(pushers, one)) pushers[one] = login;
    return sha;
  };
  const save = (login, changes, about) => push(login, commit(changes, about));

  const answer = (status, body = {}) => new Response(Buffer.isBuffer(body) ? body : JSON.stringify(body), { status });
  // The entries of a tree or a commit's, as Forgejo gives them.
  const listed = (id, recursive) => git('ls-tree', '--long', '-z', ...(recursive ? ['-r'] : []), id).split('\0').filter(Boolean).map((line) => {
    const [, type, sha, size, path] = /^\d+ (\w+) (\w+) +(\S+)\t(.*)$/s.exec(line);
    return { path, type, sha, ...(type === 'blob' ? { size: Number(size) } : {}) };
  });
  // Git's own list of the commits, a file's or a folder's among them, as Forgejo asks it.
  const commits = ({ sha = 'main', path = null, not = null, limit = 50, page = 1 }) => git('rev-list', `--max-count=${limit}`, `--skip=${(page - 1) * limit}`, sha, ...(not === null ? [] : ['--not', not]), ...(path === null ? [] : ['--', path])).split('\n').filter(Boolean);
  const described = (sha) => {
    const [at, parents, ...message] = git('show', '--no-patch', '--format=%cI%n%P%n%B', sha).split('\n');
    return { sha, created: at, commit: { message: message.join('\n'), committer: { date: at } }, parents: parents.split(' ').filter(Boolean).map((one) => ({ sha: one })) };
  };

  function taken({ message, files }) {
    const held = new Map(listed(head(), true).map(({ path, sha }) => [path, sha]));
    for (const { operation, path, sha } of files) {
      if (operation === 'create' && held.has(path)) return answer(422, { message: `repository file already exists [path: ${path}]` });
      if (operation !== 'create' && !held.has(path)) return answer(404, { message: 'repository file does not exist' });
      if (operation !== 'create' && held.get(path) !== sha) return answer(409, { message: 'sha does not match' });
    }
    const sha = save('ada', Object.fromEntries(files.map(({ operation, path, content }) => [path, operation === 'delete' ? null : Buffer.from(content, 'base64')])), { message });
    return answer(201, { files: [], commit: { sha, parents: described(sha).parents } });
  }

  const get = async (address, { method = 'GET', body } = {}) => {
    const url = new URL(address);
    const path = decodeURIComponent(url.pathname.replace('/api/v1/repos/harbour/source', ''));
    const asked = Object.fromEntries(url.searchParams);
    if (method === 'POST' && path === '/contents') {
      const given = JSON.parse(typeof body === 'string' ? body : await text(body));
      const act = between;
      between = null;
      await act?.();
      return taken(given);
    }
    try {
      if (path === '/branches/main') return answer(200, { commit: { id: head() } });
      if (path === '/commits') {
        const found = commits(asked);
        return found.length === 0 && asked.path !== undefined ? answer(404) : answer(200, found.map(described));
      }
      if (path.startsWith('/git/trees/')) return answer(200, { tree: listed(path.slice('/git/trees/'.length), asked.recursive === 'true'), truncated: false });
      if (path.startsWith('/git/commits/')) return answer(200, described(path.slice('/git/commits/'.length)));
      if (path.startsWith('/raw/')) return answer(200, run(['cat-file', 'blob', `${asked.ref}:${path.slice('/raw/'.length)}`], { encoding: 'buffer' }));
    } catch {
      // What Git does not know is not there.
    }
    return answer(404);
  };

  return {
    get,
    commit,
    push,
    save,
    head,
    git,
    pushers,
    named: (sha, login) => {
      pushers[sha] = login;
    },
    before: (act) => {
      between = act;
    },
    checkout: () => git('reset', '--quiet', '--hard', 'main'),
  };
}
