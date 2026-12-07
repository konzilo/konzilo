// Post lists on the site: each list in a body, evaluated at
// build against the content collections of the content folder the build
// reads, the public site's or a preview's, and handed to the presentation
// the site registers for it (`konzilo({ presentations })`). Body.astro
// evaluates a body's lists in the order they are written, those in its
// components among them, before it renders any (bodyPostLists()), so that a
// list can leave out the posts the lists above it showed. A site's template
// may call listedPosts() too, for the posts a list's settings name, and
// relatedPosts(), for the recommended reading under an article, from
// `@kntnt/konzilo/astro/post-lists`. A list ordered as related and
// relatedPosts() rank alike, by the score and the freshness of
// ../post-lists.js, with the half-life of the settings group `related`.
//
// One list in a post may have pages of its own: page 1 is the post's own
// address, and page `n` from 2 `<address>page/<n>/`. The site's route for a
// type builds them from postPages(), and gives Body and Head the page; the
// list shows that page's slice, the other lists their first, and the
// presentation is given the pager's data, which Pager.astro renders. A list
// with `firstPage` is drawn on page 1 alone, and leaves out its posts from
// the lists below it on every page all the same, so that each page's slice
// is the same wherever it is drawn.
//
// The evaluator itself is ../post-lists.js, a pure function free of Astro.
// What it needs of the site, the integration gives through its module
// `virtual:konzilo/post-lists` (index.js): the presentations' components,
// the types' collections and fields, what a list may name, the site's
// language and its time zone, which a list's date conditions are reckoned in. On a site in several languages, a list shows the
// posts in the language of the post it sits in, the main language's
// outside a post, each at its address in its language, and its text where
// it matches nothing is in that language (site-texts.js).

import { getCollection } from 'astro:content';
import { presentations, site } from 'virtual:konzilo/post-lists';
import { textsIn } from 'virtual:konzilo/texts';
import { labelIn, textsOf } from '../catalogues.js';
import { addressTemplate, listPageAddress, routeRest, unprefixedSearch } from '../format/addresses.js';
import { NOT_FOUND } from '../format/not-found.js';
import { readPostList, SECOND_PAGED_LIST } from '../format/post-list.js';
import { british } from '../refusals.js';
import { relatedPoints } from '../format/built-in-types.js';
import rules from '../format/rules.json' with { type: 'json' };
import { evaluate, pageCount, wholeList } from '../post-lists.js';
import { coreSettingsGroups } from '../settings-groups.js';
import { fileOfEntry } from './chosen-posts.js';
import { isOfficeType } from '../format/mapped-types.js';
import { listedOffices } from './page-graph.js';
import { documentsOf } from './documents.js';
import { describedSite, entryAddress, entryLanguage, entryName, isStartEntry, siteLanguages } from './languages.js';
import { postListsIn } from './reader.js';
import { siteSettings } from './site-settings.js';
import { termLanguages, termRoute, termsBelow, termsWithPages } from './term-pages.js';

const { name: LIST, attributes } = rules.elements['post-list'].directive;

// The pager's texts, in the catalogues (ADR 0066) under `site.pager.`: the
// label of its `nav`, a page's link's name, `{n}` its number, and the links to
// the page before and after.
const PAGER_TEXTS = 'site.pager.';

// The posts each list on a page has shown, by type: one for a page, which
// each list of its body adds to.
export function shownOnPage() {
  return new Map();
}

// The pages whose list with pages of their own has been met, by their
// shownOnPage(): one list in a post may have pages.
const paged = new WeakSet();

