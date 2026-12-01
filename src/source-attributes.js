// The source repository's `.gitattributes`, which keeps every original in Git LFS (ADR 0022): an
// image's below `media/` and a document's below `documents/`. Forgejo's contents API, which the
// editor saves through, stores a file in LFS where the attributes of the branch it commits to say
// so, and otherwise as its bytes, which the intake refuses for a document. The seed writes them into
// a new source, and keeps them there at every start (keepLfsAttributes()), so that a site seeded
// before a folder took originals stores the next upload there in LFS too.

import { must } from './forgejo.js';
import { ORIGINAL_FOLDERS } from './format/documents.js';

const ATTRIBUTES = '.gitattributes';
const LFS = 'filter=lfs diff=lfs merge=lfs -text';

// The line of each folder of originals.
const LINES = ORIGINAL_FOLDERS.map((folder) => ({ pattern: `${folder}/**`, line: `${folder}/** ${LFS}` }));

// The attributes of a new source.
export const GIT_ATTRIBUTES = `${LINES.map(({ line }) => line).join('\n')}\n`;

// `text`, a `.gitattributes`, with the line of each folder of originals whose files it does not
// keep in LFS added at its end, where it wins: its new text, or null where it keeps them all. A
// folder's files are kept in LFS where the last line of its pattern says `filter=lfs`.
export function withLfsLines(text) {
  const lines = text.split(/\r?\n/).map((line) => line.trim().split(/\s+/));
  const missing = LINES.filter(({ pattern }) => !lines.findLast(([given]) => given === pattern)?.slice(1).includes('filter=lfs'));
  if (missing.length === 0) return null;
  const kept = text === '' || text.endsWith('\n') ? text : `${text}\n`;
  return `${kept}${missing.map(({ line }) => `${line}\n`).join('')}`;
}

// Keeps `repository`'s `.gitattributes`, `owner/name`, on `branch` holding each folder of
// originals' line, by `call(method, path, body)`, which answers { status, body } from Forgejo's API
// as the instance's account: one commit where a line is missing, and none otherwise. A repository
// with no such branch yet is left alone, as the seed's first push writes them.
export async function keepLfsAttributes(call, repository, branch = 'main') {
  const found = await call('GET', `/repos/${repository}/branches/${encodeURIComponent(branch)}`);
  must('looking for the source\'s branch', found, 200, 404);
  if (found.status === 404) return false;
  const file = await call('GET', `/repos/${repository}/contents/${ATTRIBUTES}?ref=${encodeURIComponent(branch)}`);
  must('reading the source\'s .gitattributes', file, 200, 404);
  const held = file.status === 200 ? Buffer.from(file.body.content ?? '', 'base64').toString('utf8') : '';
  const made = withLfsLines(held);
  if (made === null) return false;
  const body = { branch, content: Buffer.from(made, 'utf8').toString('base64'), message: 'Keep every original in Git LFS' };
  if (file.status === 200) must('keeping the source\'s .gitattributes', await call('PUT', `/repos/${repository}/contents/${ATTRIBUTES}`, { ...body, sha: file.body.sha }), 200);
  else must('writing the source\'s .gitattributes', await call('POST', `/repos/${repository}/contents/${ATTRIBUTES}`, body), 201);
  return true;
}
