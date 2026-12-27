// The design of a site in its source repository (ADR 0100): `design/`, the design's file and the files
// it names, beside the site's settings. An import saves a design there whole, in one commit, in the
// place of the one before it; an export gives it back; and the one before is brought back from the
// history by a save of its own.
//
// The logo, the logo for dark ground and the icon are the site's content. An import puts them into the
// site's settings as images of the media library, `design/` holds no copy of them, and an export takes
// those that stand in the settings.
//
// The site takes a change to its design, and to its settings, from an Admin alone (ADR 0008), so what
// somebody else has pushed is no design of the site's: not the one that stands, not the one an export
// gives, and not the one before. Whom each file is from is told by the rule the intake goes by
// (whose.js), over the commits made since the last build, which says how the source stood before them.
// Who pushed a save its message cannot say, so that is asked of whoever can read Forgejo's feed. A
// design the site has once taken stays one, though who saved it is an Admin no more.
//
// Every save is made against the source as it stands: each file is held to the version that was read,
// and where another save came first, everything is read and worked out again. So of two imports at the
// same moment one is whole after the other, and an Admin's save of the settings meanwhile is kept.

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { Readable } from 'node:stream';

import { fileHistory } from '../file-history.js';
import { filesAt } from '../forgejo.js';
import { saveAgain } from '../forgejo-saves.js';
import { MEDIA_FOLDER, mediaOriginal, uploadedName } from '../format/masters.js';
import { kindOf } from '../format/originals.js';
import { MIGRATOR } from '../migrations/migrator.js';
import { DESIGN_FILE, DESIGN_FOLDER, DESIGN_PATH, designText, filesNamed, inOrder, keptDesign, SAVED_PATH, savedMark, SITE_IMAGES, storedFiles, versionOf } from './files.js';
import { MOST_BYTES } from './read.js';
import { readerApart } from './read-apart.js';
import { Refused, refuse } from './refused.js';
import { savedCommit } from './saved-commit.js';
import { broughtForward, runningRelease } from './steps.js';
import { DEFAULT_DESIGN } from './whole.js';
import { designSaves, inDesign, savedWhole, SETTINGS_PATH, settingsSave } from './whose.js';
import { zipFiles } from './zip.js';

const BRANCH = 'main';
const DEFAULT_FOLDER = new URL('./default/', import.meta.url);
// How many commits are asked for at a time, and how many of them are read at once.
const COMMITS = 50;
const AT_ONCE = 8;
// How often a save looks whether it is held still, and for how long at most, in ms: a backup holds the
// saves for a few seconds, and an update for as long as it moves the site's data.
const LOOKS = 500;
const HELD_AT_MOST = 120_000;
const wait = (ms) => new Promise((go) => setTimeout(go, ms));

// The setting each of a design's images is, in the order the settings have them.
const SETTINGS = Object.freeze({ logo: 'logo', 'logo-dark': 'logoDark', icon: 'icon' });
const IDENTITY = ['title', ...Object.values(SETTINGS)];

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const encodedPath = (path) => path.split('/').map(encodeURIComponent).join('/');
const textOf = (value) => `${JSON.stringify(value, null, 2)}\n`;

// ---------- What a save says of itself ----------

// A name or a file's name from outside, on one line: a file's without its folders.
const line = (given) => String(given).replace(/\p{C}/gu, '').trim().slice(0, 120);
const fileName = (given) => line(given.split(/[/\\]/).at(-1));

const IMPORTED = 'Import the design';
const BROUGHT_BACK = 'Bring back the design';
const STANDARD = 'Bring back Konzilo\'s default design';

// The save's message, from which said() reads which design it saved. `by`: who asked for it, where the
// account that saves is not theirs.
function message(what, { file, by }, verb) {
  const head = what === STANDARD || !file || fileName(file) === '' ? what : `${what} ${fileName(file)}`;
  return by && line(by) !== '' ? `${head}\n\n${verb} by ${line(by)}` : head;
}
function said(text) {
  const [head, ...rest] = String(text ?? '').split('\n');
  const file = [IMPORTED, BROUGHT_BACK].find((what) => head.startsWith(`${what} `));
  return {
    file: file === undefined ? null : head.slice(file.length + 1),
    by: /^(?:Imported|Brought back) by (.+)$/m.exec(rest.join('\n'))?.[1] ?? null,
  };
}

