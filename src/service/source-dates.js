// The posts a data source's run takes off the site by dating them ahead (ADR 0028): a post whose
// date has not come leaves the site until then, as one withdrawn leaves it for good, so the run is
// counted, and held back for an Admin, by both. Which posts an earlier run dated ahead is read from
// the post's own source file, which any release wrote, and only where the count needs it: not where
// the last build's record tells it of that very version of the file, and of no post the run and the
// site have nothing to do with. Most often that asks Forgejo for nothing.

import { isAhead, momentOf } from '../format/moment.js';
import { postParts } from '../intake/source.js';

const folderOf = (path) => path.slice(0, path.lastIndexOf('/'));

// `given`: the date this run gives each post it writes that the source wrote before, by its path, a
// Map, each as momentOf() gives it. `withdrawn`: the paths of the posts it withdraws, a Set. `now`:
// a Date. `posted`: the posts of the last build's record, by path. `writer`: as forgejoWriter()
// gives it. `pathsIn(folder)`: the files the folder holds now, a Map of their versions by path.
//
// Gives, once it has looked at the posts the run dates ahead, { taken, dated, look(paths),
// passedOver(path, commit, version) }: `taken` the paths of the posts the run takes off itself, those
// it withdraws and those it dates ahead that were not, a Set; `dated` the date to come of each post
// that has one once the run is written, by its path, a Map, of those the run gives one, and of those
// looked at since; `look` looks at each of `paths` the run leaves as it is; and `passedOver` whether
// no build of `commit`, null for the source repository as it stands, publishes the post, which the
// site does not show, since it was dated ahead then too, `version` its file's version then.
export async function postsDated({ given, withdrawn, now, posted, writer, pathsIn }) {
  const toCome = (moment) => (isAhead(moment, now) ? moment : null);
  const dateIn = (text) => toCome(momentOf(postParts(text ?? '').fields?.date));
  const versionOf = async (path) => (await pathsIn(folderOf(path))).get(path) ?? null;

  // The date to come a post has as the source repository stands, before the run; null for none.
  const before = async (path) => {
    const version = await versionOf(path);
    if (version === null) return null;
    const last = posted[path];
    if (last?.version === version && last.state === 'live') return null;
    if (last?.version === version && last.state === 'waiting') return toCome(last.at);
    return dateIn(await writer.textOf({ path, sha: version }));
  };

  const taken = new Set(withdrawn);
  const dated = new Map();
  for (const [path, date] of given) {
    if (toCome(date) === null) continue;
    dated.set(path, date);
    if (await before(path) === null) taken.add(path);
  }
  const look = async (paths) => {
    for (const path of paths) {
      if (given.has(path) || withdrawn.has(path) || dated.has(path)) continue;
      const date = await before(path);
      if (date !== null) dated.set(path, date);
    }
  };
  const passedOver = async (path, commit, version) => {
    if (taken.has(path)) return false;
    if (commit === null || version === await versionOf(path)) return dated.has(path);
    await look([path]);
    return dated.has(path) && dateIn((await writer.fileOf(path, commit))?.text) !== null;
  };
  return { taken, dated, look, passedOver };
}
