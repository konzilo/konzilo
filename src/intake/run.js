// What the steps of a run share: refusing a post, grouping what is read, and what they ask of a
// post and of a coming version (ADR 0098).

import { fieldNamed, named } from './words.js';

export function groupBy(list, by) {
  const groups = new Map();
  for (const item of list) {
    const key = by(item);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(item);
  }
  return groups;
}

// Whether what a step holds is a coming version, which names its post, and not a post.
export const isVersion = (member) => member.versionOf !== undefined;

// What a post's own source file gave, { path, hash, fields, title, dated }, where the post is read
// from its coming version, and the post itself where it is read from its own file.
export const ownOf = (post) => post.own ?? post;

// Whether a coming version is what its post is written from in this run.
export const isLive = (version, run) => version.post?.version === version && Boolean(version.post.written) && !run.refused.has(version.post.key);

// The moment a coming version that is on is due from: the moment it goes out, where one is known,
// else, for one set to published, the build that first took it so, which the ledger keeps while its
// publishing set holds it back, else now.
export const dueFrom = (version, run) => version.outAt ?? version.kept?.taken ?? run.nowText;

// The state the intake reports of a source file, a post's or a coming version's, by what the run
// found of it, the first that holds.
export const stateOf = ({ refused, live, heldBack, waits }) => (refused ? 'refused' : live ? 'live' : heldBack ? 'held-back' : waits ? 'waiting' : 'off');

// A post read from its coming version is named as the version, by the version's own ID (ADR 0098).
export const aboutPost = (post) => ({ id: (post.version ?? post).id, type: post.type.name, title: post.title ?? post.id });

// A refusal or a warning of a post, which names a field, given by its name, by its label too, and
// says with `gone` that the post's file was taken away.
export const ofPost = (post, details) => named({ post: aboutPost(post), file: post.path, ...(post.gone ? { gone: true } : {}), ...details, ...(typeof details.field === 'string' ? { field: fieldNamed(post.type, details.field) } : {}) });

export function refuse(run, post, details) {
  const list = run.refused.get(post.key) ?? [];
  list.push(ofPost(post, details));
  run.refused.set(post.key, list);
}

// A problem or a warning of a post's body as a refusal or a warning takes it: the block by
// its path and name, with its label where the body check gives it one, and the line in the
// source file; and, as the body check gave them, the setting it is about, where that is
// written, its line the source file's too, and what would put it right (format/body.js).
export function inBody({ path, name, label, line, reason, attribute, written, acts }, post) {
  const inFile = (given) => (given === null || given === undefined ? undefined : given + post.bodyLine - 1);
  return {
    block: { path, name, ...(label === undefined ? {} : { label }) },
    line: inFile(line),
    attribute,
    written: written ? { ...written, line: inFile(written.line) } : undefined,
    acts,
    reason,
  };
}
