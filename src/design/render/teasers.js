// The presentations of a post list (docs/spec/directives.md, ::post-list): what the Konzilo core hands a presentation,
// `{ posts, options, empty, pager }`, each post `{ entry, url }`, and, from a version of the core that gives it, `list`,
// what the list is of, `{ type: { name, label, plural }, total, terms: { <taxonomy>: [{ id, name, count, url }] }, search }`,
// drawn as teaser cards, or in `rows` as Content Loop's rows. A term's page calls a presentation itself, with
// `settled: { taxonomy, term }`, the term it lists.
//
// Plain JavaScript with no import of Astro's or the core's: the presentation's component hands it Astro's getEntry() and
// getImage() (Cards.astro, Featured.astro, Filtered.astro, Rows.astro), and the tests their own.
import { isPlace, masterWidths, ratioFrom, teaserPictures } from '../images.js';
import presentations from '../../format/konzilo-components/presentations.json' with { type: 'json' };
import { iconHtml } from '../directives/icons.js';
import { surfaceOf } from '../directives/surfaces.js';
import { countText } from '../words.js';
import { FILTER_GROUPS, FILTER_VALUES, filterKeys, itemMatches } from './visitor-filters.js';
import { fileWords } from './content-loop.js';
import { escapeText, tag, voidTag } from './html.js';
import { withMark } from './render.js';

// The presentations Konzilo draws, by their names.
export const PRESENTATIONS = Object.freeze(Object.keys(presentations));

// A post's own words for a teaser, as the core's ownSummary() reads them: its excerpt, else its teaser's text, else its
// standfirst, its white space collapsed.
export function ownSummary(data = {}) {
  const found = [data.excerpt, data.teaser?.text, data.standfirst].find((one) => typeof one === 'string' && one.trim() !== '');
  return (found ?? '').replace(/\s+/g, ' ').trim();
}

// The collections of the core's built-in taxonomies, by their names.
const COLLECTIONS = Object.freeze({ category: 'categories', topics: 'topics', authors: 'authors' });
const isReference = (value) => !!value && typeof value === 'object' && typeof value.id === 'string' && typeof value.collection === 'string';

/**
 * A post's terms of a taxonomy, as references `{ collection, id }`: the field of the taxonomy's name, as the core's
 * article holds its category, topics and authors, or else every reference to the taxonomy's collection in the post.
 * @param {{ data?: object }} entry
 * @param {string} taxonomy
 */
export function termsOf(entry, taxonomy) {
  const own = entry?.data?.[taxonomy];
  if (Array.isArray(own) && own.length > 0 && own.every(isReference)) return own;
  const collection = COLLECTIONS[taxonomy] ?? taxonomy;
  return Object.values(entry?.data ?? {}).filter(Array.isArray).flat().filter((value) => isReference(value) && value.collection === collection);
}

// A term's name: from the core's `list` where it gives the taxonomy's terms, else from the term's entry.
async function termName(reference, taxonomy, { list, getEntry }) {
  const listed = list?.terms?.[taxonomy]?.find((term) => term.id === reference.id);
  if (listed?.name) return listed.name;
  const entry = getEntry ? await getEntry(reference) : null;
  return entry?.data?.name ?? reference.id;
}

/**
 * The picture a post shows as its teaser: the teaser's image, or else its featured image.
 * @param {object | undefined} entry The post's entry.
 */
export const teaserImageOf = (entry) => entry?.data?.teaser?.image ?? entry?.data?.image;

/**
 * The picture a post shows at the start of its row in `rows` (issue #45): its teaser picture, or else its first
 * document's cover, as the core hands it with the post, `{ src, alt }`, which a row draws whole; `{ image: undefined }`
 * where it has neither.
 * @param {{ entry?: object, documents?: { cover?: { src: object, alt?: string } | null }[] }} post
 * @returns {{ image: object | undefined, cover: boolean }}
 */
