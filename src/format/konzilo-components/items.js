// How a form's blocks part into items (docs/spec/directives.md, Rules for every directive): every heading at the level of
// the first begins an item, and what follows, up to the next, is its own; what stands before the first is the intro. The
// renderer reads the core's tree with it and the checks the core's body model, so each gives the readings of its own.
// The Konzilo core reads an accordion's items by the same rule, since its declaration says it holds questions and answers
// (`questions` in components.json; the core's src/format/questions.js): a change here is a change there.
//
// A card's picture and eyebrows may stand right after its heading or right before it (`leading`). The items are read as
// written, each heading's blocks after it; then a run of pictures and eyebrows at the end of what stands before a heading
// moves to that heading's card, unless the card before would lose a run that is all it holds, written right after its
// own heading, or the next card has a block of that kind after its heading already, one of its own: a run at the end of
// its blocks is the card after's where that card takes it, so three cards with each picture before its heading have one
// each.

/**
 * @template B
 * @param {B[]} blocks The blocks in order.
 * @param {object} readings
 * @param {(block: B) => number | null} readings.levelOf A heading's level, null for any other block.
 * @param {(block: B) => 'picture' | 'eyebrow' | null} [readings.kindOf] What a block that may lead a card is.
 * @param {boolean} [readings.leading] Whether pictures and eyebrows may stand before their item's heading.
 * @returns {{ intro: B[], items: { heading: B, before: B[], blocks: B[] }[] }}
 */
export function seriesItems(blocks, { levelOf, kindOf = () => null, leading = false }) {
  const first = blocks.findIndex((block) => levelOf(block) !== null);
  if (first < 0) return { intro: [...blocks], items: [] };
  const level = levelOf(blocks[first]);
  const intro = blocks.slice(0, first);
  const items = [];
  for (const block of blocks.slice(first)) {
    if (levelOf(block) === level) items.push({ heading: block, before: [], blocks: [] });
    else items.at(-1).blocks.push(block);
  }
  if (!leading) return { intro, items };
  const kinds = (nodes) => new Set(nodes.map(kindOf).filter(Boolean));
  // Where the run of pictures and eyebrows that what stands before each heading ends with begins: the intro's before
  // the first card, the card before's before each other.
  const sources = [intro, ...items.map((item) => item.blocks)];
  const starts = sources.map((source) => {
    let from = source.length;
    while (from > 0 && kindOf(source[from - 1])) from -= 1;
    return from;
  });
  // Whether a card keeps the run before it where it was, for a block of that kind after its heading. Its own blocks are
  // those up to the run they end with, which the card after takes, and that run too where it is the last card's or the
  // card after keeps the run before it: so the cards are read from the last.
  const keeps = items.map(() => false);
  for (let index = items.length - 1; index > 0; index -= 1) {
    const { blocks } = items[index];
    const own = index === items.length - 1 || keeps[index + 1] ? blocks : blocks.slice(0, starts[index + 1]);
    const has = kinds(own);
    keeps[index] = [...kinds(sources[index].slice(starts[index]))].some((kind) => has.has(kind));
  }
  items.forEach((item, index) => {
    const source = sources[index];
    const from = starts[index];
    if (from === source.length) return;
    if (index > 0 && (keeps[index] || (items[index - 1].before.length === 0 && from === 0))) return;
    item.before = source.splice(from);
  });
  return { intro, items };
}
