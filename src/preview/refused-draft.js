// A draft the site refuses, as the live preview draws it all the same (ADR 0032): where every
// refusal it has stands on a block of its body, each block the page marks for them
// (cms/preview/marked-blocks.js) is written as it last went through, while its form has been open,
// or, where it never did, as a stand-in, a paragraph that holds nothing to read, and the rest of
// the body as the form holds it. The body so written is one the site takes, so that its page is
// drawn and follows the form, and the page's own layer draws each marked block as refused
// (refused-marks.js). No build and no share link reads it: it is the preview's own.
//
// A block is known from one draft of an open form to the next by what it is, wherever it stands,
// and its last good source is kept by that, apart from what the preview draws: a refused block is
// drawn as itself last looked, or as a stand-in, and never as another block did.
//
// Whether the site takes what stands in for a block is asked of the site itself, `check`, since
// only its intake can say. A block's last look it refuses where it stands now gives way to the
// stand-in, and a stand-in it refuses where it stands, as a component that takes no paragraph
// does, gives way to the component around it, marked in its place. A draft that cannot be drawn
// so, one with a refusal that stands on no block among them, is told as such, and its last good
// page stays.

import { isWithin, markedFor, nearestAbove } from '../cms/preview/marked-blocks.js';

// What stands in for a block that never went through: a paragraph of one word joiner, which shows
// nothing, takes a line's height at most, and is no text anyone writes.
export const STAND_IN = '⁠';

// How many times the site is asked whether it takes a body with blocks stood in for.
const ROUNDS = 6;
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

// Every block of a tree of blocks, each before the blocks it holds.
function everyBlock(root) {
  const all = [];
  const gather = (blocks) => {
    for (const block of blocks) {
      all.push(block);
      gather(block.children);
    }
  };
  gather(root.children);
  return all;
}

// The body's blocks `now`, each known by what it was among the blocks `then`, as the form last
// held them, each { id, name, text, children }, or new, with an id from `next` on: gives { blocks,
// next }, the blocks as `then` has them, in the places of `now`, and the id the next new block
// gets. Whichever is doubtful is new, since a block taken for another would be drawn as that
// other last looked:
// - a block whose source is unchanged is the block that had it, wherever it stands now, with
//   every block it holds, the larger first, and of several with one source, each in its turn;
// - of the blocks left in a container known so, and in the body itself, one changed alone among
//   those of its kind is the one left of that kind where it stood, and so on within it;
// - any other is new.
function knownAgain(now, then, next) {
  const ids = new Map();
  const taken = new Set();
  const pair = (block, was) => {
    ids.set(block, was.id);
    taken.add(was);
    block.children.forEach((held, at) => {
      if (was.children[at]) pair(held, was.children[at]);
    });
  };
  // The blocks that had each source, in the body's order, the last first, and the next of them left.
  const bySource = Map.groupBy(everyBlock(then).reverse(), ({ name, text }) => `${name}\n${text}`);
  const nextWith = (source) => {
    const had = bySource.get(source);
    while (had?.length > 0 && taken.has(had.at(-1))) had.pop();
    return had?.at(-1);
  };
  for (const block of everyBlock(now).sort((one, other) => other.text.length - one.text.length)) {
    if (ids.has(block)) continue;
    const was = nextWith(`${block.name}\n${block.text}`);
    if (was) pair(block, was);
  }
  const changedAlone = (blocks, were) => {
    const left = Map.groupBy(blocks.filter((block) => !ids.has(block)), ({ name }) => name);
    const leftThen = Map.groupBy(were.filter((was) => !taken.has(was)), ({ name }) => name);
    for (const [name, ofKind] of left) {
      const ofKindThen = leftThen.get(name) ?? [];
      if (ofKind.length !== 1 || ofKindThen.length !== 1) continue;
      ids.set(ofKind[0], ofKindThen[0].id);
      taken.add(ofKindThen[0]);
      changedAlone(ofKind[0].children, ofKindThen[0].children);
    }
  };
  changedAlone(now.children, then.children);
  let fresh = next;
  const known = (blocks) => blocks.map((block) => {
    // A block's id before those of the blocks it holds, so that ids rise in the body's order.
    const id = ids.get(block) ?? (fresh += 1) - 1;
    return { id, name: block.name, text: block.text, children: known(block.children) };
  });
  const blocks = known(now.children);
  return { blocks, next: fresh };
}

// What the preview remembers of a draft's blocks once it has looked at the body whose blocks are
// `now`: `known`, those blocks known again, as knownAgain() gives them from `earlier`, what it
// remembered before, or null, and `marked`, the paths of the blocks the page marks, or null where
// the draft is not drawn. Gives { blocks, good, next }: the blocks as known; and each one's last
// good source by its id, its text as the site last took it where it stood: its own where it is
// drawn as written now, neither marked, nor within a marked block, nor around one, and else the
// one remembered. Only the blocks the body holds are remembered, so that it grows no larger than
// the body.
function rememberedOf(now, { blocks, next }, earlier, marked) {
  const good = new Map();
  const keep = (known, read) => known.forEach((block, at) => {
    const { path } = read[at];
    const asWritten = marked !== null && !marked.some((one) => isWithin(one, path) || isWithin(path, one));
    if (asWritten) good.set(block.id, block.text);
    else if (earlier?.good.has(block.id)) good.set(block.id, earlier.good.get(block.id));
    keep(block.children, read[at].children);
  });
  keep(blocks, now.children);
  return { blocks, good, next };
}

