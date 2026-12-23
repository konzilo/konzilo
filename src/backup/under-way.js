// Whether a backup of the site is under way, which an update waits for before it does what would cut
// one off, or holds what people save (ADR 0013): by the state the backup's program writes
// (program.js), which says since when it has tried each destination, from before it collects the
// site until it has let go of the snapshots there that it no longer keeps.

// How long an update waits for a backup under way, in ms, which it would cut off: longer than a
// night's takes, and no longer, since a site's first one, to a slow destination, may take a day, and
// is to keep no security patch out.
export const WAITS_FOR_BACKUP = 2 * 60 * 60_000;

// Since when a backup has been under way at `now`, by `state`, what the backup's program last said of
// the destinations, for as long as an update waits for it, a moment in ms; or null. One that began a
// moment after `now` was read counts too.
export function backingUp(state, now) {
  const since = (Array.isArray(state?.destinations) ? state.destinations : []).map((one) => Date.parse(one?.trying)).filter((at) => Math.abs(now - at) < WAITS_FOR_BACKUP);
  return since.length > 0 ? Math.min(...since) : null;
}
