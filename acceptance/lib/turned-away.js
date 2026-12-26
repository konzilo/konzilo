// A save that Forgejo turned away since another commit came first, as one of the service's may at
// any moment: it answers 403 with `PushRejected`, and the editor sends the save again, a moment
// later, as it is made to (ADR 0073). A session's errors hold the answer and its words all the same,
// by chance, and are passed over here where that save then went through; any other 403, and one
// whose save never did, stays what the session is held to.

import { createHash } from 'node:crypto';

// How the editor's log words such an answer.
const TURNED_AWAY = '{status: 403, message: PushRejected ';
const COMMITS = /\/api\/v1\/repos\/[^/]+\/[^/]+\/contents$/;

// What the save `body`, as it was sent, writes, by which it is known when it is sent again: each
// file's path, content and operation, without the version it is of, which another commit moves.
const writes = (body) => {
  try {
    const { files } = JSON.parse(body);
    return createHash('sha256').update(JSON.stringify(files.map(({ operation, path, from_path: from, content }) => [operation, path, from, content]))).digest('hex');
  } catch {
    return null;
  }
};

// Takes out of the errors of `seen` the two lines of each save turned away that then went through:
// the answer, and its words, where both are there.
export function passOver(seen) {
  for (const one of (seen.saves ?? []).filter(({ through }) => through)) {
    const answer = seen.errors.indexOf(`403 ${one.url}`);
    const words = seen.errors.findIndex((line) => line.startsWith(TURNED_AWAY));
    if (answer < 0 || words < 0) continue;
    for (const at of [answer, words].sort((a, b) => b - a)) seen.errors.splice(at, 1);
    seen.saves.splice(seen.saves.indexOf(one), 1);
  }
}

// Notes in `seen.saves` what a request a page sent was answered, where it is a save through
// Forgejo's API that was turned away with a 403, or that goes through after it was; `body()` gives
// what it sent.
export function noteSave(seen, { method, url, body, status }) {
  if (!seen.saves || method !== 'POST' || !(status === 403 || (status >= 200 && status < 300)) || !COMMITS.test(new URL(url).pathname)) return;
  const files = writes(body());
  if (files === null) return;
  if (status === 403) {
    seen.saves.push({ url, files, through: false });
    return;
  }
  for (const one of seen.saves) if (one.files === files) one.through = true;
  passOver(seen);
}
