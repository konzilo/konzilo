// A site's own script as `konzilo run <script>` runs it in Konzilo's image, to its end (ADR 0011).
// Where a signal asks the container to end, its init hands the signal to the image's program alone,
// so that this program tells each process of the script, and waits until all of them have ended, or
// their time is out, before what is left is killed, so that what the script wrote can be given back.
//
// The script is in this program's own process group, which the init makes the terminal's, so that it
// may read the terminal, and a key pressed there, such as Ctrl-C, reaches every process of it with
// no help. npm is the one process of the group that is not told: it would hand the signal on to the
// script, which would then be told twice, and it ends by itself with the script. It is told where it
// has not started the script yet, which then never starts.

import { spawn } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';

import { onEnding, statusBy, TIME_TO_END } from './ending.js';

// How long the script is waited for before anything is said of it, in ms.
const SAID_AFTER = 1000;

const pause = (ms) => new Promise((go) => setTimeout(go, ms));

// Every process of the container, { pid, group }, by the kernel's own list, but one that has ended
// and is only waited for.
function processesHere() {
  const found = [];
  for (const name of readdirSync('/proc')) {
    if (!/^\d+$/.test(name)) continue;
    try {
      // The program's name, in parentheses, may hold anything.
      const stat = readFileSync(`/proc/${name}/stat`, 'utf8');
      const [state, , group] = stat.slice(stat.lastIndexOf(')') + 2).split(' ');
      if (state !== 'Z') found.push({ pid: Number(name), group: Number(group) });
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
// its streams this process's, which is the leader of its group: { status, by }, its exit status, and
// null, or the signal that asked for its end, whose status it then is. `time`: how long, in ms, it
// has to end from then; `terminal`: whether its streams are a terminal's; `log(line)`: what is said
// of a wait that lasts; `asked()`: called as a signal first asks for the end; `processes()`: every
// process there is, as processesHere() gives them.
export async function runScript(folder, script, args, env, { time = TIME_TO_END, terminal = process.stdout.isTTY === true, log = () => {}, asked: told = () => {}, processes = processesHere } = {}) {
  const npm = spawn('npm', ['run', '--silent', script, ...(args.length > 0 ? ['--', ...args] : [])], { cwd: folder, env, stdio: 'inherit' });
  const others = () => processes().filter(({ pid, group }) => group === process.pid && pid !== process.pid).map(({ pid }) => pid);
  let by = null;
  let hurried = false;
  let out = null;
  let ask;
  const asked = new Promise((done) => { ask = done; });
  const release = onEnding({
    first(signal) {
      by = signal;
      out = Date.now() + time;
      ask();
      told();
      if (terminal && signal === 'SIGINT') return;
      const pids = others().filter((pid) => pid !== npm.pid);
      if (pids.length === 0) npm.kill(signal);
      for (const pid of pids) tell(pid, signal);
    },
    again() {
      hurried = true;
    },
  });
  try {
    const ended = new Promise((done, fail) => {
      npm.on('error', fail);
      npm.on('exit', (status, signal) => done({ status, signal }));
    });
    const alone = await Promise.race([ended, asked]);
    if (alone) return { status: alone.signal ? statusBy(alone.signal) : alone.status, by };
    const seconds = `${time / 1000} s`;
    const says = Date.now() + SAID_AFTER;
    let said = false;
    while (!hurried && Date.now() < out && others().length > 0) {
      if (!said && Date.now() > says) {
        said = true;
        log(`${script} has ${seconds} to end; a second signal, such as Ctrl-C again, ends it at once`);
      }
      await pause(50);
    }
    if (!hurried && others().length > 0) log(`${script} did not end in ${seconds}, and was stopped`);
    for (let left = others(); left.length > 0; left = others()) {
      for (const pid of left) tell(pid, 'SIGKILL');
      await pause(20);
    }
    return { status: statusBy(by), by };
  } finally {
    release();
  }
}
