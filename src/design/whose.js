// Whom a site's design and its settings are from (ADR 0100), in the source repository's history
// (src/file-history.js). The intake, which takes a design into the site, and the store, which says which
// design the site has and which it had before, both go by what is here.
//
// - A file is from the commit that last changed it, a merge among them.
// - An import leaves a file as it is where the file is the same as the design's, whoever put it there, and
//   Git then names no commit of the import's for it. So a save of a design marks the folder, `saved.json`,
//   with the commit it was made on, `on`, whose folder it read. An Admin's save that changed the mark
//   counts for every file of the folder, but only where nothing in the folder was changed between that
//   commit and the save: what somebody pushed meanwhile no Admin has read.
// - A design is the site's where each file it has is from an Admin, or the site has taken it. It is from
//   the newest of the commits its files are from.

import { DESIGN_FOLDER, DESIGN_PATH, filesNamed, SAVED_PATH, savedMark } from './files.js';

export const SETTINGS_PATH = 'settings.json';

/** Whether a file of the source is one of the design's folder. */
export const inDesign = (path) => path.startsWith(`${DESIGN_FOLDER}/`);

const NONE = Object.freeze([]);
const some = (paths, about) => {
  for (const path of paths) if (about(path)) return true;
  return false;
};
// Whether a file of which `about(path)` is true is otherwise in the commit than in one it stands on.
const touches = ({ changed, apart = [] }, about) => [changed, ...apart].some((paths) => some(paths, about));

// The commit a save's mark says it was made on, by the mark's text, or null where it says none.
function savedOn(text) {
  try {
    const { on } = JSON.parse(text);
    return typeof on === 'string' ? on : null;
  } catch {
    return null;
  }
}

/**
 * The files each commit counts for though it left them as they were, as fileHistory()'s from() takes it.
 * @param {object} history
 * @param {object} options
 * @param {(sha: string) => boolean} options.counts Whether the commit is an Admin's.
 * @param {(sha: string) => string | null} options.markAt The text of the folder's mark at a commit,
 *   or null.
 * @param {Iterable<string>} options.files Every file the folder has ever had.
 */
export function savedWhole(history, { counts, markAt, files }) {
  const all = [...files];
  const whole = new Map();
  return ({ sha, parents, changed }) => {
    if (parents.length !== 1 || !some(changed, (path) => path === SAVED_PATH) || !counts(sha)) return NONE;
    if (!whole.has(sha)) whole.set(sha, history.quietBetween(savedOn(markAt(sha)), parents[0], inDesign));
    return whole.get(sha) ? all : NONE;
  };
}

// The files of a design by its own file's text, its own first; that alone where the text is no design's.
function filesOf(text) {
  try {
    return [DESIGN_PATH, ...(text === null ? [] : filesNamed(JSON.parse(text)).map((path) => `${DESIGN_FOLDER}/${path}`))];
  } catch {
    return [DESIGN_PATH];
  }
}

// The commits `from` stands on, itself first.
function* backFrom(history, from) {
  const reached = new Set([from]);
  for (const commit of history.commits) {
    if (!reached.delete(commit.sha)) continue;
    yield commit;
    for (const parent of commit.parents) reached.add(parent);
  }
}

/**
 * The newest saves that made a design the site's, and whether the design is one as `from` left it.
 * @param {object} history
 * @param {object} options
 * @param {string} options.from The commit to begin at.
 * @param {number} options.most How many saves are asked for.
 * @param {(sha: string) => string | null} options.by Who pushed a commit.
 * @param {(login: string | null) => boolean} options.admin
 * @param {object} options.reading What fileHistory()'s from() is told: `passes` and `covers`.
 * @param {(sha: string) => Promise<Map<string, string>>} options.versionsAt The version of each file of the
 *   folder at a commit.
 * @param {(sha: string) => Promise<string>} options.textAt The design's own file there, empty for one too
 *   large to be a design's.
 * @param {string[]} options.taken The mark of each design the site has taken.
 * @param {{ at: string, stands: boolean, saves: object[], takes: (path: string) => boolean } | null} [options.known]
 *   What is known of the source as the commit `at` left it, before which nothing is looked at: what this
 *   gives for it, and whether the site takes a file as it is there.
 * @returns {Promise<{ stands: boolean, saves: { commit: string, ref: string }[] }>} `commit` the save the design is
 *   from, and `ref` the newest commit that holds it, as a migration step wrote it.
 */