export function rowImageOf({ entry, documents } = {}) {
  const own = teaserImageOf(entry);
  if (own?.src) return { image: own, cover: false };
  const cover = Array.isArray(documents) ? documents[0]?.cover : undefined;
  return cover?.src ? { image: cover, cover: true } : { image: undefined, cover: false };
}

/**
 * A post's image's width over its height, from the master Astro's image import gives, or undefined where it is not known,
 * as for an image given by its address.
 * @param {{ src?: { width?: number, height?: number } | string } | undefined} image
 */
export function ratioOf(image) {
  const { width, height } = typeof image?.src === 'object' && image.src ? image.src : {};
  return ratioFrom(width, height);
}

// A post's picture as the attributes of its <img>, for a teaser or an opening: made by Astro's getImage() from the
// post's image in the widths and with the sizes of where the design draws it (`drawn`, as src/konzilo/images.js gives
// them), each width by the core's rule against its master's width (masterWidths()), or as given; null for none.
export async function postPicture(image, drawn, getImage) {
  if (!image?.src) return null;
  const alt = image.alt ?? '';
  if (typeof image.src === 'string' || !getImage || !drawn) return { src: String(image.src?.src ?? image.src), alt };
  const made = await getImage({ src: image.src, widths: masterWidths(drawn.widths, image.src.width), sizes: drawn.sizes });
  return {
    src: made.src,
    srcset: made.srcSet?.attribute || undefined,
    sizes: drawn.sizes,
    width: made.attributes?.width,
    height: made.attributes?.height,
    alt,
    loading: 'lazy',
    decoding: 'async',
  };
}

/**
 * A post as a teaser: its address, its teaser headline, its own words, its label, the category's name or else its
 * eyebrow, its picture, the teaser's image or else its featured image, and its terms by taxonomy.
 * @param {{ entry: object, url: string | null }} post
 * @param {object} [options] `list`, `getEntry` and `getImage` as the presentation has them; `picture`, the widths and sizes
 *   its picture is made in, `{ widths, sizes }` as teaserPictures() gives them; `taxonomies`, the taxonomies whose terms the
 *   teaser carries; `pictured` false for a teaser with no picture, as a row of `rows` without pictures, whose image is
 *   then not read, since Astro's build keeps an image's original file wherever its address is read; `image`, the picture
 *   it shows where it is not its teaser image, as rowImageOf() gives it, a cover marked `cover` on its picture.
 */
export async function teaserOf({ entry, url, documents }, { list, getEntry, getImage, picture, taxonomies = [], pictured = true, image } = {}) {
  const data = entry?.data ?? {};
  const shown = image ?? { image: teaserImageOf(entry), cover: false };
  const made = pictured ? await postPicture(shown.image, picture, getImage) : null;
  const [category] = termsOf(entry, 'category');
  const label = category ? await termName(category, 'category', { list, getEntry }) : (typeof data.eyebrow === 'string' && data.eyebrow.trim() ? data.eyebrow : undefined);
  return {
    href: url ?? null,
    headline: data.teaser?.headline ?? data.headline ?? data.title ?? '',
    text: ownSummary(data),
    label,
    picture: made && shown.cover ? { ...made, cover: true } : made,
    terms: Object.fromEntries(taxonomies.map((taxonomy) => [taxonomy, termsOf(entry, taxonomy).map((reference) => reference.id)])),
    documents: rowDocuments(documents),
  };
}

/**
 * The documents a post names, as a row draws them (issue #45): from what the core hands with each post in a list,
 * `documents`, each as its documentOf() gives it, in its order, each `{ href, title, type, size }`, its address, its
 * title, the core's word for its type and its size as a visitor reads it, `sizeText`. None where the core hands none, as
 * a core before Konzilo's documents, or a post that names none.
 * @param {{ address: string, title: string, type: string, sizeText: string }[] | undefined} documents
 */
