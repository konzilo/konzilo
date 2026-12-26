// The Compose project an import or a restore fills (ADR 0006): the one the site's folder names once
// it is done, which is the one a start then opens. That is the folder's own, but where a server's
// folder takes the archive's files, whose name is then the site's: the archive's name wins, and its
// backups go on in their own series. Compose finds a project by the folder's files, so which it will
// be is asked before anything is changed, of a copy of the folder as it will be.
//
// Both commands go by projectFilled(), and by heldIn(), which keeps them from the data of a project
// they are not told to replace, and, whatever they are told, from another folder's site and from data
// under the archive's name that nothing tells whose it is.

import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { parseEnv } from 'node:util';

import { holdsOwnTemplates } from '../built-in-templates.js';
import { restoreUnfinished } from '../update/restore-mark.js';
import { folderAsTaken, holdsNewSiteAlone, isCopyOf, madeByNewSite, trackedChanges } from './site-repository.js';

// Whether `folder` is a server's site's, with no templates of its own.
const isServersOwn = (folder) => existsSync(join(folder, 'server.env')) && !holdsOwnTemplates(folder);

// Whether the site's folder `folder` may take an archive's files in place of its own: a server's, that
// holds nothing but what `konzilo new-site` made, so that no one's work is replaced.
export const mayTakeFiles = async (folder) => isServersOwn(folder) && await holdsNewSiteAlone(folder);

// The files changed by hand in the site's folder `folder` that alone keep it from that, or none.
export const changedAlone = async (folder) => (isServersOwn(folder) && await madeByNewSite(folder) ? trackedChanges(folder) : []);

// The project, as `docker`, dockerOf()'s of the site's folder `folder`, gives one, that is filled there:
// the folder's own, `own`, unless its files are to be an archive's or a backup's, told by their commit
// `commit`, which the folder's Git holds, a copy of the folder made in `into`, or, before the backup is
// read, by the name `site` its site goes by.
export async function projectFilled({ folder, docker, own, commit = null, into, site = own.site }) {
  if (commit === null) return site === own.site ? own : docker.named(site).project();
  await folderAsTaken(folder, commit, into);
  return docker.project(into);
}

// How the folder `at` stands for this account: { real }, its path with no link in it, { gone: true }
// where it is not there, or { hidden: true } where that cannot be told, as behind a folder that is
// closed to the account, such as another's home.
function lookedInto(at) {
  try {
    return { real: realpathSync(at) };
  } catch (error) {
    return error.code === 'ENOENT' ? { gone: true } : { hidden: true };
  }
}

