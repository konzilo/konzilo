// The body check: a post's body as its source file holds it, read through the
// site's reader, against the rule data, and written in the exact form of the
// content format, block by block, until the reader reads the written body as it
// read the source. It imports nothing but acts.js, focal-point.js, internal-link.js,
// reading-limits.js and site-path.js, which import nothing either, and is handed its reader and the rule
// data, so that the field can run this same implementation in the browser and give one
// verdict in one wording. Exact bytes are its job, not the editor's: table padding,
// bullet characters or a bare address in angle brackets make no difference. It takes a
// time in proportion to the body, or says that a body is past a limit.
//
// What it is handed:
//
//   reader     { tree(markdown, { math }) }: Sätteri's Markdown tree, with positions, its
//              formulas read by the rule of formula-reading.js; `math` false where a `$`
//              is text, `display` where `$$` alone opens a formula, true where both do.
//              It throws a BodyBeyondReading for a body past a limit (reading-limits.js)
//   rules      the rule data (rules.json)
//   elements   the names of the body elements the post's type takes
//   embedOf    (address, rules) gives the embed, or { reason } (embeds.js)
//   declared   what an attribute may name, by its `declared` key: { forms: [...] }, and
//              what an editor may change of each, { editable: { forms: { <form>: [...] } } }
//   directive  (name, values) gives { reasons, warnings, values }, the site's own
//              check of a directive, its values in the order they are written; a
//              reason may name the setting it is about, `attribute`, and what would
//              put it right, `acts`, each done to the directive (acts.js); optional
//   components (name, values, blocks) gives the reasons the site cannot publish
//              what one of its components holds, `blocks` the model's blocks of a
//              container; optional, and run on a source alone. A reason is the
//              site's own words, which stand on the component, or one by name,
//              `{ name, values, texts }`, which may say more: `attribute`, the
//              setting it is about; `block`, the block within the component it is
//              about, by its place among `blocks`, where it then stands; and `acts`,
//              each done to the component, or to the block its `path` names by its
//              place among `blocks` (componentProblem())
//   link       (id, fragment) gives { href }, { text: true, warning } or { reason }
//              for a link `konzilo:<id>#<fragment>`, whose warning's `text` the
//              check fills with the link's text
//   image      (address, { displayWidth }) gives { src, warning }, or { reason };
//              `displayWidth` where the image stands alone with a display width of its
//              own, which is not warned of for being narrow where its master is as wide
//   adminHost  the host no link may lead to, or null
//   formula    (latex, display) gives the reason the site cannot show a formula, or null
//              (mathml.js); optional
//
// A problem is { path, name, line, reason }: the block by its path, `2.1`, and its
// element's name, the line in `source`, and the reason an editor can act on, by its
// name in the core's catalogues and the values that fill it, `{ name, values }`
// (refusals.js), or, where the site's own check gives them, in the site's own words, or
// by a name of the site's with the texts it is told by, `{ name, values, texts }`. Every
// problem in a body is named, in the order of its blocks. It stands on the block it is
// about: a block within a component, at any depth, has its own path.
//
// A path counts from 1: a block's place among the body's blocks, a footnote's text
// apart, and below it, after a `.`, its place among a container's blocks, a list's item
// among its items, a quote's block among its blocks, and a table's row and then its
// cell. A footnote's text is `footnote <label>`.
//
// A problem has more where there is more to say:
//
//   label      the element's label, where its name in the rule data is not the name it
//              is written by, as Konzilo's component named as an element of the core's
//              is, `list-directive`, so that whoever shows the block names it by this
//   attribute  the setting it is about, a directive's attribute by its name, where it
//              is about one
//   written    where that attribute is written in `source`, { line, column, length }:
//              its line, the column it starts in, from 1, and how long it is with its
//              value, both in UTF-16 code units, as a text field counts, an `id` and a
//              `class` in shorthand, `#top` and `.wide`, among them; where it is written
//              last for one written more than once; left out where it is written
//              nowhere, as one that is missing
//   acts       what would put the problem right, where there is one plain way to:
//              each an act of acts.js, with the path of the block it is done to

import { actsAt, MARKS as UNMARKABLE, nearestLevel, onLevel, settingActs, unmarked } from './acts.js';
import { focalPointIn, focalPointText } from './focal-point.js';
import { internalAddress, isInternal } from './internal-link.js';
import { BodyBeyondReading, DEEPEST, MOST_COLUMNS, MOST_READ_AGAIN, tooDeep } from './reading-limits.js';
import { isSitePath } from './site-path.js';

const ALNUM = /[\p{L}\p{N}]/u;
// A directive's name: a letter or a digit, then letters, digits, `_` and `-`.
export const DIRECTIVE_NAME = /[\p{L}\p{N}][\p{L}\p{N}_-]*/u;
const NAME_START = new RegExp(`^${DIRECTIVE_NAME.source}`, 'u');
const MARKS = ['strong', 'em', 's', 'sup', 'sub'];

// A reason by its name in the core's catalogues, and the values that fill it. Whoever
// shows it puts it into words, so that this check needs none of its own.
const said = (name, values = {}) => ({ name, values });

// An element as a reason names it: the core's by its name in the catalogues, a site's
// component by its own label, which the rule data holds.
const labelOf = (rules, element) => {
  const own = rules.elements[element]?.label;
  return own === undefined ? said(`body.element.${element}`) : { label: own };
};
const inlineLabel = (inline) => said(`about.inline.${inline}`);

// The constructs Markdown has that the core names a reason for, which the site cannot
// publish; any other is named by its Markdown name.
const CONSTRUCTS = ['thematicBreak', 'linkReference', 'imageReference', 'definition'];
// Those of them that are blocks: no element's, wherever they stand.
const NOWHERE = new Set(['thematicBreak', 'definition']);

// A value of a list of allowed values, quoted in its language's marks, as refusals.js's quoted()
// gives it, since this module imports nothing of the refusals.
const quoted = (value) => said('about.quoted', { value });

// An attribute's refusal of a value: the site's own words for its component, with
// `{value}`, or the core's by its name.
const refusalOf = (refusal, values) => (typeof refusal === 'string' ? refusal.replaceAll('{value}', values.value) : said(refusal.name, values));

// Where a node stands, kept off the JSON that two trees are compared by.
function at(node, where) {
  Object.defineProperty(node, 'at', { value: where, enumerable: false, writable: true });
  return node;
}

// Reading: the reader's tree to the check's own model, the same for a source
// and for a written body, so that the two can be compared.

// A body as its model: { blocks, problems, warnings }, each block { node, path,
// name, line }, with its footnotes after the other blocks, numbered by the order
// of their marks. One past a limit of what is read (reading-limits.js) has no blocks
// and that one problem, on the block that is past it.
export function readBody(source, hands) {
  let children = [];
  let reading = null;
  try {
    children = hands.reader.tree(source, { math: formulasIn(hands.elements) }).children ?? [];
    return modelOf(children, source, hands, (child) => { reading = child; });
  } catch (error) {
    if (!(error instanceof BodyBeyondReading)) throw error;
    return { blocks: [], problems: [beyondReading(error.reason, error.block ?? reading, error.blocks ?? children, hands.rules)], warnings: [] };
  }
}

// The problem of a body past a limit, on `block`, the one of its `blocks` in the reader's tree that is
// past it.
function beyondReading(reason, block, blocks, rules) {
  const line = lineOf(block);
  if (block?.type === 'footnoteDefinition') return entryAt(rules, `footnote ${block.identifier}`, 'footnotes', line, reason);
  const element = /Directive$/.test(block?.type) ? directiveIn(rules, block.name)?.[0] : { blockquote: 'quote', math: 'block-math', html: 'table' }[block?.type] ?? block?.type;
  const path = blocks.filter(({ type }) => type !== 'footnoteDefinition').indexOf(block) + 1;
  return entryAt(rules, String(path), element ?? 'paragraph', line, reason);
}

const directiveIn = (rules, name) => Object.entries(rules.elements).find(([, rule]) => rule.directive?.name === name);

function modelOf(children, source, hands, reading) {
  const { rules } = hands;
  const scope = { ...hands, source, written: false, problems: [], warnings: [], anchors: new Map(), marks: [], definitions: [], places: new WeakMap(), references: new Map() };
  const blocks = [];
  let path = 0;
  for (const [at, child] of children.entries()) {
    reading(child);
    if (child.type === 'footnoteDefinition') {
      scope.definitions.push(child);
      continue;
    }
    path += 1;
    const read = blockOf(child, { ...scope, path: String(path), top: true, beside: { children, at } });
    for (const block of read) blocks.push({ node: block, path: String(path), name: nameOf(block), line: lineOf(child) });
  }
  for (const block of footnotesOf(scope, rules)) blocks.push(block);
  return { blocks, problems: sorted(scope.problems), warnings: sorted(scope.warnings) };
}

const lineOf = (node) => node?.position?.start?.line ?? null;

// How a type's body reads a `$`: as a formula of either kind where it takes inline formulas, as a
// block formula alone where it takes those alone, and as text where it takes neither.
export function formulasIn(elements) {
  if (elements === undefined || elements.includes('inline-math')) return true;
  return elements.includes('block-math') ? 'display' : false;
}

// Whether a formula the reader found in a text, `node`, is written `$$…$$`, a block formula's
// delimiters, in `source`, what the reader read: the intake's, the field's and the site's test.
export function writtenAsBlock(node, source) {
  const offset = node?.position?.start?.offset;
  return node?.type === 'inlineMath' && typeof source === 'string' && Number.isInteger(offset) && source.startsWith('$$', offset);
}

// An inline formula as a body writes it, the intake's and the field's alike: its LaTeX between two
// `$`, a `|` escaped in a table's cell, and the empty comment after it where a digit or another
// formula follows, `after`, which its closing `$` would otherwise not close; but not in the minimal
// form, before the first fallback, `fallback` false.
export const formulaText = (latex, { cell = false, after = '', fallback = true } = {}) => `$${cell ? latex.replaceAll('|', '\\|') : latex}$${fallback && /^[\d$]/.test(after ?? '') ? COMMENT : ''}`;

function nameOf(node) {
  if (node.type === 'directive') return node.element;
  if (node.type === 'definition') return 'footnotes';
  return node.type;
}

const pathOrder = (path) => String(path).split('.').map((part) => (/^\d+$/.test(part) ? Number(part) : Number.MAX_SAFE_INTEGER));

function sorted(problems) {
  const before = (a, b) => {
    const [x, y] = [pathOrder(a.path), pathOrder(b.path)];
    for (let i = 0; i < Math.max(x.length, y.length); i += 1) {
      if ((x[i] ?? -1) !== (y[i] ?? -1)) return (x[i] ?? -1) - (y[i] ?? -1);
    }
    return 0;
  };
  return problems.map((problem, index) => [problem, index]).sort(([a, i], [b, j]) => before(a, b) || i - j).map(([problem]) => problem);
}

// The label of an element whose name in the rule data is not the name it is written by: Konzilo's
// component named as an element of the core's is, its `list` being `list-directive` there
// (components.js). { label }, or nothing for any other element.
function ownLabel(rules, name) {
  const rule = rules.elements[name];
  return rule?.label !== undefined && rule.directive && rule.directive.name !== name ? { label: rule.label } : {};
}

// A problem or a warning at a place: the block by its path and its element's name, with its
// label where it has one of its own (ownLabel()), the line, and the reason.
const entryAt = (rules, path, name, line, reason) => ({ path, name, ...ownLabel(rules, name), line, reason });

// A problem or a warning at the block a scope stands on, with what more there is to say of it,
// `about`: the setting it is about, `attribute`, where that is written, `written`, and what would
// put it right, `acts`, each done to this block where it names no other.
function problemAt(scope, node, name, reason, { acts = [], ...about } = {}) {
  return { ...entryAt(scope.rules, scope.path, name, lineOf(node), reason), ...about, ...(acts.length > 0 ? { acts: actsAt(scope.path, acts) } : {}) };
}

function refuse(scope, node, name, key, values, about) {
  scope.problems.push(problemAt(scope, node, name, said(`refusal.${key}`, values), about));
}

// The reason a block's element is not taken: its type names the elements it takes.
function taken(scope, node, element) {
  if (scope.written || scope.elements === undefined || scope.elements.includes(element)) return true;
  refuse(scope, node, element, 'element-not-taken', { element: labelOf(scope.rules, element) });
  return false;
}

// A top-level or a quoted node as its blocks, none where it is left out, each kept by where it
// stands, `scope.places`: its path, the node it was read from, and its element's name, for a
// reason that names a block by its place in the model (blockWithin()).
function blockOf(node, scope) {
  const blocks = readBlock(node, scope);
  for (const block of blocks) scope.places?.set(block, { path: scope.path, node, name: nameOf(block) });
  return blocks;
}

function readBlock(node, scope) {
  switch (node.type) {
    case 'paragraph': return paragraphOf(node, scope);
    case 'heading': return headingOf(node, scope);
    case 'list': return listOf(node, scope);
    case 'blockquote': return quoteOf(node, scope);
    case 'code': return codeOf(node, scope);
    case 'math': return blockFormulaOf(node, [node.meta, node.value].filter(Boolean).join('\n'), scope);
    case 'table': return tableOf(node, scope);
    case 'html': return htmlBlockOf(node, scope);
    case 'leafDirective':
    case 'containerDirective': return directiveOf(node, scope);
    default:
      scope.problems.push(problemAt(scope, node, node.type, constructWords(node.type)));
      return [];
  }
}

function constructWords(type) {
  return CONSTRUCTS.includes(type) ? said(`refusal.constructs.${type}`) : said('refusal.construct', { type });
}