// ---------- The site's images ----------

// What an import makes of the site's images, `{ [asset]: src | null }`, `null` for none, each only
// where the design has a say. The logo and the one for dark ground are one mark in two forms, so a
// design that has either has a say about both. A design with neither leaves the site its logo, and one
// with no icon its icon: they are the site's, and nobody asked to lose them.
async function imagesOf(design, files) {
  const assets = design.assets ?? {};
  const marks = assets.logo !== undefined || assets['logo-dark'] !== undefined;
  const wanted = SITE_IMAGES.filter((name) => (name === 'icon' ? assets.icon !== undefined : marks));
  const originals = new Map();
  const images = {};
  for (const name of wanted) {
    if (assets[name] === undefined) {
      images[name] = null;
      continue;
    }
    const bytes = files.get(assets[name]);
    const path = `${MEDIA_FOLDER}/${await uploadedName(`${name}.${kindOf(bytes)}`, bytes)}`;
    originals.set(path, bytes);
    images[name] = `/${path}`;
  }
  return { images, originals };
}

// The images an import changes together: the logo and the one for dark ground.
const MARKS = ['logo', 'logo-dark'];

const srcOf = (settings, name) => settings?.[SETTINGS[name]]?.src ?? null;

// The settings with their images as `images` has them, each one's other keys, its alt text among them,
// as they stand, or as `before`, other settings, has them where none stands.
function withImages(settings, images, before = {}) {
  const next = { ...settings };
  for (const [name, src] of Object.entries(images)) {
    const setting = SETTINGS[name];
    if (src === null) delete next[setting];
    else next[setting] = { ...(settings[setting] ?? before[setting]), src };
  }
  const first = IDENTITY.filter((name) => next[name] !== undefined);
  return Object.fromEntries([...first, ...Object.keys(next).filter((name) => !IDENTITY.includes(name))].map((name) => [name, next[name]]));
}

// The body of a save of `files` with the message `about`, as Forgejo takes several files, written a
// piece at a time: in one text, the files of a large design would take several times their size.
const PIECE = 96 * 1024; // Whole threes of bytes, which base64 writes without padding.
async function* savedAs(files, about) {
  yield `{"branch":${JSON.stringify(BRANCH)},"message":${JSON.stringify(about)},"files":[`;
  for (const [index, { bytes, ...file }] of files.entries()) {
    yield (index === 0 ? '' : ',') + JSON.stringify(file).slice(0, -1);
    if (bytes !== undefined) {
      yield ',"content":"';
      for (let at = 0; at < bytes.length; at += PIECE) yield bytes.toString('base64', at, at + PIECE);
      yield '"';
    }
    yield '}';
  }
  yield ']}';
}

// ---------- The store ----------

/**
 * The design of the site whose source repository Forgejo keeps.
 *
 * @param {object} options
 * @param {string} options.forgejo Where Forgejo answers.
 * @param {string} options.repository The source repository, `<site>/source`.
 * @param {string} options.token The credential the saves are made by: they are its account's.
 * @param {object} options.known Which saves the site takes, as Forgejo and the last build have it:
 *   `pushersOf(saves)`, who pushed each of the commits `{ sha, date }`, `{ [sha]: login | null }`, null
 *   where nobody is known to have; `admins()`, the accounts whose change the site takes as an Admin's;
 *   and `built()`, what the last build said, `{ taken, settings, history }`, or null before a first:
 *   `taken`, the mark of each save of a design the site has taken, the one it is drawn in last
 *   (savedMark()), `settings`, the SHA-256 of the settings it last took, and `history`, as knownHistory()
 *   of whose.js gives it.
 * @param {{ smallestWidth: number | null, displayWidth: number | null } | null} [options.images] The
 *   widths the site's description asks of an image.
 * @param {() => boolean} [options.paused] Whether nothing may be saved just now, since an Admin's
 *   purge waits or runs, which a save would start again (ADR 0078).
 * @param {() => boolean} [options.held] Whether a backup or an update holds the saves just now, which
 *   a save waits for, two minutes at most (ADR 0099).
 * @param {string} [options.runs] The release that runs, as a design names it.
 * @param {typeof fetch} [options.get] What reaches Forgejo.
 * @param {(ms: number) => Promise<void>} [options.pause] A wait before a save is made again.
 */
