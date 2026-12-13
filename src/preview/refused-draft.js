// A draft the site refuses, as the live preview draws it all the same (ADR 0032): where every
// refusal it has stands on a block of its body, each block the page marks for them
// (cms/preview/marked-blocks.js) is written as it last went through, while its form has been open,
// or, where it never did, as a stand-in, a paragraph that holds nothing to read, and the rest of
// the body as the form holds it. The body so written is one the site takes, so that its page is
// drawn and follows the form, and the page's own layer draws each marked block as refused
// (refused-marks.js). No build and no share link reads it: it is the preview's own.
//
// Whether the site takes what stands in for a block is asked of the site itself, `check`, since
// only its intake can say. A block's last look it refuses where it stands now gives way to the
// stand-in, and a stand-in it refuses where it stands, as a component that takes no paragraph
// does, gives way to the component around it, marked in its place. A draft that cannot be drawn
// so, one with a refusal that stands on no block among them, is told as such, and its last good
// page stays.

import { isWithin, markedFor } from '../cms/preview/marked-blocks.js';

// What stands in for a block that never went through: a paragraph of one word joiner, which shows
// nothing, takes a line's height at most, and is no text anyone writes.
export const STAND_IN = '⁠';

// How many times the site is asked whether it takes a body with blocks stood in for.
const ROUNDS = 6;
// How alike two blocks of one kind must be, more than this, for one to be the other changed,
// where blocks of that kind were added or taken out beside them (alike()): a block taken for
// another would be drawn as that other last looked, so a block is rather taken for new.
const ALIKE = 0.5;

const DIRECTIVES = new Set(['containerDirective', 'leafDirective']);

// A body's blocks as a tree, as the body check counts them (format/body.js): each { path, name,
// component, line, from, to, text, children }, its path from 1, whether it is a directive, the
// line it begins on, where it is written in `source` and what is written there, and, for a
// container, the blocks it holds. A footnote's text and a directive's label are no blocks.
// `tree(source)`: the site's reader's tree of a body.
export function bodyBlocks(source, tree) {
  const blocksOf = (nodes, above) => {
    const blocks = [];
    for (const node of nodes ?? []) {
      if (node.type === 'footnoteDefinition' || node.data?.directiveLabel) continue;
      const path = `${above}${blocks.length + 1}`;
      const { start, end } = node.position;
      blocks.push({
        path,
        name: DIRECTIVES.has(node.type) ? node.name : node.type,
        component: DIRECTIVES.has(node.type),
        line: start.line,
        from: start.offset,
        to: end.offset,
        text: source.slice(start.offset, end.offset),
        children: node.type === 'containerDirective' ? blocksOf(node.children, `${path}.`) : [],
      });
    }
    return blocks;
  };
  return { children: blocksOf(tree(source).children, '') };
}

// The block at a path of a tree of blocks, or null.
function blockAt(root, path) {
  let at = root;
  for (const step of path.split('.')) {
    at = at.children?.[Number(step) - 1];
    if (!at) return null;
  }
  return at;
}

// The words a block holds, the first few hundred, which tell two blocks of a kind apart: a
// container's without the line it opens on, and a leaf directive's without its name, since every
// block of the kind has those.
const WORDS = 300;
function wordsOf({ text, name, component, children }) {
  const held = component && children.length > 0 ? text.slice(text.indexOf('\n') + 1) : text;
  const words = held.match(/[\p{L}\p{N}]+/gu) ?? [];
  return (component && children.length === 0 && words[0] === name ? words.slice(1) : words).slice(0, WORDS);
}

// How many of the steps of two lists are the same, in the same order, taking `gain(a, b)` for a
// step of one with a step of the other, nothing where it gives none: the most that can be taken,
// as a table from each place of the two on.
function mostFrom(one, other, gain) {
  const most = Array.from({ length: one.length + 1 }, () => new Array(other.length + 1).fill(0));
  for (let a = one.length - 1; a >= 0; a -= 1) {
    for (let b = other.length - 1; b >= 0; b -= 1) {
      most[a][b] = Math.max(most[a + 1][b], most[a][b + 1], most[a + 1][b + 1] + gain(one[a], other[b]));
    }
  }
  return most;
}

// How alike two blocks are, from 0 to 1: the share of the words of the one that holds fewer that
// the other holds too, in the same order, so that a block written on is still the block it was;
// 0 where either holds no word.
function alike(one, other) {
  const [words, others] = [wordsOf(one), wordsOf(other)];
  if (words.length === 0 || others.length === 0) return 0;
  return mostFrom(words, others, (word, another) => (word === another ? 1 : 0))[0][0] / Math.min(words.length, others.length);
}