// A list, by its attributes as Body reads them from the list's plain
// rendering: { component, posts, options, empty, pager, list, drawn }, the
// presentation's component and what it is given, `list` what the whole
// list holds (wholeListOf()), and `drawn()`, which Body calls as it draws the
// list, so that the offices it shows join its page's structured data
// (officesOf()); or null for a list with `firstPage` on a later
// page, which is drawn there not at all, its posts joining `shown` as on
// page 1. `post`: the entry of the
// post the list sits in, if any. `shown`: shownOnPage() of the page, which
// the list's own posts join. `page`: the page of the post shown, from 1,
// which a list with pages of its own shows; every other list shows its
// first slice. `pager` is null but for a list with pages in a post with an
// address: the pager's data (pagerOf()).
export async function postList(given, { post, shown = shownOnPage(), page = 1 } = {}) {
  const read = settingsOf(given, post, { within: withinOf(post) });
  let at = 1;
  let address = null;
  if (read.settings.pages === true) {
    if (paged.has(shown)) throw new Error(`a post list${post ? ` in ${post.collection}/${post.id}` : ''}: ${british(SECOND_PAGED_LIST)}`);
    paged.add(shown);
    address = post ? addressOf(post) : null;
    if (address !== null) at = page;
  }
  const { posts, pages, list } = await listed(read.query, { post, shown, page: at, counting: address !== null, whole: true });
  if (read.settings.firstPage === true && page > 1) return null;
  const drawn = officesOf(read.query, posts, { drawn: false });
  const component = presentations[read.settings.presentation];
  const declared = site.lists.presentations[read.settings.presentation];
  const options = Object.fromEntries(declared.options.map((option) => [option.name, read.settings[option.name] ?? (option.type === 'boolean' ? false : undefined)]));
  const locale = languageOf(post)?.locale ?? null;
  const pager = address === null ? null : pagerOf(address, at, pages, locale);
  return { component, posts, options, empty: read.settings.empty ?? textsIn(locale).emptyList, pager, list, drawn };
}

// Every post list of a body, as Body.astro reads it into parts (bodyParts()
// of directives.js), evaluated by postList() in the order the lists are
// written, those in a component's body at any depth among them, each the
// `list` of its part: a list leaves out what the lists written above it
// showed, wherever each stands. A list in a component's body is evaluated in
// its place whether the component renders its body or not, as postPages()
// counts a list's pages from the body as written; its offices join the page's
// structured data only where it is drawn. Gives the parts.
export async function bodyPostLists(parts, { post, shown = shownOnPage(), page = 1 } = {}) {
  for (const part of parts) {
    if (typeof part === 'string') continue;
    if (part.name === LIST) part.list = await postList(part.attributes, { post, shown, page });
    else if (part.parts) await bodyPostLists(part.parts, { post, shown, page });
  }
  return parts;
}

// The posts a list with these settings shows, as a template may ask for
// them: the settings are a post list's attributes, typed (`{ type:
// 'article', include: 'category:news', number: 3 }`),
// with no presentation needed. Each is { entry, url, documents }, the post's
// entry of its collection, its address on the site, below the site's base, or
// null for a type without one, and its documents (documentsOf() of
// documents.js). Throws, naming why, for settings the site
// cannot list by. Such a list shows its first slice. What the whole list
// holds, which a presentation is given as `list`, is the property `list`
// of the posts given (wholeListOf()):
//
//   const posts = await listedPosts({ type: 'article', number: 9 });
//   <Cards posts={posts} list={posts.list} options={{}} empty="" pager={null} />
export async function listedPosts(settings, { post, shown = shownOnPage() } = {}) {
  const [first] = Object.keys(site.lists.presentations);
  const read = settingsOf({ presentation: first, ...settings }, post);
  const { posts, list } = await listed(read.query, { post, shown, whole: true });
  officesOf(read.query, posts);
  return Object.assign(posts, { list });
}

// A list of offices, posts of a type that offers LocalBusiness, puts each office it shows in its
// page's structured data (page-graph.js, ADR 0089): at once, or, where it is not yet `drawn`, once
// the function given is called. A list of other posts puts nothing there.
function officesOf(query, posts, { drawn = true } = {}) {
  const type = describedSite().types[query.type];
  if (!isOfficeType(type)) return () => {};
  return listedOffices(posts.map(({ entry }) => ({ entry, type })), { drawn });
}

// The number of related posts relatedPosts() gives, by default.
export const RELATED_POSTS = 3;

