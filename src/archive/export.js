// `konzilo export` (ADR 0006): one archive of a site's Compose project, its site, its release in
// use or both. It asks the project for the site's parts by the one way they are collected, the
// backup's (ADR 0099): a container of the `collect` service's own, which holds the builds by a
// purge's mark and, for the seconds a consistent point of the site is taken, every save, so
// that a save waits and then goes through, and refuses while a purge waits, runs or is
// unfinished, or where one ran while it collected (src/backup/collect.js). The parts come back as a
// tar into a folder of parts, and the archive is written from that folder once every part is there:
//
//   the site repository   the site's folder, by `git bundle`, refused here with changes Git tracks
//   Forgejo's data        its database by SQLite's backup API and then `VACUUM INTO`, each
//                         repository bundled, its LFS objects, and, of a whole archive, its keys
//   the service's data    copied by SQLite's backup API while both its roles run
//   `state`               the seed's keys and the instance's token, in a whole archive
//   the release in use    what `current` points to, left out, as the collection says why, where it
//                         was built before the last purge was done, or there is none yet
//
// A scrubbed archive's two databases are then scrubbed (scrub.js), by the data sources the site's
// folder declares, and refused where either holds a table the scrub does not know. Where asked,
// visitors' data, each form's submissions and the consent records, is left on the server, out of
// the copy of the service's data, whole or scrubbed, in the same pass as the scrub.