export function rowDocuments(documents) {
  if (!Array.isArray(documents)) return [];
  return documents.filter((one) => typeof one?.address === 'string' && one.address !== '')
    .map(({ address, title, type, sizeText }) => ({ href: address, title: String(title ?? ''), type: String(type ?? ''), size: String(sizeText ?? '') }));
}


/**
 * The documents of a row as a list of links (issue #45), each straight to its file, with its title and, in
 * `.kz-content-file`, its type and size inside the link, so that its accessible name says it is a file; none for none.
 * @param {{ href: string, title: string, type: string, size: string }[]} documents As rowDocuments() gives them.
 */
export function documentsHtml(documents = []) {
  if (documents.length === 0) return '';
  return tag('ul', { class: 'kz-content-documents', 'data-konzilo-type': 'small', role: 'list' }, documents.map((document) => tag('li', {},
    tag('a', { class: 'kz-content-document', href: document.href },
      tag('span', { class: 'kz-content-document-title' }, escapeText(document.title)),
      fileWords(document) ? ` ${tag('span', { class: 'kz-content-file' }, escapeText(fileWords(document)))}` : ''))));
}

/**
 * A teaser card, a link as a whole where the post has an address (directives.md, ::post-list).
 * @param {object} teaser As teaserOf() gives it.
 * @param {{ ground?: string, type?: string, values?: object, body?: boolean }} [options] The Surface around it, its
 *   heading's type, attributes of its own, and whether its words stand together in `div.kz-card-body`, as beside its
 *   picture in a list that asked for one post (issue #17).
 */
export function teaserCard(teaser, { ground, type = 'heading-5', values = {}, body = false } = {}) {
  const linked = typeof teaser.href === 'string';
  const words = [
    teaser.label ? tag('p', { class: 'kz-card-eyebrow', 'data-konzilo-type': 'label' }, escapeText(teaser.label)) : '',
    tag('h3', { class: 'kz-card-heading', 'data-konzilo-type': type }, linked ? tag('a', { class: 'kz-card-link', href: teaser.href }, escapeText(teaser.headline)) : escapeText(teaser.headline)),
    teaser.text ? tag('p', { class: 'kz-card-text', 'data-konzilo-type': 'small' }, escapeText(teaser.text)) : '',
  ];
  return tag('article', { class: 'kz-card', 'data-konzilo-surface': linked ? surfaceOf('link-card', ground) : undefined, ...values },
    teaser.picture ? voidTag('img', { class: 'kz-card-picture', ...teaser.picture }) : '',
    body ? tag('div', { class: 'kz-card-body' }, ...words) : words);
}

/**
 * A post's date, its `date` as its content collection holds it, a Date, or its text where a test or a template hands one;
 * null where it has none that reads as a moment.
 * @param {object | undefined} entry The post's entry.
 * @returns {Date | null}
 */
export function dateOf(entry) {
  const given = entry?.data?.date;
  const date = given instanceof Date ? given : typeof given === 'string' && given !== '' ? new Date(given) : null;
  return date && !Number.isNaN(date.getTime()) ? date : null;
}

// One line of Content Row's metadata, as ContentMetadata.astro writes it: `place` 1 over the heading, 2 under it.
const metaLine = (place, item) => tag('p', { class: 'kz-content-meta', 'data-konzilo-type': 'label', 'data-konzilo-meta': String(place), 'data-konzilo-separator': 'dot' }, item);

/**
 * A teaser as a row of `rows` (directives.md, `presentation="rows"`), in Content Row's markup, as ContentRow.astro writes
 * it from the same parts, so that what styles Content Loop's rows styles these: where the list asks for pictures, the
 * picture first, linked as the heading is but hidden from a screen reader, or Content Row's plate where the post has
 * none; then its label, its headline as the row's link, its date in the site's words and its text. A post with no
 * address is a row with no link.
 * @param {object} teaser As teaserOf() gives it.
 * @param {{ date?: Date | null, pictures?: boolean, dateText: (date: Date) => string }} options `dateText` writes a date
 *   as a visitor reads it.
 */
