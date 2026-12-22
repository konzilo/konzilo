// On a server, `konzilo import` and `konzilo restore` run at the release in use (ADR 0006, ADR
// 0013), whatever newer one is out, since a site is brought back most often when it is down, and by
// the release it is known to come up on; `konzilo update` takes a newer one afterwards. The command
// is handed to another release only where what it brings back, or the site, needs it, saying which
// and why, nothing changed before:
//
//   - the site's files name another, newer major than the release in use: to the newest of theirs;
//   - a site's folder takes an archive's files, which name another major (src/archive/import.js): to
//     the newest release of theirs;
//   - a later release than the one in use made what is brought back, whose data the one in use
//     cannot read: to the first release that reads it, which is the one that made it where the
//     address still lists that, of the major the site's files name, or its own where the folder takes
//     its files;
//   - the release in use did not come up on the site, as `konzilo start` recorded it after it was
//     taken so: to the one before it, else to the newest other of its major.
//
// Each is taken into the release store from the release address, each file checked against its
// signature, and records itself as the one in use once the command has passed. A release that did not
// come up on the site, as `konzilo update` or `konzilo start` recorded it, is passed over, since a
// command that takes a site's data in is no word to try it again; and while an update begun on the
// server has not finished, the command runs at the release in use, which the previous version is
// brought back by. The release a command is handed to runs as Konzilo's command runs it
// (src/launcher/main.js): its own command, on Node from its image on a server, with its Compose
// files; and it hands the command on only where what is brought back turns out to need another.

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { AddressSilence, listedReleases } from '../launcher/address.js';
import { HANDED, HOLDS_SITE, keyFileOf, runCommand } from '../launcher/main.js';
import { compareMajors, compareVersions, majorOf, releaseToTake, versionOf } from '../launcher/pick.js';
import { shellWord } from '../launcher/shell-word.js';
import { SignatureRefusal } from '../launcher/signatures.js';
import { LauncherRefusal, siteOf } from '../launcher/site.js';
import { commandOf, coreOf, failedReleases, FetchFailure, fetchRelease, nodeFromImage, holdRelease, recordFailed, recordUse, siteRecord, stored, storeOf } from '../launcher/store.js';
import { stashAsPatch } from '../archive/changes-aside.js';
import { restoreArguments, restoreRequest } from '../archive/command.js';
import { intoNewFolder } from '../archive/new-folder.js';
import { Refusal } from '../archive/refusal.js';
import { trackedChanges } from '../archive/site-repository.js';
import { coreVersion } from '../archive/version.js';
import { holdsOwnTemplates } from '../built-in-templates.js';
import { lastWords } from './refusals.js';
import { gitOf } from './site-git.js';
import { endUnfinishedUpdate } from './stopped-update.js';
import { unfinishedUpdate } from './update-mark.js';
import { way } from './way.js';

// What keeps a command from the release it is to be handed to, said in plain words, nothing of the
// site's changed.
export class HandOverRefusal extends Refusal {}

// The release of `major` the address `address` lists that `pick(versions)` gives of its releases but
// those of `failed`, no older than `notBefore` where it is given, taken into the store `store`,
// each file checked against the key `key`, in PEM, for a server where `server` is set: { version,
// passed }, `version` null where the address lists none, and `passed` those of `failed`, of the major
// and no older either, that `pick` would have given before it, or all of them where it gave none.
async function taken({ store, address, key, major, notBefore = null, failed = [], server = true, fetch }, pick) {
  const { releases } = await listedReleases({ address, store, maxAge: 0, fetch });
  const listed = releases.map((one) => one.version).filter((one) => majorOf(one) === major && versionOf(one).pre.length === 0 && (notBefore === null || compareVersions(one, notBefore) >= 0));
  const version = pick(listed.filter((one) => !failed.includes(one)));
  const passed = listed.filter((one) => failed.includes(one) && (version === null || pick([one, version]) === one)).sort(compareVersions);
  // Held from before it is there, so that another command's launcher does not remove it meanwhile.
  if (version !== null) {
    holdRelease(store, version);
    await fetchRelease({ store, release: releases.find((one) => one.version === version), key, server, fetch });
  }
  return { version, passed };
}

