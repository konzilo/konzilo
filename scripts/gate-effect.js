// What of a change has effect on what runs (ADR 0103): a file whose two versions parse to the same
// program, or to the same settings, differs in its comments and its layout alone, which nothing that
// runs can tell, and so counts as unchanged. It is told by a parser, never by a pattern, since a `//`
// within a string, a template or a regular expression is no comment, and a file that does not parse
// counts as changed.
//
//   JavaScript    its program, by vite's parser, which gives its comments apart from it, and every
//                 sign outside its comments but the space between them, since the parser drops a
//                 parenthesis that decides a function's name; and a first line `#!` as it is written
//   JSON, YAML    its data, in their order; YAML read as both its versions, 1.1 and 1.2, since
//                 Compose's own reader takes some of each, with its tags, its numbers as written, and
//                 whether a value is in quotation marks, without which Compose may take it for a number
//   any other     its text: a comment in a page, a style, a Dockerfile or a shell's script may reach
//                 the page or steer the build, and prose has effect on whoever reads it, which a
//                 run's reach tells (scripts/gate-reach.js)
//
// A comment that a tool acts on is code. A comment that moves the lines below it changes the line
// numbers of a stack trace, which is no effect in this sense.

import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { namedIn } from '../compose/service/files.js';

const PROGRAM = /\.m?js$/;
const DOCUMENTS = /\.ya?ml$/;
const DATA = /\.json$/;

// Whether a file is told by what it means, by its `path`, and not by its text alone.
export const readsByMeaning = (path) => [PROGRAM, DOCUMENTS, DATA].some((kind) => kind.test(path));

// The parsers the packages installed in `folder` hold: `program(path, text)` gives a program and its
// comments, `documents(text, version)` the documents of a YAML text. Each throws where its package is
// not installed or the text does not parse. A package is loaded once it is first asked for, so that
// what never asks needs none.
export function parsersAt(folder) {
  const require = createRequire(join(folder, 'package.json'));
  return {
    program(path, text) {
      const { program, comments, errors } = require('vite').parseSync(path, text, { lang: 'js', sourceType: 'module', showSemanticErrors: true });
      if (errors.length > 0) throw new Error(errors[0].message);
      return { program, comments };
    },
    documents(text, version) {
      const documents = require('yaml').parseAllDocuments(text, { version, merge: true });
      for (const { errors } of documents) if (errors.length > 0) throw errors[0];
      return [...documents];
    },
  };
}

const HERE = parsersAt(fileURLToPath(new URL('../', import.meta.url)));