// The posts related to a post, as the recommended reading under it shows them, in an
// article's template:
//
//   const related = await relatedPosts(article);
//
// The posts of its own type that share its terms, ranked as a list ordered
// as related ranks them, without the post itself: at most `number`, fewer
// where fewer share a term, and none where none does. Related to an
// article, a post scores a point for each topic it shares and half a point
// for the same category; related to a post of another type, a point for
// each term it shares, of any taxonomy; and each score is multiplied by the
// post's freshness, by the half-life of the settings group `related`. Each is { entry, url }, as
// listedPosts() gives them. Throws, naming why, for a post of a type
// without terms.
export async function relatedPosts(post, { number = RELATED_POSTS } = {}) {
  const [name] = typeOf(post);
  if (!name) throw new Error('Konzilo: relatedPosts() takes the entry of a post, from the collection of one of the site\'s types');
  return (await listed(settingsOf({ type: name, order: 'related', number }, post).query, { post, shown: shownOnPage() })).posts;
}

// The pages a site's route for a type builds from its entries,
// whatever the type's address: each entry's own, and, for a post whose
// list has pages of its own, one for each later page its list fills. Each
// is { entry, page, param }: the page, from 1, which the route gives Body
// and Head, and the route's rest parameter in place of the address's steps
// from its first token on, the route standing at the steps before it: the
// entry's slug or path, after its date's and its term's steps where its
// type's address holds them before `{slug}`, as `2026/lanterns` for
// `/news/{year}/{slug}/`, for page 1, and `<that>/page/<n>` for page `n`,
// so that the page is at `<address>page/<n>/`; on a site in several
// languages, a route by each post's whole address takes entryPages() of
// `@kntnt/konzilo/astro/languages`, which builds on these:
//
//   // src/pages/news/[...slug].astro, for the address /news/{year}/{slug}/
//   export async function getStaticPaths() {
//     return (await postPages(await getCollection('articles')))
//       .map(({ entry, page, param }) => ({ params: { slug: param }, props: { article: entry, page } }));
//   }
//
// The addresses below a post's `page/` are its own: an entry
// there, which the intake refuses but whose file a refused post keeps, has
// no page. A post with a second list with pages, or a list the site cannot
// read, gets its own page alone, which Body fails on, naming why.
export async function postPages(entries) {
  const pages = [];
  const withPages = [];
  for (const entry of entries) {
    // A post whose lists the site cannot read, as a refused post's file the
    // dev server still holds once the site description has changed, keeps
    // its own page, which says why as Body renders it, and the type's other
    // posts theirs.
    let count;
    try {
      count = await pagesOf(entry);
    } catch {
      count = null;
    }
    if (count !== null) withPages.push(`${entry.id}/page/`);
    const name = routeName(entry);
    for (let page = 1; page <= (count ?? 1); page += 1) pages.push({ entry, page, param: page === 1 ? name : `${name}/page/${page}` });
  }
  return pages.filter(({ entry }) => !withPages.some((below) => entry.id.startsWith(below)));
}

// What a route's rest parameter stands for in an entry's address (routeRest()), or its slug or
// path for an entry of a type without an address, or the start page an Admin chose, whose
// address is the start page's.
function routeName(entry) {
  const languages = siteLanguages();
  const [name] = typeOf(entry);
  const type = name && !isStartEntry(entry.id) ? describedSite().types[name] : null;
  const address = type ? entryAddress(type, entry, languages) : null;
  return address === null ? entryName(entry.id, languages) : routeRest(address, addressTemplate(type, entryLanguage(entry.id, languages)));
}

// How many pages a post's list with pages of its own fills, its lists above
// it evaluated first, as Body evaluates them; null for a post with no such
// list, or no address for its pages.
async function pagesOf(entry) {
  const lists = postListsIn(entry.body);
  const withPages = lists.filter((given) => given.pages === true);
  if (withPages.length === 0 || addressOf(entry) === null) return null;
  if (withPages.length > 1) throw new Error(`a post list in ${entry.collection}/${entry.id}: ${british(SECOND_PAGED_LIST)}`);
  const shown = shownOnPage();
  for (const given of lists) {
    const { query, settings } = settingsOf(given, entry, { within: withinOf(entry) });
    const { pages } = await listed(query, { post: entry, shown, counting: settings.pages === true });
    if (settings.pages === true) return pages;
  }
  return null;
}

