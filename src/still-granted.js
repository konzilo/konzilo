// What of a person's yes to a removal (granted.js) holds still, by what the source has held since the
// commit it was written for (ADR 0028). A yes covers one removal, and that is over once the source has
// held the post or the row again, whether a build has read it then or not: taken off once more, it goes
// by a yes of its own. Of a post dated ahead the removal is over once its date was put right. The
// service counts a data source's run by this, and the intake what the build's deletion guard lets
// through.

import { datasetFile, rowKeysIn } from './format/datasets.js';
import { isAhead, momentOf } from './format/moment.js';
import { keyOfPath } from './format/write.js';
import { postParts } from './intake/source.js';

// How many versions of the files a yes names are read, so that a yes that has waited through very many
// saves, as while no build works, never makes a build or a run take too long. What has changed more
// often than that is taken to have been put back, so that a person is asked once more.
export const VERSIONS_READ = 200;

// `granted`: a yes, { posts, dated, rows }. `since`: each commit made after the one it was written for,
// { commit, paths }, the files it changed. `textAt(path, commit)`: the text of a file as a commit held
// it, or null where it held none. `site`: as siteDescription() gives it. `now`: a Date. Gives what of
// the yes holds, in its shape.
export async function stillGranted(granted, { since, textAt, site, now }) {
  const posts = new Set(granted.posts);
  const dated = new Set(granted.dated);
  const rows = Object.fromEntries(Object.entries(granted.rows).map(([name, keys]) => [name, new Set(keys)]));
  const ofFile = new Map(Object.keys(rows).filter((name) => Object.hasOwn(site.datasets, name)).map((name) => [datasetFile(name), name]));
  const collections = new Set(Object.values(site.types).map(({ collection }) => collection));
  let read = 0;
  for (const { commit, paths } of since) {
    for (const path of paths) {
      const dataset = ofFile.get(path);
      const key = path.endsWith('.md') && collections.has(path.split('/')[0]) ? keyOfPath(path) : null;
      if (!posts.has(key) && !dated.has(key) && !(rows[dataset]?.size > 0)) continue;
      const passed = (read += 1) > VERSIONS_READ;
      const text = passed ? null : await textAt(path, commit);
      if (dataset !== undefined) {
        if (passed) rows[dataset].clear();
        else for (const row of rowKeysIn(text, site.datasets[dataset], site.languages)) rows[dataset].delete(row);
        continue;
      }
      if (passed || text !== null) posts.delete(key);
      if (passed || (text !== null && !isAhead(momentOf(postParts(text).fields?.date), now))) dated.delete(key);
    }
  }
  return { posts: [...posts], dated: [...dated], rows: Object.fromEntries(Object.entries(rows).filter(([, keys]) => keys.size > 0).map(([name, keys]) => [name, [...keys]])) };
}
