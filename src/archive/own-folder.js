// A folder of a command's own in the machine's temporary folder, for what `konzilo restore`,
// `import` and `export` pass through, an unlocked archive and its parts among them: only its owner
// reads it, and it is removed as the command ends, whether it ends at its end or a signal stops
// it, so that no secret of the site stays behind. A command may hold several at once, as a restore
// holds its own and the import's within it, and other cleanups a signal must not skip, as a restore
// that stopped the purge's program starts it again: one handler for each signal runs every one, each
// folder first, as it holds the secrets and takes no time, and only then ends the command; a signal
// more meanwhile, as Ctrl-C pressed again, is heard and changes nothing, where a command that heard
// none would end at once, with what it holds left behind.

import { rmSync } from 'node:fs';
import { chmod, mkdtemp, rm } from 'node:fs/promises';
import { constants, tmpdir } from 'node:os';
import { join } from 'node:path';

// The signals that stop a command at a terminal, or as it is stopped or its terminal closed.
const SIGNALS = ['SIGINT', 'SIGTERM', 'SIGHUP'];

// The cleanups held, by what tells of a signal: { cleanups, handlers }, the handlers there while any
// cleanup is.
const held = new WeakMap();

// Has `cleanup()`, which runs to its end at once, run where a signal among SIGNALS stops the command
// before it is let go, with every other held, those held `first` before the rest, newest first
// within each, one that fails among them, and then ends the command with 128 and the signal's
// number, as a shell has it; gives what lets go of it. `signals`: what tells of a signal, the
// process. `exit(status)`: what ends the command. `first`: whether it runs before every cleanup not
// held so, as the removal of a folder that holds a secret does.
export function onStop(cleanup, { signals = process, exit = (status) => process.exit(status), first = false } = {}) {
  let holding = held.get(signals);
  if (!holding) {
    const cleanups = new Set();
    let stopping = false;
    const handlers = SIGNALS.map((signal) => [signal, () => {
      // A signal more, while the cleanups run, is heard and changes nothing.
      if (stopping) return;
      stopping = true;
      const newestFirst = [...cleanups].reverse();
      for (const one of [...newestFirst.filter((each) => each.first), ...newestFirst.filter((each) => !each.first)]) {
        try {
          one.run();
        } catch {
          // Each cleanup says what it could not do; the others run all the same.
        }
      }
      exit(128 + constants.signals[signal]);
    }]);
    for (const [signal, handler] of handlers) signals.on(signal, handler);
    holding = { cleanups, handlers };
    held.set(signals, holding);
  }
  // A cleanup of its own, though the same function be held twice.
  const own = { run: () => cleanup(), first };
  holding.cleanups.add(own);
  return () => {
    holding.cleanups.delete(own);
    if (holding.cleanups.size === 0 && held.get(signals) === holding) {
      for (const [signal, handler] of holding.handlers) signals.removeListener(signal, handler);
      held.delete(signals);
    }
  };
}

// Makes the folder, its name beginning `prefix`, and gives { folder, remove() }. A signal removes
// it, as onStop() says, before anything else the command holds. `signals` and `exit`: as onStop() takes
// them.
export async function ownFolder(prefix, { signals = process, exit = (status) => process.exit(status) } = {}) {
  const folder = await mkdtemp(join(tmpdir(), prefix));
  await chmod(folder, 0o700);
  const letGo = onStop(() => rmSync(folder, { recursive: true, force: true }), { signals, exit, first: true });
  return {
    folder,
    async remove() {
      letGo();
      await rm(folder, { recursive: true, force: true });
    },
  };
}
