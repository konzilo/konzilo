// The work of `konzilo design` inside the project (command.js), in a container of the seed's own: the
// saves are the instance's account's, whose changes the site takes as an Admin's (ADR 0008), and say in
// their messages who asked for them.

import { buffer } from 'node:stream/consumers';

import { arrangement } from '../arrangement.js';
import { holderOf, HOLDER, savesHeldIn } from '../backup/marks.js';
import { buildControl } from '../build/record.js';
import { rolesFolderOf } from '../build/roles-folder.js';
import { siteDescriptionFileOf } from '../built-in-templates.js';
import { readSiteDescription } from '../site-description.js';
import { knownSaves, learntFrom } from './known.js';
import { designStore } from './store.js';

/**
 * What designStore() is given in the seed's container, where the command mounts the marks and the
 * builder's work folder too.
 */
export function storeInProject({ token, environment = process.env }) {
  const control = buildControl('/control');
  const source = { forgejo: arrangement().forgejo, repository: `${environment.KONZILO_SITE}/source`, token };
  const history = learntFrom(rolesFolderOf('/work'), source);
  return {
    ...source,
    known: knownSaves({ ...source, rolesToken: token, accountsOf: history.accountsOf, record: control.record }),
    images: readSiteDescription(siteDescriptionFileOf('/site')).images,
    paused: () => holderOf(control.buildsHeldBy()) === HOLDER.purge,
    held: () => savesHeldIn('/backup-control'),
  };
}

/**
 * Does the step `name` with `about`, JSON of what designStore()'s function of the name is told.
 * @param {string[]} args
 * @param {{ store: object, input?: () => Promise<Buffer> }} options What designStore() is given, and
 *   what gives an import's file.
 * @returns {Promise<object>} What the function gave, as JSON holds it: an export's zip in Base64.
 */
export async function designStep([name, about = '{}'], { store, input = () => buffer(process.stdin) }) {
  const designs = designStore(store);
  if (name === 'import') return designs.importDesign(await input(), JSON.parse(about));
  if (name === 'previous') return designs.previousDesign(JSON.parse(about));
  if (name !== 'export') throw new Error(`No step design ${name}`);
  const { file, bytes, refusals } = await designs.exportDesign();
  return refusals ? { refusals } : { file, zip: bytes.toString('base64') };
}
