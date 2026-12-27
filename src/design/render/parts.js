// The page parts a template places around a body: what stands on a page beside it and no component gives, made from what
// the template has in hand. Plain JavaScript, which the parts' components call (../../astro/page-parts/), as the
// components of a body call their renderer.
//
// - titleBand(): the title and breadcrumbs of a page without a hero, and a term's opening, as a section's head.
// - section(), valueList(), actionsList(), smallPrint(): a section a template writes itself, and what it holds that
//   otherwise only a directive draws, with the markup a :::section in a body gets.
// - pageBody(): a body as bands: a run of loose blocks at its top in a section of its own, the title band first where
//   the body opens with no hero, and the H1 under the hero where the design puts it there.
// - articleOpening(): an article's opening, a Hero of its main image, headline in three parts, standfirst and meta line;
//   openingPicture() makes its main image in the widths and sizes of where the design draws it.
// - articleBody(): an article's body in a Reading Area, its following menu beside it and its interview's questions marked.
// - recommendedReading(): a section of teasers under a heading, and a lone main action to the rest.
//
// A body with two or more tables with a head row, the last of them the core's, has the script that lines up a run of
// tables right after that last table's box or figure (withTableRuns(), table-runs.js), written once by
// whichever of pageBody(), articleBody() and section() reads it first.
import { DECK_LINE, headedLayout, sectionLayout, sectionParts } from '../../format/konzilo-components/section.js';
import { heroAttributes } from './hero-attributes.js';
import { contactOf } from '../directives/cards.js';
import { serviceOf } from '../directives/actions.js';
import { iconHtml } from '../directives/icons.js';
import { escapeAttribute, escapeText, tag, voidTag } from './html.js';
import { breadcrumbsHtml, groupEyebrows, sectionAttributes, sectionPhoto, withBodySizes, withSeriesSizes } from './render.js';
import { allElements, classesOf, hasClass, innerHtml, retagged, textOfHtml, topElements } from './scan.js';
import { postPicture, ratioOf, teaserCard } from './teasers.js';
import { withTableRuns } from './table-runs.js';
import { cornerToCorner, heroPictureOf, imageSizes, portraitPictureOf, seriesPicture } from '../images.js';

const innerOf = innerHtml;

// The mark of what stands in a page's <main> beside its main content, such as the posts related to an article's, which
// the page's Markdown alternate and its printed notes leave out (../../astro/html-to-markdown.js).
export const BESIDE_MARK = 'data-konzilo-beside';
const long = (text) => [...String(text ?? '').replace(/\s+/g, ' ').trim()].length > DECK_LINE;

// ---------- The title band ----------

/**
 * A section's head of its own, for the page's H1: the breadcrumbs, an eyebrow, the title and a deck; and a body under it,
 * read by the section's rules, whose figures and series take the sizes of where the section draws them (withBodySizes()).
 * @param {object} ctx The page's context.
 * @param {{ title?: string, eyebrow?: string, deck?: string, surface?: string, breadcrumbs?: boolean, body?: string, portrait?: object | null, metaLine?: Array }} [options]
 *   `title` the context's by default; `breadcrumbs` false leaves them out; `surface` the band's, the page's by default;
 *   `body` the HTML under the head, as the search page holds the core's search; `portrait` a term's image over the
 *   heading group, as portraitPicture() makes it; `metaLine` the core's metaLine() pieces, under the title.
 */
export function titleBand(ctx, { title = ctx.title, eyebrow, deck, surface, breadcrumbs = true, body = '', portrait = null, metaLine = [] } = {}) {
  if (typeof title !== 'string' || title === '') throw new Error('A title band shows the page\'s title: give it to designPage(Astro, { title }), or as `title`.');
  const grouped = groupEyebrows(String(body ?? '')).trim();
  // Its head is the title and the deck, and everything given it its body.
  const layout = headedLayout(blocksOfHtml(grouped), { deck: Boolean(deck), corners: cornerToCorner(ctx.design) });
  const rest = grouped === '' ? '' : withBodySizes(grouped, ctx, layout);
  return tag('section', { class: 'kz-band kz-section', 'data-konzilo-surface': surface && surface !== 'page' ? surface : undefined },
    tag('div', { class: 'kz-band-content' },
      tag('header', { class: 'kz-section-head' },
        breadcrumbs ? breadcrumbsHtml(ctx) : '',
        portrait ? portraitHtml(portrait, 'term') : '',
        tag('hgroup', { class: 'kz-heading-group' },
          eyebrow ? tag('p', { class: 'kz-heading-group-eyebrow', 'data-konzilo-type': 'label' }, escapeText(eyebrow)) : '',
          tag('h1', { class: 'kz-heading-group-heading', 'data-konzilo-type': 'heading-1' }, escapeText(title)),
          deck ? tag('p', { class: 'kz-heading-group-deck', 'data-konzilo-type': 'lead', 'data-konzilo-deck': long(deck) ? 'long' : undefined }, escapeText(deck)) : ''),
        metaLineHtml(metaLine)),
      rest !== '' ? tag('div', { class: 'kz-section-body kz-body-text' }, rest) : ''));
}

