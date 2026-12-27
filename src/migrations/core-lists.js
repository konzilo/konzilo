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
const FRONTMATTER = /^\uFEFF?---\r?\n(?:[\s\S]*?\r?\n)?---(?:\r?\n|$)/;

const listsIn = (node) => [
  ...(node.type === 'leafDirective' && node.name === 'post-list' ? [node] : []),
  ...(node.children ?? []).flatMap(listsIn),
];

// The line `line`, on which a list drawn by the presentation `name` opens at `from`, as Konzilo names it.
function named(line, from, name) {
  if (!line.startsWith(OPENING, from)) return line;
  const open = from + OPENING.length - 1;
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

// The source file of a post, `text`, with its lists named as Konzilo names them, every other byte as it
// was, or `text` itself where there is none to name, or where the intake cannot read the file. A list
// is what the site's own reader reads as one, so one shown in a code block stays as it is.
export function listsNamed(text) {
  if (!text.includes(OPENING)) return text;
  const { fields, body } = postParts(text);
  if (fields === undefined) return text;
  const head = FRONTMATTER.exec(text)[0];
  const lines = text.slice(head.length).split('\n');
  for (const { attributes, position: { start } } of listsIn(reader.tree(body, { math: false }))) {
    if (NAMED.has(attributes?.presentation)) lines[start.line - 1] = named(lines[start.line - 1], start.column - 1, attributes.presentation);
  }
  return `${head}${lines.join('\n')}`;
}
