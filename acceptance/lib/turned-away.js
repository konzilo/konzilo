// A save that Forgejo turned away since another commit came first, as one of the service's may at
// any moment: it answers 403 with `PushRejected`, and the editor sends the save again, a moment
// later, as it is made to (ADR 0073). A session's errors hold the answer and its words all the same,
// by chance, and are passed over here where that save then went through; any other 403, and one
// whose save never did, stays what the session is held to (ADR 0014).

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

// Drops each of `seen.saves` whose answer is no longer among the errors of `seen`, as where a test
// takes them by hand, so that no later save's lines pass for its. An answer has one line there from
// the moment it is noted, so of the answers from one address the last are those still there.
const dropTaken = (seen) => {
  for (const url of new Set(seen.saves.map((one) => one.url))) {
    const there = seen.errors.filter((line) => line === `403 ${url}`).length;
    const noted = seen.saves.filter((one) => one.url === url);
    for (const one of noted.slice(0, Math.max(0, noted.length - there))) seen.saves.splice(seen.saves.indexOf(one), 1);
  }
};

// Takes out of the errors of `seen` the two lines of each save turned away, as its own answer says it
// was, that then went through: the answer, and its words, once both are there, since the editor may
// log the words after the save went through.
export function passOver(seen) {
  if (!seen.saves) return;
  dropTaken(seen);
  for (const one of seen.saves.filter(({ through, turnedAway }) => through && turnedAway)) {
    const words = seen.errors.findIndex((line) => line.startsWith(TURNED_AWAY));
    if (words < 0) return;
    seen.errors.splice(words, 1);
    seen.errors.splice(seen.errors.indexOf(`403 ${one.url}`), 1);
    seen.saves.splice(seen.saves.indexOf(one), 1);
  }
}

// Notes in `seen.saves` what a request a page sent was answered, where it is a 403 from the address
// Forgejo's API takes a save at, or a save that goes through after one: `body()` gives what it sent,
// and `answer()` a promise of what it was answered, by which a save turned away is known from one
// forbidden. To be called before the answer's line goes among the errors; settled once the answer is
// read, and one that cannot be read counts as forbidden.
export async function noteSave(seen, { method, url, body, status, answer }) {
  if (!seen.saves || !(status === 403 || (status >= 200 && status < 300)) || !COMMITS.test(new URL(url).pathname)) return;
  const files = method === 'POST' ? writes(body()) : null;
  if (status === 403) {
    dropTaken(seen);
    const one = { url, files, through: false, turnedAway: false };
    seen.saves.push(one);
    one.turnedAway = await answer().then((said) => JSON.parse(said).message.startsWith('PushRejected ')).catch(() => false);
    return;
  }
  if (files === null) return;
  for (const one of seen.saves) if (one.files === files) one.through = true;
  passOver(seen);
}