// Inline content as the model's inline nodes. `allowed` names the inline elements
// of what holds it, and `around` is how many marks it stands within. A raw tag is
// read with what follows up to its end tag.
function inlineOf(children, allowed, scope, element, inLink = false, around = 0) {
  const root = [];
  const stack = [{ tag: null, children: root }];
  const push = (node) => stack.at(-1).children.push(node);
  const open = (tag) => {
    if (around + stack.length > DEEPEST) throw tooDeep();
    stack.push(tag);
  };
  const within = (nodes, linkedIn) => inlineOf(nodes, allowed, scope, element, linkedIn, around + stack.length);
  const linked = () => inLink || stack.some(({ tag }) => tag === 'a');
  // A mark the block does not take is put right by taking it out, where its words stay.
  const check = (name, node) => {
    if (allowed.includes(name)) return true;
    refuse(scope, node, element, 'inline-element', { inline: inlineLabel(name), element: labelOf(scope.rules, element) }, { acts: UNMARKABLE.includes(name) ? [unmarked(name)] : [] });
    return false;
  };
  for (const node of children) {
    switch (node.type) {
      case 'text':
        push({ type: 'text', value: node.value });
        break;
      case 'strong':
        if (check('strong', node)) push({ type: 'strong', children: within(node.children, inLink) });
        break;
      case 'emphasis':
        if (check('em', node)) push({ type: 'em', children: within(node.children, inLink) });
        break;
      case 'delete':
        if (check('s', node)) push({ type: 's', children: within(node.children, inLink) });
        break;
      case 'inlineCode':
        if (check('code', node)) push({ type: 'code', value: node.value.replace(/\n/g, ' ') });
        break;
      case 'inlineMath':
        if (writtenAsBlock(node, scope.source)) {
          if (scope.written) push({ type: 'unreadable' });
          else {
            // Named once: what holds it is no emptier for it.
            refuse(scope, node, element, 'math-block-place');
            push({ type: 'text', value: `$$${node.value}$$` });
          }
        } else if (check('math', node) && taken(scope, node, 'inline-math')) push(inlineFormula(node, scope, element));
        break;
      case 'break':
        if (check('br', node)) push({ type: 'break' });
        break;
      case 'footnoteReference':
        if (linked()) refuse(scope, node, element, 'footnote-place');
        else if (check('footnote', node)) {
          const mark = { type: 'footnote', n: scope.written ? Number(node.identifier) : node.identifier };
          scope.marks?.push({ mark, node, path: scope.path, element });
          push(mark);
        }
        break;
      case 'link': {
        if (linked()) {
          // GFM reads an address inside a raw link as a link of its own. In a source
          // that is the raw link's text; in a written body it is a misreading.
          if (scope.written) push({ type: 'unreadable' });
          else for (const child of within(node.children, true)) push(child);
          break;
        }
        if (!check('a', node)) break;
        if (node.title) refuse(scope, node, element, 'link-title');
        const address = linkProblem(node.url, scope);
        if (address) refuse(scope, node, element, address.key, address.values);
        push(at({ type: 'link', href: node.url, target: null, rel: null, children: within(node.children, true) }, { path: scope.path, line: lineOf(node), element }));
        break;
      }
      case 'image':
        if (allowed.includes('image')) push(inlineImage(node, scope, element, linked()));
        else refuse(scope, node, element, 'image-alone');
        break;
      case 'textDirective': {
        const literal = literalDirective(node, scope);
        if (literal === null) {
          if (scope.written) push({ type: 'unreadable' });
          else refuse(scope, node, element, 'directive-unknown', { name: `:${node.name}` });
        } else if (scope.written) push({ type: 'unreadable' });
        else push({ type: 'text', value: literal });
        break;
      }
      case 'html':
        rawInline(node, { push, open, stack, check, allowed, scope, element, inLink });
        break;
      default:
        scope.problems.push(problemAt(scope, node, element, constructWords(node.type)));
    }
  }
  if (stack.length > 1) refuse(scope, children.at(-1), element, 'raw-unclosed', { tag: stack.at(-1).tag });
  return root;
}

// A formula in a block's text, on the block's one line, which Temml must read.
function inlineFormula(node, scope, element) {
  const value = node.value.replace(/\n/g, ' ');
  const reason = scope.written ? null : scope.formula?.(value, false);
  if (reason) scope.problems.push(problemAt(scope, node, element, reason));
  return { type: 'math', value };
}

// An image in the text of what takes one, a list's item: its alt text and its original's
// address, resolved later as a figure's is. It never goes without alt text, which names
// the link where the image is one.
function inlineImage(node, scope, element, linked) {
  const alt = node.alt.trim();
  if (!scope.written) {
    if (node.title) refuse(scope, node, element, 'image-title');
    if (alt === '') refuse(scope, node, element, linked ? 'image-link-alt' : 'image-alt');
    else if (alt.includes('\n')) refuse(scope, node, element, 'image-alt-lines');
  }
  return at({ type: 'image', alt, src: node.url }, { path: scope.path, line: lineOf(node), element });
}

// The literal text a directive with no attributes and no label was written as, or
// null for one with any: no text becomes one of those by chance.
function literalDirective(node, scope) {
  if (Object.keys(node.attributes ?? {}).length > 0 || (node.children?.length ?? 0) > 0) return null;
  const { start, end } = node.position ?? {};
  return start && end && scope.source !== undefined ? scope.source.slice(start.offset, end.offset) : `:${node.name}`;
}

// The blanks at the end of each line, each run of them gone over once.
const LINE_BLANKS = /(?<![ \t])[ \t]+$/gm;

const RAW_MARKS = { strong: 'strong', em: 'em', del: 's', sup: 'sup', sub: 'sub' };

function rawInline(node, { push, open: begin, stack, check, allowed, scope, element, inLink }) {
  const value = node.value.trim();
  if (value === '<!-- -->' || value === '<!---->') {
    push({ type: 'comment' });
    return;
  }
  const tag = /^<(\/?)([a-zA-Z][a-zA-Z0-9]*)\b([^>]*)>$/.exec(value);
  const fail = () => {
    if (scope.written) push({ type: 'unreadable' });
    else refuse(scope, node, element, 'raw-html', { tag: value });
  };
  if (!tag) return fail();
  const [, closing, rawName, rest] = tag;
  const name = rawName.toLowerCase();
  if (closing) {
    if (stack.at(-1).tag !== name) return fail();
    const { open } = stack.pop();
    push(open);
    return undefined;
  }
  if (Object.hasOwn(RAW_MARKS, name)) {
    if (rest.trim() !== '') return fail();
    if (!check(RAW_MARKS[name], node)) {
      // Keeps reading what it holds, so that each problem is named once.
      begin({ tag: name, children: [], open: { type: 'comment' } });
      return undefined;
    }
    const open = { type: RAW_MARKS[name], children: [] };
    begin({ tag: name, children: open.children, open });
    return undefined;
  }
  if (name === 'a') {
    if (inLink) return fail();
    const attributes = attributesOf(rest, scope);
    if (attributes === null) return fail();
    if (Object.keys(attributes).join() === 'id') {
      if (scope.written) push({ type: 'unreadable' });
      else refuse(scope, node, element, 'anchor-place');
      begin({ tag: name, children: [], open: { type: 'comment' } });
      return undefined;
    }
    if (!check('a', node)) {
      begin({ tag: name, children: [], open: { type: 'comment' } });
      return undefined;
    }
    const open = rawLink(attributes, node, scope, element);
    if (open === null) {
      begin({ tag: name, children: [], open: { type: 'comment' } });
      return undefined;
    }
    begin({ tag: name, children: open.children, open });
    return undefined;
  }
  return fail();
}

// A raw link's attributes against the rule data, as the model's link, or null.
function rawLink(attributes, node, scope, element) {
  const { rules } = scope;
  const { attributes: known, values } = rules.inline.a;
  for (const name of Object.keys(attributes)) {
    if (!known.includes(name)) {
      refuse(scope, node, element, 'raw-html', { tag: node.value });
      return null;
    }
  }
  if (attributes.href === undefined) {
    refuse(scope, node, element, 'raw-html', { tag: node.value });
    return null;
  }
  const { target = null, rel = null } = attributes;
  const problems = [];
  if (target !== null && !values.target.values.includes(target)) problems.push(said(values.target.refusal.name, { value: target }));
  if (rel !== null) {
    const words = rel.split(' ');
    if (words.some((word) => !values.rel.words.includes(word)) || new Set(words).size !== words.length) {
      problems.push(said(values.rel.refusal.name, { value: rel, words: { and: values.rel.words.map(quoted) } }));
    }
  }
  for (const problem of problems) scope.problems.push(problemAt(scope, node, element, problem));
  const address = linkProblem(attributes.href, scope);
  if (address) refuse(scope, node, element, address.key, address.values);
  return at({ type: 'link', href: attributes.href, target, rel, children: [] }, { path: scope.path, line: lineOf(node), element });
}

