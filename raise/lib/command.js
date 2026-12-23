// Konzilo's command as a person's computer has it from a release, its launcher in that release's
// package, unpacked in `folder` (raise/lib/release-before.js), run with `settings`, the launcher's own,
// and none other of Konzilo's or Compose's than those, whatever the run's environment names.
//
// Gives `konzilo(args, { cwd, settings })`, its { status, stdout, stderr }, `settings` beside the
// first ones, and `konzilo.stop()`, which ends every one that runs, waits until each has ended, and lets
// none start after it, so that what they work on can be removed. It runs beside the test, whose
// release address answers it.

import { spawn } from 'node:child_process';
import { join } from 'node:path';

export function commandIn(folder, given) {
  const own = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^(?:KONZILO|COMPOSE|COSIGN)_/.test(name)));
  const running = new Set();
  let stopped = false;
  const konzilo = (args, { cwd, settings = {} } = {}) => new Promise((done, fail) => {
    if (stopped) throw new Error(`konzilo ${args.join(' ')} is not run: the raise was stopped`);
    const child = spawn(process.execPath, [join(folder, 'src/launcher/main.js'), ...args], { cwd, env: { ...own, ...given, ...settings }, stdio: ['ignore', 'pipe', 'pipe'] });
    const said = { stdout: '', stderr: '' };
    for (const name of ['stdout', 'stderr']) child[name].setEncoding('utf8').on('data', (chunk) => { said[name] += chunk; });
    running.add(child);
    child.on('error', fail);
    child.on('close', (status) => {
      running.delete(child);
      done({ status, ...said });
    });
  });
  konzilo.stop = async () => {
    stopped = true;
    await Promise.all([...running].map((child) => new Promise((ended) => {
      child.on('close', ended);
      child.kill();
    })));
  };
  return konzilo;
}
