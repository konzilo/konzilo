#!/usr/bin/env node
// The program of an update's trial beside the live site (ADR 0013), in a one-off container of the
// builder's image, `trial` in compose.yaml, which mounts what it reads of the live site, holds no
// credential and has a work volume of its own. The release the site runs starts it, by the Compose
// files and the image of the release to be tried, so that its commands and what they answer are kept
// for as long as an earlier release may update to this one:
//
//   room [first]   whether a trial has room, as JSON { refused }, why not, or null; with `first`,
//                  before the new version's images are fetched, which take room too
//   build          the trial build, as a line of JSON for each thing it has to say: { copied: true }
//                  once the live site's builds are let go, and last { result }, as trialBuild() of
//                  src/trial/build.js gives it with `refused`, why there was none though nothing is
//                  wrong with the new version, else null, and `what`, which refusal it is
//   hand-over      the pages of the trial that passed put in the live builder's work folder, which
//                  the container is given to write, for this alone, at /into
//   loads          the data sources whose modules cannot be loaded from the live site's own prepared
//                  code, as JSON, a list of names; by the release in use, so that what fails there
//                  already is not held against the new one
//   lost           whether the site's last build shows every post the trial proved, given on the
//                  standard input as JSON, a file and its version each: a JSON list of what it lost
//   hold           holds the saves for as long as it runs (src/backup/update-hold.js), and says
//                  `held` once it does
//
// `build` and `hold` end once their standard input does, so that neither outlives the command that
// started it, however that ended.

import { execFile } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { text } from 'node:stream/consumers';
import { promisify } from 'node:util';

import { commandTimeLimit } from '../src/arrangement.js';
import { nodeOptions } from '../src/build/command.js';
import { buildControl } from '../src/build/record.js';
import { siteCommands, siteFolderIn } from '../src/build/site-commands.js';
import { updateHold } from '../src/backup/update-hold.js';
import { prepareSiteCode } from '../src/site-code.js';
import { readSiteDescription } from '../src/site-description.js';
import { NotTried, trialBuild } from '../src/trial/build.js';
import { CopyRefused, pagesInUse } from '../src/trial/copy.js';
import { handOver } from '../src/trial/hand-over.js';
import { freeOn, noRoom, sizeOf } from '../src/trial/room.js';
import { unloadedSources } from '../src/trial/sources.js';
import { lostSince } from '../src/trial/verdict.js';

const run = promisify(execFile);
const LIVE = { work: '/live/work', control: '/live/control', public: '/live/public' };
const WORK = '/work';
const SITE = '/site';
// What the trial leaves for the hand-over: what its pages were made of, and when its copy was taken.
const RESULT = join(WORK, 'result.json');
// npm's words where the network or a registry failed it.
const NETWORK = /\b(?:ENOTFOUND|EAI_AGAIN|ETIMEDOUT|ECONNRESET|ECONNREFUSED|EHOSTUNREACH|ENETUNREACH|ERR_SOCKET_TIMEOUT|E5\d\d|E429)\b/;

const say = (value) => process.stdout.write(`${JSON.stringify(value)}\n`);
const described = (folder) => readSiteDescription(join(folder, 'site-description.json'));
const endWithInput = () => {
  process.stdin.on('close', () => process.exit(1));
  process.stdin.on('end', () => process.exit(1));
  process.stdin.resume();
};

const room = (first) => {
  const pages = pagesInUse(LIVE.public);
  return noRoom({
    first,
    copied: sizeOf(join(LIVE.work, 'source')) + sizeOf(siteFolderIn(LIVE.work)),
    release: pages === null ? 0 : sizeOf(pages),
    posts: Object.keys(buildControl(LIVE.control).record()?.posts ?? {}).length,
    ...freeOn(WORK),
  });
};

// The site's code prepared in the trial's work folder, NotTried where its packages could not be
// fetched, which says nothing of the new version.
const prepare = async (work, site) => {
  try {
    await prepareSiteCode(work, site);
  } catch (error) {
    if (NETWORK.test(String(error.stderr ?? ''))) throw new NotTried(String(error.stderr).trim().split('\n')[0]);
    throw error;
  }
};

// The editor's configuration, as the builder writes it at its start, in a folder of the trial's own,
// for an OAuth client there is none of.
const configure = () => {
  mkdirSync(join(WORK, 'admin-config'), { recursive: true });
  return run(process.execPath, ['/konzilo/bin/konzilo-cms.js', siteFolderIn(WORK), join(WORK, 'admin-config/config.json')], { env: { ...process.env, KONZILO_OAUTH_CLIENT: 'none' } });
};

const COMMANDS = {
  room: ([first]) => say({ refused: room(first === 'first') }),

  async build() {
    endWithInput();
    const refused = room(false);
    if (refused) return say({ result: { refused, what: 'room' } });
    process.env.NODE_OPTIONS = nodeOptions(process.env.NODE_OPTIONS);
    const limit = commandTimeLimit();
    const folder = siteFolderIn(WORK);
    let since = null;
    let result;
    try {
      result = await trialBuild({
        work: WORK,
        site: SITE,
        live: LIVE,
        env: process.env,
        limit,
        commands: siteCommands({ work: WORK, limit }),
        prepare,
        configure,
        describe: () => described(folder),
        sources: (site) => unloadedSources(site, folder),
        core: join(folder, 'node_modules/@kntnt/konzilo'),
        onCopied: () => {
          since = Date.now();
          say({ copied: true });
        },
        log: (words) => console.error(words),
      });
    } catch (error) {
      if (error instanceof NotTried) return say({ result: { refused: `the site's own packages could not be fetched for the trial build: ${error.message}`, what: 'packages' } });
      if (error instanceof CopyRefused) return say({ result: { refused: error.message, what: 'copy' } });
      if (error.code === 'ENOSPC') return say({ result: { refused: 'the server\'s disk filled as the trial build ran', what: 'room' } });
      throw error;
    }
    writeFileSync(RESULT, JSON.stringify({ made: result.made, since }));
    return say({ result: { refused: null, what: null, ...result } });
  },

  async 'hand-over'() {
    const { made, since } = JSON.parse(readFileSync(RESULT, 'utf8'));
    if (made !== null) await handOver({ work: WORK, to: '/into', made, since });
  },

  async loads() {
    const folder = siteFolderIn(LIVE.work);
    say((await unloadedSources(described(folder), folder)).map(({ source }) => source));
  },

  async lost() {
    say(lostSince(JSON.parse(await text(process.stdin)), buildControl(LIVE.control).record()));
  },

  async hold() {
    endWithInput();
    const hold = updateHold('/backup-control');
    process.on('exit', () => hold.release());
    for (const signal of ['SIGTERM', 'SIGINT']) process.on(signal, () => process.exit(0));
    hold.renew();
    setInterval(() => hold.renew(), 500);
    process.stdout.write('held\n');
  },
};

const [command, ...args] = process.argv.slice(2);
if (!Object.hasOwn(COMMANDS, command)) {
  console.error('usage: konzilo-trial room [first] | build | hand-over | loads | lost | hold');
  process.exit(2);
}
try {
  await COMMANDS[command](args);
  // What the site's own code left running is not waited for.
  if (command !== 'hold') process.stdout.write('', () => process.exit(0));
} catch (error) {
  console.error(`konzilo-trial: ${error.stack ?? error.message}`);
  process.exit(1);
}
