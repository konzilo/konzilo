#!/usr/bin/env node
// The acceptance suite, or the files of it given, one file at a time, each in a process of its
// own, in the machine's one turn (scripts/turn.js, ADR 0014), which it takes before any file
// starts, or rides on where the run that started it holds it, as the gate does. Run outside the
// gate, it is an author's short check, which says so: it earns no gate's green and keeps no pass
// in the gate record (ADR 0102).
//
//   npm run acceptance                                   every file
//   npm run acceptance -- acceptance/<file>.test.js…    the files given

import { onPinnedNode } from './pinned-node.js';
import { runInTurn } from './turn.js';

await onPinnedNode();

const given = process.argv.slice(2);
const files = given.length > 0 ? given : ['acceptance/*.test.js'];
const status = await runInTurn([process.execPath, '--test', '--test-concurrency=1', '--test-timeout=1200000', ...files], {
  as: ['npm run acceptance', ...(given.length > 0 ? ['--', ...given] : [])].join(' '),
});
if (!process.env.KONZILO_GATE_RUN) console.log(`\nacceptance: a short check, outside the gate, ${status === 0 ? 'passed' : 'red'}; it earns no gate's green and keeps no pass`);
process.exit(status);
