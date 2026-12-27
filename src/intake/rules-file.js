// The redirect rules an Admin keeps, read: one that leads to a post is the post's and
// goes into its file, and the rest are the site's. An exact rule's target is a post or a
// term by ID, a path on the site or an `https://` address. A file the site cannot publish
// is refused whole, and its last file stays.

import { isObject } from '../checks.js';
import { adminPathAt } from '../format/admin-path.js';
import { momentOf } from '../format/moment.js';
import { PATTERN_LENGTH, PATTERNS } from '../format/patterns.js';
import { MOST_FAULTS } from '../format/reading-limits.js';
import { isSource, keyOf, onSite, patternProblem, REDIRECT_STATUSES, reservedBy, STATUSES, targetProblem } from '../format/redirects.js';
import { quoted } from '../refusals.js';
import { say, undeclaredIn } from './words.js';

const MOST_PARAMETERS = 10;

// The rules of a source file: { exact, patterns, released, problems, warnings }, each exact rule
// { from, to, post, term, status }, each pattern { pattern, to, status }, and each entry of
// `released` { post, address, removed }, an automatic old address an Admin removed, `removed` left
// out where the file has none (ADR 0036). A problem of a rule names it as its `entry`, and one of
// `released` names that list as its `setting` too. `adminPaths`: the addresses of the site's admin
// path, as adminPaths() of format/admin-path.js gives them, at which no rule may answer (ADR 0093).
export function readRules(given, { adminPaths = [] } = {}) {
  const problems = [];
  const warnings = [];
  const exact = [];
  const patterns = [];
  const released = readReleased(isObject(given) ? given.released : undefined, problems);
  const list = isObject(given) ? given.rules : given;
  if (list !== undefined && list !== null && !Array.isArray(list)) {
    problems.push({ reason: say('refusal.rule-shape') });
    return { exact, patterns, released, problems, warnings };
  }
  const seen = new Set();
  for (const [index, rule] of (list ?? []).entries()) {
    if (problems.length >= MOST_FAULTS) break;
    const reason = readRule(rule, { exact, patterns, seen, adminPaths });
    if (reason) problems.push({ entry: String(index + 1), reason });
  }
  if (problems.length === 0) loopsAndChains(exact, problems, warnings);
  return { exact, patterns, released, problems, warnings };
}

// The problems of `after` that `before` does not have, as the editor tells a change's problems
// from those the file had: by its reason alone, so that a rule the change moves keeps the problem
// it had. Each list is as readRules() gives it.
export function problemsGained(before, after) {
  const said = (problem) => JSON.stringify(problem.reason);
  const had = new Set(before.map(said));
  return after.filter((problem) => !had.has(said(problem)));
}

// The list of the automatic old addresses an Admin removed, each { post, address, removed }: the
// post's ID, or its key on a site in several languages, an address on the site as a browser sends
// it, each once, and the moment in UTC the Admin removed it, which tells a removal from an earlier
// one of the same address and which an entry an earlier release wrote lacks. What is not so is a
// problem, as a rule's is.
const RELEASED = 'released';
const isRemoved = (value) => typeof value === 'string' && momentOf(value) === value;

function readReleased(list, problems) {
  if (list === undefined) return [];
  if (!Array.isArray(list)) {
    problems.push({ setting: RELEASED, reason: say('refusal.released-shape') });
    return [];
  }
  const released = [];
  const seen = new Set();
  for (const [index, one] of list.entries()) {
    if (problems.length >= MOST_FAULTS) break;
    const entry = String(index + 1);
    const post = isObject(one) && (typeof one.post === 'string' || Number.isInteger(one.post)) ? String(one.post) : '';
    if (!isObject(one) || !/^[^\s/]+(?:\/[^\s/]+)?$/.test(post) || !isSource(one.address) || (one.removed !== undefined && !isRemoved(one.removed)) || Object.keys(one).some((key) => key !== 'post' && key !== 'address' && key !== 'removed')) {
      problems.push({ setting: RELEASED, entry, reason: say('refusal.released-entry') });
      continue;
    }
    const key = `${post} ${keyOf(one.address)}`;
    if (seen.has(key)) {
      problems.push({ setting: RELEASED, entry, reason: say('refusal.released-twice', { address: one.address }) });
      continue;
    }
    seen.add(key);
    released.push({ post, address: one.address, ...(one.removed === undefined ? {} : { removed: one.removed }) });
  }
  return released;
}

