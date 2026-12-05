// The intake's datasets (ADR 0027): each dataset the site description declares, read from its
// source file, `datasets/<name>.csv`, checked row by row and written into the content folder in the
// exact form (format/datasets.js), or refused whole, naming the dataset, the row, the column and
// the line, while the content file last published stays. A declared dataset with no source file has
// no rows, and a source file of a dataset the site does not declare is warned of and not published.
// Datasets stand apart from the posts: none of them changes what another, or a post, publishes.

import { datasetFile, datasetNameOf, writtenDataset } from '../format/datasets.js';
import { sha256 } from './source.js';
import { named, say } from './words.js';

const asText = (contents) => (typeof contents === 'string' ? contents : Buffer.from(contents).toString('utf8'));

// What becomes of the datasets of `site`, a checked description, from the source files `files`:
// { files, keep, refusals, warnings }, `files` the content files written, each { path, contents },
// and `keep` the paths of the refused datasets' content files, which stay as they were.
export function readDatasets(files, site) {
  const result = { files: [], keep: [], refusals: [], warnings: [] };
  const sources = new Map(files.map((file) => [file.path, file]).filter(([path]) => datasetNameOf(path) !== null));
  for (const dataset of Object.values(site.datasets)) {
    const path = datasetFile(dataset.name);
    const source = sources.get(path);
    const read = writtenDataset(source ? asText(source.contents) : '', dataset, site.languages);
    if (read.contents !== undefined) {
      result.files.push({ path, contents: read.contents });
      continue;
    }
    result.keep.push(path);
    for (const { reason, line, row, column } of read.problems) {
      result.refusals.push(named({ dataset: { name: dataset.name, label: dataset.label }, file: path, row, column: column ? { name: column.name, label: column.label } : undefined, line, reason: say(reason.name, reason.values) }));
    }
  }
  for (const path of [...sources.keys()].sort()) {
    const name = datasetNameOf(path);
    if (!Object.hasOwn(site.datasets, name)) result.warnings.push(named({ file: path, reason: say('warning.dataset-undeclared', { dataset: name }) }));
  }
  return result;
}

// The ledger's datasets: each declared dataset by its name, { hash, changed }, the SHA-256 of its
// content file and the moment its rows last changed, `now` where the file written differs from the
// one last published, and as it was where it is the same or the dataset is refused, so that a
// template is told when its rows last changed (dataset() of astro/datasets.js). A dataset the site
// no longer declares leaves it. `previous`: the ledger's datasets before, or undefined.
export function datasetsLedger(previous = {}, datasets, now) {
  const entries = {};
  const kept = new Set(datasets.keep);
  for (const path of [...kept].sort()) {
    const name = datasetNameOf(path);
    if (previous[name]) entries[name] = previous[name];
  }
  for (const { path, contents } of datasets.files) {
    const name = datasetNameOf(path);
    const hash = sha256(contents);
    entries[name] = previous[name]?.hash === hash ? previous[name] : { hash, changed: now };
  }
  return Object.fromEntries(Object.entries(entries).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
}