export function teaserRow(teaser, { date = null, pictures = false, dateText }) {
  const linked = typeof teaser.href === 'string';
  const image = teaser.picture ? voidTag('img', { src: teaser.picture.src, srcset: teaser.picture.srcset, sizes: teaser.picture.sizes, width: teaser.picture.width, height: teaser.picture.height, alt: '', loading: teaser.picture.loading ?? 'lazy', decoding: teaser.picture.decoding }) : '';
  // A document's cover is drawn whole, at its own proportions (issue #45).
  const cover = teaser.picture?.cover ? '' : undefined;
  let picture = '';
  if (pictures && !image) picture = tag('div', { class: 'kz-content-picture', 'data-konzilo-placeholder': '', 'aria-hidden': 'true' });
  else if (pictures) picture = linked ? tag('a', { class: 'kz-content-picture', href: teaser.href, 'aria-hidden': 'true', tabindex: '-1', 'data-konzilo-cover': cover }, image) : tag('div', { class: 'kz-content-picture', 'aria-hidden': 'true', 'data-konzilo-cover': cover }, image);
  return tag('article', { class: 'kz-content-row', 'data-konzilo-image-ratio': '3:2' }, picture,
    tag('div', { class: 'kz-content-body' },
      teaser.label ? metaLine(1, tag('span', { class: 'kz-content-meta-item' }, escapeText(teaser.label))) : '',
      tag('h3', { class: 'kz-content-heading', 'data-konzilo-type': 'heading-5' }, linked ? tag('a', { class: 'kz-content-link', href: teaser.href }, escapeText(teaser.headline)) : escapeText(teaser.headline)),
      date ? metaLine(2, tag('span', { class: 'kz-content-meta-item', 'data-konzilo-meta-kind': 'date' }, tag('time', { datetime: date.toISOString() }, escapeText(dateText(date))))) : '',
      teaser.text ? tag('p', { class: 'kz-content-text', 'data-konzilo-type': 'small' }, escapeText(teaser.text)) : '',
      documentsHtml(teaser.documents)));
}

/**
 * A list of rows (directives.md, `presentation="rows"`): Content Row's list, each teaser a row, and, where the list is
 * grouped by year, `group` `'year'`, Content Loop's group label before the first row of each year, the year of each
 * post's date in the site's time zone, `timeZone`, UTC where none is given, as the core writes a post's date, in the
 * order the list hands them, so a list by date, latest first, reads its years latest first (issues #45 and #55). A post
 * with no date starts no label, nor ends its year's. presentationHtml() groups only a list whose years each stand
 * together (yearsTogether()).
 * @param {object[]} teasers As teaserOf() gives them.
 * @param {{ dates: (Date | null)[], pictures?: boolean, words: object, group?: 'year', timeZone?: string }} options
 */
export function rowsHtml(teasers, { dates, pictures = false, dateText, group, timeZone = 'UTC' }) {
  const yearOf = yearIn(timeZone);
  let last;
  return tag('ul', { class: 'kz-content-items kz-content-rows', role: 'list' }, teasers.map((teaser, at) => {
    const year = group === 'year' && dates[at] ? yearOf(dates[at]) : undefined;
    const label = year && year !== last ? tag('li', { class: 'kz-content-group', 'data-konzilo-content-group': year, 'data-konzilo-type': 'small' }, tag('span', {}, year)) : '';
    // A post with no date leaves the year before it open, so the next post of that year takes no second label.
    if (year) last = year;
    return label + tag('li', { class: 'kz-content-item' }, teaserRow(teaser, { date: dates[at], pictures, dateText }));
  }));
}

// The values of a list's option `group`, by which `rows` groups its rows (issue #45).
export const ROW_GROUPS = Object.freeze(['year']);

