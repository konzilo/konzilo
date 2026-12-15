// What the steps of a run share: refusing a post, and grouping what is read.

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

// A post read from its coming version is named as the version, by the version's own ID (ADR 0098).
export const aboutPost = (post) => ({ id: (post.version ?? post).id, type: post.type.name, title: post.title ?? post.id });

// A refusal or a warning of a post, which names a field, given by its name, by its label too.
export const ofPost = (post, details) => named({ post: aboutPost(post), file: post.path, ...details, ...(typeof details.field === 'string' ? { field: fieldNamed(post.type, details.field) } : {}) });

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
