// A folder of a command's own in the machine's temporary folder, for what `konzilo restore`,
// `import` and `export` pass through, an unlocked archive and its parts among them: only its owner
// reads it, and it is removed as the command ends, whether it ends at its end or a signal stops
// it, so that no secret of the site stays behind.

import { rmSync } from 'node:fs';
import { chmod, mkdtemp, rm } from 'node:fs/promises';
import { constants, tmpdir } from 'node:os';
import { join } from 'node:path';

// The signals that stop a command at a terminal, or as it is stopped or its terminal closed.
const SIGNALS = ['SIGINT', 'SIGTERM', 'SIGHUP'];

// Makes the folder, its name beginning `prefix`, and gives { folder, remove() }. A signal among
// SIGNALS removes it and ends the command with 128 and the signal's number, as a shell has it.
// `signals`: what tells of a signal, the process. `exit(status)`: what ends the command.
export async function ownFolder(prefix, { signals = process, exit = (status) => process.exit(status) } = {}) {
  const folder = await mkdtemp(join(tmpdir(), prefix));
  await chmod(folder, 0o700);
  const stopped = SIGNALS.map((signal) => [signal, () => {
    rmSync(folder, { recursive: true, force: true });
    exit(128 + constants.signals[signal]);
  }]);
  for (const [signal, handler] of stopped) signals.once(signal, handler);
  return {
    folder,
    async remove() {
      for (const [signal, handler] of stopped) signals.removeListener(signal, handler);
      await rm(folder, { recursive: true, force: true });
    },
  };
}
