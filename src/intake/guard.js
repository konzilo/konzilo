// The deletion guard: stops a build that would take most of a site's posts off it, or most of a
// dataset's rows, since a fault upstream, an empty or partial read or a clock far behind, would
// otherwise silently empty a site or a chart. It decides, with no input or output of its own.

import { createHash } from 'node:crypto';

import { DATASETS_FOLDER, datasetNameOf, rowsOfFile } from '../format/datasets.js';
import { keyOfPath } from '../format/write.js';
import { grantedWithin, NOTHING_GRANTED } from '../granted.js';
import { asText } from './source.js';
import { failure } from './words.js';

// An unusually large share: more than half of what there is, when that is more than one.
const large = (count, total) => count > 1 && count * 2 > total;

// What the intake exits with where the guard stops the build until the deletion is confirmed.
export const STOPPED_BY_GUARD = 3;

// Why the guard stopped a build, `stopped` what deletion() gave, or the report's `stopped`, which
// holds the same: what would go, the posts by how many of how many, and each dataset that would lose
// rows by its label with how many of how many rows; shaped as every reason a build made no release
// is, so that the build's record, each post it holds back and the editor's *Publishing* page say it,
// each in its own language.
export function stopReason({ count, total, datasets = [] }) {
  const posts = count === 0 ? [] : [total === 1 ? { name: 'failure.stopped-post', values: {} } : { name: 'failure.stopped-posts', values: { count: { number: count }, total: { number: total } } }];
  const rows = datasets.map((dataset) => (dataset.total === 1
    ? { name: 'failure.stopped-row', values: { dataset: { field: dataset.label } } }
    : { name: 'failure.stopped-rows', values: { count: { number: dataset.count }, total: { number: dataset.total }, dataset: { field: dataset.label } } }));
  return failure('failure.stopped', { gone: { and: [...posts, ...rows] } });
}

// The rows each dataset's content file would lose: each { name, label, file, count, total, rows,
// keys, granted }, by its file's path, of the files the content folder holds now, `datasets`, each
// { path, contents }, against those the intake writes. A dataset the intake refused keeps its file,
// and loses nothing; one no longer declared loses every row. `rows` names each by the values of its
// key, and `keys` gives each as rowKey() does. A row in `granted`, by its dataset's name, a person
// has said yes to removing already, and is no deletion here, but one of the dataset's `granted`.
function rowsLost(datasets, result, declared, granted) {
  const written = new Map(result.files.map((file) => [file.path, file.contents]));
  const kept = new Set(result.keep);
  const lost = [];
  for (const { path, contents } of [...datasets].sort((a, b) => (a.path < b.path ? -1 : 1))) {
    if (kept.has(path)) continue;
    const name = datasetNameOf(path) ?? path.slice(DATASETS_FOLDER.length + 1).replace(/\.csv$/, '');
    const dataset = Object.hasOwn(declared, name) ? declared[name] : null;
    const key = dataset?.key ?? null;
    const before = rowsOfFile(asText(contents), key);
    const after = new Set(written.has(path) ? rowsOfFile(asText(written.get(path)), key).map((row) => row.key) : []);
    const yes = new Set(Object.hasOwn(granted, name) ? granted[name] : []);
    const removed = before.filter((row) => !after.has(row.key));
    const gone = removed.filter((row) => !yes.has(row.key));
    if (removed.length === 0) continue;
    lost.push({ name, label: dataset?.label ?? name, file: path, count: gone.length, total: before.length, rows: gone.map((row) => row.shown), keys: gone.map((row) => row.key), granted: removed.filter((row) => yes.has(row.key)).map((row) => row.key) });
  }
  return lost;
}

// `present`: the paths of the posts' files the content folder holds now. `result`: the intake's.
// `confirmed`: the code an operator gives, which holds only for exactly that deletion, the posts and
// the rows together. `datasets`: the datasets' content files the content folder holds now, each
// { path, contents }; `declared`: the site description's datasets, by name. `granted`: what a person
// has said yes to removing in another way, such as an Admin's yes to a data source's run held back,
// which this build then writes, { posts, dated, rows } (src/granted.js): what it names neither counts
// nor enters the code, a post of `dated` only where it goes since its date has not come.
//
// Returns { stop, count, total, paths, datasets, code, reason, granted }, its reason in British
// English, as the command line writes it: what would go, the posts by path, not counting a post
// whose file moves, by the ledger, and the rows of each dataset that would lose any, { name, label,
// file, count, total, rows }, by its file; and `granted`, what of `granted` this build removes, in
// its shape. An unusually large share is more than half of the posts the site shows, or of the rows
// a dataset's content file holds, when that is more than one.
export function deletion(present, result, { confirmed = null, datasets = [], declared = {}, granted = NOTHING_GRANTED } = {}) {
  const stays = new Set([...result.files.map((file) => file.path), ...result.keep]);
  const moved = new Set();
  const keyOf = new Map();
  for (const [key, post] of Object.entries(result.ledger.posts)) {
    for (const path of post.paths ?? []) keyOf.set(path, key);
    if (post.path === null) continue;
    for (const path of post.paths) if (path !== post.path) moved.add(path);
  }
  const removed = present.filter((path) => !stays.has(path) && !moved.has(path)).sort();
  const waiting = new Set((result.posts ?? []).filter(({ state, versionOf }) => state === 'waiting' && versionOf === undefined).map(({ file }) => keyOfPath(file)));
  const grantedPosts = new Set([...(granted.posts ?? []), ...(granted.dated ?? []).filter((key) => waiting.has(key))]);
  const paths = removed.filter((path) => !grantedPosts.has(keyOf.get(path)));
  const lost = rowsLost(datasets, result, declared, granted.rows ?? {});
  const rows = lost.flatMap(({ file, keys }) => keys.map((key) => `${file}#${key}`)).sort();
  const code = createHash('sha256').update([...paths, ...rows].join('\n')).digest('hex').slice(0, 8);
  const stop = (large(paths.length, present.length) || lost.some((dataset) => large(dataset.count, dataset.total))) && confirmed !== code;
  const shown = lost.filter(({ count }) => count > 0);
  const report = { count: paths.length, total: present.length, paths, datasets: shown.map(({ keys, granted: _, ...dataset }) => dataset), code };
  const keys = removed.map((path) => keyOf.get(path)).filter((key) => key !== undefined);
  const used = grantedWithin(granted, {
    posts: keys,
    dated: keys.filter((key) => waiting.has(key)),
    rows: Object.fromEntries(lost.map((dataset) => [dataset.name, dataset.granted])),
  });
  return { stop, ...report, reason: stop ? stopReason(report).reason : null, granted: used };
}
