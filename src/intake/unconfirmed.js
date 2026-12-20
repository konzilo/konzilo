// A change only an Admin may make, by an account the role check does not know as an Admin
// (ADR 0008). Where Forgejo's feed named who pushed it, it is refused naming them. Where it did
// not, the change is refused in words of its own, that it could not be confirmed that an Admin
// saved it; and while the builder still waits for the feed to name the push, which the change
// then carries as `unconfirmed`, the commit, it is held as a refusal holds it, at the version last
// accepted, and reported apart from the refusals, so that nothing says it failed.

import { say } from './words.js';

// Why such a change is refused, as a refusal's details take it: `known`, a refusal by name that
// names who pushed it, `{by}`, with `values`; `unnamed`, the refusal for a push no one is known
// to have made. A change still waited for carries the commit it waits on.
export function notAnAdmin(change, known, { values = {}, unnamed = 'refusal.pusher-unconfirmed' } = {}) {
  if (typeof change.by === 'string') return { reason: say(known, { by: change.by, ...values }) };
  return { reason: say(unnamed), ...(change.unconfirmed ? { unconfirmed: change.unconfirmed } : {}) };
}

// The intake's report with each refusal of a change still waited for taken out of its refusals,
// into `unconfirmed`, each { file, commit }, and `post` for a post's or a coming version's; a post
// or a coming version that nothing else refuses is then `unconfirmed`, which its publish status
// tells as being published (build/status.js).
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
    unconfirmed: waiting.map(({ file, post, unconfirmed }) => ({ file, commit: unconfirmed, ...(post ? { post: true } : {}) })),
  };
}
