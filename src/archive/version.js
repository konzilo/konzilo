// The version of the core this command comes with, as its package names it: the core that makes
// an archive, and that an import compares an archive's with.

import { readFileSync } from 'node:fs';

export const CORE_VERSION = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')).version;
