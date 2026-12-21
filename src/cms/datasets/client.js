// What the *Datasets* page reads and saves (ADR 0077): a dataset's source file, read through
// Forgejo's API with what Sveltia signed in with, into its rows and the version it is at; and each
// change saved by one commit of the file in the exact form, made with the same credential, so that
// Forgejo records the editor's push, which the History and the build's role check go by (ADR
// 0008). A save is made only over the version the page read: where the branch holds another, it is
// refused, naming the account that pushed it and when, as a form's save older than the latest is
// (ADR 0073). A save Forgejo turned away because another commit came first, or answered with a
// server error, is tried again, at most three times more, after the check is made anew; one that
// went in all the same is done. It holds no React.

import { saveAgain } from '../../forgejo-saves.js';
import { datasetFile, pastLimitOf, sourceRows, sourceText } from '../../format/datasets.js';
import { base64 } from '../base64.js';
import { momentValue } from '../refusals.js';
import { contentsPath, decodedContent, rawPath } from '../source.js';
import { pastMost } from './rows.js';

// A request to Forgejo's API, below the repository, with what `credential()` gives.
const forgejoOf = ({ api, repository, credential, ask }) => async (path, init = {}) => {
  const signedIn = credential();
  if (!signedIn) throw new Error('nobody is signed in');
  return ask(`${api}/repos/${repository}${path}`, { ...init, headers: { ...init.headers, authorization: signedIn }, cache: 'no-store' });
};

// The dataset's source file on `branch`: { sha, text() }, or null where there is none; `text()` the
// whole of it, asked for on its own where it is larger than Forgejo gives with the rest, which then
// gives its size and an empty content. Throws where Forgejo answers otherwise.
async function fileOf(forgejo, path, branch) {
  const answered = async (address) => {
    const answer = await forgejo(address);
    if (!answer.ok && answer.status !== 404) throw Object.assign(new Error(`Forgejo answered ${answer.status} for ${path}`), { status: answer.status });
    return answer;
  };
  const answer = await answered(contentsPath(path, branch));
  if (answer.status === 404) return null;
  const { sha, content, size } = await answer.json();
  return {
    sha,
    text: async () => {
      if (content || !(size > 0)) return decodedContent(content);
      const whole = await answered(rawPath(path, branch));
      if (!whole.ok) throw Object.assign(new Error(`Forgejo answered ${whole.status} for the whole of ${path}`), { status: whole.status });
      return whole.text();
    },
  };
}

/**
 * The source file of `dataset`, on a site in `languages`, as the branch holds it now: { sha, rows,
 * problems, past }, `sha` the version it is at, null where there is no file, which holds no rows;
 * `rows` as the intake reads them, each with its state, none where the file has `problems`, each {
 * reason, line, row, column } as the intake names it; and `past`, only where they are more than a
 * dataset holds, the intake's refusal of it, by its name and values. `api`, `repository`, `branch`:
 * the source, as sourceOf() names it. `credential()`: what Sveltia signed in with. Throws where
 * Forgejo cannot be asked or nobody is signed in.
 */
export async function readDatasetFile({ api, repository, branch, credential, get = (...args) => globalThis.fetch(...args), dataset, languages }) {
  const file = await fileOf(forgejoOf({ api, repository, credential, ask: get }), datasetFile(dataset.name), branch);
  if (file === null) return { sha: null, rows: [], problems: [] };
  const read = sourceRows(await file.text(), dataset, languages, { anySize: true });
  const past = read.rows ? pastLimitOf(read.rows, dataset, languages) : null;
  return {
    sha: file.sha,
    rows: read.rows ?? [],
    problems: read.problems ?? [],
    ...(past === null ? {} : { past: { name: `refusal.dataset-${past.limit}`, values: { [past.limit]: { number: past.size }, most: { number: past.most } } } }),
  };
}

// The refusal of a save after another, by the account that pushed it and its moment, as the
// history has them: `latest`, { account, moment }, or null.
function refusalOf(latest) {
  if (latest?.account?.name && latest.moment) return { name: 'datasets.refusedLater', values: { account: latest.account.name, moment: momentValue(latest.moment) } };
  if (latest?.moment) return { name: 'datasets.refusedLaterAt', values: { moment: momentValue(latest.moment) } };
  return { name: 'datasets.refusedLaterUnnamed', values: {} };
}

/**
 * Saves `rows` as the source file of `dataset`, in the exact form, by one commit with `message`,
 * over the version `sha` the page read, null for no file. `latestSave(path)`: the account and moment
 * of the file's latest save, as its history has them, or null, which a refusal names. `forward(path,
 * text)`: the file's text in the shape of the code in use, { text }, or { refusal } where it cannot
 * be brought there (ADR 0091). Gives { saved: true }; { past }, why the rows are more than a dataset
 * holds, by its name and values, and nothing is then asked or written; or { refusal }, the same way,
 * where the branch holds another version, or the text cannot be brought forward. Throws where
 * Forgejo cannot be asked or answers otherwise.
 */
export async function saveDataset({ api, repository, branch, credential, ask = (...args) => globalThis.fetch(...args), pause = (ms) => new Promise((go) => setTimeout(go, ms)), dataset, languages, sha, rows, message, latestSave, forward = async (_, given) => ({ text: given }) }) {
  const past = pastMost(rows, dataset, languages);
  if (past !== null) return { past };
  const forgejo = forgejoOf({ api, repository, credential, ask });
  const path = datasetFile(dataset.name);
  const brought = await forward(path, sourceText(dataset, languages, rows));
  if (brought.refusal) return { refusal: brought.refusal };
  const { text } = brought;
  for (let tried = 1; ; tried += 1) {
    const file = await fileOf(forgejo, path, branch);
    if ((file?.sha ?? null) !== sha) {
      if (tried > 1 && file !== null && await file.text() === text) return { saved: true };
      return { refusal: refusalOf(await latestSave(path)) };
    }
    const answer = await forgejo('/contents', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        branch,
        message,
        files: [{ operation: sha === null ? 'create' : 'update', path, content: base64(new TextEncoder().encode(text)), ...(sha === null ? {} : { sha }) }],
      }),
    });
    if (answer.ok) return { saved: true };
    if (!await saveAgain(answer.status, tried, pause)) throw Object.assign(new Error(`Forgejo answered ${answer.status} to the save of ${path}`), { status: answer.status });
  }
}
