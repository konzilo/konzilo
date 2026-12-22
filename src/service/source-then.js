// The posts and the rows of a data source that the source repository held at an earlier commit: the
// one the site or the content repository is made from, or one a build under way has read and may
// bring to the site (ADR 0028). The service's records hold the posts the source has not withdrawn
// since, and not those it has, which only the repository tells.
//
// What the repository does not hold at the commit, as where a purge has given that a new identity, is
// taken as it stands now, since a run counted by too much asks an Admin, and one counted by nothing
// asks no one. A commit that cannot be read for another reason throws, so that the run changes
// nothing and is tried again, rather than being counted by something else.

import { sourceOfPost } from '../format/source-post.js';
import { postParts } from '../intake/source.js';

const partsAt = async (writer, path, commit) => postParts((await writer.fileOf(path, commit))?.text ?? '').fields ?? {};

// `commit`: the commit, or null for the source repository as it stands. `name`: the source.
// `writer`: as forgejoWriter() gives it. `folders`: those the source's posts are in. `wrote`: the
// paths of the posts it wrote and has not withdrawn, a Set. `pathsIn(folder)`: the paths of the
// files the folder holds now, a Set. Gives each post's title as the source gave it then, by its
// path, null for one it has not withdrawn. A file of the commit that is still there and that the
// records do not know is someone else's, so that only one gone since is read.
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

// `commit`, `writer`: as postsAt() takes them. `path`: a dataset's source file. `file`: the file as
// it stands, as the writer's fileOf() gives it. `keysOf(text)`: the keys of the rows of such a file's
// text, null for none. Gives the keys of the rows the dataset had then.
export const rowsAt = async (commit, { writer, path, file, keysOf }) => keysOf(((commit === null ? null : await writer.fileOf(path, commit)) ?? file)?.text ?? null);
