// How the count beside Save leads to each refusal's block in turn (ADR 0097): a press asks the
// field that holds the next refused block to show it, in the view it has open, by an event on
// the editor's window (LEAD_EVENT, list.js); after the last block comes the first. A block
// several refusals stand on is one stop. A language no form shows is passed, since no field holds
// its body, and a field Sveltia has not drawn yet, which it does only once the field is in
// sight, is brought into sight and asked again.

import { blockMark, LEAD_EVENT } from './list.js';

// How often, and how many times, a field not drawn yet is asked again.
const ASKS_EVERY = 100;
const ASKS_AT_MOST = 30;

// The blocks the list's refusals stand on, each once, in the list's order:
// { locale, path, line, refusals }, `line` that of the first refusal on the block.
export function refusedBlocks(refusals) {
  const blocks = [];
  for (const refusal of refusals) {
    const held = blocks.find((block) => block.locale === refusal.locale && block.path === refusal.block.path);
    if (held) held.refusals.push(refusal);
    else blocks.push({ locale: refusal.locale, path: refusal.block.path, line: refusal.line, refusals: [refusal] });
  }
  return blocks;
}

// The block after `last`, the one last led to, { locale, path, line }: the next of `blocks`, and
// after the last the first; where `last` is none of them any more, as one put right, the next down
// its page, else the first of the language after.
export function blockAfter(blocks, last) {
  const at = blocks.findIndex((block) => block.locale === last.locale && block.path === last.path);
  if (at !== -1) return blocks[(at + 1) % blocks.length];
  const below = blocks.find((block) => block.locale === last.locale && block.line > last.line);
  if (below) return below;
  return blocks[(blocks.findLastIndex((block) => block.locale === last.locale) + 1) % blocks.length];
}

// `refusals()`: the list's, as they are now. `target`: where the fields listen, the editor's
// window. `fieldOf(locale)`: the element Sveltia draws the body's field in, in the form of that
// language, or null where no form of it is shown. Gives `lead()`, which leads to the next block
// and gives it, or null where none can be shown.
export function leader({ refusals, target = globalThis, fieldOf, later = (work, ms) => setTimeout(work, ms) }) {
  let last = null;

  // Whether a field showed the block, asked to by the event.
  const fieldShowed = (block) => !target.dispatchEvent(new CustomEvent(LEAD_EVENT, {
    cancelable: true,
    detail: { refusal: block.refusals[0], locale: block.locale, path: blockMark(block.path), line: block.line },
  }));

  const shown = (block) => {
    if (fieldShowed(block)) return true;
    const place = fieldOf(block.locale);
    if (!place) return false;
    place.scrollIntoView({ block: 'start' });
    let left = ASKS_AT_MOST;
    const again = () => {
      left -= 1;
      if (last !== block || fieldShowed(block) || left === 0) return;
      later(again, ASKS_EVERY);
    };
    later(again, ASKS_EVERY);
    return true;
  };

  return function lead() {
    const blocks = refusedBlocks(refusals());
    let block = last === null ? blocks[0] : blockAfter(blocks, last);
    for (let tried = 0; tried < blocks.length; tried += 1) {
      last = block;
      if (shown(block)) return block;
      block = blockAfter(blocks, block);
    }
    last = null;
    return null;
  };
}
