#!/usr/bin/env node
// The program of an update's trial beside the live site (ADR 0013), in a one-off container of the
// builder's image, `trial` in compose.yaml, which mounts what it reads of the live site, holds no
// credential and has a work volume of its own. The release the site runs starts it, by the Compose
// files and the image of the release to be tried, so that its commands and what they answer are kept
// for as long as an earlier release may update to this one:
//
//   room [first] [bytes]
//                  whether a trial has room, as JSON { refused, what, beside }: why not, and which
//                  refusal it is, or null; with `first`, before the new version's images are
//                  fetched, which take room too; `beside`, how much the update's backup takes of the
//                  same disk meanwhile, by the size of Forgejo's data, which the container is given
//                  to read, for this alone, at /live/forgejo; `bytes` is what the copies of the
//                  site's files take
//   build [bytes]  the trial build, `bytes` what is written beside it on the same disk meanwhile, as
//                  a line of JSON for each thing it has to say: { copied: true } once the live
//                  site's builds are let go; { waits }, said, for each thing that holds them that it
//                  waits for first, and for each thing whoever updates the site is to know, since
//                  that is what every release shows them as the trial goes; and last { result }, as
//                  trialBuild() of src/trial/build.js gives it with `refused`, why there was none
//                  though nothing is wrong with the new version, else null, and `what`, which
//                  refusal it is
//   hand-over      the pages of the trial that passed put in the live builder's work folder, which
//                  the container is given to write, for this alone, at /into
//   loads          the data sources whose modules cannot be loaded from the live site's own prepared
//                  code, as JSON, a list of names; by the release in use, so that what fails there
//                  already is not held against the new one
//   lacking        which of the addresses given on the standard input, as JSON, a list, the last build
//                  of the trial's own neither has nor answers, as JSON, a list
//   lost           whether the site's last build shows every post the trial proved, given on the
//                  standard input as JSON, as `build` gave it in `proven`: a JSON list of what it lost
//   claim          claims the site's builds for the update for as long as it runs (src/trial/claim.js), as
//                  a line of JSON for each thing it has to say: { waits } for each thing that holds them
//                  that it waits for, said, and then { taken: true }, or { refused }, why not. `claim
//                  <ms>`, as an update that was stopped is finished, waits that long at the most, and
//                  goes on all the same, { taken: true, despite }, what holds them still, said; and
//                  `claim <ms> past-purge`, where the purge's program does not run, at once past a purge
//   hold           holds the saves for as long as it runs, once the site's builds and backups are at
//                  rest (src/backup/update-holder.js): a line for each thing it waits for first, and
//                  `held` once it does, and then answers each line it is given by `whole`, or
//                  `broken` where the hold has not stood all the while
//
// `build`, `claim` and `hold` end once their standard input does, so that none outlives the command that
// started it, however that ended.

import { execFile } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { text } from 'node:stream/consumers';
import { promisify } from 'node:util';

import { commandTimeLimit } from '../src/arrangement.js';
import { holdWhileAsked } from '../src/backup/update-holder.js';
import { waitTeller } from '../src/backup/waiting.js';
import { nodeOptions } from '../src/build/command.js';
import { buildControl } from '../src/build/record.js';
import { siteCommands, siteFolderIn } from '../src/build/site-commands.js';
import { carryingWords } from '../src/refusals.js';
import { prepareSiteCode } from '../src/site-code.js';
import { readSiteDescription } from '../src/site-description.js';
import { lackingIn } from '../src/trial/addresses.js';
import { NotTried, trialBuild } from '../src/trial/build.js';
import { CopyRefused, pagesInUse } from '../src/trial/copy.js';
import { handOver } from '../src/trial/hand-over.js';
import { lostOn } from '../src/trial/lost.js';
import { backupBeside, endedForRoom, freeOn, noRoom, sizeOf } from '../src/trial/room.js';
import { unloadedSources } from '../src/trial/sources.js';
import { claimWhileAsked } from '../src/trial/claim.js';

const run = promisify(execFile);
const LIVE = { work: '/live/work', control: '/live/control', public: '/live/public', forgejo: '/live/forgejo' };
const WORK = '/work';
const SITE = '/site';
// What the trial leaves for the hand-over: what its pages were made of, and when its copy was taken.
const RESULT = join(WORK, 'result.json');
// npm's words where the network or a registry failed it.
const NETWORK = /\b(?:ENOTFOUND|EAI_AGAIN|ETIMEDOUT|ECONNRESET|ECONNREFUSED|EHOSTUNREACH|ENETUNREACH|ERR_SOCKET_TIMEOUT|E5\d\d|E429)\b/;

