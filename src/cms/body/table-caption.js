// A table's caption in the body field (ADR 0021, ADR 0030). The field holds a caption as a block
// of its own above its table, since a table's children are rows to the table editor. This module
// is the part with no editor in it: a structured table the field can hold, read as a caption and a
// table as remark's tree has them, and the two written back in the format's one fixed shape
// (content-format.md, *Structured tables*).
//
// The field holds a structured table that has a caption, one header row, rows below it, no footer
// section and no merged cell, and whose form is the one the field writes: a table it would write
// otherwise, by a byte, stays source, so that opening one never changes it.

const ALIGNED = /^ style="text-align: (left|center|right)"$/;
const MARKS = { strong: 'strong', em: 'emphasis', del: 'delete', sup: 'superscript', sub: 'subscript' };
const TAGS = Object.fromEntries(Object.entries(MARKS).map(([tag, type]) => [type, tag]));
const TAG = /<(\/?)([a-z]+)((?: [a-z]+="[^"]*")*)>/y;

const textOf = (value) => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;');
const addressOf = (value) => value.replaceAll('&', '&amp;').replaceAll('"', '&quot;');
const decoded = (value) => value.replace(/&(amp|lt|quot);/g, (_, name) => ({ amp: '&', lt: '<', quot: '"' })[name]);

// The inline HTML of a caption or a cell as remark's inline nodes, or null where it holds what
// the field has no mark for.
function inlineOf(html) {
  const root = { children: [] };
  const stack = [{ tag: null, node: root }];
  let text = '';
  const flush = () => {
    if (text !== '') stack.at(-1).node.children.push({ type: 'text', value: decoded(text) });
    text = '';
  };
  for (let at = 0; at < html.length;) {
    if (html[at] !== '<') {
      text += html[at];
      at += 1;
      continue;
    }
    TAG.lastIndex = at;
    const tag = TAG.exec(html);
    if (tag === null) return null;
    const [whole, closing, name, attributes] = tag;
    at += whole.length;
    flush();
    if (closing) {
      if (stack.length === 1 || stack.at(-1).tag !== name || attributes !== '') return null;
      stack.pop();
      continue;
    }
    if (name === 'code') {
      const end = html.indexOf('</code>', at);
      if (attributes !== '' || end === -1 || html.slice(at, end).includes('<')) return null;
      stack.at(-1).node.children.push({ type: 'inlineCode', value: decoded(html.slice(at, end)) });
      at = end + '</code>'.length;
      continue;
    }
    const href = name === 'a' ? /^ href="([^"]*)"$/.exec(attributes) : null;
    if (name === 'a' ? href === null : !MARKS[name] || attributes !== '') return null;
    const node = href ? { type: 'link', url: decoded(href[1]), title: null, children: [] } : { type: MARKS[name], children: [] };
    stack.at(-1).node.children.push(node);
    stack.push({ tag: name, node });
  }
  flush();
  return stack.length === 1 ? root.children : null;
}

// Inline nodes as the format's HTML, or null where one has no form there: a formula, say.
function htmlOf(nodes) {
  let out = '';
  for (const node of nodes ?? []) {
    let written;
    if (node.type === 'text') written = textOf(node.value);
    else if (node.type === 'inlineCode') written = `<code>${textOf(node.value)}</code>`;
    else if (node.type === 'link') {
      const inner = node.title ? null : htmlOf(node.children);
      written = inner === null ? null : `<a href="${addressOf(node.url)}">${inner}</a>`;
    } else if (TAGS[node.type]) {
      const inner = htmlOf(node.children);
      written = inner === null ? null : `<${TAGS[node.type]}>${inner}</${TAGS[node.type]}>`;
    } else written = null;
    if (written === null) return null;
    out += written;
  }
  return out;
}

// Whether a caption holds more than spaces, which the format takes for no caption.
export function hasCaption(caption) {
  const holds = (nodes) => (nodes ?? []).some((node) => (node.type === 'text' ? /[^ \t]/.test(node.value) : node.children ? holds(node.children) : true));
  return holds(caption.children);
}

// A caption and the table below it in the structured form, or null where the table holds what
// that form cannot. A column's alignment is said on each of its cells.
export function structuredTable(caption, table) {
  const said = htmlOf(caption.children);
  if (said === null) return null;
  const align = table.align ?? [];
  const rowOf = (row, tag) => {
    let out = '';
    for (const [index, cell] of row.children.entries()) {
      const inner = htmlOf(cell.children);
      if (inner === null) return null;
      out += `<${tag}${align[index] ? ` style="text-align: ${align[index]}"` : ''}>${inner}</${tag}>`;
    }
    return `<tr>${out}</tr>`;
  };
  const [head, ...rows] = table.children;
  const written = [rowOf(head, 'th'), ...rows.map((row) => rowOf(row, 'td'))];
  if (written.includes(null)) return null;
  const [headRow, ...bodyRows] = written;
  return ['<table>', `<caption>${said}</caption>`, '<thead>', headRow, '</thead>', ...(bodyRows.length > 0 ? ['<tbody>', ...bodyRows, '</tbody>'] : []), '</table>'].join('\n');
}

const SHAPE = /^<table>\n<caption>(.*)<\/caption>\n<thead>\n(<tr>.*<\/tr>)\n<\/thead>\n<tbody>\n((?:<tr>.*<\/tr>\n)+)<\/tbody>\n<\/table>$/;
const CELL = /<(th|td)((?: [a-z]+="[^"]*")*)>(.*?)<\/\1>/gy;

// A row's cells: [{ align, children }], or null.
function cellsOf(line, tag) {
  const inner = line.slice('<tr>'.length, -'</tr>'.length);
  const cells = [];
  CELL.lastIndex = 0;
  let end = 0;
  for (let found = CELL.exec(inner); found !== null; found = CELL.exec(inner)) {
    const [, name, attributes, html] = found;
    const align = attributes === '' ? null : ALIGNED.exec(attributes)?.[1];
    const children = name === tag && align !== undefined ? inlineOf(html) : null;
    if (children === null) return null;
    cells.push({ align, children });
    end = CELL.lastIndex;
  }
  return end === inner.length && cells.length > 0 ? cells : null;
}

// A structured table the field holds, as [caption, table] in remark's tree, or null where it
// stays source: one with a footer section, a merged cell, no caption or no row below its
// header, or one the field would write otherwise.
export function captionedTable(html) {
  const shape = SHAPE.exec(html);
  if (shape === null) return null;
  const [, captionHtml, headLine, bodyLines] = shape;
  const caption = inlineOf(captionHtml);
  const head = cellsOf(headLine, 'th');
  const body = bodyLines.trimEnd().split('\n').map((line) => cellsOf(line, 'td'));
  if (caption === null || head === null || body.some((cells) => cells?.length !== head.length)) return null;
  const read = [
    { type: 'tableCaption', children: caption },
    { type: 'table', align: head.map(({ align }) => align), children: [head, ...body].map((cells) => ({ type: 'tableRow', children: cells.map(({ children }) => ({ type: 'tableCell', children })) })) },
  ];
  return hasCaption(read[0]) && structuredTable(...read) === html ? read : null;
}
