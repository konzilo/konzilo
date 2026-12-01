// Restoring a deleted post, term or library entry (ADR 0077): its last revision is saved at
// once, at its own path, so under its own ID, a post as a draft, by one commit to the source
// repository made through Forgejo's API with what Sveltia signed in with, as Sveltia's own saves
// are, so that Forgejo records the Editor's push; then its form opens. An image library entry comes back
// with its original, and a document library entry with its PDF and its cover, where the deletion
// took them too (ADR 0063).
//
// It goes through the same guards as a save from a form (ADR 0073): the lock of the entry's form,
// held for the restore; and the check against the latest save, which is the deletion: where the
// entry was saved since, by a restore or anything else, it is refused, naming the account that
// pushed that save, and nothing is written. Forgejo itself refuses to make a file that is there. A
// save turned away because another commit came first is tried again, at most three times more,
// each time after the check is made anew; one answered with a server error that went in all the
// same is done.
//
// A post comes back outside every publishing set (ADR 0084): where the source's file of sets still
// names its ID, the same commit takes it out, unless another translation of the post is there, which
// keeps the post in its set; the translation restored is then a draft that holds its set, as any
// draft translation does.

import { parseDocument } from 'yaml';

import { saveAgain } from '../../forgejo-saves.js';
import { PUBLISHING_SETS_FILE, setsFile } from '../../format/publishing-sets.js';
import { base64 } from '../base64.js';
import { setsIn } from '../publishing-sets/save.js';
import { contentsPath, decodedContent } from '../source.js';
import { momentValue } from '../refusals.js';

const DRAFT = 'draft';
const FRONT_MATTER = /^---[ \t]*\n([\s\S]*?\n)?---([ \t]*(?:\n[\s\S]*)?)$/;
const STATUS = /^status[ \t]*:/;
const PLAIN_STATUS = /^status[ \t]*:[ \t]*(?:"[^"\n]*"|'[^'\n]*'|[\w-]+)[ \t]*$/;

const encodedPath = (path) => path.split('/').map(encodeURIComponent).join('/');

// The ID of the entry a source file is, its name without its extension.
export const idOf = (path) => path.split('/').at(-1).replace(/\.[^.]*$/, '');

// The form an entry's source file is edited in, `<collection>/<ID>`, as the lock names it: a
// translation's is its entry's.
export const formOfEntry = ({ path, collection }) => `${collection}/${idOf(path)}`;

// A post's file with its status a draft: the status's line in its front matter rewritten where it
// holds the word alone, else the front matter written anew with it. A file with no status is a
// draft already, and stays as it is.
export function asDraft(text) {
  const found = FRONT_MATTER.exec(String(text).replace(/\r\n?/g, '\n'));
  if (!found) return text;
  const [, head = '', rest] = found;
  const lines = head.split('\n');
  const at = lines.findIndex((line) => STATUS.test(line));
  if (at === -1) return text;
  let made;
  if (PLAIN_STATUS.test(lines[at]) && !/^[ \t]/.test(lines[at + 1] ?? '')) {
    lines[at] = `status: ${DRAFT}`;
    made = lines.join('\n');
  } else {
    const document = parseDocument(head);
    document.set('status', DRAFT);
    made = String(document);
  }
  return `---\n${made}---${rest}`;
}

// The refusal of a restore after a later save, by the account that pushed it and its moment, as
// the history has them: `latest`, { account, moment }, or null.
const refusalOf = (latest) => {
  if (latest?.account?.name && latest.moment) return { name: 'deleted.refusedLater', values: { account: latest.account.name, moment: momentValue(latest.moment) } };
  if (latest?.moment) return { name: 'deleted.refusedLaterAt', values: { moment: momentValue(latest.moment) } };
  return { name: 'deleted.refusedLaterUnnamed' };
};

