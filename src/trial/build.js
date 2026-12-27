// The trial build of an update (ADR 0013): the new version builds a copy of the live site beside it,
// as its builder would build the site itself, by the very same build (src/build/build.js), and the
// verdict says whether the site is any the worse for it (verdict.js). It reaches nothing of the live
// site's but the copy (copy.js) and holds no credential: what a build asks Forgejo for, the source,
// who pushed what and who is an Admin, is as the live site's last build read it; what the migration
// steps change is written into the copy alone; and nothing is pushed, indexed or shown to anyone.

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { isLaunched } from '../astro/tag-manager.js';
import { settleAstroCache, siteBuild } from '../build/build.js';
import { buildControl } from '../build/record.js';
import { releases } from '../build/release.js';
import { contentRepository, sourceRepository } from '../build/repositories.js';
import { forgejoRoles } from '../build/roles.js';
import { rolesFolderOf } from '../build/roles-folder.js';
import { codeOf, contentFolderIn, homeIn, siteFolderIn } from '../build/site-commands.js';
import { contentSteps, intakeCheck } from '../build/steps.js';
import { holdsOwnTemplates } from '../built-in-templates.js';
import { adminPaths } from '../format/admin-path.js';
import { POST_IDS_FILE } from '../format/write.js';
import { INSTANCE_ACCOUNT } from '../forgejo.js';
import { formerPackages } from '../former-packages.js';
import { formerStyles } from '../former-styles.js';
import { stepRunner } from '../migrations/steps.js';
import { addressesIn, answersIn, rulesIn } from './addresses.js';
import { copyLive, pagesInUse } from './copy.js';
import { provenIn, verdictOn } from './verdict.js';

// Nothing a trial runs may reach Forgejo, so its Git is given no address and no credential.
const NOWHERE = 'file:///nowhere';

// The version Git gives a file that holds `text`, in the repository whose commit `commit` is, by the
// hash that repository names what it holds by.
const versionOf = (text, commit) => createHash(commit.length === 64 ? 'sha256' : 'sha1').update(`blob ${Buffer.byteLength(text)}\0`).update(text).digest('hex');

// Writes what the migration steps changed into the copy's checkout, uncommitted, so that the build
// reads it in place of what the live site's source holds, and who last changed each file stays
// as its history has it; as intakeCheck() of src/build/steps.js reads them. `left(path, text, before)`
// is told of each, `before` its version until then, null for a new one.
const intoCopy = (folder, left) => async ({ files }) => {
  for (const { path, text, sha } of files) {
    mkdirSync(dirname(join(folder, path)), { recursive: true });
    writeFileSync(join(folder, path), text);
    left(path, text, sha);
  }
  return { saved: true };
};

// The ID of the post the page for addresses not found is made of, by the intake's ledger in the
// content folder of `work`, or null.
function notFoundPostIn(work) {
  const ledger = join(contentFolderIn(work), POST_IDS_FILE);
  return existsSync(ledger) ? JSON.parse(readFileSync(ledger, 'utf8')).chosen?.notFound ?? null : null;
}

// Builds the copy in `work` as the builder of the version this runs in builds the site: gives
// { record, versions, stepped }, the build's record, the version of each file of the source, by its
// path, as it was before the migration steps, and of each they changed, as they left it. `commands`:
// { intake, astro }, as siteCommands() gives them. `described`: the site description of the prepared
// code. `builtIn`: whether that is Konzilo's, the site running the built-in templates. `code`: what
// names that code. `gitCommand`: what runs Git.
async function builtFrom({ work, env, limit, commands, described, builtIn, code, gitCommand, now, warn }) {
  const access = { user: '', token: '', home: homeIn(work) };
  const given = gitCommand ? { command: gitCommand } : {};
  const checkout = sourceRepository({ remote: NOWHERE, folder: join(work, 'source'), access, ...given });
  const head = await checkout.head();
  const source = { ...checkout, refresh: async () => head };
  const content = { ...contentRepository({ remote: NOWHERE, folder: contentFolderIn(work), access, ...given }), push: async () => {} };
  const known = forgejoRoles({ forgejo: NOWHERE, repository: '/', token: '', instance: INSTANCE_ACCOUNT, folder: rolesFolderOf(work) }).held();
  const roles = { held: () => known, read: async () => known };
  settleAstroCache(siteFolderIn(work));
  const stepped = {};
  const steps = contentSteps({
    runner: stepRunner({ siteFolder: siteFolderIn(work), limit }),
    site: () => described,
    check: intakeCheck({ source, content, roles, intake: commands.intake, folder: join(work, 'steps-check') }),
    save: intoCopy(source.folder, (path, text, before) => {
      const version = versionOf(text, head);
      if (version !== before) stepped[path] = version;
    }),
    builtIn,
    warn,
  });
  const build = siteBuild({
    site: env.KONZILO_SITE,
    origin: env.KONZILO_ORIGIN,
    launched: isLaunched(env),
    code,
    source,
    content,
    roles,
    control: buildControl(join(work, 'control')),
    live: releases(join(work, 'public')),
    intake: commands.intake,
    astro: commands.astro,
    adminPaths: adminPaths(described),
    steps,
    now,
    warn,
  });
  const record = await build();
  return { record, versions: await checkout.versions(), stepped };
}