// The component the block at `path` stands in, the nearest, or null.
function componentAround(root, path) {
  return nearestAbove(path.split('.').slice(0, -1), (above) => (blockAt(root, above.join('.'))?.component ? above.join('.') : null));
}

const onBlock = ({ field = null, block }) => field === null && typeof block?.path === 'string';
// What a refusal is known by among a draft's: two with one key are one refusal.
const keyOfRefusal = ({ field = null, block, attribute, name, values, reason }) => JSON.stringify([field?.name ?? field, block?.path, attribute, name ?? reason, values]);

// The body with each block at `looks` written as its look says, the block's text as it last went
// through or the stand-in.
function stoodIn(body, now, looks) {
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
  // The block, or the nearest above it, that both bodies hold: how many lines it has moved by.
  const moved = nearestAbove(refusal.block.path.split('.'), (above) => {
    const [here, there] = [blockAt(now, above.join('.')), blockAt(read, above.join('.'))];
    return here && there ? { by: here.line - there.line } : null;
  });
  if (moved === null) return refusal;
  return { ...refusal, ...(refusal.line === undefined ? {} : { line: refusal.line + moved.by }), ...(refusal.written ? { written: { ...refusal.written, line: refusal.written.line + moved.by } } : {}) };
}

// A draft's body as the preview draws it. `body`: as the form holds it. `refusals`: what the site
// refuses it for, each as the pane is answered (runner.js), its block by its path, none for a
// draft it takes, which is drawn as written. `remembered`: what the preview remembers of the
// draft's blocks, as this gave it for the body the form held last while it has been open, or
// null. `tree`: the site's reader's tree of a body. `check(body)`: the refusals the site gives the
// draft with that body in place of its own.
//
// Gives { body, marked, refusals, remembered }: the body to draw, or null where the draft cannot
// be drawn; `marked`, each block the page marks, { path, count, before }, its path, how many of
// the refusals it holds, and whether it is drawn as it last looked, rather than as a stand-in;
// `refusals`, those given with any the site found only once blocks were stood in for; and
// `remembered`, what to remember of the blocks from here on.
export async function drawnAround({ body, refusals, remembered = null, tree, check }) {
  const all = [...refusals];
  const known = new Set(all.map(keyOfRefusal));
  const now = bodyBlocks(body, tree);
  // Each block as the preview knows it again.
  const blocksNow = knownAgain(now, { children: remembered?.blocks ?? [] }, remembered?.next ?? 1);
  const rememberedWith = (marked) => rememberedOf(now, blocksNow, remembered, marked);
  const notDrawn = () => ({ body: null, marked: [], refusals: all, remembered: rememberedWith(null) });
  if (refusals.length === 0) return { body, marked: [], refusals: all, remembered: rememberedWith([]) };
  const isComponent = (path) => blockAt(now, path)?.component === true;
  // A marked block's look: its last good source, or the stand-in, as for a block the preview has
  // none of, and for one refused as it last went through, which the site would refuse again.
  const looks = new Map();
  const lookOf = (path) => {
    const last = remembered?.good.get(blockAt({ children: blocksNow.blocks }, path).id);
    return last !== undefined && last !== blockAt(now, path).text ? last : STAND_IN;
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
    let shown = stoodIn(body, now, looks);
    const wrong = misread(shown, now, looks, tree);
    if (wrong.length > 0) {
      for (const path of wrong) looks.set(path, STAND_IN);
      shown = stoodIn(body, now, looks);
      if (misread(shown, now, looks, tree).length > 0) return notDrawn();
    }
    pending = await check(shown);
    const read = bodyBlocks(shown, tree);
    for (const refusal of pending) {
      const ofStandIn = onBlock(refusal) && [...looks.keys()].some((path) => isWithin(refusal.block.path, path) || isWithin(path, refusal.block.path));
      const told = onBlock(refusal) ? inForm(refusal, now, read) : refusal;
      if (ofStandIn || known.has(keyOfRefusal(told))) continue;
      known.add(keyOfRefusal(told));
      all.push(told);
    }
    if (pending.length === 0) {
      const marked = [...looks]
        .sort(([one], [other]) => blockAt(now, one).from - blockAt(now, other).from)
        .map(([path, look]) => ({ path, count: all.filter((one) => onBlock(one) && isWithin(one.block.path, path)).length, before: look !== STAND_IN }));
      return { body: shown, marked, refusals: all, remembered: rememberedWith(marked.map(({ path }) => path)) };
    }
  }
  return notDrawn();
}