// A date's year in the time zone `timeZone`, as a text of digits: the year a visitor there reads it in.
function yearIn(timeZone) {
  const format = new Intl.DateTimeFormat('en', { year: 'numeric', timeZone });
  return (date) => format.format(date);
}

/**
 * Whether the years of a list's posts each stand together, as in a list ordered by date, newest or oldest first: no year
 * comes back after another, the posts with no date passed over, each year in the site's time zone, `timeZone`, UTC where
 * none is given. The core hands a presentation no order of its list, so the years tell it; a list by title, whose years
 * come and go, would label a year twice (issue #45).
 * @param {(Date | null)[]} dates
 * @param {string} [timeZone]
 */
export function yearsTogether(dates, timeZone = 'UTC') {
  const years = dates.filter(Boolean).map(yearIn(timeZone));
  const seen = new Set();
  return years.every((year, at) => {
    if (at > 0 && year === years[at - 1]) return true;
    if (seen.has(year)) return false;
    seen.add(year);
    return true;
  });
}

// Whether a list asks for its rows' pictures: the option `pictures`, a toggle, as the core hands it, true, or its text.
const asksForPictures = (options) => options?.pictures === true || options?.pictures === 'true';

/**
 * The core's pager from its data, as its Pager.astro writes it: nothing for a list of one page.
 * @param {{ label: string, items: object[], previous: object | null, next: object | null } | null} pager
 */
export function pagerHtml(pager) {
  if (!pager || !(pager.items?.length > 1)) return '';
  return tag('nav', { class: 'kz-pager', 'aria-label': pager.label },
    tag('ul', {},
      pager.previous ? tag('li', { class: 'kz-pager-previous' }, tag('a', { href: pager.previous.url, rel: 'prev' }, escapeText(pager.previous.label))) : '',
      pager.items.map((item) => (item.gap
        ? '<li class="kz-pager-gap" aria-hidden="true">…</li>'
        : tag('li', {}, tag('a', { href: item.url, 'aria-label': item.label, 'aria-current': item.current ? 'page' : undefined }, String(item.number))))),
      pager.next ? tag('li', { class: 'kz-pager-next' }, tag('a', { href: pager.next.url, rel: 'next' }, escapeText(pager.next.label))) : ''));
}

// ---------- filtered ----------

/**
 * The rows a filtered list has, in the fixed order a site writes them whatever order they are given in: the category,
 * the topics, any other taxonomy in the order given, and search last (directives.md, `presentation="filtered"`). A list
 * placed with no rows chosen has one row of topics. A row the page settles is left out.
 * @param {string | undefined} filters The option `filters`, the rows' names apart by spaces.
 * @param {{ taxonomy: string } | undefined} settled
 * @returns {{ taxonomies: string[], search: boolean }}
 */
export function filterRowsOf(filters, settled) {
  const asked = [...new Set(String(filters ?? '').split(/\s+/).filter(Boolean))];
  const chosen = asked.length ? asked : ['topics'];
  const taxonomies = chosen.filter((name) => name !== 'search');
  const order = (name) => (name === 'category' ? 0 : name === 'topics' ? 1 : 2);
  return {
    taxonomies: taxonomies.map((name, at) => ({ name, at })).sort((a, b) => order(a.name) - order(b.name) || a.at - b.at)
      .map(({ name }) => name).filter((name) => name !== settled?.taxonomy),
    search: chosen.includes('search'),
  };
}

