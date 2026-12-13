// Which block of a body the live preview's page marks for a refusal (ADR 0032): the component the
// refused block stands in, the nearest one, itself where it is one, and, where it stands in none,
// the block at the top of the body it is or is part of, a list for its item, a table for its cell
// and a quote for its block. Where a component and one it stands in would both be marked, the
// outer alone is, and holds the refusals of both.
//
// A block is named by its path, as a refusal names it: counted from 1, `2.1` the first block in
// the second (format/body.js). The page's mark of the same block, `data-konzilo-block`, counts
// from 0, `1.0`, as the structure field's tree does. It imports nothing, so that the preview's
// runs, the pane and a field go by the one rule.

// Whether `path` is a block's path, as a refusal names a block of the page: steps from 1 with a
// dot between them, and nothing else, as `footnote a` is.
export const isBlockPath = (path) => typeof path === 'string' && /^[1-9]\d*(?:\.[1-9]\d*)*$/.test(path);

// The page's mark of the block at a path, and the path of the block with a mark.
export const markOfPath = (path) => path.split('.').map((step) => Number(step) - 1).join('.');
export const pathOfMark = (mark) => mark.split('.').map((step) => Number(step) + 1).join('.');

// The marks of the blocks `marked`, each { path, count, before }, as the preview answers them
// (preview/runner.js), as the page is told them, by the gate as it writes the page and by the
// pane after each answer (preview/refused-marks.js): each [mark, count, before], the block by its
// mark on the page, how many refusals it holds, and whether it is drawn as it last looked.
export const marksOnPage = (marked) => marked.map(({ path, count, before }) => [markOfPath(path), count, before]);

// Whether the block at `path` is the block at `outer`, or stands in it.
export const isWithin = (path, outer) => path === outer || path.startsWith(`${outer}.`);

// What `found(steps)` gives for the block at a path, or for the nearest block above it that it
// gives anything for, as a table for its cell; null where it gives nothing all the way up.
// `steps`: the path's steps, the outermost first, handed on as they are.
export function nearestAbove(steps, found) {
  for (let depth = steps.length; depth > 0; depth -= 1) {
    const block = found(steps.slice(0, depth));
    if (block) return block;
  }
  return null;
}

// The path of the block the page marks for a refusal that stands on the block at `path`, or null
// where it stands on no block of the body, as a footnote's text does. `isComponent(path)`: whether
// the block at a path is a component, a directive.
export function markedFor(path, isComponent) {
  if (!isBlockPath(path)) return null;
  const steps = path.split('.');
  return nearestAbove(steps, (above) => (isComponent(above.join('.')) ? above.join('.') : null)) ?? steps[0];
}

const inOrder = (one, other) => {
  const [a, b] = [one.split('.').map(Number), other.split('.').map(Number)];
  for (let at = 0; at < Math.min(a.length, b.length); at += 1) if (a[at] !== b[at]) return a[at] - b[at];
  return a.length - b.length;
};

// The blocks the page marks for refusals that stand on the blocks at `paths`, one path for each
// refusal: each { path, count }, the block and how many of the refusals it holds, in the body's
// order. A refusal that stands on no block of the body is in none of them.
export function markedBlocks(paths, isComponent) {
  const found = paths.map((path) => markedFor(path, isComponent)).filter((path) => path !== null);
  const outer = [...new Set(found)].filter((path) => !found.some((other) => other !== path && isWithin(path, other))).sort(inOrder);
  return outer.map((path) => ({ path, count: found.filter((one) => isWithin(one, path)).length }));
}
