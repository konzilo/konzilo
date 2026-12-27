// Questions and answers in a body (ADR 0090): the blocks of a component whose declaration
// says that it holds them (`questions: true`, format/components.js), read by the two rules
// Konzilo's accordion is drawn by too:
//
// - **Its items:** every heading at the level of the component's first heading begins an item,
//   and the blocks after it, up to the next such heading, are its own; what stands before the
//   first heading belongs to no item (seriesItems() of konzilo-components/items.js).
// - **A question:** a text that ends in a question mark, the Latin one, the full-width one of
//   Chinese and Japanese, or the Arabic one, which Persian and Urdu share.
//
// A component holds questions where it has items and every item's heading is one; each is then
// { name, answer }, its heading's plain text and its blocks' as the answer. It reads a body as
// Sätteri's Markdown tree (mdast), and imports nothing of Node's, so that anything that has the
// tree may ask.

import { seriesItems } from './konzilo-components/items.js';

const QUESTION = /[?？؟]$/u;

// Whether a text, trimmed, is a question.
export const isQuestion = (text) => QUESTION.test(String(text ?? '').trim());

// Whether a component's items are questions, by the texts of their headings: there is one at least,
// and every one is a question. An accordion they hold for says so in its markup,
// `data-konzilo-all-questions` (src/design/render/render.js).
export const allQuestions = (headings) => headings.length > 0 && headings.every(isQuestion);

// The items of a component's blocks: { intro, items }, each item { heading, blocks }.
const itemsOf = (blocks) => seriesItems(blocks, { levelOf: (block) => (block.type === 'heading' ? block.depth : null) });

// The questions and answers of a body's tree, `tree`, in order: those of each component named in
// `names` that holds them, at any depth of the body, in one list. One such component within
// another's answer is part of that answer, and gives no questions of its own.
export function questionsIn(tree, names) {
  const wanted = new Set(names);
  const found = [];
  const visit = (node) => {
    if (node.type === 'containerDirective' && wanted.has(node.name)) {
      const { items } = itemsOf(node.children ?? []);
      const asked = items.map(({ heading, blocks }) => ({ name: mdastPlainText(heading), answer: blocks.map(mdastPlainText).filter(Boolean).join('\n\n') }));
      if (allQuestions(asked.map(({ name }) => name))) {
        for (const question of asked) found.push(question);
        return;
      }
    }
    for (const child of node.children ?? []) visit(child);
  };
  visit(tree);
  return found;
}

// What is no text of a block: raw HTML, such as a heading's anchor, an image and a footnote.
const NO_TEXT = new Set(['html', 'image', 'imageReference', 'footnoteReference', 'footnoteDefinition', 'thematicBreak']);
// The blocks whose children stand on lines of their own.
const OF_LINES = new Set(['root', 'list', 'listItem', 'blockquote', 'table', 'containerDirective']);

// A Markdown tree's node's plain text: its text, without markup, a block of blocks a line for each,
// trimmed.
export function mdastPlainText(node) {
  if (NO_TEXT.has(node.type)) return '';
  if (node.type === 'break') return ' ';
  if (typeof node.value === 'string') return node.value;
  const parts = (node.children ?? []).map(mdastPlainText);
  if (node.type === 'tableRow') return parts.join(' ').trim();
  if (node.type === 'blockquote' || node.type === 'containerDirective' || node.type === 'root') return parts.filter(Boolean).join('\n\n').trim();
  return OF_LINES.has(node.type) ? parts.filter(Boolean).join('\n').trim() : parts.join('').trim();
}
