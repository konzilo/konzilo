// A site's own script as `konzilo run <script>` runs it in Konzilo's image, to its end (ADR 0011).
// Where a signal asks the container to end, its init hands the signal to the image's program alone,
// so that this program tells each process of the script, and waits until all of them have ended, or
// their time is out, before what is left is killed, so that what the script wrote can be given back.
//
// The script is in this program's own process group, which the init makes the terminal's, so that it
// may read the terminal, and a key pressed there, such as Ctrl-C, reaches every process of it with
// no help. An npm of the group is not told, neither the one that runs the script nor one the script
// itself calls: it would hand the signal on to what it runs, which would then be told twice, and it
// ends by itself with that. It is told where it runs nothing yet, and then never does.

import { spawn } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';

import { statusBy, TIME_TO_END } from './ending.js';
import { asNpmRuns } from './in-image.js';

// How long the script is waited for before anything is said of it, in ms.
const SAID_AFTER = 1000;

const pause = (ms) => new Promise((go) => setTimeout(go, ms));

// Every process of the container, { pid, parent, group, name }, by the kernel's own list, but one that
// has ended and is only waited for. npm names its own process after what it was asked, `npm run check`,
// of which the kernel keeps the first letters.
function processesHere() {
  const found = [];
  for (const pid of readdirSync('/proc')) {
    if (!/^\d+$/.test(pid)) continue;
    try {
      // The program's name, in parentheses, may hold anything.
      const stat = readFileSync(`/proc/${pid}/stat`, 'utf8');
      const [from, to] = [stat.indexOf('('), stat.lastIndexOf(')')];
      const [state, parent, group] = stat.slice(to + 2).split(' ');
      if (state !== 'Z') found.push({ pid: Number(pid), parent: Number(parent), group: Number(group), name: stat.slice(from + 1, to) });
    } catch {
      // Ended as it was read.
    }
  }
  return found;
}

const tell = (pid, signal) => {
  try {
    process.kill(pid, signal);
  } catch (error) {
    if (error.code !== 'ESRCH') throw error;
  }
};

// Runs the script `script` of the package.json in `folder` with `args`, in the environment `env`,
// its streams this process's, which is the leader of its group: its exit status, or that of the signal
// that asked for its end. `asked`: what asks for that, as askedToEnd() gives it (ending.js); `time`:
// how long, in ms, it has to end from then; `terminal`: whether its streams are a terminal's;
// `log(line)`: what is said of a wait that lasts; `processes()`: every process there is, as
// processesHere() gives them.
export async function runScript(folder, script, args, env, { asked, time = TIME_TO_END, terminal = process.stdout.isTTY === true, log = () => {}, processes = processesHere }) {
  const npm = spawn('npm', asNpmRuns(script, args), { cwd: folder, env, stdio: 'inherit' });
  const others = () => processes().filter(({ pid, group }) => group === process.pid && pid !== process.pid);
  const ended = new Promise((done, fail) => {
    npm.on('error', fail);
    npm.on('exit', (status, signal) => done({ status, signal }));
  });
  const alone = await Promise.race([ended, asked.first]);
  if (asked.by === null) return alone.signal ? statusBy(alone.signal) : alone.status;
  const out = Date.now() + time;
  if (!(terminal && asked.by === 'SIGINT')) {
    const all = others();
    const runs = (one) => all.some(({ parent }) => parent === one.pid);
    for (const one of all) if (!((one.pid === npm.pid || one.name.startsWith('npm ')) && runs(one))) tell(one.pid, asked.by);
  }
  const seconds = `${time / 1000} s`;
  const says = Date.now() + SAID_AFTER;
  let said = false;
  while (!asked.hurried && Date.now() < out && others().length > 0) {
    if (!said && Date.now() > says) {
      said = true;
      log(`${script} has ${seconds} to end; press Ctrl-C again to end it at once`);
    }
    await pause(50);
  }
  if (!asked.hurried && others().length > 0) log(`${script} did not end in ${seconds}, and was stopped`);
  for (let left = others(); left.length > 0; left = others()) {
    for (const { pid } of left) tell(pid, 'SIGKILL');
    await pause(20);
  }
  return statusBy(asked.by);
}
