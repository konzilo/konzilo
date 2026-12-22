// `konzilo import` (ADR 0006): makes a site's Compose project, the one of the folder it is run in,
// the site an archive holds, under the importing machine's own settings, its hosts, ports and
// secrets. It reads the archive whole, unlocking it where it is locked, and refuses what it cannot
// take before it changes anything: an archive it cannot read or open (index.js, lock.js), one of
// the release alone, one of another site, told by the folder's commit against the archive's, a
// whole archive of a local copy on a host that is not one, and a project that holds data, unless
// told to replace it. On a server, a site's folder that holds nothing but what `konzilo new-site`
// made, as the install line makes one with no repository, and lacks the archive's commit, takes the
// archive's files in their place, which replaces no one's work, as a site is brought back onto a
// new server (ADR 0099); where they name another major than this release's, the import is handed to
// the newest release of theirs, and where a later release made the archive, to one that reads it,
// before anything is changed (src/update/hand-over.js). A site renamed
// on the move takes its new name, which its organisation in Forgejo takes too. Then each volume is
// filled by a step of its own, through a throwaway container with no network:
//
//   Forgejo's data   its database, each repository made bare from its bundle, its LFS objects,
//                    its pictures and, in a whole archive, its keys (forgejo-data.js); then
//                    Forgejo's own setup writes its settings and its database is brought up to
//                    date, and the instance's account takes this machine's instance password
//   the service's    its SQLite, which its first start brings up to date (src/service/store.js)
//   `state`          the seed's keys and the instance's token, in a whole archive; after a
//                    scrubbed one, the mark by which the seed's next start lets people in, who
//                    have no password (src/imported-people.js)
//   the release      made the one in use, so that the site answers before its first build
//
// No hook comes from the archive: Forgejo writes its own as it starts.

import { existsSync } from 'node:fs';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

import { holdsOwnTemplates } from '../built-in-templates.js';
import { SCRUBBED_IMPORT } from '../imported-people.js';
import { compareMajors, majorOf } from '../launcher/pick.js';
import { isLocalName } from '../local-names.js';
import { gitOf } from '../update/site-git.js';
import { way } from '../update/way.js';
import { changesAsPatch } from './changes-aside.js';
import { CARRIED, dockerOf, ended } from './compose-project.js';
import { folderTar } from './files.js';
import { forgejoVolume, IMPORT_FOLDER } from './forgejo-data.js';
import { readArchive } from './index.js';
import { intoNewFolder } from './new-folder.js';
import { ownFolder } from './own-folder.js';
import { ArchiveRefusal, Refusal } from './refusal.js';
import { archiveFiles, bundleHead, holdsCommit, holdsNewSiteAlone, madeByNewSite, takeArchiveFiles, trackedChanges } from './site-repository.js';
import { coreVersion } from './version.js';

// What an import will not do, said in plain words.
export class ImportRefusal extends Refusal {}

// An import that is to take the archive's files into a site's folder on a server, which name
// `major`, of which this release is not, and hands itself to `version`, the newest release of it to
// take, which the release store holds, nothing changed; `source` what the person gave, an archive or
// a backup.
export class OtherMajor extends Error {
  constructor({ major, version, source = 'archive' }) {
    super(`the ${source}'s site files name ${major}, another major than that of Konzilo ${coreVersion()}`);
    this.major = major;
    this.version = version;
  }
}

// An import of an archive a later release than this one made, which hands itself to `version`, a
// release that reads it, which the release store holds, nothing changed; `message` says why.
export class LaterRelease extends Error {
  constructor({ version, why }) {
    super(why);
    this.version = version;
  }
}

// An import that broke once it had begun to replace the project's data, so that the project holds
// neither what it held nor the archive's site whole: `step`, what it was doing, as its log said it.
export class ImportBroke extends Error {
  constructor(step, cause) {
    super(String(cause?.message ?? cause).trim(), { cause });
    this.step = step;
  }
}

