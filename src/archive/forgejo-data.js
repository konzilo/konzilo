// Forgejo's data as an archive holds it (ADR 0006), taken from its volume, `forgejo-data`, by the
// backup's container while the saves are held (ADR 0099), or from a copy of it, step by step, and
// made into a volume again from those parts where the `konzilo` command runs, with Node's SQLite
// and Git.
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
import { copyFile, mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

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
// once it has: each key, as a file `<section>__<KEY>`, and the instance's password.
export const IMPORT_FOLDER = '.konzilo-import';

const exists = (path) => stat(path).then(() => true, () => false);

const git = (cwd, ...args) => gitIn(cwd, args, { system: false });

// The files below `folder`, each by its path from `folder`, what a folder `tmp` holds left out, as
// Forgejo keeps there what it has not finished writing.
async function filesBelow(folder) {
  if (!await exists(folder)) return [];
  const found = [];
  for await (const entry of walk(folder, '', { skip: (path) => path.split('/').at(-1) === 'tmp' })) if (!entry.folder) found.push(entry.path);
  return found;
}

// The settings' `[section] KEY = value` lines, as Forgejo writes them.
function settingsOf(text) {
  const values = {};
  let section = '';
  for (const line of text.split(/\r?\n/)) {
    const named = /^\s*\[([^\]]+)\]\s*$/.exec(line);
    if (named) {
      section = named[1].trim();
      continue;
    }
    const pair = /^\s*([^=;#\s][^=]*?)\s*=\s?(.*)$/.exec(line);
    if (pair) values[`${section}\0${pair[1]}`] = pair[2].replace(/\s+$/, '');
  }
  return values;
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
// again from the log itself.
export async function forgejoDatabase(database, into) {
  const paths = [];
  await rm(`${database}-shm`, { force: true });
  const opened = new DatabaseSync(database);
  try {
    opened.prepare('VACUUM INTO ?').run(await placer(into, paths)('forgejo/forgejo.db'));
  } finally {
    opened.close();
  }
  return paths;
}

// Writes each repository with a ref in `volume`, Forgejo's volume or a copy of it, into `into` as
// a bundle of every ref, and gives their paths. Git reads a repository Forgejo writes as it stands
// when the bundle begins, each object before the ref that names it.
export async function forgejoRepositories(volume, into) {
  const paths = [];
  const place = placer(into, paths);
  for (const owner of (await readdir(join(volume, REPOSITORIES)).catch(() => [])).sort()) {
    for (const name of (await readdir(join(volume, REPOSITORIES, owner))).filter((one) => one.endsWith('.git')).sort()) {
      const repository = join(volume, REPOSITORIES, owner, name);
      const { stdout } = await git(repository, 'for-each-ref', '--count=1');
      if (stdout.trim() === '') continue;
      // One thread, so that a repository that has not changed is bundled to the same bytes.
      await git(repository, '-c', 'pack.threads=1', 'bundle', 'create', '--quiet', await place(`forgejo/repositories/${owner}/${name.slice(0, -'.git'.length)}.bundle`), '--all');
    }
  }
  return paths;
}

// Copies each LFS object in `volume` into `into`, by its ID, and the pictures, and gives their
// paths. `verify`: whether an object is checked against its ID, its SHA-256, as one Forgejo is
// still writing would not be, which is then left out, since no commit copied before names it.
export async function forgejoObjects(volume, into, { verify = false } = {}) {
  const paths = [];
  const place = placer(into, paths);
  for (const path of await filesBelow(join(volume, LFS))) {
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
// `into`, as a whole archive holds them, and gives their paths.
export async function forgejoKeys(volume, into) {
  const paths = [];
  const place = placer(into, paths);
  const settings = settingsOf(await readFile(join(volume, SETTINGS), 'utf8').catch(() => ''));
  const lines = [];
  for (const [section, names] of Object.entries(FORGEJO_KEYS)) {
    const held = names.filter((name) => `${section}\0${name}` in settings);
    if (held.length === 0) continue;
    lines.push(`[${section}]`, ...held.map((name) => `${name} = ${settings[`${section}\0${name}`]}`), '');
  }
  if (lines.length > 0) await writeFile(await place('forgejo/keys/app.ini'), `${lines.join('\n')}\n`.replace(/\n\n$/, '\n'));
  if (await exists(join(volume, SIGNING_KEY))) await copyFile(join(volume, SIGNING_KEY), await place(`forgejo/keys/${SIGNING_KEY}`));
  return paths;
}

// Writes Forgejo's parts, from `raw`, a copy of its volume, into `into` at their paths in the
// archive, and gives those paths. `keys`: whether its keys are taken, as a whole archive's are.
export async function forgejoParts(raw, into, { keys }) {
  return [
    ...await forgejoDatabase(join(raw, DATABASE), into),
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
export async function forgejoVolume(parts, into, { site = null } = {}) {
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