// Of the versions `listed`, of one major and none a pre-release, the newest, and the oldest, or null.
const newest = (listed) => releaseToTake({ releases: listed, major: null, inUse: null });
const oldest = (listed) => [...listed].sort(compareVersions)[0] ?? null;

// What is said of the releases `passed` as each is passed over.
const passedSaid = (passed) => `passing over ${passed.map((version) => `Konzilo ${version}`).join(' and ')}, which did not come up on this site`;

// taken(), or, where the release cannot be taken for a reason its words say, what `refused(error)`
// gives.
async function takenOr(given, pick, refused) {
  try {
    return await taken(given, pick);
  } catch (error) {
    if ([AddressSilence, FetchFailure, SignatureRefusal, LauncherRefusal].some((kind) => error instanceof kind)) return refused(error);
    throw error;
  }
}

// Each of these takes `given`: { store, address, key, failed, server, say, fetch }, the release
// store, the address, the key a release's files are checked against, in PEM, the releases that did
// not come up on the site, whether it is a server's, and what says a line.

// The newest release of `major`, the major the site's files name, no older than `running`, the
// release that runs the command, and none that did not come up, taken into the store: its version,
// or null where there is none but `running`, or it cannot be taken, which is said, so that the
// release in use runs.
export async function newerOfMajor({ major, running, say = () => {}, ...given }) {
  const found = await takenOr({ ...given, major, notBefore: running }, newest, (error) => {
    say(`${error.message}: running Konzilo ${running}, the release in use`);
    return null;
  });
  if (found === null) return null;
  const { version, passed } = found;
  const newer = version === running ? null : version;
  if (passed.length > 0) say(`${passedSaid(passed)}${newer === null ? `: running Konzilo ${running}, the release in use` : ''}`);
  return newer;
}

// The release a site is brought back at in place of `running`, the release in use, which did not
// come up on it: `before`, the one it ran before, where it is of the major `major` the site's files
// name and did come up, else the newest other of the major, taken into the store: { version, what,
// passed }, `what` it is, said, and `passed` the others that did not come up either, passed over;
// `version` null where there is none, and `unknown` why where that cannot be told, or it cannot be
// taken.
export async function releaseInstead({ store, major, running, before = null, failed = [], ...given }) {
  const other = { ...given, store, major, failed: [...failed, running] };
  const unknown = (error) => ({ version: null, unknown: error.message });
  if (before && majorOf(before) === major && !other.failed.includes(before)) {
    if (stored(store, before)) return { version: before, what: 'the one before it', passed: [] };
    const found = await takenOr(other, (listed) => (listed.includes(before) ? before : null), unknown);
    if (found.version || found.unknown) return { ...found, what: 'the one before it', passed: [] };
  }
  const { version, passed = [], unknown: why } = await takenOr(other, newest, unknown);
  return { version, what: `the newest other release of ${major}`, passed: passed.filter((one) => one !== running), ...(why ? { unknown: why } : {}) };
}

// The newest release of `major`, the major an archive's files name, which a server's site takes in
// place of its own, that is none that did not come up, taken into the store: its version, what is
// passed over said; a HandOverRefusal where there is none, or it cannot be taken.
export async function releaseForFiles({ major, what = 'archive', say = () => {}, ...given }) {
  const { version, passed } = await takenOr({ ...given, major }, newest, (error) => {
    throw new HandOverRefusal(`${error.message}, so nothing is taken`);
  });
  if (version === null) throw new HandOverRefusal(`the release address ${given.address} lists no release of ${major}${passed.length > 0 ? ` but ${passed.join(' and ')}, which did not come up on this site` : ''}, which the ${what}'s site files name as engines.konzilo in package.json, so nothing is taken`);
  if (passed.length > 0) say(passedSaid(passed));
  return version;
}

