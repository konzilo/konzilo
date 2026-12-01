// The editor's save of the publishing sets (ADR 0084): a change to the sets of the source's file of
// them, made to the file as it stands, and saved by one commit through Forgejo's API with what
// Sveltia signed in with, so that a save of one post's set writes no other post's source file. A
// save turned away because another commit came first is made again from the file as it is then,
// the change made anew, at most three times more. A file the site cannot read is written anew from
// the change, which mends it. A post's form saves its set with the IDs of posts that are no more
// left out: those the service knows not, and no source file is, in any language, so that a post
// created since the last build stays in. It holds no React.

import { saveAgain } from '../../forgejo-saves.js';
import { changedSets, PUBLISHING_SETS_FILE, readSets, setsFile } from '../../format/publishing-sets.js';
import { base64 } from '../base64.js';
import { contentsPath, decodedContent } from '../source.js';

// The sets a file holds, as text, or none for no file or one the site cannot read.
export function setsIn(text) {
  if (text === null) return [];
  try {
    const read = readSets(JSON.parse(text));
    return read.sets ?? [];
  } catch {
    return [];
  }
}

/**
 * The sets as the source holds them now: the lists of IDs, as readSets() gives them. `api`,
 * `repository` and `branch`: the source, as sourceOf() names it. `credential()`: what Sveltia signed
 * in with. Throws where Forgejo cannot be asked or answers otherwise.
 */
export async function readSetsFile({ api, repository, branch, credential, ask = (...args) => globalThis.fetch(...args) }) {
  return (await fileOf({ api, repository, branch, credential, ask })).sets;
}

// The file of sets as Forgejo gives it, and its sets. The source's root folder is asked first
// whether there is one, since a source holds none until a set is saved, and the browser shows a
// file asked for that is not there as a failure, at every form opened.
async function fileOf({ api, repository, branch, credential, ask }) {
  const signedIn = credential();
  if (!signedIn) throw new Error('nobody is signed in');
  const get = async (address) => {
    const answer = await ask(address, { headers: { authorization: signedIn }, cache: 'no-store' });
    if (!answer.ok && answer.status !== 404) throw Object.assign(new Error(`Forgejo answered ${answer.status} for ${PUBLISHING_SETS_FILE}`), { status: answer.status });
    return answer.ok ? answer.json() : null;
  };
  const root = await get(`${api}/repos/${repository}/contents?ref=${encodeURIComponent(branch)}`);
  const there = Array.isArray(root) && root.some(({ name, type }) => name === PUBLISHING_SETS_FILE && type === 'file');
  const file = there ? await get(`${api}/repos/${repository}${contentsPath(PUBLISHING_SETS_FILE, branch)}`) : null;
  return { file, sets: setsIn(file === null ? null : decodedContent(file.content)) };
}

/**
 * Changes the sets. `change(sets)`: the sets as the file holds them now, made into the next, or a
 * promise of them, called again for each try with the file as it is then. `message`: the commit's. Gives { saved: true },
 * also where nothing needed saving; throws where Forgejo cannot be asked or answers otherwise.
 */
export async function saveSets({ api, repository, branch, credential, change, message, ask = (...args) => globalThis.fetch(...args), pause = (ms) => new Promise((go) => setTimeout(go, ms)) }) {
  for (let tried = 1; ; tried += 1) {
    const { file, sets } = await fileOf({ api, repository, branch, credential, ask });
    const next = await change(sets);
    const text = setsFile(next);
    if (file === null ? next.length === 0 : decodedContent(file.content) === text) return { saved: true };
    const saved = await ask(`${api}/repos/${repository}/contents`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: credential() },
      cache: 'no-store',
      body: JSON.stringify({
        branch,
        message,
        files: [{ operation: file === null ? 'create' : 'update', path: PUBLISHING_SETS_FILE, content: base64(new TextEncoder().encode(text)), ...(file === null ? {} : { sha: file.sha }) }],
      }),
    });
    if (saved.ok) return { saved: true };
    if (!await saveAgain(saved.status, tried, pause)) throw Object.assign(new Error(`Forgejo answered ${saved.status} to the save of ${PUBLISHING_SETS_FILE}`), { status: saved.status });
  }
}

// The IDs of the source's posts, by the names of its Markdown files, in every folder and language;
// null where Forgejo will not give the source's files.
async function postsInSource({ api, repository, branch, credential, ask }) {
  const ids = new Set();
  try {
    for (let page = 1; ; page += 1) {
      const answer = await ask(`${api}/repos/${repository}/git/trees/${encodeURIComponent(branch)}?recursive=true&per_page=1000&page=${page}`, { headers: { authorization: credential() }, cache: 'no-store' });
      if (!answer.ok) return null;
      const { tree, truncated } = await answer.json();
      for (const { path, type } of tree ?? []) if (type === 'blob' && path.endsWith('.md')) ids.add(path.split('/').at(-1).slice(0, -'.md'.length));
      if (!truncated) return ids;
    }
  } catch {
    return null;
  }
}

/**
 * Saves the set of post `id` as its form changed it, as saveSets() does: `added` and `removed`, the
 * IDs its form picked and took out. `known`: the IDs of the posts the service knows, or null where it
 * could not be asked. A member the service knows not is left out only where no source file is it,
 * as the source stands at each try, read only where there is such a member; one created since the
 * last build stays in. Throws as saveSets() does.
 */
export async function saveSetOf({ api, repository, branch, credential, id, added = [], removed = [], known, message, ask = (...args) => globalThis.fetch(...args), pause }) {
  const knownIds = known === null ? null : new Set(known);
  const change = async (sets) => {
    const unknown = knownIds === null ? [] : sets.flat().filter((one) => one !== id && !knownIds.has(one) && !added.includes(one));
    const inSource = unknown.length > 0 ? await postsInSource({ api, repository, branch, credential, ask }) : null;
    const gone = inSource ? unknown.filter((one) => !inSource.has(one)) : [];
    return changedSets(sets, id, { added, removed, gone });
  };
  return saveSets({ api, repository, branch, credential, change, message, ask, ...(pause ? { pause } : {}) });
}
