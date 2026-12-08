// A form left open across a change of the site's code, whose file the migration steps' save changed
// since it opened (ADR 0091): where every save of its files since then is the steps' own, and the
// file before them held what the form opened, no one else's save is overwritten, since the steps'
// save changed only the shape. So the save is not refused as older than the latest (ADR 0073): what
// the form saves is brought forward by the steps (forward.js) and saved over the steps' save. Where
// anyone else saved too, the refusal stands.

import { MIGRATOR } from '../../migrations/migrator.js';

// A value with its objects' keys in order, so that two alike give one text.
const ordered = (value) => {
  if (Array.isArray(value)) return value.map(ordered);
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(Object.keys(value).sort().map((key) => [key, ordered(value[key])]));
};
const same = (a, b) => JSON.stringify(ordered(JSON.parse(JSON.stringify(a ?? null)))) === JSON.stringify(ordered(JSON.parse(JSON.stringify(b ?? null))));

// `draft`: Sveltia's draft of the form, { collectionName, fileName, originalEntry }, the entry as
// the form opened it. `current`: the entry as the source holds it now. `revisions(path)`: the
// newest revisions of the file at `path`, newest first, each { commit, account }, as the service
// lists them. `readAt(path, commit)`: the file's text at `commit`, as the source holds it. `parse({
// text, path, collectionName, fileName })`: its values, as the form reads a file. Gives the commits
// each changed file was opened at, where every save of each since is the migrator's and the file
// before them held what the form opened; else null.
export async function savedByStepsAlone({ draft, current, revisions, readAt, parse }) {
  const opened = draft?.originalEntry?.locales ?? {};
  const now = current?.locales ?? {};
  const commits = [];
  for (const [locale, was] of Object.entries(opened)) {
    const is = now[locale];
    if (!is) return null;
    if (same(was.content, is.content)) continue;
    const path = is.path ?? was.path;
    const listed = await revisions(path);
    const before = listed.findIndex(({ account }) => account?.login !== MIGRATOR);
    if (before < 1) return null;
    const { commit } = listed[before];
    const values = await parse({ text: await readAt(path, commit), path, collectionName: draft.collectionName, fileName: draft.fileName });
    if (!same(values, was.content)) return null;
    commits.push(commit);
  }
  return commits.length === 0 ? null : commits;
}
