// Where the role check keeps what it has learned, a folder of the builder's work folder of its
// own, and the file in it of the pushes it waits for (src/build/roles.js), which a failure report
// reads from the builder too (acceptance/lib/failure-report.js). A module of its own, so that what
// reads the file loads nothing of the role check.

import { posix } from 'node:path';

export const rolesFolderOf = (work) => posix.join(work, 'roles');

// The pushes waited for, by their commit: { seen, named, over }.
export const PUSHES_WAITING = 'pushes-waiting.json';
