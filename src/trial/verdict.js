// The verdict on an update's trial build (ADR 0013): whether the new version leaves the site no worse
// than its last build under the version in use did, from what each build recorded of the posts
// (src/build/record.js) and the addresses each made. The trial is built from a copy of the very source
// the live site's last build read, so that what differs is the new version's doing: a post saved
// after the copy is in neither, and a scheduled moment that has passed meanwhile only adds. What the
// live site's last build already refused, or lacked, is no fault of the update's.
//
// Each thing that is worse is an entry, which a TrialFailure carries (src/update/refusals.js), so that
// whoever tells of it says it in their own language, and worseSaid() in British English:
//
//   { post: { file, title, address }, refusals }                a post refused, `refusals` as the
//                                                               build's record holds them
//   { post: { file, title, address }, missing: true, refusals } a post missing or no longer shown,
//                                                               `refusals` where the build has any
//   { file, refusals }                                          a file that is no post's, such as the
//                                                               settings, a menu or the redirects,
//                                                               refused
//   { addresses, ofContent }                                    addresses with no page, and nothing
//                                                               that leads on from them; `ofContent`
//                                                               those of them the site's content
//                                                               gives, a post's own page among them,
//                                                               which no template's clock takes
//   { reason, detail }                                          why no site was built, as the
//                                                               record's reason, { name, values, reason },
//                                                               `name` null for one of the trial's own,
//                                                               and what the program that failed said,
//                                                               where it said anything
//   { source, message }                                         a data source, by its name, whose
//                                                               module cannot be loaded
//   { rules }                                                   why the web server does not take the
//                                                               rules the build wrote, in its words
//   { data, message }                                           `forgejo` or `service`, whose step
//                                                               failed on a copy of its data

import { isDeepStrictEqual } from 'node:util';

import { documentOfAddress } from '../format/documents.js';
import { markdownAddress } from '../markdown-negotiation.js';

// How many addresses, or refusals, the words name of many.
const NAMED = 10;

// Refusals, said, the first few of many, as a dataset with a refusal at each row has them.
const why = (refusals) => {
  const said = (refusals ?? []).slice(0, NAMED).map(({ reason, message }) => reason ?? message);
  const more = (refusals ?? []).length - said.length;
  return [...said, ...(more > 0 ? [`and ${more} more`] : [])].join('; ');
};
const isRefused = (post) => (post?.refusals ?? []).length > 0 || post?.state === 'refused';

// Which of a named reason's values say what failed, by which one is told from another of its name; the
// rest say why, in the words of whatever failed, which a new version may put otherwise.
const WHICH = ['step', 'steps', 'file', 'gone'];
const whichOf = ({ values }) => Object.fromEntries(WHICH.map((name) => [name, values?.[name]]));

// Whether two reasons a build made no site for are the same: by their name and what failed, and by
// their words only where they have no name.
function sameReason(one, other) {
  if (one == null || other == null || (one.name ?? null) !== (other.name ?? null)) return false;
  return one.name == null ? one.reason === other.reason : isDeepStrictEqual(whichOf(one), whichOf(other));
}

// The first page of a list whose later page `address` is, `/news/` of `/news/page/3/`, or null for
// any other: a list that has become shorter, as where the new version shows more of it on each page,
// has lost no page of the site's.
const firstPageOf = (address) => /^(.*\/)page\/\d+\/$/.exec(address)?.[1] ?? null;

// What of a failed program's words, `detail`, a line has room for: the first line that names an error,
// else the last.
const MOST = 300;
const gist = (detail) => {
  const lines = String(detail).split('\n').map((line) => line.trim()).filter(Boolean);
  return (lines.find((line) => /error/i.test(line)) ?? lines.at(-1) ?? '').slice(0, MOST);
};

