// The processes of a group where the system has no /proc, as macOS has none, by `ps`, but the one
// that asks: the code of a function that a program of a test's is given, which imports execFileSync,
// as src/developer/script-end.js reads them itself in a container.

export const PROCESSES = `() => execFileSync('ps', ['-Ao', 'pid=,ppid=,pgid=,stat=,command='], { encoding: 'utf8' }).trim().split('\\n').map((line) => line.trim().split(/\\s+/)).filter(([, , , state, name]) => !state.startsWith('Z') && !/(^|\\/)ps$/.test(name)).map(([pid, parent, group, , ...command]) => ({ pid: Number(pid), parent: Number(parent), group: Number(group), name: command.join(' ') }))`;
