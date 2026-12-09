// What the *Redirects* page lists and how it changes the site's rules (ADR 0034, ADR 0036). It
// lists every rule the site answers with, in the order an address is answered: each post's other
// addresses, the site's exact rules, the automatic old addresses, then the patterns in their order,
// each with where it comes from, what it answers and where it leads, a post or a term by its title,
// and one that something higher in the order holds first marked as shadowed, as the build warns of
// it. The site's rules are the source's redirects.json, the posts' other addresses their source
// files, and the old addresses what the last build wrote, as the service gives them
// (src/service/redirects-admin.js). An automatic old address an Admin removed is in the file's
// `released`, each { post, address, removed }, and is not listed while that entry counts; one whose
// entry lapsed, since the post was live there again, is listed again, and each save of the page
// takes such entries out of the file, which the intake never writes. `removed`, the moment the
// Admin removed it, tells a removal from an earlier one of the same address, so that an address
// whose earlier removal lapsed is removed again by one save.
//
// A change is made to the rules as the file holds them when it is saved, which may be newer than
// the page read, so each finds the rule it changes by its source as the page read it. It holds no
// React.

import { momentOf } from '../../format/moment.js';
import { isPattern } from '../../format/patterns.js';
import { inOrder, isSource, keyOf, onSite, REDIRECT_STATUSES } from '../../format/redirects.js';
import { readRules } from '../../intake/rules-file.js';

// How many rows the page shows at a time.
export const AT_ONCE = 200;

// What a row is, by where its rule comes from, in the order an address is answered.
const LEVELS = { other: 3, site: 4, old: 5 };

// A rule's source as the file holds it: an exact rule's `from`, or a pattern, which may be held
// as `from` too where it begins with `^`, as the intake reads it.
export const sourceOf = (rule) => (typeof rule?.pattern === 'string' ? rule.pattern : rule?.from);
export const isFilePattern = (rule) => rule !== null && typeof rule === 'object' && (Object.hasOwn(rule, 'pattern') || (typeof rule.from === 'string' && rule.from.startsWith('^')));

// A rule's answer as a number, as the intake reads it, 301 where it gives none.
export const statusOf = (rule) => (/^\d+$/.test(String(rule?.status)) ? Number(rule.status) : rule?.status ?? 301);

const bySource = (a, b) => (a.source < b.source ? -1 : a.source > b.source ? 1 : 0);

// The key of a path on the site, its query kept and its fragment left out, or null for an
// address off it or no address at all.
export const siteKey = (address) => {
  const site = typeof address === 'string' ? onSite(address) : null;
  return site === null ? null : keyOf(`${site.path}${site.query === null ? '' : `?${site.query}`}`);
};

// Where a post's or a term's form is in Sveltia, opened in its language on a site in several, as
// the service names each translation by it (ADR 0042), which Sveltia's `_locale` shows first.
export const formOf = (one) => `#/collections/${encodeURIComponent(one.collection)}/entries/${encodeURIComponent(one.id)}${one.language ? `?_locale=${encodeURIComponent(one.language)}` : ''}`;

// Whether `post`, as the service gives it, is the one an entry of `released` names: by its ID,
// which is each translation's, or by its key on a site in several languages, `<tag>/<ID>`.
const names = (name, post) => name === post.id || (post.language ? name === `${post.language}/${post.id}` : false);

// The key of an address of an entry of `released`, or null for none the intake reads.
const releasedKey = (entry) => (entry !== null && typeof entry === 'object' && isSource(entry.address) ? keyOf(entry.address) : null);

// Whether an entry of `released` lapsed: the post it names has been live at its address since it
// was taken. The service names each lapsed removal as the intake's ledger does, by its address, or
// as { address, removed } where the entry has a moment, which must be the entry's own.
const lapsed = (entry, posts) => {
  const key = releasedKey(entry);
  const same = (one) => (typeof one === 'string' ? keyOf(one) === key && entry.removed === undefined : isSource(one?.address) && keyOf(one.address) === key && one.removed === entry.removed);
  return key !== null && posts.some((post) => names(String(entry.post), post) && (post.lapsed ?? []).some(same));
};

/**
 * The rows of the page. `rules`: the source's rules, as its redirects.json holds them. `released`:
 * its automatic old addresses an Admin removed, each { post, address }. `posts`,
 * `terms`: as the service gives them. Each row is { kind, source, answer, target, shadowedBy,
 * waiting, problem, rule }: `kind` 'other', 'site', 'old' or 'pattern'; `answer` a status or
 * 'show'; `target` { post }, { term }, { to } or null; `shadowedBy` null, or what holds the
 * address first, { post }, { term }, or a row; `waiting` whether it answers only once what it
 * leads to is published; `problem` the intake's reason for refusing a rule of the file, or null;
 * and `rule`, a rule of the file's own.
 */