// The pager of a list with pages of its own, on page `current` of `count`,
// in a post at `address`: { label, items, previous, next }, the label of
// its `nav`; each page as { number, url, label, current }, or { gap: true }
// where pages are left out, every page shown up to seven, else the first,
// the last and the two on either side of the current one; and the links to
// the page before and after, { url, label }, or null on the first and the
// last. Each address is below the site's base. The texts are in the site's
// language (PAGER_TEXTS), or in `locale`, the post's language's locale, on a
// site in several.
export function pagerOf(address, current, count, locale = site.locale?.replace('-', '_') ?? null) {
  const texts = textsOf(locale, PAGER_TEXTS);
  const base = import.meta.env.BASE_URL.replace(/\/$/, '');
  const url = (n) => `${base}${listPageAddress(address, n)}`;
  const shown = Array.from({ length: count }, (_, i) => i + 1)
    .filter((n) => count <= 7 || n === 1 || n === count || Math.abs(n - current) <= 2);
  const items = [];
  shown.forEach((n, i) => {
    if (i > 0 && n - shown[i - 1] > 1) items.push({ gap: true });
    items.push({ number: n, url: url(n), label: texts.page.replace('{n}', String(n)), current: n === current });
  });
  return {
    label: texts.label,
    items,
    previous: current > 1 ? { url: url(current - 1), label: texts.previous } : null,
    next: current < count ? { url: url(current + 1), label: texts.next } : null,
  };
}

// The number of posts on each of a term's pages, by default.
export const TERM_PAGE_POSTS = 10;