// The site's packages could not be fetched, which is the network's fault and none of the version's:
// nothing is known of the new version, and the update may be tried again as it is.
export class NotTried extends Error {}

// A step of the trial's own before its build, `what`, that failed as `error` says, as an entry of the
// verdict.
const ownFailure = (what, error) => ({ reason: { name: null, reason: what }, detail: String(error.stderr || error.message) });

// Runs the trial in the work folder `work` over the copy of the live site in `live`, as copyLive()
// takes them, by the site's files in `site`: gives { worse, proven, made, times }, `worse` the
// verdict's entries, none where it passed; `proven` what the trial proved, as provenIn() of
// verdict.js gives it, null where nothing was built; `made` what the pages were made of,
// { fingerprint, code }, or null where it made none; and `times` how long each step took, in ms. It
// gives { skipped: true, worse: [] } where the live site has had no build, which there is nothing to
// compare with. `prepare(work, site)` prepares the site's code, throwing NotTried where its packages
// could not be fetched, `configure()` writes the editor's configuration for it, `describe()` reads its
// description, and `sources(described)` gives an entry for each data source whose module cannot be
// loaded. `onCopied()` is told once the live site's builds are let go, and `tell(line)` what whoever
// updates the site is to know though the version is none the worse for it: each former name the site's
// own styles call a class or a custom property of Konzilo's by, which changes how its pages look, and
// each package it depends on that is made for the core by its former name.
export async function trialBuild({ work, site, live, env, limit, commands, prepare, configure, describe, sources, core, onCopied = () => {}, gitCommand, now, clock = Date.now, log = () => {}, tell = () => {}, ...held }) {
  const times = {};
  const timed = async (name, step) => {
    const began = clock();
    try {
      return await step();
    } finally {
      times[name] = clock() - began;
    }
  };
  const was = await timed('copy', () => copyLive({ live, work, ...held }));
  onCopied();
  if (was === null) return { skipped: true, worse: [], proven: null, made: null, times };
  const failed = (what, error) => ({ worse: [ownFailure(what, error)], proven: null, made: null, times });
  // Before the site can be refused for its code, so that its developer reads all there is to change.
  [...formerStyles(site), ...formerPackages(site)].forEach(tell);
  try {
    await timed('prepare', () => prepare(work, site));
  } catch (error) {
    if (error instanceof NotTried) throw error;
    return failed('the site\'s code could not be prepared', error);
  }
  let described;
  try {
    await timed('configure', configure);
    described = describe();
  } catch (error) {
    return failed('the editor could not be configured from the site\'s description', error);
  }
  const code = codeOf(site, core);
  const warned = [];
  const warn = (words) => {
    warned.push(words);
    log(words);
  };
  const { record, versions, stepped } = await timed('build', () => builtFrom({ work, env, limit, commands, described, builtIn: !holdsOwnTemplates(site), code, gitCommand, now, warn }));
  const pages = pagesInUse(join(work, 'public'));
  const rules = pages === null ? [] : rulesIn(dirname(pages));
  const trial = { record, addresses: pages === null ? null : addressesIn(pages), rules, answers: answersIn(rules), versions, notFound: notFoundPostIn(work) };
  const unloaded = await timed('sources', () => sources(described));
  return {
    worse: [...verdictOn({ live: was, trial }).map((entry) => (entry.reason && warned.length > 0 ? { ...entry, detail: warned.at(-1) } : entry)), ...unloaded],
    proven: provenIn(record, stepped),
    made: pages === null ? null : { fingerprint: record.release.fingerprint, code },
    times,
  };
}
