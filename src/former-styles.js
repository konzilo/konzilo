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
// Every way a comment is written in the files read, and before them what may hold the sign of one: a
// string, and an address with its `//`.
const COMMENT = String.raw`/\*[\s\S]*?\*/`;
const STRING = String.raw`"(?:\\.|[^"\\\n])*"|(?<!\w)'(?:\\.|[^'\\\n])*'`;
const COMMENTS = { css: new RegExp(`${STRING}|(${COMMENT})`, 'g'), code: new RegExp(`${STRING}|(${COMMENT}|<!--[\\s\\S]*?-->|(?<!:)//[^\\n]*)`, 'g') };

const NAME = String.raw`(?:konzilo|kn)-[\w-]*`;
// A class as a selector names it, in a stylesheet or a script, and a custom property wherever it stands.
const SELECTED = new RegExp(String.raw`\.(${NAME})`, 'g');
const PROPERTY = new RegExp(String.raw`(?<![\w-])(--${NAME})`, 'g');
// Where a template or a script writes classes: an attribute or a property, up to its value, and a call
// of an element's list of them.
const CLASSES = /(?<![\w-])class(?:Name|:list)?\s*[~|^$*]?=\s*(?=["'`{[])|\bclassList\.\w+(?=\()/g;
const LISTED = new RegExp(`(?<![\\w-])${NAME}`, 'g');
const CLOSES = { '{': '}', '(': ')', '[': ']' };

// The value that begins at `from` in `text`, a string or what stands between brackets, to its end.
function valueAt(text, from) {
  const opens = text[from];
  const closes = CLOSES[opens];
  if (!closes) return text.slice(from, text.indexOf(opens, from + 1) + 1 || from);
  let depth = 0;
  for (let at = from; at < text.length; at += 1) {
    if (text[at] === opens) depth += 1;
    if (text[at] === closes && (depth -= 1) === 0) return text.slice(from, at + 1);
  }
  return '';
}

// The names in `text`, a stylesheet's where `css`, each { name, at }, `at` where in the text it stands.
function namesIn(text, css) {
  const read = text.replace(COMMENTS[css ? 'css' : 'code'], (all, comment) => (comment ? comment.replace(/[^\n]/g, ' ') : all));
  const found = [...read.matchAll(SELECTED), ...read.matchAll(PROPERTY)].map((match) => ({ name: match[1], at: match.index }));
  if (!css) {
    for (const { 0: said, index } of read.matchAll(CLASSES)) {
      const from = index + said.length;
      for (const { 0: name, index: at } of valueAt(read, from).matchAll(LISTED)) found.push({ name, at: from + at });
    }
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
  for (const { name, at } of namesIn(text, STYLESHEET.test(file))) {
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
