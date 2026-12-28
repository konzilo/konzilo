// The intake's datasets (ADR 0027): each dataset the site description declares, read from its
// source file, `datasets/<name>.csv`, checked row by row and written into the content folder in the
// exact form (format/datasets.js), or refused whole, naming the dataset, the row, the column and
// the line, while the content file last published stays. A declared dataset with no source file has
// no rows, and a source file of a dataset the site does not declare, or one whose name is no
// dataset's name, is warned of and not published.
// Datasets stand apart from the posts: none of them changes what another, or a post, publishes.
//
// A row of a dataset editors write has a post's states (ADR 0076): only a row on the site's way
// reaches the content file, as a post does by its own status and moment. A published row is on it,
// from its moment where it has one ahead; a scheduled row from its moment, which brings a build as a
// scheduled post's does; and a draft row never, but in a live preview that shows the dataset's
// source file, from its moment, or from now where it has none, as a draft post is shown (ADR 0032).
// A scheduled row whose moment had passed when the site first read it is published at once and says
// so, and one the ledger saw waiting for its moment, or one the content file holds already, says
// nothing (ADR 0069). The ledger remembers a row only while it waits. A dataset a data source
// writes has no states: every row of it is published at the next build.
//
// A Reviewer reads the site and changes nothing in it (ADR 0008): a dataset whose source file a
// Reviewer was the last to change, which is not back at what was last accepted, is refused whole and
// keeps its last file, as a post a Reviewer changed does. So is a dataset a data source writes that
// anyone but its source's account changed, and one editors write that a source's account changed
// (source-accounts.js); and one a source writes whose last change Forgejo has not yet said who made
// keeps its last file while it waits (unconfirmed.js).

import { datasetFile, datasetNameOf, DATASETS_FOLDER, datasetText, MOST_DATASET_BYTES, rowKey, rowsOfFile, rowShown, ROW_DATE, ROW_STATUS, sourceRows } from '../format/datasets.js';
import { isAhead } from '../format/moment.js';
import { DRAFT, SCHEDULED } from '../format/post-status.js';
import { heldChange, heldReason, sourceDatasetProblem } from './source-accounts.js';
import { asText, sha256 } from './source.js';
import { named, say } from './words.js';

// The most bytes a dataset's source file is read at: well above what the largest dataset takes there, with
// each row's state after it and each value quoted.
const MOST_SOURCE_BYTES = 3 * MOST_DATASET_BYTES;

