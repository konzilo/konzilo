// What a developer's command does in Konzilo's image in its copy of the site's code (ADR 0011): makes
// the copy, in the command's work folder, and builds the site's pages or runs a script of the site's
// own there, what that wrote given back to the site's folder (bin/konzilo-develop.js). Several commands
// may be in the one copy at a time (shared-copy.js): none makes it while a run is ending, and each
// gives back only what it can tell for its own.

import { cpSync, rmSync } from 'node:fs';
import { join } from 'node:path';

import { holdsOwnTemplates, templateEntries } from '../built-in-templates.js';
import { openFolder, openFolders } from '../open-folders.js';
import { prepareSiteCode } from '../site-code.js';
import { isContent, layDemoContent } from './demo-in-copy.js';
import { demoIn, sumOf } from './demo-laid.js';
import { runRequest } from './develop.js';
import { askedToEnd, statusBy } from './ending.js';
import { clearParts, entriesOf, giveBack, standingOf } from './give-back.js';
import { astroIn } from './in-image.js';
import { saidInTheWay } from './in-the-way.js';
import { runScript } from './script-end.js';
import { sharedCopy } from './shared-copy.js';

// The copy in the work folder `work`.
export const copyIn = (work) => join(work, 'site');

// That the copy could not be made, said in plain words.
export class CopyNotReady extends Error {}

// Makes the copy in `work` from the site's folder `site` as it now is, for the command whose part in it
// is `shared` (shared-copy.js), a file gone from the site gone from the copy, with nothing of an earlier
// build's in it. Gives { stood, laid, demo, before }: how the site's files stood, as standingOf() gives
// them; the entries the copy holds that are not the site's, Konzilo's built-in templates where the site
// has none of its own; what layDemoContent() gives of the demo content, laid in where the site has no
// content of its own and `origin`, where given, is a local copy's (demo-in-copy.js); and the copy's
// entries, as entriesOf() gives them. The first and last where `gives` is set alone, since only a run
// compares by them. A CopyNotReady where it could not be made.
export function makeCopy(work, site, shared, { gives = false, origin } = {}) {
  return shared.makes(async (killed) => {
    clearParts(site, killed);
    const stood = gives ? standingOf(site) : null;
    openFolder(copyIn(work));
    // What Astro has made in `.astro` a dev server beside reads for every page.
    for (const built of shared.met().followed ? ['dist'] : ['dist', '.astro']) {
      openFolders(join(copyIn(work), built));
      rmSync(join(copyIn(work), built), { recursive: true, force: true });
    }
    await prepareSiteCode(work, site, { content: true });
    const demo = layDemoContent(work, site, { origin });
    return { stood, laid: holdsOwnTemplates(site) ? [] : templateEntries(), demo, before: gives ? entriesOf(copyIn(work)) : null };
  }).catch((error) => {
    throw new CopyNotReady(`the site's code could not be made ready: ${error.message}`, { cause: error });
  });
}

// Builds the site's pages by `builds`, Astro's build with `args`, in the copy in `work` of the site's
// folder `site`, in the environment `env`, and gives them back to its `dist/`: the exit status.
export async function buildInCopy(args, { work, site, env, log, builds = astroIn }) {
  const shared = sharedCopy(work, { what: 'konzilo build', log });
  const { demo } = await makeCopy(work, site, shared, { origin: env.KONZILO_ORIGIN });
  demo.said.forEach(log);
  const status = await builds(copyIn(work), 'build', args, env);
  if (status !== 0) return status;
  await shared.ending();
  const { since } = shared.met();
  if (since !== null) {
    log(`did not write the site's pages into its dist/, left as it is, since ${since} made the same copy of the site's code ready again while they were built, and some may lack: run konzilo build again`);
    return 1;
  }
  rmSync(join(site, 'dist'), { recursive: true, force: true });
  cpSync(join(copyIn(work), 'dist'), join(site, 'dist'), { recursive: true });
  log('wrote the site\'s pages into its dist/');
  shared.leaves();
  return 0;
}