// The first release of `major` that reads the data the release `core` made, which `why` says that
// the release in use cannot read: `core` itself where the address lists it, else the one after it,
// that is none that did not come up, taken into the store: its version, what is passed over said; a
// HandOverRefusal, which opens with `why`, where there is none, or it cannot be taken. `what` is
// what is brought back, a backup or an archive.
export async function releaseForData({ major, core, why, what, say = () => {}, ...given }) {
  const { version, passed } = await takenOr({ ...given, major, notBefore: core }, oldest, (error) => {
    throw new HandOverRefusal(`${why}, and ${error.message}, so nothing is changed`);
  });
  if (version === null) throw new HandOverRefusal(`${why}, and the release address ${given.address} lists no release of ${major} from Konzilo ${core} on${passed.length > 0 ? ` but ${passed.join(' and ')}, which did not come up on this site` : ''}, so nothing is changed: bring back ${what} an earlier release made, or run it again once a later release is out`);
  if (passed.length > 0) say(passedSaid(passed));
  return version;
}

// The arguments `args` of `konzilo import` or `konzilo restore`, handed on by a run that may have
// made the project's volumes, empty, as the backup's program does as it first runs: with --replace,
// which takes them.
export const handedArgs = ([command, ...rest]) => [command, ...(rest.includes('--replace') ? [] : ['--replace']), ...rest];

// The option `--key` of a restore's arguments `args`, as it was given, for the commands to be typed
// before it, which check the same images.
const keyOf = (args) => args.flatMap((one, index) => (one === '--key' ? args.slice(index, index + 2) : one.startsWith('--key=') ? [one] : []));

// `konzilo` with `args`, as it is typed.
const typed = (...args) => ['konzilo', ...args].map(shellWord).join(' ');

// Runs the command `args` by the release `version` the store `store` holds, in `cwd`, with `env`
// and the release's own settings, KONZILO_RELEASE and KONZILO_CORE, and KONZILO_HANDED_ON, by which
// it hands the command on to no newer one, on Node from its image where `server` is set, by `run`,
// as runCommand() runs one, held in the store while it runs, with `held`, the open file that holds
// the site, where this process has it, so that the release holds the site too (site-hold.js): how
// it ended, { status, signal }.
export function handOver({ store, version, args, cwd, env, server = true, held = null, run = runCommand }) {
  const core = coreOf(store, version);
  holdRelease(store, version);
  return run({ node: server ? nodeFromImage(store, core) : process.execPath, command: commandOf(store, version), args, cwd, env: { ...env, KONZILO_RELEASE: version, KONZILO_CORE: core, KONZILO_HANDED_ON: '1', ...(held === null ? {} : { [HOLDS_SITE]: String(HANDED) }) }, held });
}

