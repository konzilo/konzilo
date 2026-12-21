// The *Unconfirmed change* of GLOSSARY.md, in full: a change only an Admin may make, by an account
// the role check does not know as an Admin, and one only the feed reader or a data source may make,
// by an account that is not theirs (ADR 0008); one to a feed's post after a release from its feed
// no one is named for; and a data source's to a document no one is named for (source-accounts.js).
// Where Forgejo's feed named who pushed it, it is refused naming them. Where it did not, the change
// is refused in words of its own, that it could not be confirmed that an Admin saved it, or that it
// comes from the feed or the source; and while the builder still waits for the feed to name the
// push, which the change then carries as `unconfirmed`, the commit, it is held as a refusal holds
// it, at the version last accepted, and reported apart from the refusals, so that nothing says it
// failed.

import { say } from './words.js';

// The refusal of a change to a feed's post after a release from the feed no one is named for.
export const RELEASE_UNCONFIRMED = 'refusal.feed-post-release-unconfirmed';

// Why such a change is refused, as a refusal's details take it: `known`, a refusal by name that
// names who pushed it, `{by}`, with `values`; `unnamed`, the refusal for a push no one is known
// to have made. A change still waited for carries the commit it waits on.
export function notAnAdmin(change, known, { values = {}, unnamed = 'refusal.pusher-unconfirmed' } = {}) {
  if (typeof change.by === 'string') return { reason: say(known, { by: change.by, ...values }) };
  return { reason: say(unnamed), ...(change.unconfirmed ? { unconfirmed: change.unconfirmed } : {}) };
}

// Why a change only the feed reader's or a data source's account may make is refused, as
// notAnAdmin() gives an Admin's: `known`, the refusal that names who pushed it, `{by}`, with
// `values`, whose name with `-unconfirmed` after it is the refusal for a push no one is known to
// have made, but for a feed's post left as no feed's, whose `unnamed` says that it may be one the
// feed released. Each says whose the change is, `pusher`, `other` where someone else is known to
// have made it, or `unknown` where it may be the feed's, the source's or anyone's, by which the
// *Feeds*, *Sources* and *Publishing* pages tell it apart from what the feed or the source itself
// wrote and the build refused. A change still waited for says whose it is to be, `from`, { feed: true } or
// { source }, the source as a refusal names it. A feed's post changed after a release from the feed
// that no one is known to have pushed, `change.release`, waits for the release, whoever changed it,
// since the post is then no feed's: `from` is { feed: true, released: true }. An Admin's change no
// longer waited for is not refused, but stands (`letGo`, bin/konzilo-intake.js).
export function notTheirs(change, known, { values = {}, from, unnamed = `${known}-unconfirmed` }) {
  if (from.feed && change.release) return { reason: say(RELEASE_UNCONFIRMED), pusher: 'other', ...(change.release.waits ? { unconfirmed: change.release.commit, from: { ...from, released: true } } : {}) };
  if (typeof change.by === 'string') return { reason: say(known, { by: change.by, ...values }), pusher: 'other' };
  return { reason: say(unnamed, values), pusher: 'unknown', ...(change.unconfirmed ? { unconfirmed: change.unconfirmed, from } : {}) };
}

// The intake's report with each refusal of a change still waited for taken out of its refusals,
// into `unconfirmed`, each { file, commit }, with `post` for a post's or a coming version's, and
// `gone`, the post, { id, type, title }, where the change took its file away, `dataset`, { name,
// label }, for a dataset's, and `from` where it waits for the feed reader or a
// data source to be named, as notTheirs() gives it, and not an Admin; a post or a coming version
// that nothing else refuses is then `unconfirmed`, which its publish status tells as being published
// (build/status.js).
export function unconfirmedApart(report) {
  const waiting = report.refusals.filter((refusal) => refusal.unconfirmed);
  if (waiting.length === 0) return { ...report, unconfirmed: [] };
  const refusals = report.refusals.filter((refusal) => !refusal.unconfirmed);
  const refused = new Set(refusals.map(({ file }) => file));
  const waits = new Set(waiting.map(({ file }) => file));
  return {
    ...report,
    refusals,
    posts: report.posts.map((post) => (post.state === 'refused' && waits.has(post.file) && !refused.has(post.file) ? { ...post, state: 'unconfirmed' } : post)),
    unconfirmed: waiting.map(({ file, post, gone, dataset, from, unconfirmed }) => ({ file, commit: unconfirmed, ...(post ? { post: true } : {}), ...(gone ? { gone: post } : {}), ...(dataset ? { dataset } : {}), ...(from ? { from } : {}) })),
  };
}