// Forgejo's setup of the volume it is handed as a tar: its settings written as its first start
// writes them, with the archive's keys, its database brought up to date, and the instance's
// account given this machine's instance password, by Forgejo's own commands, as init.sh makes it.
// What it says goes where a failure is told.
const FORGEJO_SETUP = [
  'set -eu',
  'exec >&2',
  'cd /var/lib/gitea',
  'tar -x -f -',
  `for key in ${IMPORT_FOLDER}/keys/*; do if [ -e "$key" ]; then export "FORGEJO__$(basename "$key")__FILE=/var/lib/gitea/$key"; fi; done`,
  // Installed, as the project's own settings say at every start.
  'export FORGEJO__security__INSTALL_LOCK=true',
  '/usr/local/bin/docker-setup.sh',
  'forgejo migrate',
  `forgejo admin user change-password --username konzilo --password "$(cat ${IMPORT_FOLDER}/instance-password)" --must-change-password=false`,
  `rm -rf ${IMPORT_FOLDER}`,
].join('\n');

// The name the release in use takes, by the moment the archive was made, before any build's.
const releaseName = (made) => `${made.replaceAll(/[-:]/g, '')}-imported`;

// Hands what `from` holds, as a tar, to a throwaway container with `options`, and waits for it.
async function fill(docker, options, from, what) {
  const child = docker.start(options);
  child.stdout.resume();
  // The container's own failure says more than the pipe it broke.
  const [handed, done] = await Promise.allSettled([pipeline(Readable.from(folderTar(from)), child.stdin), ended(child, what)]);
  if (done.status === 'rejected') throw done.reason;
  if (handed.status === 'rejected') throw handed.reason;
}

// The steps that fill the volumes, with `context`: { docker, project, unpacked, work, manifest },
// `unpacked` the folder the archive was read into, and `work` the folder Forgejo's volume was made
// in.
export const steps = {
  async forgejo({ docker, project, work }) {
    await fill(docker, { image: project.images.forgejo, volumes: { [project.volumes['forgejo-data']]: '/var/lib/gitea' }, entrypoint: 'sh', command: ['-c', FORGEJO_SETUP] }, join(work, 'forgejo-data'), 'Making Forgejo\'s data');
  },

  async service({ docker, project, unpacked }) {
    await fill(docker, { image: project.images.core, volumes: { [project.volumes['service-data']]: '/service-data' }, command: ['tar', '-x', '-f', '-', '-C', '/service-data'] }, join(unpacked, 'service'), 'Putting the service\'s data back');
  },

  async state({ docker, project, unpacked }) {
    await fill(docker, { image: project.images.core, volumes: { [project.volumes.state]: '/state' }, command: ['sh', '-c', 'tar -x -f - -C /state && chmod -R go= /state'] }, join(unpacked, 'state'), 'Putting the seed\'s state back');
  },

  // The mark of a scrubbed import, by which the seed's next start lets in the people it brought.
  async scrubbed({ docker, project, work, manifest }) {
    const mark = join(work, 'state');
    await mkdir(mark);
    await writeFile(join(mark, SCRUBBED_IMPORT), `${manifest.made}\n`);
    await fill(docker, { image: project.images.core, volumes: { [project.volumes.state]: '/state' }, command: ['sh', '-c', 'tar -x -f - -C /state && chmod -R go= /state'] }, mark, 'Marking the import as scrubbed');
  },

  async release({ docker, project, unpacked, manifest }) {
    const name = releaseName(manifest.made);
    const script = `mkdir -p /public/releases/${name} && tar -x -f - -C /public/releases/${name} && node /konzilo/src/archive/in-container.js use-release ${name}`;
    await fill(docker, { image: project.images.core, volumes: { [project.volumes['site-public']]: '/public' }, command: ['sh', '-c', script] }, join(unpacked, 'release'), 'Putting the release in use back');
  },
};

// What refuses `manifest`, as read, for `project`, the importing folder's, or null. `bundled`:
// whether the folder holds the commit the archive's site repository is at, which tells the site
// the archive was made of from another, whatever either is named, or may take the archive's files.
// `changed`: the files changed by hand that alone keep a server's folder from taking them, and
// `aside` how they are set aside, for the words. `anew`: the way into a new folder, as
// intoNewFolder() gives it, where the site has no repository to clone, or null. An archive that
// names no host is no local copy's. `source`: what the person gave, an archive or a backup.
export function refusalOf(manifest, project, { bundled, changed = [], aside = 'Set those changes aside by git stash, which git stash pop brings back, and run it again', anew = null, source = 'archive' }) {
  if (!manifest.holds.includes('site')) return 'this archive holds the release in use alone, the site\'s published pages, and cannot be imported. Put release/pages on any static web host, as its README.md says';
  if (!bundled && changed.length > 0) return `this folder's site repository is not the one the ${source} was made of. The ${source}'s files would take the place of this folder's, which konzilo new-site made, but these have been changed by hand since: ${changed.join(', ')}. Nothing is changed. ${aside}`;
  if (!bundled) return `this folder's site repository is not the one the ${source} was made of: it lacks the commit the ${source}'s is at. ${anew ? `Nothing is changed. ${way(`If the ${source} is this site's, to ${anew.what}, run this, and then run it again:`, ...anew.commands)}` : source === 'backup' ? 'Nothing is changed. Restore it in a clone of that site\'s own repository' : 'Clone the archive\'s own, git clone site.bundle, and import it there'}`;
  if (manifest.kind === 'whole' && manifest.hosts.length > 0 && manifest.hosts.every(isLocalName) && !project.local) {
    return `this whole archive is of a local copy, whose passwords are in its site repository for anyone to read, and this site answers on ${project.hosts.join(', ')}, which is no local copy. Export the local copy scrubbed, so that people set new passwords here`;
  }
  return null;
}

