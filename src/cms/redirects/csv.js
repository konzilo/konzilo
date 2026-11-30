// The site's redirect rules as CSV, on the *Redirects* page (ADR 0036). A file is read and checked
// in the browser, which holds the source's rules and the posts and terms they may lead to: its
// columns `from`, `to` and `status`, named on the first line in any order, `status` 301 where it
// is left out; UTF-8 with or without a byte-order mark; commas or semicolons, whichever the first
// line uses; at most 50,000 rows. Before anything changes, the page shows what each row would
// do: added, unchanged, replacing a rule or refused, with the reason, by the intake's own checks,
// and a row whose source has another rule is refused unless the Admin ticks *Replace*. A target
// that is a published post's current address is kept as that post, as a typed path is, and a term
// page's as that term. It holds no React.

import { isSource, keyOf, REDIRECT_STATUSES } from '../../format/redirects.js';
import { readRules } from '../../intake/rules-file.js';
import { holdersOf, isFilePattern, siteKey, sourceOf, statusOf } from './rules.js';

// The most rows a file may hold, its first line not counted.
export const MOST_ROWS = 50_000;

const COLUMNS = ['from', 'to', 'status'];
const BYTE_ORDER_MARK = '﻿';

// How a cell begins where a spreadsheet would take it as a formula, which an export writes after
// an apostrophe.
const FORMULA = /^[=+\-@\t\r]/;

// A cell as the file holds it, trimmed, and without the one apostrophe an export writes before
// what would begin a formula.
const valueOf = (cell = '') => {
  const value = cell.trim();
  return value.startsWith("'") && FORMULA.test(value.slice(1)) ? value.slice(1) : value;
};

const refused = (name, values = {}) => ({ refusal: { name, values } });

// The separator the first line uses: the first comma or semicolon outside quotes, a comma where
// it has neither.
function separatorOf(text) {
  let quoted = false;
  for (const character of text) {
    if (character === '"') quoted = !quoted;
    else if (!quoted && (character === ',' || character === ';')) return character;
    else if (!quoted && (character === '\n' || character === '\r')) break;
  }
  return ',';
}

// The records of CSV text by `separator`, each a list of cells: a cell in quotes may hold the
// separator, a line break and a quote doubled; a record ends at CRLF, LF or CR. Null where a quote
// is never closed.
function recordsOf(text, separator) {
  const records = [];
  let record = [];
  let cell = '';
  let quoted = false;
  let at = 0;
  const end = () => {
    record.push(cell);
    records.push(record);
    record = [];
    cell = '';
  };
  while (at < text.length) {
    const character = text[at];
    if (quoted) {
      if (character === '"' && text[at + 1] === '"') {
        cell += '"';
        at += 2;
        continue;
      }
      if (character === '"') quoted = false;
      else cell += character;
      at += 1;
      continue;
    }
    if (character === '"' && cell === '') quoted = true;
    else if (character === separator) {
      record.push(cell);
      cell = '';
    } else if (character === '\r' || character === '\n') {
      end();
      if (character === '\r' && text[at + 1] === '\n') at += 1;
    } else cell += character;
    at += 1;
  }
  if (quoted) return null;
  if (cell !== '' || record.length > 0) end();
  return records;
}

const blank = (record) => record.every((cell) => cell.trim() === '');

/**
 * A CSV file of redirect rules, as bytes: { rows }, each { row, from, to, status }, `row` its
 * number in the file, the first line 1, and each cell as the file holds it, trimmed, without the
 * apostrophe an export writes before what would begin a formula, empty where left out; or { refusal }, by its name and values, for a file that cannot be read as such. A row
 * with a cell past the named columns carries { extra: true }. Blank lines are left out.
 */
export function readCsv(given) {
  let text;
  try {
    text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(given);
  } catch {
    return refused('redirects.csvEncoding');
  }
  if (text.startsWith(BYTE_ORDER_MARK)) text = text.slice(1);
  const records = recordsOf(text, separatorOf(text));
  if (records === null) return refused('redirects.csvQuote');
  const firstAt = records.findIndex((record) => !blank(record));
  if (firstAt === -1) return refused('redirects.csvEmpty');
  const names = records[firstAt].map((name) => name.trim().toLowerCase());
  for (const [index, name] of names.entries()) {
    if (!COLUMNS.includes(name)) return refused('redirects.csvColumn', { column: records[firstAt][index].trim() });
    if (names.indexOf(name) !== index) return refused('redirects.csvColumnTwice', { column: name });
  }
  if (!names.includes('from')) return refused('redirects.csvNoFrom');
  const rows = [];
  for (let index = firstAt + 1; index < records.length; index += 1) {
    const record = records[index];
    if (blank(record)) continue;
    if (rows.length === MOST_ROWS) return refused('redirects.csvTooMany', { most: MOST_ROWS });
    const cells = Object.fromEntries(COLUMNS.map((column) => [column, valueOf(record[names.indexOf(column)])]));
    const extra = record.slice(names.length).some((cell) => cell.trim() !== '');
    rows.push({ row: index + 1, ...cells, ...(extra ? { extra: true } : {}) });
  }
  return { rows };
}