import { constants, rmSync } from 'node:fs';
import { access, mkdir, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';

import { collectionIn, earlierLine, writeArchiveBeyond } from '../backup/beyond.js';
import { partsIn, partsMissing } from '../backup/collect.js';
import { BACKUP_REFUSED, BACKUP_SAYS, NONE_KEPT, WITHOUT_RELEASE } from '../backup/diagnostics.js';
import { siteDescriptionFileOf } from '../built-in-templates.js';
import { readSiteDescriptionWithoutTakenComponents } from '../site-description.js';
import { dockerOf } from './compose-project.js';
import { extractTar } from './files.js';
import { archiveName, LOCKED_EXTENSION, writeArchive } from './index.js';
import { instructionOf } from './instruction.js';
import { ownFolder } from './own-folder.js';
import { Refusal } from './refusal.js';
import { leaveVisitorsOut, scrubForgejoDatabase, scrubServiceData } from './scrub.js';
import { trackedChanges } from './site-repository.js';
import { coreVersion } from './version.js';
import { forgejoVersions, serviceVersion } from '../update/data-versions.js';
import { madeDataOf } from '../update/update-mark.js';

// What an export will not do, said in plain words.
export class ExportRefusal extends Refusal {}

// What a table of the service's the list does not name is given there: both its classes.
const SERVICE_CLASSES = 'each table with what a scrub does with it, kept, emptied or with what holds a secret blanked, and whether it holds visitors\' data';

// The refusal of an export whose copy of `database` holds `unknown`, tables or places in a table's
// rows that `list` does not name, which may hold `mayHold`, so that no `archive` is written; `add`
// what each is given in the list.
const unknownRefusal = ({ database, list, unknown, mayHold, archive, add }) => new ExportRefusal(`${database} holds ${unknown.join(', ')}, which ${list} does not name, and which may hold ${mayHold}, so no ${archive} is written. Add ${unknown.length === 1 ? 'it' : 'them'} to ${list} in Konzilo's src/archive/scrub.js, ${add}, and export again`);

// The words by which the backup's program says that it holds the saves, and why it left out the
// release in use.
const HELD = `${BACKUP_SAYS}held`;
const LEFT_OUT = `${BACKUP_SAYS}${WITHOUT_RELEASE}`;
const NONE_TAKEN = `${BACKUP_SAYS}${NONE_KEPT}`;

// The steps that take the parts, each into `parts`, the folder of parts, from `context`:
// { folder, docker, parts, holds, kind, visitorsLeftOnServer, ofUpdate, onHeld, log }.
export const steps = {
  // Every part, as the backup collects them, in a container of the `collect` service's own, which
  // says each step on its standard error, and `held` while it holds the saves, waiting then for a
  // line, after `onHeld`. A collection that ends otherwise than at its end, a signal's among them,
  // hands back no part, and one that leaves out a part the archive cannot be without is refused.
  // Gives { held, withoutRelease }: what of `holds` the parts hold, all, or the site without the
  // release in use, which the collection leaves out where it was built before the last purge or
  // there is none yet, and why, else null; an archive of the release alone is then refused. Where
  // `beyond` is given, as exportSite() takes it, only what has changed since the archive before is
  // collected, and { kept, madeOf } is given too, as collectParts() gives them; that archive goes as
  // soon as the collection says that nothing of it is taken.
  async parts({ docker, parts, holds, kind, ofUpdate = false, beyond = null, onHeld = async () => {}, log = () => {} }) {
    const child = docker.collect(['parts', ...holds.map((part) => `--${part}`), ...(kind === 'whole' ? ['--whole'] : []), ...(ofUpdate ? ['--of-update'] : []), '--go', ...(beyond ? ['--beyond'] : [])]);
    // A collection that ended before the line it waits for has closed its input: what it said and
    // its status answer for it below, as for any other of its failures.
    child.stdin.on('error', () => {});
    if (beyond) child.stdin.write(earlierLine(beyond.earlier));
    let refused = null;
    let withoutRelease = null;
    const said = [];
    let rest = '';
    const heard = new Promise((resolve_) => {
      child.stderr.on('data', (chunk) => {
        rest += chunk.toString();
        const lines = rest.split('\n');
        rest = lines.pop();
        for (const line of lines) {
          if (line.startsWith(BACKUP_REFUSED)) refused = line.slice(BACKUP_REFUSED.length);
          else if (line.startsWith(LEFT_OUT)) withoutRelease = line.slice(LEFT_OUT.length);
          else if (line === HELD) {
            Promise.resolve(onHeld()).finally(() => child.stdin.end('go\n'));
          } else if (line.startsWith(BACKUP_SAYS)) {
            if (line === NONE_TAKEN) rmSync(beyond.earlier.file, { force: true });
            log(line.slice(BACKUP_SAYS.length));
          }
          else said.push(line);
        }
      });
      child.on('close', (status) => {
        child.stdin.end();
        resolve_(status);
      });
    });
    child.on('error', () => {});
    const unpacked = extractTar(child.stdout, parts);
    unpacked.catch(() => {});
    const status = await heard;
    if (status === 3 && refused !== null) throw new ExportRefusal(refused);
    if (status !== 0) throw new Error(`Collecting the site's parts failed (${status}): ${[...said, rest].join('\n').trim()}`);
    await unpacked;
    const held = withoutRelease === null ? holds : holds.filter((part) => part !== 'release');
    if (withoutRelease !== null) {
      if (held.length === 0) throw new ExportRefusal(`the release in use is not exported: ${withoutRelease}. Export it once that build is done`);
      log(`the archive leaves out the release in use: ${withoutRelease}`);
    }
    const collection = beyond ? await collectionIn(parts) : { kept: [] };
    const missing = partsMissing([...await partsIn(parts), ...collection.kept], { holds: held, whole: kind === 'whole' });
    if (missing.length > 0) throw new ExportRefusal(`the site's parts came back without ${missing.join(', ')}, which the archive cannot be without, so none is written. Export again`);
    return { held, withoutRelease, ...collection };
  },

  // What logs in, resets a login or opens something, taken out of the databases taken, and, where
  // `visitorsLeftOnServer`, visitors' data too, so that the service's copy is written anew once.
  async scrub({ folder, parts, visitorsLeftOnServer = false }) {
    const { sources } = readSiteDescriptionWithoutTakenComponents(siteDescriptionFileOf(folder));
    const archive = visitorsLeftOnServer ? 'scrubbed archive that leaves visitors\' data on the server' : 'scrubbed archive';
    const forgejo = scrubForgejoDatabase(join(parts, 'forgejo/forgejo.db'));
    if (forgejo.unknown.length > 0) throw unknownRefusal({ database: 'Forgejo\'s database', list: 'the scrub\'s list', unknown: forgejo.unknown, mayHold: 'a secret', archive, add: 'kept, emptied or with what holds a secret blanked' });
    const service = scrubServiceData(join(parts, 'service/service.sqlite'), { sources, visitorsLeftOnServer });
    if (service.unknown.length > 0) throw unknownRefusal({ database: 'the service\'s data', list: 'the service\'s list', unknown: service.unknown, mayHold: visitorsLeftOnServer ? 'a secret or visitors\' data' : 'a secret', archive, add: SERVICE_CLASSES });
  },

  // Visitors' data taken out of the copy of the service's data of a whole archive, as the service
  // forgets what it erases, so that no free page holds it (ADR 0044).
  async visitors({ parts }) {
    const { unknown } = leaveVisitorsOut(join(parts, 'service/service.sqlite'));
    if (unknown.length > 0) throw unknownRefusal({ database: 'the service\'s data', list: 'the service\'s list', unknown, mayHold: 'visitors\' data', archive: 'archive that leaves visitors\' data on the server', add: SERVICE_CLASSES });
  },
};

// Where the archive goes: `file`, or, where it names a folder or nothing, a file in that folder,
// or the current one, by the archive's own name; with `.age` after it where it is `locked`, a name
// given too, unless it ends so already. Refuses where it cannot be written, before a part of it is
// collected, for which the builds and the saves are held.
export async function targetOf(file, site, made, locked) {
  const target = await namedTarget(file, `${archiveName(site, made)}${locked ? LOCKED_EXTENSION : ''}`, locked);
  const into = dirname(target);
  try {
    await access(into, constants.W_OK | constants.X_OK);
  } catch (error) {
    throw new ExportRefusal(error.code === 'ENOENT' ? `the archive is to be written in ${into}, and there is no such folder` : `this account cannot write in ${into}, where the archive is to go. Name a file in a folder of its own, such as ${join(homedir(), basename(target))}, last on the command line`);
  }
  return target;
}
async function namedTarget(file, name, locked) {
  if (file === undefined) return resolve(name);
  if ((await stat(file).catch(() => null))?.isDirectory()) return resolve(file, name);
  const target = resolve(locked && !file.endsWith(LOCKED_EXTENSION) ? `${file}${LOCKED_EXTENSION}` : file);
  if (await stat(target).catch(() => null)) throw new ExportRefusal(`${target} exists already, and an export never writes over a file`);
  return target;
}

// Writes an archive of the site in `folder`, its Compose project's, and gives { file, manifest,
// withoutRelease, left }, the third, where it left out the release in use, why, else null.
// `holds`: ['site'], ['release'] or both. `kind`: `whole` or `scrubbed`, where the site is held.
// `visitorsLeftOnServer`: where the site is held, whether visitors' data stays out of the archive.
// `file`: where it goes, as targetOf() takes it. `lock`: where the site is held, { recipients } or
// { passphrase }, as writeArchive() takes it, or null where it is left unlocked; the release alone
// is never locked. `ofUpdate`: whether an update takes it for itself, as collectParts() takes it
// (src/backup/collect.js). `onHeld`: what runs while the saves are held, before Forgejo's data is copied.
// `log`: a line for whoever runs the command. `beyond`: of a whole archive left unlocked, with
// `visitorsLeftOnServer` not asked for, that another is to be made after, or is itself, as an update's
// two are: { earlier }, what the archive before it left, or null for the first, and `left` is then
// what this one leaves for the next (src/backup/beyond.js); the archive before goes at once where
// nothing of it is taken, and `lock` cannot be given.
export async function exportSite({ folder, file, holds, kind, visitorsLeftOnServer = false, lock = null, ofUpdate = false, beyond = null, docker = dockerOf({ folder }), made = new Date(), onHeld = async () => {}, log = () => {} }) {
  if (beyond && lock) throw new TypeError('An archive that another is made after, or is made after another, is left unlocked');
  const site = holds.includes('site');
  const project = docker.project();
  if (site) {
    const changes = await trackedChanges(folder);
    if (changes.length > 0) throw new ExportRefusal(`the site's folder has changes Git tracks and no commit holds, which an archive would leave out: ${changes.join(', ')}. Commit them, or set them aside, and export again`);
  }
  const target = await targetOf(file, project.site, made, Boolean(lock));
  // The parts, unlocked, every secret of a whole archive among them, which only its owner reads and
  // nothing leaves behind.
  const own = await ownFolder('konzilo-export-');
  const parts = join(own.folder, 'parts');
  const context = { folder, docker, parts, holds, kind, visitorsLeftOnServer, ofUpdate, beyond, onHeld, log };
  try {
    await mkdir(parts);
    log(`collecting the ${site ? (holds.includes('release') ? 'site and the release in use' : 'site') : 'release in use'} from the site's project`);
    const { held, withoutRelease, kept, madeOf } = await steps.parts(context);
    if (kind === 'scrubbed') log('taking every secret out');
    if (visitorsLeftOnServer) log('leaving visitors\' data, each form\'s submissions and the consent records, on the server');
    if (site && kind === 'scrubbed') await steps.scrub(context);
    else if (site && visitorsLeftOnServer) await steps.visitors(context);
    const listed = await partsIn(parts);
    log(`writing ${target}`);
    const described = {
      kind: site ? kind : 'release',
      holds: held,
      ...(site ? { visitorsLeftOnServer } : {}),
      site: project.site,
      made,
      core: site ? madeDataOf(folder, { core: coreVersion(), versions: () => ({ forgejo: forgejoVersions(join(parts, 'forgejo/forgejo.db')), service: serviceVersion(join(parts, 'service/service.sqlite')) }) }) : coreVersion(),
      forgejo: project.forgejo,
      hosts: project.hosts,
      instruction: instructionOf,
    };
    if (beyond) return { file: target, withoutRelease, ...await writeArchiveBeyond(target, { ...described, collected: { parts: listed, kept, madeOf }, earlier: beyond.earlier }) };
    const manifest = await writeArchive(target, { ...described, parts: listed, lock });
    return { file: target, manifest, withoutRelease };
  } finally {
    await own.remove();
  }
}
