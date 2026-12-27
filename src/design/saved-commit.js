// The commit that a save of a design made, as Forgejo's answer to it says. The answer also holds every
// file that was saved, whole, in base64, which for a design near the largest is more than the service
// has room for beside the design. So the answer is read a piece at a time, and a long string in it is
// left out as it comes.

// The longest string that is kept, in bytes, far longer than a commit's ID.
const LONGEST = 1000;

// The JSON of `body`, a stream of bytes, each string in it longer than LONGEST left empty.
async function withoutLongStrings(body) {
  let kept = '';
  // The string the reading is inside, as far as it is kept, or null outside one.
  let string = null;
  let escaped = false;
  for await (const piece of body) {
    // A byte a character: JSON's own signs are in ASCII, and no byte of another character is one.
    const text = Buffer.from(piece.buffer, piece.byteOffset, piece.byteLength).toString('latin1');
    for (let at = 0; at < text.length;) {
      if (string === null) {
        const quote = text.indexOf('"', at);
        const end = quote === -1 ? text.length : quote + 1;
        kept += text.slice(at, end);
        if (quote !== -1) string = '';
        at = end;
        continue;
      }
      const sign = /["\\]/g;
      sign.lastIndex = at;
      const next = escaped ? at + 1 : sign.exec(text)?.index ?? text.length;
      if (string.length <= LONGEST) string += text.slice(at, Math.min(next, at + LONGEST + 1));
      at = next;
      if (escaped) escaped = false;
      else if (text[at] === '\\') {
        if (string.length <= LONGEST) string += '\\';
        escaped = true;
        at += 1;
      } else if (text[at] === '"') {
        kept += `${string.length > LONGEST ? '' : string}"`;
        string = null;
        at += 1;
      }
    }
  }
  return kept;
}

/**
 * The ID of the commit that Forgejo made of a save.
 * @param {Response} answer Forgejo's answer to a save it took.
 * @returns {Promise<string>}
 * @throws Where the answer names none: the save is made, and nobody can say as which commit.
 */
export async function savedCommit(answer) {
  try {
    const { sha } = JSON.parse(await withoutLongStrings(answer.body)).commit;
    if (typeof sha === 'string') return sha;
  } catch { /* Said below. */ }
  throw new Error('Forgejo took the save of the design and named no commit');
}
