// What of a person's yes to a removal (src/granted.js) is still to be removed once a build has run
// (ADR 0028). A yes covers one removal: a post or a row the site no longer shows is removed, and
// one the source holds again was put back, so that its removal is over; neither is left. What the
// site still shows and the source no longer holds is held back, as while Forgejo has not named who
// pushed it (unconfirmed.js), and the yes stands for it until a build removes it. A yes to dating a
// post ahead is left while the site shows the post and the source dates it ahead: once its date has
// come, or its file is gone, which that yes says nothing of, it is over.

import { datasetFile, rowKeysIn, rowsOfFile } from '../format/datasets.js';
import { isAhead, momentOf } from '../format/moment.js';
import { keyOfPath } from '../format/write.js';
import { grantedWithin } from '../granted.js';
import { asText, postParts } from './source.js';

// `granted`: the yes, { posts, dated, rows }. `present`: the paths of the posts' files the content
// folder held before the build, and `datasets` its datasets' files, each { path, contents }. `files`:
// the source's, each { path, contents }. `result`: the intake's. `site`: as siteDescription() gives
// it. `now`: the build's moment, a Date. Gives what of the yes is left, in its shape.
export function grantedLeft(granted, { present, datasets, files, result, site, now }) {
  const stays = new Set(result.keep);
  const held = new Set(present.filter((path) => stays.has(path)));
  const shown = new Set(Object.entries(result.ledger.posts).filter(([, { paths = [] }]) => paths.some((path) => held.has(path))).map(([key]) => key));
  const inSource = new Map(result.posts.filter(({ versionOf }) => versionOf === undefined).map(({ file }) => [keyOfPath(file), file]));
  const datedAhead = (file) => isAhead(momentOf(postParts(asText(files.find(({ path }) => path === file)?.contents ?? '')).fields?.date), now);
  const posts = [...shown].filter((key) => !inSource.has(key));
  const dated = granted.dated.filter((key) => shown.has(key) && inSource.has(key) && datedAhead(inSource.get(key)));
  const rows = Object.keys(granted.rows ?? {}).filter((name) => Object.hasOwn(site.datasets, name) && stays.has(datasetFile(name))).map((name) => {
    const [dataset, path] = [site.datasets[name], datasetFile(name)];
    const source = files.find((file) => file.path === path);
    const back = new Set(rowKeysIn(source ? asText(source.contents) : null, dataset, site.languages));
    const before = datasets.find((file) => file.path === path);
    return [name, (before ? rowsOfFile(asText(before.contents), dataset.key) : []).map(({ key }) => key).filter((key) => !back.has(key))];
  });
  return grantedWithin(granted, { posts, dated, rows: Object.fromEntries(rows) });
}
