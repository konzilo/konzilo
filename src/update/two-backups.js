// The backup's program as an update asks it for two backups in one run, `now --keep --twice` (ADR
// 0099): it answers the first as it answers one, keeps the archive it sent, and makes the second
// after it once it is asked, by a line that names the destination, so that the second costs what has
// changed since the first. It lets go of that archive as soon as its standard input ends, which it
// does with this process, however that ends.

import { createInterface } from 'node:readline';

// `child`, the program's process, its streams piped; `heard(line)`, told each line it says on its
// standard error. Gives { answer, ask, hasEnded, end }.
export function twoBackups(child, { heard = () => {} } = {}) {
  let said = [];
  let ended = null;
  createInterface({ input: child.stderr }).on('line', (line) => {
    said.push(line);
    heard(line);
  });
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  const closed = new Promise((go) => {
    const end = (how) => {
      ended ??= { status: null, signal: null, ...how };
      go(ended);
    };
    child.on('error', (error) => end({ error }));
    child.on('close', (status, signal) => end({ status, signal }));
  });
  // One that has ended has closed its input, and how it ended answers for it.
  child.stdin.on('error', () => {});
  return {
    // The program's next answer, { status, signal, stdout, stderr, error }, as `now` run once gives
    // it: 0 where it answered, else how it ended.
    async answer() {
      const { value: stdout, done } = await lines.next();
      const answered = { ...(done ? await closed : { status: 0, signal: null }), stdout: stdout ?? '', stderr: said.join('\n') };
      said = [];
      return answered;
    },
    // Asks for the second, to the destination `to`.
    ask: (to) => child.stdin.write(`${to}\n`),
    hasEnded: () => ended !== null,
    end: () => child.stdin.end(),
  };
}
