// What keeps the purge's program from beginning a purge it is asked for (ADR 0078), as the service tells
// an Admin and every tab until the program has taken the purge up:
//
//   update   an update has a claim on the site's builds, from before it holds what people save until its
//            new version has built the site (src/trial/claim.js)
//   backup   a backup collects the site's parts, which hold the builds by the same mark (ADR 0099)
//   export   an export does
//   build    a build runs, whose end the program waits for, holding back the next, or the site's first
//            is yet to be made
//
// The mark that holds the builds is looked at first, since an update waits for a purge that has it.

import { collectorOf, HOLDER, holderOf } from '../backup/marks.js';

// `builds`: as build/record.js gives it. `at`: the time, in ms. Null where nothing keeps it. A collection
// that was stopped keeps nothing, since the program takes its mark over at once.
export function heldUpBy(builds, at = Date.now()) {
  const mark = builds.buildsHeldBy?.() ?? null;
  const holder = holderOf(mark, at);
  if (holder === HOLDER.purge) return builds.isBuilding() ? 'build' : null;
  if (builds.isUpdating?.()) return 'update';
  if (holder === HOLDER.collection) return collectorOf(mark);
  return builds.recordAt?.() === null ? 'build' : null;
}