// What becomes of the datasets of `site`, a checked description, from the source files `files`, at
// the moment `now`, a Date: { files, keep, refusals, warnings, next, ledger, datasets }, `files` the
// content files written, each { path, contents }; `keep` the paths of the refused datasets' content
// files, which stay as they were; `next` the earliest moment a row waits for, or null; `ledger` what
// the ledger remembers of each dataset after this build, by its name, as ledger.js writes it; and
// `datasets`, what became of each declared dataset, { file, name, label, state, waiting }, `state`
// `live` or `refused`, and `waiting` the moments its rows wait for, each { at, rows }, the number of
// rows that go out then, earliest first. The ledger's entry of a published dataset is { source,
// published, changed, awaited }: `source` the SHA-256 of the source file last accepted, which a
// Reviewer's change is held to, left out where there is none; `published` that of its content file;
// `changed` the moment its rows last changed, `now` where the content file differs from the one last
// published, and as it was where it is the same, so that a template is told when its rows last
// changed (dataset() of astro/datasets.js); and `awaited`, as rowsAt() gives it, left out where it
// is empty. A refused dataset keeps the entry it had, and one the site no longer declares leaves the
// ledger. `ledger`: the ledger before it, normalised. `changes`: who last changed what, as intake()
// takes it. `preview`: the paths of the source files a live preview shows, as intake() takes it.
// `datasetFiles`: the datasets' content files the content folder holds now, each { path, contents },
// as intake() takes them. `broken`, each dataset's file whose reading broke, { file, error }, which is
// refused alone.
export function readDatasets(files, site, { now = new Date(), ledger = { datasets: {} }, changes = {}, preview = [], datasetFiles = [] } = {}) {
  const result = { files: [], keep: [], refusals: [], warnings: [], next: null, ledger: {}, datasets: [], broken: [] };
  const sources = new Map(files.map((file) => [file.path, file]).filter(([path]) => datasetNameOf(path) !== null));
  const shown = new Set(preview);
  const contentFiles = new Map(datasetFiles.map((file) => [file.path, asText(file.contents)]));
  const before = ledger.datasets ?? {};
  const nowText = now.toISOString().replace(/\.\d{3}Z$/, 'Z');
  for (const dataset of Object.values(site.datasets)) {
    const path = datasetFile(dataset.name);
    const source = sources.get(path);
    const hash = source ? sha256(source.contents) : null;
    const previous = before[dataset.name];
    const about = { dataset: { name: dataset.name, label: dataset.label }, file: path };
    const refuse = (problems) => {
      result.keep.push(path);
      if (previous) result.ledger[dataset.name] = previous;
      result.datasets.push({ file: path, name: dataset.name, label: dataset.label, state: 'refused', waiting: [] });
      for (const { reason, line, row, column, pusher, unconfirmed, from } of problems) result.refusals.push(named({ ...about, row, column: columnNamed(column), line, reason, pusher, unconfirmed, from }));
    };
    const change = changes?.[path];
    const held = hash === (previous?.source ?? null) ? null : heldChange(change) ? { reason: heldReason(change, path) } : sourceDatasetProblem(dataset, change, path, site);
    if (held) {
      refuse([held]);
      continue;
    }
    const bytes = source ? source.size ?? Buffer.byteLength(source.contents) : 0;
    if (bytes > MOST_SOURCE_BYTES) {
      refuse([{ reason: say('refusal.dataset-bytes', { bytes: { number: bytes }, most: { number: MOST_DATASET_BYTES } }) }]);
      continue;
    }
    let read;
    try {
      read = sourceRows(source ? asText(source.contents) : '', dataset, site.languages);
    } catch (error) {
      result.broken.push({ file: path, error });
      refuse([{ reason: say('refusal.source-broke') }]);
      continue;
    }
    if (read.problems) {
      refuse(read.problems.map((problem) => ({ ...problem, reason: say(problem.reason.name, problem.reason.values) })));
      continue;
    }
    // A file saved straight from a spreadsheet has no column `_status`, so each of its rows is a
    // draft and none goes out: say so, since an editor would otherwise see nothing happen.
    if (dataset.source === null && read.rows.length > 0 && !read.header.includes(ROW_STATUS)) result.warnings.push(named({ ...about, reason: say('warning.dataset-no-status') }));
    const onSite = new Set(contentFiles.has(path) ? rowsOfFile(contentFiles.get(path), dataset.key).map((row) => row.key) : []);
    const reckoned = rowsAt(read.rows, dataset, { now, previous, preview: shown.has(path), onSite });
    const contents = datasetText(dataset, site.languages, reckoned.out);
    result.files.push({ path, contents });
    for (const row of reckoned.passed) {
      result.warnings.push(named({ ...about, row: rowShown(row, dataset), column: { name: ROW_DATE }, reason: say('warning.row-scheduled-passed', { moment: { moment: row.state.date } }) }));
    }
    const published = sha256(contents);
    const changed = previous?.published === published && typeof previous.changed === 'string' ? previous.changed : nowText;
    result.ledger[dataset.name] = { ...(hash === null ? {} : { source: hash }), published, changed, ...(reckoned.awaited.length > 0 ? { awaited: reckoned.awaited } : {}) };
    const moments = [...new Set(reckoned.waiting.map((row) => row.waits))].sort();
    result.datasets.push({ file: path, name: dataset.name, label: dataset.label, state: 'live', waiting: moments.map((at) => ({ at, rows: reckoned.waiting.filter((row) => row.waits === at).length })) });
    if (moments.length > 0 && (result.next === null || moments[0] < result.next)) result.next = moments[0];
  }
  for (const path of [...sources.keys()].sort()) {
    const name = datasetNameOf(path);
    if (!Object.hasOwn(site.datasets, name)) result.warnings.push(named({ file: path, reason: say('warning.dataset-undeclared', { dataset: name }) }));
  }
  for (const path of files.map((file) => file.path).filter((one) => datasetNameOf(one) === null && csvInFolder(one)).sort()) {
    result.warnings.push(named({ file: path, reason: say('warning.dataset-file-name', { dataset: path.slice(DATASETS_FOLDER.length + 1, -'.csv'.length) }) }));
  }
  return result;
}

// Whether `path` is a CSV file in the datasets' folder itself, as every dataset's file is.
const csvInFolder = (path) => path.startsWith(`${DATASETS_FOLDER}/`) && path.endsWith('.csv') && !path.slice(DATASETS_FOLDER.length + 1).includes('/');

// A column as a refusal names it: a declared one by its name and label, a row's state's by its name.
const columnNamed = (column) => (column ? { name: column.name, ...(column.label === undefined ? {} : { label: column.label }) } : undefined);

// The rows of a dataset on the site's way at `now`, by their states: { out, waiting, passed,
// awaited }, `out` the rows the content file holds; `waiting` the rows that wait for a moment ahead,
// each with it as `waits`; `passed` the scheduled rows out whose moment had passed when the site
// first read them, which neither the ledger saw waiting for it nor the content file holds already;
// and `awaited` what the ledger remembers, each scheduled row waiting for its moment, { row, at },
// `row` the values of its key as its cells write them, until the build at its moment publishes it.
// `previous`: the dataset's entry in the ledger before, or undefined. `preview`: whether a live
// preview shows its source file. `onSite`: the keys of the rows its content file holds now, as rowKey()
// gives them. A row without a state, a dataset a data source writes, is out.
function rowsAt(rows, dataset, { now, previous, preview, onSite }) {
  const remembered = new Map((previous?.awaited ?? []).map(({ row, at }) => [JSON.stringify(row), at]));
  const reckoned = { out: [], waiting: [], passed: [], awaited: [] };
  for (const row of rows) {
    if (!row.state) {
      reckoned.out.push(row);
      continue;
    }
    const { status, date } = row.state;
    if (status === DRAFT && !preview) continue;
    const ahead = isAhead(date, now);
    const key = rowKey(dataset, row.values);
    if (status === SCHEDULED && ahead) reckoned.awaited.push({ row: JSON.parse(key), at: date });
    if (ahead) {
      reckoned.waiting.push({ ...row, waits: date });
      continue;
    }
    reckoned.out.push(row);
    if (status === SCHEDULED && remembered.get(key) !== date && !onSite.has(key)) reckoned.passed.push(row);
  }
  return reckoned;
}