// Which of the blocks `then` each of the blocks `now` was, by its place in `now`: the same text
// first, in the same order, and between two such, a block changed where it stood: where as many
// blocks of its kind stand there as stood, each in its turn, and else, as where one of its kind
// was added or taken out there, those most alike taken together, in the order they stand.
function pairs(then, now) {
  const longest = mostFrom(then, now, (one, other) => (one.text === other.text ? 1 : -Infinity));
  const was = new Array(now.length).fill(null);
  const between = (fromA, toA, fromB, toB) => {
    const [stood, stand] = [then.slice(fromA, toA), now.slice(fromB, toB)];
    for (const name of new Set(stand.map((block) => block.name))) {
      const [before, after] = [stood.filter((block) => block.name === name), stand.filter((block) => block.name === name)];
      if (before.length === after.length) {
        after.forEach((block, turn) => {
          was[now.indexOf(block)] = before[turn];
        });
        continue;
      }
      const scores = new Map(before.map((one) => [one, new Map(after.map((other) => [other, alike(one, other)]))]));
      const gain = (one, other) => (scores.get(one).get(other) > ALIKE ? scores.get(one).get(other) : -Infinity);
      const most = mostFrom(before, after, gain);
      for (let [a, b] = [0, 0]; a < before.length && b < after.length;) {
        if (most[a][b] === most[a + 1][b + 1] + gain(before[a], after[b])) {
          was[now.indexOf(after[b])] = before[a];
          a += 1;
          b += 1;
        } else if (most[a][b] === most[a + 1][b]) a += 1;
        else b += 1;
      }
    }
  };
  let [a, b, gapA, gapB] = [0, 0, 0, 0];
  while (a < then.length && b < now.length) {
    if (then[a].text === now[b].text && longest[a][b] === longest[a + 1][b + 1] + 1) {
      between(gapA, a, gapB, b);
      was[b] = then[a];
      a += 1;
      b += 1;
      [gapA, gapB] = [a, b];
    } else if (longest[a + 1][b] >= longest[a][b + 1]) a += 1;
    else b += 1;
  }
  between(gapA, then.length, gapB, now.length);
  return was;
}

// What the block at `path` of the body `now` was in the body `then`, level by level, or null
// where it was not there, or was a stand-in.
function lastLook(then, now, path) {
  let [before, after] = [then, now];
  for (const step of path.split('.')) {
    if (!before) return null;
    before = pairs(before.children, after.children)[Number(step) - 1];
    after = after.children[Number(step) - 1];
  }
  return before && before.text.trim() !== STAND_IN ? before : null;
}

// The component the block at `path` stands in, the nearest, or null.
function componentAround(root, path) {
  const steps = path.split('.');
  for (let depth = steps.length - 1; depth > 0; depth -= 1) {
    const at = steps.slice(0, depth).join('.');
    if (blockAt(root, at)?.component) return at;
  }
  return null;
}

const onBlock = ({ field = null, block }) => field === null && typeof block?.path === 'string';
const sameAs = ({ field = null, block, attribute, name, values, reason }) => JSON.stringify([field?.name ?? field, block?.path, attribute, name ?? reason, values]);

// The body with each block at `looks` written as its look says, the block's text as it last went
// through or the stand-in.
function written(body, now, looks) {
  let shown = body;
  for (const [path, text] of [...looks].sort(([one], [other]) => blockAt(now, other).from - blockAt(now, one).from)) {
    const { from, to } = blockAt(now, path);
    shown = `${shown.slice(0, from)}${text}${shown.slice(to)}`;
  }
  return shown;
}

// Whether the body `shown` reads as `now` does down to each block at `looks`, with that block's
// look where the block was: the paths of those that do not.
function misread(shown, now, looks, tree) {
  const read = bodyBlocks(shown, tree);
  const wrong = [];
  for (const [path, text] of looks) {
    const steps = path.split('.');
    const levels = steps.map((_, depth) => steps.slice(0, depth).join('.'));
    const sameCount = levels.every((above) => (above === '' ? read : blockAt(read, above))?.children.length === (above === '' ? now : blockAt(now, above)).children.length);
    if (!sameCount || blockAt(read, path)?.text !== text) wrong.push(path);
  }
  return wrong;
}

