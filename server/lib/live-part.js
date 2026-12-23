// The live run (ADR 0014): the part of the acceptance suite that runs against a live copy, a site
// the server test has installed on a throwaway server, asked over HTTPS with certificates that are
// checked and driven by browsers beside it (server/lib/browsers.js). It runs each part as anyone
// runs a file of the suite, `npm run acceptance`, with KONZILO_LIVE_COPY naming the site
// (acceptance/lib/live-copy.js), one after the other on the one site, each meeting it as the one
// before left it, so their order is theirs.

import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { readFileSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { STATUS } from '../../acceptance/installed/outcome.js';
import { COMPOSE, PLACES } from './prepare.js';

const IN_COMPOSE = { file: 'acceptance/compose.test.js', suite: 'a site in Compose' };

// Each part by its name: the suite's `file`, and, where it is not the whole of it, the file's
// `suite`, what in it runs, `only`, and of that the tests whose names begin as `tests` says, or all.
// The live preview and the share link come before the editor in Firefox, which gives an article
// they start from another title. The editor runs what a browser and HTTPS decide between them, its
// sign-in, a save and its way to a visitor, and no more of its fields, which are the same on any
// site. Nothing here is a test of its own: what a part's tests need the machine for they say
// themselves, and are left out. Last, `script`, the suite's check in the browsers installed on the
// Mac that runs the test, which says as much as a file's run does.
export const PARTS = Object.freeze([
  { name: 'the live preview', file: 'acceptance/live-link.test.js' },
  { name: 'the share link', file: 'acceptance/share.test.js' },
  { name: 'sign-in, saving and publishing in three engines', ...IN_COMPOSE, only: ['chromium', 'firefox', 'webkit'], tests: ['signs in with both factors', 'saves a change to a post', 'shows it to visitors', 'asks nothing outside this copy'] },
  { name: 'the forms and the consent', ...IN_COMPOSE, only: ['a visitor\'s form', 'a visitor\'s consent'] },
  { name: 'the publishing, its headers, redirects, feeds and search', ...IN_COMPOSE, only: ['a new post', 'publishing'] },
  { name: 'the Redirects page', file: 'acceptance/redirects.test.js' },
  { name: 'the installed browsers', script: 'scripts/browsers.js' },
]);

// Which of PARTS a run takes whose site's certificates are checked against `roots`, on `platform`:
// the installed browsers trust what their Mac trusts, so theirs is a release's alone, with
// certificates every system trusts.
export const partsFor = ({ roots, platform = process.platform }) => PARTS.filter(({ script }) => !script || (roots.length === 0 && platform === 'darwin'));

// The most seconds the live run takes in all, its parts one after the other (ADR 0014).
export const WITHIN = 2400;

// What KONZILO_LIVE_COPY's file holds of the server test's site `name`, at its `names`, by host, on
// the server at `address`, which `operator`, a command and its arguments, reaches: `ports` lead
// here to the browsers' and the mailbox's there, and `roots` are the files of the CA's roots, none
// where every system trusts it. The people the suite adds have a password of this copy's own.
export const copyFor = ({ name, names, address, operator, ports, roots }) => ({
  name,
  origins: Object.fromEntries(['site', 'admin', 'git', 'preview'].map((host) => [host, `https://${names[host]}`])),
  mailbox: `http://127.0.0.1:${ports.mail}`,
  operator,
  compose: `cd ${PLACES.site} && ${COMPOSE}`,
  password: randomBytes(18).toString('base64url'),
  address,
  ...(roots.length > 0 ? { roots } : {}),
  browsers: `ws://127.0.0.1:${ports.browsers}/`,
});

const asPattern = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Runs `part`, one of PARTS, of the checkout `core`, against the live copy the file `copy` names,
// with `work` a folder of the run's: { passed, failed, skipped }, as the suite's reporter gives
// them (acceptance/lib/live-reporter.js), `failed` never empty where the run was red or ran no
// test; an installed browser that waits for a person is among `skipped`, and no red. `say` is told
// what it prints, and `started` its process, which a run that is stopped ends.
export async function runPart({ file, script, suite, only, tests = [''] }, { core, copy, work, say, started = () => {} }) {
  const result = join(work, 'live-result.json');
  rmSync(result, { force: true });
  const environment = { ...process.env, KONZILO_LIVE_COPY: copy, KONZILO_LIVE_RESULT: result };
  // The test runner this runs under names itself to every process below it, which would then
  // report to it and not by itself.
  delete environment.NODE_TEST_CONTEXT;
  const oneOf = (texts) => `(?:${texts.map(asPattern).join('|')})`;
  const pattern = only ? ['--test-name-pattern', `^${asPattern(suite)} ${oneOf(only)} ${oneOf(tests)}`] : [];
  const command = script ? [resolve(core, script)] : [join(core, 'scripts/acceptance.js'), ...pattern, file];
  const run = spawn(process.execPath, command, { cwd: core, env: environment, stdio: ['ignore', 'pipe', 'pipe'] });
  started(run);
  for (const stream of [run.stdout, run.stderr]) stream.setEncoding('utf8').on('data', say);
  const status = await new Promise((resolve, reject) => {
    run.on('error', reject);
    run.on('close', (code, signal) => resolve(code ?? signal));
  });
  let came;
  try {
    came = JSON.parse(readFileSync(result, 'utf8'));
  } catch {
    came = { passed: 0, failed: [], skipped: [] };
  }
  if (came.failed.length === 0 && status !== 0 && !(script && status === STATUS.waits)) came.failed.push(`the run ended with ${status}`);
  if (came.failed.length === 0 && came.passed === 0 && !came.skipped.some(({ waits }) => waits)) came.failed.push('no test ran');
  return came;
}

// A line of what the parts `came`, each as runPart() gives it, left out, by why, most first, and
// then of each installed browser that waits.
export function leftOutLine(came) {
  const left = came.flatMap(({ skipped }) => skipped);
  const waiting = left.filter(({ waits }) => waits).map(({ why }) => `; ${why}`).join('');
  const by = new Map();
  for (const { why } of left.filter(({ waits }) => !waits)) {
    const reason = why.replace(/^needs the machine: /, '');
    by.set(reason, (by.get(reason) ?? 0) + 1);
  }
  if (by.size === 0) return `every ${waiting ? 'other ' : ''}test of the live run ran${waiting}`;
  const reasons = [...by].sort(([, a], [, b]) => b - a);
  return `${reasons.reduce((sum, [, count]) => sum + count, 0)} of the live run's tests need the machine, and were not run: ${reasons.map(([why, count]) => `${why} (${count})`).join(', ')}${waiting}`;
}