// The collections of the core's built-in taxonomies, by their names.
const TAXONOMIES = Object.freeze({ categories: 'category', topics: 'topics', authors: 'authors' });

/**
 * A term's opening, as a term's page shows it: the breadcrumbs, the term's image as a portrait where it has one, the
 * taxonomy's word as its eyebrow, the term's name as the page's H1 and its description as the deck.
 * @param {object} ctx The page's context.
 * @param {{ term: { collection: string, data: { name: string, description?: string, image?: { src: object | string, alt: string, focalPoint?: { x: number, y: number } } } }, taxonomy?: string, eyebrow?: string, surface?: string, portrait?: object | null }} options
 *   `portrait` the term's image as portraitPicture() makes it; left out, the image's master as it is.
 */
export function termOpening(ctx, { term, taxonomy, eyebrow, surface, portrait }) {
  const name = taxonomy ?? TAXONOMIES[term?.collection] ?? term?.collection;
  return titleBand(ctx, {
    title: term?.data?.name,
    eyebrow: eyebrow ?? ctx.words.taxonomies[name] ?? (name ? name.charAt(0).toUpperCase() + name.slice(1) : undefined),
    deck: term?.data?.description,
    surface,
    portrait: portrait === undefined ? portraitAsGiven(term?.data?.image) : portrait,
  });
}

// ---------- A term's portrait ----------

// A term's image, such as an author's portrait, is drawn round, cropped to cover its square box round its focal point:
// on its term's page over the heading group, PORTRAIT.term rem, and in an article's byline before each author's name,
// PORTRAIT.byline rem (portrait.css). No style may say where the focal point is, so it is written in steps of a tenth,
// `data-konzilo-focal-x` and `data-konzilo-focal-y`, which portrait.css reads; the middle, where a crop starts anyway,
// is left unwritten.
const FOCAL_STEP = 10;
function focalAttributes(focalPoint) {
  const step = (at) => (Number.isFinite(at) ? Math.round(Math.min(1, Math.max(0, at)) * 100 / FOCAL_STEP) * FOCAL_STEP : 50);
  const [x, y] = [step(focalPoint?.x), step(focalPoint?.y)];
  return { 'data-konzilo-focal-x': x === 50 ? undefined : String(x), 'data-konzilo-focal-y': y === 50 ? undefined : String(y) };
}

// A term's image not made by getImage(): its master's address as given, its alt text and its focal point; none for none.
function portraitAsGiven(image) {
  if (!image?.src) return null;
  return { src: String(image.src?.src ?? image.src), alt: image.alt ?? '', loading: 'eager', decoding: 'async', ...focalAttributes(image.focalPoint) };
}

/**
 * A term's image as a portrait, made by Astro's getImage() in the widths and with the sizes of its square box in
 * `place`, `term` or `byline` (portraitPictureOf()), cropped round its focal point; as given where it is no master, and
 * null where there is none. Above the fold, so loaded at once.
 * @param {{ src: object | string, alt?: string, focalPoint?: { x: number, y: number } } | undefined} image The term's `data.image`.
 * @param {object} ctx The page's context.
 * @param {'term' | 'byline'} place
 * @param {Function} [getImage] Astro's getImage().
 */
export async function portraitPicture(image, ctx, place, getImage) {
  if (!image?.src) return null;
  const made = await postPicture(image, portraitPictureOf(ctx.design, place, { ratio: ratioOf(image) }), getImage);
  return { ...made, loading: 'eager', decoding: 'async', ...focalAttributes(image.focalPoint) };
}

// A portrait's <img>, its class and its place first; in a byline its alt text empty, since the author's name follows it.
function portraitHtml(picture, place) {
  const { alt, loading, decoding, 'data-konzilo-focal-x': x, 'data-konzilo-focal-y': y, ...made } = picture;
  return voidTag('img', { class: 'kz-portrait', 'data-konzilo-portrait': place, ...made, alt: place === 'byline' ? '' : alt ?? '', loading, decoding, 'data-konzilo-focal-x': x, 'data-konzilo-focal-y': y });
}

// ---------- A page's body ----------

// What sectionParts() needs to know of a block the core drew at the top of a body: a figure of one image, with or without
// its caption, is a picture, whose lightbox's dialog after it is its own.
function kindOf(html, element) {
  const { name } = element;
  if (name === 'figure' && !hasClass(element, 'kz-gallery') && !hasClass(element, 'kz-embed')) {
    const inside = innerOf(html, element);
    if ((inside.match(/<img\b/g) ?? []).length === 1) return 'picture';
  }
  if (name === 'p' && element.attributes['data-konzilo-type'] === 'label' && !element.attributes.class) return 'eyebrow';
  if (name === 'ul' && hasClass(element, 'kz-actions')) return 'actions';
  if (name === 'form' && hasClass(element, 'kz-form')) return 'form';
  if (name === 'div' && hasClass(element, 'kz-choice')) return 'choice';
  if (name === 'h2') return 'heading';
  if (name === 'p' && !element.attributes.class && element.attributes['data-konzilo-type'] === undefined) return 'paragraph';
  return 'other';
}
const isDialog = (element) => element.name === 'dialog' && hasClass(element, 'kz-modal');

