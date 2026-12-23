#!/usr/bin/env node
// The raise of a site on this computer from the release before (raise/local.test.js, ADR 0014), in the
// machine's one turn (scripts/turn.js) and outside the gate: a release runs it before anything of it
// is public, and stops where it fails (docs/agents/release.md, step 5).
//
//   npm run raise                    from the release before to this checkout's
//   npm run raise -- --within        from this checkout's to the stand-in of its next patch
//
// with the environment raise/local.test.js says.

import { onPinnedNode } from './pinned-node.js';
import { runInTurn } from './turn.js';

await onPinnedNode();

const given = process.argv.slice(2);
if (!(given.length === 0 || (given.length === 1 && given[0] === '--within'))) {
  console.error('usage: npm run raise [-- --within]');
  process.exit(2);
}
process.env.KONZILO_RAISE_WITHIN = given.length > 0 ? '1' : '';
const status = await runInTurn([process.execPath, '--test', '--test-timeout=3600000', 'raise/local.test.js'], { as: ['npm run raise', ...(given.length > 0 ? ['--', ...given] : [])].join(' ') });
console.log(`\nraise: a site raised on this computer ${status === 0 ? 'keeps what it held' : 'is red, which stops a release'}`);
process.exit(status);
