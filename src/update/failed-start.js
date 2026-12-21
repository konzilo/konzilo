// What a person runs where `konzilo start` did not start a server's site (ADR 0013): always the
// start again, once what kept it down is put right; and where an import or a restore brought the
// site back since it last came up, the command that brings it back otherwise, as it is typed. A
// release that took the site by one, and had not run it before, is what is new, unless it made what
// was brought back itself, so it is recorded as one that did not come up on the site, and the same
// command, run again, takes the site to another (hand-over.js).

import { compareVersions, majorOf, releaseToTake } from '../launcher/pick.js';
import { Refusal } from '../archive/refusal.js';
import { shellWord } from './shell-word.js';

const START = 'konzilo start';
// `konzilo` with `args`, as it is typed, a placeholder such as `<snapshot>` as it is.
const typed = (args) => ['konzilo', ...args.map((arg) => (/^<[a-z]+>$/.test(arg) ? arg : shellWord(arg)))].join(' ');

// Whether the release in use on the site of `server`, which `brought` brought back, as the store
// has it, is what is new there.
export const isNewHere = (brought, inUse) => Boolean(brought?.untried) && compareVersions(brought.core, inUse) < 0;

// The release the site of `server` is brought back at in place of the one in use, by the command
// `brought` names, run again: { version, what }, `what` it is, said; { version: null } where there
// is none; or { version: null, unknown }, why it cannot be told, where the address does not answer.
async function otherRelease(server, { before }) {
  const inUse = server.inUse();
  const major = majorOf(inUse);
  const passed = [...server.failedReleases(), inUse];
  try {
    if (before && majorOf(before) === major && !passed.includes(before) && await server.holds(before)) return { version: before, what: 'the release before it' };
    const listed = (await server.releases()).map(({ version }) => version).filter((version) => !passed.includes(version));
    return { version: releaseToTake({ releases: listed, major, inUse: null }), what: `the newest other release of ${major}` };
  } catch (error) {
    if (!(error instanceof Refusal)) throw error;
    return { version: null, unknown: error.message.replace(/, so nothing is updated$/, '') };
  }
}

// The ways on where the site of `server` did not start, `isNew` whether the release in use is what
// is new there: a paragraph each, its commands below it.
export async function waysOn(server, { isNew }) {
  const brought = server.brought();
  const inUse = server.inUse();
  const way = (what, ...commands) => [what, ...commands.map((command) => `  ${command}`)].join('\n');
  // An import's or a restore's own arguments, as recorded; those that name a backup's destination,
  // for a restore of another; and those that list what it holds.
  const again = brought?.again ?? [];
  const another = brought?.by === 'restore' ? [...again.slice(0, -1), '<snapshot>'] : ['import', '--replace', '<file>'];
  const list = ['restore', '--list', ...again.slice(2, -1)];
  if (!isNew) {
    const start = way('Once that is put right, run:', START);
    if (!brought) return start;
    return `${start}\n\n${brought.by === 'restore' ? way('Or bring another backup back, of those the first of these lists:', typed(list), typed(another), START) : way('Or, where you have an earlier archive of the site, bring that back:', typed(another), START)}`;
  }
  const first = way(`Konzilo ${inUse} had not run this site before, so it is recorded as one that did not come up on it. Where the fault is another's, put it right, and run:`, START);
  const major = majorOf(inUse);
  const { version, what, unknown } = await otherRelease(server, brought);
  if (version === null) return `${first}\n\n${unknown ? `Whether another release of ${major} is out, to bring the site back at, is not known: ${unknown}` : `The release address lists no other release of ${major} to bring the site back at`}`;
  const back = `To bring the site back at Konzilo ${version}, ${what},`;
  if (compareVersions(brought.core, version) <= 0) return `${first}\n\n${way(`${back} run:`, typed(again), START)}`;
  const unread = `than this one, which Konzilo ${brought.core} made and Konzilo ${version} cannot read`;
  return `${first}\n\n${brought.by === 'restore' ? way(`${back} take an earlier backup ${unread}, of those the first of these lists:`, typed(list), typed(another), START) : way(`${back} take an earlier archive ${unread}, where you have one:`, typed(another), START)}`;
}
