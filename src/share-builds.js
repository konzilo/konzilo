// What the service and the builder agree on of share links' builds (ADR 0032), so that neither
// loads the other: the share's own address, below which each build is served; a link's ID, which
// names its build's folder; the post a source file holds; and what the builder writes beside a
// share's pages, which the service reads.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// The share's own address on the preview's host.
export const SHARE_PATH = '/share';

// A link's ID, as its address and the builder's folder name it.
export const SHARE_ID = /^[A-Za-z0-9_-]{22}$/;

// What the builder writes beside a share's pages (src/build/shares.js): { path, version, code,
// address, headers }, and the folder of its pages.
export const SHARE_BUILT = 'built.json';
export const SHARE_PAGES_FOLDER = 'pages';
// What the builder writes beside the builds of the links whose build failed: { <ID>: version }, the
// version of the post it failed at, which the post's form marks as not built.
export const SHARE_FAILED = 'failed.json';

// A share's build in the folder of the builds, `releases`, as the builder last wrote it, or null
// while it has none.
export function shareBuiltIn(releases, id) {
  try {
    return JSON.parse(readFileSync(join(releases, id, SHARE_BUILT), 'utf8'));
  } catch {
    return null;
  }
}

// The post a source file holds, by its path: its ID and its language, on a site in several, else
// null.
export function postOf(path) {
  const parts = path.split('/');
  return { post: parts.at(-1).replace(/\.md$/, ''), language: parts.length === 3 ? parts[1] : null };
}
