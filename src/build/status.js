// What a post shows its editor (ADR 0031), from what the last build read and what the current
// release holds, for the version of its file that stands in the source repository now. It is
// worked out each time it is asked for, so that a version no build has read needs no record:
// that is what being published is.

import { NO_POST, POST_UNPUBLISHED, postFileOf, REPLACED } from '../format/coming-version.js';

// `post`: what the last build's intake reported of this file. `held`: the version the current
// release holds, or undefined. `reason`: why the last build made no release, or null. `read`: the
// version of this file the last build read where its intake reported nothing, as one that was
// stopped, or undefined. `from`: whose the change that waits for the feed is to be confirmed as, where
// that is no Admin (intake/unconfirmed.js), or undefined.
function statusOf({ post, held, reason, read, from }, version) {
  const about = post?.version === version ? post : null;
  // A member a publishing set holds back says so, whatever its own status, naming the member that
  // holds it and why, and what the check after the build found would hold it at the set's moment
  // (ADR 0084).
  if (about?.state === 'held-back') return { status: 'held-back', at: about.at, heldBy: about.heldBy, stillShown: about.shown, ...(about.foreseen?.length > 0 ? { foreseen: about.foreseen } : {}) };
  if (about?.state === 'refused') return { status: 'failed', refusals: about.refusals, stillShown: about.shown };
  if (about?.state === 'live' && held === version) return { status: 'live', warnings: about.warnings };
  if (held === version && about === null) return { status: 'live', warnings: post?.warnings ?? [] };
  if (about && reason && (about.state === 'live' || held !== undefined)) return { status: 'failed', reason, stillShown: held !== undefined };
  if (about === null && reason && read === version) return { status: 'failed', reason, stillShown: held !== undefined };
  // A waiting post the check after the build found would be refused at its moment, or, where
  // nothing known tells its moment, as the site stands now, says so, still scheduled.
  if (about?.state === 'waiting') return { status: 'scheduled', at: about.at, stillShown: about.shown, ...(about.triggers ? { triggers: about.triggers, terms: about.terms ?? [] } : {}), ...(about.foreseen?.length > 0 ? { foreseen: about.foreseen } : {}) };
  if (about?.state === 'off') return { status: 'draft', stillShown: about.shown };
  // An unconfirmed change (intake/unconfirmed.js) is on its way, with the version last accepted, if
  // any, still on the site, waiting for the feed, which may take ten minutes, not a build's minute.
  if (about?.state === 'unconfirmed') return { status: 'being-published', waitsForFeed: true, ...(from ? { from } : {}), stillShown: about.shown };
  return { status: 'being-published', stillShown: held !== undefined };
}

// The publish status of the file `file`, at the version `version`, by a build's record, or null
// while no build has finished. It holds the post's address and what it is known by, as the last
// build read it, `wentOut` where it has gone out once, which frees it of every publishing set, and
// `date`, the date its content file holds, where that build wrote one.
export function publishStatus(record, file, version) {
  if (!record) return { file, version, status: 'being-published', stillShown: false };
  const post = record.posts?.[file] ?? null;
  const held = record.release?.held?.[file];
  const { status, ...rest } = statusOf({ post, held, reason: record.reason ?? null, read: record.read?.[file], from: record.unconfirmed?.find((one) => one.file === file)?.from }, version);
  return { file, version, status, ...rest, ...(post ? { id: post.id, type: post.type, title: post.title, address: post.address, ...(post.wentOut ? { wentOut: true } : {}), ...(post.date ? { date: post.date } : {}) } : {}) };
}

// The publish status of a coming version's file (ADR 0098), as publishStatus() gives a post's, with
// `versionOf`, the ID of the post it names, where a build has read one: a draft's, a scheduled
// one's, held back, being published and failed, as a post has, and two more, `waiting-for-post`,
// while its post is not published, with its own moment where that is still ahead, and `no-post`,
// where no source file is its post's. A draft whose post, in its language, the build read and did
// not publish has `waitsForPost`, since it will wait for its post once it is set to go out. Null
// for one that has gone out, at that version of its file, since it then is its post.
export function comingVersionStatus(record, file, version) {
  const said = publishStatus(record, file, version);
  const post = record?.posts?.[file] ?? null;
  const about = post?.version === version ? post : null;
  if (said.status === 'live' || about?.why === REPLACED) return null;
  const status = said.status === 'scheduled' && about?.why === POST_UNPUBLISHED ? 'waiting-for-post' : said.status === 'draft' && about?.why === NO_POST ? 'no-post' : said.status;
  const own = post?.versionOf ? record.posts[postFileOf(file, post.versionOf)] : undefined;
  const waits = status === 'draft' && own !== undefined && own.state !== 'live';
  return { ...said, status, ...(waits ? { waitsForPost: true } : {}), ...(post?.versionOf ? { versionOf: post.versionOf } : {}) };
}

// The source file of the post a coming version's file `file` is, once it has gone out, by a build's
// record, or null where it has not (ADR 0098). While its file stands the record says of it when it
// went out, whether its post is written from it or from one that went out after it, whatever has
// been saved in it since; a build that took it out and made no release has not, since the site
// still shows its post as it was. Once the save that brings it into its post's own file has
// removed it, the record says of the post that its content is from that file, until the post's own
// file is next saved.
export function wentOutAs(record, file) {
  const posts = record?.posts ?? {};
  const entry = posts[file];
  if (entry) return entry.out && entry.versionOf && !record.reason ? postFileOf(file, entry.versionOf) : null;
  return Object.keys(posts).find((path) => posts[path]?.fromVersion === file) ?? null;
}

// How long it is said that the source's `main` was moved back in Forgejo, in ms: long enough for
// whoever looks in once a week.
const MOVED_BACK_SAID = 7 * 24 * 60 * 60_000;

// When a build found that it was, { at }, by the build's record, while it is to be said, or null.
export function movedBackLately(record, now) {
  const at = record?.movedBack?.at;
  return typeof at === 'string' && now - Date.parse(at) < MOVED_BACK_SAID ? { at } : null;
}