// One rule into `exact` or `patterns`, or why the site cannot publish it.
function readRule(rule, { exact, patterns, seen, adminPaths }) {
  if (!isObject(rule)) return say('refusal.rule-shape');
  const status = /^\d+$/.test(String(rule.status)) ? Number(rule.status) : rule.status ?? 301;
  const pattern = rule.pattern ?? (typeof rule.from === 'string' && rule.from.startsWith('^') ? rule.from : undefined);
  if (pattern !== undefined) {
    if (rule.post || rule.term) return say('refusal.rule-pattern-post', { pattern });
    const problem = typeof pattern !== 'string' || pattern.length > PATTERN_LENGTH ? say('refusal.rule-pattern-long', { most: PATTERN_LENGTH }) : patternProblem({ from: pattern, to: rule.to, status });
    if (problem) return problem;
    if (seen.has(pattern)) return say('refusal.rule-twice', { source: pattern });
    seen.add(pattern);
    if (patterns.length >= PATTERNS) return say('refusal.rule-patterns', { most: PATTERNS });
    patterns.push({ pattern, ...(rule.to === undefined ? {} : { to: rule.to }), status });
    return null;
  }
  const { from } = rule;
  if (!isSource(from)) return say('refusal.rule-source', { source: String(from) });
  if (reservedBy(from) !== null) return say('refusal.rule-reserved', { source: from });
  if (adminPathAt(from, adminPaths) !== null) return say('refusal.rule-admin', { source: from });
  if (from.includes('?') && from.slice(from.indexOf('?') + 1).split('&').length > MOST_PARAMETERS) return say('refusal.rule-parameters', { source: from, most: MOST_PARAMETERS });
  if (!STATUSES.includes(status)) return say('refusal.rule-status', { source: from, status: String(status), statuses: { or: STATUSES.map(quoted) } });
  const key = keyOf(from);
  if (seen.has(key)) return say('refusal.rule-twice', { source: from });
  seen.add(key);
  const redirect = REDIRECT_STATUSES.includes(status);
  if (rule.post || rule.term) {
    if (!redirect) return say('refusal.rule-target', { source: from, reason: say('about.no-target', { status }) });
    exact.push({ from, status, post: rule.post ? String(rule.post) : undefined, term: rule.term ? String(rule.term) : undefined });
    return null;
  }
  const problem = redirect ? targetProblem(rule.to) : rule.to === undefined ? null : say('about.no-target', { status });
  if (problem) return say('refusal.rule-target', { source: from, reason: problem });
  exact.push({ from, status, ...(redirect ? { to: rule.to } : {}) });
  return null;
}

// A loop never answers, and a chain answers twice: each rule's target on the site
// against the sources of the others.
function loopsAndChains(exact, problems, warnings) {
  const bySource = new Map(exact.map((rule) => [keyOf(rule.from), rule]));
  const targetKey = (rule) => {
    const site = typeof rule.to === 'string' ? onSite(rule.to) : null;
    return site === null ? null : keyOf(`${site.path}${site.query === null ? '' : `?${site.query}`}`);
  };
  const targets = new Map(exact.map((rule) => [rule, targetKey(rule)]));
  // Whether the rules a rule leads on through come round to one of them, by rule: what one of them comes to,
  // all that lead to it do, so each rule is gone through once.
  const loops = new Map();
  const comesRound = (first) => {
    const passed = new Set();
    let next = first;
    while (next && !loops.has(next) && !passed.has(next)) {
      passed.add(next);
      next = bySource.get(targets.get(next));
    }
    const round = next !== undefined && (loops.get(next) ?? true);
    for (const rule of passed) loops.set(rule, round);
    return round;
  };
  exact.forEach((rule, index) => {
    const entry = String(index + 1);
    if (comesRound(rule)) {
      problems.push({ entry, reason: say('refusal.rule-loop', { source: rule.from }) });
      return;
    }
    const next = bySource.get(targets.get(rule));
    if (next && targets.get(next) !== null) warnings.push({ entry, reason: say('warning.rule-chain', { source: rule.from }) });
    if (rule.to === '/') warnings.push({ entry, reason: say('warning.rule-start', { source: rule.from }) });
  });
}

// What redirects.json holds, and each of its rules, the file an object or a bare list of rules;
// any other key is one nothing declares, which the intake leaves out with a warning (ADR 0027), an
// entry of `released` with another being refused. Each warning is { entry, reason }, the entry the
// rule's place, none at the file's top.
const FILE_KEYS = new Set(['rules', RELEASED]);
const RULE_KEYS = new Set(['from', 'pattern', 'to', 'status', 'post', 'term']);

export function undeclaredRules(given) {
  const rules = Array.isArray(given) ? given : Array.isArray(given?.rules) ? given.rules : [];
  return [...undeclaredIn(given, FILE_KEYS), ...rules.flatMap((rule, index) => undeclaredIn(rule, RULE_KEYS, { entry: String(index + 1) }))];
}

// What a rule of the site writes into content/redirects.json.
export function ruleForFile({ from, to, status }) {
  return to === undefined ? { from, status } : { from, to, status };
}
