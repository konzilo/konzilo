// A built page's main content as Markdown, for its Markdown alternate.
//
// The page's main content is its one <main>, or the one element its design
// marks with `data-konzilo-main`. Inside it, dialog, nav, script, style and template
// are left out, and so are the right to object to counting without storage, the
// visitor's control and no content, wherever a body or a template places it,
// what stands beside the main content in the same <main>, marked with
// `data-konzilo-beside`, such as the posts related to an article's,
// the whole image a figure holds for the lightbox beside one cropped, and what
// the core writes for paper alone, a link's note, the list of addresses and a
// paged list's printed line (link-notes.js); an
// embed's panel becomes the link to its address that it holds, and a
// formula its LaTeX, `$…$` in the text and on lines of `$$` as a block.
// The front matter comes as the build wrote it, then the page's heading, the
// one of the first level the Markdown has: the page's own H1, or the heading
// of a hero whose H1 stands under it, else its title; then the body, without
// that heading. Every relative link and image is written from the page's
// canonical address.

import { htmlToHast } from 'satteri';
import { isFormulaBox, latexOf } from './formulas.js';
import { BESIDE_MARK } from '../design/render/parts.js';
import { styleAlignment } from './tables.js';

// The mark of the element that holds a page's main content.
export const MAIN_MARK = 'data-konzilo-main';

// The mark of what the core writes into a page for paper alone (link-notes.js).
export const PRINT_MARK = 'data-konzilo-print';

// The elements the main content leaves out, and the marks of those it leaves
// out besides, by their attributes' names, for every reader of a page's main
// content: this converter, and the link notes, which number the links of what
// it keeps.
export const LEFT_OUT = new Set(['dialog', 'nav', 'script', 'style', 'template']);
export const LEFT_OUT_MARKS = ['data-konzilo-consent-objection', 'data-konzilo-whole', BESIDE_MARK, PRINT_MARK];

const HEADINGS = { h1: 1, h2: 2, h3: 3, h4: 4, h5: 5, h6: 6 };
const INLINE = new Set(['a', 'abbr', 'b', 'bdi', 'bdo', 'br', 'cite', 'code', 'data', 'del', 'dfn', 'em', 'i', 'img', 'ins', 'kbd', 'mark', 'math', 'q', 's', 'samp', 'small', 'span', 'strike', 'strong', 'sub', 'sup', 'time', 'u', 'var', 'wbr']);

const isElement = (node) => node?.type === 'element';
const propertiesOf = (node) => node.properties ?? {};
const classesOf = (node) => {
  const { className, class: text } = propertiesOf(node);
  if (Array.isArray(className)) return className;
  return typeof (className ?? text) === 'string' ? (className ?? text).split(/\s+/) : [];
};
// An attribute's name as the tree's properties name it, `dataKonziloWhole`.
const propertyName = (attribute) => attribute.replace(/-([a-z])/g, (_, letter) => letter.toUpperCase());
// What the alternate leaves out: an element of LEFT_OUT, the right to object
// (src/consent/markup.js), `[data-konzilo-consent-objection]`, the whole image a figure
// holds beside one cropped to its context, the lightbox's, `[data-konzilo-whole]`
// (image-versions.js), what the core writes for paper, `[data-konzilo-print]`, and an
// icon, hidden from a screen reader, whose markup holds space of its own.
const isLeftOut = (node) => {
  const properties = propertiesOf(node);
  const icon = node.tagName === 'svg' && String(properties.ariaHidden ?? properties['aria-hidden']) === 'true';
  return icon || LEFT_OUT.has(node.tagName) || LEFT_OUT_MARKS.some((mark) => Object.hasOwn(properties, propertyName(mark)) || Object.hasOwn(properties, mark));
};
const isMarked = (node) => {
  const properties = propertiesOf(node);
  return Object.hasOwn(properties, propertyName(MAIN_MARK)) || Object.hasOwn(properties, MAIN_MARK);
};

function walk(node, visit) {
  for (const child of node.children ?? []) {
    if (isElement(child)) visit(child);
    walk(child, visit);
  }
}

// The element that holds the page's main content, or why none can be told.
function mainOf(tree) {
  const marked = [];
  const mains = [];
  walk(tree, (node) => {
    if (isMarked(node)) marked.push(node);
    if (node.tagName === 'main') mains.push(node);
  });
  return chosenMain(marked, mains);
}

