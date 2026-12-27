// The core's step for the post lists of a site on Konzilo's built-in templates (ADR 0091, ADR 0100).
// The built-in site description used to declare two presentations of its own, `list`, with `date` and
// `excerpt`, and `cards`, with `columns`. Konzilo's own have taken their place, `rows` for `list`, and
// `cards` without `columns`, so a post that names one of the two as it was is refused, though nobody at
// the site declared them. The step names each list as Konzilo does. Like the core's other steps it
// needs no record: a list in the new shape is left as it is, and one in the old shape is brought
// forward whenever it comes in. A site with a description of its own declares its presentations
// itself, so its lists are its developer's to name (core-steps.js).

import { attributesWritten } from '../format/body.js';
import { reader } from '../intake/reader.js';
import { postParts } from '../intake/source.js';

export const LISTS_STEP = 'post-lists';

// Each presentation the built-in description declared, with the name of Konzilo's in its place.
const NAMED = new Map([['list', 'rows'], ['cards', 'cards']]);
// The options they had, which Konzilo's have not.
const GONE = new Set(['date', 'excerpt', 'columns']);

const OPENING = '::post-list{';
const listsIn = (node) => [
  ...(node.type === 'leafDirective' && node.name === 'post-list' ? [node] : []),
  ...(node.children ?? []).flatMap(listsIn),
];

// The list `line`, drawn by the presentation `name`, as Konzilo names it.
function named(line, name) {
  if (!line.startsWith(OPENING)) return line;
  const open = OPENING.length - 1;
  let brought = line;
  for (const { name: attribute, from: at, end } of [...attributesWritten(line, open)].reverse()) {
    if (attribute === 'presentation' && NAMED.get(name) !== name) brought = `${brought.slice(0, at)}presentation="${NAMED.get(name)}"${brought.slice(end)}`;
    if (!GONE.has(attribute)) continue;
    // With the space before it, or, as the first of them, the space after it.
    const before = brought.slice(0, at).trimEnd();
    brought = before.length === open + 1 ? `${before}${brought.slice(end).trimStart()}` : `${before}${brought.slice(end)}`;
  }
  return brought;
}

// Where each place in `body`, in the order they are asked for, stands in `text`, the file postParts()
// read it from, whose end it is: postParts() leaves out a mark of the byte order and makes each `\r\n`
// `\n`, and nothing else.
function placesIn(text, body) {
  const mark = text.startsWith('\uFEFF') ? 1 : 0;
  // Where in what was read each line end stands that lost its `\r`.
  const shorter = [...text.matchAll(/\r\n/g)].map(({ index }, before) => index - before - mark);
  const from = text.length - mark - shorter.length - body.length;
  let passed = 0;
  return (offset) => {
    while (shorter[passed] < from + offset) passed += 1;
    return mark + from + offset + passed;
  };
}

// The source file of a post, `text`, with its lists named as Konzilo names them, every other byte as it
// was, or `text` itself where there is none to name, or where the intake cannot read the file. A list
// is what the site's own reader reads as one, so one shown in a code block stays as it is.
export function listsNamed(text) {
  if (!text.includes(OPENING)) return text;
  const { fields, body } = postParts(text);
  if (fields === undefined) return text;
  const placeOf = placesIn(text, body);
  const lists = listsIn(reader.tree(body, { math: false })).filter(({ attributes }) => NAMED.has(attributes?.presentation));
  let brought = '';
  let written = 0;
  for (const { attributes, position: { start } } of lists.sort((a, b) => a.position.start.offset - b.position.start.offset)) {
    const at = placeOf(start.offset);
    // A list stands on one line, whichever line end that has.
    const [line] = /^[^\r\n]*/.exec(text.slice(at));
    brought += `${text.slice(written, at)}${named(line, attributes.presentation)}`;
    written = at + line.length;
  }
  return `${brought}${text.slice(written)}`;
}
