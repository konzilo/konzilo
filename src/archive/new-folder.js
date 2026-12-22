// The way to bring a server's site of no repository back where its folder cannot come to the commit
// what is brought back is at, for a refusal to give: into a new folder in its place, made by
// `konzilo new-site`, which takes the site's files too (import.js). The folder that was there stays
// beside it, whole, and its settings, which Git holds none of, are copied from it.

import { basename, dirname } from 'node:path';

import { shellWord } from '../launcher/shell-word.js';

// The way in place of the site's folder `folder`: { what, commands }, the last of which goes to the
// new folder, where the import or the restore is then run.
export function intoNewFolder(folder, { now = new Date() } = {}) {
  const name = basename(folder);
  const kept = `${name}-${now.toISOString().replace(/\.\d+Z$/, 'Z').replaceAll(/[-:]/g, '')}`;
  return {
    what: `take its files into a new folder in place of this one, which is kept beside it as ${kept}`,
    commands: [`cd ${shellWord(dirname(folder))}`, `mv ${shellWord(name)} ${shellWord(kept)}`, `konzilo new-site ${shellWord(name)}`, `cp -p ${shellWord(`${kept}/server.env`)} ${shellWord(`${name}/`)}`, `cd ${shellWord(name)}`],
  };
}