// A row's terms: the core's, over every post the list matches, where it gives them; else those of the posts on the
// page, with their names. The terms with the most posts first, then by name, at most FILTER_VALUES.
async function rowTerms(taxonomy, posts, { list, getEntry }) {
  let terms = list?.terms?.[taxonomy];
  if (!Array.isArray(terms)) {
    const counted = new Map();
    for (const { entry } of posts) {
      for (const reference of termsOf(entry, taxonomy)) {
        const known = counted.get(reference.id) ?? { id: reference.id, reference, count: 0 };
        known.count += 1;
        counted.set(reference.id, known);
      }
    }
    terms = await Promise.all([...counted.values()].map(async (term) => ({ id: term.id, count: term.count, name: await termName(term.reference, taxonomy, { getEntry }) })));
  }
  return [...terms].sort((a, b) => (b.count ?? 0) - (a.count ?? 0) || String(a.name).localeCompare(String(b.name))).slice(0, FILTER_VALUES);
}

// The list's type: the core's `list`, else the site's `types` in the page's context, by the posts' collection.
function typeOf(posts, list, ctx) {
  if (list?.type?.name) return list.type;
  const collection = posts[0]?.entry?.collection;
  return collection ? ctx.types?.[collection] ?? null : null;
}

async function filtered(posts, teasers, { ctx, options, list, settled }) {
  const { words } = ctx;
  const rows = filterRowsOf(options.filters, settled);
  if (rows.taxonomies.length > FILTER_GROUPS) {
    ctx.warn(`a filtered list filters by at most ${FILTER_GROUPS} rows of pills, and it was given ${rows.taxonomies.join(', ')}: it shows the first ${FILTER_GROUPS}`);
    rows.taxonomies.length = FILTER_GROUPS;
  }
  const groups = (await Promise.all(rows.taxonomies.map(async (taxonomy) => ({
    taxonomy,
    legend: words.taxonomies[taxonomy] ?? taxonomy.charAt(0).toUpperCase() + taxonomy.slice(1),
    terms: await rowTerms(taxonomy, posts, { list, getEntry: options.getEntry }),
  })))).filter((group) => group.terms.length > 0);
  const keys = filterKeys(groups.map((group) => ({ name: group.taxonomy, options: group.terms.map((term) => ({ value: term.id })) })));
  const id = ctx.id('posts');
  const type = typeOf(posts, list, ctx);
  const action = typeof list?.search === 'string' ? list.search : list?.search?.url ?? list?.search?.address ?? ctx.search;
  const search = rows.search && typeof action === 'string' && action !== '';
  if (rows.search && !search) ctx.warn('a filtered list has a search row, but neither the core nor designPage(Astro, { search }) gives the site\'s search page: it is left out');
  // With a search row, what the list settles, its type, and what the page settles, its term, go with a search.
  const hidden = search ? [['type', type?.name], ...(settled ? [[settled.taxonomy, settled.term]] : [])].filter(([, value]) => value) : [];
  const total = Number.isInteger(list?.total) ? list.total : posts.length;
  const nouns = { label: type?.label ?? type?.plural ?? words.post, plural: type?.plural ?? words.posts };
  return tag('form', { class: 'kz-visitor-filters', role: 'search', method: 'get', action: search ? action : '' },
    hidden.map(([name, value]) => voidTag('input', { type: 'hidden', name, value })),
    tag('div', { class: 'kz-visitor-filter-panel' },
      groups.map((group) => tag('fieldset', { class: 'kz-visitor-filter-group' }, `<legend>${escapeText(group.legend)}</legend>`,
        tag('div', { class: 'kz-visitor-filter-toggles' }, group.terms.map((term) => tag('label', { class: 'kz-pill' },
          voidTag('input', { type: 'checkbox', name: group.taxonomy, value: term.id, 'aria-controls': id, 'data-konzilo-match': keys.get(group.taxonomy).get(term.id) }),
          escapeText(term.name)))))),
      search ? tag('div', { class: 'kz-field kz-visitor-filter-search' },
        tag('label', { class: 'kz-field-label', for: `${id}-search` }, escapeText(words.search)),
        tag('div', { class: 'kz-visitor-filter-input' }, iconHtml('search'), voidTag('input', { class: 'kz-field-control', id: `${id}-search`, name: 'q', type: 'search' }))) : '',
      tag('button', { class: 'kz-button kz-visitor-filter-submit', type: 'submit', 'data-konzilo-variant': 'outline' }, escapeText(search ? words.search : words.show))),
    tag('p', { class: 'kz-visitor-filter-count', 'data-konzilo-type': 'small' }, escapeText(countText(words, teasers.length, total, nouns))))
    + tag('div', { class: 'kz-card-grid kz-cards', id }, teasers.map((teaser) => teaserCard(teaser, {
      ground: ctx.ground,
      values: { 'data-konzilo-item': '', 'data-konzilo-matches': itemMatches(keys, teaser.terms) || undefined },
    })));
}

