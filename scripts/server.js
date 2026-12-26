#!/usr/bin/env node
// The server test, `npm run server` (ADR 0014, ADR 0107): its files, server/site.test.js and then
// server/budgets.test.js, one after the other, and server/raise.test.js beside the first, from when
// that has the two servers it needs, so that the lab never holds more than four of a run's, each on
// fresh servers of its own; first the release before, which the raise goes from, fetched and
// checked, so that an address that answers nothing stops the run before anything is made or any
// certificate taken; then the releases of this checkout made once, on this machine, for all: this
// one, the candidate, which the first two install from and the last raises sites to, and the
// stand-ins after it the site test updates to, a patch, a newer major and a release after that,
// which does not come up, each as server/lib/release.js makes it, in the machine's one turn, which
// it gives back before any server is made; and, once those files are done and their servers gone, in a
// turn of its own, server/exit.test.js, which imports on this machine the site the budgets' file took
// off its server (server/lib/exit-run.js). The update timer's file,
// server/timer.test.js, runs by its own focused check alone, `--focus timer`, with stand-ins of its own. Each file refuses
// releases made of other files than the checkout holds (server/lib/candidate.js). The releases go
// once every file is done, whatever happened.
//
//   npm run server                              every scenario but the timer's, as a release runs it
//   npm run server -- --focus <scenario>        a focused check, which certifies no release
//                                               (server/lib/scenarios.js)
//
// with the environment server/site.test.js says. The run's record is a report of its own, as the
// gate's are (scripts/gate-report.js), named as the run starts: each step of each file's setup and
// cleanup timed, the images' step by step, each measure of the budgets with what each container's
// cgroup says of it, the certificates the sites obtained, what reached each file's server, each
// name lookup that failed or was slow on this machine (server/lib/lookups.js), and what is left in
// the lab; and, at the end, a line for each, the live run's saying which of its tests were left out
// and why, the installed browsers' what each came to, the certificates' saying, where the run
// passed, whether they were what server/lib/certificates.js counts for it, the lookups' only where
// there was one, and what the run certifies, a release only where it ran whole with the production
// CA and 1,000 articles, every test and every sample, on a clean commit (docs/agents/release.md),
// and beside it each installed browser that is not proved there. A run with the production CA whose
// site file did not pass whole ends there, before the budgets' server is made
// (server/lib/files.js), and a run that failed says at which test first. How the live run and the
// exit test in a run went goes into the gate record too, by its commit, so that a gate knows whether
// one is owed (scripts/live-run.js).

import { spawnSync } from 'node:child_process';
import { appendFileSync, readFileSync, rmSync } from 'node:fs';
import { constants } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { handBefore, takenBefore } from '../raise/lib/releases.js';
import { handOver, inputOf, ROLES, THIS, unlikeMade, VERSIONS } from '../server/lib/candidate.js';
import { certificatesOf, countedLine } from '../server/lib/certificates.js';
import { archiveFolder, exitLine, exitStands, thenExit } from '../server/lib/exit-run.js';
import { runFiles } from '../server/lib/files.js';
import { besideTheVerdict, installedLine } from '../server/lib/installed-browsers.js';
import { labFrom, leftOf, namesTaken } from '../server/lib/lab.js';
import { cameThrough, leftOutLine, outsideLines } from '../server/lib/live-part.js';
import { lookupsLine } from '../server/lib/lookups.js';
import { certificatesLine, summaryOf, timerOf, verdictOf } from '../server/lib/record.js';
import { makeReleases } from '../server/lib/release.js';
import { STOPS, wait, writesOn } from '../server/lib/run.js';
import { focusFrom, outside, SCENARIOS, wantedReleases } from '../server/lib/scenarios.js';
import { recordAt, recordPath } from './gate-record.js';
import { openRun } from './gate-report.js';
import { liveCopyRefusal, ranOnServer } from './live-run.js';
import { runFolder, sweepFolders } from './run-folders.js';
import { onPinnedNode } from './pinned-node.js';

await onPinnedNode();

const core = fileURLToPath(new URL('../', import.meta.url));

