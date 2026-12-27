// The still images inside a drawing, as a drawing program saves a photograph in it: text of megabytes, which
// the strict check and the optimiser would read a character at a time, in fifty times its size of memory,
// though neither has anything to say of it but how it begins. So they read the drawing without it.

import { createHash } from 'node:crypto';

const BEFORE = /data:image\/(?:jpeg|png|webp);base64,/gi;
// The most of an image that is read as it stands, in characters, and how much is left of a larger one, enough
// to tell its kind by and whether it moves.
const MOST = 2000;
const BEGINNING = 256;

/**
 * A drawing without the most of each large image inside it, whose place other letters of the same kind take,
 * so that all else in it is read as it stands.
 * @param {string} text
 * @returns {{ text: string, whole: (made: string) => string }} `whole()` puts the images back, as they were, in
 *   what is made of the text.
 */
export function withoutPhotographs(text) {
  const left = new Map();
  // The end of an image is looked for by what is none of its letters, since an expression that takes millions
  // of them runs out of stack.
  const other = /[^A-Za-z0-9+/=]/g;
  const pieces = [];
  let read = 0;
  for (const { 0: before, index } of text.matchAll(BEFORE)) {
    const from = index + before.length;
    if (from < read) continue;
    other.lastIndex = from;
    const to = other.exec(text)?.index ?? text.length;
    if (to - from <= MOST) continue;
    const data = text.slice(from, to);
    const stands = data.slice(0, BEGINNING) + createHash('sha256').update(data).digest('hex');
    left.set(stands, data);
    pieces.push(text.slice(read, from), stands);
    read = to;
  }
  const without = pieces.join('') + text.slice(read);
  return { text: without, whole: (made) => [...left].reduce((so, [stands, data]) => so.replaceAll(stands, () => data), made) };
}