/**
 * The number of posts a list asked for (issue #17): the core's `list.number`, how many posts one page of the list shows,
 * the number asked for rather than found, which Konzilo 0.15.0 hands every presentation (issue #53). Where a core hands
 * none, a guess from its `list`, its total over every page after its offset and what it leaves out, and its pager: on a
 * page with a next, as many as it shows; on a later last page, what the pages before it showed each; and on its only
 * page, as many as it shows where the list matches more. Undefined where nothing tells it, as where a core without
 * `list.number` shows every post a list matches on one page.
 * @param {{ posts?: object[], list?: { number?: number, total?: number }, pager?: object | null }} props
 * @returns {number | undefined}
 */
export function numberAsked({ posts = [], list, pager } = {}) {
  const given = list?.number;
  if (Number.isInteger(given) && given >= 1) return given;
  const total = list?.total;
  if (!Number.isInteger(total) || posts.length === 0) return undefined;
  if (pager?.next) return posts.length;
  const page = pager?.items?.find((item) => item.current)?.number ?? 1;
  if (page > 1) {
    const each = (total - posts.length) / (page - 1);
    return Number.isInteger(each) && each >= posts.length ? each : undefined;
  }
  return total > posts.length ? posts.length : undefined;
}

/**
 * Whether a list found one post in all (issue #59): the core's `list.total`, every post the list matches over its pages,
 * is one; and where a core hands no total, the list has one page, so the post it shows is every post it found.
 * @param {{ list?: { total?: number }, pager?: { items?: object[] } | null }} props
 * @returns {boolean}
 */
export function foundOne({ list, pager } = {}) {
  const total = list?.total;
  if (Number.isInteger(total)) return total === 1;
  return !(pager?.items?.length > 1);
}

/**
 * A post list as a presentation of this package's draws it: one root, `div.kz-post-list`, with the pager, where the
 * list has pages, after its cards, and the list's text in place of them where it matches nothing.
 * @param {'cards' | 'featured' | 'filtered' | 'rows'} name
 * @param {object} props What the core hands the presentation: `posts`, `options`, `empty`, `pager`, `list`,
 *   `settled`, `place`, where the part around the list says where it stands (isPlace()), and, in the live preview,
 *   `data-konzilo-block`. A list that shows one post, since it asked for one (numberAsked(), issue #17) or found one
 *   (foundOne(), issue #59), draws it across its row in `cards` and `featured`.
 * @param {object} ctx The page's context.
 * @param {{ getEntry?: Function, getImage?: Function }} [astro] Astro's getEntry() and getImage().
 * @returns {Promise<string>}
 */