// The attributes of a raw tag, or of a directive between its braces, in the order written: each
// { name, value, quote }, `value` as written, null where it has none, and `quote` the mark around
// it, `"` or `'`, or '' where it has none; or null for what is no such list.
export function attributeList(text) {
  const found = [];
  const pattern = /\s+([a-zA-Z_:][-\w:.]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/y;
  let end = 0;
  for (let match = pattern.exec(text); match; match = pattern.exec(text)) {
    const quote = match[2] !== undefined ? '"' : match[3] !== undefined ? "'" : match[4] !== undefined ? '' : null;
    found.push({ name: match[1], value: match[2] ?? match[3] ?? match[4] ?? null, quote });
    end = pattern.lastIndex;
  }
  return text.slice(end).trim() === '' ? found : null;
}

// A raw tag's attributes by name, decoded, or null for what is no such list.
function attributesOf(text, scope) {
  const list = attributeList(text);
  if (list === null) return null;
  const found = {};
  // In a pipe table's cell the reader keeps the backslash of `\|` inside raw HTML.
  for (const { name, value } of list) found[name.toLowerCase()] = decode(scope.cell ? (value ?? '').replaceAll('\\|', '|') : value ?? '', scope);
  return found;
}

export const BASIC_ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0' };
const REFERENCE = /&(#\d+|#[xX][0-9a-fA-F]+|[a-zA-Z][a-zA-Z0-9]*);/g;

// HTML's character references in a raw value, read: a number and a name BASIC_ENTITIES holds as
// their characters, and any other reference as `other(reference)` gives it, or the whole value
// null where that gives null, as by default.
export function decodedReferences(text, other = () => null) {
  let failed = false;
  const value = text.replace(REFERENCE, (whole, name) => {
    if (name.startsWith('#')) {
      const code = /^#[xX]/.test(name) ? Number.parseInt(name.slice(2), 16) : Number(name.slice(1));
      if (code > 0 && code <= 0x10ffff) return String.fromCodePoint(code);
    } else if (Object.hasOwn(BASIC_ENTITIES, name)) return BASIC_ENTITIES[name];
    const read = other(whole);
    if (read === null) failed = true;
    return read ?? whole;
  });
  return failed ? null : value;
}

// HTML's character references in a raw value, by the reader's own table for a name
// the check does not know.
function decode(text, scope) {
  if (!text.includes('&')) return text;
  return decodedReferences(text, (whole) => (whole.startsWith('&#') ? whole : readsAsReference(whole, scope) ?? whole));
}

// `get()`'s answer for `key`, asked once in a reading or a writing, `scope.references`.
function onceFor(scope, key, get) {
  if (!scope.references) return get();
  if (!scope.references.has(key)) scope.references.set(key, get());
  return scope.references.get(key);
}

// What the reader reads a character reference as, or null when it reads it as text.
const readsAsReference = (reference, scope) => onceFor(scope, reference, () => {
  const read = scope.reader.tree(reference).children?.[0]?.children?.[0];
  return read?.type === 'text' && read.value !== reference ? read.value : null;
});

// Why a link's address cannot be published, or null: `http://`, `https://`,
// `mailto:`, `tel:`, a path on the site or a reference by ID, and never the admin
// host. A fragment alone would land on the site's root in a feed or an alternate.
function linkProblem(href, scope) {
  if (scope.written) return null;
  if (isInternal(href)) return null;
  if (href.startsWith('#')) return { key: 'link-fragment', values: { address: href } };
  const { schemes, paths } = scope.rules.links;
  if (paths && isSitePath(href)) return null;
  const scheme = /^([a-zA-Z][a-zA-Z0-9+.-]*):/.exec(href)?.[1]?.toLowerCase();
  if (!scheme || !schemes.includes(scheme)) return { key: 'link-address', values: { address: href, schemes: { and: schemes.map((one) => quoted(`${one}:`)) } } };
  if (scope.adminHost && (scheme === 'http' || scheme === 'https')) {
    const host = /^[a-zA-Z]+:\/\/([^/?#:]*)/.exec(href)?.[1]?.toLowerCase();
    if (host === scope.adminHost.toLowerCase()) return { key: 'link-admin', values: { address: href } };
  }
  return null;
}

// The tidying a page cannot tell from the source: comments and empty runs go, spaces
// at the edges of bold and italic move out of them, since a run cannot open or close
// beside a space; a strikethrough keeps them, or the page would lose the line through
// them. Runs of one kind side by side become one.
function tidy(nodes) {
  const moved = [];
  for (const node of nodes) {
    if (node.type === 'comment') continue;
    if (node.children) node.children = tidy(node.children);
    if (node.children && node.children.length === 0) continue;
    if (node.type === 'text' && node.value === '') continue;
    if (node.type === 'strong' || node.type === 'em') {
      const [first] = node.children;
      const last = node.children.at(-1);
      const lead = first.type === 'text' ? /^[ \t ]*/.exec(first.value)[0] : '';
      if (lead) first.value = first.value.slice(lead.length);
      const trail = last.type === 'text' ? last.value.slice(last.value.replace(/(?<![ \t ])[ \t ]+$/, '').length) : '';
      if (trail) last.value = last.value.slice(0, last.value.length - trail.length);
      node.children = node.children.filter((child) => child.type !== 'text' || child.value !== '');
      if (lead) moved.push({ type: 'text', value: lead });
      if (node.children.length > 0) moved.push(node);
      if (trail) moved.push({ type: 'text', value: trail });
      continue;
    }
    moved.push(node);
  }
  const merged = [];
  for (const node of moved) {
    const previous = merged.at(-1);
    if (previous && node.type === 'text' && previous.type === 'text') previous.value += node.value;
    else if (previous && MARKS.includes(node.type) && previous.type === node.type) previous.children = tidy([...previous.children, ...node.children]);
    else if (previous && node.type === 'link' && previous.type === 'link' && previous.href === node.href && previous.target === node.target && previous.rel === node.rel) {
      previous.children = tidy([...previous.children, ...node.children]);
    } else merged.push(node);
  }
  return merged;
}

// A block's text without what a page does not show at its edges: spaces and tabs at
// its ends, a non-breaking space staying, and a line break with nothing after it.
function trimmed(nodes) {
  const out = [...nodes];
  while (out.length > 0 && out[0].type === 'text') {
    out[0] = { ...out[0], value: out[0].value.replace(/^[ \t]+/, '') };
    if (out[0].value !== '') break;
    out.shift();
  }
  while (out.length > 0) {
    const last = out.at(-1);
    if (last.type === 'break') out.pop();
    else if (last.type === 'text') {
      const value = last.value.replace(/(?<![ \t])[ \t]+$/, '');
      if (value === '') out.pop();
      else {
        out[out.length - 1] = { ...last, value };
        break;
      }
    } else break;
  }
  return out;
}

const textOf = (nodes, allowed, scope, element, node) => {
  const read = trimmed(tidy(inlineOf(nodes, allowed, scope, element)));
  if (!scope.written && holdsSoftBreak(read)) refuse(scope, node, element, 'soft-break');
  return read;
};

const holdsSoftBreak = (nodes) => nodes.some((node) => (node.type === 'text' && node.value.includes('\n')) || (node.children && holdsSoftBreak(node.children)));

// A paragraph: an image or a gallery, an embed, a bare directive read as its text,
// or text. An empty one is left out, as a page shows nothing of it.
function paragraphOf(node, scope) {
  const element = 'paragraph';
  const visible = node.children.filter((child) => !isComment(child));
  if (visible.some((child) => child.type === 'image')) return figureOf(node, visible, scope);
  if (!scope.written && visible.length === 1 && writtenAsBlock(visible[0], scope.source)) return blockFormulaOf(node, visible[0].value, scope);
  const address = loneAddress(node, visible, scope);
  if (address !== null) return embedAt(node, address, scope);
  const caption = captionedAddress(visible, scope);
  if (caption !== null) {
    refuse(scope, node, 'embed', 'embed-caption', { address: caption });
    return [];
  }
  if (!scope.written && !taken(scope, node, element)) return [];
  const children = textOf(node.children, scope.rules.elements[element].inline, scope, element, node);
  return children.length === 0 ? [] : [{ type: 'paragraph', children }];
}

const isComment = (node) => node.type === 'html' && ['<!-- -->', '<!---->'].includes(node.value.trim());

// The address a paragraph holds and nothing else, by the reader's own test of a lone
// address: a link whose text is its own address. A written link with such a text that
// is not split by a comment is what the site shows as an embed, whatever its brackets
// say, and a source's `[address](address)` stays the link it says it is.
function loneAddress(node, visible, scope) {
  const [link, ...rest] = visible;
  if (rest.length > 0 || link?.type !== 'link' || link.title) return null;
  const inner = link.children.filter((child) => !isComment(child));
  if (inner.length !== 1 || inner[0].type !== 'text' || inner[0].value !== link.url) return null;
  if (inner.length !== link.children.length) return null;
  if (!scope.written && scope.source?.slice(link.position?.start?.offset, link.position?.end?.offset).startsWith('[')) return null;
  return link.url;
}

// A paragraph that opens with an address of a service the site embeds, and goes on
// after a line break: an embed with a caption, which the site cannot show.
function captionedAddress(visible, scope) {
  if (scope.written || visible.length < 2 || visible[1].type !== 'break') return null;
  const [link] = visible;
  if (link.type !== 'link' || link.children.length !== 1 || link.children[0].value !== link.url) return null;
  return scope.embedOf(link.url, scope.rules).reason ? null : link.url;
}

function embedAt(node, address, scope) {
  if (scope.written) return [{ type: 'embed', address }];
  if (!scope.top) {
    refuse(scope, node, 'embed', 'embed-place');
    return [];
  }
  if (!taken(scope, node, 'embed')) return [];
  const embed = scope.embedOf(address, scope.rules);
  if (embed.reason) {
    scope.problems.push(problemAt(scope, node, 'embed', embed.reason));
    return [];
  }
  return [{ type: 'embed', address }];
}

// The lines of a paragraph with an image, as the reader's own plugin finds them.
function linesOf(children) {
  const lines = [{ after: null, nodes: [] }];
  for (const node of children) {
    if (node.type === 'break') lines.push({ after: 'hard', nodes: [] });
    else if (node.type === 'text') {
      node.value.split('\n').forEach((part, index) => {
        if (index > 0) lines.push({ after: 'soft', nodes: [] });
        if (part !== '') lines.at(-1).nodes.push({ ...node, value: part });
      });
    } else lines.at(-1).nodes.push(node);
  }
  return lines;
}

// The widest display width an image may have, in pixels: the widest image there is,
// as libwebp makes one.
export const DISPLAY_WIDTH_MOST = 16383;

// Whether a number is a display width an image may have: a whole number of pixels from 1
// to DISPLAY_WIDTH_MOST.
export const isDisplayWidth = (width) => Number.isInteger(width) && width >= 1 && width <= DISPLAY_WIDTH_MOST;

// An image's title, which gives it a display width, `width=632`, a focal point,
// `focus=0.25,0.4`, or both, in that order with a space between, or '' where it has neither: the
// one writing of it, for the intake, the body field and the structure field alike, which
// imageTitleIn() reads.
export function imageTitle({ width = null, focalPoint = null } = {}) {
  return [width === null ? null : `width=${width}`, focalPoint === null ? null : `focus=${focalPointText(focalPoint)}`].filter(Boolean).join(' ');
}

// What an image's title says, as the format reads it: null where it has none; else its parts,
// each where it is given, in any order, with spaces between: its display width, { width },
// where it is `width=` and a whole number of pixels from 1 to DISPLAY_WIDTH_MOST, the widest an
// image standing alone in a body is drawn, or { wrongWidth }, what follows `width=` where that
// is no such number; and its focal point, { focalPoint }, `focus=` and two fractions from 0 to 1
// by focalPointIn(), or { wrongFocalPoint }, what follows `focus=` where that is no such point,
// either before the other. A title that
// says anything else, or one thing twice, is { other }, which the site cannot publish. The one
// reading of it.
export function imageTitleIn(title) {
  if (typeof title !== 'string' || title.trim() === '') return null;
  const read = {};
  for (const part of title.trim().split(/\s+/)) {
    const match = /^(width|focus)=(.*)$/s.exec(part);
    if (match === null || Object.hasOwn(read, match[1])) return { other: true };
    read[match[1]] = match[2];
  }
  const said = {};
  if (read.width !== undefined) {
    const width = /^\d+$/.test(read.width) ? Number(read.width) : NaN;
    if (isDisplayWidth(width)) said.width = width;
    else said.wrongWidth = read.width;
  }
  if (read.focus !== undefined) {
    const point = focalPointIn(read.focus);
    if (point === null) said.wrongFocalPoint = read.focus;
    else said.focalPoint = point;
  }
  return said;
}

// Whether an image's title is one the site can publish: none, or a display width and a focal
// point as imageTitleIn() reads them.
export const isImageTitle = (title) => {
  const said = imageTitleIn(title);
  return said === null || (!said.other && said.wrongWidth === undefined && said.wrongFocalPoint === undefined);
};

// An image alone in a paragraph with its caption, or a gallery of two or more with
// their captions and its own. Anything else with an image in it is refused.
function figureOf(node, visible, scope) {
  const items = [];
  let captionNodes = null;
  const alone = () => {
    refuse(scope, node, 'image', 'image-alone');
    return [];
  };
  if (!scope.written && !scope.top) {
    refuse(scope, node, 'image', 'image-place');
    return [];
  }
  for (const { after, nodes } of linesOf(visible)) {
    const image = nodes.length === 1 && nodes[0].type === 'image' ? nodes[0] : null;
    if (nodes.length === 0 || captionNodes !== null || (!image && nodes.some((one) => one.type === 'image'))) return alone();
    if (after === 'hard') {
      const last = items.at(-1);
      if (!last || last.captionNodes || image) return alone();
      last.captionNodes = nodes;
    } else if (image) items.push({ image, captionNodes: null });
    else if (items.length > 1) captionNodes = nodes;
    else return alone();
  }
  const element = items.length > 1 ? 'gallery' : 'image';
  if (!scope.written && !(taken(scope, node, element) && (element === 'image' || taken(scope, node, 'image')))) return [];
  const allowed = scope.rules.elements[element].inline;
  const captionOf = (nodes) => {
    if (!nodes) return null;
    const read = trimmed(tidy(inlineOf(nodes, allowed, scope, element)));
    return read.length === 0 ? null : read;
  };
  const images = items.map(({ image, captionNodes: own }) => {
    const alt = image.alt.trim();
    const title = imageTitleIn(image.title);
    if (!scope.written) {
      if (title?.other) refuse(scope, image, element, 'image-title');
      if (title?.wrongWidth !== undefined) refuse(scope, image, element, 'image-display-width', { given: title.wrongWidth, most: DISPLAY_WIDTH_MOST });
      if (title?.wrongFocalPoint !== undefined) refuse(scope, image, element, 'image-focal-point', { given: title.wrongFocalPoint });
      if (alt === '') refuse(scope, image, element, 'image-alt');
      else if (alt.includes('\n')) refuse(scope, image, element, 'image-alt-lines');
    }
    // A gallery's image keeps its display width, which the site does not draw it at, so that
    // it has it again should it stand alone; and its focal point, which a gallery crops around
    // as any context does.
    const width = title?.width === undefined ? {} : { width: title.width };
    const focalPoint = title?.focalPoint === undefined ? {} : { focalPoint: title.focalPoint };
    return at({ type: 'image', alt, src: image.url, ...width, ...focalPoint, caption: captionOf(own) }, { path: scope.path, line: lineOf(image), element });
  });
  return [element === 'image' ? images[0] : { type: 'gallery', images, caption: captionOf(captionNodes) }];
}

// The anchor a heading gives itself, by its children in Markdown's tree, as the format writes it:
// the id of an empty raw <a> before its text, which may be empty; null where it has none.
export function headingAnchorOf([open, close] = []) {
  const opened = open?.type === 'html' ? /^<a\s+id\s*=\s*(?:"([^"]*)"|'([^']*)')\s*>$/.exec(open.value.trim()) : null;
  return opened && close?.type === 'html' && close.value.trim().toLowerCase() === '</a>' ? opened[1] ?? opened[2] : null;
}

// A heading at levels 2 to 6, with its anchor, an empty raw <a> before its text.
function headingOf(node, scope) {
  const element = 'heading';
  if (!taken(scope, node, element)) return [];
  const rule = scope.rules.elements[element];
  if (!scope.written && !rule.levels.includes(node.depth)) {
    // Put right on the nearest level a heading takes.
    refuse(scope, node, element, 'heading-level', { level: node.depth, levels: said('about.range', { from: rule.levels[0], to: rule.levels.at(-1) }) }, { acts: [onLevel(nearestLevel(rule.levels, node.depth))] });
    return [];
  }
  let { children } = node;
  let anchor = headingAnchorOf(children);
  if (anchor !== null) {
    children = children.slice(2);
    if (!scope.written) anchor = anchorOf(anchor, node, scope, rule);
    if (anchor === '') anchor = null;
  }
  const read = textOf(children, rule.inline, scope, element, node);
  if (!scope.written && read.length === 0) {
    refuse(scope, node, element, 'heading-empty');
    return [];
  }
  return [{ type: 'heading', level: node.depth, anchor, children: read }];
}

// An anchor against the rule data, and against every other id on its page: two
// headings with one anchor send every link to the first, and the footnotes' ids are
// the reader's own.
function anchorOf(anchor, node, scope, rule) {
  if (anchor === '') return anchor;
  if (!new RegExp(rule.anchor).test(anchor)) {
    refuse(scope, node, 'heading', 'anchor-form', { anchor });
    return null;
  }
  if (/^(?:user-content-fn(?:ref)?-|footnote-label$)/.test(anchor)) {
    refuse(scope, node, 'heading', 'anchor-taken', { anchor });
    return null;
  }
  if (scope.anchors.has(anchor)) {
    refuse(scope, node, 'heading', 'anchor-twice', { anchor, block: scope.anchors.get(anchor) });
    return null;
  }
  scope.anchors.set(anchor, scope.path);
  return anchor;
}

// A list: tight, each item one paragraph and at most one nested list after it, a
// numbered list starting at 1.
function listOf(node, scope) {
  const element = 'list';
  if (!taken(scope, node, element)) return [];
  if (!scope.written) {
    if (node.ordered && node.start !== 1 && node.start !== null) refuse(scope, node, element, 'list-start', { start: node.start });
    if (node.spread) refuse(scope, node, element, 'list-loose');
  }
  const allowed = scope.rules.elements[element].inline;
  const items = node.children.map((item, index) => {
    const inner = { ...scope, path: `${scope.path}.${index + 1}`, top: false };
    const [first, second, ...rest] = item.children;
    if (first?.type !== 'paragraph') {
      if (scope.written) return { unreadable: true };
      refuse(inner, item, element, first ? 'list-item-blocks' : 'list-item-empty');
      return null;
    }
    if (rest.length > 0 || (second && second.type !== 'list')) {
      if (scope.written) return { unreadable: true };
      refuse(inner, item, element, 'list-item-blocks');
      return null;
    }
    if (!scope.written && item.spread) refuse(inner, item, element, 'list-loose');
    const children = textOf(first.children, allowed, inner, element, first);
    if (children.length === 0 && !scope.written) {
      refuse(inner, item, element, 'list-item-empty');
      return null;
    }
    const nested = second ? listOf(second, inner)[0] ?? null : null;
    const read = { checked: typeof item.checked === 'boolean' ? item.checked : null, children, list: nested };
    scope.places?.set(read, { path: inner.path, node: item, name: element });
    return read;
  });
  return [{ type: 'list', ordered: node.ordered === true, items: items.filter(Boolean) }];
}

// A quote: its blocks, each one the rule data lets a quote hold, and its citation,
// the last paragraph wrapped whole in raw <cite>.
function quoteOf(node, scope) {
  const element = 'quote';
  if (!taken(scope, node, element)) return [];
  const rule = scope.rules.elements[element];
  const children = [];
  let citation = null;
  let count = 0;
  node.children.forEach((child, index) => {
    count += 1;
    const inner = { ...scope, path: `${scope.path}.${count}`, top: false };
    const wrapped = child.type === 'paragraph' ? citationIn(child, index === node.children.length - 1, inner) : null;
    if (wrapped !== null) {
      if (wrapped.length > 0) citation = wrapped;
      return;
    }
    const name = { paragraph: 'paragraph', heading: 'heading', list: 'list', blockquote: 'quote' }[child.type];
    if (!name || !rule.inner.includes(name)) {
      if (scope.written) children.push({ type: 'unreadable' });
      else if (NOWHERE.has(child.type)) inner.problems.push(problemAt(inner, child, element, constructWords(child.type)));
      else refuse(inner, child, element, 'quote-block', { block: labelOfNode(child, scope.rules) });
      return;
    }
    for (const block of blockOf(child, inner)) children.push(block);
  });
  if (!scope.written && node.children.length === 0) {
    refuse(scope, node, element, 'quote-empty');
    return [];
  }
  return [{ type: 'quote', children, citation }];
}

function labelOfNode(node, rules) {
  const names = { code: 'code', math: 'block-math', table: 'table', html: 'table', leafDirective: 'post-list', containerDirective: 'post-list', footnoteDefinition: 'footnotes' };
  return labelOf(rules, names[node.type] ?? node.type);
}

// A citation's text, or null for a paragraph that is none. A <cite> anywhere else
// is refused, and an empty one goes.
function citationIn(paragraph, last, scope) {
  const { children } = paragraph;
  const opens = (node) => node?.type === 'html' && node.value.trim().toLowerCase() === '<cite>';
  const closes = (node) => node?.type === 'html' && node.value.trim().toLowerCase() === '</cite>';
  if (!children.some((node) => opens(node) || closes(node))) return null;
  if (!last || !opens(children[0]) || !closes(children.at(-1)) || children.slice(1, -1).some((node) => opens(node) || closes(node))) {
    if (!scope.written) refuse(scope, paragraph, 'quote', 'citation-place');
    return scope.written ? [{ type: 'unreadable' }] : [];
  }
  return textOf(children.slice(1, -1), scope.rules.elements.quote.citation, scope, 'quote', paragraph);
}

// A code block, which a quote cannot hold and a list's item neither: never empty, its
// lines without spaces at their ends. A code block has no language, so one goes, with a
// warning.
function codeOf(node, scope) {
  const element = 'code';
  if (!taken(scope, node, element)) return [];
  const value = node.value.replace(LINE_BLANKS, '');
  if (!scope.written && value.trim() === '') {
    refuse(scope, node, element, 'code-empty');
    return [];
  }
  if (!scope.written && node.lang) scope.warnings.push(problemAt(scope, node, element, said('warning.code-language', { language: node.lang })));
  return [{ type: 'code', value }];
}

// A block formula, `$$` on the lines around its LaTeX, which stands at the top of a body, never
// in a quote or a list, as a code block does: never empty, its lines without spaces at their
// ends, nor blank lines at its own. Temml must read it. A source's `$$…$$` alone in a paragraph
// is one, and what follows a block's opening `$$` on its line is the first line of its LaTeX.
function blockFormulaOf(node, value, scope) {
  const element = 'block-math';
  if (!scope.written && !scope.top) {
    refuse(scope, node, element, 'math-block-place');
    return [];
  }
  if (!taken(scope, node, element)) return [];
  const latex = value.replace(LINE_BLANKS, '').replace(/^\n+/, '').replace(/(?<!\n)\n+$/, '');
  if (!scope.written) {
    if (latex.trim() === '') {
      refuse(scope, node, element, 'math-empty');
      return [];
    }
    const reason = scope.formula?.(latex, true);
    if (reason) scope.problems.push(problemAt(scope, node, element, reason));
  }
  return [{ type: 'block-math', value: latex }];
}

// A pipe table, as the model of a table of either form.
function tableOf(node, scope) {
  const element = 'table';
  if (!taken(scope, node, element)) return [];
  const allowed = scope.rules.elements[element].inline;
  const columns = node.align.length;
  if (columns > MOST_COLUMNS) {
    refuse(scope, node, element, 'table-columns', columnsBeyond(columns));
    return [];
  }
  const cellOf = (cell, row, column) => ({
    children: trimmed(tidy(inlineOf(cell.children, allowed, { ...scope, path: `${scope.path}.${row + 1}.${column + 1}`, cell: true, marks: null }, element))),
  });
  const rows = node.children.map((row, index) => {
    const cells = row.children.map((cell, column) => cellOf(cell, index, column));
    if (!scope.written && cells.length > columns) refuse(scope, row, element, 'table-row', { row: index + 1, cells: cells.length, columns });
    while (cells.length < columns) cells.push({ children: [] });
    return cells;
  });
  if (!scope.written && rows[0].every((cell) => cell.children.length === 0)) refuse(scope, node, element, 'table-no-header');
  return [{ type: 'table', caption: null, note: null, align: node.align.map((one) => one ?? null), head: rows[0], body: rows.slice(1), foot: [] }];
}

const columnsBeyond = (columns) => ({ columns: { number: columns }, most: { number: MOST_COLUMNS } });

// Raw HTML as a block: a structured table of its one fixed shape, alone or in the figure
// that holds it and its note, an empty comment that shows nothing, and nothing else: an
// editor's own raw HTML never reaches the site. A figure round a table that blank lines split
// into blocks is refused as such a figure, each of its parts and the table in it.
function htmlBlockOf(node, scope) {
  const value = node.value.trim();
  if (value === '<!-- -->' || value === '<!---->') return [];
  const table = /^<table[\s>]/i.test(value);
  if (!scope.written && inSplitFigure(node, value, table, scope.beside)) {
    refuse(scope, node, 'table', 'table-figure');
    return [];
  }
  if (table) return structuredOf(node, value, scope);
  if (/^<figure[\s>]/i.test(value) && TABLE_TAG.test(value)) return structuredOf(node, value, scope, true);
  if (scope.written) return [{ type: 'unreadable' }];
  refuse(scope, node, 'paragraph', 'raw-html', { tag: firstTag(value) });
  return [];
}

// Whether a block is a part of a figure round a table that blank lines split into blocks: a
// table, or a figure that holds one, with a part of a figure beside it, a table with a figure's
// tag after it, or a part of a figure beside a table.
function inSplitFigure(node, value, table, beside) {
  if (!TABLE_TAG.test(value)) return isFigurePart(node) && nextTo(beside, holdsTable);
  const after = value.slice(Math.max(0, value.search(/<\/table\s*>/i)));
  return (table && FIGURE_TAG.test(after)) || nextTo(beside, isFigurePart);
}

const TABLE_TAG = /<table[\s>]/i;
// A figure's tag, or its figcaption's.
const FIGURE_TAG = /<\/?fig(?:ure|caption)[\s>]/i;
// A block of raw HTML that is a part of a figure and holds no table: one that opens a figure it
// does not close, one that closes a figure, or one that opens or closes a figcaption first.
const isFigurePart = (node) => {
  const value = node?.type === 'html' ? node.value.trim() : '';
  if (TABLE_TAG.test(value)) return false;
  return (/^<figure[\s>]/i.test(value) && !/<\/figure\s*>/i.test(value)) || /^<\/figure\s*>/i.test(value) || /^<\/?figcaption[\s>]/i.test(value);
};
// A pipe table, or a block of raw HTML that holds a table.
const holdsTable = (node) => node?.type === 'table' || (node?.type === 'html' && TABLE_TAG.test(node.value));

// Whether the block `beside` places, at `at` of `children`, stands next to one that `wanted`
// holds, past the parts of a figure between them.
function nextTo(beside, wanted) {
  if (beside === undefined) return false;
  const { children, at } = beside;
  return [-1, 1].some((step) => {
    let near = at + step;
    while (!wanted(children[near]) && isFigurePart(children[near])) near += step;
    return wanted(children[near]);
  });
}

const firstTag = (value) => /^<[^>\n]*>?/.exec(value)?.[0] ?? value.split('\n')[0];

// The HTML of a structured table as tokens: { open, close, name, attributes } or
// { text }, a `<` that opens no tag being text.
function htmlTokens(html, scope) {
  const tokens = [];
  const tag = /<(\/?)([a-zA-Z][a-zA-Z0-9]*)((?:\s+[a-zA-Z_:][-\w:.]*(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?)*)\s*\/?>|<!--.*?-->/gsy;
  let text = '';
  for (let i = 0; i < html.length;) {
    tag.lastIndex = i;
    const match = html[i] === '<' ? tag.exec(html) : null;
    if (!match) {
      text += html[i];
      i += 1;
      continue;
    }
    if (text !== '') tokens.push({ text: decode(text, scope) });
    text = '';
    i = tag.lastIndex;
    if (match[0].startsWith('<!--')) continue;
    tokens.push({ open: match[1] === '', close: match[1] === '/', name: match[2].toLowerCase(), raw: match[0], attributes: attributesOf(match[3], scope) ?? {} });
  }
  if (text !== '') tokens.push({ text: decode(text, scope) });
  return tokens;
}

const CELL_MARKS = { strong: 'strong', em: 'em', del: 's', sup: 'sup', sub: 'sub' };

// A structured table: the one fixed shape, read whatever its spacing, and held to
// the format's rules, `inFigure` in the figure that holds it and its note, a line under
// it. A table that needs none of its forms is written as a pipe table.
function structuredOf(node, html, scope, inFigure = false) {
  const element = 'table';
  if (!scope.written && !taken(scope, node, element)) return [];
  const bad = (key, values) => {
    if (scope.written) return [{ type: 'unreadable' }];
    refuse(scope, node, element, key, values);
    return [];
  };
  const allowed = scope.rules.elements[element].inline;
  const table = { caption: null, note: null, sections: { thead: [], tbody: [], tfoot: [] } };
  const tokens = htmlTokens(html, scope);
  let i = 0;
  // The tokens of a cell or a caption, up to its end tag, as the model's inline nodes.
  const inlineUntil = (name, from) => {
    const root = [];
    const stack = [{ tag: name, children: root }];
    const begin = (within) => {
      if (stack.length > DEEPEST) throw tooDeep();
      stack.push(within);
    };
    for (let next = from; next < tokens.length; next += 1) {
      const token = tokens[next];
      if (token.text !== undefined) {
        stack.at(-1).children.push(stack.at(-1).tag === 'code' ? { type: 'code', value: token.text } : { type: 'text', value: token.text.replace(/\s*\n\s*/g, ' ') });
        continue;
      }
      if (token.close) {
        if (token.name !== stack.at(-1).tag) return { problem: token.raw };
        const { open } = stack.pop();
        if (stack.length === 0) return { nodes: root, next: next + 1 };
        stack.at(-1).children.push(open);
        continue;
      }
      const inner = token.name === 'a' ? 'a' : token.name === 'code' ? 'code' : CELL_MARKS[token.name];
      if (!inner || !allowed.includes(inner) || stack.at(-1).tag === 'code') return { problem: token.raw };
      if (token.name === 'code') {
        const open = { type: 'code', value: '' };
        begin({ tag: 'code', children: { push: (child) => { open.value += child.value; } }, open });
      } else if (token.name === 'a') {
        const link = rawLink(token.attributes, { value: token.raw, position: node.position }, scope, element);
        if (link === null) return { problem: null };
        begin({ tag: 'a', children: link.children, open: link });
      } else {
        const open = { type: CELL_MARKS[token.name], children: [] };
        begin({ tag: token.name, children: open.children, open });
      }
    }
    return { problem: `<${name}>` };
  };
  // Moves past what only separates the tags of the table's frame.
  const skip = (from) => {
    let j = from;
    while (tokens[j]?.text !== undefined && tokens[j].text.trim() === '') j += 1;
    return j;
  };
  const frame = (name, close = false) => {
    i = skip(i);
    const token = tokens[i];
    return token?.name === name && token.close === close;
  };
  // The figure's own tag, with nothing in it, and its table first within it.
  const bare = (name, close = false) => frame(name, close) && Object.keys(tokens[i].attributes).length === 0;
  if (inFigure) {
    if (!bare('figure')) return bad('table-figure');
    i += 1;
    if (!frame('table')) return bad('table-figure');
  }
  if (!frame('table')) return bad('table-shape');
  i += 1;
  if (frame('caption')) {
    const read = inlineUntil('caption', i + 1);
    if (read.problem !== undefined) return bad('table-shape', { tag: read.problem });
    i = read.next;
    const caption = trimmed(tidy(read.nodes));
    table.caption = caption.length === 0 ? null : caption;
  }
  for (;;) {
    i = skip(i);
    const token = tokens[i];
    if (!token) return bad('table-shape');
    if (token.name === 'table' && token.close) {
      i += 1;
      break;
    }
    if (token.close || !Object.hasOwn(table.sections, token.name ?? '')) return bad('table-shape');
    const section = token.name;
    i += 1;
    for (;;) {
      if (frame(section, true)) {
        i += 1;
        break;
      }
      if (!frame('tr')) return bad('table-shape');
      i += 1;
      const row = [];
      for (;;) {
        if (frame('tr', true)) {
          i += 1;
          break;
        }
        i = skip(i);
        const cell = tokens[i];
        if (!cell || cell.close || !['td', 'th'].includes(cell.name)) return bad('table-shape');
        const known = ['colspan', 'rowspan', 'style'];
        if (Object.keys(cell.attributes).some((name) => !known.includes(name))) return bad('table-cell-attribute', { tag: cell.raw });
        const aligned = cell.attributes.style === undefined ? null : /^text-align:\s*(left|center|right);?$/.exec(cell.attributes.style.trim())?.[1];
        if (aligned === undefined) return bad('table-cell-attribute', { tag: cell.raw });
        const span = (name) => {
          const value = cell.attributes[name];
          return value === undefined ? 1 : /^[1-9][0-9]*$/.test(value) ? Number(value) : null;
        };
        const [colspan, rowspan] = [span('colspan'), span('rowspan')];
        if (colspan === null || rowspan === null) return bad('table-cell-attribute', { tag: cell.raw });
        const read = inlineUntil(cell.name, i + 1);
        if (read.problem !== undefined) return bad('table-shape', { tag: read.problem });
        i = read.next;
        row.push({ header: cell.name === 'th', children: trimmed(tidy(read.nodes)), colspan, rowspan, align: aligned });
      }
      table.sections[section].push(row);
    }
  }
  if (inFigure) {
    if (!bare('figcaption')) return bad('table-figure');
    const end = tokens.findIndex((token, at) => at > i && token.name === 'figcaption');
    const between = end === -1 ? [] : tokens.slice(i + 1, end);
    // A note of white space alone goes, its figure with it, over however many lines.
    const blank = between.every((token) => token.text !== undefined && token.text.trim() === '');
    if (!blank && between.some((token) => token.text?.includes('\n'))) return bad('table-note');
    const read = inlineUntil('figcaption', i + 1);
    if (read.problem !== undefined) return bad('table-shape', { tag: read.problem });
    i = read.next;
    const note = trimmed(tidy(read.nodes));
    table.note = note.length === 0 ? null : note;
    if (!bare('figure', true)) return bad('table-figure');
    i += 1;
    if (skip(i) !== tokens.length) return bad('table-figure');
  }
  if (skip(i) !== tokens.length) return bad('table-shape');
  const shaped = tableShape(table);
  if (shaped.key) return bad(shaped.key, shaped.values);
  const clean = (row) => row.map(({ children, colspan, rowspan }) => ({ children, ...(colspan > 1 ? { colspan } : {}), ...(rowspan > 1 ? { rowspan } : {}) }));
  return [{ type: 'table', caption: table.caption, note: table.note, align: shaped.align, head: clean(table.sections.thead[0]), body: table.sections.tbody.map(clean), foot: table.sections.tfoot.map(clean) }];
}

// Counts a table by its spans: one header row of header cells, a plain cell
// everywhere else, every row of each section covering each column once, and a
// column's alignment that of the cells that start in it. { align } or { key, values }.
function tableShape({ sections }) {
  const { thead, tbody, tfoot } = sections;
  if (thead.length === 0) return { key: 'table-no-header' };
  if (thead.length > 1) return { key: 'table-header-rows' };
  if (thead[0].length === 0) return { key: 'table-empty' };
  if (thead[0].some((cell) => !cell.header)) return { key: 'table-header-plain' };
  if ([...tbody, ...tfoot].some((row) => row.some((cell) => cell.header))) return { key: 'table-header-outside' };
  const columns = thead[0].reduce((sum, cell) => sum + cell.colspan, 0);
  if (columns > MOST_COLUMNS) return { key: 'table-columns', values: columnsBeyond(columns) };
  const align = Array.from({ length: columns }, () => undefined);
  for (const rows of [thead, tbody, tfoot]) {
    const below = Array.from({ length: columns }, () => 0);
    for (const [index, row] of rows.entries()) {
      let column = 0;
      for (const cell of row) {
        while (below[column] > 0) column += 1;
        if (column + cell.colspan > columns) return { key: 'table-spans', values: { row: index + 1 } };
        for (let c = column; c < column + cell.colspan; c += 1) {
          if (below[c] > 0) return { key: 'table-spans', values: { row: index + 1 } };
          below[c] = cell.rowspan;
        }
        if (index + cell.rowspan > rows.length) return { key: 'table-spans', values: { row: index + 1 } };
        if (align[column] !== undefined && align[column] !== cell.align) return { key: 'table-align', values: { column: column + 1 } };
        align[column] = cell.align;
        column += cell.colspan;
      }
      if (below.some((left) => left === 0)) return { key: 'table-spans', values: { row: index + 1 } };
      for (let c = 0; c < columns; c += 1) below[c] -= 1;
    }
  }
  return { align: align.map((one) => one ?? null) };
}

// A directive the rule data registers; a bare leaf it has not got reads as the text
// it was written as, and anything else is refused.
function directiveOf(node, scope) {
  const { rules } = scope;
  const found = directiveIn(rules, node.name);
  const mark = node.type === 'leafDirective' ? '::' : ':::';
  if (!found) {
    if (scope.written) return [{ type: 'unreadable' }];
    const literal = node.type === 'leafDirective' ? literalDirective(node, scope) : null;
    if (literal === null) {
      refuse(scope, node, 'paragraph', 'directive-unknown', { name: `${mark}${node.name}` });
      return [];
    }
    return [{ type: 'paragraph', children: [{ type: 'text', value: literal }] }];
  }
  const [element, { directive }] = found;
  const form = node.type === 'leafDirective' ? 'leaf' : 'container';
  if (scope.written) {
    if (form !== directive.form || (directive.body === 'none' && (node.children?.length ?? 0) > 0)) return [{ type: 'unreadable' }];
    return [{ type: 'directive', element, name: node.name, attributes: mapValues(node.attributes ?? {}, (text) => decode(text ?? '', scope)), ...contentOf(node, directive, element, scope) }];
  }
  if (form !== directive.form) {
    refuse(scope, node, element, 'directive-form', { name: node.name, form: said(directive.form === 'leaf' ? 'about.directive-leaf' : 'about.directive-container', { name: node.name }) });
    return [];
  }
  if (!taken(scope, node, element)) return [];
  const labelled = form === 'container' ? (node.children ?? []).some((child) => child.data?.directiveLabel) : (node.children?.length ?? 0) > 0 && directive.body !== 'text';
  if (labelled) refuse(scope, node, element, 'directive-label', { name: node.name });
  const values = attributesFrom(node, directive, element, scope);
  if (values === null) return [];
  const checked = scope.directive?.(node.name, values, directive) ?? { reasons: [], warnings: [], values };
  // A reason that names the setting it is about says where that is written too.
  let places = null;
  for (const given of checked.reasons ?? []) {
    const { attribute, acts, ...reason } = given !== null && typeof given === 'object' ? given : {};
    if (attribute !== undefined) places ??= attributePlaces(node, scope);
    scope.problems.push(problemAt(scope, node, element, attribute === undefined && acts === undefined ? given : reason, { ...(attribute === undefined ? {} : settingAt(places, attribute)), acts }));
  }
  for (const reason of checked.warnings ?? []) scope.warnings.push(problemAt(scope, node, element, reason));
  if ((checked.reasons ?? []).length > 0) return [];
  const content = contentOf(node, directive, element, scope);
  // The site's own check of what one of its components holds.
  const blocks = content.children ?? [];
  for (const reason of scope.components?.(node.name, checked.values ?? values, blocks) ?? []) scope.problems.push(componentProblem(scope, node, element, reason, blocks));
  return [{ type: 'directive', element, name: node.name, attributes: writtenAttributes(checked.values ?? values, directive), ...content }];
}

// A place within a component, as a reason of its check names a block: the block's place among
// the component's blocks, from 1, and below it, after a `.`, its place among what that block
// holds, at any depth, `2.1`. It is counted in the model the check is handed, which leaves out
// what a path counts and the model does not hold, such as a block refused already.
const PLACE = /^[1-9][0-9]*(?:\.[1-9][0-9]*)*$/;

// What a block of the model holds that has a place below it: a container's blocks, a quote's, a
// list's items, and an item's own list's items. A table's rows and cells have none.
export function blocksHeldBy(block) {
  if (block?.type === 'directive' || block?.type === 'quote') return block.children ?? [];
  if (block?.type === 'list') return block.items;
  return block?.type === undefined ? block?.list?.items ?? [] : [];
}

// The block at a place among a component's blocks, as the model holds them, or null where the
// place is none or the component holds no block there.
export function blockWithin(blocks, place) {
  if (typeof place !== 'string' || !PLACE.test(place)) return null;
  let held = blocks;
  let found = null;
  for (const step of place.split('.')) {
    found = held[Number(step) - 1] ?? null;
    if (found === null) return null;
    held = blocksHeldBy(found);
  }
  return found;
}

// A reason of the site's check of a component as a problem. One in the site's own words stands
// on the component. One by name stands on the block it names within the component, by that
// block's own path, name and line, or on the component where it names none or one the component
// does not hold; names the setting it is about, a directive's, with where that is written; and
// carries its acts, each done to the component, or to the block its `path` names.
function componentProblem(scope, node, element, given, blocks) {
  if (given === null || typeof given !== 'object') return problemAt(scope, node, element, given);
  const { attribute, block, acts = [], ...reason } = given;
  const about = scope.places.get(blockWithin(blocks, block)) ?? { path: scope.path, node, name: element };
  const places = attribute === undefined || !/Directive$/.test(about.node.type) ? new Map() : attributePlaces(about.node, scope);
  return problemAt({ ...scope, path: about.path }, about.node, about.name, reason, { ...(attribute === undefined ? {} : settingAt(places, attribute)), acts: acts.map((act) => actWithin(scope, blocks, act)) });
}

// An act of such a reason as a problem carries it: with the path of the block it is done to, the
// component's, or that of the block its own `path` names by its place among the component's
// blocks; and a block it adds at a place among the model's blocks, at that place as the body
// counts it.
function actWithin(scope, blocks, { act, path, ...rest }) {
  const block = path === undefined ? null : blockWithin(blocks, path);
  const at = act === 'add' && Number.isInteger(rest.at) ? { at: placeAmong(scope, block === null ? blocks : blocksHeldBy(block), rest.at) } : {};
  return { act, path: scope.places.get(block)?.path ?? scope.path, ...rest, ...at };
}

// The place a block takes among a container's blocks, as a path counts them, where it is added
// before the block the model holds at `place`: that block's own place, or, past the last block
// the model holds, as many places after the last one's.
function placeAmong(scope, held, place) {
  const stepOf = (block, fallback) => Number(scope.places.get(block)?.path.split('.').at(-1)) || fallback;
  if (place <= held.length) return stepOf(held[place - 1], place);
  return held.length === 0 ? place : stepOf(held.at(-1), held.length) + place - held.length;
}

// What a directive holds: a container's blocks, each with its path below the
// container's, or a leaf's text, its label. A directive with no body holds nothing.
function contentOf(node, directive, element, scope) {
  if (directive.body === 'blocks') {
    const children = [];
    let index = 0;
    for (const [at, child] of (node.children ?? []).entries()) {
      if (child.data?.directiveLabel) continue;
      index += 1;
      for (const block of blockOf(child, { ...scope, path: `${scope.path}.${index}`, top: true, beside: { children: node.children, at } })) children.push(block);
    }
    return { children };
  }
  if (directive.body === 'text') return { label: textOf(node.children ?? [], scope.rules.elements[element].inline, scope, element, node) };
  return {};
}

const mapValues = (object, map) => Object.fromEntries(Object.entries(object).map(([key, value]) => [key, map(value)]));

// A directive's attributes against its rule, typed; null after a problem.
function attributesFrom(node, directive, element, scope) {
  const { rules } = scope;
  const given = node.attributes ?? {};
  const values = {};
  let wrong = false;
  const places = attributePlaces(node, scope);
  // A problem of one attribute: the setting it is about, where that is written, and its acts.
  const about = (name, acts = []) => ({ ...settingAt(places, name), acts });
  const fail = (key, words, more) => {
    refuse(scope, node, element, key, words, more);
    wrong = true;
  };
  // What a setting may be set to in place of a value it does not take: each of the values it
  // declares, or of the names the site declares for it, such as its forms.
  const choices = (setting) => setting.values ?? (setting.declared ? scope.declared?.[setting.declared] ?? [] : []);
  for (const [name, text] of Object.entries(given)) {
    const setting = directive.attributes[name];
    const value = decode(text ?? '', scope);
    if (!setting) {
      if (directive.optionsOf) values[name] = value;
      else fail('directive-attribute', { name: node.name, attribute: name }, about(name, settingActs(name)));
      continue;
    }
    const typed = typedValue(setting.type, value);
    const allowed = typed !== undefined && (!setting.values || setting.values.includes(typed)) && (!setting.pattern || new RegExp(setting.pattern).test(String(typed)));
    const ways = about(name, settingActs(name, { values: choices(setting), required: setting.required }));
    if (!allowed) {
      if (setting.refusal && !setting.declared) {
        scope.problems.push(problemAt(scope, node, element, refusalOf(setting.refusal, { value }), ways));
        wrong = true;
      } else fail('directive-value', { attribute: name, value }, ways);
      continue;
    }
    if (setting.declared && !(scope.declared?.[setting.declared] ?? []).includes(typed)) {
      const names = scope.declared?.[setting.declared] ?? [];
      scope.problems.push(problemAt(scope, node, element, said(setting.refusal.name, { value, declared: names.length === 0 ? said('about.none') : { and: names.map(quoted) } }), ways));
      wrong = true;
      continue;
    }
    values[name] = typed;
  }
  for (const [name, setting] of Object.entries(directive.attributes)) {
    if (setting.required && !Object.hasOwn(given, name)) fail('directive-required', { name: node.name, attribute: name, label: labelOf(rules, element) }, about(name, settingActs(name, { values: choices(setting), required: true })));
  }
  // A text an editor gives where what another attribute names lets an editor change it, such as
  // a form's button text: `editable` in the rule data, and what the site lets an editor change
  // of each, by the key it declares it under, in `declared.editable`.
  for (const [name, setting] of Object.entries(directive.attributes)) {
    if (!setting.editable || !Object.hasOwn(values, name) || !Object.hasOwn(values, setting.editable.of)) continue;
    const named = values[setting.editable.of];
    const key = directive.attributes[setting.editable.of].declared;
    if ((scope.declared?.editable?.[key]?.[named] ?? []).includes(name)) continue;
    scope.problems.push(problemAt(scope, node, element, said(setting.editable.refusal.name, { form: named, attribute: name }), about(name, settingActs(name, { required: setting.required }))));
    wrong = true;
  }
  return wrong ? null : values;
}

// The setting a problem is about, with where it is written where `places` has it
// (attributePlaces()).
const settingAt = (places, attribute) => ({ attribute, ...(places.has(attribute) ? { written: places.get(attribute) } : {}) });

// A character of an attribute's name between a directive's braces, as the reader takes it: an
// ASCII letter, a digit, `_`, `:` or `-`, and after the first a `.` too.
const ATTRIBUTE_NAME = /[-\w:]/;
const ATTRIBUTE_NAME_ON = /[-\w:.]/;
// Where a shorthand, `#id` or `.class`, ends: at a space, at the next shorthand's mark, and at a
// closing brace.
const SHORTHAND_END = /[\s#.}]/;
const BARE_VALUE_END = /[\s}]/;

// Where the brace that opens at `open` in a directive's opening line closes, as the reader finds
// it: at the first `}` outside quotation marks, a backslash keeping the character after it; or -1
// where none does, and the reader reads no attributes.
function closingBrace(text, open) {
  let quote = null;
  for (let at = open + 1; at < text.length; at += 1) {
    const mark = text[at];
    if (mark === '\\') at += 1;
    else if (quote !== null) quote = mark === quote ? null : quote;
    else if (mark === '"' || mark === "'") quote = mark;
    else if (mark === '}') return at;
  }
  return -1;
}

// Where the attribute that begins at `from` ends, between a directive's braces, the closing one
// at `close`, and its name, as the reader reads it, { name, end }; or { end } alone for what is
// no attribute, which the reader passes by:
//
//   #top, .wide   an id and a class in shorthand, each up to a space, a `#`, a `.` or a `}`, so
//                 `#top.wide` is one of each
//   name          a name alone, with no value
//   name=value    a name, `=` straight after it, and straight after that its value: between
//                 double or single quotation marks, a backslash keeping the character after it, or
//                 bare, up to a space or a `}`. With a space on either side of the `=` the
//                 reader takes the name alone, and what follows as a name of its own
function attributeAt(text, from, close) {
  let end = from + 1;
  if (text[from] === '#' || text[from] === '.') {
    while (end < close && !SHORTHAND_END.test(text[end])) end += 1;
    return end === from + 1 ? { end } : { name: text[from] === '#' ? 'id' : 'class', end };
  }
  if (!ATTRIBUTE_NAME.test(text[from])) return { end };
  while (end < close && ATTRIBUTE_NAME_ON.test(text[end])) end += 1;
  const name = text.slice(from, end);
  if (text[end] !== '=' || end >= close) return { name, end };
  end += 1;
  const quote = end < close && (text[end] === '"' || text[end] === "'") ? text[end] : null;
  if (quote === null) {
    while (end < close && !BARE_VALUE_END.test(text[end])) end += 1;
    return { name, end };
  }
  for (end += 1; end < close && text[end] !== quote; end += 1) if (text[end] === '\\') end += 1;
  return { name, end: Math.min(end + 1, close) };
}

// Each attribute written between a directive's braces, the opening one at `open` in `text`, as the
// reader reads them (attributeAt()), in the order they are written: { name, from, end }, its name,
// where it begins in `text` and where it ends. None where the brace is never closed. It reads no
// file and needs no reader, so a field reads a directive's settings by it as the intake does.
export function* attributesWritten(text, open) {
  const close = closingBrace(text, open);
  let at = open + 1;
  while (at < close) {
    const { name, end } = attributeAt(text, at, close);
    if (name !== undefined) yield { name, from: at, end };
    at = end;
  }
}

// Where each attribute of a directive is written in the source, on the line it opens on, by the
// attribute's name: { line, column, length }, the line, the column it starts in, from 1, and its
// length with its value, in UTF-16 code units. Each is found as the reader reads it
// (attributeAt()): `#x` is `id` and `.x` is `class`. One written more than once is where it is
// written last: the reader keeps the last value of any other setting, and every class.
function attributePlaces(node, scope) {
  const places = new Map();
  const start = node.position?.start;
  if (!start || typeof scope.source !== 'string') return places;
  const end = scope.source.indexOf('\n', start.offset);
  const text = scope.source.slice(start.offset, end === -1 ? undefined : end);
  let at = /^:+/.exec(text)?.[0].length ?? 0;
  at += NAME_START.exec(text.slice(at))?.[0].length ?? 0;
  // Past its label, whose brackets may hold others, and a backslash before one.
  if (text[at] === '[') {
    let depth = 0;
    for (; at < text.length; at += 1) {
      if (text[at] === '\\') at += 1;
      else if (text[at] === '[') depth += 1;
      else if (text[at] === ']' && (depth -= 1) === 0) break;
    }
    at += 1;
  }
  if (text[at] !== '{') return places;
  for (const { name, from, end: after } of attributesWritten(text, at)) places.set(name, { line: start.line, column: start.column + from, length: after - from });
  return places;
}

function typedValue(type, text) {
  if (type === 'string') return text;
  if (type === 'integer') return /^-?(?:0|[1-9][0-9]*)$/.test(text) ? Number(text) : undefined;
  return text === 'true' ? true : text === 'false' ? false : undefined;
}

// A directive's attributes as a file writes them: in the registry's order, each off
// its default, then the options of its presentation, in the order they are given.
function writtenAttributes(values, directive) {
  const out = {};
  for (const [name, setting] of Object.entries(directive.attributes)) {
    if (!Object.hasOwn(values, name)) continue;
    if (Object.hasOwn(setting, 'default') && setting.default === values[name]) continue;
    out[name] = String(values[name]);
  }
  for (const [name, value] of Object.entries(values)) {
    if (!Object.hasOwn(directive.attributes, name)) out[name] = String(value);
  }
  return out;
}

// The body's footnotes as blocks, numbered by the order of their marks through the
// post, each named by its place among the marks. A footnote marked twice, an empty
// one, and one with no mark are refused, never mended: the reader reads a mark
// without a text as the text it is.
function footnotesOf(scope, rules) {
  const inner = (label) => ({ ...scope, path: `footnote ${label}`, marks: null });
  const { marks, definitions } = scope;
  const takesThem = scope.elements === undefined || scope.elements.includes('footnotes');
  const numbers = new Map();
  for (const { mark, node, path, element } of marks) {
    const label = String(mark.n);
    if (numbers.has(label)) {
      scope.problems.push(entryAt(rules, path, element, lineOf(node), said('refusal.footnote-twice', { label })));
      continue;
    }
    numbers.set(label, numbers.size + 1);
    mark.n = numbers.get(label);
  }
  if (marks.length > 0 && !takesThem) scope.problems.push(entryAt(rules, marks[0].path, 'footnotes', lineOf(marks[0].node), said('refusal.element-not-taken', { element: labelOf(rules, 'footnotes') })));
  const blocks = [];
  for (const definition of definitions) {
    const label = definition.identifier;
    const here = inner(label);
    const number = numbers.get(label);
    if (number === undefined) {
      refuse(here, definition, 'footnotes', 'footnote-unmarked', { label });
      continue;
    }
    const [first, ...rest] = definition.children;
    if (first?.type !== 'paragraph' || rest.length > 0) {
      refuse(here, definition, 'footnotes', first ? 'footnote-blocks' : 'footnote-empty', { label });
      continue;
    }
    const children = textOf(first.children, rules.elements.footnotes.inline, here, 'footnotes', first);
    if (children.length === 0) {
      refuse(here, definition, 'footnotes', 'footnote-empty', { label });
      continue;
    }
    blocks.push({ node: { type: 'definition', n: number, children }, path: here.path, name: 'footnotes', line: lineOf(definition) });
  }
  return blocks.sort((a, b) => a.node.n - b.node.n);
}

// Resolving: the source's model with its references followed and its image paths
// replaced, as the written body must read.

function resolved(nodes, scope) {
  const out = [];
  for (const node of nodes) {
    if (node.children) node.children = resolved(node.children, scope);
    if (node.type === 'image') resolveImage(node, scope);
    const internal = node.type === 'link' ? internalAddress(node.href) : null;
    if (internal === null) {
      out.push(node);
      continue;
    }
    const where = node.at ?? {};
    const target = scope.link(internal.reference, internal.fragment);
    const entry = (reason) => entryAt(scope.rules, where.path, where.element, where.line, reason);
    if (target.reason) scope.problems.push(entry(target.reason));
    if (target.warning) scope.warnings.push(entry({ ...target.warning, values: { ...target.warning.values, text: plainText(node.children) } }));
    if (target.href) {
      node.href = target.href;
      out.push(node);
    } else for (const child of node.children) out.push(child);
  }
  return tidy(out);
}

const plainText = (nodes) => nodes.map((node) => node.value ?? node.alt ?? plainText(node.children ?? [])).join('');

// An image's master, a figure's or one in a list's item, with the site's reason or warning
// at the block it stands in. `displayWidth`: the image stands alone with a display width of
// its own, which the site draws it at, or null.
function resolveImage(node, scope, path, { displayWidth = null } = {}) {
  const given = scope.image(node.src, { displayWidth });
  const where = node.at ?? {};
  const entry = (reason) => entryAt(scope.rules, where.path ?? path, where.element ?? 'image', where.line, reason);
  if (given.reason) scope.problems.push(entry(given.reason));
  else {
    node.src = given.src;
    if (given.warning) scope.warnings.push(entry(given.warning));
  }
}

function resolveBlock(node, scope, path) {
  const inner = (index) => `${path}.${index + 1}`;
  switch (node.type) {
    case 'directive':
      node.children?.forEach((child, index) => resolveBlock(child, scope, inner(index)));
      if (node.label) node.label = resolved(node.label, scope);
      break;
    case 'paragraph':
    case 'heading':
    case 'definition':
      node.children = resolved(node.children, scope);
      break;
    case 'list':
      node.items.forEach((item, index) => {
        item.children = resolved(item.children, scope);
        if (item.list) resolveBlock(item.list, scope, inner(index));
      });
      break;
    case 'quote':
      node.children.forEach((child, index) => resolveBlock(child, scope, inner(index)));
      if (node.citation) node.citation = resolved(node.citation, scope);
      break;
    case 'table':
      if (node.caption) node.caption = resolved(node.caption, scope);
      if (node.note) node.note = resolved(node.note, scope);
      for (const row of [node.head, ...node.body, ...node.foot]) for (const cell of row) cell.children = resolved(cell.children, scope);
      break;
    case 'image':
      if (node.caption) node.caption = resolved(node.caption, scope);
      resolveImage(node, scope, path, { displayWidth: node.width ?? null });
      break;
    case 'gallery':
      for (const image of node.images) {
        if (image.caption) image.caption = resolved(image.caption, scope);
        resolveImage(image, scope, path);
      }
      if (node.caption) node.caption = resolved(node.caption, scope);
      break;
    default:
  }
}

// Writing: the model in the exact form, at the level a block has come to. Every block
// is first written in its minimal form; each level adds to those below: 1 splits what
// GFM would make a link of with an empty comment, 2 escapes strictly, 3 writes bold,
// italic and strikethrough as raw HTML.

const COMMENT = '<!-- -->';

function escapedText(value, context) {
  const { level, cell } = context;
  let out = '';
  const chars = [...value];
  const dollars = escapedDollars(chars, level, context.before, context.after);
  const atStart = context.lineStart;
  const closing = closingIn(value);
  // Where in `value` the character after `c` begins.
  let next = 0;
  for (let i = 0; i < chars.length; i += 1) {
    const c = chars[i];
    next += c.length;
    const before = i > 0 ? chars[i - 1] : context.before;
    const after = i + 1 < chars.length ? chars[i + 1] : context.after;
    if (c === '\\' || c === '*' || c === '`') out += `\\${c}`;
    else if (c === '_') out += ALNUM.test(before ?? '') && ALNUM.test(after ?? '') ? c : `\\${c}`;
    else if (c === '&') out += readsAsEntity(value, next, context.scope) ? `\\${c}` : c;
    else if (c === '<') out += readsAsTag(value, next, atStart && i === 0, closing) ? `\\${c}` : c;
    else if (c === ':') out += beginsDirective(value, next, before, atStart && i === 0, level) || (context.afterMark && i === 0) ? `\\${c}` : c;
    else if (c === '$') out += dollars.has(i) ? '\\$' : c;
    else if (c === '|' && (cell || level >= 2)) out += `\\${c}`;
    else if (level >= 2 && (c === '[' || c === ']' || c === '!' || c === '~')) out += `\\${c}`;
    else if (atStart && i === 0 && startsLine(c, value.slice(next), level)) out += `\\${c}`;
    else if (atStart && /^\d$/.test(c) && i < 9 && /^[.)]$/.test(after ?? '') && chars.slice(0, i + 1).every((one) => /^\d$/.test(one)) && /^(?:[ \t]|$)/.test(chars.slice(i + 2, i + 3).join(''))) {
      out += `${c}\\${after}`;
      i += 1;
      next += after.length;
    } else out += c;
  }
  if (level >= 1 && (!context.inLink || context.loneSelf)) out = splitAutolinks(out);
  return out;
}

const SPACE = /\s/u;

// The `$`s of a text that are written `\$`, by its characters, so that the rule reads none of
// them as a formula's (formula-reading.js): every `$` beside another, and each that would open a
// formula that stands with the next `$`, or with a formula's right after the text, `after`, one
// at a time, since a `\$` ends a formula opened before it as well as a `$` does. Strictly, all.
function escapedDollars(chars, level, before, after) {
  const dollars = [];
  for (const [i, c] of chars.entries()) if (c === '$') dollars.push(i);
  if (dollars.length === 0 || level >= 2) return new Set(dollars);
  const escaped = new Set(dollars.filter((i) => chars[i + 1] === '$' || (i === 0 ? before : chars[i - 1]) === '$'));
  const opens = (i, k) => {
    if (escaped.has(i)) return false;
    const j = dollars[k + 1] ?? (after === '$' ? chars.length : null);
    if (j === null || j === i + 1 || SPACE.test(chars[i + 1])) return false;
    if (!escaped.has(j) && SPACE.test(chars[j - 1])) return false;
    return j === chars.length || !/^\d/.test(chars[j + 1] ?? after ?? '');
  };
  for (let k = 0; k < dollars.length;) {
    if (opens(dollars[k], k)) {
      escaped.add(dollars[k]);
      // The one before it may open a formula now.
      k = Math.max(0, k - 1);
    } else k += 1;
  }
  return escaped;
}

// What GFM would make a link of itself, split by an empty comment. The reader takes a
// scheme with a letter right before it for an address as well.
export function splitAutolinks(text) {
  return text
    .replace(/(?<![\p{L}\p{N}])www\./giu, (found) => `${found.slice(0, 3)}${COMMENT}.`)
    .replace(/(https?|ftp):\/\//giu, (_, scheme) => `${scheme}${COMMENT}://`)
    .replace(/(?<![\p{L}\p{N}._+-])([\p{L}\p{N}._+-]+)@(?=[\p{L}\p{N}-]+\.[\p{L}\p{N}.-]*[\p{L}\p{N}])/gu, `$1${COMMENT}@`);
}

// What Markdown reads as more at the start of a line.
function startsLine(c, rest, level) {
  if (c === '#') return /^#{0,5}(?:[ \t]|$)/.test(rest);
  if (c === '>') return true;
  if (c === '-' || c === '+') return /^(?:[ \t]|$)/.test(rest) || (level >= 2 && c === '-');
  return level >= 2 && c === '=';
}

// Whether a colon begins a directive, `at` where in the text what follows it begins: before a name
// no colon follows, unless a colon comes right before it, and at a line's start before more
// colons. Strictly, every colon before a letter or a digit.
function beginsDirective(text, at, before, lineStart, level) {
  if (lineStart && text[at] === ':') return true;
  const name = matchAt(NAME_AT, text, at)?.[0];
  if (!name) return false;
  if (level >= 2) return true;
  if (before === ':') return false;
  return text[at + name.length] !== ':';
}

// What a pattern of the flag `y` matches in a text at a place, or null.
function matchAt(pattern, text, at) {
  pattern.lastIndex = at;
  return pattern.exec(text);
}
const NAME_AT = new RegExp(DIRECTIVE_NAME.source, 'uy');
const ENTITY_AT = /(?:#\d{1,7};|#[xX][0-9a-fA-F]{1,6};|[a-zA-Z][a-zA-Z0-9]*;)/y;

// Whether an `&` begins a character reference, `at` where in the text what follows it begins.
function readsAsEntity(text, at, scope) {
  const name = matchAt(ENTITY_AT, text, at)?.[0];
  if (!name) return false;
  if (name.startsWith('#')) return true;
  return readsAsReference(`&${name}`, scope) !== null;
}

// Where in a text the last of each mark begins that closes what a `<` opens, whatever stands
// between them: each what it opens as, what closes it, and where that stands last, found once.
const CLOSED = [[/!--/y, '-->'], [/\?/y, '?>'], [/![a-zA-Z]/y, '>'], [/!\[CDATA\[/y, ']]>']];
function closingIn(text) {
  let last = null;
  return () => (last ??= CLOSED.map(([opens, closes]) => ({ opens, last: text.lastIndexOf(closes) })));
}
const TAG_AT = /(?:[a-zA-Z][a-zA-Z0-9-]*(?:\s+[a-zA-Z_:][-\w:.]*(?:\s*=\s*(?:[^\s"'=<>`]+|'[^']*'|"[^"]*"))?)*\s*\/?>|\/[a-zA-Z][a-zA-Z0-9-]*\s*>|[a-zA-Z][a-zA-Z0-9+.-]{1,31}:[^\s<>]*>|[^\s<>@]+@[^\s<>]+>)/y;

// Whether a `<` opens what the reader reads as a tag, a comment, or a bare address, `at` where in
// the text what follows it begins; at a line's start, what could open an HTML block at all.
// `closing`: closingIn() of the text.
function readsAsTag(text, at, lineStart, closing) {
  if (lineStart && /^[a-zA-Z/!?]/.test(text.slice(at, at + 1))) return true;
  if (matchAt(TAG_AT, text, at) !== null) return true;
  return /[!?]/.test(text[at] ?? '') && closing().some(({ opens, last }) => last >= at + (matchAt(opens, text, at)?.[0].length ?? Infinity));
}

const firstChar = (node) => {
  if (node === undefined) return undefined;
  if (node.type === 'math') return '$';
  return node.type === 'text' ? /^./su.exec(node.value)?.[0] : '*';
};
const lastChar = (text) => /.$/su.exec(text.slice(-2))?.[0];

// Inline nodes in the exact form. `context` holds the block's level, whether a line
// starts here, and what stands around.
function inlineText(nodes, context) {
  const written = [];
  let { before } = context;
  nodes.forEach((node, index) => {
    const after = firstChar(nodes[index + 1]) ?? context.after;
    const text = inlineNode(node, context, { before, after, afterMark: nodes[index - 1]?.type === 'footnote' && context.state.markAtStart });
    if (text === '') return;
    written.push(text);
    before = lastChar(text);
  });
  return written.join('');
}

function inlineNode(node, context, { before, after, afterMark }) {
  const { lineStart } = context.state;
  context.state.markAtStart = false;
  if (node.type !== 'text' && node.type !== 'break') context.state.lineStart = false;
  switch (node.type) {
    case 'text':
      context.state.lineStart = false;
      return escapedText(node.value, { ...context, before, after, lineStart, afterMark });
    case 'break':
      context.state.lineStart = true;
      return '\\\n';
    case 'code':
      return inlineCode(node.value, context);
    case 'math':
      // A formula's closing `$` that a digit or another formula follows closes none: the first
      // fallback ends it with the empty comment.
      return formulaText(node.value, { cell: context.cell, after, fallback: context.level >= 1 });
    case 'footnote':
      context.state.markAtStart = lineStart;
      return `[^${node.n}]`;
    case 'strong':
      return wrapped(node.children, context, context.level >= 3 ? ['<strong>', '</strong>'] : ['**', '**'], before, after);
    case 'em': {
      const mark = ALNUM.test(before ?? '') || ALNUM.test(after ?? '') ? '*' : '_';
      return wrapped(node.children, context, context.level >= 3 ? ['<em>', '</em>'] : [mark, mark], before, after);
    }
    case 's':
      return wrapped(node.children, context, context.level >= 3 ? ['<del>', '</del>'] : ['~~', '~~'], before, after);
    case 'sup':
      return wrapped(node.children, context, ['<sup>', '</sup>'], before, after);
    case 'sub':
      return wrapped(node.children, context, ['<sub>', '</sub>'], before, after);
    case 'link':
      return linkText(node, context);
    case 'image':
      return `![${altText(node.alt, context.level, context.scope)}](${linkAddress(node.src, context)})`;
    default:
      throw new Error(`the body check cannot write an inline ${node.type}`);
  }
}

const wrapped = (children, context, [open, close], before, after) => `${open}${inlineText(children, { ...context, before: [...open].at(-1) ?? before, after: close[0] ?? after })}${close}`;

function linkText(node, context) {
  if (node.target !== null || node.rel !== null) {
    const attributes = [`href="${htmlAttributeValue(node.href, context)}"`];
    if (node.target !== null) attributes.push(`target="${htmlAttributeValue(node.target, context)}"`);
    if (node.rel !== null) attributes.push(`rel="${htmlAttributeValue(node.rel, context)}"`);
    return `<a ${attributes.join(' ')}>${inlineText(node.children, { ...context, inLink: false, before: '>', after: '<' })}</a>`;
  }
  const inner = inlineText(node.children, { ...context, inLink: true, before: '[', after: ']' });
  return `[${inner}](${linkAddress(node.href, context)})`;
}

// A raw tag's attribute value, between double quotes: `&` and `"` as references, and in a pipe
// table's cell `|` too.
export const htmlAttributeValue = (value, { cell = false } = {}) => {
  const text = value.replaceAll('&', '&amp;').replaceAll('"', '&quot;');
  return cell ? text.replaceAll('|', '&#124;') : text;
};

export function linkAddress(url, context = {}) {
  let text = url.replaceAll('\\', '\\\\');
  if (context.cell) text = text.replaceAll('|', '\\|');
  if (/[ ()]/.test(url)) return `<${text.replaceAll('<', '\\<').replaceAll('>', '\\>')}>`;
  return text;
}

// A code span between the shortest run of backticks the code does not hold, with a
// space inside each delimiter where the code starts or ends with a backtick, or both
// starts and ends with a space.
function inlineCode(value, context) {
  const runs = new Set((value.match(/`+/g) ?? []).map((run) => run.length));
  let length = 1;
  while (runs.has(length)) length += 1;
  const fence = '`'.repeat(length);
  const pad = value.startsWith('`') || value.endsWith('`') || (value.startsWith(' ') && value.endsWith(' ') && value.trim() !== '');
  const text = context.cell ? value.replaceAll('|', '\\|') : value;
  return pad ? `${fence} ${text} ${fence}` : `${fence}${text}${fence}`;
}

const inlineContext = (level, scope, { lineStart = true, cell = false } = {}) => ({ level, scope, cell, before: undefined, after: undefined, state: { lineStart, markAtStart: false } });

const indented = (text, by) => text.split('\n').map((line, index) => (index === 0 || line === '' ? line : `${by}${line}`)).join('\n');

function headingText(node, level, scope) {
  let text = inlineText(node.children, inlineContext(level, scope, { lineStart: false }));
  if (level >= 2) text = text.replace(/(^|[ \t])(#+)$/, (_, space, hashes) => `${space}${hashes.replaceAll('#', '\\#')}`);
  const anchor = node.anchor === null ? '' : `<a id="${node.anchor}"></a>`;
  return `${'#'.repeat(node.level)} ${anchor}${text}`;
}

// A list's marker, the other one for a list right after a list of its kind, so that
// the two stay apart, and a task's box after it, ticked or not.
function listText(node, level, scope, second = false) {
  const items = node.items.map((item, index) => {
    const marker = node.ordered ? `${index + 1}${second ? ')' : '.'} ` : `${second ? '*' : '-'} `;
    const pad = ' '.repeat(marker.length);
    const text = inlineText(item.children, inlineContext(level, scope));
    const nested = item.list ? `\n${pad}${indented(listText(item.list, level, scope), pad)}` : '';
    const box = item.checked === true ? '[x] ' : item.checked === false ? '[ ] ' : '';
    return `${marker}${box}${indented(text, pad)}${nested}`;
  });
  return items.join('\n');
}

// A sequence of sibling blocks, each with the marker the list before it leaves it.
function siblingsText(nodes, level, scope) {
  let previous = null;
  return nodes.map((node) => {
    const second = node.type === 'list' && previous?.type === 'list' && previous.ordered === node.ordered && !previous.second;
    previous = { type: node.type, ordered: node.ordered, second };
    return blockText(node, level, scope, second);
  });
}

function quoteText(node, level, scope) {
  const parts = siblingsText(node.children, level, scope);
  if (node.citation) parts.push(`<cite>${inlineText(node.citation, { ...inlineContext(level, scope, { lineStart: false }), before: '>', after: '<' })}</cite>`);
  return parts.join('\n\n').split('\n').map((line) => (line === '' ? '>' : `> ${line}`)).join('\n');
}

// How long the longest of some texts is, at least `least`.
const longestOf = (texts, least) => texts.reduce((longest, text) => Math.max(longest, text.length), least);

function codeText(value) {
  const longest = longestOf(value.match(/`+/g) ?? [], 0);
  const fence = '`'.repeat(Math.max(3, longest + 1));
  return `${fence}\n${value}\n${fence}`;
}

const DELIMITERS = { left: ':---', center: ':---:', right: '---:' };

function tableText(node, level, scope) {
  const structured = node.caption !== null || node.note !== null || node.foot.length > 0 || [node.head, ...node.body].some((row) => row.some((cell) => cell.colspan > 1 || cell.rowspan > 1));
  return structured ? structuredText(node) : pipeText(node, level, scope);
}

function pipeText(node, level, scope) {
  const row = (cells) => `| ${cells.map((cell) => inlineText(cell.children, inlineContext(level, scope, { lineStart: false, cell: true }))).join(' | ')} |`;
  const lines = [row(node.head), `| ${node.align.map((one) => DELIMITERS[one] ?? '---').join(' | ')} |`, ...node.body.map(row)];
  return lines.join('\n');
}

// Text in HTML: `&` and `<` as references.
export const htmlEscaped = (text) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;');

function htmlInline(nodes) {
  return nodes.map((node) => {
    switch (node.type) {
      case 'text': return htmlEscaped(node.value);
      case 'code': return `<code>${htmlEscaped(node.value)}</code>`;
      case 'strong': return `<strong>${htmlInline(node.children)}</strong>`;
      case 'em': return `<em>${htmlInline(node.children)}</em>`;
      case 's': return `<del>${htmlInline(node.children)}</del>`;
      case 'sup': return `<sup>${htmlInline(node.children)}</sup>`;
      case 'sub': return `<sub>${htmlInline(node.children)}</sub>`;
      case 'link': {
        const attributes = [`href="${htmlAttributeValue(node.href)}"`];
        if (node.target !== null) attributes.push(`target="${htmlAttributeValue(node.target)}"`);
        if (node.rel !== null) attributes.push(`rel="${htmlAttributeValue(node.rel)}"`);
        return `<a ${attributes.join(' ')}>${htmlInline(node.children)}</a>`;
      }
      default: throw new Error(`the body check cannot write an inline ${node.type} in a table`);
    }
  }).join('');
}

// A structured table, in the figure that holds it and its note where it has one.
function structuredText(node) {
  const section = (name, rows, tag) => (rows.length === 0 ? [] : [`<${name}>`, ...spannedRows(rows, node.align, tag), `</${name}>`]);
  const table = [
    '<table>',
    ...(node.caption ? [`<caption>${htmlInline(node.caption)}</caption>`] : []),
    ...section('thead', [node.head], 'th'),
    ...section('tbody', node.body, 'td'),
    ...section('tfoot', node.foot, 'td'),
    '</table>',
  ];
  return (node.note ? ['<figure>', ...table, `<figcaption>${htmlInline(node.note)}</figcaption>`, '</figure>'] : table).join('\n');
}

// A section's rows. A column taken by a cell from the row above starts no cell of
// this one, so each cell's alignment is its starting column's.
function spannedRows(rows, align, tag) {
  const below = align.map(() => 0);
  return rows.map((cells) => {
    let column = 0;
    const written = cells.map((cell) => {
      while (below[column] > 0) column += 1;
      const [colspan, rowspan] = [cell.colspan ?? 1, cell.rowspan ?? 1];
      const attributes = [];
      if (colspan > 1) attributes.push(`colspan="${colspan}"`);
      if (rowspan > 1) attributes.push(`rowspan="${rowspan}"`);
      if (align[column]) attributes.push(`style="text-align: ${align[column]}"`);
      for (let c = column; c < column + colspan; c += 1) below[c] = rowspan;
      column += colspan;
      return `<${tag}${attributes.length > 0 ? ` ${attributes.join(' ')}` : ''}>${htmlInline(cell.children)}</${tag}>`;
    });
    for (let c = 0; c < below.length; c += 1) below[c] = Math.max(0, below[c] - 1);
    return `<tr>${written.join('')}</tr>`;
  });
}

// An image's alt text: `\`, `*`, `` ` ``, `[` and `]` always escaped, since it reads as
// inline text; the rest as in a paragraph.
function altText(alt, level, scope) {
  const chars = [...alt];
  const dollars = escapedDollars(chars, level, undefined, undefined);
  const closing = closingIn(alt);
  let out = '';
  let next = 0;
  for (let i = 0; i < chars.length; i += 1) {
    const c = chars[i];
    next += c.length;
    if ('\\*`[]'.includes(c)) out += `\\${c}`;
    else if (c === '$') out += dollars.has(i) ? '\\$' : c;
    else if (c === '_') out += ALNUM.test(chars[i - 1] ?? '') && ALNUM.test(chars[i + 1] ?? '') ? c : `\\${c}`;
    else if (c === '&') out += readsAsEntity(alt, next, scope) ? `\\${c}` : c;
    else if (c === '<') out += readsAsTag(alt, next, false, closing) ? `\\${c}` : c;
    else if (c === ':') out += beginsDirective(alt, next, chars[i - 1], false, level) ? `\\${c}` : c;
    else if (level >= 2 && (c === '!' || c === '~')) out += `\\${c}`;
    else out += c;
  }
  return level >= 1 ? splitAutolinks(out) : out;
}

// A figure's image, its display width and its focal point, where it has them, as its title.
function imageText(node, level, scope) {
  const said = imageTitle({ width: node.width ?? null, focalPoint: node.focalPoint ?? null });
  const title = said === '' ? '' : ` "${said}"`;
  const image = `![${altText(node.alt, level, scope)}](${linkAddress(node.src, {})}${title})`;
  return node.caption ? `${image}\\\n${inlineText(node.caption, inlineContext(level, scope))}` : image;
}

// A directive attribute's value as a file writes it, between double quotes: `&`, `"`, `}` and
// the line breaks as references.
export const directiveValue = (value) => String(value).replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('}', '&#125;').replaceAll('\n', '&#10;').replaceAll('\r', '&#13;');
const DIRECTIVE_ESCAPES = { '&amp;': '&', '&quot;': '"', '&#125;': '}', '&#10;': '\n', '&#13;': '\r' };

// A directive attribute's value as directiveValue() writes it, read back, or null where it holds
// a character reference of another kind, which an editor leaves to the reader.
export function directiveValueIn(written) {
  let other = false;
  const value = written.replace(REFERENCE, (whole) => {
    if (Object.hasOwn(DIRECTIVE_ESCAPES, whole)) return DIRECTIVE_ESCAPES[whole];
    other = true;
    return whole;
  });
  return other ? null : value;
}

// A container as a file writes it, from what stands after its fence, its name and its attributes,
// and the blocks it holds as written: its fence a colon longer than the longest inside it, a blank
// line after its opening fence and before its closing one, and around nothing, its closing fence
// on the next line.
export function containerText(head, inner) {
  const longest = longestOf([...inner.matchAll(/^ *(:{3,})/gm)].map(([, fence]) => fence), 2);
  const fence = ':'.repeat(longest + 1);
  return inner === '' ? `${fence}${head}\n${fence}` : `${fence}${head}\n\n${inner}\n\n${fence}`;
}

// A directive: a leaf on its line, with its label, if any, or a container around its
// blocks.
function directiveText(node, level, scope) {
  const attributes = Object.entries(node.attributes).map(([name, value]) => `${name}="${directiveValue(value)}"`);
  const after = attributes.length > 0 ? `{${attributes.join(' ')}}` : '';
  if (node.children) return containerText(`${node.name}${after}`, siblingsText(node.children, level, scope).join('\n\n'));
  if (node.label) return `::${node.name}[${inlineText(node.label, inlineContext(level, scope, { lineStart: false }))}]${after}`;
  return `::${node.name}${after}`;
}

// A link alone in a paragraph whose text is its own address, which the site would
// show as an embed: the first fallback splits its text too.
function isSelfLink([link, ...rest]) {
  if (rest.length > 0 || link?.type !== 'link' || link.target !== null || link.rel !== null) return false;
  return link.children.length === 1 && link.children[0].type === 'text' && link.children[0].value === link.href;
}

function blockText(node, level, scope, second = false) {
  switch (node.type) {
    case 'paragraph': return inlineText(node.children, { ...inlineContext(level, scope), loneSelf: isSelfLink(node.children) });
    case 'heading': return headingText(node, level, scope);
    case 'list': return listText(node, level, scope, second);
    case 'quote': return quoteText(node, level, scope);
    case 'code': return codeText(node.value);
    case 'block-math': return `$$\n${node.value}\n$$`;
    case 'table': return tableText(node, level, scope);
    // A bare address GFM would end early reads back whole in angle brackets.
    case 'embed': return level >= 1 ? `<${node.address}>` : node.address;
    case 'image': return imageText(node, level, scope);
    case 'gallery': {
      const lines = node.images.map((image) => imageText(image, level, scope));
      if (node.caption) lines.push(inlineText(node.caption, inlineContext(level, scope)));
      return lines.join('\n');
    }
    case 'directive': return directiveText(node, level, scope);
    case 'definition': return `[^${node.n}]: ${indented(inlineText(node.children, inlineContext(level, scope)), '    ')}`;
    default: throw new Error(`the body check cannot write a block ${node.type}`);
  }
}

// The written body, with each block's first line.
function bodyText(blocks, levels, scope) {
  let previous = null;
  const parts = blocks.map(({ node }, index) => {
    const second = node.type === 'list' && previous?.type === 'list' && previous.ordered === node.ordered && !previous.second;
    previous = { type: node.type, ordered: node.ordered, second };
    return blockText(node, levels[index], scope, second);
  });
  const lines = [];
  let line = 1;
  for (const part of parts) {
    lines.push(line);
    line += part.split('\n').length + 1;
  }
  return { lines, text: parts.join('\n\n') };
}

// A top-level node of the written body as the model's block, for comparing.
function readWritten(nodes, text, scope) {
  const inner = { ...scope, source: text, written: true, problems: [], warnings: [], marks: null, anchors: new Map(), top: true, elements: undefined, path: '0' };
  const read = [];
  for (const node of nodes) {
    if (node.type === 'footnoteDefinition') {
      const [first, ...rest] = node.children;
      if (first?.type !== 'paragraph' || rest.length > 0) read.push({ type: 'unreadable' });
      else read.push({ type: 'definition', n: Number(node.identifier), children: textOf(first.children, inner.rules.elements.footnotes.inline, inner, 'footnotes', first) });
    } else for (const block of blockOf(node, inner)) read.push(block);
  }
  return inner.problems.length > 0 ? [{ type: 'unreadable' }] : read;
}

const MOST = 3;

// Which block of the written body a line is in, `lines` the line each block begins on.
function indexAt(line, lines) {
  let [low, high] = [0, lines.length - 1];
  while (low < high) {
    const middle = (low + high + 1) >> 1;
    if (lines[middle] <= line) low = middle;
    else high = middle - 1;
  }
  return low;
}

// The nodes of the written body's tree by the block each begins in.
function groupsOf(tree, lines) {
  const groups = lines.map(() => []);
  for (const node of tree.children ?? []) groups[indexAt(node.position.start.line, lines)]?.push(node);
  return groups;
}

// Whether every block of the written body is read by its own text alone, wherever it stands: the body
// holds no definition but the footnotes', each where it was written, by which the others are read.
function readApart(blocks, groups) {
  const holdsDefinition = (node) => node.type === 'definition' || node.type === 'footnoteDefinition' || (node.children ?? []).some(holdsDefinition);
  return blocks.every(({ node }, index) => {
    const [first, ...rest] = groups[index];
    if (node.type !== 'definition') return !groups[index].some(holdsDefinition);
    return first?.type === 'footnoteDefinition' && first.identifier === String(node.n) && ![...first.children, ...rest].some(holdsDefinition);
  });
}

// The model written, each block at the first level the reader reads back as the
// source. A block still read wrong at the last level is refused. The first block read
// wrong has its level raised, and so has each after it whose own text is why: one that
// begins as a block of its own, after the last has ended, where every block is read apart
// (readApart()). Any other may be read wrong for what one before it is taken for, and is
// read again once that is right. A body read more often than one may be is refused at the
// block it has come to.
export function writeBody(model, hands) {
  const scope = { ...hands, problems: [], warnings: [], references: new Map() };
  const { blocks } = model;
  for (const block of blocks) resolveBlock(block.node, scope, block.path);
  if (scope.problems.length > 0) return { body: null, problems: sorted(scope.problems), warnings: sorted(scope.warnings), embeds: [] };
  const expected = blocks.map(({ node }) => JSON.stringify([node]));
  const levels = blocks.map(() => 0);
  const failed = new Set();
  let again = 0;
  const raise = (index) => {
    if (levels[index] === MOST || again > MOST_READ_AGAIN) {
      failed.add(index);
      const { path, name, line } = blocks[index];
      scope.problems.push(entryAt(hands.rules, path, name, line, said('refusal.read-back', { element: labelOf(hands.rules, name) })));
      return;
    }
    // A level that writes the same bytes as the one below reads no better.
    const was = blockText(blocks[index].node, levels[index], scope);
    do levels[index] += 1;
    while (levels[index] < MOST && blockText(blocks[index].node, levels[index], scope) === was);
  };
  for (;;) {
    const { lines, text } = bodyText(blocks, levels, scope);
    let tree;
    try {
      tree = hands.reader.tree(text);
    } catch (error) {
      if (!(error instanceof BodyBeyondReading)) throw error;
      // A body within the limits may be past one as it is written.
      const { path, name, line } = blocks[indexAt(lineOf(error.block) ?? 1, lines)];
      return { body: null, problems: sorted([...scope.problems, entryAt(hands.rules, path, name, line, error.reason)]), warnings: sorted(scope.warnings), embeds: [] };
    }
    const groups = groupsOf(tree, lines);
    const wrong = blocks.flatMap((_, index) => (!failed.has(index) && JSON.stringify(readWritten(groups[index], text, scope)) !== expected[index] ? [index] : []));
    if (wrong.length === 0 || (again > MOST_READ_AGAIN && failed.size > 0)) {
      const body = failed.size > 0 ? null : text;
      return { body, problems: sorted(scope.problems), warnings: sorted(scope.warnings), embeds: embedsOf(blocks, hands) };
    }
    const apart = wrong.length > 1 && readApart(blocks, groups);
    let ended = 0;
    let from = 0;
    for (const index of wrong) {
      for (; from < index; from += 1) ended = Math.max(ended, groups[from].at(-1)?.position.end.line ?? 0);
      if (index === wrong[0] || (apart && ended < lines[index] && groups[index][0]?.position.start.line === lines[index])) raise(index);
    }
    again += text.length;
  }
}

function embedsOf(blocks, hands) {
  const found = new Set();
  for (const { node } of blocks) if (node.type === 'embed') found.add(hands.embedOf(node.address, hands.rules).service);
  return [...found];
}

// The check whole: { body, problems, warnings, embeds }, `body` null where a problem
// refuses it.
export function checkBody(source, hands) {
  const model = readBody(source, hands);
  if (model.problems.length > 0) return { body: null, problems: model.problems, warnings: model.warnings, embeds: [] };
  const written = writeBody(model, hands);
  return { ...written, warnings: [...model.warnings, ...written.warnings] };
}
