// The design of a site in its source repository (ADR 0100): `design/`, the design's file and the files
// it names, beside the site's settings. An import saves a design there whole, in one commit, in the
// place of the one before it; an export gives it back; and the one before is brought back from the
// history by a save of its own.
//
// The logo, the logo for dark ground and the icon are the site's content. An import puts them into the
// site's settings as images of the media library, `design/` holds no copy of them, and an export takes
// those that stand in the settings.
//
// Every save is made against the source as it stands: each file is held to the version that was read,
// and where another save came first, everything is read and worked out again. So of two imports at the
// same moment one is whole after the other, and an Admin's save of the settings meanwhile is kept.

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { Readable } from 'node:stream';

import { filesAt } from '../forgejo.js';
import { saveAgain } from '../forgejo-saves.js';
import { MEDIA_FOLDER, mediaOriginal, uploadedName } from '../format/masters.js';
import { kindOf } from '../format/originals.js';
import { MIGRATOR } from '../migrations/migrator.js';
import { checkedDesign, DESIGN_FILE, filesNamed, readDesign, SITE_IMAGES } from './read.js';
import { savedCommit } from './saved-commit.js';
import { broughtForward, DESIGN_STEPS, runningRelease } from './steps.js';
import { DEFAULT_DESIGN } from './whole.js';
import { zipFiles } from './zip.js';

/** The folder of the source repository that holds the site's design. */
export const DESIGN_FOLDER = 'design';
/** The design's file there. */
export const DESIGN_PATH = `${DESIGN_FOLDER}/${DESIGN_FILE}`;

const BRANCH = 'main';
const SETTINGS_PATH = 'settings.json';
const DEFAULT_FOLDER = new URL('./default/', import.meta.url);
// How many of a file's commits are asked for at a time.
const COMMITS = 20;

// The setting each of a design's images is, in the order the settings have them.
const SETTINGS = Object.freeze({ logo: 'logo', 'logo-dark': 'logoDark', icon: 'icon' });
const IDENTITY = ['title', ...Object.values(SETTINGS)];

const refusal = (name, values = {}) => ({ name, values });
const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const encodedPath = (path) => path.split('/').map(encodeURIComponent).join('/');
const textOf = (value) => `${JSON.stringify(value, null, 2)}\n`;
// The version Git gives a file, by its bytes.
const versionOf = (bytes) => createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex');

class Refused extends Error {
  constructor(refusals) {
    super(refusals.map(({ name }) => name).join(', '));
    this.refusals = refusals;
  }
}
const refuse = (name, values) => {
  throw new Refused([refusal(name, values)]);
};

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

// ---------- A design and the site's images ----------

const PARTS = ['$schema', 'konzilo', 'values', 'settings', 'assets', 'tool'];
// The design's parts in the order Konzilo writes them, without those it lacks.
const inOrder = (design) => Object.fromEntries(PARTS.filter((part) => design[part] !== undefined).map((part) => [part, design[part]]));

// The design as Konzilo keeps it: without the images that are the site's.
function kept(design) {
  const assets = Object.fromEntries(Object.entries(design.assets ?? {}).filter(([name]) => !SITE_IMAGES.includes(name)));
  return inOrder({ ...design, assets: Object.keys(assets).length === 0 ? undefined : assets });
}

// The files of `design/` that hold a design, by their paths in the source: its own and those it names.
function filesOf(design, files) {
  const own = kept(design);
  return new Map([
    [DESIGN_PATH, Buffer.from(textOf(own))],
    ...filesNamed(own).map((path) => [`${DESIGN_FOLDER}/${path}`, files.get(path)]),
  ]);
}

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
 * @param {{ smallestWidth: number | null, displayWidth: number | null } | null} [options.images] The
 *   widths the site's description asks of an image.
 * @param {() => boolean} [options.paused] Whether nothing may be saved just now, since an Admin's
 *   purge waits or runs, which a save would start again (ADR 0078).
 * @param {string} [options.runs] The release that runs, as a design names it.
 * @param {object[]} [options.steps] The steps that bring a design forward, as steps.js has them.
 * @param {typeof fetch} [options.get] What reaches Forgejo.
 * @param {(ms: number) => Promise<void>} [options.pause] A wait before a save is made again.
 */