// A refusal of the body `shown`, found only once blocks were stood in for, told by the lines of
// the body the form holds: the block it stands on begins as many lines later, or earlier, there.
function inForm(refusal, now, read) {
  const steps = refusal.block.path.split('.');
  for (let depth = steps.length; depth > 0; depth -= 1) {
    const at = steps.slice(0, depth).join('.');
    const [here, there] = [blockAt(now, at), blockAt(read, at)];
    if (!here || !there) continue;
    const moved = here.line - there.line;
    return { ...refusal, ...(refusal.line === undefined ? {} : { line: refusal.line + moved }), ...(refusal.written ? { written: { ...refusal.written, line: refusal.written.line + moved } } : {}) };
  }
  return refusal;
}

// A refused draft's body as the preview draws it. `body`: as the form holds it. `refusals`: what
// the site refuses it for, each as the pane is answered (runner.js), its block by its path.
// `before`: the body as the preview last drew it while the form has been open, or null. `tree`:
// the site's reader's tree of a body. `check(body)`: the refusals the site gives the draft with
// that body in place of its own.
//
// Gives { body, marked, refusals }: the body to draw, or null where the draft cannot be drawn;
// `marked`, each block the page marks, { path, count, before }, its path, how many of the
// refusals it holds, and whether it is drawn as it last looked, rather than as a stand-in; and
// `refusals`, those given with any the site found only once blocks were stood in for.
export async function drawnAround({ body, refusals, before = null, tree, check }) {
  const all = [...refusals];
  const known = new Set(all.map(sameAs));
  const notDrawn = () => ({ body: null, marked: [], refusals: all });
  const now = bodyBlocks(body, tree);
  const then = before === null ? null : bodyBlocks(before, tree);
  const isComponent = (path) => blockAt(now, path)?.component === true;
  // Each marked block's look: its own text as it last went through, or the stand-in, as for a
  // block refused as it was last drawn, which the site would refuse again.
  const looks = new Map();
  const lookOf = (path) => {
    const last = then === null ? null : lastLook(then, now, path);
    return last && last.text !== blockAt(now, path).text ? last.text : STAND_IN;
  };
  const mark = (path, look = lookOf(path)) => {
    for (const inner of [...looks.keys()]) if (isWithin(inner, path)) looks.delete(inner);
    looks.set(path, look);
  };

  let pending = refusals;
  for (let round = 0; round < ROUNDS; round += 1) {
    // The marks this round has made or changed, each once.
    const settled = new Set();
    for (const refusal of pending) {
      if (!onBlock(refusal)) return notDrawn();
      const target = markedFor(refusal.block.path, isComponent);
      if (target === null || blockAt(now, target) === null) return notDrawn();
      const holder = [...looks.keys()].find((path) => isWithin(target, path));
      if (holder === undefined) {
        mark(target);
        settled.add(target);
      } else if (round > 0 && !settled.has(holder)) {
        // What stands there for it is refused where it stands.
        settled.add(holder);
        if (looks.get(holder) !== STAND_IN) looks.set(holder, STAND_IN);
        else {
          const around = componentAround(now, holder);
          if (around === null) return notDrawn();
          mark(around);
          settled.add(around);
        }
      }
    }
    // A last look that reads otherwise where it stands now, as one fenced for another depth
    // does, gives way to the stand-in.
    let shown = written(body, now, looks);
    const wrong = misread(shown, now, looks, tree);
    if (wrong.length > 0) {
      for (const path of wrong) looks.set(path, STAND_IN);
      shown = written(body, now, looks);
      if (misread(shown, now, looks, tree).length > 0) return notDrawn();
    }
    pending = await check(shown);
    const read = bodyBlocks(shown, tree);
    for (const refusal of pending) {
      const ofStandIn = onBlock(refusal) && [...looks.keys()].some((path) => isWithin(refusal.block.path, path) || isWithin(path, refusal.block.path));
      const told = onBlock(refusal) ? inForm(refusal, now, read) : refusal;
      if (ofStandIn || known.has(sameAs(told))) continue;
      known.add(sameAs(told));
      all.push(told);
    }
    if (pending.length === 0) {
      const marked = [...looks]
        .sort(([one], [other]) => blockAt(now, one).from - blockAt(now, other).from)
        .map(([path, look]) => ({ path, count: all.filter((one) => onBlock(one) && isWithin(one.block.path, path)).length, before: look !== STAND_IN }));
      return { body: shown, marked, refusals: all };
    }
  }
  return notDrawn();
}