// The main content among the elements of a page `marked` with MAIN_MARK and
// its `mains`, the <main> elements, each in the page's order: { node }, the
// one marked, else the one <main>, or { problem }, why none can be told.
export function chosenMain(marked, mains) {
  if (marked.length > 1) return { problem: `it has ${marked.length} elements marked ${MAIN_MARK}: mark only the one that holds its main content` };
  if (marked.length === 1) return { node: marked[0] };
  if (mains.length === 0) return { problem: `it has no <main>: put its main content in one, or mark the element that holds it with ${MAIN_MARK}` };
  if (mains.length > 1) return { problem: `it has ${mains.length} <main> elements: mark the one that holds its main content with ${MAIN_MARK}` };
  return { node: mains[0] };
}

// A text as Markdown reads it back: what would begin a mark is escaped.
function escapedText(text) {
  return text.replace(/\\/g, '\\\\').replace(/([*_`[\]])/g, '\\$1').replace(/</g, '\\<');
}

const absolute = (address, base) => {
  if (typeof address !== 'string' || address === '') return address ?? '';
  try {
    return new URL(address, base).href;
  } catch {
    return address;
  }
};

const destination = (address) => (/[\s()<>]/.test(address) ? `<${address.replace(/>/g, '%3E')}>` : address);
const titled = (title) => (typeof title === 'string' && title !== '' ? ` "${title.replace(/"/g, '\\"')}"` : '');

// The largest of some numbers, however many, and of `least`.
const largest = (numbers, least) => numbers.reduce((most, one) => Math.max(most, one), least);

function codeSpan(text) {
  const longest = largest((text.match(/`+/g) ?? []).map((run) => run.length), 0);
  const fence = '`'.repeat(longest + 1);
  const pad = text.startsWith('`') || text.endsWith('`') ? ' ' : '';
  return `${fence}${pad}${text}${pad}${fence}`;
}

const plainText = (node) => (node.type === 'text' ? node.value : (node.children ?? []).map(plainText).join(''));
// Text on one line, each run of white space a space.
const onOneLine = (text) => text.replace(/\s+/g, ' ').trim();

// Inline nodes as Markdown, without a line break at either end.
function inline(nodes, base) {
  return nodes.map((node) => inlineNode(node, base)).join('');
}

function wrapped(mark, text) {
  const inner = text.trim();
  if (inner === '') return text;
  const [before] = /^\s*/.exec(text);
  const after = text.slice(text.trimEnd().length);
  return `${before}${mark}${inner}${mark}${after}`;
}

function inlineNode(node, base) {
  if (node.type === 'text') return escapedText(node.value.replace(/\s+/g, ' '));
  if (!isElement(node) || isLeftOut(node)) return '';
  const inner = () => inline(node.children ?? [], base);
  switch (node.tagName) {
    case 'strong':
    case 'b':
      return wrapped('**', inner());
    case 'em':
    case 'i':
      return wrapped('*', inner());
    case 'del':
    case 's':
    case 'strike':
      return wrapped('~~', inner());
    case 'code':
      return codeSpan(plainText(node));
    case 'math': {
      const latex = latexOf(node);
      return latex === null ? inner() : `$${latex}$`;
    }
    case 'br':
      return '  \n';
    case 'img': {
      const { src, alt, title } = propertiesOf(node);
      return `![${escapedText(alt ?? '')}](${destination(absolute(src, base))}${titled(title)})`;
    }
    case 'a': {
      const { href, title } = propertiesOf(node);
      const text = inner();
      return href === undefined ? text : `[${text}](${destination(absolute(href, base))}${titled(title)})`;
    }
    default:
      return inner();
  }
}

// A table as a pipe table: its header row, then the others. A table with no
// header row takes its first row as one, since a pipe table must have one.
function pipeTable(node, base) {
  const rows = [];
  let caption = '';
  const collect = (parent) => {
    for (const child of parent.children ?? []) {
      if (!isElement(child)) continue;
      if (child.tagName === 'caption') caption = inline(child.children ?? [], base).trim();
      else if (child.tagName === 'tr') rows.push(child);
      else collect(child);
    }
  };
  collect(node);
  if (rows.length === 0) return caption;
  const cellsOf = (row) => (row.children ?? []).filter((cell) => isElement(cell) && ['th', 'td'].includes(cell.tagName));
  const textOf = (cell) => inline(cell.children ?? [], base).trim().replace(/\|/g, '\\|').replace(/\s*\n\s*/g, ' ');
  const table = rows.map((row) => cellsOf(row).map(textOf));
  const width = largest(table.map((cells) => cells.length), 0);
  const sizes = Array.from({ length: width }, (_, i) => largest(table.map((cells) => [...(cells[i] ?? '')].length), 3));
  const padded = (cells) => `| ${sizes.map((size, i) => (cells[i] ?? '').padEnd(size + (cells[i] ?? '').length - [...(cells[i] ?? '')].length)).join(' | ')} |`;
  // A cell of a body says its alignment in the core's data-align (tables.js); one of a
  // page of the site's own may say it in its style.
  const alignment = (cell) => {
    const { dataAlign, style } = propertiesOf(cell);
    if (['start', 'center', 'end'].includes(dataAlign)) return dataAlign;
    return styleAlignment(style)?.align;
  };
  const rule = sizes.map((size, i) => {
    const align = alignment(cellsOf(rows[0])[i] ?? {});
    const dashes = '-'.repeat(size + 2);
    return align === 'start' ? `:${dashes.slice(1)}` : align === 'end' ? `${dashes.slice(1)}:` : align === 'center' ? `:${dashes.slice(2)}:` : dashes;
  });
  const lines = [padded(table[0]), `|${rule.join('|')}|`, ...table.slice(1).map(padded)];
  return [...(caption ? [caption] : []), lines.join('\n')].join('\n\n');
}

function languageOf(pre) {
  const code = (pre.children ?? []).find((child) => isElement(child) && child.tagName === 'code');
  const named = propertiesOf(pre).dataLanguage ?? (code && propertiesOf(code).dataLanguage);
  if (typeof named === 'string' && named !== 'plaintext') return named;
  const className = [...classesOf(pre), ...(code ? classesOf(code) : [])].find((name) => name.startsWith('language-'));
  return className ? className.slice('language-'.length) : '';
}

function codeBlock(pre) {
  const text = plainText(pre).replace(/\n$/, '');
  const longest = largest((text.match(/^`+/gm) ?? []).map((run) => run.length), 2);
  const fence = '`'.repeat(longest + 1);
  return `${fence}${languageOf(pre)}\n${text}\n${fence}`;
}

const indented = (text, first, rest) => text.split('\n').map((line, index) => (index === 0 ? `${first}${line}` : line === '' ? '' : `${rest}${line}`)).join('\n');

// A list item's task box, `[ ] ` or `[x] `, from the checkbox the reader renders first in
// a task's item, and what follows it; no box for an item that is no task.
function taskOf(children) {
  const [first, next, ...rest] = children;
  if (!isElement(first) || first.tagName !== 'input' || propertiesOf(first).type !== 'checkbox') return { box: '', children };
  const after = next?.type === 'text' ? [{ ...next, value: next.value.replace(/^ /, '') }] : next === undefined ? [] : [next];
  return { box: propertiesOf(first).checked ? '[x] ' : '[ ] ', children: [...after, ...rest] };
}

function list(node, base) {
  const ordered = node.tagName === 'ol';
  const items = (node.children ?? []).filter((child) => isElement(child) && child.tagName === 'li');
  const parts = items.map((item, index) => {
    const marker = ordered ? `${index + 1}. ` : '- ';
    const { box, children } = taskOf(item.children ?? []);
    return indented(`${box}${blocks(children, base).join('\n\n')}`, marker, ' '.repeat(marker.length));
  });
  const loose = items.some((item) => (item.children ?? []).some((child) => isElement(child) && child.tagName === 'p'));
  return parts.join(loose ? '\n\n' : '\n');
}

const quoted = (text) => text.split('\n').map((line) => (line === '' ? '>' : `> ${line}`)).join('\n');

// An embed's panel as the link to its address that it holds, or nothing.
function embedLink(panel, base) {
  const link = (panel.children ?? []).find((child) => isElement(child) && child.tagName === 'a' && propertiesOf(child).href !== undefined);
  return link ? inline([link], base) : null;
}

// Block nodes as Markdown, each block a text.
function blocks(nodes, base) {
  const out = [];
  let run = [];
  const flush = () => {
    const text = inline(run, base).trim();
    if (text !== '') out.push(text);
    run = [];
  };
  for (const node of nodes) {
    if (node.type === 'text' || (isElement(node) && INLINE.has(node.tagName))) {
      run.push(node);
      continue;
    }
    flush();
    if (!isElement(node) || isLeftOut(node)) continue;
    const { tagName } = node;
    if (Object.hasOwn(HEADINGS, tagName)) {
      const text = headingText(node, base);
      if (text !== '') out.push(`${'#'.repeat(HEADINGS[tagName])} ${text}`);
    } else if (tagName === 'p') {
      const text = inline(node.children ?? [], base).trim();
      if (text !== '') out.push(text);
    } else if (tagName === 'ul' || tagName === 'ol') {
      const text = list(node, base);
      if (text !== '') out.push(text);
    } else if (tagName === 'blockquote') {
      out.push(quoted(blocks(node.children ?? [], base).join('\n\n')));
    } else if (tagName === 'pre') {
      out.push(codeBlock(node));
    } else if (isFormulaBox(node)) {
      const latex = latexOf((node.children ?? []).find((child) => latexOf(child) !== null));
      if (latex !== null) out.push(`$$\n${latex}\n$$`);
    } else if (tagName === 'table') {
      const text = pipeTable(node, base);
      if (text !== '') out.push(text);
    } else if (tagName === 'hr') {
      out.push('---');
    } else if (tagName === 'figure' && classesOf(node).includes('kz-embed')) {
      const link = embedLink(node, base);
      if (link) out.push(link);
    } else {
      for (const block of blocks(node.children ?? [], base)) out.push(block);
    }
  }
  flush();
  return out;
}

// A heading's words as Markdown, on the one line a heading there is, a line break in it a space.
const headingText = (node, base) => inline(node.children ?? [], base).trim().replace(/\s*\n\s*/g, ' ');
// The same words without any mark, to hold against a page's title.
const saidBy = (node) => (node.type === 'text' ? node.value : node.tagName === 'br' ? ' ' : (node.children ?? []).map(saidBy).join(''));

// Whether a node holds text of its own, where a picture's words are none.
const holdsText = (node) => (node.type === 'text' ? node.value.trim() !== '' : (node.children ?? []).some(holdsText));

// The heading of a hero whose design puts the page's H1 under it: the page's title, in a paragraph.
const isHeroTitle = (node) => node.tagName === 'p' && classesOf(node).includes('kz-heading-group-heading');

// The words that head the page, taken out of its main content, `main`, so that the Markdown has one
// heading of the first level: those of the hero's where the H1 stands under it; else of the H1 with
// the words of the page's `title`; else of its one H1 with words; or '', as on a page with several,
// each the heading of an article in a list. Any other H1 is then of the second level.
function headingTaken(main, base, title) {
  const found = [];
  const look = (node) => {
    for (const child of node.children ?? []) {
      if (!isElement(child) || isLeftOut(child)) continue;
      if (child.tagName === 'h1' || isHeroTitle(child)) found.push({ node: child, words: holdsText(child) ? headingText(child, base) : '' });
      else look(child);
    }
  };
  look(main);
  const headings = found.filter((heading) => heading.words !== '');
  const several = new Set(headings.map((heading) => heading.words)).size > 1;
  const { words = '' } = headings.find(({ node }) => isHeroTitle(node))
    ?? headings.find(({ node }) => onOneLine(saidBy(node)) === onOneLine(title))
    ?? (several ? undefined : headings[0]) ?? {};
  for (const heading of found) {
    if (words !== '' && heading.words === words) heading.node.children = [];
    else if (heading.node.tagName === 'h1') heading.node.tagName = 'h2';
  }
  return words;
}

// A page's Markdown: { markdown }, or { problem }, why it has none. `html` is
// the whole page; `url`, its canonical address; `title`, its title, which heads
// the body where no heading of the page's own does (headingTaken()); `front`,
// the front matter as the build wrote it.
export function pageMarkdown({ html, url, title = '', front = '' }) {
  const { node, problem } = mainOf(htmlToHast(html));
  if (problem) return { problem };
  const words = headingTaken(node, url, title) || escapedText(onOneLine(title));
  const whole = [words === '' ? '' : `# ${words}`, ...blocks(node.children ?? [], url)].join('\n\n').trim();
  return { markdown: `${front}\n${whole === '' ? '' : `${whole}\n`}` };
}