export function rowsOf({ rules, released = [], posts, terms }) {
  const postById = new Map(posts.map((post) => [post.id, post]));
  const termById = new Map(terms.map((term) => [term.id, term]));
  const problems = new Map(readRules({ rules }).problems.filter(({ entry }) => entry).map(({ entry, reason }) => [Number(entry) - 1, reason]));
  const row = (fields) => ({ target: null, shadowedBy: null, waiting: false, problem: null, ...fields });

  const others = posts.flatMap((post) => post.others.map(({ address, answer }) => row({ kind: 'other', source: address, answer, target: { post }, waiting: !post.published }))).sort(bySource);
  const site = [];
  const patterns = [];
  rules.forEach((rule, index) => {
    const problem = problems.get(index) ?? null;
    const answer = statusOf(rule);
    const redirect = REDIRECT_STATUSES.includes(answer);
    let target = null;
    let waiting = false;
    if (redirect && rule?.post) {
      const post = postById.get(String(rule.post)) ?? { id: String(rule.post), title: String(rule.post), published: false };
      target = { post };
      waiting = !post.published;
    } else if (redirect && rule?.term) {
      const term = termById.get(String(rule.term)) ?? { id: String(rule.term), title: String(rule.term), published: false };
      target = { term };
      waiting = !term.published;
    } else if (redirect && typeof rule?.to === 'string') target = { to: rule.to };
    const made = row({ kind: isFilePattern(rule) ? 'pattern' : 'site', source: String(sourceOf(rule)), answer, target, waiting, problem, rule });
    (made.kind === 'pattern' ? patterns : site).push(made);
  });
  site.sort(bySource);
  const removed = (post, address) => released.some((entry) => releasedKey(entry) === keyOf(address) && names(String(entry.post), post) && !lapsed(entry, posts));
  const old = [
    ...posts.flatMap((post) => post.old.filter((address) => !removed(post, address)).map((address) => row({ kind: 'old', source: address, answer: 301, target: { post } }))),
    ...terms.flatMap((term) => term.old.map((address) => row({ kind: 'old', source: address, answer: 301, target: { term } }))),
  ].sort(bySource);

  // What holds an address above the rules: a published post's own address, or a term's page.
  const pages = new Map([
    ...terms.filter((term) => term.address).map((term) => [keyOf(term.address), { term }]),
    ...posts.filter((post) => post.published && post.address).map((post) => [keyOf(post.address), { post }]),
  ]);
  const held = [...others, ...site, ...old]
    .filter((one) => !one.waiting && one.problem === null && isSource(one.source))
    .map((one) => ({ level: LEVELS[one.kind], from: one.source, row: one }));
  for (const { rule, by } of inOrder(held, (key) => pages.get(key) ?? null).shadowed) rule.row.shadowedBy = by.page ?? by.rule.row;
  return [...others, ...site, ...old, ...patterns];
}

// What a row says of its target, in words a search finds it by.
const targetWords = (target) => (target === null ? '' : target.to ?? target.post?.title ?? target.term?.title ?? '');

// The rows whose source or target holds `sought`, whatever its case; all where it is empty.
export function rowsFound(rows, sought) {
  const wanted = String(sought ?? '').trim().toLowerCase();
  if (wanted === '') return rows;
  return rows.filter((row) => row.source.toLowerCase().includes(wanted) || targetWords(row.target).toLowerCase().includes(wanted) || (row.target?.post?.address ?? row.target?.term?.address ?? '').toLowerCase().includes(wanted));
}

// The rows shown at once, the page numbered from 0: { rows, page, pages }, `page` the one shown,
// the last where `page` is past it.
export function pageOf(rows, page) {
  const pages = Math.max(1, Math.ceil(rows.length / AT_ONCE));
  const shown = Math.min(Math.max(0, page), pages - 1);
  return { rows: rows.slice(shown * AT_ONCE, (shown + 1) * AT_ONCE), page: shown, pages };
}

/**
 * The rule a row's form makes: `kind` 'exact' or 'pattern', `source`, `status`, and for a redirect
 * `target`, 'post', 'term' or 'address', with `post`, `term` or `to`. A typed path that is a
 * published post's current address, without a query or a fragment, is kept as that post, as the
 * intake keeps it (ADR 0036). `posts`: as the service gives them.
 */