const refused = liveCopyRefusal(process.env);
if (refused) {
  console.error(`server test: ${refused}`);
  process.exit(2);
}
const given = process.argv.slice(2);
if (!(given.length === 0 || (given.length === 2 && given[0] === '--focus'))) {
  console.error(`usage: npm run server [-- --focus <scenario>], a scenario one of ${Object.keys(SCENARIOS).join(', ')}`);
  process.exit(2);
}
process.env.KONZILO_SERVER_FOCUS = given[1] ?? '';
let focus;
try {
  focus = focusFrom(process.env);
} catch (error) {
  console.error(`server test: ${error.message}`);
  process.exit(2);
}

const production = process.env.KONZILO_TEST_CA === 'production';
const articles = Number(process.env.KONZILO_TEST_ARTICLES || 0);
const input = inputOf(core);
const record = openRun({ label: 'server-test', facts: { commit: input.commit, clean: input.clean, focus, ca: production ? 'production' : 'staging', articles } });
const say = (line) => {
  if (process.env.KONZILO_TEST_LOG) appendFileSync(process.env.KONZILO_TEST_LOG, `\n# ${new Date().toISOString()} ${line}\n`);
  console.log(`server test: ${line}`);
};
say(`${focus ? `a focused check of ${focus}, which certifies no release` : 'every scenario of the site, the budgets and the raise'}; its record is in ${record.path}`);

const timer = timerOf({ file: 'images', run: record });
let releases = null;
const name = `konzilo-server-test-${process.pid}`;
// What an earlier run that was killed outright left goes first. Then where the release before is
// fetched to, for the raise.
sweepFolders();
const before = runFolder('server-before');
// A signal stops the files, each of which removes what it made as it stops, and the releases go
// once they have. Before the files, it ends the invocation, the releases' registries going by
// their names, and its folders as it exits (run-folders.js); a place in the queue for the turn, or
// the turn, goes at the exit too (scripts/turn.js), which leaves this answer alone as long as it is
// there.
const stop = new AbortController();
let begun = false;
for (const signal of STOPS) {
  process.on(signal, () => {
    writesOn();
    if (begun) {
      say(`${signal}: stopping the files, each of which removes what it made first`);
      stop.abort();
      return;
    }
    say(`${signal}: stopped before the files`);
    for (const made of [`${name}-registry`, `${name}-stage`]) spawnSync('docker', ['rm', '--force', '--volumes', made], { stdio: 'ignore' });
    process.exit(128 + constants.signals[signal]);
  });
}

// What the run's record says so far.
const marksNow = () => {
  try {
    return readFileSync(join(record.path, 'marks.jsonl'), 'utf8').trim().split('\n').filter(Boolean).map((line) => JSON.parse(line));
  } catch {
    return [];
  }
};
// Waits until the site test has made its servers, or has failed to.
const room = async (signal) => {
  while (!signal.aborted && !marksNow().some(({ mark, file, step }) => mark === 'step' && file === 'site' && step === 'servers')) await wait(2000);
};

let ran = null;
try {
  // The names of an ended run taken again (KONZILO_TEST_NAMES, server/lib/lab.js) hold nothing of
  // that run, or of one still under way, before anything is made.
  const again = Object.values(namesTaken(process.env));
  if (again.length > 0) {
    const lab = labFrom(process.env);
    const held = [];
    for (const label of again) held.push(...await leftOf({ ...lab, label }));
    if (held.length > 0) throw new Error(`the names to take again are in use: ${held.join(', ')}`);
    say(`taking the names of an ended run again, below ${again.join(' and ')}`);
  }
  if (!outside(focus, 'raise')) process.env.KONZILO_RAISE_BEFORE = handBefore(await takenBefore({ within: focus === 'raise-within', core, folder: before, say }), before);
  const wanted = wantedReleases({ focus, versions: VERSIONS });
  say(`making ${wanted.map(({ version, role, scan }) => `${version}, ${ROLES[role]}${scan ? ', scanned' : ''}`).join('; ')}${focus ? '' : ', once for every file'}`);
  releases = await makeReleases({ core, name, versions: wanted, say, timer });
  process.env.KONZILO_SERVER_RELEASES = handOver(releases, { folder: dirname(releases.releases), input });
  Object.assign(process.env, record.env);

  const files = (focus ? SCENARIOS[focus].files : ['site', 'budgets']).map((file) => join(core, 'server', `${file}.test.js`));
  begun = true;
  ran = await runFiles({ files, beside: focus ? [] : [join(core, 'server/raise.test.js')], room, production, signal: stop.signal, say });
  // Nothing of the lab is held while this machine's turn is waited for.
  if (!outside(focus, 'budgets', 'exit')) ran = await thenExit(ran, { file: join(core, 'server/exit.test.js'), folder: archiveFolder(releases), signal: stop.signal, run: record, say });
} catch (error) {
  say(`stopped before the files: ${error.message}`);
} finally {
  await timer.time('cleanup', 'removal', () => releases?.remove()).catch((error) => say(`the releases could not all be removed: ${error.message}`));
  rmSync(before, { recursive: true, force: true });
}