// The pages of a taxonomy's terms, as the getStaticPaths() of the
// site's term page gives them, for the route the integration puts at the
// address of each taxonomy that declares one (`konzilo({ termPage })`):
//
//   export async function getStaticPaths({ routePattern }) {
//     return termPages(routePattern);
//   }
//
// Each is { params, props }: the route's rest parameter `term`, the term's
// slug or path, then `page/<n>` from page 2; and `term`, the term's entry
// of its taxonomy's collection, `page`, from 1, `posts`, the posts the page
// lists, each { entry, url } as a list's, `pager`, the pager's data
// (pagerOf()), null for a term whose posts fit on one page, `empty`, the
// text for a term with no post, the site's text for a list that matches
// nothing in the term's language (site-texts.js), `taxonomy`, { name, label
// }, the taxonomy's name, its key in a query, and its label in the term's
// language, `settled`, { taxonomy, term }, the taxonomy's name and the
// term's slug, which a presentation that filters leaves out the row of and
// sends with a search, and `list`, what the term's whole list holds, as a
// post list's presentation is given it (wholeListOf()), the same on each of
// its pages: its `type` is null where several types take the taxonomy, its
// `terms` hold each taxonomy any of them takes, the settled one among them
// as any other, and its `search` is the search page's address where any of
// their posts are in the search. A term's posts are those
// of every type that takes the taxonomy, filed under it or a
// term below it, as its feed holds them, in one list through the
// evaluator, newest first where a type has a date, a post without one
// last, else by title, `number` a page; a post of a type without an
// address is listed without a link, as a list lists it. A term with no
// post has its one page, with none. On a site in several languages each
// language has a route of its own, under its prefix, at the taxonomy's
// address in it, whose pages are the terms whose files are in the
// language's folder, each listing the posts in that language alone, its
// texts in it.
export async function termPages(routePattern, { number = TERM_PAGE_POSTS } = {}) {
  const languages = siteLanguages();
  const route = routePattern.replace(/\/$/, '');
  const [name, taxonomy, language] = Object.entries(site.taxonomies)
    .flatMap(([one, declared]) => termLanguages(languages).map((each) => [one, declared, each]))
    .find(([, declared, each]) => termRoute(addressTemplate(declared, each)) === route) ?? [];
  if (!taxonomy) throw new Error(`Konzilo: no taxonomy of the site description has its terms' pages at ${routePattern}`);
  const entries = await getCollection(taxonomy.collection);
  const template = addressTemplate(taxonomy, language);
  // Each post of every type that takes the taxonomy, in the route's language, by an id of its own
  // among them all, its collection's and its entry's.
  const byId = new Map();
  for (const typeName of taxonomy.types) {
    const type = site.types[typeName];
    for (const entry of await getCollection(type.collection)) {
      if (language !== null && entryLanguage(entry.id, languages) !== language) continue;
      byId.set(`${type.collection}/${entry.id}`, { entry, typeName, post: { ...listablePost(entry, type), id: `${type.collection}/${entry.id}` } });
    }
  }
  const listable = [...byId.values()].map(({ post }) => post);
  const dated = taxonomy.types.some((typeName) => site.types[typeName].fields.includes('date'));
  const shown = language ?? languageOf(null);
  const empty = textsIn(shown?.locale ?? null).emptyList;
  const label = labelIn(describedSite().taxonomies[name].label, shown?.locale ?? describedSite().language);
  const paths = [];
  for (const { entry, path, address } of termsWithPages(taxonomy, entries, language)) {
    const slug = entryName(entry.id, languages);
    const param = template.includes('{slug}') ? slug : path;
    const query = {
      type: null,
      include: { [name]: [entry.id, ...termsBelow(entry, entries)].map((id) => entryName(id, languages)) },
      exclude: {},
      where: [],
      ...(dated ? { order: 'date', direction: 'descending', orderType: 'date' } : { order: 'title', direction: 'ascending', orderType: undefined }),
      offset: 0,
      number,
      leaveOutThis: false,
      leaveOutShown: false,
    };
    const count = pageCount(query, listable, { locale: site.locale, timeZone: site.timeZone });
    const list = await wholeListOf(query, wholeList(query, listable, { locale: site.locale, timeZone: site.timeZone }), shown, taxonomy.types);
    const told = { taxonomy: { name, label }, settled: { taxonomy: name, term: slug }, list };
    for (let page = 1; page <= count; page += 1) {
      const posts = await Promise.all(evaluate(query, listable, { locale: site.locale, timeZone: site.timeZone, page }).map(({ id }) => listedEntry(byId.get(id))));
      paths.push({
        params: { term: page === 1 ? param : `${param}/page/${page}` },
        props: { term: entry, page, posts, pager: count > 1 ? pagerOf(address, page, count, shown?.locale ?? undefined) : null, empty, ...told },
      });
    }
  }
  return paths;
}

// A listed post, { entry, typeName }, as a list gives it: { entry, url,
// documents }, its address below the site's base, or null for a type without
// one, and its documents (documentsOf()).
async function listedEntry({ entry, typeName }) {
  const base = import.meta.env.BASE_URL.replace(/\/$/, '');
  const address = entryAddress(describedSite().types[typeName], entry, siteLanguages());
  return { entry, url: address === null ? null : `${base}${address}`, documents: await documentsOf(entry) };
}

// A list's settings, read and checked as the build checks a content file's:
// a list in a body `within` what holds it (withinOf()), a template's own list,
// without, as its code asks for it.
function settingsOf(given, post, { within } = {}) {
  const problems = [];
  for (const [name, value] of Object.entries(given)) {
    const setting = attributes[name];
    if (!setting) continue;
    const fits = setting.type === 'string' ? typeof value === 'string' : setting.type === 'integer' ? Number.isInteger(value) : typeof value === 'boolean';
    const allowed = fits && (!setting.values || setting.values.includes(value)) && (!setting.pattern || new RegExp(setting.pattern).test(String(value)));
    if (!allowed) problems.push(`the site cannot list by the setting ${JSON.stringify(name)} with the value ${JSON.stringify(value)}`);
  }
  const read = problems.length > 0 ? { problems } : readPostList(given, site.lists, { attributes, side: 'file', within });
  if (read.problems.length > 0) throw new Error(`a post list${post ? ` in ${post.collection}/${post.id}` : ''}: ${read.problems.map(british).join('; ')}`);
  return read;
}