// A figure's image as a section's picture: its start tag again, with a class of the design's, the figure's mark and the
// sizes of the width the section draws it at, by `sizesFor(image's attributes)`.
function pictureFrom(html, element, className, sizesFor = () => ({})) {
  const inside = innerOf(html, element);
  const image = allElements(inside).find((one) => one.name === 'img');
  const mark = element.attributes['data-konzilo-block'];
  return retagged(inside, image, { set: { class: className, ...(mark === undefined ? {} : { 'data-konzilo-block': mark }), ...sizesFor(image.attributes) } });
}

// A figure as a section's photo, its caption as the core drew it, as a :::section draws it (render.js, sectionPhoto()).
function photoFrom(html, element, sizesFor) {
  const inside = innerOf(html, element);
  const caption = topElements(inside).find((one) => one.name === 'figcaption');
  return sectionPhoto(pictureFrom(html, element, 'kz-section-picture', sizesFor), caption && innerOf(inside, caption));
}

// A section from its blocks in order, by the section's rules: each block { kind, text, plain, head, picture, photo },
// its kind and text as sectionParts() reads them, `plain` its HTML in a section's body, `head({ long })` its HTML in
// the head, `picture(sizesFor)` a picture's image as a badge, and `photo(sizesFor)` the media's first picture with its
// caption, each at the sizes `sizesFor(image's attributes)` gives. With the page's context, its pictures and the
// figures in its body take the sizes of the widths the section draws them at.
function sectionFrom(blocks, { surface, anchor, align, ctx } = {}) {
  const parts = sectionParts(blocks);
  const layout = sectionLayout(blocks, parts, { align, corners: ctx ? cornerToCorner(ctx.design) : false });
  const sizesFor = (picture, options) => (image) => (ctx ? imageSizes(image, ctx.design, picture, options) : {});
  const out = [];
  if (parts.media.length) {
    const [first, ...badges] = parts.media.map((at) => blocks[at]);
    out.push(tag('div', { class: 'kz-section-media' }, first.photo(sizesFor('section-photo', { layout: layout.photo })),
      badges.length ? tag('ul', { class: 'kz-section-badges', role: 'list' }, badges.map((badge) => tag('li', {}, badge.picture(sizesFor('badge'))))) : ''));
  }
  if (parts.head.length) {
    const head = parts.head.map((at) => blocks[at]);
    out.push(tag('header', { class: 'kz-section-head' },
      tag('hgroup', { class: 'kz-heading-group' }, head.filter((block) => block.kind !== 'actions').map((block) => block.head({ long: parts.deckLong }))),
      head.filter((block) => block.kind === 'actions').map((block) => block.plain)));
  }
  const grouped = parts.media.length + parts.head.length;
  const rest = groupEyebrows(blocks.slice(grouped).map((block) => block.plain).join('')).trim();
  if (rest !== '') out.push(tag('div', { class: 'kz-section-body kz-body-text' }, ctx ? withBodySizes(rest, ctx, layout) : rest));
  return tag('section', sectionAttributes({ anchor, surface: surface && surface !== 'page' ? surface : undefined, align }), tag('div', { class: 'kz-band-content' }, out));
}

// The blocks of HTML the core drew, as sectionFrom() takes them: each element at its top, a figure's lightbox's dialog
// and the white space after it its own.
function blocksOfHtml(html) {
  const elements = topElements(html).filter((element) => !isDialog(element));
  return elements.map((element, at) => {
    const kind = kindOf(html, element);
    return {
      kind,
      text: element.name === 'p' ? textOfHtml(innerOf(html, element)) : undefined,
      plain: html.slice(element.start, elements[at + 1]?.start ?? html.length),
      head: ({ long } = {}) => {
        if (kind === 'heading') return retagged(html, element, { set: { class: 'kz-heading-group-heading', 'data-konzilo-type': 'heading-2' } });
        if (kind === 'paragraph') return retagged(html, element, { set: { class: 'kz-heading-group-deck', 'data-konzilo-type': 'lead', 'data-konzilo-deck': long ? 'long' : undefined } });
        return retagged(html, element, { set: { class: 'kz-heading-group-eyebrow' } });
      },
      picture: (sizesFor) => pictureFrom(html, element, undefined, sizesFor),
      photo: (sizesFor) => photoFrom(html, element, sizesFor),
    };
  });
}

/**
 * A run of blocks the core drew at the top of a body, as a section without a Surface, as if the editor had
 * put :::section around them: its pictures first as its media, its eyebrows, heading, deck and actions as its head, and
 * the rest as its body.
 * @param {string} html The run, as the core drew it.
 * @param {object} [ctx] The page's context, by whose design its pictures take the sizes of where the section draws them.
 */