const marks = marksNow();
const of = (kind) => marks.filter(({ mark }) => mark === kind);
const lines = [];
lines.push('setup and cleanup, step by step:', ...summaryOf(marks).map((line) => `  ${line}`));
const certificates = of('certificates').flatMap(({ found }) => found);
// Held to what is counted for the run where it passed (server/lib/certificates.js).
lines.push(`certificates: ${certificatesLine(certificates)}${ran?.success && !ran.held ? `; ${countedLine(certificates, certificatesOf(focus))}` : ''}`);
const candidate = releases?.made?.[THIS];
if (candidate) lines.push(`the candidate, ${THIS}${candidate.scanned ? ', scanned' : ', not scanned'}: its package's SHA-256 ${candidate.package.sha256}, ${candidate.package.twin ? `its twin's ${candidate.package.twin}, ` : ''}${Object.keys(candidate.images).length} images by digest`);
const unlike = releases ? unlikeMade({ made: releases.made }, of('reached')) : [];
if (of('reached').length > 0) lines.push(unlike.length === 0 ? `each file's server took what was made: ${[...new Set(of('reached').map(({ file }) => file))].join(' and ')}` : `not what was made: ${unlike.join('; ')}`);
if (of('live').length > 0) lines.push(`the live run: ${of('live').reduce((sum, part) => sum + part.passed, 0)} tests passed, ${of('live').reduce((sum, part) => sum + part.failed.length, 0)} failed; ${leftOutLine(of('live'))}`, ...outsideLines(of('live')));
if (ran && 'exit' in ran) lines.push(exitLine(ran.exit, marks));
const [installed] = of('installed');
if (installed) lines.push(installedLine(installed));
const unfound = lookupsLine(marks);
if (unfound) lines.push(unfound);
let left = [];
const labels = [...new Set(of('lab').map(({ label }) => label))];
try {
  const lab = labFrom(process.env);
  for (const label of labels) left.push(...await leftOf({ ...lab, label }));
  lines.push(left.length === 0 ? `nothing left in the lab of ${labels.join(' and ') || 'no label'}` : `left in the lab, to remove by hand: ${left.join(', ')}`);
} catch (error) {
  left = [`what is left could not be asked: ${error.message}`];
  lines.push(left[0]);
}
const measures = of('measure').filter(({ samples, wanted }) => samples === wanted).length;
const passed = Boolean(ran?.success) && exitStands(focus, ran) && unlike.length === 0 && left.length === 0;
const verdict = verdictOf({ focus, production, articles, clean: input.clean, version: THIS, commit: input.commit?.slice(0, 12), passed, skipped: ran?.counts.skipped ?? 0, measures, first: ran?.first ?? null });
lines.push(`${ran ? `${ran.counts.passed} passed, ${ran.counts.failed} failed, ${ran.counts.skipped} skipped${ran.held ? ', and the budgets not run' : ''}` : 'no test ran'}: ${verdict.text}${passed && !focus ? besideTheVerdict(installed) : ''}`);
record.write('server.json', { focus, verdict, counts: ran?.counts ?? null, first: ran?.first ?? null, held: ran?.held ?? null, exit: ran?.exit ?? null, installed: installed ?? null, steps: summaryOf(marks), lookups: of('lookup'), certificates, candidate: candidate ? { version: THIS, scanned: candidate.scanned, package: candidate.package.sha256, images: Object.values(candidate.images).map(({ reference }) => reference) } : null, unlike, left });
if (ran) for (const event of ranOnServer({ focus, input, now: inputOf(core), passed, came: { live: cameThrough(of('live')), exit: ran.exit ?? null } })) recordAt(recordPath()).append(event);
record.write('run.json', { ...record.read('run.json'), ended: new Date().toISOString(), outcome: passed ? 'passed' : 'red', certifies: verdict.certifies });
for (const line of lines) say(line);
process.exit(passed ? 0 : 1);
