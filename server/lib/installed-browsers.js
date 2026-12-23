// The installed browsers against the server test's site (ADR 0014): once the live run has passed,
// `npm run browsers` is run against the same live copy, on the machine that runs the test. It is no
// part of the live run, and nothing it comes to turns the server test red: a browser updates itself
// when it likes, somebody may be using the machine, and a red run has spent a release's
// certificates. What each browser came to is said instead, and stands in the line that says what
// the run certifies, for whoever makes the release to act on (docs/agents/release.md).

import { spawn } from 'node:child_process';
import { join } from 'node:path';

// How long the browsers may wait for the machine's turn, and then take, in milliseconds. A site in
// Compose takes them half a minute each, and every wait is three times as long on a live copy.
export const WITHIN = Object.freeze({ turn: 900_000, browsers: 900_000 });

// Why the installed browsers are not asked of a copy whose CA's roots are the files `roots`, on
// `platform`, once the live run came through as `passed` says, or null where they are.
export function unaskedWhy({ roots, platform = process.platform, passed }) {
  if (!passed) return 'the live run before them did not pass';
  if (roots.length > 0) return 'they trust no certificate of a CA whose roots only the test knows, and no check of one is turned off';
  return platform === 'darwin' ? null : 'the browsers checked are those installed on a Mac';
}

// Runs `command`, scripts/browsers.js of the checkout `core` where none is given, against the live
// copy the file `copy` names: { asked, unasked }, `asked` what each browser came to, as
// acceptance/installed/outcome.js has it, and `unasked` why no more were asked, or null. It never
// throws. `say` is told what it prints, and `started` its process, which a run that is stopped ends.
export function askInstalled({ core, copy, say, started = () => {}, within = WITHIN, command = join(core, 'scripts/browsers.js') }) {
  const environment = { ...process.env, KONZILO_LIVE_COPY: copy };
  // The test runner this runs under names itself to every process below it.
  delete environment.NODE_TEST_CONTEXT;
  return new Promise((done) => {
    const run = spawn(process.execPath, [command], { cwd: core, env: environment, stdio: ['ignore', 'pipe', 'pipe', 'ipc'] });
    started(run);
    for (const stream of [run.stdout, run.stderr]) stream.setEncoding('utf8').on('data', say);
    const asked = [];
    let unasked = null;
    let clock;
    const limit = (ms, why) => {
      clearTimeout(clock);
      clock = setTimeout(() => {
        unasked = why;
        // It ends its session in Safari as it goes, and is given half a minute for that.
        run.kill();
        clock = setTimeout(() => run.kill('SIGKILL'), 30_000);
      }, ms);
    };
    limit(within.turn, `the machine's turn did not come to them within ${within.turn / 60_000} minutes`);
    // It says when it holds the turn, and then of each browser what it came to.
    run.on('message', ({ turn, browser }) => {
      if (turn) limit(within.browsers, `they were not done ${within.browsers / 60_000} minutes after they began`);
      if (browser) asked.push(browser);
    });
    run.on('error', (error) => {
      unasked ??= error.message;
    });
    run.on('close', (code, signal) => {
      clearTimeout(clock);
      if (asked.length === 0) unasked ??= `the run ended with ${code ?? signal} and said nothing of any`;
      done({ asked, unasked });
    });
  });
}

// What one browser came to, in words: its first line of a failure, whose rest the log has.
function came({ name, version, outcome, why, but }) {
  const called = version ? `${name} ${version}` : name;
  if (outcome === 'passed') return `${called} passed${but ? `, ${but}` : ''}`;
  return outcome === 'waits' ? `${called} waits for ${why}` : `${called} failed: ${why.split('\n')[0]}`;
}
const unaskedOf = ({ asked, unasked }) => (unasked ? [`${asked.length > 0 ? 'no other' : 'none'} was asked, since ${unasked}`] : []);

// A line of what the installed browsers came to, `result` as askInstalled() gives it.
export const installedLine = (result) => `the installed browsers over HTTPS: ${[...result.asked.map(came), ...unaskedOf(result)].join('; ')}`;

// What the line that says what a run certifies says after it of the installed browsers, `result` as
// askInstalled() gives it, or undefined where the run never came to them: each that did not pass, and
// why others were not asked, or nothing where all passed.
export function besideTheVerdict(result) {
  if (!result) return '';
  const not = [...result.asked.filter(({ outcome }) => outcome !== 'passed').map(came), ...unaskedOf(result)];
  return not.length === 0 ? '' : `; but not every installed browser is proved over HTTPS: ${not.join('; ')}`;
}