// The hand-over of one run of the command `args`, an import or a restore, in the site's folder
// `folder` with `env`, by the release `running`, each step said by `log`, `held()` the open file by
// which this process holds the site, or null; on a server, by a release Konzilo's command runs,
// rather than a checkout, and nothing of it elsewhere:
//
//   toFitting()       before anything is read, hands the command to another release than the one in
//                     use where the site's files name a newer major, or the one in use did not come
//                     up on the site: how it ended there, or null where this release goes on
//   files             what importSite() takes another release by: releaseOf(major), laterOf({ core,
//                     takesFiles, changedAlone, runs, snapshot }), `snapshot` the one a restore had
//                     chosen, and takingFiles()
//   toRelease(other)  hands the command to the release `other`, an OtherMajor or a LaterRelease,
//                     names, nothing changed yet: how it ended there
//   done(manifest, again)  records this release as the one in use, once the command has passed, and
//                     what it brought back, by its manifest and the arguments `again` that bring it
//                     back again, and ends an update begun on the server that
//                     has not finished, since the site is now what the archive or the backup held
export function commandHandOver({ folder, args, env = process.env, running = coreVersion(), log = () => {}, held = () => null, run = runCommand }) {
  const [command] = args;
  // What each brings back.
  const what = command === 'restore' ? 'backup' : 'archive';
  const onServer = existsSync(join(folder, 'server.env'));
  const released = onServer && Boolean(env.KONZILO_RELEASE);
  const store = storeOf(env);
  // Handed to this release, it holds itself too, should the one that handed it be ended.
  if (released && env.KONZILO_HANDED_ON) holdRelease(store, running);
  const taking = () => ({ store, address: env.KONZILO_RELEASE_ADDRESS, key: readFileSync(keyFileOf(env), 'utf8'), failed: failedReleases(store, folder), say: log });
  // What `take()` gives, a release that could not be taken for a reason of the launcher's own a
  // refusal of the hand-over's.
  const orRefused = async (take) => {
    try {
      return await take();
    } catch (error) {
      throw error instanceof LauncherRefusal ? new HandOverRefusal(`${error.message}, so nothing is taken`) : error;
    }
  };
  const to = async (version, handed) => {
    try {
      return await handOver({ store, version, args: handed, cwd: folder, env, held: held(), run });
    } catch (error) {
      if (!(error instanceof LauncherRefusal)) throw error;
      log(`${error.message}, so Konzilo ${version} cannot take the ${command}. Once that is put right, run:\n  ${['konzilo', ...handed].map(shellWord).join(' ')}`);
      return { status: 1, signal: null };
    }
  };
  return {
    async toFitting() {
      if (!released || env.KONZILO_HANDED_ON) return null;
      const begun = unfinishedUpdate(folder);
      if (begun) {
        log(`the update to Konzilo ${begun.version} begun on this server has not finished: running Konzilo ${running}, the release in use`);
        return null;
      }
      let major;
      let given;
      try {
        ({ major } = siteOf(folder));
        given = taking();
      } catch (error) {
        if (!(error instanceof LauncherRefusal)) throw error;
        log(`${error.message}: running Konzilo ${running}, the release in use`);
        return null;
      }
      if (compareMajors(major, majorOf(running)) > 0) {
        const newer = await newerOfMajor({ ...given, major, running });
        if (newer === null) return null;
        log(`the site's files name ${major}, another major than that of Konzilo ${running}, the release in use: Konzilo ${newer}, the newest release of ${major}, takes the ${command} from here`);
        return to(newer, args);
      }
      if (!given.failed.includes(running)) return null;
      const down = `Konzilo ${running}, the release in use, did not come up on this site`;
      const instead = await releaseInstead({ ...given, major, running, before: siteRecord(store, folder)?.before });
      if (instead.version === null) {
        const others = instead.passed.length > 0 ? ` but ${instead.passed.join(' and ')}, which did not come up on it either` : ' to take in its place';
        log(instead.unknown ? `${down}, and whether there is another release of ${major} to take in its place is not known: ${instead.unknown}: running it` : `${down}, and the release address lists no other release of ${major}${others}: running it`);
        return null;
      }
      if (instead.passed.length > 0) log(passedSaid(instead.passed));
      log(`${down}: Konzilo ${instead.version}, ${instead.what}, takes the ${command} from here`);
      return to(instead.version, args);
    },
    files: released ? {
      async releaseOf(major) {
        const version = await orRefused(() => releaseForFiles({ ...taking(), major, what }));
        const aside = compareVersions(version, running) < 0 ? await stashAsPatch(folder) : null;
        if (aside) throw new HandOverRefusal(`Konzilo ${version}, an earlier release than this, takes the ${what}, whose site files name ${major}, and it counts what git stash keeps as work of the folder's own, which it does not replace. Nothing is changed. ${aside}`);
        return version;
      },
      async laterOf({ core, takesFiles, changedAlone, runs, snapshot }) {
        const why = `the ${what} was made by Konzilo ${core}, whose data Konzilo ${running}, the release in use, cannot read`;
        const { major: named } = await orRefused(() => siteOf(folder));
        const major = majorOf(core);
        if (!takesFiles && major !== named) {
          const repository = gitOf(folder).remote() !== null;
          const developers = repository || holdsOwnTemplates(folder);
          // The refused command as it was asked, but a restore of the snapshot it had chosen, since any
          // backup taken meanwhile, an update's own among them, is newer.
          const again = typed(...(command === 'restore' ? restoreArguments({ ...restoreRequest(args.slice(1)), snapshot }) : args));
          const said = (what, ...commands) => new HandOverRefusal([
            `${why}, and the site's files name ${named}, another major than that of Konzilo ${core}, ${major}, so nothing is changed. ${way(what, ...commands, again)}`,
            ...(commands[0] === 'git stash' ? ['The changes come back by git stash pop'] : []),
            ...(runs && command === 'restore' ? [`The next backup at its time may let go of the snapshot ${snapshot}, so run them before it.`] : []),
          ].join('\n'));
          if (changedAlone.length > 0) throw said(`The ${what}'s own files would take the place of this folder's, which konzilo new-site made, but these have been changed by hand since: ${changedAlone.join(', ')}. To set those changes aside, and have the ${what}'s files taken, run:`, 'git stash');
          // A site that runs is updated to the major first, which takes its files too. One that does not
          // has it named in its files alone, by which the command is handed to a release of it: a start
          // would give it data of its own, and the update's backup of that would be the newest at the
          // site's destinations. It is named in the very commit an update by --major makes, which the
          // backup may be of; until the command is typed, no branch holds that.
          let steps;
          if (runs) steps = [typed('update', ...keyOf(args), ...(developers ? [] : ['--major', major]))];
          else if (repository) steps = ['git pull --ff-only'];
          else if (developers) steps = [];
          else {
            try {
              steps = [`git merge --quiet --ff-only ${gitOf(folder).writeMajor(major)}`];
            } catch (error) {
              // As where the folder is no repository.
              const anew = intoNewFolder(folder);
              throw said(`No commit can name ${major} in this folder's files: ${lastWords(error)}. If the ${what} is this site's, to ${anew.what}, run:`, ...anew.commands);
            }
          }
          const take = runs ? `take the site to ${major} first` : `name ${major} in the site's files, as engines.konzilo in package.json, so that the newest release of ${major} takes the ${command}`;
          const naming = `Once the site's developer has named ${major}${repository ? ' in its repository' : ''}, as engines.konzilo in package.json${repository ? '' : ', in a commit'}`;
          // Changes no commit holds, which stand in the way of each step before the last. A folder Git
          // cannot read has none to name.
          const changed = steps.length > 0 ? await trackedChanges(folder).catch(() => []) : [];
          if (changed.length > 0) throw said(`These files have been changed by hand too, in no commit${runs ? ', which an update refuses' : ''}: ${changed.join(', ')}. ${developers ? `${naming}, run this, which sets those changes aside:` : `To set those changes aside, and ${take}, run:`}`, 'git stash', ...steps);
          throw said(developers ? `${naming}, run:` : `To ${take}, run:`, ...steps);
        }
        return { version: await orRefused(() => releaseForData({ ...taking(), major, core, why, what: `${what === 'backup' ? 'a' : 'an'} ${what}` })), why };
      },
      // It has yet to come up on the site.
      takingFiles: () => recordUse(store, folder, running, { untried: true }),
    } : {},
    async toRelease(other) {
      log(`${other.message}: Konzilo ${other.version} takes the ${command} from here`);
      return to(other.version, handedArgs(args));
    },
    done(manifest, again) {
      if (released) recordUse(store, folder, running, { untried: true, brought: { by: command, core: manifest.core, again } });
      if (onServer) endUnfinishedUpdate(folder, { running, log, failed: (version) => recordFailed(store, folder, version) });
    },
  };
}