export function designStore({ forgejo, repository, token, known, images: widths = null, paused = () => false, held = () => false, runs = runningRelease(), get = fetch, pause = wait }) {
  const asked = (path, init = {}) => get(`${forgejo}/api/v1/repos/${repository}${path}`, { ...init, headers: { ...init.headers, authorization: `token ${token}` } });
  const { readDesign, checkedDesign } = readerApart();
  const reading = { runs, images: widths };

  // Forgejo's answer, or null where it has nothing there; else throws.
  const found = async (path) => {
    const answer = await asked(path);
    if (answer.ok) return answer;
    await answer.arrayBuffer().catch(() => {});
    if (answer.status === 404) return null;
    throw new Error(`Forgejo answered ${answer.status} to ${path.split('?')[0]}`);
  };
  const there = async (path) => (await found(path)) ?? Promise.reject(new Error(`Forgejo answered 404 to ${path.split('?')[0]}`));
  const bytesAt = async (path, ref, as = 'raw') => {
    const answer = await found(`/${as}/${encodedPath(path)}?ref=${encodeURIComponent(ref)}`);
    return answer === null ? null : Buffer.from(await answer.arrayBuffer());
  };

  // The source at a commit, as far as a design is concerned: each file's version in `design/`, and the
  // settings.
  const standing = async (ref) => {
    const { tree = [] } = await (await there(`/git/trees/${encodeURIComponent(ref)}`)).json();
    const at = (path, type) => tree.find((one) => one.path === path && one.type === type)?.sha ?? null;
    const folder = at(DESIGN_FOLDER, 'tree');
    const held = folder === null ? [] : await filesAt(there, folder);
    const versions = new Map(held.map(({ path, version }) => [`${DESIGN_FOLDER}/${path}`, version]));
    const size = held.find(({ path }) => path === DESIGN_FILE)?.size ?? 0;
    const version = at(SETTINGS_PATH, 'blob');
    const settings = version === null ? { version, text: null } : { version, text: (await bytesAt(SETTINGS_PATH, ref)).toString('utf8') };
    return { ref, versions, size, settings };
  };
  const latest = async () => {
    const head = (await (await there(`/branches/${BRANCH}`)).json())?.commit?.id;
    if (typeof head !== 'string') throw new Error('Forgejo named no latest commit of the source');
    return standing(head);
  };

  // The settings there are, none being empty ones; refused where they are no JSON.
  const settingsIn = ({ settings }) => {
    if (settings.text === null) return {};
    try {
      const read = JSON.parse(settings.text);
      if (isObject(read)) return read;
    } catch { /* Refused below. */ }
    return refuse('refusal.design-settings');
  };

  // The design a commit holds, `{ file, files }`, or null where it holds none.
  const designAt = async ({ ref, versions }) => {
    if (!versions.has(DESIGN_PATH)) return null;
    const files = new Map();
    for (const path of versions.keys()) files.set(path.slice(DESIGN_FOLDER.length + 1), await bytesAt(path, ref));
    const file = files.get(DESIGN_FILE);
    files.delete(DESIGN_FILE);
    return { file, files };
  };

  // The mark of the design a commit left, saved by `by`, or null where it holds none that could be taken.
  const markOf = async ({ ref, versions, size }, by) => {
    if (size > MOST_BYTES) return null;
    const beside = new Map([...versions].map(([path, version]) => [path.slice(DESIGN_FOLDER.length + 1), version]));
    return savedMark(by, versions.has(DESIGN_PATH) ? (await bytesAt(DESIGN_PATH, ref)).toString('utf8') : null, beside);
  };
  const settingsTaken = async (ref) => {
    const accepted = known.built()?.settings ?? null;
    const bytes = accepted === null ? null : await bytesAt(SETTINGS_PATH, ref);
    return bytes !== null && createHash('sha256').update(bytes).digest('hex') === accepted;
  };

  // The commits the source at `head` stands on, each `{ sha, parents, date, message }`: those made since
  // `since`, or every one for null. null where `since` is not among what it stands on, as after a purge.
  const commitsTo = async (head, since) => {
    const listed = [];
    for (let page = 1; head !== since; page += 1) {
      const answer = await asked(`/commits?sha=${encodeURIComponent(head)}${since === null ? '' : `&not=${encodeURIComponent(since)}`}&limit=${COMMITS}&page=${page}&stat=false&verification=false&files=false`);
      if (!answer.ok) {
        await answer.arrayBuffer().catch(() => {});
        if (since !== null) return null;
        throw new Error(`Forgejo answered ${answer.status} to the source's commits`);
      }
      const shown = await answer.json();
      listed.push(...shown.map(saidBy));
      if (shown.length < COMMITS) break;
    }
    return since === null || head === since || listed.some(({ parents }) => parents.includes(since)) ? listed : null;
  };
  const saidBy = ({ sha, created, commit, parents }) => ({ sha, parents: (parents ?? []).map((parent) => parent.sha), date: created ?? commit?.committer?.date ?? null, message: commit?.message });

  // The design's and the settings' history up to the commit `head`, as whose.js reads it, from what the last
  // build said on, `before`, or the whole of it where the build said nothing of what `head` stands on.
  const historyTo = async (head) => {
    const said = known.built()?.history ?? null;
    const since = said === null ? null : await commitsTo(head, said.at);
    const before = since === null ? null : said;
    const listed = since ?? await commitsTo(head, null);
    const shas = new Set(listed.map(({ sha }) => sha));
    // What the listed ones stand on. The build's commit stands on every other of them.
    const older = [...new Set(listed.flatMap(({ parents }) => parents))].filter((sha) => !shas.has(sha) && sha !== before?.at);
    const all = [...listed, ...(before === null ? [] : [{ sha: before.at, parents: older }]), ...older.map((sha) => ({ sha, parents: [] }))];

    // The version of each file of the design's folder, and of the settings, at each commit, and how large
    // the design's own is.
    const sizes = new Map();
    const folders = new Map();
    const held = new Map();
    const at = new Map();
    for (let from = 0; from < all.length; from += AT_ONCE) {
      await Promise.all(all.slice(from, from + AT_ONCE).map(async ({ sha }) => {
        const { tree = [] } = await (await there(`/git/trees/${encodeURIComponent(sha)}`)).json();
        const id = (path, type) => tree.find((one) => one.path === path && one.type === type)?.sha ?? null;
        const folder = id(DESIGN_FOLDER, 'tree');
        if (!folders.has(folder)) folders.set(folder, folder === null ? [] : filesAt(there, folder));
        const files = await folders.get(folder);
        const settings = id(SETTINGS_PATH, 'blob');
        // One map for all the commits that hold the same, since a long history has many of them.
        const both = `${folder} ${settings}`;
        if (!held.has(both)) held.set(both, new Map([...files.map(({ path, version }) => [`${DESIGN_FOLDER}/${path}`, version]), ...(settings === null ? [] : [[SETTINGS_PATH, settings]])]));
        at.set(sha, held.get(both));
        sizes.set(sha, files.find(({ path }) => path === DESIGN_FILE)?.size ?? 0);
      }));
    }
    const versionsAt = (sha) => at.get(sha) ?? new Map();
    const differing = ([one, other]) => {
      const [here, now] = [versionsAt(one), versionsAt(other)];
      return new Set([...new Set([...here.keys(), ...now.keys()])].filter((path) => here.get(path) !== now.get(path)));
    };
    const history = fileHistory(all.map((commit) => ({ ...commit, changed: shas.has(commit.sha) && commit.parents.length < 2 ? differing([commit.parents[0] ?? null, commit.sha]) : [] })), head, (pairs) => pairs.map(differing));

    // Who pushed each commit that changed any of them.
    const changing = history.commits.filter(({ sha, changed }) => shas.has(sha) && [...changed].length > 0);
    const pushers = changing.length === 0 ? {} : await known.pushersOf(changing.map(({ sha, date }) => ({ sha, date })));
    const admins = new Set(await known.admins());
    const by = (sha) => pushers[sha] ?? null;
    const admin = (login) => login !== null && admins.has(login);
    const marks = new Map();
    for (const { sha, changed } of changing) {
      if (admin(by(sha)) && new Set(changed).has(SAVED_PATH)) marks.set(sha, (await bytesAt(SAVED_PATH, sha))?.toString('utf8') ?? null);
    }
    const every = new Set([...at.values()].flatMap((versions) => [...versions.keys()]));
    const whole = savedWhole(history, { counts: (sha) => admin(by(sha)), markAt: (sha) => marks.get(sha) ?? null, files: [DESIGN_PATH, ...every].filter(inDesign) });
    return {
      history,
      before,
      options: {
        from: head,
        by,
        admin,
        reading: { passes: (sha) => by(sha) === MIGRATOR, covers: (commit) => (commit.sha === before?.at ? [DESIGN_PATH, ...every, SETTINGS_PATH] : whole(commit)) },
      },
      versionsAt,
      sizeAt: (sha) => sizes.get(sha) ?? 0,
    };
  };
  // Read once for each commit, which never changes, while the last build is the same.
  let read = { head: null };
  const historyAt = (head) => {
    const built = known.built();
    if (read.head !== head || read.at !== (built?.history?.at ?? null)) read = { head, at: built?.history?.at ?? null, history: historyTo(head) };
    return read.history;
  };

  // The saves of a design that the site takes, up to the commit `head`, newest first, `most` at most, and
  // whether the source as `head` left it holds the newest: `{ saves, stands }`. Each save is `{ commit, ref,
  // parent, at, login, file, by }`, `ref` the commit to read it at.
  const designsOf = async (head, most) => {
    const { history, before, options, versionsAt, sizeAt } = await historyAt(head);
    const takes = (path) => before.files.includes(path) || (path !== DESIGN_PATH && !versionsAt(before.at).has(path));
    const { stands, saves } = await designSaves(history, {
      ...options,
      most,
      versionsAt: async (sha) => new Map([...versionsAt(sha)].filter(([path]) => inDesign(path))),
      textAt: async (sha) => (sizeAt(sha) > MOST_BYTES ? '' : (await bytesAt(DESIGN_PATH, sha)).toString('utf8')),
      taken: known.built()?.taken ?? [],
      known: before === null ? null : { ...before.design, at: before.at, takes },
    });
    const told = await Promise.all(saves.map(async ({ commit, ref }) => {
      const { parents, date, message: about } = saidBy(await (await there(`/git/commits/${encodeURIComponent(commit)}?stat=false&verification=false&files=false`)).json());
      return { commit, ref, parent: parents[0] ?? null, at: date, ...said(about) };
    }));
    const pushers = told.length === 0 ? {} : await known.pushersOf(told.map(({ commit, at }) => ({ sha: commit, date: at })));
    return { stands, saves: told.map((save) => ({ ...save, login: pushers[save.commit] ?? null })) };
  };

  // The newest commit that holds the settings as the site takes them, null for none, and whether `head`
  // holds them so.
  const settingsOf = async (head) => {
    const { history, before, options } = await historyAt(head);
    return settingsSave(history, { ...options, takenAt: settingsTaken, known: before === null ? null : { ...before.settings, at: before.at } });
  };

  // The site's settings as `source` holds them, refused where they are not the site's: its images are
  // changed by saving them whole, which would make an Admin's of whatever another had pushed.
  const ownSettings = async (source) => {
    if (!(await settingsOf(source.ref)).stands) refuse('refusal.design-settings-held');
    return settingsIn(source);
  };

  // One commit of `wanted`, each file's new bytes by its path, null for one to remove, against the
  // versions that were read, `versions`, a file there as it is wanted left alone, and of `marks`, files
  // that are no change by themselves, which come only with one, or where the save is `even` so. Gives
  // `{ commit }`, null where there was nothing to save, or the status of an answer that may be
  // another save's coming first.
  const save = async (wanted, versions, about, { marks = new Map(), even = false } = {}) => {
    const files = [];
    const add = ([path, bytes]) => {
      const sha = versions.get(path) ?? null;
      if (bytes === null) {
        if (sha !== null) files.push({ operation: 'delete', path, sha });
      } else if (sha === null) files.push({ operation: 'create', path, bytes });
      else if (sha !== versionOf(bytes)) files.push({ operation: 'update', path, sha, bytes });
    };
    for (const one of wanted) add(one);
    if (files.length === 0 && !even) return { commit: null };
    for (const one of marks) add(one);
    const answer = await asked('/contents', { method: 'POST', headers: { 'content-type': 'application/json' }, body: Readable.from(savedAs(files, about), { objectMode: false }), duplex: 'half' });
    if (answer.ok) return { commit: await savedCommit(answer) };
    const said = await answer.json().catch(() => null);
    // Another push that moved the branch while Forgejo made this one, which it answers with 403, as it
    // does an account that may not save.
    const cameFirst = answer.status === 403 && String(said?.message).startsWith('PushRejected ');
    return { status: cameFirst ? 409 : answer.status };
  };

  // Whether the commit holds each of `files` as it is here.
  const holdsAll = async (commit, files) => {
    const { versions } = await standing(commit);
    return [...files].every(([path, bytes]) => versions.get(path) === versionOf(bytes));
  };

  // Saves what `plan(source)` makes of the source as it stands, `{ files, images, originals, about,
  // before, even }`, and makes it again where another save came first. Each is marked in the folder as a
  // design of its own. Gives `{ commit, images }`, the images it changed in the settings.
  const saved = async (plan) => {
    for (let tried = 1; ; tried += 1) {
      for (let waited = 0; held(); waited += LOOKS) {
        if (waited >= HELD_AT_MOST) refuse('refusal.design-held');
        await pause(LOOKS);
      }
      if (paused()) refuse('refusal.design-purge');
      const source = await latest();
      const { files, images, originals = new Map(), about, before, even } = await plan(source);
      const old = [...source.versions.keys()].filter((path) => path !== SAVED_PATH);
      const wanted = new Map([...old.map((path) => [path, null]), ...files]);
      // A site that goes back to Konzilo's default design has no folder for one, unless another took the
      // folder away, which only a save of the mark makes an Admin's doing.
      const marks = new Map([[SAVED_PATH, files.size === 0 && old.length > 0 ? null : Buffer.from(textOf({ on: source.ref }))]]);
      const versions = new Map(source.versions);
      const changed = Object.keys(images).length === 0 ? [] : Object.keys(images).filter((name) => images[name] !== srcOf(settingsIn(source), name));
      if (changed.length > 0) {
        const settings = settingsIn(source);
        wanted.set(SETTINGS_PATH, Buffer.from(textOf(withImages(settings, Object.fromEntries(changed.map((name) => [name, images[name]])), before))));
        if (source.settings.version !== null) versions.set(SETTINGS_PATH, source.settings.version);
        for (const [path, bytes] of originals) {
          // An original's name holds its hash, so one that is there is the same.
          if (await found(`/contents/${encodedPath(path)}?ref=${encodeURIComponent(source.ref)}`) === null) wanted.set(path, bytes);
        }
      }
      const { commit, status } = await save(wanted, versions, about, { marks, even });
      if (status === undefined && (commit === null || await holdsAll(commit, files))) return { commit, images: changed };
      // A file gone since it was read is another save that came first, as a version out of date is, and so is
      // one that was as the design has it and is no more, though Forgejo then takes the save beside it.
      if (!await saveAgain([undefined, 404].includes(status) ? 409 : status, tried, pause)) {
        throw new Error(status === undefined ? 'Somebody else changed the design at each save of it' : `Forgejo answered ${status} to the save of the design`);
      }
    }
  };

  // The original of each image of `sources`, addresses in the settings, that the source at `to` has no
  // more, as the commit `from` holds it: `originals`, as a save's plan has them, and in `gone` the
  // addresses of those that commit has not either.
  const broughtFor = async (sources, { from, to }) => {
    const originals = new Map();
    const gone = new Set();
    for (const src of sources) {
      const path = mediaOriginal(src);
      if (path === null || await found(`/contents/${encodedPath(path)}?ref=${encodeURIComponent(to)}`) !== null) continue;
      const bytes = await bytesAt(path, from, 'media');
      if (bytes === null || kindOf(bytes) === 'pointer') gone.add(src);
      else originals.set(path, bytes);
    }
    return { gone, originals };
  };

  const answered = async (work) => {
    try {
      return await work();
    } catch (error) {
      if (error instanceof Refused) return { refusals: error.refusals };
      throw error;
    }
  };

  // Which design a save of designsOf() is, as standingDesign() says it.
  const named = ({ file, by, at, commit }) => ({ file, by, at, commit });
  const STANDARD_DESIGN = Object.freeze({ standard: true });

  return {
    /**
     * Takes a design in, in the place of the one that stands.
     * @param {Buffer} bytes A zip of a design's file and its files, or the design's file alone, gone once
     *   this is called.
     * @param {{ by?: string, file?: string }} [about] Who asked for it, where the credential is not
     *   theirs, and the name of the file it came in, both for the save's message.
     * @returns {Promise<{ saved: { commit: string | null, images: string[] } } | { refusals: { name: string, values: object }[] }>}
     *   `commit` is null where the site had the design already; `images` are those the settings now
     *   hold another of, or none: `logo`, `logo-dark` and `icon`. Refused, nothing is saved.
     */
    importDesign: (bytes, { by, file } = {}) => answered(async () => {
      const read = await readDesign(bytes, reading);
      if (read.refusals) return { refusals: read.refusals };
      const files = storedFiles(read.design, read.files);
      const { images, originals } = await imagesOf(read.design, read.files);
      const about = message(file ? IMPORTED : 'Import a design', { file, by }, 'Imported');
      return {
        saved: await saved(async (source) => {
          if (Object.keys(images).length > 0) await ownSettings(source);
          // The same design as another has pushed is the site's once an Admin has saved it.
          const { stands } = await designsOf(source.ref, 1);
          return { files, images, originals, about, even: !stands };
        }),
      };
    }),

    /**
     * The design that stands, or Konzilo's default design where the site has none, as a zip of the
     * design's file, the files it names, and the logos and the icon the settings hold.
     * @returns {Promise<{ file: string, bytes: Buffer } | { refusals: { name: string, values: object }[] }>}
     *   The zip, and a name for it.
     */
    exportDesign: () => answered(async () => {
      const source = await latest();
      const { saves: [last] } = await designsOf(source.ref, 1);
      const designed = last === undefined ? null : await standing(last.ref);
      const stored = designed === null ? null : await designAt(designed);
      const own = stored === null ? keptDesign(DEFAULT_DESIGN) : JSON.parse(stored.file.toString('utf8'));
      const files = new Map(filesNamed(own).map((path) => [path, stored === null ? readFileSync(new URL(path, DEFAULT_FOLDER)) : stored.files.get(path)]));
      const { commit: settled } = await settingsOf(source.ref);
      const kept = settled === null ? null : await standing(settled);
      const settings = kept === null ? {} : settingsIn(kept);
      const images = {};
      const originals = new Map();
      for (const name of SITE_IMAGES.filter((one) => srcOf(settings, one) !== null)) {
        const path = mediaOriginal(srcOf(settings, name));
        const bytes = path === null ? null : await bytesAt(path, source.ref, 'media') ?? await bytesAt(path, kept.ref, 'media');
        if (bytes === null) refuse('refusal.image-gone', { name: (path ?? String(srcOf(settings, name))).slice(MEDIA_FOLDER.length + 1) });
        const kind = kindOf(bytes);
        if (kind === 'pointer') refuse('refusal.image-pointer');
        const ending = kind === 'jpeg' ? 'jpg' : kind;
        let called = `${name}.${ending}`;
        for (let more = 2; files.has(called); more += 1) called = `${name}-${more}.${ending}`;
        images[name] = called;
        originals.set(called, bytes);
      }
      const assets = { ...images, ...own.assets };
      const design = inOrder({ ...broughtForward(own, { runs }), assets: Object.keys(assets).length === 0 ? undefined : assets });
      const content = [[DESIGN_FILE, designText(design)], ...originals, ...files].map(([name, held]) => ({ name, content: held }));
      return { file: `${repository.split('/')[0]}-design.zip`, bytes: zipFiles(content) };
    }),

    /**
     * Which design stands, and which would come back.
     * @returns {Promise<{ now: object, before: object | null, inUse: boolean }>} Each design is
     *   `{ standard: true }` for Konzilo's default design, or `{ file, by, at, commit }`: the name of the
     *   file it came in, or null, who asked for it, where the save says so, or null, when it was saved,
     *   and the commit, whose account the record of pushes knows. `now` has both where the default design
     *   was brought back, with no name of a file. `before` is null where the site has had no other.
     *   `inUse`: whether the last build drew the site in the one that stands.
     */
    standingDesign: async () => {
      const { ref: head } = await latest();
      const { saves: [now, before] } = await designsOf(head, 2);
      const last = known.built()?.taken?.at(-1);
      if (now === undefined) return { now: STANDARD_DESIGN, before: null, inUse: last === undefined };
      const [held, had] = [await standing(now.ref), before === undefined ? null : await standing(before.ref)];
      return {
        now: held.versions.has(DESIGN_PATH) ? named(now) : { ...STANDARD_DESIGN, ...named(now) },
        before: had?.versions.has(DESIGN_PATH) ? named(before) : STANDARD_DESIGN,
        inUse: last !== undefined && last === await markOf(held, now.login),
      };
    },

    /**
     * Brings back the design before the one that stands, by a save of its own, so that asking again
     * brings back the one that stood. Each image goes back too, unless another than the one that came
     * with the design has been chosen since. One whose file has been deleted since comes back with its
     * file, out of the history; where the history has lost it too, as after a purge, the site keeps the
     * image it has, and both its logos where either is lost.
     * @param {{ by?: string, from?: string }} [about] Who asked for it, as importDesign() has it, and
     *   the commit of the design that stood as they were asked, so that no other is replaced.
     * @returns {Promise<{ saved: object } | { refusals: { name: string, values: object }[] }>}
     *   `saved` is as importDesign() gives it, with the design that came back as standingDesign() says it,
     *   `left`, the images the site keeps because the ones from before are gone, and `kept`, the logo it
     *   keeps beside another that is, so that the two match.
     */
    previousDesign: ({ by, from } = {}) => answered(async () => {
      let leaving = from;
      let back;
      let left;
      let kept;
      const done = await saved(async (source) => {
        const { saves: [now, before] } = await designsOf(source.ref, 2);
        if (now === undefined) refuse('refusal.design-first');
        leaving ??= now.commit;
        if (now.commit !== leaving) refuse('refusal.design-moved');
        const design = before === undefined ? null : await designAt(await standing(before.ref));
        back = design === null ? STANDARD_DESIGN : { file: before.file };
        // The settings as the design that stands came to them, and as it left them.
        const [then, came] = [now.parent === null ? null : await standing(now.parent), await standing(now.commit)];
        let files = new Map();
        if (design !== null) {
          const read = await checkedDesign(design.file, design.files, reading);
          if (read.refusals) throw new Refused(read.refusals);
          files = storedFiles(read.design, read.files);
        }
        const [put, had] = [came, then].map((one) => (one === null ? {} : settingsIn(one)));
        const changed = SITE_IMAGES.filter((name) => srcOf(put, name) !== srcOf(had, name));
        const settings = changed.length === 0 ? {} : await ownSettings(source);
        const moved = changed.filter((name) => srcOf(settings, name) === srcOf(put, name));
        const { gone, originals } = await broughtFor(moved.map((name) => srcOf(had, name)), { from: now.parent, to: source.ref });
        left = moved.filter((name) => gone.has(srcOf(had, name)));
        kept = left.some((name) => MARKS.includes(name)) ? moved.filter((name) => MARKS.includes(name) && !left.includes(name)) : [];
        return {
          files,
          images: Object.fromEntries(moved.filter((name) => ![...left, ...kept].includes(name)).map((name) => [name, srcOf(had, name)])),
          originals,
          before: had,
          // The design before may be the one that stands but for an image that somebody has chosen since.
          even: true,
          about: message(design === null ? STANDARD : back.file === null ? 'Bring back the design before' : BROUGHT_BACK, { file: back.file, by }, 'Brought back'),
        };
      });
      return { saved: { ...done, left, kept, ...back } };
    }),
  };
}
