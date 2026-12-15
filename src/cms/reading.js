// A field of a post's form that asks the service before it can say what it holds. From its first
// drawing it stands in the room it takes once it has read, in its commonest case, so that nothing
// under it in the form moves when the answer comes: where the answer will stand, a line says that
// the field is reading, its controls are drawn switched off, and the field is marked busy for
// assistive technology. The line is no live region, and nothing announces the answer, so nothing is
// said twice. It is React, since that is what Sveltia takes, with its styles on its elements.
//
// Sveltia draws a form anew at each choice of where the preview stands, and a field drawn anew has
// forgotten what it read. So a field keeps what it last read here, for as long as the editor is
// open: drawn anew for a post it has read, it shows that at once, with its controls on, and reads
// again, and an answer that differs takes its place. What is kept is shown and nothing more: a
// check at Save asks the service.

const react = () => globalThis.__SVELTIA_CMS_REACT__;

// Over one another, in the room of the taller.
const STACKED = { gridArea: '1 / 1' };
const UNSEEN = { visibility: 'hidden' };

/**
 * The line that says a field is reading, `words`, drawn as the line it stands for, by `style`.
 * `room`: the words of that line, where the field knows them before it has read, which the line
 * then keeps the room of at any width, the words themselves unseen and unread.
 */
export function readingLine(words, { style, room = null } = {}) {
  const h = react().createElement;
  if (room === null) return h('p', { style, 'data-reading': '' }, words);
  return h('p', { style: { ...style, display: 'grid' }, 'data-reading': '' },
    h('span', { style: { ...STACKED, ...UNSEEN } }, room),
    h('span', { style: STACKED }, words));
}

// The room of a line the field will draw once it has read, `words` by `style`, unseen and unread.
export const roomOf = (words, style) => react().createElement('p', { style: { ...style, ...UNSEEN } }, words);

// What marks a field's outermost element busy while it reads, and not once it has read.
export const busyWhile = (reading) => (reading ? { 'aria-busy': 'true' } : {});

// What the fields last read, each answer under a name of its field's choosing, and whose
// credential read them: once another is signed in, nothing of them is kept.
const answers = new Map();
let whose = null;
const kept = (credential) => {
  const now = credential();
  if (now !== whose) answers.clear();
  whose = now;
  return answers;
};

// What was last read under `name` by the one `credential()` says is signed in, or undefined.
export const lastRead = (credential, name) => kept(credential).get(name);

// Keeps `answer` as what was last read under `name`, where someone is signed in.
export function keepRead(credential, name, answer) {
  const held = kept(credential);
  if (whose) held.set(name, answer);
}
