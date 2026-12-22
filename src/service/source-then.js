// The posts of a data source that the source repository held at an earlier commit, which a build not
// over yet has read and may bring to the site (ADR 0028). The service's records hold the posts the
// source has not withdrawn since, and not those it has, which only the repository tells.

import { sourceOfPost } from '../format/source-post.js';
import { postParts } from '../intake/source.js';

const partsAt = async (writer, path, commit) => postParts((await writer.fileOf(path, commit))?.text ?? '').fields ?? {};

// `commit`: the commit, or null for the source repository as it stands. `name`: the source.
// `writer`: as forgejoWriter() gives it. `folders`: those the source's posts are in. `wrote`: the
// paths of the posts it wrote and has not withdrawn, a Set. `pathsIn(folder)`: the paths of the
// files the folder holds now, a Set. Gives each post's title as the source gave it then, by its
// path, null for one it has not withdrawn. A file of the commit that is still there and that the
// records do not know is someone else's, so that only one gone since is read. A folder the commit
// does not hold, as where a purge has given it a new identity, is taken as it stands, since a run
// counted by too much asks an Admin, and one counted by nothing asks no one.
export async function postsAt(commit, { name, writer, folders, wrote, pathsIn }) {
  if (commit === null) return new Map([...wrote].map((path) => [path, null]));
  const posts = new Map();
  for (const folder of folders) {
    const then = (await writer.listed(folder, commit)).filter(({ type, path }) => type === 'file' && path.endsWith('.md')).map(({ path }) => path);
    const now = await pathsIn(folder);
    for (const path of then.length > 0 ? then : now) {
      if (wrote.has(path)) posts.set(path, null);
      if (wrote.has(path) || now.has(path)) continue;
      const fields = await partsAt(writer, path, commit);
      if (sourceOfPost(fields) === name) posts.set(path, String(fields.title ?? path));
    }
  }
  return posts;
}