// Restores `entry`, as the service lists it: { path, collection, commit, last: { commit, text },
// along }, `commit` its deletion's. `api`, `repository` and `branch`: the source, as sourceOf()
// names it. `credential()`: what Sveltia signed in with. `languages`: the tags of the site's
// languages where it has several, each a folder of a translated collection, else none.
// `lock`: the keeper's, which holds the form for the restore. `latestSave(path)`: the account and
// moment of the file's latest save, as its history has them, or null. `opened()`: opens its form,
// once it is saved, before the lock held for it goes. Gives { restored: true } or { refusal }, by its
// name and values; throws where Forgejo cannot be asked or answers otherwise.
export async function restoreDeleted({ entry, api, repository, branch, credential, languages = [], ask = (...args) => globalThis.fetch(...args), lock, latestSave, opened = async () => {}, pause = (ms) => new Promise((go) => setTimeout(go, ms)) }) {
  const { path, collection } = entry;
  const held = await lock.beforeRestoring(formOfEntry(entry));
  if (held.refusal) return { refusal: held.refusal };
  try {
    const forgejo = async (address, init = {}) => {
      const signedIn = credential();
      if (!signedIn) throw new Error('nobody is signed in');
      return ask(`${api}/repos/${repository}${address}`, { ...init, headers: { ...init.headers, authorization: signedIn }, cache: 'no-store' });
    };
    const text = path.endsWith('.md') ? asDraft(entry.last.text) : entry.last.text;
    const files = [{ operation: 'create', path, content: base64(new TextEncoder().encode(text)) }];
    for (const along of entry.along ?? []) {
      const answer = await forgejo(`/media/${encodedPath(along)}?ref=${encodeURIComponent(entry.last.commit)}`);
      if (!answer.ok) throw new Error(`Forgejo answered ${answer.status} for ${along}`);
      files.push({ operation: 'create', path: along, content: base64(new Uint8Array(await answer.arrayBuffer())) });
    }
    const newest = async () => {
      const answer = await forgejo(`/commits?sha=${encodeURIComponent(branch)}&path=${encodeURIComponent(path)}&limit=1&stat=false&files=false&verification=false`);
      if (!answer.ok) throw new Error(`Forgejo answered ${answer.status} for the history of ${path}`);
      return (await answer.json())[0]?.sha ?? null;
    };
    const writtenSo = async () => {
      const answer = await forgejo(`/raw/${encodedPath(path)}?ref=${encodeURIComponent(branch)}`);
      return answer.ok && await answer.text() === text;
    };
    // Whether another translation of the post is in the source, at its language's path.
    const translated = async () => {
      const [folder, language, name] = path.split('/');
      if (name === undefined || !languages.includes(language)) return false;
      for (const other of languages.filter((one) => one !== language)) {
        const answer = await forgejo(contentsPath(`${folder}/${other}/${name}`, branch));
        if (answer.ok) return true;
        if (answer.status !== 404) throw new Error(`Forgejo answered ${answer.status} for ${folder}/${other}/${name}`);
      }
      return false;
    };
    // The file of sets without the post's ID, where it names it and no other translation of the
    // post is there, as an update of the commit.
    const outOfSets = async () => {
      if (!path.endsWith('.md')) return [];
      const answer = await forgejo(contentsPath(PUBLISHING_SETS_FILE, branch));
      if (answer.status === 404) return [];
      if (!answer.ok) throw new Error(`Forgejo answered ${answer.status} for ${PUBLISHING_SETS_FILE}`);
      const file = await answer.json();
      const sets = setsIn(decodedContent(file.content));
      if (!sets.flat().includes(idOf(path)) || await translated()) return [];
      const without = sets.map((set) => set.filter((one) => one !== idOf(path))).filter((set) => set.length > 1);
      return [{ operation: 'update', path: PUBLISHING_SETS_FILE, sha: file.sha, content: base64(new TextEncoder().encode(setsFile(without))) }];
    };
    for (let tried = 1; ; tried += 1) {
      if (await newest() !== entry.commit) {
        if (tried > 1 && await writtenSo()) break;
        return { refusal: refusalOf(await latestSave(path)) };
      }
      const answer = await forgejo('/contents', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ branch, message: `Restore ${collection} “${idOf(path)}”`, files: [...files, ...await outOfSets()] }),
      });
      if (answer.ok) break;
      if (!await saveAgain(answer.status, tried, pause)) throw Object.assign(new Error(`Forgejo answered ${answer.status} to the restore of ${path}`), { status: answer.status });
    }
    await opened();
    return { restored: true };
  } finally {
    await held.done();
  }
}
