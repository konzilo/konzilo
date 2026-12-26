// The Compose project an import or a restore fills (ADR 0006): the one the site's folder names once
// it is done, which is the one a start then opens. That is the folder's own, but where a server's
// folder takes the archive's files, whose name is then the site's: the archive's name wins, and its
// backups go on in their own series. Compose finds a project by the folder's files, so which it will
// be is asked before anything is changed, of a copy of the folder as it will be.
//
// Both commands go by projectFilled(), and by heldIn(), which keeps them from the data of a project
// they are not told to replace, and from another site's, whatever they are told.

import { existsSync, realpathSync } from 'node:fs';
import { join } from 'node:path';

import { holdsOwnTemplates } from '../built-in-templates.js';
import { folderAsTaken, holdsNewSiteAlone, madeByNewSite, trackedChanges } from './site-repository.js';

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

// What of a project keeps an import or a restore from filling it, in plain words, or null. `project`
// is the one to fill, or the folder's own, `own`, which goes where they are two. `replace`: whether a
// project that holds data is to be replaced. `empty`: the volumes, by their names in Docker, that a
// restore's own program made meanwhile, which hold none. A project the folder does not name yet is
// another site's where its containers were made from a folder that is there still, and is never
// replaced. `source` and `command`: what the person gave, and the command it was given.
export function heldIn(project, { folder, docker, own, replace, empty = [], source = 'archive', command = 'import' }) {
  const apart = project.name !== own.name;
  const elsewhere = apart ? docker.foldersOf(project.name).find((at) => existsSync(at) && realpathSync(at) !== realpathSync(folder)) : undefined;
  if (elsewhere) return `the ${source}'s site goes by the name ${project.name}, and so does the site in ${elsewhere}, which --replace does not replace from here, so nothing is changed. Run konzilo ${command} in that folder, or, where that site is no longer to be, take it away first by docker compose --project-name ${project.name} down --volumes, which removes its data`;
  const holding = docker.existing(Object.values(project.volumes)).filter((volume) => !empty.includes(volume));
  if (replace || holding.length === 0) return null;
  if (apart) return `the ${source}'s site goes by the name ${project.name}, and a Compose project of that name holds data here already, in ${holding.join(', ')}, so nothing is changed. Give --replace to replace its data with the ${source}'s`;
  return `this site's Compose project, ${project.name}, holds data already, in ${holding.join(', ')}. Give --replace to stop it and replace its data with the ${source}'s, or ${command} into a project of its own`;
}
