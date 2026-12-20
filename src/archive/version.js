// The version of the core this command comes with, as its package names it: the core that makes
// an archive, and that an import compares an archive's with. It is read when first asked for, so
// that a process that never makes or reads an archive, as the backup between its runs, does not
// read it.

import { readFileSync } from 'node:fs';

let version = null;

export const coreVersion = () => (version ??= JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')).version);
