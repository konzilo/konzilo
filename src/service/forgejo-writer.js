// What a machine account of the service for editors writes to the source repository through
// Forgejo's API (ADR 0079): the feed reader's and each data source's. It reads a file as the branch
// holds it, lists a folder, tells the slugs the posts in a folder hold, and makes one commit of many
// files, each against the file as the branch holds it, tried again where another commit came first.
// Forgejo's contents API stores a file in Git LFS where the source's `.gitattributes` say so, as a
// document's original (source-attributes.js).

import { saveAgain } from '../forgejo-saves.js';
import { slugHeld } from '../feeds/post.js';

// The branch the editor saves to, which the machine accounts save to as well.
const BRANCH = 'main';

const encodedPath = (path) => path.split('/').map(encodeURIComponent).join('/');

// `forgejo`, `repository`: where the source repository is. `token`: the account's credential, which
// may write it, or null where the seed made none. `who`: the account as a failure names it, such as
// `the feed reader`. `get`: what reaches Forgejo. `pause(ms)`: a wait before a save is made again.
// `paused()`: whether an Admin's purge waits or runs, which a save would start again (ADR 0078).
//
// Gives { fileOf(path), listed(folder), slugsIn(folder), textOf(entry), commit(changes, message) }:
// `fileOf` a file as the branch holds it, { text, sha }, or null where it holds none; `listed` what a
// folder holds, each { type, path, sha } as Forgejo lists it, none where there is no such folder;
// `slugsIn` the slugs the posts in a folder hold, each file read once for each version of it;
// `textOf` the text of a file listed, read once for each version of it; and `commit` one commit of
// `changes`, each { path, text } to write, { path, bytes } to make where the branch holds no file
// there, as an original, whose name holds its hash, or { path, gone: true } to delete, of which only
// those that change anything are sent, and none where none does. It throws where it cannot.
export function forgejoWriter({ forgejo, repository, token, who, get = fetch, pause, paused = () => false }) {
  const asked = (path, init = {}) => get(`${forgejo}/api/v1/repos/${repository}${path}`, { ...init, headers: { ...init.headers, authorization: `token ${token}` } });

  const fileOf = async (path) => {
    const answer = await asked(`/contents/${encodedPath(path)}?ref=${BRANCH}`);
    if (!answer.ok) await answer.arrayBuffer().catch(() => {});
    if (answer.status === 404) return null;
    if (!answer.ok) throw new Error(`Forgejo answered ${answer.status} for ${path}`);
    const { content, sha } = await answer.json();
    return { text: Buffer.from(content ?? '', 'base64').toString('utf8'), sha };
  };

  const listed = async (folder) => {
    const answer = await asked(`/contents/${encodedPath(folder)}?ref=${BRANCH}`);
    if (!answer.ok) await answer.arrayBuffer().catch(() => {});
    if (answer.status === 404) return [];
    if (!answer.ok) throw new Error(`Forgejo answered ${answer.status} for ${folder}`);
    const found = await answer.json();
    return Array.isArray(found) ? found : [];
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
    if (paused()) throw new Error('an Admin\'s purge waits or runs, which a save would start again');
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
      if (files.length === 0) return false;
      const answer = await asked('/contents', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ branch: BRANCH, message, files }) });
      await answer.arrayBuffer().catch(() => {});
      if (answer.ok) return true;
      if (!await saveAgain(answer.status, tried, pause)) throw new Error(`Forgejo answered ${answer.status} to the save of ${who}`);
    }
  };

  return { fileOf, listed, slugsIn, textOf, commit };
}
