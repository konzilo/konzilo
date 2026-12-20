#!/usr/bin/env node
// The gate's Linux part, run where it stands: `npm ci`, the audit of known vulnerabilities, one
// copy of the Markdown reader, and the unit suite. scripts/linux.sh runs it in the pinned Node's
// image, as a user who is not root, for the workflow `.github/workflows/linux.yml` at every push
// and for `npm run gate` (ADR 0010). The audit and the reader's check read the lock alone, which is
// the same on every system, so the gate's checks on the Mac itself leave them to this part.
//
//   node scripts/linux-checks.js

import { spawnSync } from 'node:child_process';

// The versions of the Markdown reader, Sätteri, that an `npm ls satteri --all --json` tree holds,
// each once and in order. There must be one, since two could read a file differently (ADR 0016).
export function readerVersions(tree) {
  const versions = new Set();
  const walk = (node) => {
    for (const [name, child] of Object.entries(node.dependencies ?? {})) {
      if (name === 'satteri') versions.add(child.version);
      walk(child);
    }
  };
  walk(tree);
  return [...versions].sort();
}

if (import.meta.main) {
  const run = (command, args) => spawnSync(command, args, { stdio: 'inherit' }).status === 0;
  const stop = (why) => {
    console.error(`linux-checks: ${why}`);
    process.exit(1);
  };
  if (!run('npm', ['ci', '--no-fund'])) stop('npm ci failed');
  if (!run('npm', ['audit', '--audit-level=high'])) stop('a known vulnerability');
  const listed = spawnSync('npm', ['ls', 'satteri', '--all', '--json'], { encoding: 'utf8' });
  const readers = readerVersions(JSON.parse(listed.stdout || '{}'));
  if (readers.length !== 1) stop(`the Markdown reader, Sätteri, in ${readers.length} versions: ${readers.join(', ')}`);
  if (!run('npm', ['test'])) stop('the tests failed');
}
