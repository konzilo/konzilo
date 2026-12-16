// What a post's form shows of its publishing set (ADR 0084), as values, from what the service and
// the file of sets say. It holds no React.

const idOf = (file) => file.split('/').at(-1).replace(/\.md$/, '');

// The posts the service knows, one to an ID, from the publish status of each file: its title, its
// type, the collection its form is in, and whether it has gone out once, in any language. A coming
// version is one of them, by its own ID, with the ID of the post it names, `versionOf`, whether the
// service tells its file among the posts' or among the coming versions' (ADR 0098), and with
// `adminOnly` where the service marks it as an Admin's alone, a legal page's, for the one asking.
// One that has gone out, whose file still stands, has gone out, as its post has. One whose file is
// gone, deleted or brought into its post's own file, is not known, as a deleted post is not.
export function postsKnown(status) {
  const posts = new Map();
  const out = (status?.wentOut ?? []).map(({ file, post }) => ({ file, wentOut: true, versionOf: idOf(post) }));
  for (const one of [...(status?.posts ?? []), ...(status?.coming ?? []), ...out]) {
    const id = idOf(one.file);
    const known = posts.get(id);
    posts.set(id, {
      id,
      title: known?.title ?? one.title ?? id,
      type: known?.type ?? one.type ?? null,
      collection: one.file.split('/')[0],
      wentOut: Boolean(known?.wentOut || one.wentOut),
      ...(known?.versionOf !== undefined || one.versionOf !== undefined ? { versionOf: known?.versionOf ?? one.versionOf } : {}),
      ...(known?.adminOnly || one.adminOnly ? { adminOnly: true } : {}),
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

// How a member is named, by its ID, among `posts`, as postsKnown() gives them: { title, version },
// a post by its title, and a coming version by its post's, as one, `version`, or by its own where
// its post is not known; a member nothing is known of by its ID.
export function memberNamed(posts, id) {
  const member = posts.get(id);
  if (member?.versionOf === undefined) return { title: member?.title ?? id, version: false };
  return { title: posts.get(member.versionOf)?.title ?? member.title, version: true };
}