export const looseSection = (html, ctx) => sectionFrom(blocksOfHtml(String(html ?? '')), { ctx });

// A heading's id, as Astro gives a body's heading one from its words: in lower case, its punctuation left out, its
// spaces hyphens.
export const headingIdOf = (text) => String(text ?? '').toLowerCase().trim().replace(/[^\p{L}\p{N}\s_-]/gu, '').replace(/\s/g, '-');

/**
 * A section a template writes itself, with the markup a :::section in a body gets: its eyebrows, heading, deck and
 * actions, and its body, read together by the section's rules, so that a deck before a form stands in the body, and
 * actions right after the heading or the deck in the head.
 * @param {object} options
 * @param {string} [options.surface] @param {string} [options.anchor] The section's id.
 * @param {'start' | 'center'} [options.align] `center` centres the section, as `align="center"` does a :::section's;
 * it keeps the start edge by default.
 * @param {string | string[]} [options.eyebrow] @param {string} [options.heading]
 * @param {number} [options.level] The heading's level, 2 by default; its look is a section's heading's.
 * @param {string} [options.headingId] The heading's id, made from its words by default, as a body's heading's is.
 * @param {string} [options.deck] The deck's HTML, its words, which a template has written safe.
 * @param {{ label: string, href: string, main?: boolean }[]} [options.actions]
 * @param {string} [options.body] The body's HTML, as Astro drew the template's slot.
 * @param {object} [ctx] The page's context, by whose design its pictures take the sizes of where the section draws them.
 */
export function section({ surface, anchor, align, eyebrow, heading, level = 2, headingId, deck, actions = [], body = '' } = {}, ctx = undefined) {
  const blocks = [];
  for (const words of [].concat(eyebrow ?? []).filter(Boolean)) {
    blocks.push({ kind: 'eyebrow', plain: tag('p', { 'data-konzilo-type': 'label' }, escapeText(words)), head: () => tag('p', { class: 'kz-heading-group-eyebrow', 'data-konzilo-type': 'label' }, escapeText(words)) });
  }
  if (heading) {
    const own = headingId ?? headingIdOf(heading);
    const id = own && own !== anchor ? own : undefined;
    const name = `h${Math.min(6, Math.max(1, Number(level) || 2))}`;
    blocks.push({ kind: 'heading', plain: tag(name, { id }, escapeText(heading)), head: () => tag(name, { class: 'kz-heading-group-heading', 'data-konzilo-type': 'heading-2', id }, escapeText(heading)) });
  }
  if (deck) {
    blocks.push({ kind: 'paragraph', text: textOfHtml(deck), plain: tag('p', {}, deck), head: ({ long }) => tag('p', { class: 'kz-heading-group-deck', 'data-konzilo-type': 'lead', 'data-konzilo-deck': long ? 'long' : undefined }, deck) });
  }
  const links = actionsList(actions);
  if (links) blocks.push({ kind: 'actions', plain: links });
  blocks.push(...blocksOfHtml(withTableRuns(body)));
  return sectionFrom(blocks, { surface, anchor, align, ctx });
}

/**
 * Actions from links, as `:::list{type="actions"}` draws them: each a link, the main one a filled button and a link to
 * a service the design knows its icon; nothing for no link. The first link is the main action unless a link says `main`
 * itself; one without its words or its address is left out.
 * @param {{ label: string, href: string, main?: boolean }[]} links
 * @param {{ label?: string }} [options] The list's label, written before it.
 */
export function actionsList(links = [], { label } = {}) {
  const given = links.filter((link) => link?.label && link?.href);
  if (given.length === 0) return '';
  const flagged = given.some((link) => typeof link.main === 'boolean');
  return (label ? tag('p', { 'data-konzilo-type': 'label' }, escapeText(label)) : '') + tag('ul', { class: 'kz-actions', role: 'list' }, given.map((link, at) => {
    const main = flagged ? link.main === true : at === 0;
    const known = serviceOf(link.href);
    const values = { class: 'kz-action', href: link.href, 'data-konzilo-main-action': main ? '' : undefined };
    return tag('li', {}, known
      ? tag('a', { ...values, 'data-konzilo-service': known.service }, iconHtml(known.icon), tag('span', { class: 'kz-action-label' }, escapeText(link.label)))
      : tag('a', values, escapeText(link.label)));
  }));
}

// A value as written, with the contact fact on a link alone whose words are a number or an address, an address that
// may break after its @ and before each full stop, as in a list of values a body holds.
function valueOf(html) {
  const value = String(html ?? '').trim();
  const [link, ...more] = topElements(value);
  if (!link || more.length || link.name !== 'a' || link.start !== 0 || link.end !== value.length) return value;
  const inner = innerOf(value, link);
  if (/</.test(inner)) return value;
  const words = textOfHtml(inner);
  const contact = contactOf(link.attributes.href, words);
  if (!contact) return value;
  const shown = contact === 'email' ? escapeText(words).replace(/@/g, '@<wbr>').replace(/\./g, '<wbr>.') : inner;
  const written = retagged(value, link, { set: { 'data-konzilo-contact': contact } });
  return `${written.slice(0, written.length - inner.length - '</a>'.length)}${shown}</a>`;
}