// The posts a query lists on page `page`, each joining `shown`, as { posts,
// pages, list }: `pages`, with `counting`, how many pages the list fills,
// else 1; `list`, with `whole`, what the whole list holds
// (wholeListOf()), else undefined.
async function listed(query, { post, shown, page = 1, counting = false, whole = false }) {
  const type = site.types[query.type];
  const languages = siteLanguages();
  const language = languageOf(post);
  const entries = (await getCollection(type.collection)).filter((entry) => languages.length <= 1 || entryLanguage(entry.id, languages) === language);
  const byId = new Map(entries.map((entry) => [entry.id, entry]));
  const current = post ? currentPost(post) : null;
  if (!shown.has(query.type)) shown.set(query.type, new Set());
  const seen = shown.get(query.type);
  const listable = entries.map((entry) => listablePost(entry, type));
  const declared = describedSite().types[query.type];
  const related = query.order === 'related' ? { points: relatedPoints(declared), halfLife: await halfLife() } : {};
  const options = { current, shown: seen, locale: site.locale, timeZone: site.timeZone, ...related };
  const pages = counting ? pageCount(query, listable, options) : 1;
  const posts = evaluate(query, listable, { ...options, page });
  const list = whole ? await wholeListOf(query, wholeList(query, listable, options), language) : undefined;
  for (const one of posts) seen.add(one.id);
  const base = import.meta.env.BASE_URL.endsWith('/') ? import.meta.env.BASE_URL.slice(0, -1) : import.meta.env.BASE_URL;
  // An entry's id is its path in the collection, which a hierarchical type's
  // address takes as `{path}`, in its language's folder on a site
  // in several languages, whose prefix its address takes.
  return {
    posts: await Promise.all(posts.map(async ({ id }) => {
      const address = entryAddress(declared, byId.get(id), languages);
      return { entry: byId.get(id), url: address === null ? null : `${base}${address}`, documents: await documentsOf(byId.get(id)) };
    })),
    pages,
    list,
  };
}

// What the whole of a list holds, over all its pages, after its offset and
// what it leaves out, from wholeList() of ../post-lists.js, `counted`, in
// `language`, the page's, of the posts of `types`, the query's type or each
// type a term's page lists, as a presentation is given it:
//
//   { type: { name, label, plural },
//     number,
//     total,
//     terms: { <taxonomy>: [{ id, name, count, url }] },
//     search }
//
// The type's name, and its label and plural in the language, or null for
// several types. How many posts one page of the list shows, as the query
// asks for them, its `number`, whether or not it matches as many. How many
// posts the list matches. For each taxonomy the
// types take, by its name, which is the taxonomy's key in a query, in a
// filter's row and on the search page, the terms those posts hold: each by
// its ID, its slug, its name in the language, how many of the posts hold
// it, and its page's address below the site's base, or null for a term
// without one, as every term of a taxonomy without an address is; most
// posts first, then by name. A term whose file the site has not got is
// left out. `search`: the address of the search page in the language, below
// the site's base, or null for a site without search and where none of the
// types' posts are in it.
async function wholeListOf(query, counted, language, types = [query.type]) {
  const described = describedSite();
  const languages = siteLanguages();
  const locale = language?.locale ?? described.language;
  const collator = new Intl.Collator(language?.tag ?? site.locale, { numeric: true });
  const base = import.meta.env.BASE_URL.replace(/\/$/, '');
  const shownIn = language ?? languages[0] ?? null;
  const terms = {};
  for (const name of new Set(types.flatMap((one) => site.types[one].terms.map(({ taxonomy }) => taxonomy)))) {
    const taxonomy = described.taxonomies[name];
    // The terms in the language, by their slugs, as the posts hold them (listablePost()).
    const entries = (await getCollection(taxonomy.collection)).filter((entry) => languages.length <= 1 || entryLanguage(entry.id, languages) === shownIn);
    const bySlug = new Map(entries.map((entry) => [entryName(entry.id, languages), entry]));
    const pages = new Map(termsWithPages(taxonomy, entries, languages.length > 1 ? shownIn : null).map(({ entry, address }) => [entryName(entry.id, languages), `${base}${address}`]));
    terms[name] = (counted.terms[name] ?? [])
      .filter(({ id }) => bySlug.has(id))
      .map(({ id, count }) => ({ id, name: bySlug.get(id).data.name, count, url: pages.get(id) ?? null }))
      .sort((a, b) => b.count - a.count || collator.compare(a.name, b.name));
  }
  const searched = described.search !== null && types.some((one) => described.types[one].search);
  const prefix = languages.length > 1 ? `/${(language ?? languages[0]).prefix}` : '';
  const [only] = types.length === 1 ? types : [];
  return {
    type: only === undefined ? null : { name: only, label: labelIn(described.types[only].label, locale), plural: labelIn(described.types[only].plural, locale) },
    number: query.number,
    total: counted.total,
    terms,
    search: searched ? `${base}${prefix}${unprefixedSearch(described.search, language ?? languages[0] ?? null)}` : null,
  };
}