// What a row's or a rule's source is told by: a pattern by its text, an exact source by the
// address it answers, so that `/a` and `/a/` are one; null for one that is neither.
const sourceKey = (source) => (typeof source !== 'string' ? null : source.startsWith('^') ? source : isSource(source) ? keyOf(source) : null);

// What the import looks a target up by: the posts and terms by ID, and the published posts' and the
// terms' pages by the address they are at.
function lookupsOf({ posts, terms }) {
  return {
    posts: new Map(posts.map((post) => [post.id, post])),
    terms: new Map(terms.map((term) => [term.id, term])),
    pages: new Map([
      ...terms.filter((term) => term.address).map((term) => [keyOf(term.address), { term: term.id }]),
      ...posts.filter((post) => post.published && post.address).map((post) => [keyOf(post.address), { post: post.id }]),
    ]),
  };
}

// The rule a row makes, as the site's redirects.json would hold it: a pattern where its source
// begins with `^`; for an exact redirect, a target that is a published post's current address or
// a term's page, without a query or a fragment, or the ID of either, kept as that post or term.
function ruleOfRow({ from, to, status }, lookups) {
  const answer = status === '' ? 301 : /^\d+$/.test(status) ? Number(status) : status;
  const target = to === '' ? {} : { to };
  if (from.startsWith('^')) return { pattern: from, ...target, status: answer };
  if (!REDIRECT_STATUSES.includes(answer)) return { from, ...target, status: answer };
  const page = to.startsWith('/') && !/[?#]/.test(to) ? lookups.pages.get(siteKey(to)) : undefined;
  if (page) return { from, ...page, status: answer };
  if (lookups.posts.has(to)) return { from, post: to, status: answer };
  if (lookups.terms.has(to)) return { from, term: to, status: answer };
  return { from, ...target, status: answer };
}

// A rule of the file as a row writes it: its source, its target, a post or a term by its current
// address, else by its ID, and its answer.
function cellsOf(rule, lookups) {
  const status = statusOf(rule);
  const one = rule?.post ? lookups.posts.get(String(rule.post)) : rule?.term ? lookups.terms.get(String(rule.term)) : undefined;
  const shown = one && (one.published ?? true) && one.address ? one.address : null;
  let to = '';
  if (REDIRECT_STATUSES.includes(status) && (rule?.post || rule?.term)) to = shown ?? String(rule.post ?? rule.term);
  else if (typeof rule?.to === 'string') to = rule.to;
  return { from: String(sourceOf(rule) ?? ''), to, status: String(status) };
}

const said = (problem) => JSON.stringify(problem.reason);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// The rules with the rows' rules in them: each replacing one in its place, an exact rule added
// after the last exact rule, a pattern last; and for each place, the row whose rule it holds.
function rulesWith(rules, changing) {
  const replaced = new Map(changing.filter((one) => one.verdict === 'replaces').map((one) => [one.at, one]));
  const placed = rules.map((rule, index) => ({ rule: replaced.get(index)?.rule ?? rule, row: replaced.get(index) ?? null }));
  const added = changing.filter((one) => one.verdict === 'added').map((one) => ({ rule: one.rule, row: one }));
  let last = -1;
  placed.forEach(({ rule }, index) => {
    if (!isFilePattern(rule)) last = index;
  });
  const all = [...placed.slice(0, last + 1), ...added.filter(({ rule }) => !isFilePattern(rule)), ...placed.slice(last + 1), ...added.filter(({ rule }) => isFilePattern(rule))];
  return { rules: all.map(({ rule }) => rule), rows: all.map(({ row }) => row) };
}

/**
 * What an import would do. `rows`: as readCsv() gives them. `rules`: the site's rules as the
 * source's redirects.json holds them. `posts`, `terms`: as the service lists them. `replace`:
 * whether a row may replace the rule that has its source. Gives { rows, rules, refusal }: each row
 * { row, from, to, status, verdict, reason, rule }, `verdict` 'added', 'unchanged', 'replaces' or
 * 'refused', `reason` a refused row's, by its name and values; `rules` the rules as the import
 * leaves them, or null where it changes nothing; and `refusal`, null, or why nothing may be
 * imported where the rows together would give the file a problem no row can be blamed for.
 */
export function importOf(rows, { rules, posts, terms }, { replace }) {
  const lookups = lookupsOf({ posts, terms });
  const holders = holdersOf({ posts, terms });
  const existing = new Map();
  rules.forEach((rule, index) => {
    const key = sourceKey(sourceOf(rule));
    if (key !== null && !existing.has(key)) existing.set(key, index);
  });
  const seen = new Map();
  const planned = rows.map((given) => {
    const told = (verdict, { reason = null, rule = null, at = -1 } = {}) => ({ row: given.row, from: given.from, to: given.to, status: given.status, verdict, reason, rule, at });
    if (given.extra) return told('refused', { reason: { name: 'redirects.csvExtra', values: {} } });
    const rule = ruleOfRow(given, lookups);
    const [problem] = readRules({ rules: [rule] }).problems;
    if (problem) return told('refused', { reason: problem.reason });
    const key = sourceKey(given.from);
    if (seen.has(key)) return told('refused', { reason: { name: 'redirects.csvTwice', values: { source: given.from, row: seen.get(key) } } });
    seen.set(key, given.row);
    const at = existing.get(key) ?? -1;
    if (at !== -1 && same(ruleOfRow(cellsOf(rules[at], lookups), lookups), rule)) return told('unchanged', { rule });
    const holder = rule.pattern === undefined ? holders.get(key) : undefined;
    if (holder !== undefined) return told('refused', { reason: { name: 'refusal.other-held', values: { address: given.from, holder } } });
    if (at === -1) return told('added', { rule });
    if (!replace) return told('refused', { reason: { name: 'redirects.csvTaken', values: { source: given.from } } });
    return told('replaces', { rule, at });
  });

  // The rows together, checked as the intake checks the file: a problem the file did not have is
  // the row's whose rule it lies in, which is refused, and the rest are checked again.
  const before = new Set(readRules({ rules }).problems.map(said));
  for (;;) {
    const changing = planned.filter((one) => one.verdict === 'added' || one.verdict === 'replaces');
    if (changing.length === 0) return { rows: planned, rules: null, refusal: null };
    const next = rulesWith(rules, changing);
    const fresh = readRules({ rules: next.rules }).problems.filter((problem) => !before.has(said(problem)));
    if (fresh.length === 0) return { rows: planned, rules: next.rules, refusal: null };
    const blamed = fresh.filter(({ entry }) => entry && next.rows[Number(entry) - 1]);
    if (blamed.length === 0) return { rows: planned, rules: null, refusal: fresh[0].reason };
    for (const { entry, reason } of blamed) {
      const one = next.rows[Number(entry) - 1];
      if (one.verdict !== 'refused') Object.assign(one, { verdict: 'refused', reason, at: -1 });
    }
  }
}

// The separators an export may be written by, by the names the page gives them.
const SEPARATORS = { comma: ',', semicolon: ';' };

// A cell as an export writes it: in quotes, its own doubled, where it holds either separator, a
// quote or a line break, so that a spreadsheet reading it by the other separator keeps it whole
// too; and after an apostrophe where it begins as a formula would, which an import takes off
// again, so that a post's ID that begins with a hyphen comes back as it was.
const cellOf = (value) => {
  const written = FORMULA.test(value) ? `'${value}` : value;
  return /[,;"\r\n]/.test(written) ? `"${written.replaceAll('"', '""')}"` : written;
};

/**
 * The site's rules as CSV, which imports back unchanged: UTF-8 text with a byte-order mark, which
 * a spreadsheet then reads as UTF-8, the columns `from`, `to` and `status`, a row for each rule of
 * the file in its order, a post's or a term's target as its current address, else by its ID, and
 * each row ended by CRLF. `rules`: as the source's redirects.json holds them. `posts`, `terms`: as
 * the service lists them. `separator`: 'comma' or 'semicolon'.
 */
export function csvOf(rules, { posts, terms }, separator) {
  const by = SEPARATORS[separator] ?? ',';
  const lookups = lookupsOf({ posts, terms });
  const line = (cells) => `${cells.map(cellOf).join(by)}\r\n`;
  return `${BYTE_ORDER_MARK}${line(COLUMNS)}${rules.map((rule) => {
    const { from, to, status } = cellsOf(rule, lookups);
    return line([from, to, status]);
  }).join('')}`;
}
