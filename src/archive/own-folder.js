// A folder of a command's own in the machine's temporary folder, for what `konzilo restore`,
// `import` and `export` pass through, an unlocked archive and its parts among them: only its owner
// reads it, and it is removed as the command ends, whether it ends at its end or a signal stops
// it, so that no secret of the site stays behind. A command may hold several at once, as a restore
// holds its own and the import's within it: one handler for each signal removes every one, and only
// then ends the command.

import { rmSync } from 'node:fs';
import { chmod, mkdtemp, rm } from 'node:fs/promises';
import { constants, tmpdir } from 'node:os';
import { join } from 'node:path';

// The signals that stop a command at a terminal, or as it is stopped or its terminal closed.
const SIGNALS = ['SIGINT', 'SIGTERM', 'SIGHUP'];

// The folders held, by what tells of a signal: { folders, handlers }, the handlers there while any
// folder is.
const held = new WeakMap();

// Makes the folder, its name beginning `prefix`, and gives { folder, remove() }. A signal among
// SIGNALS removes it, with every other held, and ends the command with 128 and the signal's number,
// as a shell has it. `signals`: what tells of a signal, the process. `exit(status)`: what ends the
// command.
export async function ownFolder(prefix, { signals = process, exit = (status) => process.exit(status) } = {}) {
  const folder = await mkdtemp(join(tmpdir(), prefix));
  await chmod(folder, 0o700);
  let holding = held.get(signals);
  if (!holding) {
    const folders = new Set();
    const handlers = SIGNALS.map((signal) => [signal, () => {
      for (const one of folders) rmSync(one, { recursive: true, force: true });
      exit(128 + constants.signals[signal]);
    }]);
    for (const [signal, handler] of handlers) signals.once(signal, handler);
    holding = { folders, handlers };
    held.set(signals, holding);
  }
  holding.folders.add(folder);
  return {
    folder,
    async remove() {
      holding.folders.delete(folder);
      if (holding.folders.size === 0 && held.get(signals) === holding) {
        for (const [signal, handler] of holding.handlers) signals.removeListener(signal, handler);
        held.delete(signals);
      }
      await rm(folder, { recursive: true, force: true });
    },
  };
}