// The settings group of related posts (format/settings-groups.json).
const RELATED = 'related';

// The days in which a related post's freshness halves, as the site settings
// give them, the main language's, which every language shares: null with
// freshness switched off, and the group's defaults where the settings have
// none.
async function halfLife() {
  const group = coreSettingsGroups().find(({ name }) => name === RELATED);
  const defaults = Object.fromEntries(group.settings.map((setting) => [setting.name, setting.default]));
  const { freshness, halfLife: days } = { ...defaults, ...(await siteSettings())?.[RELATED] };
  return freshness ? days : null;
}

// The type of an entry's collection, as [name, type], or [].
function typeOf(entry) {
  return Object.entries(site.types).find(([, one]) => one.collection === entry.collection) ?? [];
}

// What holds a list in the body of `post`, as readPostList() takes `within`:
// the name of the post's type, or NOT_FOUND in the 404 page, which holds no
// terms; nothing outside a post.
function withinOf(post) {
  if (!post) return undefined;
  return post.collection === NOT_FOUND ? NOT_FOUND : typeOf(post)[0];
}

// The public address of the post an entry is, from the site's root, in its
// language, or null for a type without one.
function addressOf(entry) {
  const [name] = typeOf(entry);
  return name ? entryAddress(describedSite().types[name], entry, siteLanguages()) : null;
}

// The language of the post a list sits in, or the main language's outside
// a post; null on a site that declares none.
function languageOf(post) {
  const languages = siteLanguages();
  return post ? entryLanguage(post.id, languages) : (languages[0] ?? null);
}

// The post a list sits in, as the evaluator takes it, with its type.
function currentPost(entry) {
  const [name, type] = typeOf(entry);
  return name ? { type: name, ...listablePost(entry, type) } : null;
}

// An entry as the evaluator takes a listable post: its slug, its title, its
// content file, its terms by taxonomy and the fields a list filters on and
// orders by. A term is its slug, within its language's folder on a site in
// several languages, as a list in a post in that language names it; a field
// of the type `post` the content files of the posts it chooses, as a list's
// condition names one (ADR 0088).
function listablePost(entry, type) {
  const languages = siteLanguages();
  const choices = new Set(type.choices ?? []);
  return {
    id: entry.id,
    title: entry.data.title,
    file: fileOfEntry(type, entry.id, languages),
    terms: Object.fromEntries(type.terms.map(({ field, taxonomy }) => [taxonomy, (entry.data[field] ?? []).map((reference) => entryName(reference.id, languages))])),
    fields: Object.fromEntries(type.fields.map((field) => [field, choices.has(field) ? [entry.data[field] ?? []].flat().map(({ file }) => file) : entry.data[field]])),
  };
}
