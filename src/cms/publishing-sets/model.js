// What a post's form shows of its publishing set (ADR 0084), as values, from what the service and
// the file of sets say. It holds no React.

// The posts the service knows, one to an ID, from the publish status of each file: its title, its
// type, the collection its form is in, and whether it has gone out once, in any language.
export function postsKnown(status) {
  const posts = new Map();
  for (const one of status?.posts ?? []) {
    const id = one.file.split('/').at(-1).replace(/\.md$/, '');
    const known = posts.get(id);
    posts.set(id, {
      id,
      title: known?.title ?? one.title ?? id,
      type: known?.type ?? one.type ?? null,
      collection: one.file.split('/')[0],
      wentOut: Boolean(known?.wentOut || one.wentOut),
    });
  }
  return posts;
}

// The other members a form shows: those of the file, with what is picked, without what is taken
// out, and without a post that has gone out, which is free of every set.
export function membersShown({ others, added = [], removed = [], posts }) {
  const out = new Set(removed);
  return [...new Set([...others, ...added])].filter((id) => !out.has(id) && !posts.get(id)?.wentOut);
}
