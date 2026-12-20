// On a server, `konzilo import` and `konzilo restore` run at the newest release of the major the
// site's files name (ADR 0006, ADR 0013), never an older one than the release in use: where the
// release address lists a newer one of it than the release that runs the command, it is taken into
// the release store, each file checked against its signature, and the command handed to it, which
// records it as the one in use once it has passed. And where a site's folder that follows no
// repository takes an archive's files, which name another major (src/archive/import.js), the
// newest release of theirs is taken first, the store forgets the release the folder ran, which ran
// no site of those files, and the command, having changed nothing of the project, is handed to it.
// The release a command is handed to runs as Konzilo's command runs it (src/launcher/main.js): its
// own command, on Node from its image on a server, with its Compose files.

import { AddressSilence, listedReleases } from '../launcher/address.js';
import { runCommand } from '../launcher/main.js';
import { releaseToTake } from '../launcher/pick.js';
import { SignatureRefusal } from '../launcher/signatures.js';
import { LauncherRefusal } from '../launcher/site.js';
import { commandOf, coreOf, FetchFailure, fetchRelease, forgetUse, nodeFromImage } from '../launcher/store.js';
import { Refusal } from '../archive/refusal.js';

// What keeps a command from the release it is to be handed to, said in plain words, nothing of the
// site's changed.
export class HandOverRefusal extends Refusal {}

// The newest release of `major` the address `address` lists, no older than `notBefore` where it is
// given, taken into the store `store`, each file checked against the key `key`, in PEM, for a
// server where `server` is set: its version, or null where the address lists none.
async function newest({ store, address, key, major, notBefore = null, server, fetch }) {
  const { releases } = await listedReleases({ address, store, maxAge: 0, fetch });
  const version = releaseToTake({ releases: releases.map((one) => one.version), major, inUse: notBefore });
  if (version === null) return null;
  if (version !== notBefore) await fetchRelease({ store, release: releases.find((one) => one.version === version), key, server, fetch });
  return version;
}

// A newer release of the site's major `major` than `running`, the release that runs the command,
// taken into the store: its version, or null where `running` is the newest of it, or the address
// does not answer, which `say` says, so that the release in use runs.
export async function newerOfMajor({ store, address, key, major, running, server = true, say = () => {}, fetch }) {
  try {
    const version = await newest({ store, address, key, major, notBefore: running, server, fetch });
    return version === running ? null : version;
  } catch (error) {
    if (error instanceof AddressSilence) {
      say(`${error.message}: running Konzilo ${running}, the release in use`);
      return null;
    }
    if (error instanceof FetchFailure || error instanceof SignatureRefusal || error instanceof LauncherRefusal) {
      say(`${error.message}: running Konzilo ${running}, the release in use`);
      return null;
    }
    throw error;
  }
}

// The newest release of `major`, the major an archive's files name, which a server's site whose
// folder follows no repository takes in place of its own, taken into the store, the store's record
// of what the folder `folder` ran forgotten: its version; a HandOverRefusal where there is none,
// or it cannot be taken, the record kept.
export async function releaseForFiles({ store, folder, address, key, major, server = true, fetch }) {
  let version;
  try {
    version = await newest({ store, address, key, major, server, fetch });
  } catch (error) {
    if (error instanceof AddressSilence || error instanceof FetchFailure || error instanceof SignatureRefusal || error instanceof LauncherRefusal) throw new HandOverRefusal(`${error.message}, so nothing is taken`);
    throw error;
  }
  if (version === null) throw new HandOverRefusal(`the release address, ${address} lists no release of ${major}, which the archive's site files name as engines.konzilo in package.json, so nothing is taken`);
  forgetUse(store, folder);
  return version;
}

// The arguments `args` of `konzilo import` or `konzilo restore`, handed on by a run that may have
// made the project's volumes, empty, as the backup's program does as it first runs: with --replace,
// which takes them.
export const handedArgs = ([command, ...rest]) => [command, ...(rest.includes('--replace') ? [] : ['--replace']), ...rest];

// Runs the command `args` by the release `version` the store `store` holds, in `cwd`, with `env`
// and the release's own settings, KONZILO_RELEASE and KONZILO_CORE, on Node from its image where
// `server` is set, by `run`, as runCommand() runs one: how it ended, { status, signal }.
export function handOver({ store, version, args, cwd, env, server = true, run = runCommand }) {
  const core = coreOf(store, version);
  return run({ node: server ? nodeFromImage(store, core) : process.execPath, command: commandOf(store, version), args, cwd, env: { ...env, KONZILO_RELEASE: version, KONZILO_CORE: core } });
}