export function designStore({ forgejo, repository, token, images: widths = null, paused = () => false, runs = runningRelease(), steps = DESIGN_STEPS, get = fetch, pause }) {
  const asked = (path, init = {}) => get(`${forgejo}/api/v1/repos/${repository}${path}`, { ...init, headers: { ...init.headers, authorization: `token ${token}` } });
  const reading = { runs, steps, images: widths };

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
    const version = at(SETTINGS_PATH, 'blob');
    const settings = version === null ? { version, text: null } : { version, text: (await bytesAt(SETTINGS_PATH, ref)).toString('utf8') };
    return { ref, versions, settings };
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

  // The commits that changed the site's design, newest first, `most` at most: each
  // `{ commit, parent, at, file, by }`. One that only wrote it in a newer release's shape changed no
  // design, so the migrator's are left out.
  const changes = async (most) => {
    const list = [];
    for (let page = 1; list.length < most; page += 1) {
      const answer = await found(`/commits?sha=${BRANCH}&path=${encodeURIComponent(DESIGN_PATH)}&limit=${COMMITS}&page=${page}&stat=false&verification=false&files=false`);
      const shown = answer === null ? [] : await answer.json();
      list.push(...shown.filter(({ author, commit }) => (author?.login ?? commit?.author?.name) !== MIGRATOR));
      if (shown.length < COMMITS) break;
    }
    return list.slice(0, most).map(({ sha, created, commit, parents }) => ({ commit: sha, parent: parents?.[0]?.sha ?? null, at: created ?? commit?.author?.date, ...said(commit?.message) }));
  };

  // One commit of `wanted`, each file's new bytes by its path, null for one to remove, against the
  // versions that were read, `versions`, a file there as it is wanted left alone. Gives
  // `{ commit }`, null where there was nothing to save, or the status of an answer that may be
  // another save's coming first.
  const save = async (wanted, versions, about) => {
    const files = [];
    for (const [path, bytes] of wanted) {
      const sha = versions.get(path) ?? null;
      if (bytes === null) {
        if (sha !== null) files.push({ operation: 'delete', path, sha });
      } else if (sha === null) files.push({ operation: 'create', path, bytes });
      else if (sha !== versionOf(bytes)) files.push({ operation: 'update', path, sha, bytes });
    }
    if (files.length === 0) return { commit: null };
    const answer = await asked('/contents', { method: 'POST', headers: { 'content-type': 'application/json' }, body: Readable.from(savedAs(files, about), { objectMode: false }), duplex: 'half' });
    if (answer.ok) return { commit: await savedCommit(answer) };
    await answer.arrayBuffer().catch(() => {});
    return { status: answer.status };
  };

  // Saves what `plan(source)` makes of the source as it stands, `{ files, images, originals, about,
  // before }`, and makes it again where another save came first. Gives `{ commit, images }`, the
  // images it changed in the settings.
  const saved = async (plan) => {
    for (let tried = 1; ; tried += 1) {
      if (paused()) refuse('refusal.design-purge');
      const source = await latest();
      const { files, images, originals = new Map(), about, before } = await plan(source);
      const wanted = new Map([...[...source.versions.keys()].map((path) => [path, null]), ...files]);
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
      const { commit, status } = await save(wanted, versions, about);
      if (status === undefined) return { commit, images: changed };
      // A file gone since it was read is another save that came first, as a version out of date is.
      if (!await saveAgain(status === 404 ? 409 : status, tried, pause)) throw new Error(`Forgejo answered ${status} to the save of the design`);
    }
  };

  const answered = async (work) => {
    try {
      return await work();
    } catch (error) {
      if (error instanceof Refused) return { refusals: error.refusals };
      throw error;
    }
  };

  // Which design a commit of changes() saved, as standingDesign() says it.
  const named = ({ file, by, at, commit }) => ({ file, by, at, commit });
  const STANDARD_DESIGN = Object.freeze({ standard: true });

  return {
    /**
     * Takes a design in, in the place of the one that stands.
     * @param {Buffer} bytes A zip of a design's file and its files, or the design's file alone.
     * @param {{ by?: string, file?: string }} [about] Who asked for it, where the credential is not
     *   theirs, and the name of the file it came in, both for the save's message.
     * @returns {Promise<{ saved: { commit: string | null, images: string[] } } | { refusals: { name: string, values: object }[] }>}
     *   `commit` is null where the site had the design already; `images` are those the settings now
     *   hold another of, or none: `logo`, `logo-dark` and `icon`. Refused, nothing is saved.
     */
    importDesign: (bytes, { by, file } = {}) => answered(async () => {
      const read = await readDesign(bytes, reading);
      // Let go of before the save, which has the files: both together are twice a large design.
      bytes = null;
      if (read.refusals) return { refusals: read.refusals };
      const files = filesOf(read.design, read.files);
      const { images, originals } = await imagesOf(read.design, read.files);
      const about = message(file ? IMPORTED : 'Import a design', { file, by }, 'Imported');
      return { saved: await saved(() => ({ files, images, originals, about })) };
    }),

    /**
     * The design that stands, or Konzilo's default design where the site has none, as a zip of the
     * design's file, the files it names, and the logos and the icon the settings hold.
     * @returns {Promise<{ file: string, bytes: Buffer } | { refusals: { name: string, values: object }[] }>}
     *   The zip, and a name for it.
     */
    exportDesign: () => answered(async () => {
      const source = await latest();
      const stored = await designAt(source);
      const own = stored === null ? kept(DEFAULT_DESIGN) : JSON.parse(stored.file.toString('utf8'));
      const files = new Map(filesNamed(own).map((path) => [path, stored === null ? readFileSync(new URL(path, DEFAULT_FOLDER)) : stored.files.get(path)]));
      const settings = settingsIn(source);
      const images = {};
      const originals = new Map();
      for (const name of SITE_IMAGES.filter((one) => srcOf(settings, one) !== null)) {
        const path = mediaOriginal(srcOf(settings, name));
        const bytes = path === null ? null : await bytesAt(path, source.ref, 'media');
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
      const design = inOrder({ ...broughtForward(own, { runs, steps }), assets: Object.keys(assets).length === 0 ? undefined : assets });
      const content = [[DESIGN_FILE, textOf(design)], ...originals, ...files].map(([name, held]) => ({ name, content: held }));
      return { file: `${repository.split('/')[0]}-design.zip`, bytes: zipFiles(content) };
    }),

    /**
     * Which design stands, and which would come back.
     * @returns {Promise<{ now: object, before: object | null }>} Each `{ standard: true }` for Konzilo's
     *   default design, or `{ file, by, at, commit }`: the name of the file it came in, or null, who
     *   asked for it, where the save says so, or null, when it was saved, and the commit, whose
     *   account the record of pushes knows. `now` has both where the default design was brought back,
     *   with no name of a file. `before` is null where the site has had no other.
     */
    standingDesign: async () => {
      const [now, before] = await changes(2);
      if (now === undefined) return { now: STANDARD_DESIGN, before: null };
      const holds = async (ref) => ref !== null && (await standing(ref)).versions.has(DESIGN_PATH);
      return {
        now: await holds(now.commit) ? named(now) : { ...STANDARD_DESIGN, ...named(now) },
        before: before !== undefined && await holds(now.parent) ? named(before) : STANDARD_DESIGN,
      };
    },

    /**
     * Brings back the design before the one that stands, by a save of its own, so that asking again
     * brings back the one that stood. Each image goes back too, unless another than the one that came
     * with the design has been chosen since.
     * @param {{ by?: string, from?: string }} [about] Who asked for it, as importDesign() has it, and
     *   the commit of the design that stood as they were asked, so that no other is replaced.
     * @returns {Promise<{ saved: object } | { refusals: { name: string, values: object }[] }>}
     *   `saved` is as importDesign() gives it, with the design that came back as standingDesign() says it.
     */
    previousDesign: ({ by, from } = {}) => answered(async () => {
      let leaving = from;
      let back;
      const done = await saved(async (source) => {
        const [now, before] = await changes(2);
        if (now === undefined) refuse('refusal.design-first');
        leaving ??= now.commit;
        if (now.commit !== leaving) refuse('refusal.design-moved');
        const [then, came] = [now.parent === null ? null : await standing(now.parent), await standing(now.commit)];
        const design = then === null ? null : await designAt(then);
        back = design === null ? STANDARD_DESIGN : before === undefined ? { file: null } : { file: before.file };
        let files = new Map();
        if (design !== null) {
          const read = await checkedDesign(design.file, design.files, reading);
          if (read.refusals) throw new Refused(read.refusals);
          files = filesOf(read.design, read.files);
        }
        const [settings, put, had] = [source, came, then].map((one) => (one === null ? {} : settingsIn(one)));
        const moved = SITE_IMAGES.filter((name) => srcOf(put, name) !== srcOf(had, name) && srcOf(settings, name) === srcOf(put, name));
        return {
          files,
          images: Object.fromEntries(moved.map((name) => [name, srcOf(had, name)])),
          before: had,
          about: message(design === null ? STANDARD : back.file === null ? 'Bring back the design before' : BROUGHT_BACK, { file: back.file, by }, 'Brought back'),
        };
      });
      return { saved: { ...done, ...back } };
    }),
  };
}
