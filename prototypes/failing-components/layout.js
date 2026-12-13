// PROTOTYPE, throwaway. Where each block of a body is written: its first and last line in the
// Markdown, by its place in the tree, found the way the structure field's model reads a body, so
// that a block's place there is its place here. It is what lets the Markdown show how far each
// directive reaches, and the two views of the field keep to the same block.

const OPEN = /^(:{3,})([a-z][a-z0-9-]*)(\{.*\})?\s*$/;
const LEAF = /^::([a-z][a-z0-9-]*)(?:\[(.*)\])?(\{.*\})?\s*$/;
const CODE = /^(`{3,}|~{3,})/;
const ITEM = /^(?:- |\d+\. )/;

function blocksIn(lines) {
  const blocks = [];
  const walk = (from, to, parent, depth) => {
    let at = from;
    let index = 0;
    const put = (line, end, more = {}) => {
      const block = { path: [...parent, index], line, end, ...more };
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
        // A fence that is never closed is no directive yet, and is read as the text it is.
        if (end < to) {
          const block = put(at, end, { directive: true, depth, name: open[2] });
          walk(at + 1, end, block.path, depth + 1);
          at = end + 1;
          continue;
        }
      }
      if (LEAF.test(line)) {
        put(at, at);
        at += 1;
        continue;
      }
      const code = CODE.exec(line);
      if (code) {
        let close = at + 1;
        while (close < to && !lines[close].startsWith(code[1])) close += 1;
        put(at, Math.min(close, to - 1));
        at = close + 1;
        continue;
      }
      let end = at;
      while (end < to && lines[end].trim() !== '') end += 1;
      const block = put(at, end - 1);
      // A list's items, each from its own line to the line before the next one's.
      if (ITEM.test(line)) {
        const starts = [];
        for (let row = at; row < end; row += 1) if (ITEM.test(lines[row])) starts.push(row);
        starts.forEach((row, item) => blocks.push({ path: [...block.path, item], line: row, end: (starts[item + 1] ?? end) - 1 }));
      }
      at = end;
    }
  };
  walk(0, lines.length, [], 0);
  return blocks;
}

let last = null;
// The layout of a body: `directives`, each { path, line, end, depth, name }, outermost first;
// `where(path)`, the block at a place in the tree, or the nearest above it that is written;
// `pathAt(line)`, the innermost block a line is in, a line between blocks being in the directive
// round it; `directiveAt(line)`, the innermost directive round a line; `offsetOf(line)`, where a
// line begins in the text.
export function layoutOf(value) {
  if (last?.value === value) return last.layout;
  const lines = value.split('\n');
  const blocks = blocksIn(lines);
  const byKey = new Map(blocks.map((block) => [block.path.join('.'), block]));
  const holding = (line) => blocks.filter((block) => block.line <= line && line <= block.end);
  const layout = {
    lines,
    directives: blocks.filter((block) => block.directive),
    where(path) {
      for (let length = path.length; length > 0; length -= 1) {
        const block = byKey.get(path.slice(0, length).join('.'));
        if (block) return block;
      }
      return null;
    },
    pathAt: (line) => holding(line).at(-1)?.path ?? null,
    directiveAt: (line) => holding(line).filter((block) => block.directive).at(-1) ?? null,
    offsetOf: (line) => lines.slice(0, line).reduce((sum, one) => sum + one.length + 1, 0),
  };
  last = { value, layout };
  return layout;
}
