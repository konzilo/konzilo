// On a server, `konzilo import` and `konzilo restore` run at the newest release of the major the
// site's files name (ADR 0006, ADR 0013), never an older one than the release in use: where the
// release address lists a newer one of it than the release that runs the command, it is taken into
// the release store, each file checked against its signature, and the command handed to it, which
// records it as the one in use once it has passed. A release that did not come up on the site, as
// `konzilo update` recorded it, is passed over, since a command that takes a site's data in is no
// word to try it again; and while an update begun on the server has not finished, the command runs
// at the release in use, which the previous version is brought back by.
//
// Where a site's folder takes an archive's files, which name another major (src/archive/import.js),
// the command is handed to the newest release of theirs before anything is changed; that release
// takes the files, and is recorded as the one in use as it does. The release a command is handed to
// runs as Konzilo's command runs it (src/launcher/main.js): its own command, on Node from its image
// on a server, with its Compose files; and it hands the command on to no newer one of its major,
// having been chosen as the newest.

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { AddressSilence, listedReleases } from '../launcher/address.js';
import { keyFileOf, runCommand } from '../launcher/main.js';
import { compareVersions, majorOf, releaseToTake } from '../launcher/pick.js';
import { SignatureRefusal } from '../launcher/signatures.js';
import { LauncherRefusal, siteOf } from '../launcher/site.js';
import { commandOf, coreOf, failedReleases, FetchFailure, fetchRelease, nodeFromImage, recordUse, storeOf } from '../launcher/store.js';
import { Refusal } from '../archive/refusal.js';
import { coreVersion } from '../archive/version.js';
import { HANDED, HOLDS_SITE } from './site-lock.js';
import { endUnfinishedUpdate, unfinishedUpdate } from './update.js';

// What keeps a command from the release it is to be handed to, said in plain words, nothing of the
// site's changed.
export class HandOverRefusal extends Refusal {}

// Whether `error` is why a release could not be taken, which its words say: the address silent, a
// file that did not come or does not check, or a release that is not what it says.
const untaken = (error) => [AddressSilence, FetchFailure, SignatureRefusal, LauncherRefusal].some((kind) => error instanceof kind);

// The newest release of `major` the address `address` lists but those of `failed`, no older than
// `notBefore` where it is given, taken into the store `store`, each file checked against the key
// `key`, in PEM, for a server where `server` is set: { version, passed }, `version` null where the
// address lists none, and `passed` those of `failed` that are newer, or all it lists of the major.
async function newest({ store, address, key, major, notBefore = null, failed = [], server, fetch }) {
  const { releases } = await listedReleases({ address, store, maxAge: 0, fetch });
  const listed = releases.map((one) => one.version);
  const version = releaseToTake({ releases: listed.filter((one) => !failed.includes(one)), major, inUse: notBefore });
  const passed = listed.filter((one) => failed.includes(one) && majorOf(one) === major && (version === null || compareVersions(one, version) > 0)).sort(compareVersions);
  if (version !== null && version !== notBefore) await fetchRelease({ store, release: releases.find((one) => one.version === version), key, server, fetch });
  return { version, passed };
}

// What is said of the releases `passed` as each is passed over.
const passedSaid = (passed) => `passing over ${passed.map((version) => `Konzilo ${version}`).join(' and ')}, which did not come up on this site`;

// A newer release of the site's major `major` than `running`, the release that runs the command,
// that is none of `failed`, those that did not come up on the site, taken into the store: its
// version, or null where there is none, or it cannot be taken, which `say` says, so that the release
// in use runs.
export async function newerOfMajor({ store, address, key, major, running, failed = [], server = true, say = () => {}, fetch }) {
  try {
    const { version, passed } = await newest({ store, address, key, major, notBefore: running, failed, server, fetch });
    const newer = version === running ? null : version;
    if (passed.length > 0) say(`${passedSaid(passed)}${newer === null ? `: running Konzilo ${running}, the release in use` : ''}`);
    return newer;
  } catch (error) {
    if (!untaken(error)) throw error;
    say(`${error.message}: running Konzilo ${running}, the release in use`);
    return null;
  }
}

