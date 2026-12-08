// What this Node's SQLite is built with, as a test of the statistics ANALYZE writes needs it:
// `sqlite_stat1`, each index's counts, always, and `sqlite_stat4`, samples of each index's keys,
// only where SQLite is built with SQLITE_ENABLE_STAT4. Node's own builds, the pinned image's among
// them, leave it out; a Node built against the system's SQLite, as a package manager may build
// it, may not.

import { DatabaseSync } from 'node:sqlite';

const probe = new DatabaseSync(':memory:');
export const STAT4 = probe.prepare("SELECT 1 FROM pragma_compile_options WHERE compile_options = 'ENABLE_STAT4'").get() !== undefined;
probe.close();

// The reason a test of `sqlite_stat4` is skipped where SQLite has none.
export const WITHOUT_STAT4 = 'this Node\'s SQLite is built without SQLITE_ENABLE_STAT4, so ANALYZE writes no sqlite_stat4';
