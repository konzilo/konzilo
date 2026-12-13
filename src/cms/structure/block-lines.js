// Where each block of a body is written: the lines of the Markdown a block of the structure
// field's tree stands on, by its path, and the block a line belongs to. The text is read line by
// line as the model reads it (model.js), so that a block's place in the tree is its place here,
// and it is read whatever it holds: a fence that is never closed is no directive yet, and is the
// text it is written as. It is what lets the Markdown view show how far each directive reaches,
// and the field's two views keep to the same block.

import { CODE, ITEM, LEAF, OPEN } from './model.js';

// A block as it is written: `path`, its place in the tree, and `key`, the same as the live preview
// marks its block, `0.2.1`; `line` and `end`, the first and the last line it is written on, from
// 0; `depth`, how many container directives stand round it; `kind`, `container` for a container
// directive, `leaf` for a leaf directive, `item` for a list's item and `text` for anything else;
// and `name`, a directive's.
function blocksIn(lines) {
  const blocks = [];
  const walk = (from, to, parent, depth) => {
    let at = from;
    let index = 0;
    const put = (line, end, kind, name = null) => {
      const path = [...parent, index];
      const block = { path, key: path.join('.'), line, end, depth, kind, name };
      blocks.push(block);
      index += 1;
      return block;
    };
    while (at < to) {
      const line = lines[at];
      if (line.trim() === '') {
        at += 1;
        continue;
      }
      const open = OPEN.exec(line);
      if (open) {
        let end = at + 1;
        while (end < to && lines[end].trim() !== open[1]) end += 1;
        if (end < to) {
          const block = put(at, end, 'container', open[2]);
          walk(at + 1, end, block.path, depth + 1);
          at = end + 1;
          continue;
        }
      }
      const leaf = LEAF.exec(line);
      if (leaf) {
        put(at, at, 'leaf', leaf[1]);
        at += 1;
        continue;
      }
      // A code block may hold blank lines, so it runs to its fence.
      const code = CODE.exec(line);
      if (code) {
        let close = at + 1;
        while (close < to && !lines[close].startsWith(code[1])) close += 1;
        put(at, Math.min(close, to - 1), 'text');
        at = close + 1;
        continue;
      }
      let end = at;
      while (end < to && lines[end].trim() !== '') end += 1;
      const block = put(at, end - 1, 'text');
      // A list's items, each from its own line to the line before the next one's.
      if (ITEM.test(line)) {
        const starts = [];
        for (let row = at; row < end; row += 1) if (ITEM.test(lines[row])) starts.push(row);
        starts.forEach((row, item) => {
          const path = [...block.path, item];
          blocks.push({ path, key: path.join('.'), line: row, end: (starts[item + 1] ?? end) - 1, depth, kind: 'item', name: null });
        });
      }
      at = end;
    }
  };
  walk(0, lines.length, [], 0);
  return blocks;
}

const keyOf = (path) => (Array.isArray(path) ? path.join('.') : String(path));

// The lines of a body's blocks. `lines`: the text's lines. `blocks`: every block, one that holds
// others before them. `directives`: the container directives among them, an outer one before
// those within it. `at(path)`: the block at a path, an array or its key, or the nearest above it
// that is written, else null. `blockAt(line)`: the innermost block a line is in, a line between
// the blocks of a directive being in that directive, else null. `near(line)`: the same, or for a
// line in no block the block that ends nearest above it, the outermost of them, else the first
// below. `directiveAt(line)`:
// the innermost container directive round a line, itself on the lines it opens and closes on.
// `offsetOf(line)`: where a line begins in the text, and `lineAt(offset)`: the line a place in the
// text is on.
export function blockLines(text) {
  const lines = (text ?? '').split('\n');
  const blocks = blocksIn(lines);
  const byKey = new Map(blocks.map((block) => [block.key, block]));
  const starts = [];
  let begins = 0;
  for (const line of lines) {
    starts.push(begins);
    begins += line.length + 1;
  }
  const holding = (line) => blocks.filter((block) => block.line <= line && line <= block.end);
  const blockAt = (line) => holding(line).at(-1) ?? null;
  return {
    lines,
    blocks,
    directives: blocks.filter((block) => block.kind === 'container'),
    at(path) {
      const steps = keyOf(path).split('.');
      for (let length = steps.length; length > 0; length -= 1) {
        const block = byKey.get(steps.slice(0, length).join('.'));
        if (block) return block;
      }
      return null;
    },
    blockAt,
    near(line) {
      const above = blocks.filter((block) => block.end < line);
      const last = Math.max(...above.map((block) => block.end));
      return blockAt(line) ?? above.find((block) => block.end === last) ?? blocks[0] ?? null;
    },
    directiveAt: (line) => holding(line).findLast((block) => block.kind === 'container') ?? null,
    offsetOf: (line) => starts[Math.min(Math.max(line, 0), starts.length - 1)],
    lineAt: (offset) => Math.max(0, starts.findLastIndex((start) => start <= offset)),
  };
}
