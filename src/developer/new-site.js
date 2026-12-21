// `konzilo new-site <name>` (ADR 0011): a site whose own files hold none of Konzilo, on Konzilo's
// built-in templates, as a Git repository of one commit. Its folder holds what of the site template
// is a site's own (SITE_OWN_FILES): its package.json, which names the major of Konzilo it is made
// for, `engines.konzilo`, and the scripts that run Konzilo's command, its local copy's settings and
// secrets, what Git leaves out, and a short guide. No core, no Astro, no `vendor/` and no Compose
// file: the release in use brings each, in Konzilo's images, and its templates are the built-in
// ones until `konzilo eject` writes them out.

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { Refusal } from '../archive/refusal.js';
import { newSiteMessage } from '../archive/site-repository.js';
import { BUILT_IN_TEMPLATES, SITE_OWN_FILES } from '../built-in-templates.js';
import { majorOf } from '../launcher/pick.js';

// What `konzilo new-site` will not do, said in plain words.
export class NewSiteRefusal extends Refusal {}

// A name that is a hostname label, since it becomes the site's folder and later its hostnames.
export const SITE_NAME = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

// Why `name` is no site's name, or null where it is one.
export const nameRefused = (name) => (SITE_NAME.test(name) ? null : `the name must be lowercase letters, digits and inner hyphens, at most 63: ${name}`);

// The six ports of a site's local copy, in a row from its name, so that two sites on one machine
// seldom meet: the four hosts', the local mailbox's page and Astro's dev server's.
export function portsOf(name) {
  const base = 20000 + (Number.parseInt(createHash('sha256').update(name).digest('hex').slice(0, 8), 16) % 1000) * 10;
  return { SITE: base + 1, ADMIN: base + 2, GIT: base + 3, PREVIEW: base + 4, MAIL: base + 5, DEV: base + 6 };
}

// The site template's own files, each { from, to }: its path there, below `from`, and in the
// site's folder, where `gitignore` is `.gitignore`, which npm would leave out of a package.
function ownFiles(from) {
  const files = [];
  const walk = (path) => {
    const full = join(from, path);
    if (!existsSync(full)) return;
    if (statSync(full).isDirectory()) for (const entry of readdirSync(full).sort()) walk(join(path, entry));
    else files.push({ from: path, to: path === 'gitignore' ? '.gitignore' : path });
  };
  for (const entry of SITE_OWN_FILES) walk(entry);
  return files;
}

// Makes the site `name` in the folder `within`, for the release `release`, of the major `major`
// where one is given, which must be the release's, and gives { folder, major, ports }. Each file
// is the site template's, from `from`, with the site's name, its major and its ports in place of
// the tokens it holds. Its one commit is by `author`, { name, email }. Refuses, making nothing,
// where the folder is there, the major is another, or Git fails; a folder it did not finish goes.
export function newSite({ name, within, release, major, author, from = BUILT_IN_TEMPLATES }) {
  const refused = nameRefused(name);
  if (refused) throw new NewSiteRefusal(refused);
  const own = majorOf(release);
  if (major !== undefined && major !== own) throw new NewSiteRefusal(`the release in use is Konzilo ${release}, of the major ${own}, not ${major}: run konzilo new-site through Konzilo's command, which takes the newest release of the major given`);
  const folder = join(within, name);
  if (existsSync(folder)) throw new NewSiteRefusal(`${folder} is there already: a site is made in a folder of its own`);
  const ports = portsOf(name);
  const tokens = { NAME: name, MAJOR: own, ...Object.fromEntries(Object.entries(ports).map(([key, port]) => [`PORT_${key}`, String(port)])) };
  mkdirSync(folder);
  try {
    for (const file of ownFiles(from)) {
      const text = readFileSync(join(from, file.from), 'utf8').replace(/@([A-Z][A-Z0-9_]*)@/g, (token, key) => tokens[key] ?? token);
      mkdirSync(dirname(join(folder, file.to)), { recursive: true });
      writeFileSync(join(folder, file.to), text);
    }
    const git = (...args) => execFileSync('git', ['-C', folder, ...args], { stdio: 'pipe' });
    git('init', '--quiet', '--initial-branch=main');
    git('add', '--all');
    git('-c', `user.name=${author.name}`, '-c', `user.email=${author.email}`, 'commit', '--quiet', `--message=${newSiteMessage(name)}`);
  } catch (error) {
    rmSync(folder, { recursive: true, force: true });
    if (error.code === 'ENOENT') throw new NewSiteRefusal('Git is needed to make a site, which is a Git repository, and is not on the PATH');
    if (error.stderr !== undefined) throw new NewSiteRefusal(`Git could not make the site's repository: ${String(error.stderr).trim()}`);
    throw error;
  }
  return { folder, major: own, ports };
}
