// Forgejo's data as an archive holds it (ADR 0006), taken from its volume, `forgejo-data`, by the
// backup's container, its refs, its database and the list of its LFS objects while the saves are
// held, and the rest from them afterwards (ADR 0099), or from a copy of it, step by step, and made
// into a volume again from those parts where the `konzilo` command runs, with Node's SQLite and
// Git.
//
//   forgejo/forgejo.db                        its database, one file written by `VACUUM INTO`, so
//                                             that no free page or log holds what was deleted
//   forgejo/repositories/<owner>/<name>.bundle each repository with every ref, Git's objects and
//                                             refs alone, so that no hook or setting travels
//   forgejo/lfs/<ID>                          each LFS object, by its ID, its SHA-256
//   forgejo/avatars/<name>                    the accounts' pictures
//   forgejo/repo-avatars/<name>               the repositories' pictures
//   forgejo/keys/app.ini                      the keys Forgejo generated in its settings, alone
//   forgejo/keys/jwt/private.pem              the key it signs OAuth's tokens with
//
// A repository with no ref has no bundle, as Git makes none, and is made empty again, as is any
// other the database names. The keys are taken only where asked for, of a whole archive.

import { createHash } from 'node:crypto';
import { copyFile, mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import { giveInstancePassword } from '../forgejo-secrets/instance-password.js';
import { finish, isUnfinished, keyOf } from '../forgejo-secrets/key.js';
import { SECRET_KEY, settingsOf, valueWritten } from '../forgejo-secrets/settings.js';
import { walk } from './files.js';
import { git as gitIn } from './git.js';
import { Refusal } from './refusal.js';

// Where the vendor's rootless image keeps each, below its volume (compose/README.md).
const DATABASE = 'data/gitea.db';
const REPOSITORIES = 'git/repositories';
const LFS = 'git/lfs';
const PICTURES = { 'data/avatars': 'forgejo/avatars', 'data/repo-avatars': 'forgejo/repo-avatars' };
const SETTINGS = 'custom/conf/app.ini';
const SIGNING_KEY = 'jwt/private.pem';

// The keys Forgejo generates in its settings at its first start, by section: what a whole archive
// carries of `app.ini`, so that second factors, sessions' cookies and tokens it signed hold after
// an import, and nothing else of it, since the importing machine's settings win.
export const FORGEJO_KEYS = Object.freeze({ security: ['SECRET_KEY', 'INTERNAL_TOKEN'], oauth2: ['JWT_SECRET'], server: ['LFS_JWT_SECRET'] });

// Where an import leaves what Forgejo's own setup takes from it, below the volume, and removes
// once it has: each key, as a file `<section>__<KEY>`.
export const IMPORT_FOLDER = '.konzilo-import';

const exists = (path) => stat(path).then(() => true, () => false);

const git = (cwd, ...args) => gitIn(cwd, args, { system: false });
// Git in a repository whose owner may be another, as Forgejo's volume is mounted in the backup's
// container, stopped by `signal`.
const gitOf = (cwd, args, signal) => gitIn(cwd, ['-c', 'safe.directory=*', ...args], { system: false, signal });

// The files below `folder`, each by its path from `folder`, what a folder `tmp` holds left out, as
// Forgejo keeps there what it has not finished writing.
async function filesBelow(folder) {
  if (!await exists(folder)) return [];
  const found = [];
  for await (const entry of walk(folder, '', { skip: (path) => path.split('/').at(-1) === 'tmp' })) if (!entry.folder) found.push(entry.path);
  return found;
}

// Where each part goes in `into`, its path in the archive, which `paths` gathers.
const placer = (into, paths) => async (path) => {
  await mkdir(dirname(join(into, path)), { recursive: true });
  paths.push(path);
  return join(into, path);
};

// Writes Forgejo's database, the file `database`, a copy of it that nothing else writes, into
// `into` by `VACUUM INTO`, as `forgejo/forgejo.db`, and gives that path. A copy with a log beside
// it is opened as a crash would leave it, so that SQLite takes in its log, the index of the log made
// again from the log itself. One taken while the site's key was being changed, or after that was
// stopped, says so, and no Forgejo starts on it; what is written does not, since the archive holds the
// key as forgejoKeys() gives it. `keysOf`: the volume whose keys go in beside it, or null where none do.
export async function forgejoDatabase(database, into, { keysOf = null } = {}) {
  const paths = [];
  const file = await placer(into, paths)('forgejo/forgejo.db');
  await rm(`${database}-shm`, { force: true });
  const opened = new DatabaseSync(database);
  let unfinished;
  try {
    unfinished = isUnfinished(opened);
    if (unfinished && keysOf !== null && keyOf(keysOf) === '') throw new Refusal('Forgejo\'s data was being given a key of its own when that was stopped, and the key is gone, so nobody could sign in to a site made from it. Restore the site\'s latest backup');
    opened.prepare('VACUUM INTO ?').run(file);
  } finally {
    opened.close();
  }
  if (unfinished) {
    const written = new DatabaseSync(file);
    try {
      finish(written);
    } finally {
      written.close();
    }
  }
  return paths;
}

// Each repository's refs in `volume`, Forgejo's volume or a copy of it, as they stand, for
// forgejoBundles() to bundle as they stood: [{ owner, name, head, refs: [{ id, ref }] }], `head`
// what HEAD names. A repository with no ref is left out. `signal`: what stops it.
export async function forgejoRefs(volume, { signal } = {}) {
  const repositories = [];
  for (const owner of (await readdir(join(volume, REPOSITORIES)).catch(() => [])).sort()) {
    for (const name of (await readdir(join(volume, REPOSITORIES, owner))).filter((one) => one.endsWith('.git')).sort()) {
      const repository = join(volume, REPOSITORIES, owner, name);
      const { stdout } = await gitOf(repository, ['for-each-ref', '--format=%(objectname) %(refname)'], signal);
      const refs = stdout.split('\n').filter(Boolean).map((line) => ({ id: line.slice(0, line.indexOf(' ')), ref: line.slice(line.indexOf(' ') + 1) }));
      if (refs.length === 0) continue;
      const head = (await readFile(join(repository, 'HEAD'), 'utf8').catch(() => '')).trim();
      repositories.push({ owner, name: name.slice(0, -'.git'.length), head, refs });
    }
  }
  return repositories;
}

// Writes each repository of `volume` into `into` as a bundle of the refs `repositories` recorded,
// as forgejoRefs() gives them, whatever Forgejo has written since, and gives their paths. A bundle
// is made in a repository of its own in `work`, which borrows the objects of Forgejo's and holds
// the recorded refs alone, so that Forgejo's is only read.
export async function forgejoBundles(volume, into, repositories, { work }) {
  const paths = [];
  const place = placer(into, paths);
  for (const { owner, name, head, refs } of repositories) {
    const borrowing = join(work, 'bundling', owner, `${name}.git`);
    await rm(borrowing, { recursive: true, force: true });
    await mkdir(borrowing, { recursive: true });
    await git(borrowing, 'init', '--quiet', '--bare', '--template=');
    await writeFile(join(borrowing, 'objects/info/alternates'), `${join(volume, REPOSITORIES, owner, `${name}.git`, 'objects')}\n`);
    await writeFile(join(borrowing, 'packed-refs'), refs.map(({ id, ref }) => `${id} ${ref}\n`).join(''));
    if (head !== '') await writeFile(join(borrowing, 'HEAD'), `${head}\n`);
    // One thread, so that a repository that has not changed is bundled to the same bytes.
    await git(borrowing, '-c', 'pack.threads=1', 'bundle', 'create', '--quiet', await place(`forgejo/repositories/${owner}/${name}.bundle`), '--all');
    await rm(borrowing, { recursive: true, force: true });
  }
  return paths;
}

// Writes each repository with a ref in `volume`, Forgejo's volume or a copy of it, into `into` as
// a bundle of every ref as it stands, and gives their paths.
export async function forgejoRepositories(volume, into) {
  const work = await mkdtemp(join(tmpdir(), 'konzilo-bundles-'));
  try {
    return await forgejoBundles(volume, into, await forgejoRefs(volume), { work });
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}

// The LFS objects in `volume`, each by its path below Forgejo's folder of them, for
// forgejoObjects() to copy. `signal`: what stops it.
export async function lfsObjectsIn(volume, { signal } = {}) {
  const listed = [];
  for (const path of await filesBelow(join(volume, LFS))) {
    signal?.throwIfAborted();
    if (/^[0-9a-f]{64}$/.test(path.replaceAll('/', ''))) listed.push(path);
  }
  return listed;
}

// Copies each LFS object in `volume` into `into`, by its ID, those `listed` alone where given, as
// lfsObjectsIn() gives them, and the pictures, and gives their paths. `verify`: whether an object
// is checked against its ID, its SHA-256, as one Forgejo is still writing would not be, which is
// then left out, since no commit copied before names it.
export async function forgejoObjects(volume, into, { verify = false, listed = null } = {}) {
  const paths = [];
  const place = placer(into, paths);
  for (const path of listed ?? await filesBelow(join(volume, LFS))) {
    const id = path.replaceAll('/', '');
    if (!/^[0-9a-f]{64}$/.test(id)) continue;
    const target = await place(`forgejo/lfs/${id}`);
    await copyFile(join(volume, LFS, path), target);
    if (verify && createHash('sha256').update(await readFile(target)).digest('hex') !== id) {
      await rm(target, { force: true });
      paths.pop();
    }
  }
  for (const [from, to] of Object.entries(PICTURES)) {
    for (const path of await filesBelow(join(volume, from))) await copyFile(join(volume, from, path), await place(`${to}/${path}`));
  }
  return paths;
}

// Writes the keys Forgejo generated in its settings, and its OAuth signing key, from `volume` into
// `into`, as a whole archive holds them, and gives their paths. The key it seals by is the one on its
// way into the settings, where a change of it is not done, or was stopped (key.js).
export async function forgejoKeys(volume, into) {
  const paths = [];
  const place = placer(into, paths);
  const sealsBy = keyOf(volume);
  const settings = settingsOf(await readFile(join(volume, SETTINGS), 'utf8').catch(() => ''));
  if (sealsBy !== '') settings[SECRET_KEY] = sealsBy;
  const lines = [];
  for (const [section, names] of Object.entries(FORGEJO_KEYS)) {
    const held = names.filter((name) => `${section}\0${name}` in settings);
    if (held.length === 0) continue;
    lines.push(`[${section}]`, ...held.map((name) => `${name} = ${valueWritten(settings[`${section}\0${name}`])}`), '');
  }
  if (lines.length > 0) await writeFile(await place('forgejo/keys/app.ini'), `${lines.join('\n')}\n`.replace(/\n\n$/, '\n'));
  if (await exists(join(volume, SIGNING_KEY))) await copyFile(join(volume, SIGNING_KEY), await place(`forgejo/keys/${SIGNING_KEY}`));
  return paths;
}

// Writes Forgejo's parts, from `raw`, a copy of its volume, into `into` at their paths in the
// archive, and gives those paths. `keys`: whether its keys are taken, as a whole archive's are.
export async function forgejoParts(raw, into, { keys }) {
  return [
    ...await forgejoDatabase(join(raw, DATABASE), into, { keysOf: keys ? raw : null }),
    ...await forgejoRepositories(raw, into),
    ...await forgejoObjects(raw, into),
    ...(keys ? await forgejoKeys(raw, into) : []),
  ];
}

// Makes, in `into`, Forgejo's volume as the parts read into `parts` give it: its database, each
// repository bare at the path the database names, its default branch its HEAD, from its bundle
// where it has one, else empty; its LFS objects and pictures; and, where the archive holds them,
// its signing key, and its keys in IMPORT_FOLDER for its own setup to take. `site`: { from, to },
// the site's name in the archive and in the importing folder, where the site's organisation, which
// owns its repositories, takes the importing folder's name; refused where an account has it.
// `instancePassword`: the password the instance's account takes, the importing machine's.
export async function forgejoVolume(parts, into, { site = null, instancePassword = null } = {}) {
  await mkdir(join(into, 'data'), { recursive: true });
  await copyFile(join(parts, 'forgejo/forgejo.db'), join(into, DATABASE));

  const [from, to] = site && site.from !== site.to ? [site.from.toLowerCase(), site.to] : [null, null];
  const database = new DatabaseSync(join(into, DATABASE));
  let named;
  try {
    if (from !== null) {
      const taken = database.prepare('SELECT name FROM user WHERE lower_name = ? AND lower_name != ?').get(to.toLowerCase(), from);
      if (taken) throw new Refusal(`this folder is the site ${to}, and the archive's Forgejo has an account named ${taken.name} already, so the archive's site, ${site.from}, cannot take that name. Import it into a folder of the site ${site.from}`);
      database.prepare('UPDATE user SET name = ?, lower_name = ? WHERE lower_name = ? AND type = 1').run(to, to.toLowerCase(), from);
      database.prepare('UPDATE repository SET owner_name = ? WHERE lower(owner_name) = ?').run(to, from);
    }
    if (instancePassword !== null) giveInstancePassword(database, instancePassword);
    named = database.prepare('SELECT lower(owner_name) AS owner, lower_name AS name, default_branch AS branch FROM repository').all();
  } finally {
    database.close();
  }
  const bundles = join(parts, 'forgejo/repositories');
  const bundled = new Map();
  for (const owner of await readdir(bundles).catch(() => [])) {
    const ownerNow = owner === from ? to.toLowerCase() : owner;
    for (const file of await readdir(join(bundles, owner))) if (file.endsWith('.bundle')) bundled.set(`${ownerNow}/${file.slice(0, -'.bundle'.length)}`, join(bundles, owner, file));
  }
  const branches = new Map(named.map(({ owner, name, branch }) => [`${owner}/${name}`, branch || 'main']));
  for (const key of new Set([...branches.keys(), ...bundled.keys()])) {
    const repository = join(into, REPOSITORIES, `${key}.git`);
    await mkdir(repository, { recursive: true });
    // No template, so that not even Git's sample hooks are there: Forgejo writes its own into its
    // home at every start and points every repository at them by its Git settings,
    // `core.hooksPath`, as Forgejo 17 has no hooks in a repository of its own.
    await git(repository, 'init', '--quiet', '--bare', '--template=');
    if (bundled.has(key)) await git(repository, 'fetch', '--quiet', bundled.get(key), 'refs/*:refs/*');
    await git(repository, 'symbolic-ref', 'HEAD', `refs/heads/${branches.get(key) ?? 'main'}`);
  }

  for (const path of await filesBelow(join(parts, 'forgejo/lfs'))) {
    const target = join(into, LFS, path.slice(0, 2), path.slice(2, 4), path.slice(4));
    await mkdir(dirname(target), { recursive: true });
    await copyFile(join(parts, 'forgejo/lfs', path), target);
  }
  for (const [to, from] of Object.entries(PICTURES)) {
    for (const path of await filesBelow(join(parts, from))) {
      await mkdir(dirname(join(into, to, path)), { recursive: true });
      await copyFile(join(parts, from, path), join(into, to, path));
    }
  }

  if (await exists(join(parts, 'forgejo/keys', SIGNING_KEY))) {
    await mkdir(dirname(join(into, SIGNING_KEY)), { recursive: true });
    await copyFile(join(parts, 'forgejo/keys', SIGNING_KEY), join(into, SIGNING_KEY));
  }
  const settings = settingsOf(await readFile(join(parts, 'forgejo/keys/app.ini'), 'utf8').catch(() => ''));
  for (const [section, names] of Object.entries(FORGEJO_KEYS)) {
    for (const name of names) {
      if (!(`${section}\0${name}` in settings)) continue;
      await mkdir(join(into, IMPORT_FOLDER, 'keys'), { recursive: true });
      await writeFile(join(into, IMPORT_FOLDER, 'keys', `${section}__${name}`), settings[`${section}\0${name}`]);
    }
  }
}