// With the words of each reason, which the release that asks may have none for (refusals.js).
const say = (value) => process.stdout.write(`${JSON.stringify(value, carryingWords)}\n`);
const described = (folder) => readSiteDescription(join(folder, 'site-description.json'));
const endWithInput = () => {
  process.stdin.on('close', () => process.exit(1));
  process.stdin.on('end', () => process.exit(1));
  process.stdin.resume();
};
// The standard input, which a signal that stops the program ends too.
const untilStopped = () => {
  const input = process.stdin.pipe(new PassThrough());
  for (const signal of ['SIGTERM', 'SIGINT']) {
    process.on(signal, () => {
      process.stdin.unpipe(input);
      input.end();
    });
  }
  return input;
};

const release = () => {
  const pages = pagesInUse(LIVE.public);
  return pages === null ? 0 : sizeOf(pages);
};
const room = ({ first = false, beside = 0, files = 0 } = {}) => noRoom({
  first,
  beside,
  copied: files + sizeOf(join(LIVE.work, 'source')) + sizeOf(siteFolderIn(LIVE.work)),
  release: release(),
  posts: Object.keys(buildControl(LIVE.control).record()?.posts ?? {}).length,
  ...freeOn(WORK),
});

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
  room(words) {
    const beside = backupBeside({ forgejo: sizeOf(LIVE.forgejo), release: release() });
    const files = Number(words.find((word) => /^\d+$/.test(word)) ?? 0);
    say({ refused: null, what: null, ...room({ first: words.includes('first'), beside, files }), beside });
  },

  async build([beside = '0']) {
    endWithInput();
    const cramped = room({ beside: Number(beside) });
    if (cramped) return say({ result: cramped });
    process.env.NODE_OPTIONS = nodeOptions(process.env.NODE_OPTIONS);
    // Twice the time the live builder gives a command, since the trial weighs half as much as it
    // while the processors are busy (compose.yaml).
    const limit = 2 * commandTimeLimit();
    const folder = siteFolderIn(WORK);
    let since = null;
    let result;
    const said = [];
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
        core: join(folder, 'node_modules/@konzilo/core'),
        onWait: waitTeller((waits) => say({ waits })),
        onCopied: () => {
          since = Date.now();
          say({ copied: true });
        },
        tell: (waits) => say({ waits }),
        log: (words) => {
          said.push(words);
          console.error(words);
        },
      });
    } catch (error) {
      if (error instanceof NotTried) return say({ result: { refused: `the site's own packages could not be fetched for the trial build: ${error.message}`, what: 'packages' } });
      if (error instanceof CopyRefused) return say({ result: { refused: error.message, what: 'copy' } });
      const short = endedForRoom({ said: [String(error.stack)], ...freeOn(WORK) });
      if (short) return say({ result: short });
      throw error;
    }
    // One that failed as the server ran out of room says nothing of the new version.
    const short = result.worse.length > 0 && endedForRoom({ said: [...said, JSON.stringify(result.worse)], ...freeOn(WORK) });
    if (short) return say({ result: short });
    writeFileSync(RESULT, JSON.stringify({ made: result.made, since }));
    return say({ result: { refused: null, what: null, ...result } });
  },

  async 'hand-over'() {
    const { made, since } = JSON.parse(readFileSync(RESULT, 'utf8'));
    if (made === null) return;
    await handOver({ work: WORK, to: '/into', control: LIVE.control, made, since });
  },

  async loads() {
    const folder = siteFolderIn(LIVE.work);
    say((await unloadedSources(described(folder), folder)).map(({ source }) => source));
  },

  async lacking() {
    say(lackingIn(pagesInUse(join(WORK, 'public')), JSON.parse(await text(process.stdin))));
  },

  async lost() {
    say(await lostOn(LIVE, JSON.parse(await text(process.stdin))));
  },

  async claim([atMost, past]) {
    await claimWhileAsked({ folder: LIVE.control, input: untilStopped(), say, ...(atMost === undefined ? {} : { within: Number(atMost), goesOn: true, purges: past !== 'past-purge' }) });
  },

  async hold() {
    await holdWhileAsked({ folder: '/backup-control', builds: LIVE.control, input: untilStopped(), say: (words) => process.stdout.write(`${words}\n`) });
  },
};

const [command, ...args] = process.argv.slice(2);
if (!Object.hasOwn(COMMANDS, command)) {
  console.error('usage: konzilo-trial room | build | hand-over | loads | lacking | lost | claim [ms [past-purge]] | hold');
  process.exit(2);
}
try {
  await COMMANDS[command](args);
  // What the site's own code left running is not waited for.
  process.stdout.write('', () => process.exit(0));
} catch (error) {
  console.error(`konzilo-trial: ${error.stack ?? error.message}`);
  process.exit(1);
}
