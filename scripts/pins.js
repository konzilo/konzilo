// The pins of versions.env, KEY to value, as scripts/versions, its one reader, prints them: the one
// reading of its lines in the scripts here, by nothing but Node, since a command reads them before
// `npm ci` has installed anything (scripts/pinned-node.js). The product's own is
// src/core-signatures.js's, which imports an installed package.

import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

// An error, where the reader refuses the file, says why in the reader's own words.
export function pinsNow() {
  const { status, error, stdout, stderr } = spawnSync('sh', [fileURLToPath(new URL('./versions', import.meta.url))], { encoding: 'utf8' });
  if (status !== 0) throw new Error(stderr?.trim() || `scripts/versions: ${error?.message ?? `exit status ${status}`}`);
  return Object.fromEntries(stdout.split('\n').filter(Boolean).map((line) => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1)]));
}
