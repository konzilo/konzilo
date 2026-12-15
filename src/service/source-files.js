// What the service reads of the source repository as its branch stands, for the list of titles
// (titles.js) and the document library (documents.js), so that a post saved a moment ago counts:
// the branch's latest commit is asked for each time, and where it has moved the tree is read again,
// and only the files whose version is new. What each file says is kept in memory alone, by its
// version, which never changes under it.

import { branchHead, filesAt } from '../forgejo.js';

// The branch the editor saves to.
const BRANCH = 'main';
// Forgejo gives this many files' contents in one answer at most.
const BLOBS_AT_ONCE = 30;

// `ask(path)`: Forgejo's answer for the source repository, by a credential that reads it, which
// throws where Forgejo answers otherwise. Gives `read({ placed, said, keyOf })`, the files of the
// branch's latest commit that `placed(path)` places, each { path, version, place, said }, in the
// tree's order, one read at a time: `said(bytes, file)` what a file says, asked once for each
// `keyOf(file)`, its version by default, with whatever else changes what it says; `bytes` null
// where Forgejo left the file out of its answer, whose `said` is then asked again the next time.
export function sourceFiles(ask) {
  let known = new Map();
  let standing = { head: null, files: [] };
  let reading = Promise.resolve();

  return ({ placed, said, keyOf = ({ version }) => version }) => {
    reading = reading.catch(() => {}).then(async () => {
      const head = await branchHead(ask, BRANCH);
      if (head === null) throw new Error('Forgejo named no latest commit of the source');
      const files = head === standing.head ? standing.files : await filesAt(ask, head);
      const wanted = files.map((file) => ({ ...file, place: placed(file.path) })).filter(({ place }) => place !== null).map((file) => ({ ...file, key: keyOf(file) }));
      const next = new Map(wanted.filter(({ key }) => known.has(key)).map(({ key }) => [key, known.get(key)]));
      const unknown = [...new Map(wanted.filter(({ key }) => !next.has(key)).map((file) => [file.key, file])).values()];
      const missing = new Map();
      for (let at = 0; at < unknown.length; at += BLOBS_AT_ONCE) {
        const some = unknown.slice(at, at + BLOBS_AT_ONCE);
        const blobs = await (await ask(`/git/blobs?shas=${[...new Set(some.map(({ version }) => version))].join(',')}`)).json();
        const contents = new Map((Array.isArray(blobs) ? blobs : []).filter(Boolean).map(({ sha, content }) => [sha, Buffer.from(content ?? '', 'base64')]));
        for (const file of some) {
          const { key, ...given } = file;
          const bytes = contents.get(file.version) ?? null;
          if (bytes === null) missing.set(key, said(null, given));
          else next.set(key, said(bytes, given));
        }
      }
      known = next;
      standing = { head, files };
      return wanted.map(({ key, ...file }) => ({ ...file, said: next.get(key) ?? missing.get(key) }));
    });
    return reading;
  };
}