// The Compose project the settings of the site in the folder `at` name, as Compose reads them, or null
// where it holds none.
function projectNamedIn(at) {
  const settings = {};
  for (const file of ['.env', 'server.env']) {
    try {
      Object.assign(settings, parseEnv(readFileSync(join(at, file), 'utf8')));
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  }
  return settings.COMPOSE_PROJECT_NAME || settings.KONZILO_SITE || null;
}

// Whether the site in the folder `at` is the one in `folder`, two copies of it on a computer, which
// share the local copy both name. On a server each folder's site is one of its own.
const isSameSite = async (folder, at) => !existsSync(join(folder, 'server.env')) && !existsSync(join(at, 'server.env')) && isCopyOf(folder, at);

// Whose the project `name` is, seen from the site's folder `folder`: { another, hidden, maybe, copy,
// untold }, the folder of another site, whether this account cannot look into it, whether it is then
// not known that it goes by the name, whether it is a copy of the site here, which has started the
// project, and whether nothing tells which of the two the data is of; or { ours: true } where its
// containers were made from `folder`, or from copies of its site too; or { left }, a folder that is
// gone, which left it; or {}, where nothing tells. Its containers tell, by the folders they were made
// from, and, where it has none that do and yet holds data, `holds`, as a site that is down, the
// settings of each site this account has run Konzilo in. `own`: whether it is the project this
// folder's own files name, which holds this folder's own where an import or a restore here has not
// finished.
async function whoseIs(name, { folder, docker, holds, own }) {
  const here = lookedInto(folder).real ?? folder;
  const { made, recorded } = docker.foldersOf(name);
  const from = made.map((at) => ({ at, ...lookedInto(at) }));
  const isOurs = from.some(({ real }) => real === here);
  let copy = null;
  for (const { at, real, gone, hidden } of from) {
    if (gone || real === here) continue;
    if (hidden || !await isSameSite(folder, at)) return { another: at, hidden: Boolean(hidden), untold: isOurs };
    copy ??= at;
  }
  if (isOurs) return { ours: true };
  if (copy) return { another: copy, copy: true };
  if (own && restoreUnfinished(folder)) return { ours: true };
  let maybe = null;
  for (const at of holds ? recorded : []) {
    const { real, gone, hidden } = lookedInto(at);
    if (gone || real === here) continue;
    try {
      if (!hidden && projectNamedIn(at) === name && !(own && await isSameSite(folder, at))) return { another: at, hidden: false, untold: true };
      if (hidden) maybe ??= at;
    } catch {
      maybe ??= at;
    }
  }
  if (maybe) return { another: maybe, hidden: true, maybe: true, untold: true };
  return from.length > 0 ? { left: from[0].at } : {};
}

// The command that takes the project `name` and its data away, whatever folder it is run in.
const takingAway = (name) => `docker compose --project-name ${name} down --volumes`;

// What of a project keeps an import or a restore from filling it, in plain words, or null. `project`
// is the one to fill, or the folder's own, `own`, which goes where they are two. `replace`: whether
// the data there is to be replaced, by which the folder's own goes, and what a folder that is gone
// left under the archive's name, but never another folder's site, nor data under that name that
// nothing tells whose it is: the person has not named it. `source`: what they gave, an archive or a
// backup, whose command is then `restore`. `snapshot`: for a backup, { given, command }, whether they
// named the snapshot, without which no data but the folder's own is replaced, and the command that
// does.
export async function heldIn(project, { folder, docker, own, replace, source = 'archive', snapshot = null }) {
  const { name } = project;
  const command = source === 'backup' ? 'restore' : 'import';
  const holdingOf = (one) => docker.existing(Object.values(one.volumes));
  const holding = holdingOf(project);
  const apart = name !== own.name;
  if (!apart && holding.length === 0) return null;
  const { another, hidden, maybe, copy, untold, ours, left } = await whoseIs(name, { folder, docker, holds: holding.length > 0, own: !apart });
  const goes = `${apart ? `the ${source}'s` : 'this folder\'s'} site goes by the name ${name}`;
  const takenAway = `take it away first by ${takingAway(name)}`;
  if (another) {
    const refused = `${goes}, and so ${maybe ? 'may' : 'does'} the site in ${another}${hidden ? ', a folder this account cannot look into' : ''}, ${copy ? 'whose containers Docker has and ' : ''}which --replace does not replace from here, so nothing is changed.`;
    const [up, down] = existsSync(join(folder, 'server.env')) ? ['konzilo start', 'konzilo compose down'] : ['konzilo up', 'konzilo down'];
    if (untold && !apart && holding.length > 0) return `${refused} The data of the one or the other is in ${holding.join(', ')}. Where it is this folder's own, run ${down} and then ${up} here first, and ${command} again. Where it is no longer to be, ${takenAway}, which removes it`;
    const itsData = holding.length > 0 ? ` Its data is in ${holding.join(', ')}.` : '';
    if (copy && !apart) return `${refused}${itsData} Run konzilo ${command} in that folder, or run ${down} there and ${command} again here`;
    return `${refused}${itsData} Run konzilo ${command} in that folder, or, where that site is no longer to be, ${takenAway}, which removes its data`;
  }
  if (holding.length === 0) return null;
  if (!apart) return replace ? null : `this site's Compose project, ${name}, holds data already, in ${holding.join(', ')}. Give --replace to stop it and replace its data with the ${source}'s, or ${command} into a project of its own`;
  const there = `${goes}, and a Compose project of that name holds data here already, in ${holding.join(', ')}`;
  if (!left) return `${there}. ${ours ? 'Its containers were made from this folder, whose site goes by another name now' : 'Nothing here tells whose it is'}, so --replace does not replace it, and nothing is changed. Where it is no longer to be, ${takenAway}, and ${command} again`;
  if (replace && (snapshot === null || snapshot.given)) return null;
  const also = snapshot === null ? holdingOf(own) : [];
  const byWhom = `${there}, left by the folder ${left}, which is no longer there`;
  if (snapshot !== null) return `${byWhom}, so nothing is changed. Give --replace and the snapshot to have the backup's site in its place: ${snapshot.command}`;
  if (also.length > 0) return `${byWhom}, and so does this folder's, ${own.name}, in ${also.join(', ')}, so nothing is changed. Give --replace to take both away and have the ${source}'s site in their place`;
  return `${byWhom}, so nothing is changed. Give --replace to replace its data with the ${source}'s`;
}

// The command to run before an import or a restore of the site in `folder` that broke is run again,
// with --replace, where that would else be refused over what it left, since another folder's site goes
// by the name too, or null: what is there is half made, and no one's to keep.
export async function toTakeAwayFirst({ folder, docker }) {
  try {
    const own = docker.project();
    return await heldIn(own, { folder, docker, own, replace: true }) ? takingAway(own.name) : null;
  } catch {
    // Docker answers no longer, as it may not where the import broke.
    return null;
  }
}
