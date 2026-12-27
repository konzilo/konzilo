// The classes and the custom properties of Konzilo's by their former names in a site's own stylesheets
// and templates (ADR 0100). Each of Konzilo's begins with `kz-`, and a rule by the name it had before
// reaches nothing Konzilo draws, which no build says: the page is made, and looks otherwise. So the site
// is told of each, by its file and line, with the name to write in its place. It is a warning, never a
// refusal, since the site's pages are whole without it. Only the names Konzilo had are told of
// (former-style-names.js), so that a name of the site's own, however it begins, is left alone.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { codeIn } from './former-name.js';
import { FORMER_STYLE_NAMES } from './former-style-names.js';

const STYLESHEET = /\.s?css$/;
const TEMPLATE = /\.(?:astro|vue|svelte|mdx)$/;
// Every way a comment is written in the files read, and before them what may hold the sign of one: a
// string, and an address with its `//`. In a template's own text two slashes are text, but where its line
// begins with them or what stands before them is still to be ended, as in the code between its braces.
const COMMENT = String.raw`/\*[\s\S]*?\*/`;
const STRING = String.raw`"(?:\\.|[^"\\\n])*"|(?<!\w)'(?:\\.|[^'\\\n])*'`;
const COMMENTS = {
  css: new RegExp(`${STRING}|(${COMMENT})`, 'g'),
  code: new RegExp(String.raw`${STRING}|\x60(?:\\.|[^\x60\\\n])*\x60|(${COMMENT}|<!--[\s\S]*?-->|(?<!:)//[^\n]*)`, 'g'),
  text: new RegExp(String.raw`${STRING}|(${COMMENT}|(?<=^[ \t]*|(?:[{(,;&|?]|=>)[ \t]+)//[^\n]*)`, 'gm'),
};
// The parts of a template that are not its text: the code it begins with, a comment, and a script and a
// style, each by its element's name.
const PARTS = /^\s*---[^]*?\n---|<!--[^]*?-->|<(?<element>script|style)\b[^>]*>[^]*?<\/\k<element>\s*>/gi;

const NAME = String.raw`(?:konzilo|kn)-[\w-]*`;
// A class as a selector names it, in a stylesheet or a script, and a custom property wherever it stands.
const SELECTED = new RegExp(String.raw`\.(${NAME})`, 'g');
const PROPERTY = new RegExp(String.raw`(?<![\w-])(--${NAME})`, 'g');
// Where a template or a script writes classes: an attribute or a property, up to its value, and a call
// of what lists classes or sets them, an element's own or a package's; and a selector of the attribute.
const CLASSES = /(?<![\w-])class(?:Name|:list)?\s*[~|^$*]?=\s*(?=["'`{[]|(?:konzilo|kn)-)|\b(?:classList\.\w+|getElementsByClassName|clsx|class[nN]ames|cx|cn|cva|twMerge|twJoin)(?=\()|\bsetAttribute\(\s*["']class["']\s*,\s*(?=["'`])/g;
const LISTED = new RegExp(`(?<![\\w-])${NAME}`, 'g');
const CLOSES = { '{': '}', '(': ')', '[': ']' };

// The value that begins at `from` in `text`, a string, what stands between brackets or a word, to its end.
function valueAt(text, from) {
  const opens = text[from];
  if (/\w/.test(opens)) return /^[\w-]*/.exec(text.slice(from, from + 200))[0];
  const closes = CLOSES[opens];
  if (!closes) return text.slice(from, text.indexOf(opens, from + 1) + 1 || from);
  let depth = 0;
  for (let at = from; at < text.length; at += 1) {
    if (text[at] === opens) depth += 1;
    if (text[at] === closes && (depth -= 1) === 0) return text.slice(from, at + 1);
  }
  return '';
}

const blank = (text) => text.replace(/[^\n]/g, ' ');
const withoutComments = (text, kind) => text.replace(COMMENTS[kind], (all, comment) => (comment ? blank(comment) : all));

// What the file at `path` holds, `text`, with a space for each character of its comments.
function readPast(path, text) {
  if (!TEMPLATE.test(path)) return withoutComments(text, STYLESHEET.test(path) ? 'css' : 'code');
  let read = '';
  let done = 0;
  for (const { 0: part, index, groups } of text.matchAll(PARTS)) {
    read += withoutComments(text.slice(done, index), 'text');
    read += part.startsWith('<!--') ? blank(part) : withoutComments(part, groups.element?.toLowerCase() === 'style' ? 'css' : 'code');
    done = index + part.length;
  }
  return read + withoutComments(text.slice(done), 'text');
}

// The names in `text`, what the file at `path` holds, each { name, at }, `at` where in the text it stands.
function namesIn(path, text) {
  const read = readPast(path, text);
  const found = [...read.matchAll(SELECTED), ...read.matchAll(PROPERTY)].map((match) => ({ name: match[1], at: match.index }));
  for (const { 0: said, index } of read.matchAll(CLASSES)) {
    const from = index + said.length;
    for (const { 0: name, index: at } of valueAt(read, from).matchAll(LISTED)) found.push({ name, at: from + at });
  }
  return found.filter(({ name }) => FORMER_STYLE_NAMES.has(name)).sort((a, b) => a.at - b.at);
}

// How many of the lines a name stands on are told, the first among them.
const MOST_LINES = 10;

const listed = (lines) => (lines.length === 1 ? `line ${lines[0]}` : `lines ${lines.slice(0, -1).join(', ')} and ${lines.at(-1)}`);

// Where else a name stands than on the first line told, `more` the lines after it.
function elsewhere(more) {
  if (more.length === 0) return '';
  const told = more.slice(0, MOST_LINES - 1);
  return more.length === told.length ? `, here and on ${listed(more)}` : `, here, on ${listed(told)}, and on ${more.length - told.length} more`;
}

// Each former name in the files of the site in `folder`, once for each file, in their order: { file,
// lines, former, now }, `lines` those it stands on, `now` the name to write in its place, or null where
// nothing of Konzilo's has it any longer.
export const formerStyleNames = (folder) => codeIn(folder).flatMap((file) => {
  const text = readFileSync(join(folder, file), 'utf8');
  const lines = new Map();
  // The line counted to, and where the next one begins, since the names come in the text's order.
  let line = 1;
  let next = text.indexOf('\n') + 1;
  for (const { name, at } of namesIn(file, text)) {
    for (; next > 0 && next <= at; line += 1) next = text.indexOf('\n', next) + 1;
    if (!lines.has(name)) lines.set(name, new Set());
    lines.get(name).add(line);
  }
  return [...lines].map(([former, on]) => ({ file, lines: [...on], former, now: FORMER_STYLE_NAMES.get(former) }));
});

// What the site in `folder` is told of the former names in its own files, as lines: one for each name in
// each file, by MOST_LINES of its lines at the most, as GNU writes a warning of a file's line, and a last one that says what they come to; none
// where the files hold none.
export function formerStyles(folder) {
  const told = formerStyleNames(folder).map(({ file, lines: [first, ...more], former, now }) => `${file}:${first}: warning: the ${former.startsWith('--') ? 'custom property' : 'class'} ${former} ${now === null ? 'names nothing of Konzilo\'s now' : `is ${now} now`}${elsewhere(more)}`);
  if (told.length === 0) return [];
  return [...told, 'A warning, which stops nothing: Konzilo\'s CSS classes and custom properties begin with kz-, so what the lines above name no longer reaches what Konzilo draws. docs/site-design.md in Konzilo\'s repository lists the names it has.'];
}