/**
 * Values under their labels, as `:::list{type="values"}` draws them; nothing for no value. A value is HTML a template
 * has written safe, such as a link or a <time>; one that is empty is left out.
 * @param {{ label: string, value: string }[]} items
 * @param {{ label?: string }} [options] The list's label, written before it.
 */
export function valueList(items = [], { label } = {}) {
  const given = items.filter((item) => item?.label && item.value !== undefined && item.value !== null && String(item.value).trim() !== '');
  if (given.length === 0) return '';
  return (label ? tag('p', { 'data-konzilo-type': 'label' }, escapeText(label)) : '') + tag('dl', { class: 'kz-value-list' }, given.map((item) => tag('div', { class: 'kz-value-list-item' },
    tag('dt', { 'data-konzilo-type': 'small' }, escapeText(item.label)),
    tag('dd', { class: 'kz-value-list-value' }, valueOf(item.value)))));
}

// Small print, as ::small draws it: its words, HTML a template has written safe.
export const smallPrint = (html) => (String(html ?? '').trim() ? tag('p', { class: 'kz-fine-print', 'data-konzilo-type': 'small' }, String(html).trim()) : '');

const isBand = (element) => hasClass(element, 'kz-band');
const isHero = (element) => isBand(element) && hasClass(element, 'kz-hero');

/**
 * A page has one H1, so of the heroes in `html`, each of whose headings is the page's title, one draws it at the most:
 * `owner`, by where it starts. Every other has its heading at the level its place gives it, with the look of a hero's:
 * the second in a band of its own, and within a part one below the heading it stands under.
 * @param {string} html
 * @param {number} [owner] Where the hero starts whose heading stands as it was drawn; none by default.
 */
function heroLevels(html, owner) {
  if (!html.includes('kz-hero')) return html;
  const all = allElements(html);
  const heroes = all.filter(isHero);
  const top = topElements(html);
  const levels = new Map();
  const levelOf = (one) => levels.get(one) ?? (/^h[1-6]$/.test(one.name) ? Number(one.name[1]) : null);
  const within = (one, element) => one.start > element.start && one.end <= element.end;
  const changes = [];
  for (const hero of heroes) {
    if (hero.start === owner) continue;
    const group = all.find((one) => within(one, hero) && hasClass(one, 'kz-heading-group'));
    const heading = group && all.find((one) => within(one, group) && hasClass(one, 'kz-heading-group-heading'));
    // A site's own hero may have no such heading.
    if (!heading) continue;
    const band = top.find((one) => within(hero, one));
    // The last heading before it in its band, those of the heroes that ended before it apart.
    const under = band && all.findLast((one) => within(one, band) && one.start < hero.start && levelOf(one) && !heroes.some((other) => other.end <= hero.start && within(one, other)));
    levels.set(heading, under ? Math.min(6, levelOf(under) + 1) : 2);
    changes.push({ group, heading });
  }
  // From the end, so that the places before stay.
  return changes.reduceRight((written, { group, heading }) => {
    const inner = innerOf(written, group);
    const from = group.open.end;
    const words = `${inner.slice(0, heading.start - from)}${retagged(written, heading, { name: `h${levels.get(heading)}` })}${inner.slice(heading.end - from)}`;
    return `${written.slice(0, group.open.start)}${tag('hgroup', group.attributes, words)}${written.slice(group.end)}`;
  }, html);
}

// Where the design puts the page's H1 under the hero, at `at` among what stands at the top of `html`: the band after the
// hero takes the breadcrumbs first in its head, and its heading is the H1, with the H1's look. Where that band has no
// heading, or is a call to action, whose heading calls for an action and names no page, or a hero, whose heading is the
// title once more, a title band of the page's title stands between them.
function headingBelow(html, ctx, at) {
  const elements = topElements(html);
  const next = elements.slice(at + 1).find(isBand);
  const inner = next ? innerOf(html, next) : '';
  const heading = next ? allElements(inner).find((one) => one.name === 'h2' && classesOf(one).includes('kz-heading-group-heading')) : null;
  if (!next || !heading || hasClass(next, 'kz-hero') || hasClass(next, 'kz-cta-band')) {
    const after = elements[at].end;
    return `${html.slice(0, after)}\n${titleBand(ctx)}${html.slice(after)}`;
  }
  const head = allElements(inner).find((one) => one.name === 'header' && classesOf(one).includes('kz-section-head'));
  // The heading and the breadcrumbs, in the band's own HTML, from the end so that the places before stay.
  let band = inner;
  const h1 = retagged(inner, heading, { name: 'h1', set: { 'data-konzilo-type': 'heading-1' } });
  band = `${band.slice(0, heading.start)}${h1}${band.slice(heading.end)}`;
  if (head) {
    const where = head.open.end;
    band = `${band.slice(0, where)}${breadcrumbsHtml(ctx)}${band.slice(where)}`;
  }
  const start = next.open.end;
  return `${html.slice(0, start)}${band}${html.slice(start + inner.length)}`;
}

