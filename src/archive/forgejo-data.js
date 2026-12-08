// Forgejo's data as an archive holds it (ADR 0006), taken from a copy of its volume, `forgejo-data`,
// made while Forgejo was paused, and made into a volume again from those parts. Run where the
// `konzilo` command runs, with Node's SQLite and Git.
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

import { execFile } from 'node:child_process';
import { copyFile, mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { promisify } from 'node:util';

const run = promisify(execFile);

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

const git = (cwd, ...args) => run('git', args, { cwd, maxBuffer: 1 << 26, env: { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_TERMINAL_PROMPT: '0' } });

// The files below `folder`, a folder `tmp` among them left out, each by its path from `folder`.
async function filesBelow(folder, below = '') {
  if (!await exists(join(folder, below))) return [];
  const found = [];
  for (const entry of await readdir(join(folder, below), { withFileTypes: true })) {
    const path = below === '' ? entry.name : `${below}/${entry.name}`;
    if (entry.isDirectory() && entry.name !== 'tmp') found.push(...await filesBelow(folder, path));
    else if (entry.isFile()) found.push(path);
  }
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

// Writes Forgejo's parts, from `raw`, a copy of its volume, into `into` at their paths in the
// archive, and gives those paths. `keys`: whether its keys are taken, as a whole archive's are.
export async function forgejoParts(raw, into, { keys }) {
  const paths = [];
  const place = async (path) => {
    await mkdir(dirname(join(into, path)), { recursive: true });
    paths.push(path);
    return join(into, path);
  };

  // The copy is opened as a crash would leave it, so that SQLite takes in its log; the index of
  // the log is made again from the log itself.
  await rm(join(raw, `${DATABASE}-shm`), { force: true });
  const database = new DatabaseSync(join(raw, DATABASE));
  try {
    database.prepare('VACUUM INTO ?').run(await place('forgejo/forgejo.db'));
  } finally {
    database.close();
  }

  for (const owner of await readdir(join(raw, REPOSITORIES)).catch(() => [])) {
    for (const name of (await readdir(join(raw, REPOSITORIES, owner))).filter((one) => one.endsWith('.git')).sort()) {
      const repository = join(raw, REPOSITORIES, owner, name);
      const { stdout } = await git(repository, 'for-each-ref', '--count=1');
      if (stdout.trim() === '') continue;
      await git(repository, 'bundle', 'create', '--quiet', await place(`forgejo/repositories/${owner}/${name.slice(0, -'.git'.length)}.bundle`), '--all');
    }
  }

  for (const path of await filesBelow(join(raw, LFS))) {
    const id = path.replaceAll('/', '');
    if (/^[0-9a-f]{64}$/.test(id)) await copyFile(join(raw, LFS, path), await place(`forgejo/lfs/${id}`));
  }
  for (const [from, to] of Object.entries(PICTURES)) {
    for (const path of await filesBelow(join(raw, from))) await copyFile(join(raw, from, path), await place(`${to}/${path}`));
  }

  if (keys) {
    const settings = settingsOf(await readFile(join(raw, SETTINGS), 'utf8').catch(() => ''));
    const lines = [];
    for (const [section, names] of Object.entries(FORGEJO_KEYS)) {
      const held = names.filter((name) => `${section}\0${name}` in settings);
      if (held.length === 0) continue;
      lines.push(`[${section}]`, ...held.map((name) => `${name} = ${settings[`${section}\0${name}`]}`), '');
    }
    if (lines.length > 0) await writeFile(await place('forgejo/keys/app.ini'), `${lines.join('\n')}\n`.replace(/\n\n$/, '\n'));
    if (await exists(join(raw, SIGNING_KEY))) await copyFile(join(raw, SIGNING_KEY), await place(`forgejo/keys/${SIGNING_KEY}`));
  }
  return paths;
}

// Makes, in `into`, Forgejo's volume as the parts read into `parts` give it: its database, each
// repository bare at the path the database names, its default branch its HEAD, from its bundle
// where it has one, else empty; its LFS objects and pictures; and, where the archive holds them,
// its signing key, and its keys in IMPORT_FOLDER for its own setup to take.
export async function forgejoVolume(parts, into) {
  await mkdir(join(into, 'data'), { recursive: true });
  await copyFile(join(parts, 'forgejo/forgejo.db'), join(into, DATABASE));

  const database = new DatabaseSync(join(into, DATABASE), { readOnly: true });
  let named;
  try {
    named = database.prepare('SELECT lower(owner_name) AS owner, lower_name AS name, default_branch AS branch FROM repository').all();
  } finally {
    database.close();
  }
  const bundles = join(parts, 'forgejo/repositories');
  const bundled = new Map();
  for (const owner of await readdir(bundles).catch(() => [])) {
    for (const file of await readdir(join(bundles, owner))) if (file.endsWith('.bundle')) bundled.set(`${owner}/${file.slice(0, -'.bundle'.length)}`, join(bundles, owner, file));
  }
  const branches = new Map(named.map(({ owner, name, branch }) => [`${owner}/${name}`, branch || 'main']));
  for (const key of new Set([...branches.keys(), ...bundled.keys()])) {
    const repository = join(into, REPOSITORIES, `${key}.git`);
    await mkdir(repository, { recursive: true });
    // No template, so that not even Git's sample hooks are there: Forgejo's own reach every
    // repository through its settings.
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
