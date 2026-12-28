// What a test does with the processes it started: with a group of them, each `detached`, so that its
// number is its first process's, and with those one process has started.

import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';

// The numbers of the processes that `parent` has started whose command holds `words`, read from
// /proc where the system has it, since Node's own image holds no `ps`.
export function childrenOf(parent, words) {
  const every = existsSync('/proc/self/stat')
    ? readdirSync('/proc').filter((name) => /^\d+$/.test(name)).flatMap((pid) => {
      try {
        const [, above] = readFileSync(`/proc/${pid}/stat`, 'utf8').split(')').at(-1).trim().split(' ');
        return [{ pid, above, command: readFileSync(`/proc/${pid}/cmdline`, 'utf8').replaceAll('\0', ' ') }];
      } catch {
        return []; // It has ended meanwhile.
      }
    })
    : execFileSync('ps', ['-A', '-o', 'pid=,ppid=,command='], { encoding: 'utf8' }).split('\n').map((line) => /^\s*(?<pid>\d+)\s+(?<above>\d+)\s+(?<command>.*)$/.exec(line)?.groups).filter(Boolean);
  return every.filter(({ above, command }) => Number(above) === parent && command.includes(words)).map(({ pid }) => Number(pid));
}

// Ends every process still in the group of `child`, at once, with no program to do it by: Node's own
// image holds no `kill`. One left alive keeps the test's file from ending. A group with none left
// answers ESRCH, and on macOS EPERM for as long as one that has ended is not yet taken away; both
// say that nothing is left to end, since every process there is this test's own.
export function endGroup(child) {
  try {
    process.kill(-child.pid, 'SIGKILL');
  } catch (error) {
    if (!['ESRCH', 'EPERM'].includes(error.code)) throw error;
  }
}

// The processes of a group where the system has no /proc, as macOS has none, by `ps`, but the one
// that asks: the code of a function that a program of a test's is given, which imports execFileSync,
// as src/developer/script-end.js reads them itself in a container. `ps` is in the program's group, so
// that a key's signal to the whole group ends it too, as nothing does /proc: it is then asked again.
export const PROCESSES = `() => {
  const listed = () => {
    for (;;) {
      try {
        return execFileSync('ps', ['-Ao', 'pid=,ppid=,pgid=,stat=,command='], { encoding: 'utf8' });
      } catch (error) {
        if (!error.signal) throw error;
      }
    }
  };
  return listed().trim().split('\\n').map((line) => line.trim().split(/\\s+/))
    .filter(([, , , state, name]) => !state.startsWith('Z') && !/(^|\\/)ps$/.test(name))
    .map(([pid, parent, group, , ...command]) => ({ pid: Number(pid), parent: Number(parent), group: Number(group), name: command.join(' ') }));
}`;