/**
 * A body as the design's bands, from what the core drew of it: each hero and section as it is, every run of other
 * blocks at its top in a section of its own; the title band first where the body opens with no hero; and the page's H1
 * under the hero where the design puts it there. The page has one H1: the title band's where there is one, and else the
 * first hero's or the one under it (heroLevels()).
 * @param {string} html The body, as `<Body>` drew it.
 * @param {object} ctx The page's context.
 * @param {{ title?: boolean, metaLine?: Array }} [options] `title` false leaves the title band out, for a template that
 *   writes its own; `metaLine` is the core's metaLine() pieces, which stand under the title in the title band, or in a
 *   section after the hero of a body that opens with one.
 */
export function pageBody(html, ctx, { title = true, metaLine = [] } = {}) {
  const source = withTableRuns(html);
  const elements = topElements(source);
  const out = [];
  let run = null;
  const flush = (end) => {
    if (run === null) return;
    const piece = source.slice(run, end);
    if (piece.trim() !== '') out.push(looseSection(piece, ctx));
    run = null;
  };
  for (const element of elements) {
    if (isBand(element)) {
      flush(element.start);
      out.push(source.slice(element.start, element.end));
    } else if (run === null) run = element.start;
  }
  flush(source.length);
  const first = topElements(out[0] ?? '')[0];
  if (first && isHero(first)) {
    const line = metaLineHtml(metaLine);
    if (line) out.splice(1, 0, looseSection(line, ctx));
  } else if (title) return heroLevels([titleBand(ctx, { metaLine }), ...out].join('\n'));
  const bands = out.join('\n');
  const at = topElements(bands).findIndex(isHero);
  const below = ctx.design.settings.hero.h1 === 'below';
  // A hero within a part has the H1 only where none stands in a band of its own, and never under it.
  const owner = at >= 0 ? topElements(bands)[at] : below ? undefined : allElements(bands).find(isHero);
  const levelled = heroLevels(bands, owner?.start);
  return below && at >= 0 ? headingBelow(levelled, ctx, at) : levelled;
}

// ---------- An article ----------

/**
 * An article's meta line: the core's line, its metaLine() pieces in order, the authors in a byline, a date as a <time>,
 * the category as a link where it has a page; then the article's topics as pills, each a link to its page where it has
 * one. Nothing where it has neither. Each author that has a portrait has it before the name, inside the link to the
 * author's page where there is one: `authors` in the byline's order, as authorsOf() gives them, each name
 * matched in turn with the byline's next piece of the same words, so a comma between two is never taken for one.
 * @param {{ text: string, variable: string | null, url: string | null, datetime: string | null }[]} pieces
 * @param {{ name: string, url?: string | null }[]} topics
 * @param {{ name: string, portrait?: object | null }[]} [authors] Each portrait as portraitPicture() makes it, or null.
 */
export function metaLineHtml(pieces = [], topics = [], authors = []) {
  const line = [];
  let next = 0;
  const portraitOf = (text) => {
    if (authors[next]?.name !== text) return '';
    const { portrait } = authors[next];
    next += 1;
    return portrait ? portraitHtml(portrait, 'byline') : '';
  };
  for (let at = 0; at < pieces.length; at += 1) {
    const piece = pieces[at];
    if (piece.variable === 'authors') {
      const byline = [];
      while (pieces[at]?.variable === 'authors') {
        const one = pieces[at];
        const words = portraitOf(one.text) + escapeText(one.text);
        byline.push(one.url ? tag('a', { href: one.url }, words) : words);
        at += 1;
      }
      at -= 1;
      line.push(tag('span', { class: 'kz-article-byline' }, byline));
    } else if (piece.datetime) {
      line.push(tag('time', { class: piece.variable === 'date' ? 'kz-article-date' : undefined, datetime: piece.datetime }, escapeText(piece.text)));
    } else if (piece.variable === 'category') {
      line.push(tag(piece.url ? 'a' : 'span', { class: 'kz-article-category', href: piece.url ?? undefined }, escapeText(piece.text)));
    } else line.push(escapeText(piece.text));
  }
  const written = line.join('');
  if (written.trim() === '' && topics.length === 0) return '';
  return tag('p', { class: 'kz-article-meta', 'data-konzilo-type': 'small' },
    written.trim() !== '' ? tag('span', { class: 'kz-article-line' }, written) : '',
    topics.length ? tag('span', { class: 'kz-article-topics' }, topics.map((topic) => tag(topic.url ? 'a' : 'span', { class: 'kz-pill', href: topic.url ?? undefined }, escapeText(topic.name)))) : '');
}

