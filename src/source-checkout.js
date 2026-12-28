// A checkout of the source repository, as the build and the live preview make it and the intake
// reads its originals from: the Git and Git LFS commands each runs, kept apart from the
// intake's own reading of the source's text (intake/document-originals.js), which runs none.
//
// Whoever may push to the source decides every file in it, and no file there changes what a checkout
// is: not where Git LFS fetches an object from, or which (checkout-git.js), and not what another file
// is read as. The checkout holds each file as Git does, byte by byte, by attributes of the core's own,
// which go before every `.gitattributes`: with no other encoding or line ends, and with what Git LFS
// holds as its pointer, which the intake reads through to the object in the checkout's own store
// (savedFile() of intake/content-folder.js). A file whose name no folder can hold is left out, and so
// is what is no file, a symbolic link or a submodule, and the rest is checked out without them.
//
// A document's original is in Git LFS, and what Git holds of it is its pointer, which says its
// SHA-256 and its size, so that no build reads a document's bytes to learn them; the object
// itself, where the checkout holds it, lies in its own store of LFS objects, and is read only for a
// document a published post names, its first bytes to check that it is a PDF and the whole when the
// content folder's file is written. A folder with no Git repository, as a developer's own may be,
// gives an original as its file there is, a pointer or its bytes.

