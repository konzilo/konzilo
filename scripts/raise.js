#!/usr/bin/env node
// The raise of two sites on this computer from the release before (raise/local.test.js, ADR 0014), in the
// machine's one turn (scripts/turn.js) and outside the gate: a release runs it before anything of it
// is public, and stops where it fails (docs/agents/release.md, step 5).
//
//   npm run raise                    from the release before to this checkout's
//   npm run raise -- --within        from this checkout's to the stand-in of its next patch
//
// with the environment raise/local.test.js says. The test's file runs in a process of its own with no
// runner between, so that a signal that stops the run reaches it, and it removes what it made before
// the turn goes to the next.

import { fileURLToPath } from 'node:url';

import { UNREAD } from '../raise/lib/held.js';
import { onPinnedNode } from './pinned-node.js';
import { runInTurn } from './turn.js';

await onPinnedNode();

const given = process.argv.slice(2);
if (!(given.length === 0 || (given.length === 1 && given[0] === '--within'))) {
  console.error('usage: npm run raise [-- --within]');
  process.exit(2);
}
process.env.KONZILO_RAISE_WITHIN = given.length > 0 ? '1' : '';
const status = await runInTurn([process.execPath, fileURLToPath(new URL('../raise/local.test.js', import.meta.url))], { as: ['npm run raise', ...(given.length > 0 ? ['--', ...given] : [])].join(' ') });
console.log(`\nraise: the sites raised on this computer ${status === 0 ? `keep what they held; not looked at: ${UNREAD.join(', ')}` : 'are red, which stops a release'}`);
process.exit(status);