/**
 * An article's main image as its opening draws it, made by Astro's getImage() in the widths and with the sizes of
 * where the design puts a hero's picture, behind its text across the window or beside it, as tall as the hero's height
 * makes its box, by the picture's own proportions (heroPictureOf()); as given where it is no master.
 * @param {{ src: object | string, alt?: string } | undefined} image The article's `image`.
 * @param {object} ctx The page's context.
 * @param {Function} [getImage] Astro's getImage().
 */
export const openingPicture = (image, ctx, getImage) => postPicture(image, heroPictureOf(ctx.design, { ratio: ratioOf(image) }), getImage);

/**
 * An article's opening: a Hero, its picture the article's main image, behind the text or beside it as the design has
 * it; the breadcrumbs, the headline in up to three parts, the standfirst as its deck, the meta line, and what a type
 * adds after it. Without a picture, and on the page's own ground, it is no taller than its words.
 * @param {object} ctx The page's context.
 * @param {object} options
 * @param {object} options.data The article's data: `headline` or `title`, `eyebrow`, `subheadline`, `standfirst`.
 * @param {string} [options.eyebrow] The label over the headline where the article has no eyebrow of its own: its
 *   category's name, or a type's own, such as a case study's customer.
 * @param {{ src: string, srcset?: string, sizes?: string, width?: number, height?: number, alt: string } | null} [options.picture]
 * @param {Array} [options.metaLine] The core's metaLine() pieces. @param {Array} [options.topics] `{ name, url }` each.
 * @param {Array} [options.authors] `{ name, portrait }` each, in the byline's order, for the portraits beside it.
 * @param {string} [options.after] HTML after the meta line, such as a type's facts or actions.
 * @param {string} [options.surface] The hero's Surface where no picture stands behind it, the design's by default.
 */
export function articleOpening(ctx, { data = {}, eyebrow, picture, metaLine = [], topics = [], authors = [], after = '', surface } = {}) {
  const settings = ctx.design.settings.hero;
  const behind = settings.picture === 'behind' && !!picture;
  const chosen = surface ?? (settings.surface === 'none' ? undefined : settings.surface);
  const ground = behind ? `picture-${settings.overlay ?? 'dark'}` : chosen;
  const side = picture && !behind ? (['start', 'end', 'start-bleed', 'end-bleed'].includes(settings.picture) ? settings.picture : 'end') : undefined;
  // The height the design gives a hero is room for its picture or its ground. An opening with neither is as tall as its
  // words, or the page would begin with a gap that looks as if something were missing.
  const shows = picture || (ground && ground !== 'page');
  const label = typeof data.eyebrow === 'string' && data.eyebrow.trim() ? data.eyebrow : eyebrow;
  const headline = data.headline ?? data.title ?? ctx.title ?? '';
  return tag('section', {
    class: 'kz-band kz-hero kz-article-opening',
    'data-konzilo-surface': ground && ground !== 'page' ? ground : undefined,
    ...heroAttributes({ side, height: shows ? settings.height : undefined, place: shows ? settings.place : undefined, align: settings.align }),
  }, tag('div', { class: 'kz-band-content kz-hero-content' },
    tag('div', { class: 'kz-hero-text' },
      breadcrumbsHtml(ctx),
      tag('hgroup', { class: 'kz-heading-group' },
        label ? tag('p', { class: 'kz-heading-group-eyebrow', 'data-konzilo-type': 'label' }, escapeText(label)) : '',
        tag('h1', { class: 'kz-heading-group-heading', 'data-konzilo-type': settings.type ?? 'heading-1' }, escapeText(headline)),
        data.subheadline ? tag('p', { class: 'kz-heading-group-subheadline' }, escapeText(data.subheadline)) : '',
        data.standfirst ? tag('p', { class: 'kz-heading-group-deck', 'data-konzilo-type': 'lead' }, escapeText(data.standfirst)) : ''),
      metaLineHtml(metaLine, topics, authors),
      after),
    picture && !behind ? tag('div', { class: 'kz-hero-media' }, voidTag('img', { ...picture, alt: picture.alt ?? '', loading: 'eager' })) : ''),
  // The main image behind is the band's, as Band draws it, after the text, with the srcset and sizes it is given.
  behind ? voidTag('img', { class: 'kz-band-picture', ...picture, alt: picture.alt ?? '', loading: 'eager' }) : '');
}

/**
 * An article's body: a band of a Reading Area, its flow the body as the core drew it, a paragraph of one <strong> alone
 * marked as the interview's question, and its Aside the following menu, whose stops are the body's crossheads and its
 * fact boxes with an anchor, or the Aside a type gives.
 * @param {string} html The body, as `<Body>` drew it.
 * @param {object} ctx The page's context.
 * @param {{ label?: string, menu?: boolean, aside?: string, loader?: string }} [options] `label` the menu's, the
 *   context's word `articleMenu` by default; `menu` false leaves it out; `aside` the Aside's own HTML in its place;
 *   `loader` the polyfill's loader the menu ends with, which only a component can give (ArticleBody.astro).
 */