export async function presentationHtml(name, props, ctx, { getEntry, getImage } = {}) {
  if (!PRESENTATIONS.includes(name)) throw new Error(`Konzilo has no presentation ${name}; it has ${PRESENTATIONS.join(', ')}.`);
  const { posts = [], options = {}, empty, pager, list, settled, place: given } = props;
  const block = props['data-konzilo-block'];
  // A list that asked for one post, or found one, in `cards` or `featured`, says so, and draws its teaser across its row,
  // its picture beside its words where the list is wide enough, since nothing stands beside it (issues #17 and #59); a
  // lone teaser on the last of several pages keeps its column, as the cards on the pages before it.
  const one = ['cards', 'featured'].includes(name) && posts.length === 1 && (numberAsked(props) === 1 || foundOne(props));
  const root = (...content) => withMark(tag('div', { class: 'kz-post-list', 'data-konzilo-presentation': name, 'data-konzilo-number': one ? '1' : undefined }, ...content), block);
  if (posts.length === 0) return root(empty ? tag('p', {}, escapeText(empty)) : '');
  // Each teaser's picture as wide as the design draws it in this post-list presentation with so many posts, by its
  // proportions, in the place the part around the list says it stands in, and where none says, or says a place that is
  // none of this package's, the widest place a list stands in (issue #47).
  const known = given === undefined || isPlace(given);
  if (!known) ctx.warn(`a post list's presentation ${name} was given the place ${JSON.stringify(given)}, which is none of this package's: it makes its teasers' pictures for the widest place a list stands in`);
  const place = known ? given : undefined;
  const ratiosOf = () => posts.map((post) => ratioOf(teaserImageOf(post.entry)));
  // A row takes its picture only where the list asks for pictures (issue #12).
  if (name === 'rows') {
    const pictures = asksForPictures(options);
    // Each row's picture, its teaser picture or else its first document's cover, read only where the list asks for
    // pictures (issue #45).
    const shown = pictures ? posts.map(rowImageOf) : [];
    const drawn = pictures ? teaserPictures(ctx.design, name, posts.length, shown.map(({ image }) => ratioOf(image)), { place, covers: shown.map(({ cover }) => cover) }) : [];
    const teasers = await Promise.all(posts.map((post, at) => teaserOf(post, { list, getEntry, getImage, picture: drawn[at], pictured: pictures, image: shown[at] })));
    const asked = options.group;
    const dates = posts.map((post) => dateOf(post.entry));
    let group = ROW_GROUPS.includes(asked) ? asked : undefined;
    if (asked !== undefined && asked !== '' && !group) ctx.warn(`a list of rows groups its rows by ${ROW_GROUPS.join(' or ')}, and it was given group="${asked}": it draws them ungrouped`);
    if (group === 'year' && !yearsTogether(dates, ctx.timeZone)) {
      ctx.warn('a list of rows with group="year" groups its rows only where it is ordered by date, so that each year stands together, and this one is not: it draws them ungrouped');
      group = undefined;
    }
    return root(rowsHtml(teasers, { dates, pictures, dateText: ctx.date, group, timeZone: ctx.timeZone }), pagerHtml(pager));
  }
  const taxonomies = name === 'filtered' ? filterRowsOf(options.filters, settled).taxonomies : [];
  const pictures = teaserPictures(ctx.design, name, posts.length, ratiosOf(), { place, number: one ? 1 : undefined });
  const teasers = await Promise.all(posts.map((post, at) => teaserOf(post, { list, getEntry, getImage, taxonomies, picture: pictures[at] })));
  if (one) {
    const card = teaserCard(teasers[0], { ground: ctx.ground, type: 'heading-3', body: true });
    return root(tag('div', name === 'featured' ? { class: 'kz-featured' } : { class: 'kz-card-grid kz-cards' }, card), pagerHtml(pager));
  }
  if (name === 'featured') {
    return root(tag('div', { class: 'kz-featured' }, teasers.map((teaser, at) => teaserCard(teaser, { ground: ctx.ground, type: at === 0 ? 'heading-3' : 'heading-5' }))), pagerHtml(pager));
  }
  if (name === 'filtered') return root(await filtered(posts, teasers, { ctx, options: { ...options, getEntry }, list, settled }), pagerHtml(pager));
  return root(tag('div', { class: 'kz-card-grid kz-cards' }, teasers.map((teaser) => teaserCard(teaser, { ground: ctx.ground }))), pagerHtml(pager));
}