export function ruleOf({ kind, source, status, target, post, term, to }, { posts }) {
  const from = String(source ?? '').trim();
  const answer = /^\d+$/.test(String(status)) ? Number(status) : status;
  const own = kind === 'pattern' ? { pattern: from } : { from };
  if (!REDIRECT_STATUSES.includes(answer)) return { ...own, status: answer };
  if (kind !== 'pattern' && target === 'post') return { from, post, status: answer };
  if (kind !== 'pattern' && target === 'term') return { from, term, status: answer };
  const address = String(to ?? '').trim();
  if (kind !== 'pattern' && address.startsWith('/') && !/[?#]/.test(address)) {
    const key = siteKey(address);
    const shown = key === null ? undefined : posts.find((one) => one.published && one.address && keyOf(one.address) === key);
    if (shown) return { from, post: shown.id, status: answer };
  }
  return { ...own, to: address, status: answer };
}

// What holds each address above the site's rules, by its key, as a name: a published post's own
// address or other address, or a term's page (ADR 0034).
export function holdersOf({ posts, terms }) {
  const holders = new Map();
  for (const term of terms) if (term.address) holders.set(keyOf(term.address), term.title);
  for (const post of [...posts].reverse()) {
    if (!post.published) continue;
    for (const { address } of post.others) {
      const key = siteKey(address);
      if (key !== null) holders.set(key, post.title);
    }
    if (post.address) holders.set(keyOf(post.address), post.title);
  }
  return holders;
}

// What holds an address above the site's rules, by name, or null.
function holderOf(source, held) {
  const key = siteKey(source);
  return key === null ? null : holdersOf(held).get(key) ?? null;
}

// The rule of the site's that an automatic old address's *Change* starts from: one at its address
// that leads where the automatic one does, which the Admin may then change, and which answers
// before it (ADR 0034). One that leads to the post is the post's other address.
export function changedOld(row) {
  const target = row.target?.post ? { post: row.target.post.id } : { term: row.target.term.id };
  return { from: row.source, ...target, status: 301 };
}

// The entries of `released` without those that lapsed, by the posts as the service gives them.
export const withoutLapsed = (released, posts) => released.filter((entry) => !lapsed(entry, posts));

// The entry of `released` that removes the automatic old address of `row`, a row of the page that
// leads to a post, at the moment `now`, to the second in UTC.
export const releaseOf = (row, now = new Date()) => ({ post: row.target.post.id, address: row.source, removed: momentOf(now) });

/**
 * The automatic old address `entry`, { post, address, removed }, as releaseOf() gives it, removed:
 * `released` with it added, and without each entry that lapsed, an earlier removal of the same
 * address among them. { released }, or { unchanged: true } where it is removed already. `posts`: as
 * the service gives them.
 */
export function withRelease(released, entry, { posts }) {
  const kept = withoutLapsed(released, posts);
  const key = keyOf(entry.address);
  if (kept.some((one) => releasedKey(one) === key && String(one.post) === entry.post)) return kept.length === released.length ? { unchanged: true } : { released: kept };
  return { released: [...kept, entry] };
}

/**
 * The rules with `rule` added, or put in place of the one whose source was `was`, where it stands:
 * a new exact rule after the last exact rule, a new pattern last. { rules }, or { refusal } where
 * the rule it changes is gone, or its source is held by a published post, its other address or a
 * term's page (ADR 0034). `posts`, `terms`: as the service gives them.
 */
export function withRule(rules, { was = null, rule }, held) {
  const at = was === null ? -1 : rules.findIndex((one) => sourceOf(one) === was);
  if (was !== null && at === -1) return { refusal: { name: 'redirects.gone', values: { source: was } } };
  if (!isPattern(sourceOf(rule)) && (was === null || siteKey(was) !== siteKey(rule.from))) {
    const holder = holderOf(rule.from, held);
    if (holder !== null) return { refusal: { name: 'refusal.other-held', values: { address: rule.from, holder } } };
  }
  const next = [...rules];
  if (at !== -1 && isFilePattern(rules[at]) === isFilePattern(rule)) {
    next[at] = rule;
    return { rules: next };
  }
  if (at !== -1) next.splice(at, 1);
  return { rules: withAdded(next, [rule]) };
}

// `items` with `added` where a new rule stands, each in its order: an exact rule after the last
// exact rule, a pattern last. `ruleOf(item)`: the rule an item holds, the item itself by default.
export function withAdded(items, added, ruleOf = (item) => item) {
  const pattern = (item) => isFilePattern(ruleOf(item));
  const last = items.findLastIndex((item) => !pattern(item));
  return [...items.slice(0, last + 1), ...added.filter((item) => !pattern(item)), ...items.slice(last + 1), ...added.filter(pattern)];
}

// The rules without the one whose source is `was`: { rules }, or { unchanged: true } where it is
// gone already.
export function withoutRule(rules, was) {
  const next = rules.filter((one) => sourceOf(one) !== was);
  return next.length === rules.length ? { unchanged: true } : { rules: next };
}

// The rules with their patterns in the order `order` gives them by their sources, in the places
// the patterns had, and any `order` does not name after them, in their order: { rules }, or
// { unchanged: true } where they were so already.
export function withPatternOrder(rules, order) {
  const places = [];
  const patterns = [];
  rules.forEach((one, index) => {
    if (isFilePattern(one)) {
      places.push(index);
      patterns.push(one);
    }
  });
  const named = order.map((source) => patterns.find((one) => sourceOf(one) === source)).filter(Boolean);
  const sorted = [...named, ...patterns.filter((one) => !named.includes(one))];
  if (sorted.every((one, index) => one === patterns[index])) return { unchanged: true };
  const next = [...rules];
  places.forEach((place, index) => {
    next[place] = sorted[index];
  });
  return { rules: next };
}