export function articleBody(html, ctx, { label = ctx.words.articleMenu, menu = true, aside, loader = '' } = {}) {
  // The headline is the page's H1, which its opening draws.
  const source = heroLevels(withTableRuns(html));
  const elements = topElements(source);
  const stops = [];
  let flow = '';
  let from = 0;
  for (const element of elements) {
    if (element.name === 'p' && !element.attributes.class) {
      const inner = innerOf(source, element).trim();
      const only = topElements(inner);
      if (only.length === 1 && only[0].name === 'strong' && only[0].start === 0 && only[0].end === inner.length) {
        flow += source.slice(from, element.start) + retagged(source, element, { set: { class: 'kz-question' } });
        from = element.end;
      }
    }
    if (element.name === 'h2' && element.attributes.id) stops.push({ id: element.attributes.id, label: innerOf(source, element).replace(/<[^>]*>/g, '').trim() });
    if (element.name === 'aside' && hasClass(element, 'kz-fact-box') && element.attributes.id) {
      const heading = topElements(innerOf(source, element)).find((one) => /^h[2-6]$/.test(one.name));
      stops.push({ id: element.attributes.id, label: heading ? innerOf(innerOf(source, element), heading).replace(/<[^>]*>/g, '').trim() : escapeText(element.attributes.id) });
    }
  }
  flow += source.slice(from);
  // A series at the top of the flow, and in an accordion there, stands in the reading column, at Narrow.
  flow = withSeriesSizes(flow, ctx, { series: 'narrow', accordion: 'narrow' });
  const id = ctx.id('article-menu');
  const following = menu && stops.length >= 2
    ? tag('aside', { class: 'kz-aside-block', 'data-konzilo-sticky': 'true' },
      tag('nav', { class: 'kz-toc', 'aria-labelledby': id, 'data-konzilo-type': 'small', 'data-konzilo-follow': '' },
        tag('p', { class: 'kz-toc-label', id, 'data-konzilo-type': 'heading-6' }, escapeText(label)),
        tag('ol', { role: 'list' }, stops.map((stop) => tag('li', {}, `<a href="#${escapeAttribute(stop.id)}">${stop.label}</a>`))),
        loader))
    : '';
  const side = aside ?? following;
  return tag('section', { class: 'kz-band kz-article-body' }, tag('div', { class: 'kz-band-content' },
    tag('div', { class: 'kz-reading-area', 'data-konzilo-side': 'start', 'data-konzilo-stack': 'before' },
      side ? tag('div', { class: 'kz-reading-area-aside' }, side) : '',
      tag('div', { class: 'kz-reading-area-flow kz-body-text' }, flow.trim()))));
}

/**
 * The widths and sizes of a teaser's picture in the recommended reading, which always stands across a band: an item of a
 * series of so many posts there, by the picture's proportions; none where its master's are not known (seriesPicture()).
 * @param {object} ctx The page's context.
 * @param {number} count The number of posts it shows.
 * @param {{ src?: object | string } | undefined} image The post's teaser image.
 */
export const recommendedReadingPicture = (ctx, count, image) => seriesPicture(ctx.design, count, { list: true, place: 'across', ratio: ratioOf(image) });

/**
 * The recommended reading: a section of teaser cards under a heading, and a lone main action to the rest; nothing where
 * there are no teasers. It is marked as standing beside the page's main content, which it is no part of (BESIDE_MARK).
 * @param {object} ctx The page's context.
 * @param {{ teasers: object[], heading?: string, more?: { label: string, href: string }, surface?: string }} options
 */
export function recommendedReading(ctx, { teasers = [], heading = ctx.words.recommendedReading, more, surface } = {}) {
  if (teasers.length === 0) return '';
  const ground = surface && surface !== 'page' ? surface : undefined;
  return tag('section', { class: 'kz-band kz-section', 'data-konzilo-surface': ground, [BESIDE_MARK]: '' },
    tag('div', { class: 'kz-band-content' },
      tag('header', { class: 'kz-section-head' }, tag('hgroup', { class: 'kz-heading-group' }, tag('h2', { class: 'kz-heading-group-heading', 'data-konzilo-type': 'heading-2' }, escapeText(heading)))),
      tag('div', { class: 'kz-section-body kz-body-text' },
        tag('div', { class: 'kz-card-grid kz-cards' }, teasers.map((teaser) => teaserCard(teaser, { ground }))),
        more ? tag('ul', { class: 'kz-actions', role: 'list' }, tag('li', {}, tag('a', { class: 'kz-action', href: more.href, 'data-konzilo-main-action': '' }, escapeText(more.label)))) : '')));
}

export const PARTS = Object.freeze(['TitleBand', 'TermOpening', 'PageBody', 'ArticleOpening', 'ArticleBody', 'RecommendedReading', 'Section', 'ValueList', 'Actions', 'SmallPrint']);
