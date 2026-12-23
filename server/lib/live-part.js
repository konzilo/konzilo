// The live run (ADR 0014): the part of the acceptance suite that runs against a live copy, a site
// the server test has installed on a throwaway server, asked over HTTPS with certificates that are
// checked and driven by browsers beside it (server/lib/browsers.js). It runs each part as anyone
// runs a file of the suite, `npm run acceptance`, with KONZILO_LIVE_COPY naming the site
// (acceptance/lib/live-copy.js), one after the other on the one site, each meeting it as the one
// before left it, so their order is theirs.

import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';

import { THROWAWAY } from '../../acceptance/lib/live-copy.js';
import { COMPOSE, PLACES } from './prepare.js';

const IN_COMPOSE = { file: 'acceptance/compose.test.js', suite: 'a site in Compose' };

// Each part by its name: the suite's `file`, and, where it is not the whole of it, the file's
// `suite`, the suites in it that run, `only`, or none where it is of the tests beside them, and of
// those the tests whose names begin as `tests` says, or all; and `within`, the most seconds it takes
// (ADR 0014), set as a file's budget is, by budgetFrom() (scripts/gate-budgets.js), from the slowest
// of its green runs on a fresh server: one such server takes half as long again as the next of its
// type. The live preview and the share link come before the editor in Firefox, which gives an
// article they start from another title. The editor runs what a browser and HTTPS decide between
// them, its sign-in, a save and its way to a visitor, and no more of its fields, which are the same
// on any site. Nothing here is a test of its own: what a part's tests need the machine for they say
// themselves, and are left out.
export const PARTS = Object.freeze([
  { name: 'its hosts, and Forgejo behind the proxy', ...IN_COMPOSE, tests: ['answers on its hosts', 'keeps Forgejo closed at the proxy', 'makes no token through the proxy', 'gives a password alone nothing'], within: 80 },
  { name: 'the live preview', file: 'acceptance/live-link.test.js', within: 180 },
  { name: 'the share link', file: 'acceptance/share.test.js', within: 190 },
  { name: 'sign-in, saving and publishing in three engines', ...IN_COMPOSE, only: ['chromium', 'firefox', 'webkit'], tests: ['signs in with both factors', 'saves a change to a post', 'shows it to visitors', 'asks nothing outside this copy'], within: 200 },
  { name: 'the forms and the consent', ...IN_COMPOSE, only: ['a visitor\'s form', 'a visitor\'s consent'], within: 180 },
  { name: 'the publishing, its headers, redirects, feeds and search', ...IN_COMPOSE, only: ['a new post', 'publishing'], within: 530 },
  { name: 'the Redirects page', file: 'acceptance/redirects.test.js', within: 150 },
]);

// The site named `name` at its `names`, by host, as a live copy's file and its server's mark say it.
const siteOf = ({ name, names }) => ({
  name,
  origins: Object.fromEntries(['site', 'admin', 'git', 'preview'].map((host) => [host, `https://${names[host]}`])),
});

// Marks the server of `remote`, which this run made, as a throwaway one made for the site `name` at
// its `names`: without that mark the suite runs against no server (acceptance/lib/live-site.js).
export const markThrowaway = (remote, { name, names }) => remote.write(THROWAWAY, JSON.stringify(siteOf({ name, names })));

// What KONZILO_LIVE_COPY's file holds of the server test's site `name`, at its `names`, by host, on
// the server at `address`, which `asOperator`, a command and its arguments, reaches: `ports` lead
// here to the browsers' and the mailbox's there, and `roots` are the files of the CA's roots, none
// where every system trusts it. The people the suite adds have a password of this copy's own.
export const copyFor = ({ name, names, address, asOperator, ports, roots }) => ({
  ...siteOf({ name, names }),
  mailbox: `http://127.0.0.1:${ports.mail}`,
  asOperator,
  compose: `cd ${PLACES.site} && ${COMPOSE}`,
  password: randomBytes(18).toString('base64url'),
  address,
  ...(roots.length > 0 ? { roots } : {}),
  browsers: `ws://127.0.0.1:${ports.browsers}/`,
});

const asPattern = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Runs `part`, one of PARTS, of the checkout `core`, against the live copy the file `copy` names,
// with `work` a folder of the run's: { passed, failed, skipped, unchosen }, as the suite's reporter
// gives them (acceptance/lib/live-reporter.js), `failed` never empty where the run was red or ran no
// test. `say` is told what it prints, and `started` its process, which a run that is stopped ends.
export async function runPart({ file, suite, only, tests }, { core, copy, work, say, started = () => {} }) {
  const result = join(work, 'live-result.json');
  rmSync(result, { force: true });
  const environment = { ...process.env, KONZILO_LIVE_COPY: copy, KONZILO_LIVE_RESULT: result };
  // The test runner this runs under names itself to every process below it, which would then
  // report to it and not by itself.
  delete environment.NODE_TEST_CONTEXT;
  const oneOf = (texts) => `(?:${texts.map(asPattern).join('|')})`;
  const pattern = suite ? ['--test-name-pattern', `^${[asPattern(suite), ...[only, tests].filter(Boolean).map(oneOf)].join(' ')}${tests ? '' : ' '}`] : [];
  const run = spawn(process.execPath, [join(core, 'scripts/acceptance.js'), ...pattern, file], { cwd: core, env: environment, stdio: ['ignore', 'pipe', 'pipe'] });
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
    came = { passed: 0, failed: [], skipped: [], unchosen: [] };
  }
  if (came.failed.length === 0 && status !== 0) came.failed.push(`the run ended with ${status}`);
  if (came.failed.length === 0 && came.passed === 0) came.failed.push('no test ran');
  return came;
}

// Whether every part of the live run passed, by its marks `came` in a server test's record, each as
// server/budgets.test.js leaves one, or null where the run never came to its first part.
export const cameThrough = (came) => (came.length === 0 ? null : came.length === PARTS.length && came.every(({ failed, seconds, within }) => failed.length === 0 && seconds <= within));

// A line of what the parts `came`, each as runPart() gives it, left out, by why, most first.
export function leftOutLine(came) {
  const by = new Map();
  for (const { why } of came.flatMap(({ skipped }) => skipped)) {
    const reason = why.replace(/^needs the machine: /, '');
    by.set(reason, (by.get(reason) ?? 0) + 1);
  }
  if (by.size === 0) return 'none of the live run\'s tests was left out';
  const reasons = [...by].sort(([, a], [, b]) => b - a);
  return `${reasons.reduce((sum, [, count]) => sum + count, 0)} of the live run's tests need the machine, and were not run: ${reasons.map(([why, count]) => `${why} (${count})`).join(', ')}`;
}

// A line for each file of the parts `came`, each as runPart() gives it with the part's `file`, that
// names its tests no part chose, so that nobody takes them for proved on a server.
export function outsideLines(came) {
  return [...new Set(came.map(({ file }) => file))].flatMap((file) => {
    const [first, ...others] = came.filter((one) => one.file === file).map(({ unchosen }) => unchosen.map(({ name }) => name));
    const left = first.filter((name) => others.every((names) => names.includes(name)));
    return left.length === 0 ? [] : [`${left.length} tests of ${file} are in no part of the live run: ${left.join('; ')}`];
  });
}