const listed = (words) => (words.length === 1 ? words[0] : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`);

// An entry of a verdict in British English, as the update's log and the release store say it. The
// entries are the new version's, so that one may be of a kind this has no words for.
export function worseSaid(entry) {
  const { post, file, refusals = [], missing = false, addresses, reason, detail, source, rules, data, message } = entry;
  if (post) return `${post.file}, which the live site shows, ${missing ? `is no longer there${refusals.length > 0 ? `: ${why(refusals)}` : ''}` : `is refused: ${why(refusals)}`}`;
  if (file !== undefined) return `${file}, which the live site takes, is refused: ${why(refusals)}`;
  if (addresses) {
    if (addresses.length === 1) return `${addresses[0]}, which the live site answers, has no page, and nothing leads on from it`;
    const named = addresses.slice(0, NAMED);
    return `${addresses.length} addresses the live site answers have no page, and nothing leads on from them: ${addresses.length > NAMED ? `${named.join(', ')} and ${addresses.length - NAMED} more` : listed(named)}`;
  }
  if (reason) return `${reason.reason ?? reason.name}${detail ? `: ${gist(detail)}` : ''}`;
  if (source !== undefined) return `the module of the data source ${source} cannot be loaded: ${message}`;
  if (rules !== undefined) return `the web server does not take the rules the build wrote: ${rules}`;
  if (data === undefined) return `the trial found something worse that this version has no words for: ${JSON.stringify(entry)}`;
  return `the step that brings ${data === 'forgejo' ? 'Forgejo\'s' : 'the service\'s'} data forward failed on a copy of it: ${message}`;
}

// The refusals of a build that are no post's, by the file each is of.
const refusedFiles = (record) => Map.groupBy(record?.refusals ?? [], ({ file }) => file);

// Whether the live site's last build, by its record `live`, read the source the trial did. A builder
// that was killed as it built left a newer one, with no record of it.
const sourceRead = (live, trial) => live?.source == null || trial?.source == null || live.source === trial.source;

// Whether the release in use is of the source the trial read: a build's that went well is, and one
// that failed keeps the release before it, which may be of the same source where only the site's code
// has changed.
const sourceInUse = (live, trial) => ((live?.reason ?? null) === null && sourceRead(live, trial)) || (live?.release?.source != null && live.release.source === trial?.source);

// Whether the live site's last build checked every post of the source the trial read, so that what it
// refused or lacked is known. One that failed before that keeps what the build before it found.
function checkedAlike(live, trial) {
  if (sourceInUse(live, trial)) return true;
  const { reason, stopped, read } = live;
  const checked = Boolean(stopped) || ['failure.not-built', 'failure.not-released'].includes(reason?.name) || (reason?.name === 'failure.took-too-long' && read === undefined);
  return checked && sourceRead(live, trial);
}

// Whether what the trial shows has something live that the release in use has not, let out since by the
// clock, or taken by the new version where the last build refused it.
const hasGoneOut = (live, trial) => {
  const held = live?.release?.held;
  return held !== undefined && Object.entries(trial?.posts ?? {}).some(([file, { state }]) => state === 'live' && !Object.hasOwn(held, file));
};

// The addresses every site has, whatever its content.
const ALWAYS = ['/', '/sitemap.xml', '/robots.txt'];

// The addresses of the pages the trial's own record says are there: the posts' and the terms', and those
// every site has. `notFound`: the ID of the post the page for addresses not found is made of, which has
// no page at its own address.
function saidThere({ record, notFound = null }) {
  const posts = Object.values(record?.posts ?? {}).filter(({ shown, id }) => shown && (notFound === null || id !== notFound));
  return new Set([...ALWAYS, ...posts.map(({ address }) => address), ...Object.values(record?.terms ?? {})]);
}

// Of the addresses the release in use answers, whether one is the site's still, so that a trial
// without it has lost it: `(address)`. Where the trial read the source that release is of, each is,
// but what a post that has gone out since may have taken with it: the page of a term the trial says
// has none, with what is below it, and a document. Where it read another, as the live site's builds
// have failed since, a person may have taken any of them away, and only what the trial's own
// record says is there is.
function stillThere(live, trial) {
  const { record } = trial;
  if (sourceInUse(live.record, record)) {
    if (!hasGoneOut(live.record, record)) return () => true;
    const terms = new Set(Object.values(record.terms ?? {}));
    const gone = Object.values(live.record.terms ?? {}).filter((address) => address && !terms.has(address));
    return (address) => !address.startsWith('/documents/') && !gone.some((term) => address.startsWith(term));
  }
  const there = saidThere(trial);
  return (address) => there.has(address);
}

// A rule's source or target as the address of a file, or as it is where it cannot be read as one.
const plain = (path) => {
  try {
    return decodeURIComponent(path);
  } catch {
    return path;
  }
};
const LEADS_ON = new Set(['301', '302', '307', '308']);
const isPattern = ({ from }) => from.startsWith('^');

// The addresses of the live site that the trial neither has nor leads on from, nor says are gone for
// good, each once: { addresses, ofContent }, `ofContent` those of them the site's content gives: a page
// the trial's own record says is there, its Markdown, a document, and a redirect, but one whose own
// target is gone, which goes with it. `told`: the addresses of the posts told of already.
function lostAddresses(live, trial, told) {
  const had = new Set(live.addresses);
  const has = new Set(trial.addresses);
  const isThere = stillThere(live, trial);
  // A later page of a list says nothing beside the list's first, there or lost.
  const isTold = (address) => told.has(address) || [had, has].some((one) => one.has(firstPageOf(address)));
  // A page's Markdown goes with the page, which is told of by itself.
  const pageOf = new Map(live.addresses.map((address) => [markdownAddress(address), address]));
  const goesWithPage = (address) => pageOf.has(address) && pageOf.get(address) !== address && !has.has(pageOf.get(address));
  const files = live.addresses.filter((address) => !has.has(address) && isThere(address) && !isTold(address) && !goesWithPage(address) && !trial.answers(address));
  const leading = (rules = []) => rules.filter(({ status }) => LEADS_ON.has(String(status)));
  const exact = leading(live.rules).filter((rule) => !isPattern(rule) && isThere(plain(rule.to))).map(({ from, to }) => {
    const [path, query = null] = from.split('?');
    return { from, path, query, at: plain(path), to: plain(to) };
  }).filter(({ path, query, at, to }) => isThere(at) && !has.has(at) && !has.has(`${at}/`) && !isTold(at) && !told.has(to) && !trial.answers(path, query));
  // What a pattern leads on from cannot be read from it, nor whether another form of it is the same;
  // but where there are fewer, one is gone.
  const before = leading(live.rules).filter((rule) => isPattern(rule) && isThere(rule.from));
  const now = leading(trial.rules).filter(isPattern);
  const patterns = now.length < before.length ? before.filter(({ from }) => !now.some((one) => one.from === from)) : [];
  const there = saidThere(trial);
  const isOfContent = (address) => there.has(address) || there.has(pageOf.get(address)) || documentOfAddress(address) !== null;
  const leadsSomewhere = ({ to }) => {
    const [target] = to.split(/[?#]/);
    return !target.startsWith('/') || has.has(target) || has.has(`${target}/`) || trial.answers(target);
  };
  const said = (rules) => rules.map(({ from }) => from);
  return {
    addresses: [...new Set([...files, ...said(exact), ...said(patterns)])],
    ofContent: [...new Set([...files.filter(isOfContent), ...said(exact.filter(leadsSomewhere)), ...said(patterns)])],
  };
}

// What is worse in the trial, an entry each, none where it passes. `live`: the live site's last
// build, { record, addresses, rules }, `record` null where it has had none, `addresses` what the
// release in use answers by a stable address, and `rules` its redirects, each { from, to, status }
// (addresses.js). `trial`: the trial's, the same, `addresses` null where it made no site, with
// `answers(path, query)`, whether its redirects lead on from an address or say that it is gone for
// good; `versions`, the version of each file of the source it read, by its path; and `notFound`, the ID
// of the post its page for addresses not found is made of, or null.
export function verdictOn({ live, trial }) {
  const worse = [];
  const { reason = null } = trial.record ?? {};
  // A build that made no site for a reason of its own has no page, so that nothing is missing; but a
  // post it refused is told of first, which may be why: the site keeps such a post's last version,
  // which the new code then may not build.
  const unbuilt = Boolean(reason) && !sameReason(reason, live.record?.reason);
  // Where the live site's last build did not check this source, what differs may be a person's doing: a
  // refusal, after which visitors keep the version accepted last, for something saved since; and a post
  // that is no longer there, unless its file is as it was. And a change nobody was yet known to have
  // pushed may be refused for who did.
  const checked = checkedAlike(live.record, trial.record);
  const unconfirmed = new Set((live.record?.unconfirmed ?? []).map(({ file }) => file));
  const standing = (file) => checked || (trial.versions?.[file] !== undefined && trial.versions[file] === live.record.posts[file].version);
  const told = new Set();
  for (const [file, was] of Object.entries(live.record?.posts ?? {})) {
    if (!was.shown && was.state !== 'live') continue;
    const now = trial.record?.posts?.[file];
    const refusals = now?.refusals ?? [];
    const post = { file, title: was.title ?? null, address: was.address ?? null };
    if (checked && now && isRefused(now) && !isRefused(was) && was.state !== 'unconfirmed' && !unconfirmed.has(file)) worse.push({ post, refusals });
    else if (unbuilt) continue;
    else if ((!now || (was.shown && !now.shown)) && standing(file)) worse.push({ post, missing: true, refusals });
    else continue;
    told.add(was.address);
  }
  const before = refusedFiles(live.record);
  for (const [file, refusals] of checked ? refusedFiles(trial.record) : []) if (!before.has(file) && !unconfirmed.has(file)) worse.push({ file, refusals });
  if (unbuilt) return [...worse, { reason }];
  if (trial.addresses === null) return worse;
  const lost = lostAddresses(live, trial, told);
  return lost.addresses.length > 0 ? [...worse, lost] : worse;
}

// What a trial that passed proved, by its build's record: { source, reason, posts, steps }, the commit
// of the source it built, why it made no site, as the live site's last build made none either, else
// null, and the version of each post that is live, by its file. `steps`: the version the migration
// steps left each file they changed at, by its path, which the live site's first build saves on top
// of that source, and which a post among them is proved at; none where they changed nothing.
export const provenIn = (record, steps = {}) => ({
  source: record?.source ?? null,
  reason: record?.reason ?? null,
  posts: Object.fromEntries(Object.entries(record?.posts ?? {}).filter(([, { state }]) => state === 'live').map(([file, { version }]) => [file, steps[file] ?? version])),
  ...(Object.keys(steps).length > 0 ? { steps } : {}),
});

// Whether a build made no site for a reason that no file saved since the trial can be: a command that
// took too long, a check that broke, a source that could not be read, or the version's own migration
// steps. A design that does not build, a release that could not be put in place and a deletion the guard
// stopped may be a save's.
const isNoSaves = ({ name }) => ['failure.took-too-long', 'failure.check-broke', 'failure.not-read'].includes(name) || Boolean(name?.startsWith('failure.migration-'));

// What the new version lost at its first build on the live site, whose record is `record`, of what
// the trial `proven`, as provenIn() gives it, proved, a phrase each in British English: each post
// that is refused at the version the trial proved, and why the build made no site, but for a reason
// that may be of what someone has saved since. A post saved after the trial's copy is at another
// version, and its refusal its own; and only where the source says what the trial's did, `same`, is a
// post that is gone, or any reason, the new version's doing.
export function lostSince(proven, record, { same = proven.source !== null && record?.source === proven.source } = {}) {
  const posts = record?.posts ?? {};
  const { reason = null } = record ?? {};
  if (reason && (same || isNoSaves(reason)) && !sameReason(reason, proven.reason)) return [`the first build made no site: ${reason.reason ?? reason.name}`];
  return Object.entries(proven.posts).flatMap(([file, version]) => {
    const post = posts[file];
    if (!post) return same ? [`${file} is no longer there`] : [];
    return post.version === version && isRefused(post) ? [`${file} is refused: ${why(post.refusals)}`] : [];
  });
}