// The comments a tool acts on: one a bundler keeps in what it writes, as a license, one that opens a
// line of its own with a mark for a tool, `@` or `#`, and one that holds a tool's word anywhere. A
// comment of prose that opens a line so counts too, which runs more, never less.
const TOOLS = /^!|^[\s*/]*[@#][\w]|__(?:PURE|NO_SIDE_EFFECTS|INLINE|NOINLINE|KEY)__|@(?:vite-ignore|license|preserve|cc_on|jsx\w*|ts-\w+)|source(?:Mapping)?URL|(?:webpack|turbopack|rspack)[A-Z]\w*/m;

const written = (value) => JSON.stringify(value, (key, one) => (typeof one === 'bigint' ? `${one}n` : one));

// A program as its parser gives it, without the positions, and each comment a tool acts on with
// where in the program it stands: how many of the program's parts begin and end before it.
function programOf({ program, comments }) {
  const starts = [];
  const ends = [];
  const bare = (node) => {
    if (Array.isArray(node)) return node.map(bare);
    if (node === null || typeof node !== 'object' || node instanceof RegExp) return node instanceof RegExp ? String(node) : node;
    if (typeof node.type === 'string' && typeof node.start === 'number') {
      starts.push(node.start);
      ends.push(node.end);
    }
    return Object.fromEntries(Object.entries(node).filter(([key]) => key !== 'start' && key !== 'end').map(([key, one]) => [key, bare(one)]));
  };
  const code = written(bare(program));
  const before = (places, at) => places.filter((place) => place <= at).length;
  // The first line's `#!` is the program's own part, and no comment.
  const tools = comments.filter(({ start }) => !(start === 0 && program.hashbang)).filter(({ value }) => TOOLS.test(value))
    .map(({ type, value, start, end }) => [type, value, before(ends, start), before(starts, end)]);
  return { code, tools: written(tools) };
}

// A text without its comments, blank lines and spaces at a line's end: what is left where comments
// alone changed.
function uncommented(text, comments) {
  let left = '';
  let at = 0;
  for (const { start, end } of comments) {
    left += text.slice(at, start);
    at = end;
  }
  return (left + text.slice(at)).split('\n').map((line) => line.trimEnd()).filter(Boolean).join('\n');
}

// A text's first line as it is written, where it says what runs the file: a system takes all of it, a
// carriage return among it.
const runner = (text) => (text.startsWith('#!') ? text.split('\n', 1)[0] : null);

// A site's own files, as the template gives them, which a developer and a test read and change by
// their text.
const SITES_OWN = /^site-template\/files\//;

function programEffect(path, before, after, parsers) {
  const one = parsers.program(path, before);
  const other = parsers.program(path, after);
  const was = programOf(one);
  const is = programOf(other);
  const signs = (text, { comments }) => uncommented(text, comments).replace(/\s+/g, '');
  if (was.code !== is.code || signs(before, one) !== signs(after, other)) return 'its code changed';
  if (runner(before) !== runner(after)) return 'its first line, which says what runs it, changed';
  if (was.tools !== is.tools) return 'a comment that a tool acts on changed';
  if (written(namedIn(before)) !== written(namedIn(after))) return "a comment changed the modules a pattern reads of it, as the service's image does";
  if (SITES_OWN.test(path) && uncommented(before, one.comments) !== uncommented(after, other.comments)) return "its layout changed, in a site's own file, which is read by its text";
  return null;
}

// The data of a JSON text, each number as it is written.
const dataOf = (text) => written(JSON.parse(text, (key, value, context) => (typeof value === 'number' ? ['number', context?.source ?? value] : typeof value === 'string' ? ['text', value] : value)));

// The data of a YAML text, read as `version`, with each part's tag and anchor, each value but a text
// as it is written, and whether each value stands as it is or in marks that make it a text.
function settingsOf(text, version, parsers) {
  const plain = (node) => {
    if (node === null || typeof node !== 'object') return node ?? null;
    const about = [node.tag ?? null, node.anchor ?? null];
    if (Array.isArray(node.items)) return [...about, node.items.map((item) => (item && 'key' in item && !('items' in item) ? [plain(item.key), plain(item.value)] : plain(item)))];
    if ('value' in node) return [...about, node.type === 'PLAIN', typeof node.value, typeof node.value === 'string' ? node.value : [String(node.value), node.source ?? null]];
    return ['alias', node.source];
  };
  return written(parsers.documents(text, version).map((document) => [document.directives?.yaml ?? null, document.directives?.tags ?? null, plain(document.contents)]));
}

const settingsEffect = (before, after, parsers) => (['1.1', '1.2'].every((version) => settingsOf(before, version, parsers) === settingsOf(after, version, parsers)) ? null : 'its data changed');

// Whether the difference between a file's two versions, the texts `before` and `after`, each null
// where the file is not there, has effect on what runs, and why, or why not: { effect, why }. `path`,
// from the core's root, says what kind of file it is, and `parsers` are those of the packages
// installed beside this file, unless others are given.
export function effectOf(path, before, after, { parsers = HERE } = {}) {
  if (before === after) return { effect: false, why: 'nothing in it changed' };
  if (before === null || before === undefined) return { effect: true, why: 'it was added' };
  if (after === null || after === undefined) return { effect: true, why: 'it was removed' };
  let why = 'its text changed';
  let same = 'only comments or layout changed';
  try {
    if (PROGRAM.test(path)) why = programEffect(path, before, after, parsers);
    else if (DOCUMENTS.test(path)) why = settingsEffect(before, after, parsers);
    else if (DATA.test(path)) {
      why = dataOf(before) === dataOf(after) ? null : 'its data changed';
      same = 'only its layout changed';
    }
  } catch (error) {
    why = `it could not be parsed: ${String(error?.message ?? error).split('\n')[0]}`;
  }
  return why === null ? { effect: false, why: same } : { effect: true, why };
}
