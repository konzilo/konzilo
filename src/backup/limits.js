// The limits of time that whatever holds a site's builds, or waits for what does, goes by: a
// collection of the site's parts (collect.js) and the copy an update's trial takes
// (src/trial/copy.js), each by a collection's mark (marks.js), and an update's claim on the builds
// (src/trial/claim.js), the one that finishes a stopped update among them
// (src/update/stopped-update.js).

// How often a collection renews its marks, and a run of the backup's program its folder.
export const RENEW = 10_000;
// How often one that waits for another looks again.
export const LOOK = 2000;
// How long it waits for another at the most: a purge, or a collection of the site's parts.
export const WAIT_FOR_OTHER = 30 * 60_000;
