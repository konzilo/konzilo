// The mode of a release's Compose files in the release store (ADR 0011): readable to every user of
// the computer, whatever the umask of the person who took them, since they are public, and since a
// local copy's containers read some of them where they lie, as a user who on Linux is another than
// the person.

import { chmodSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

// Gives `folder`, and each folder and file below it, that mode, an executable staying one.
export function readableByAll(folder) {
  chmodSync(folder, 0o755);
  for (const entry of readdirSync(folder, { withFileTypes: true })) {
    const path = join(folder, entry.name);
    if (entry.isDirectory()) readableByAll(path);
    else if (entry.isFile()) chmodSync(path, statSync(path).mode & 0o100 ? 0o755 : 0o644);
  }
}