// The release of the major `major` the import is handed to, where a server's site takes files of
// another major: none here, so the import is refused, having changed nothing.
const noRelease = async (major) => {
  throw new ImportRefusal(`the archive's site files name ${major}, of which this, Konzilo ${coreVersion()}, is no release, and nothing here takes the newest release of it: run this by Konzilo's command, konzilo, which does`);
};

// Imports the archive `file` into the Compose project of the site's folder `folder`, and gives its
// manifest. `unlock`: what opens it where it is locked, as readArchive() takes it. `replace`:
// whether a project that holds data is stopped and its volumes removed first. `keep`: the volumes,
// by their names in the project, that a replace leaves as they are, as a restore keeps the purges
// handed to the backup and not yet sent. `changing()`: what runs as it begins to change the
// project, once the archive is read and checked, as a restore marks itself unfinished. `source`:
// what the person gave, for the words, an archive, or a backup, which a restore reads as one.
// `releaseOf(major)`: on a server, where the site's folder is to take the archive's files, and they
// name another major than this release's, what takes the newest release of it into the release
// store, and gives its version, or refuses, so that the import is handed to it, by an OtherMajor,
// before anything is changed. `laterOf({ core, takesFiles, changedAlone, runs })`: likewise, of an
// archive the release `core` made, later than this one, whose data this one cannot read, `takesFiles`
// whether a server's site may take its files, `changedAlone` the files changed by hand that alone
// keep it from them, and `runs` whether anything of the project does: what takes a release that reads
// it into the store, and gives { version, why }, or refuses, so that the import is handed to it, by a
// LaterRelease; null where nothing does, and the archive is refused. `takingFiles()`: what runs as
// the folder is about to take the archive's files, of this release's major, as a server records the
// release that runs them. Throws an ImportBroke where it broke once it had begun to change the
// project.
export async function importSite({ folder, file, unlock, replace = false, keep = [], changing = () => {}, releaseOf = noRelease, laterOf = null, takingFiles = () => {}, source = 'archive', docker = dockerOf({ folder }), log = () => {} }) {
  const project = docker.project();
  // The archive unlocked, every secret in it, which only its owner reads and nothing leaves behind.
  const own = await ownFolder('konzilo-import-');
  const work = own.folder;
  try {
    const unpacked = join(work, 'archive');
    log(`reading ${file}`);
    // A server's site whose folder holds no one's work yet, whose files an archive's may replace; or
    // would, but for files changed by hand.
    const serversOwn = existsSync(join(folder, 'server.env')) && !holdsOwnTemplates(folder);
    const mayTakeFiles = async () => serversOwn && await holdsNewSiteAlone(folder);
    const changedAlone = async () => (serversOwn && await madeByNewSite(folder) ? trackedChanges(folder) : []);
    // The volumes of the project that hold data, refused unless they are to be replaced.
    const volumes = Object.values(project.volumes);
    const holding = () => {
      const existing = docker.existing(volumes);
      if (existing.length === 0 || replace) return existing;
      throw new ImportRefusal(`this site's Compose project, ${project.name}, holds data already, in ${existing.join(', ')}. Give --replace to stop it and replace its data with the archive's, or import into a project of its own`);
    };
    const runs = () => docker.compose('ps', '--services', '--status', 'running').trim() !== '';
    let manifest;
    try {
      manifest = await readArchive(resolve(file), { into: unpacked, core: coreVersion(), forgejo: project.forgejo, unlock });
    } catch (error) {
      if (!laterOf || !(error instanceof ArchiveRefusal) || error.core === null) throw error;
      // Asked here, since the release it is handed to is told to replace what is there.
      holding();
      throw new LaterRelease(await laterOf({ core: error.core, takesFiles: await mayTakeFiles(), changedAlone: await changedAlone(), runs: runs() }));
    }
    const bundle = join(unpacked, 'site.bundle');
    const site = manifest.holds.includes('site');
    const bundled = site && await holdsCommit(folder, await bundleHead(bundle, work));
    const takesFiles = site && !bundled && await mayTakeFiles();
    // An archive of an earlier major is handed to a release of it, as its files name it.
    const earlier = compareMajors(majorOf(manifest.core), majorOf(coreVersion())) < 0;
    // A server's site that does not run, of no repository, which a backup may be brought back to anew.
    const mayGoAnew = () => serversOwn && source === 'backup' && gitOf(folder).remote() === null && !runs();
    const refusal = refusalOf(manifest, project, { source, bundled: bundled || takesFiles, changed: site && !bundled && !takesFiles ? await changedAlone() : [], anew: site && !bundled && !takesFiles && mayGoAnew() ? intoNewFolder(folder) : null, ...(earlier ? { aside: changesAsPatch(folder, { source }) } : {}) });
    if (refusal) throw new ImportRefusal(refusal);
    const existing = holding();
    if (!project.instancePassword) throw new ImportRefusal('this site\'s Compose project names no instance password, instance-password, among its secrets');
    const instancePassword = await readFile(project.instancePassword, 'utf8').then((text) => text.trim(), () => null);
    if (!instancePassword) throw new ImportRefusal(`the instance password, ${project.instancePassword}, cannot be read. Put it there, and import again`);
    const forgejo = join(work, 'forgejo-data');
    await forgejoVolume(unpacked, forgejo, { site: { from: manifest.site, to: project.site } });
    await mkdir(join(forgejo, IMPORT_FOLDER), { recursive: true });
    await writeFile(join(forgejo, IMPORT_FOLDER, 'instance-password'), instancePassword);

    let archived = null;
    if (takesFiles) {
      archived = await archiveFiles(folder, bundle);
      const { major } = archived;
      if (major === null) throw new ImportRefusal(`the ${source}'s site files name no major of Konzilo, as engines.konzilo in package.json, so this folder, which follows no repository, cannot take them`);
      if (major !== majorOf(coreVersion())) throw new OtherMajor({ major, version: await releaseOf(major), source });
    }

    // Nothing of the project, or of the site's folder, is changed before this point.
    changing();
    let step;
    const doing = (what) => log(step = what);
    try {
      if (archived) {
        takingFiles();
        doing(`taking the site's files from the ${source}, at ${archived.commit.slice(0, 8)}, in place of this folder's, which follows no repository`);
        await takeArchiveFiles(folder, archived.commit);
      }
      if (existing.length > 0) {
        const kept = new Set(keep.map((name) => project.volumes[name]).filter(Boolean));
        doing(`stopping ${project.name} and removing its data${kept.size > 0 ? ` but ${[...kept].join(', ')}` : ''}`);
        if (kept.size === 0) {
          docker.compose('down', '--volumes', '--remove-orphans');
        } else {
          // The containers with what each holds of its own, and then the rest, the kept volumes left.
          docker.compose('rm', '--stop', '--force', '--volumes');
          docker.compose('down', '--remove-orphans');
        }
        for (const name of docker.existing(volumes)) if (!kept.has(name)) docker.removeVolume(name);
      }
      // A checkout's Compose file builds it; a release's names the image it pulls.
      if (project.builds) {
        doing('building the core\'s image');
        docker.compose('build', 'seed');
      }
      for (const volume of CARRIED) docker.createVolume(project.name, volume, project.volumes[volume]);
      const context = { docker, project, unpacked, work, manifest };
      doing('making Forgejo\'s data');
      await steps.forgejo(context);
      doing('putting the service\'s data back');
      await steps.service(context);
      if (manifest.kind === 'whole') {
        doing('putting the seed\'s state back');
        await steps.state(context);
      } else {
        doing('marking the import as scrubbed');
        await steps.scrubbed(context);
      }
      if (manifest.holds.includes('release')) {
        doing('putting the release in use back');
        await steps.release(context);
      }
    } catch (error) {
      throw new ImportBroke(step, error);
    }
    return manifest;
  } finally {
    await own.remove();
  }
}