// Runs the site's own script that `args` ask for, as `konzilo run <args>` does, in the copy in `work`
// of the site's folder `site`, in the environment `env`, and gives back what it wrote: its exit status,
// or 1 where the script gave 0 and not all it did is given back, or may not be, since another command
// has made the copy again. A signal ends the script, once it has had its time, and a second one ends it
// at once; what it wrote is given back all the same, until a
// third ends this process too. `log(line)` says what a person is told, `terminal` is whether the
// script's streams are a terminal's, `saidAfter` is giveBack()'s own, and `more` runScript()'s.
export async function runInCopy(args, { work, site, env, log, terminal = process.stdout.isTTY === true, saidAfter, ...more }) {
  const { script, rest } = runRequest(args, site);
  const copy = copyIn(work);
  const shared = sharedCopy(work, { what: `konzilo run ${script}`, writes: true, log });
  const { stood, laid, demo, before } = await makeCopy(work, site, shared, { gives: true, origin: env.KONZILO_ORIGIN });
  const shown = new Map(demo.files.map((path) => [path, sumOf(join(copy, path))]));
  if (demo.said.length > 0) log(`the site's folder has no content/, so ${script} finds the demo content there, which is not given back`);
  if (demo.why !== null) log(`the site's folder has no content/, and ${script} finds no demo content there either: ${demo.why}`);
  const asked = askedToEnd({
    terminal,
    third() {
      log(`ended before all that ${script} wrote was given back to the site's folder`);
      process.exit(statusBy(asked.by ?? 'SIGTERM'));
    },
  });
  asked.first.then(() => shared.ending());
  const status = await runScript(copy, script, rest, env, { asked, terminal, log, ...more });
  const still = await shared.ending();
  const lasts = (count) => log(`giving back to the site's folder what ${script} did to ${count} files${asked.hurried ? '; press Ctrl-C again to leave out the rest' : ''}`);
  // Whose script may be in the middle of a file that is new there.
  const working = alone(shared.met()) ? [] : shared.working();
  // Another command may have laid in more of the demo content since, as from a site's own that has changed.
  const { given, left, kept, links, failed, fictions, ...names } = await giveBack({ copy, site, before, stood, laid, demo: new Map([...demoIn(work).map((path) => [path, null]), ...shown]), id: shared.id, sole: () => alone(shared.met()), still, followed: shared.met().followed, lasts, saidAfter });
  if (given.length > 0) {
    log(working.length === 0
      ? `gave back to the site's folder what ${script} wrote, changed or removed: ${given.join(', ')}`
      : `gave back to the site's folder what was new in the copy of its code: ${given.join(', ')}; ${working.join(' and ')} still ${working.length > 1 ? 'work' : 'works'} there, so that some of it may be ${working.length > 1 ? 'theirs' : 'its'}, and not whole yet`);
  }
  const met = shared.met();
  // The copy was then made as the site's folder is, which leaves nothing there to tell what is lost by.
  if (met.since !== null) log(`${met.since} made the same copy of the site's code ready again while ${script} ran, so that what ${script} had written, changed or removed by then may be lost: run it again`);
  if (left.length > 0) log(leftSaid(script, met, left));
  if (kept.length > 0) log(`${script}, or a konzilo dev that worked in the same copy of the site's code, took these out of it, and they are still in the site's folder; if ${script} was meant to remove them, remove them there yourself, or end konzilo dev and run ${script} again: ${kept.join(', ')}`);
  const inTheWay = saidInTheWay(script, names);
  inTheWay.forEach(log);
  if (links.length > 0) log(`did not give back these links, which ${script} made, changed or removed, since konzilo run gives back files alone: ${links.join(', ')}`);
  for (const { path, why } of failed) log(`could not give back ${path}: ${why}`);
  // A demo post it changed cannot be told from a post of the site's own by the same name, so that whoever
  // ran it says which. The copy that another command has made since tells nothing of either.
  const lacks = met.since === null && fictions.length > 0;
  if (lacks) log(fictionsSaid(script, met, fictions, given.some(isContent)));
  shared.leaves();
  return status === 0 && (met.since !== null || lacks || left.length + kept.length + inTheWay.length + links.length + failed.length > 0) ? 1 : status;
}

const alone = ({ beside, since }) => beside.length === 0 && since === null;

// What is said of the files `fictions` of the demo content, which `script`, or another it `met` in the copy,
// has changed; `starts`: whether the site has got content of its own by the run, of which they may be a
// part that is missing.
function fictionsSaid(script, met, fictions, starts) {
  const whose = [script, ...met.beside].join(' or ');
  const helps = starts
    ? `the site has content of its own now, so run ${script} again to have these too`
    : `if ${script} is to write the site's first content, make an empty folder content/ in the site's folder, and run ${script} again`;
  return `did not give back what ${whose} changed of the demo content, which is none of the site's; ${helps}: ${fictions.join(', ')}`;
}

// What is said of the files `left`, which `script` did something to that is not given back, and why,
// where the commands it `met` in the copy have not been said to have made it again.
function leftSaid(script, met, left) {
  const did = `did not give back what ${script} changed or removed of these, left in the site's folder as they are`;
  let why = '';
  if (alone(met)) why = `, since they were changed there while ${script} ran; run it again`;
  else if (met.since === null) why = `, since ${met.beside.join(' and ')} worked in the same copy of the site's code; run ${script} again once no other script of the site's runs`;
  return `${did}${why}: ${left.join(', ')}`;
}
