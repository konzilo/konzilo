// What a machine account of the service for editors writes to the source repository through
// Forgejo's API (ADR 0079): the feed reader's and each data source's. It reads a file as the branch
// holds it, lists a folder, tells the slugs the posts in a folder hold, and makes one commit of many
// files, each against the file as the branch holds it, tried again where another commit came first.
// Forgejo's contents API stores a file in Git LFS where the source's `.gitattributes` say so, as a
// document's original (source-attributes.js).

import { commitsFrom } from '../forgejo.js';
import { saveAgain } from '../forgejo-saves.js';
import { slugHeld } from '../feeds/post.js';

// The branch the editor saves to, which the machine accounts save to as well.
const BRANCH = 'main';

const encodedPath = (path) => path.split('/').map(encodeURIComponent).join('/');

// What commit() throws while an Admin's purge waits or runs, as no failure of the account's: what
// it was to save waits until the purge is over (ADR 0078).
export class SavesPaused extends Error {
  constructor() {
    super('an Admin\'s purge waits or runs, which a save would start again');
    this.name = 'SavesPaused';
  }
}

// `forgejo`, `repository`: where the source repository is. `token`: the account's credential, which
// may write it, or null where the seed made none. `who`: the account as a failure names it, such as
// `the feed reader`. `get`: what reaches Forgejo. `pause(ms)`: a wait before a save is made again.
// `paused()`: whether an Admin's purge waits or runs, which a save would start again (ADR 0078).
//
// Gives { fileOf(path, ref), listed(folder, ref), since(commit), slugsIn(folder), textOf(entry),
// forget(), commit(changes, message) }: `fileOf` a file as the branch holds it, or as the commit `ref` held
// it, { text, sha }, or null where it holds none; `listed` what a folder holds, or held at `ref`,
// each { type, path, sha } as Forgejo lists it, none where there is no such folder; `since` each commit
// the branch holds after `commit`, { commit, paths }, the files it changed, or null where the
// repository does not hold that one; `slugsIn` the
// slugs the posts in a folder hold, each file read once for each version of it; `textOf` the text
// of a file listed, as the branch holds it, read once for each version of it until `forget` lets go
// of every text read, as each run does once it is over; and `commit` one commit of `changes`, each
// { path, text } to write, { path, bytes } to make where the branch holds no file there, as an
// original, whose name holds its hash, or { path, gone: true } to delete, of which only those that
// change anything are sent, and none where none does: it gives { sha }, the commit made, `sha` null
// where Forgejo's answer did not name it, or null where it made none. It throws where it cannot,
// SavesPaused while a purge waits or runs.
export function forgejoWriter({ forgejo, repository, token, who, get = fetch, pause, paused = () => false }) {
  const asked = (path, init = {}) => get(`${forgejo}/api/v1/repos/${repository}${path}`, { ...init, headers: { ...init.headers, authorization: `token ${token}` } });

  // The text of a file larger than Forgejo's contents API gives, 10,485,760 bytes unless its
  // `DEFAULT_MAX_BLOB_SIZE` says otherwise: of such a one it gives the size, and an empty content.
  const wholeOf = async (path, ref) => {
    const answer = await asked(`/raw/${encodedPath(path)}?ref=${encodeURIComponent(ref)}`);
    if (!answer.ok) await answer.arrayBuffer().catch(() => {});
    if (!answer.ok) throw new Error(`Forgejo answered ${answer.status} for the whole of ${path}`);
    return Buffer.from(await answer.arrayBuffer()).toString('utf8');
  };

  const fileOf = async (path, ref = BRANCH) => {
    const answer = await asked(`/contents/${encodedPath(path)}?ref=${encodeURIComponent(ref)}`);
    if (!answer.ok) await answer.arrayBuffer().catch(() => {});
    if (answer.status === 404) return null;
    if (!answer.ok) throw new Error(`Forgejo answered ${answer.status} for ${path}`);
    const { content, size, sha } = await answer.json();
    if (!content && size > 0) return { text: await wholeOf(path, ref), sha };
    return { text: Buffer.from(content ?? '', 'base64').toString('utf8'), sha };
  };

  const listed = async (folder, ref = BRANCH) => {
    const answer = await asked(`/contents/${encodedPath(folder)}?ref=${encodeURIComponent(ref)}`);
    if (!answer.ok) await answer.arrayBuffer().catch(() => {});
    if (answer.status === 404) return [];
    if (!answer.ok) throw new Error(`Forgejo answered ${answer.status} for ${folder}`);
    const found = await answer.json();
    return Array.isArray(found) ? found : [];
  };

  const since = async (commit) => {
    const known = await asked(`/git/commits/${encodeURIComponent(commit)}?stat=false&verification=false&files=false`);
    await known.arrayBuffer().catch(() => {});
    if (known.status === 404) return null;
    const ask = async (path) => {
      const answer = await asked(path);
      if (!answer.ok) await answer.arrayBuffer().catch(() => {});
      if (!answer.ok) throw new Error(`Forgejo answered ${answer.status} for the commits since ${commit}`);
      return answer;
    };
    return (await commitsFrom(ask, BRANCH, commit, { files: true })).map(({ sha, files }) => ({ commit: sha, paths: (files ?? []).map(({ filename }) => filename) }));
  };

  // The text of each version of a file read, by its version, null where it was gone.
  const texts = new Map();
  const textOf = async ({ path, sha }) => {
    if (!texts.has(sha)) texts.set(sha, (await fileOf(path))?.text ?? null);
    return texts.get(sha);
  };

  const slugsIn = async (folder) => {
    const held = new Set();
    for (const entry of await listed(folder)) {
      if (entry.type !== 'file' || !entry.path.endsWith('.md')) continue;
      const text = await textOf(entry);
      const slug = text === null ? null : slugHeld(text);
      if (slug) held.add(slug);
    }
    return held;
  };

  const commit = async (changes, message) => {
    if (token === null) throw new Error(`${who} has no credential`);
    if (paused()) throw new SavesPaused();
    for (let tried = 1; ; tried += 1) {
      const files = [];
      for (const change of changes) {
        const held = await fileOf(change.path);
        if (change.gone) {
          if (held) files.push({ operation: 'delete', path: change.path, sha: held.sha });
        } else if (change.bytes !== undefined) {
          if (held === null) files.push({ operation: 'create', path: change.path, content: Buffer.from(change.bytes).toString('base64') });
        } else if (held === null) {
          files.push({ operation: 'create', path: change.path, content: Buffer.from(change.text).toString('base64') });
        } else if (held.text !== change.text) {
          files.push({ operation: 'update', path: change.path, sha: held.sha, content: Buffer.from(change.text).toString('base64') });
        }
      }
      if (files.length === 0) return null;
      const answer = await asked('/contents', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ branch: BRANCH, message, files }) });
      if (answer.ok) {
        const made = await answer.json().catch(() => null);
        return { sha: typeof made?.commit?.sha === 'string' ? made.commit.sha : null };
      }
      await answer.arrayBuffer().catch(() => {});
      if (!await saveAgain(answer.status, tried, pause)) throw new Error(`Forgejo answered ${answer.status} to the save of ${who}`);
    }
  };

  return { fileOf, listed, since, slugsIn, textOf, forget: () => texts.clear(), commit };
}