import { isUtf8 } from 'node:buffer';
import { spawnSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { createWriteStream, existsSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { checkoutGit, clearLocks, SETTINGS } from './checkout-git.js';
import { basicOf } from './forgejo.js';
import { DOCUMENTS_FOLDER } from './format/documents.js';
import { lfsObject, MOST_POINTER, objectIn } from './format/lfs.js';
import { MEDIA_FOLDER } from './format/masters.js';
import { MOST_BYTES } from './format/originals.js';
import { firstBytes, savedFile, walk } from './intake/content-folder.js';
import { say } from './intake/words.js';

const HEAD = 1024;

// An image's original whole, or, of a file larger than one may be, as much as tells that it is, so that a
// file of any size, which anyone with the repository can push, takes no more memory than the largest original.
const originalImage = (file) => (statSync(file).size > MOST_BYTES ? firstBytes(file, MOST_BYTES + 1) : readFileSync(file));

// The images' originals of a checkout, each { path, contents() }, as imagesFrom() takes them.
export const imageOriginalsIn = (checkout) => walk(join(checkout, MEDIA_FOLDER)).map((file) => relative(checkout, file)).map((path) => ({ path, contents: () => originalImage(savedFile(checkout, path)) }));

// Git run in `checkout`, in the C locale, so that what it says is read the same everywhere: {
// status, stdout, stderr }. Throws where Git cannot be run at all. `input`: what it is given to read;
// `env`: more of its environment.
const AS_TOLD = Object.entries(SETTINGS).flatMap(([name, value]) => ['-c', `${name}=${value}`]);
function gitRun(checkout, args, { input, env = {} } = {}) {
  const ran = spawnSync('git', [...AS_TOLD, ...args], { cwd: checkout, input, env: { ...process.env, LC_ALL: 'C', ...env }, maxBuffer: 1024 * 1024 * 256 });
  if (ran.error) throw ran.error;
  return ran;
}

// What Git gives in `checkout`, which throws where it fails.
function gitGives(checkout, args, options) {
  const ran = gitRun(checkout, args, options);
  if (ran.status !== 0) throw new Error(`git ${args.join(' ')} failed in ${checkout}: ${ran.stderr.toString('utf8').trim()}`);
  return ran.stdout;
}
const gitIn = (checkout, ...args) => gitGives(checkout, args);

// Whether `checkout` is the top of a Git repository's working tree: false for a folder in none, or
// below the top of one. Any other failure of Git throws, so that a checkout is never read as a folder
// of files.
function isTopOfGit(checkout) {
  const asked = gitRun(checkout, ['rev-parse', '--show-toplevel']);
  if (asked.status !== 0) {
    if (/not a git repository/i.test(asked.stderr.toString('utf8'))) return false;
    throw new Error(`git rev-parse failed in ${checkout}: ${asked.stderr.toString('utf8').trim()}`);
  }
  return realpathSync(asked.stdout.toString('utf8').trim()) === realpathSync(checkout);
}

// Whether a checkout has a commit yet.
const isBorn = (checkout) => gitRun(checkout, ['rev-parse', '--verify', '--quiet', 'HEAD^{commit}']).status === 0;

// The files a tree of Git's holds, by what `git ls-tree -r -z` says of it, `-l` or not, in bytes or in
// text: each { mode, type, oid, size, path, name }, `size` its bytes where it was asked for, `path` its
// path as text, and `name` the same as Git has it, in bytes, since no name need be text. It is all that
// follows the first tab, so that a tab in it makes no file another.
export function filesOfTree(listed) {
  return Buffer.from(listed).toString('latin1').split('\0').flatMap((line) => {
    const at = line.indexOf('\t');
    if (at === -1) return [];
    const [mode, type, oid, size] = line.slice(0, at).split(/ +/);
    const name = Buffer.from(line.slice(at + 1), 'latin1');
    return [{ mode, type, oid, size: Number(size), path: name.toString('utf8'), name }];
  });
}

// What Git holds of the checkout's originals at its HEAD, { blobs, store }: `blobs`, each original's
// blob, { oid, size }, by its path; `store`, the folder of its LFS objects. Or null for a folder in
// no Git repository, or in one of which it is not the top. Any other failure of Git throws, so that
// a checkout is never read as a folder of files.
function gitOriginals(checkout) {
  if (!isTopOfGit(checkout)) return null;
  const store = join(resolve(checkout, gitIn(checkout, 'rev-parse', '--git-common-dir').toString('utf8').trim()), 'lfs', 'objects');
  // A repository with no commit yet holds no original.
  const listed = isBorn(checkout) ? filesOfTree(gitIn(checkout, 'ls-tree', '-r', '-l', '-z', 'HEAD', '--', `${DOCUMENTS_FOLDER}/`)) : [];
  return { blobs: new Map(listed.filter(({ type }) => type === 'blob').map((file) => [file.path, file])), store };
}

// Whether `store` holds the whole of an LFS object, { oid, size }, and not a part of it, or nothing, as
// where the server lost its power before the disk had it all.
const isHeld = (store, { oid, size }) => statSync(objectIn(store, oid), { throwIfNoEntry: false })?.size === size;

// An original by its LFS pointer, its object looked for in `store`.
function stored(pointer, store) {
  const object = objectIn(store, pointer.oid);
  const held = isHeld(store, pointer);
  return { hash: pointer.oid, size: pointer.size, held, head: () => (held ? firstBytes(object, HEAD) : null), contents: () => (held ? readFileSync(object) : null) };
}

// What an original at `path` below the checkout is: { hash, size, held, head(), contents() },
// `held` whether the checkout holds its object, and `head()` its first bytes and `contents()` the
// whole, each null where it does not; { plain: true } for one that Git holds as its bytes, not in Git
// LFS, which is never read to learn them; or null where there is none. In a checkout, what Git holds
// at its HEAD, whatever the working tree holds, so that a file smudged to its bytes there is never
// read to learn its hash; in a folder in no Git repository, its file there. Each path is read once.
export function documentsIn(checkout) {
  const git = gitOriginals(checkout);
  const fromGit = (path) => {
    const blob = git.blobs.get(path);
    if (!blob) return null;
    const pointer = blob.size > MOST_POINTER ? null : lfsObject(gitIn(checkout, 'cat-file', 'blob', blob.oid));
    return pointer ? stored(pointer, git.store) : { plain: true };
  };
  const fromFolder = (path) => {
    const file = join(checkout, path);
    if (!existsSync(file)) return null;
    const pointer = lfsObject(firstBytes(file, MOST_POINTER + 1));
    if (pointer) return stored(pointer, join(checkout, '.git', 'lfs', 'objects'));
    const bytes = readFileSync(file);
    return { hash: createHash('sha256').update(bytes).digest('hex'), size: bytes.length, held: true, head: () => bytes.subarray(0, HEAD), contents: () => readFileSync(file) };
  };
  const known = new Map();
  return (path) => {
    if (!known.has(path)) known.set(path, git ? fromGit(path) : fromFolder(path));
    return known.get(path);
  };
}

// The most bytes the name of a file or a folder takes on the site's server, and the most a path in the
// source may, well below what a program there can open with the checkout's own folder before it.
const MOST_NAME = 255;
const MOST_PATH = 1000;

// The names Git keeps for itself and lets no checkout hold, one that some computer takes for `.git` too.
const GITS_OWN = /^(?:\.git|git~1)[ .]*(?::|$)/i;

// Why no checkout can hold a file by its name, given as filesOfTree() gives it, or null.
function nameProblem({ path, name }) {
  const parts = path.split('/');
  if (!isUtf8(name) || parts.some((part) => ['', '.', '..'].includes(part)) || path.split(/[/\\]/).some((part) => GITS_OWN.test(part))) return say('refusal.file-name');
  if (parts.some((part) => Buffer.byteLength(part) > MOST_NAME)) return say('refusal.file-name-long', { most: { number: MOST_NAME } });
  return name.length > MOST_PATH ? say('refusal.file-path-long', { most: { number: MOST_PATH } }) : null;
}

// A path as a refusal names it: whole, but for the end of one longer than any the site reads.
const told = (path) => (path.length > MOST_PATH ? `${path.slice(0, MOST_PATH)}…` : path);

// Whether what a tree holds is a file, and no symbolic link or submodule, which nothing reads.
const isFile = ({ type, mode }) => type === 'blob' && mode !== '120000';

// The files by which a repository gives Git and Git LFS settings of their own, which have no effect.
const SETTINGS_OF_GIT = ['.gitmodules', '.lfsconfig'];

// What of the source a checkout at its HEAD holds is nothing a site can be made of, to be told:
// { refusals, warnings }, each { path, reason }: each file left out of the checkout for its name, and
// each by which somebody gives Git settings, which it does without. None in a folder with no Git
// repository.
export function pushedAmiss(checkout) {
  const files = isTopOfGit(checkout) && isBorn(checkout) ? filesOfTree(gitIn(checkout, 'ls-tree', '-r', '-z', 'HEAD')) : [];
  return {
    refusals: files.filter(isFile).map((file) => ({ path: told(file.path), reason: nameProblem(file) })).filter(({ reason }) => reason !== null),
    warnings: files.filter(({ path }) => SETTINGS_OF_GIT.includes(path)).map(({ path }) => ({ path, reason: say('warning.git-settings') })),
  };
}

// The attributes a checkout is made by, which Git reads before any `.gitattributes`.
const ATTRIBUTES = '* -text -filter !eol !ident !working-tree-encoding\n';

// How many LFS objects Forgejo is asked about at once, and how many paths Git LFS is given.
const AT_ONCE = 100;
const inTurns = (list) => Array.from({ length: Math.ceil(list.length / AT_ONCE) }, (_, at) => list.slice(at * AT_ONCE, (at + 1) * AT_ONCE));

// A path as Git LFS takes one it is to fetch, where some characters else stand for any.
const asPattern = (path) => path.replace(/[\\*?[\]]/g, '\\$&');

/**
 * The checkout in `folder` of the source repository at `remote`, made and brought up to date by Git and
 * Git LFS with the credential `access`, { user, token, home }.
 * @param {{ remote: string, folder: string, access: object, options?: string[], command?: Function, get?: typeof fetch }} given
 *   `options`: the fetch's own. `command`: what runs a program, as checkoutGit() takes it.
 * @returns {{ git: Function, refresh: () => Promise<string>, fetchDocuments: (paths: string[]) => Promise<void> }}
 *   `git`, as checkoutGit() gives it.
 */
export function sourceCheckout({ remote, folder, access, options = [], command, get = (...asked) => fetch(...asked) }) {
  const git = checkoutGit({ remote, folder, access, command });
  const store = join(folder, '.git', 'lfs', 'objects');

  const own = join(folder, '.git', 'konzilo-checkout');
  // Whether this program has seen to what makes the folder a checkout, and has checked one out there; and
  // whether it made one anew that has not been right since.
  let isMade = false;
  let isOwn = false;
  let isAnew = false;

  // An index of `files`, each { mode, oid, name }, that says nothing of how they stand on the disk, in a
  // file of its own, which it gives.
  function indexOf(files) {
    const at = join(folder, '.git', 'konzilo-index');
    const env = { GIT_INDEX_FILE: at };
    rmSync(at, { force: true });
    gitGives(folder, ['read-tree', '--empty'], { env });
    gitGives(folder, ['update-index', '--replace', '-z', '--index-info'], { env, input: Buffer.concat(files.flatMap(({ mode, oid, name }) => [Buffer.from(`${mode} ${oid}\t`), name, Buffer.from([0])])) });
    return at;
  }

  // Checks out what was fetched, and gives the files the checkout then holds: all but those left out,
  // while HEAD is the commit fetched all the same.
  //
  // An earlier version of Konzilo may take the checkout over, where an update is undone, by the
  // checkout's own index and the repository's own attributes, and reads a file of Git LFS's where it
  // lies. So the core checks out by an index and attributes in a Git folder of its own, and the
  // checkout's index is left to name every file there is, at each moment while this goes on too, and to
  // say of none how it stands: Git then writes each anew as it checks out by that index, an original
  // from the checkout's own store, and takes away what is no longer there. What such a version has
  // checked out is taken over here by the same means. A program that has just started has every file
  // written anew, since the disk may not have had all of those there as the server lost its power.
  async function checkOut() {
    const kept = filesOfTree(await git.bytes('ls-tree', '-r', '-l', '-z', 'FETCH_HEAD')).filter((file) => isFile(file) && nameProblem(file) === null);
    const index = join(folder, '.git', 'index');
    // Said of an index, what follows a file's mode is its blob.
    const there = existsSync(index) ? filesOfTree(gitIn(folder, 'ls-files', '--stage', '-z')).map(({ mode, type, name }) => ({ mode, oid: type, name })) : [];
    renameSync(indexOf([...there, ...kept]), index);
    const staying = new Set(kept.map(({ name }) => name.toString('latin1')));
    for (const { name } of there) if (!staying.has(name.toString('latin1'))) rmSync(Buffer.concat([Buffer.from(`${folder}/`), name]), { recursive: true, force: true });
    const left = indexOf(kept);
    const tree = gitGives(folder, ['write-tree'], { env: { GIT_INDEX_FILE: left } }).toString('utf8').trim();
    if (!isOwn) rmSync(own, { recursive: true, force: true });
    const env = { GIT_DIR: own, GIT_WORK_TREE: folder, GIT_OBJECT_DIRECTORY: join(folder, '.git', 'objects') };
    gitGives(folder, ['init', '--quiet', '--template='], { env });
    mkdirSync(join(own, 'info'), { recursive: true });
    writeFileSync(join(own, 'info', 'attributes'), ATTRIBUTES);
    gitGives(folder, ['read-tree', '--reset', '-u', tree], { env });
    renameSync(left, index);
    isOwn = true;
    await git('update-ref', 'HEAD', 'FETCH_HEAD');
    return kept;
  }

  // The LFS objects, each { oid, size }, that the files checked out at `paths` are pointers to, of
  // those the checkout's own store does not hold, but for one of a size no object has.
  const lacking = (paths) => paths.flatMap((path) => {
    const file = join(folder, path);
    const object = existsSync(file) ? lfsObject(firstBytes(file, MOST_POINTER + 1)) : null;
    return object === null || object.size === 0 || !Number.isSafeInteger(object.size) || isHeld(store, object) ? [] : [object];
  });

  // Those of `objects` that Forgejo has, asked for a number at a time as they are taken. One that it
  // refuses for good, as an object it does not have or has in another size, no one can fetch. A repository
  // in a folder has no Forgejo to ask.
  async function* thereOf(objects) {
    if (!/^https?:/.test(remote)) return;
    for (const some of inTurns(objects)) {
      const answer = await get(`${remote}/info/lfs/objects/batch`, {
        method: 'POST',
        redirect: 'error',
        headers: { authorization: basicOf(access), accept: 'application/vnd.git-lfs+json', 'content-type': 'application/vnd.git-lfs+json' },
        body: JSON.stringify({ operation: 'download', transfers: ['basic'], objects: some }),
      });
      if (!answer.ok) throw new Error(`Forgejo answered ${answer.status} about LFS objects of the source`);
      yield* ((await answer.json()).objects ?? []).filter(({ error }) => !(error?.code >= 400 && error.code < 500));
    }
  }

  // Takes one LFS object that Forgejo has into the checkout's own store, by its hash. Throws where Forgejo
  // cannot be reached or fails, and takes nothing where it has no such object after all, or what it hands
  // out is not what the hash says, as of a file worn on its disk, since asking again changes neither.
  async function take({ oid }) {
    const answer = await get(`${remote}/info/lfs/objects/${oid}`, { redirect: 'error', headers: { authorization: basicOf(access) } });
    if (!answer.ok) {
      await answer.body?.cancel();
      if (answer.status < 500) return;
      throw new Error(`Forgejo answered ${answer.status} for an LFS object of the source`);
    }
    const beside = join(folder, '.git', 'lfs', 'tmp');
    mkdirSync(beside, { recursive: true });
    const written = join(beside, `${oid}-${randomBytes(6).toString('hex')}`);
    const hash = createHash('sha256');
    try {
      await pipeline(answer.body, async function* (pieces) {
        for await (const piece of pieces) {
          hash.update(piece);
          yield piece;
        }
      }, createWriteStream(written, { flush: true }));
      if (hash.digest('hex') !== oid) return;
      mkdirSync(dirname(objectIn(store, oid)), { recursive: true });
      renameSync(written, objectIn(store, oid));
    } finally {
      rmSync(written, { force: true });
    }
  }

  // Fetches what the files at `paths` are pointers to into the checkout's own store: by Git LFS, by its
  // arguments `which`, and then by itself each that is lacking still and that Forgejo has. Git LFS asks
  // for an object once, by the first pointer to it, whose size may be a false one, and passes over a
  // pointer it does not read as one, which the core does. An object no one can fetch stops nothing: what
  // is made of its file is refused alone, by the intake.
  async function fetchObjects(paths, ...which) {
    // Where it failed for every object, so does the first that is asked for here, saying why.
    await git('lfs', 'fetch', ...which, 'origin').catch(() => {});
    for await (const object of thereOf(lacking(paths))) if (!isHeld(store, object)) await take(object);
  }

  async function bringUpToDate() {
    clearLocks(join(folder, '.git'));
    if (!isMade || !existsSync(join(folder, '.git'))) {
      mkdirSync(access.home, { recursive: true });
      // Its Git LFS for an earlier version alone, which has that put each original where it lies.
      await git.make();
      isMade = true;
    }
    await git('fetch', '--quiet', '--no-tags', ...options, 'origin', 'refs/heads/main');
    const paths = (await checkOut()).filter(({ path, size }) => size <= MOST_POINTER && !path.startsWith(`${DOCUMENTS_FOLDER}/`)).map(({ path }) => path);
    const first = await thereOf(lacking(paths)).next();
    if (!first.done) await fetchObjects(paths, '--include=', `--exclude=${DOCUMENTS_FOLDER}/**`);
    return (await git('rev-parse', 'HEAD')).trim();
  }

  return {
    git,

    // Whether a commit has been checked out there, by this program.
    isThere: () => isOwn && existsSync(join(own, 'index')),

    // Brings the checkout to what stands in the repository's `main`, made where there is none, with the
    // LFS object of each file in the checkout's own store, but for a document's original, and gives its
    // commit. The branch is named whole, and no tag comes with it, since Git reads a tag before a branch
    // of the same name. What a program that was killed left there half done or locked, it sees to first,
    // and a checkout Git cannot read, as after the server lost its power, it makes anew: once, and not
    // again before one has come right, since what is wrong may be another thing than Git's files.
    async refresh() {
      let commit;
      try {
        commit = await bringUpToDate();
      } catch (error) {
        if (isAnew || !await git.isBroken()) throw error;
        isAnew = true;
        isOwn = false;
        rmSync(folder, { recursive: true, force: true });
        commit = await bringUpToDate();
      }
      isAnew = false;
      return commit;
    },

    // Fetches the LFS objects of the documents' originals at `paths` into the checkout's own store, and
    // none other, a path that is no original's among them. Git LFS takes the paths as a list with commas
    // between, so that a path with a comma in it cannot be named, and its post is refused as one whose
    // original could not be fetched.
    async fetchDocuments(paths) {
      const named = paths.filter((path) => !path.includes(',') && lacking([path]).length > 0);
      for (const some of inTurns(named)) await fetchObjects(some, `--include=${some.map(asPattern).join(',')}`, '--exclude=');
    },
  };
}