export async function designSaves(history, { from, most, by, admin, reading, versionsAt, textAt, taken, known = null }) {
  const saves = [];
  let stands = null;
  const before = () => {
    stands ??= known.stands;
    for (const save of known.saves) if (saves.length < most && !saves.some(({ commit }) => commit === save.commit)) saves.push(save);
    return { stands, saves };
  };
  for (const commit of backFrom(history, from)) {
    if (commit.sha === known?.at) return before();
    if (!touches(commit, inDesign)) continue;
    const versions = await versionsAt(commit.sha);
    const text = versions.has(DESIGN_PATH) ? await textAt(commit.sha) : null;
    const origins = history.from(commit.sha, filesOf(text), reading);
    const all = [...new Set([...origins.values()].flat())].sort((a, b) => history.age(a) - history.age(b));
    // The folder has never held a design, or holds the one it held at `known.at`.
    if (all.length === 0) continue;
    if (all[0] === known?.at) return before();
    const from = all.find((sha) => admin(by(sha))) ?? all[0];
    const theirs = [...origins].every(([path, shas]) => shas.every((sha) => (sha === known?.at ? known.takes(path) : admin(by(sha)))));
    const beside = () => new Map([...versions].map(([path, version]) => [path.slice(DESIGN_FOLDER.length + 1), version]));
    const counts = theirs || (by(from) !== null && taken.includes(savedMark(by(from), text, beside())));
    stands ??= counts;
    if (counts && !saves.some((save) => save.commit === from)) saves.push({ commit: from, ref: commit.sha });
    if (saves.length === most) break;
  }
  return { stands: stands ?? true, saves };
}

/**
 * The newest commit that holds the settings as the site takes them, an Admin's or taken already, null
 * where it has had none, and whether they are so as `from` left them.
 * @param {object} history
 * @param {object} options As designSaves() has them, with `takenAt(sha)`, whether the site has taken the
 *   settings the commit holds.
 * @param {{ at: string, stands: boolean, commit: string | null } | null} [options.known]
 * @returns {Promise<{ stands: boolean, commit: string | null }>}
 */
export async function settingsSave(history, { from, by, admin, reading, takenAt, known = null }) {
  let stands = null;
  for (const commit of backFrom(history, from)) {
    if (commit.sha === known?.at) return { stands: stands ?? known.stands, commit: known.commit };
    if (!touches(commit, (path) => path === SETTINGS_PATH)) continue;
    const shas = history.from(commit.sha, [SETTINGS_PATH], reading).get(SETTINGS_PATH);
    if (shas.every((sha) => (sha === known?.at ? known.stands : admin(by(sha)))) || await takenAt(commit.sha)) return { stands: stands ?? true, commit: commit.sha };
    stands ??= false;
  }
  return { stands: stands ?? true, commit: null };
}

// The newest commit with no change to the design or the settings, its own or one it stands on, of which
// `waits(sha)` is true; null where there is none.
function settledAt(history, waits) {
  const open = new Set();
  let newest = null;
  for (const commit of history.commits.toReversed()) {
    if (commit.parents.some((parent) => open.has(parent)) || (waits(commit.sha) && touches(commit, (path) => inDesign(path) || path === SETTINGS_PATH))) open.add(commit.sha);
    else newest = commit.sha;
  }
  return newest;
}

/**
 * What a build says of the design's and the settings' history, so that the store need not look at what is
 * older: as the source stood before the first change nobody is known to have pushed yet.
 * @param {object} history
 * @param {object} options As designSaves() and settingsSave() have them, with `waits(sha)`, whether the host may still
 *   name who pushed a commit, and `accepts(sha, path)`, whether a file of the folder is there as the site last
 *   took it, whoever changed it.
 * @returns {Promise<object | null>} `{ at, design, settings, files }`: the commit, what the two give for it, and the
 *   files of the folder that the site takes as they are there, the design's own though it is not there.
 */
export async function knownHistory(history, { waits, accepts, ...options }) {
  const at = settledAt(history, waits);
  if (at === null) return null;
  const { by, admin, reading, versionsAt } = options;
  const origins = history.from(at, new Set([DESIGN_PATH, ...(await versionsAt(at)).keys()]), reading);
  const files = [...origins].filter(([path, shas]) => shas.every((sha) => admin(by(sha))) || accepts(at, path)).map(([path]) => path);
  return { at, design: await designSaves(history, { ...options, from: at, most: 2 }), settings: await settingsSave(history, { ...options, from: at }), files };
}

/**
 * The account a design is from, by whom each of its files is from: that of the newest of the Admins'
 * changes, or null where none is one, as where the design is as the site last took it.
 * @param {({ by: string | null, admin: boolean, age?: number } | undefined)[]} changes
 * @returns {string | null}
 */
export function savedBy(changes) {
  const [newest] = changes.filter((change) => change?.admin === true && typeof change.by === 'string').sort((a, b) => (a.age ?? 0) - (b.age ?? 0));
  return newest?.by ?? null;
}