// The newest release of `major`, the major an archive's files name, which a server's site takes in
// place of its own, that is none of `failed`, taken into the store: its version, what is passed over
// said by `say`; a HandOverRefusal where there is none, or it cannot be taken.
export async function releaseForFiles({ store, address, key, major, failed = [], server = true, say = () => {}, fetch }) {
  let found;
  try {
    found = await newest({ store, address, key, major, failed, server, fetch });
  } catch (error) {
    if (untaken(error)) throw new HandOverRefusal(`${error.message}, so nothing is taken`);
    throw error;
  }
  const { version, passed } = found;
  if (version === null) throw new HandOverRefusal(`the release address ${address} lists no release of ${major}${passed.length > 0 ? ` but ${passed.join(' and ')}, which did not come up on this site` : ''}, which the archive's site files name as engines.konzilo in package.json, so nothing is taken`);
  if (passed.length > 0) say(passedSaid(passed));
  return version;
}

// The arguments `args` of `konzilo import` or `konzilo restore`, handed on by a run that may have
// made the project's volumes, empty, as the backup's program does as it first runs: with --replace,
// which takes them.
export const handedArgs = ([command, ...rest]) => [command, ...(rest.includes('--replace') ? [] : ['--replace']), ...rest];

// Runs the command `args` by the release `version` the store `store` holds, in `cwd`, with `env`
// and the release's own settings, KONZILO_RELEASE and KONZILO_CORE, and KONZILO_HANDED_ON, by which
// it hands the command on to no newer one, on Node from its image where `server` is set, by `run`,
// as runCommand() runs one, with `held`, the open file that holds the site, where this process has
// it, so that the release holds the site too (site-lock.js): how it ended, { status, signal }.
export function handOver({ store, version, args, cwd, env, server = true, held = null, run = runCommand }) {
  const core = coreOf(store, version);
  return run({ node: server ? nodeFromImage(store, core) : process.execPath, command: commandOf(store, version), args, cwd, env: { ...env, KONZILO_RELEASE: version, KONZILO_CORE: core, KONZILO_HANDED_ON: '1', ...(held === null ? {} : { [HOLDS_SITE]: String(HANDED) }) }, held });
}

// The hand-over of one run of the command `args`, an import or a restore, in the site's folder
// `folder` with `env`, by the release `running`, each step said by `log`, `held()` the open file by
// which this process holds the site, or null; on a server, by a release
// Konzilo's command runs, rather than a checkout, and nothing of it elsewhere:
//
//   toNewest()        hands the command to a newer release of the site's major, where one is to be
//                     taken: how it ended there, or null where this release goes on
//   files             what importSite() takes the archive's files by: releaseOf(major) and
//                     takingFiles()
//   toMajor(other)    hands the command to the release `other`, an OtherMajor, names, nothing
//                     changed yet: how it ended there
//   done()            records this release as the one in use, once the command has passed, and ends
//                     an update begun on the server that has not finished, since the site is now
//                     what the archive or the backup held
export function commandHandOver({ folder, args, env = process.env, running = coreVersion(), log = () => {}, held = () => null, run = runCommand }) {
  const [command] = args;
  const onServer = existsSync(join(folder, 'server.env'));
  const released = onServer && Boolean(env.KONZILO_RELEASE);
  const store = storeOf(env);
  const taking = () => ({ store, address: env.KONZILO_RELEASE_ADDRESS, key: readFileSync(keyFileOf(env), 'utf8'), failed: failedReleases(store, folder), say: log });
  const to = async (version, handed) => {
    try {
      return await handOver({ store, version, args: handed, cwd: folder, env, held: held(), run });
    } catch (error) {
      if (!(error instanceof LauncherRefusal)) throw error;
      log(`${error.message}, so Konzilo ${version} cannot take the ${command}: run konzilo ${handed.join(' ')} again once that is put right`);
      return { status: 1, signal: null };
    }
  };
  const recordRunning = () => recordUse(store, folder, running);
  return {
    async toNewest() {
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
      const newer = await newerOfMajor({ ...given, major, running });
      if (newer === null) return null;
      log(`Konzilo ${newer}, the newest release of ${major}, takes the ${command} from here`);
      return to(newer, args);
    },
    files: released ? {
      async releaseOf(major) {
        try {
          return await releaseForFiles({ ...taking(), major });
        } catch (error) {
          throw error instanceof LauncherRefusal ? new HandOverRefusal(`${error.message}, so nothing is taken`) : error;
        }
      },
      takingFiles: recordRunning,
    } : {},
    async toMajor(other) {
      log(`${other.message}: Konzilo ${other.version} takes the ${command} from here`);
      return to(other.version, handedArgs(args));
    },
    done() {
      if (released) recordRunning();
      if (onServer) endUnfinishedUpdate(folder, { running, log });
    },
  };
}
