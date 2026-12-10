// A site's migration steps in a build (ADR 0091): at a build whose code has a step the content has
// not been brought through, every step after the one the source records runs over every current
// file of the source, through the intake's checks, and what they changed is saved as one commit by
// the migrator, with the record of the step reached, before the build goes on with what it saved. A
// step that throws, or leaves a file the intake refuses, saves nothing: the build fails with the
// step, the file and why, the release in use stays, and the next build tries again. The history is
// never rewritten. A build runs while the builder's mark of a build is set, so no purge runs
// beside it (ADR 0078).

import { constants, cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { saveAgain } from '../forgejo-saves.js';
import { sourceFilesIn } from '../intake/content-folder.js';
import { stopReason, STOPPED_BY_GUARD } from '../intake/guard.js';
import { failure, named, say } from '../intake/words.js';
import { coreSteps } from '../migrations/core-steps.js';
import { SETTINGS } from '../migrations/files.js';
import { lastStep, reachedIn, recordText, STEPS_RECORD, StepsRefused } from '../migrations/steps.js';

// Why a build that ran the steps made no release, by the step and the file, or by why their
// process ended where it ended before it named a step.
const stepFailed = ({ step, file, message }) => (step === null
  ? failure('failure.migration-steps', { detail: message })
  : failure('failure.migration-step', { step, file, message }));
const stepRefused = (step, file, refusal) => failure('failure.migration-refused', { step, file, reason: refusal.name ? { name: refusal.name, values: refusal.values ?? {} } : refusal.reason });
const stepsStopped = (steps, reason) => failure('failure.migration-stopped', { steps: { and: steps }, reason: { name: reason.name, values: reason.values } });
const stepsAhead = (reached, highest) => failure('failure.migration-ahead', { reached, highest });
const stepsRefused = (detail) => failure('failure.migration-steps', { detail });

// Whether the last build's record had the file refused already, which a step then did not do.
const refusedBefore = (previous, file) => (previous?.posts?.[file]?.refusals?.length ?? 0) > 0 || (previous?.refusals ?? []).some((one) => one.file === file);

// The message of the steps' save, naming each step run, the core's (core-steps.js) and the site's,
// and, below, what the core's steps could not bring forward, `notes`, in British English, each with
// the setting it names (named()).
const messageOf = (core, own, notes) => {
  const by = [
    ...(core.length === 0 ? [] : [`the core's migration ${core.length === 1 ? 'step' : 'steps'} ${core.join(', ')}`]),
    ...(own.length === 0 ? [] : [`migration ${own.length === 1 ? 'step' : 'steps'} ${own.join(', ')}`]),
  ];
  const head = `Bring the content forward by ${by.join(' and ')}`;
  const lines = notes.map(({ file, setting, name, values }) => named({ file, setting, reason: say(name, values) })).map(({ setting, reason }) => `${setting}: ${reason}`);
  return lines.length === 0 ? head : `${head}\n\n${lines.join('\n')}`;
};

// The source's files in `folder` the steps run over, each { path, text, from }, `from` the step
// `reached`: every current file where the site's steps have something to run, `own`, else the
// settings alone, which the core's steps alone change.
function filesIn(folder, own, reached) {
  if (own) return sourceFilesIn(folder).map(({ path, contents }) => ({ path, text: contents, from: reached }));
  const settings = join(folder, SETTINGS);
  return existsSync(settings) ? [{ path: SETTINGS, text: readFileSync(settings, 'utf8'), from: reached }] : [];
}

// The core's pass over `files` (core-steps.js), which runs at every build, before the site's steps:
// { files, changed, notes }, `files` as given, each with the text the core's steps left it, which
// the site's steps are given, `changed` each file they changed, { path, text, by }, and `notes`
// what they could not bring forward.
function corePass(files, site) {
  const { changed, notes } = coreSteps(files, site);
  const texts = new Map(changed.map(({ at, text }) => [at, text]));
  return {
    files: files.map((file, at) => (texts.has(at) ? { ...file, text: texts.get(at) } : file)),
    changed: changed.map(({ path, text, by }) => ({ path, text, by })),
    notes,
  };
}

// `runner`: the site's steps, as stepRunner() gives them. `site()`: the site description of the code
// in use, as checked. `check(changed)`: what the intake refuses with `changed`, each { path, text },
// in place of the files at those paths, as intakeCheck() gives it. `save({ files, message })`: one
// commit of `files`, each { path, text, sha }, `sha` the version it was read at, null for a file to
// make, giving { saved: true }, or { conflict: true } where another save came first.
//
// The core's own steps run first, at every build, over the settings alone where the site's steps
// have nothing to run, and their changes go in the same save; the record of the step reached is the
// site's steps' alone. What the core's steps could not bring forward the save's message names; the
// intake warns of what it leaves at every build until an Admin puts it right.
//
// Gives a function of { folder, versions, previous }, the source's checkout, each file's version in
// it and the last build's record, which gives { ran: false } where there is no step to run,
// { saved: true } once the steps' save is made, { conflict: true } where another save came first,
// which a build meets by running the steps again over the source as it then stands, or { failure },
// why the build makes no release.
export function contentSteps({ runner, site, check, save }) {
  return async ({ folder, versions, previous }) => {
    let steps;
    let reached;
    try {
      steps = runner.steps();
      reached = reachedIn(existsSync(join(folder, STEPS_RECORD)) ? readFileSync(join(folder, STEPS_RECORD), 'utf8') : null);
    } catch (error) {
      if (error instanceof StepsRefused) return { failure: stepsRefused(error.message) };
      throw error;
    }
    const highest = lastStep(steps);
    if (reached > highest) return { failure: stepsAhead(reached, highest) };
    const own = reached < highest;
    const core = corePass(filesIn(folder, own, reached), site());
    if (!own && core.changed.length === 0) return { ran: false };
    let forwarded = { changed: [] };
    if (own) {
      try {
        forwarded = await runner.forward(core.files, site());
      } catch (error) {
        if (error instanceof StepsRefused) return { failure: stepsRefused(error.message) };
        throw error;
      }
      if (forwarded.failed) return { failure: stepFailed(forwarded.failed) };
    }
    // Each file changed, by the core's steps, the site's, or both, with its text at the end and the
    // steps that changed it, in order.
    const changed = new Map(core.changed.map((one) => [one.path, one]));
    for (const { path, text, by } of forwarded.changed) changed.set(path, { path, text, by: [...(changed.get(path)?.by ?? []), ...by] });
    const coreRan = [...new Set(core.changed.flatMap(({ by }) => by))];
    const ownRan = steps.filter(({ number }) => number > reached).map(({ name }) => name);
    if (changed.size > 0) {
      const changedBy = new Map([...changed.values()].map(({ path, by }) => [path, by.at(-1)]));
      const refusals = await check([...changed.values()]);
      const stopped = refusals.find(({ stopped }) => stopped);
      if (stopped) return { failure: stepsStopped([...coreRan, ...ownRan], stopped.reason) };
      const refused = refusals.find(({ file }) => changedBy.has(file) && !refusedBefore(previous, file));
      if (refused) return { failure: stepRefused(changedBy.get(refused.file), refused.file, refused) };
    }
    const changes = [
      ...[...changed.values()].map(({ path, text }) => ({ path, text, sha: versions[path] ?? null })),
      ...(own ? [{ path: STEPS_RECORD, text: recordText(highest), sha: versions[STEPS_RECORD] ?? null }] : []),
    ];
    const answer = await save({ files: changes, message: messageOf(coreRan, ownRan, core.notes) });
    return answer.conflict ? { conflict: true } : { saved: true };
  };
}

// The intake's check of what the steps changed, over a copy of the source's checkout with the
// changes in place and a copy of the content folder, which nothing else reads: the refusals of
// the run, each as the intake reports it, or, where the deletion guard would stop the build,
// { stopped: true, reason }. `source`, `content`: as repositories.js gives them. `roles`: as
// roles.js gives it. `intake`: as intakeCommand() gives it. `folder`: where the copies are made,
// and removed again.
export function intakeCheck({ source, content, roles, intake, folder }) {
  return async (changed) => {
    rmSync(folder, { recursive: true, force: true });
    const checkout = join(folder, 'source');
    const contents = join(folder, 'content');
    try {
      cpSync(source.folder, checkout, { recursive: true, mode: constants.COPYFILE_FICLONE });
      if (existsSync(content.folder)) cpSync(content.folder, contents, { recursive: true, mode: constants.COPYFILE_FICLONE, filter: (from) => from !== join(content.folder, '.git') });
      for (const { path, text } of changed) {
        mkdirSync(dirname(join(checkout, path)), { recursive: true });
        writeFileSync(join(checkout, path), text);
      }
      const held = await roles.read({ source, awaited: [] });
      const ran = await intake(checkout, held, null, { content: contents });
      if (ran.status === STOPPED_BY_GUARD) return [{ stopped: true, reason: stopReason(ran.report.stopped) }];
      if (ran.status !== 0) throw new Error(`the intake's check of the migration steps ended with ${ran.status}: ${String(ran.detail ?? '').split('\n')[0].slice(0, 300)}`);
      return ran.report.refusals ?? [];
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  };
}

// The migrator's save through Forgejo's contents API: one commit of every file, each against the
// version the steps read, so that a save another made since is never written over, but the steps
// run again over it. `token`: the migrator's credential. `pause(ms)`: a wait before a save Forgejo
// could not take just now is made again.
export function forgejoStepSave({ forgejo, repository, token, get = fetch, pause }) {
  return async ({ files, message }) => {
    const body = JSON.stringify({
      branch: 'main',
      message,
      files: files.map(({ path, text, sha }) => ({ operation: sha === null ? 'create' : 'update', path, ...(sha === null ? {} : { sha }), content: Buffer.from(text).toString('base64') })),
    });
    for (let tried = 1; ; tried += 1) {
      const answer = await get(`${forgejo}/api/v1/repos/${repository}/contents`, { method: 'POST', headers: { authorization: `token ${token}`, 'content-type': 'application/json' }, body });
      await answer.arrayBuffer().catch(() => {});
      if (answer.ok) return { saved: true };
      // A version out of date, a file made since, or one deleted since, is another save that came
      // first.
      if ([404, 409, 422].includes(answer.status)) return { conflict: true };
      if (!await saveAgain(answer.status, tried, pause)) throw new Error(`Forgejo answered ${answer.status} to the migrator's save of ${files.map(({ path }) => path).slice(0, 3).join(', ')}${files.length > 3 ? ', …' : ''}`);
    }
  };
}
