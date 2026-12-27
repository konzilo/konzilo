// The renderers of Konzilo's components: each takes a component's attributes and its body as the tree the core hands it,
// `content`, and writes its HTML, which the styles in ../css/ draw by the design's values.
//
// A component lays out what it holds by its tree, and draws from the tree its items, its headings, its text and the
// pictures it draws itself, each with the Surface of the band or plate around it (`ground`). A block the core draws
// better it takes through the block's slot, `block-<index>` (ADR 0068): a component, a site's own or Konzilo's but a text
// role, a post list, a form and a picture standing alone, which there has its lightbox (throughSlot(), blockSlots()). A
// section takes its whole body so. Where the core gives no slot, the block is drawn from the tree. Each slot is asked for
// with the place the block stands in, which the core hands what the slot renders as the prop `place`, so that a post
// list's presentation makes its teasers' pictures for that place (blockPlace()).
//
// What the core wrote is kept: every element drawn for a block of the tree keeps the block's mark from the live preview,
// an image keeps its srcset, width, height, loading and decoding, and a heading keeps its id. A picture a component draws
// itself takes the sizes of the width it draws it at in place of the body's (imageSizes()), and so does a figure a part
// passes through, by the room the parts it stands in leave it, whether it is drawn from the tree or through its slot
// (withRoom()).
import { allQuestions } from '../directives/accordion.js';
import { serviceOf } from '../directives/actions.js';
import { contactOf } from '../directives/cards.js';
import { iconHtml } from '../directives/icons.js';
import { seriesItems } from '../../format/konzilo-components/items.js';
import { markerAttributes } from '../../format/konzilo-components/markers.js';
import { panelParts } from '../directives/panels.js';
import { afterActions, sectionLayout, sectionParts } from '../../format/konzilo-components/section.js';
import { surfaceOf } from '../directives/surfaces.js';
import { breadcrumbProps } from '../frame/design-props.js';
import { heroAttributes } from './hero-attributes.js';
import { narrowestVersion, oneColor } from './one-color.js';
import { LOGO, LOGOS, SERIES_ROWS, cornerToCorner, imageSizes, ratioFrom, teaserPictures } from '../images.js';
import presentations from '../../format/konzilo-components/presentations.json' with { type: 'json' };
import {
  BLOCK, attributesFrom, attributesOf, blocksOf, directiveOf, escapeAttribute, escapeText, inner, isElement, isHeading,
  levelOf, markOf, outer, tag, textOf, voidTag, walk,
} from './html.js';
import { allElements, childElements, endOf, hasClass, retagged, topElements } from './scan.js';
import components from '../../format/konzilo-components.json' with { type: 'json' };

// The components Konzilo draws, by their names.
export const DIRECTIVES = Object.freeze(['hero', 'section', 'aside', 'callout', 'sidenote', 'list', 'cards', 'accordion', 'tabs', 'toc', 'choice', 'eyebrow', 'small', 'breadcrumbs']);

const within = (ctx, ground) => ({ ...ctx, ground });
// What a part draws from its tree stands in it, `part`, besides the parts around it, `ctx.parts`, from the outermost in: a
// name, or `{ series: count }` for a card's, a step's or a reason's words, by which the pictures in it take their sizes.
const placed = (ctx, part) => ({ ...ctx, parts: [...(ctx.parts ?? []), part] });
// The sizes of a picture Konzilo draws, by its attributes, where the design draws it, `within` the parts it stands in.
const drawnSizes = (image, ctx, picture, options = {}) => imageSizes(image, ctx.design, picture, { within: ctx.parts ?? [], ...options });

// ---------- Reading blocks ----------

// The <img> a block shows alone: a figure of one image, with or without its caption, a paragraph of one image, or an
// image. A gallery and an embed show none alone.
export function pictureOf(node) {
  if (isElement(node, 'img')) return node;
  if (isElement(node, 'p')) {
    const parts = blocksOf(node.children);
    return parts.length === 1 && isElement(parts[0], 'img') ? parts[0] : null;
  }
  if (!isElement(node, 'figure')) return null;
  const classes = [].concat(node.properties?.className ?? []);
  if (classes.includes('kz-gallery') || classes.includes('kz-embed')) return null;
  const parts = blocksOf(node.children);
  const image = parts.find((part) => isElement(part, 'img'));
  return image && parts.every((part) => isElement(part, 'img', 'figcaption')) ? image : null;
}

/**
 * HTML of a section's body with each figure of one picture at its top, as the core draws one, given the sizes of the
 * width the section's body draws it at; a gallery, an embed and the lightbox's dialog keep theirs. Each series at its
 * top, and in an accordion at its top, takes the sizes of the place the section's layout gives it (withSeriesSizes()).
 * @param {string} html @param {object} ctx The page's context.
 * @param {{ body: string, head?: boolean, columns?: boolean }} layout The section's, as sectionLayout() gives it.
 */
export function withBodySizes(html, ctx, layout) {
  const edits = [];
  for (const element of topElements(html)) {
    if (element.name !== 'figure' || hasClass(element, 'kz-gallery') || hasClass(element, 'kz-embed')) continue;
    const images = allElements(html.slice(element.open.end, element.end), element.open.end).filter((one) => one.name === 'img');
    if (images.length !== 1) continue;
    const [image] = images;
    const { sizes } = drawnSizes(image.attributes, ctx, 'section-body', { layout: layout.body });
    if (sizes !== undefined) edits.push({ image, sizes });
  }
  const out = withImageSizes(html, edits);
  return withSeriesSizes(out, ctx, placesInBody(out, layout));
}

// HTML with each image's `sizes` written in its start tag, each `{ image, sizes }` an <img> as allElements() and its kin
// find it in `html`, from the end, so that the places before stay.
function withImageSizes(html, edits) {
  let out = html;
  for (const { image, sizes } of edits.toSorted((a, b) => b.image.start - a.image.start)) {
    out = `${out.slice(0, image.open.start)}${retagged(html, image, { set: { sizes } })}${out.slice(image.open.end)}`;
  }
  return out;
}

// ---------- The place a series stands in ----------

// Where a series and an accordion at the top of a section's body stand (section.css): a series in the body's row, or in
// a column of it where the body stands in two across the content area, and in no place known where it stands in two
// otherwise; an accordion beside the section's head from 60rem where it is the body's one element and the section has a
// head and no picture (rule 4), centred or not, and else in the body's row.
function placesInBody(html, layout) {
  const elements = topElements(html);
  return bodyPlaces(layout, elements.length === 1 && elements[0].name === 'div' && hasClass(elements[0], ACCORDION_MARKUP.accordion));
}
// The same from the section's tree, before its body is drawn, as it asks for each block's slot: an accordion with an
// intro before its items is not alone, since its intro stands before it.
const placesInTree = (blocks, layout) => bodyPlaces(layout, blocks.length === 1 && directiveOf(blocks[0]) === 'accordion' && itemsOf(blocksOf(blocks[0].children)).intro.length === 0);
// Where a series and an accordion stand in a section's body, by its layout and whether an accordion is its one element.
function bodyPlaces({ body, head = false, columns = false }, accordionAlone) {
  const alone = head && !['beside', 'corners'].includes(body) && accordionAlone;
  return {
    series: columns ? (body === 'across' ? 'columns' : undefined) : body,
    accordion: alone ? 'head' : columns ? undefined : body,
  };
}

// ---------- The place a block stands in, as a part asks for its slot ----------

/**
 * The place a block a part takes through its slot stands in, which the part hands the core as the slot's argument,
 * `Astro.slots.render(name, [place])`, and the core hands a post list's presentation or a component the slot renders as
 * the prop `place` (docs/site-design.md): at the top of the part's body, the place the core gave the part,
 * as given; in an accordion's answer, where the accordion was told the row it stands in, `{ accordion, questions }`; and
 * deeper, the parts it stands within from the outermost in, `{ within }`, those the part was told it stands in first,
 * for an upper bound (images.js, isPlace()). Undefined where the part was told nothing and the block stands at its top.
 * @param {object} ctx The page's context, its `place` the one the core gave the part and its `parts` those the block
 *   stands in within the part.
 */
export function blockPlace(ctx) {
  const parts = ctx.parts ?? [];
  const given = ctx.place;
  if (parts.length === 0) return given;
  if (parts.length === 1 && parts[0] === 'accordion' && SERIES_ROWS.includes(given) && given !== 'columns') {
    return ctx.questions ? { accordion: given, questions: true } : { accordion: given };
  }
  return { within: [...partsOf(given), ...parts] };
}
// The parts a place stands within: none in a row, an accordion's answer in an accordion's, and the parts it names; none
// in a place of a site's own, which Konzilo cannot read.
function partsOf(place) {
  if (Array.isArray(place?.within)) return place.within;
  return typeof place?.accordion === 'string' ? ['accordion'] : [];
}

// A series at the top of some HTML, `element` an element there: a :::cards' series, one of navigation, or a post list a
// presentation of Konzilo's drew, its rows' pictures in `rows`, with the number of posts it asked for where it
// says one, each card's picture, its <img class="kz-card-picture">, or null, whether its pictures stand behind the
// text, and whether its cards are people's, whose portraits a card crops to a square. Every card counts towards its
// columns, as the series' CSS counts its items.
function seriesAt(html, element) {
  let series = null;
  let list;
  let number;
  if (element.name === 'div' && hasClass(element, 'kz-card-grid') && hasClass(element, 'kz-cards')) series = element;
  else if (element.name === 'nav' && hasClass(element, 'kz-cards-nav')) series = childElements(html, element).find((one) => hasClass(one, 'kz-cards')) ?? null;
  else if (element.name === 'div' && hasClass(element, 'kz-post-list') && Object.hasOwn(presentations, element.attributes['data-konzilo-presentation'])) {
    list = element.attributes['data-konzilo-presentation'];
    number = element.attributes['data-konzilo-number'] === '1' ? 1 : undefined;
    if (list === 'rows') return rowsAt(html, element);
    series = childElements(html, element).find((one) => hasClass(one, 'kz-cards') || hasClass(one, 'kz-featured')) ?? null;
  }
  if (!series) return null;
  const cards = childElements(html, series).map((item) => (item.name === 'li' ? childElements(html, item).find((one) => hasClass(one, 'kz-card')) : item));
  const pictures = cards.map((card) => (card ? childElements(html, card).find((one) => one.name === 'img' && hasClass(one, 'kz-card-picture')) ?? null : null));
  const person = cards.some((card) => card?.attributes['data-konzilo-variant'] === 'person');
  return { list, number, behind: series.attributes['data-konzilo-picture'] === 'behind', person, pictures };
}

// A post list of `rows`: each row's picture, the <img> in its `.kz-content-picture`, or null for a row without one, as
// a series' pictures, and whether it is a document's cover, its box `data-konzilo-cover`. A year's label in a grouped
// list is an item with no picture.
function rowsAt(html, element) {
  const rows = childElements(html, element).find((one) => hasClass(one, 'kz-content-rows'));
  if (!rows) return null;
  const boxes = childElements(html, rows).map((item) => {
    const row = childElements(html, item).find((one) => hasClass(one, 'kz-content-row'));
    return row ? childElements(html, row).find((one) => hasClass(one, 'kz-content-picture')) ?? null : null;
  });
  const pictures = boxes.map((box) => (box ? childElements(html, box).find((one) => one.name === 'img') ?? null : null));
  const covers = boxes.map((box) => !!box && Object.hasOwn(box.attributes, 'data-konzilo-cover'));
  return { list: 'rows', behind: false, person: false, pictures, covers };
}

// The sizes of each picture of a series in `place`: a card's by its series' number of cards, behind the text or not, a
// person's portrait cropped to a square, and a teaser's by its presentation and the number its list asked for, a row's
// cover whole, as the presentation works them out, each by its own proportions, from its width and height; none for a
// picture with no versions, which keeps what it has.
function seriesSizes({ list, number, behind, person, pictures, covers }, r, place) {
  const count = pictures.length;
  if (!list) return pictures.map((image) => (image ? imageSizes(image.attributes, r, 'series', { count, behind, person, place }).sizes : undefined));
  const drawn = teaserPictures(r, list, count, pictures.map((image) => ratioFrom(image?.attributes.width, image?.attributes.height)), { place, number, covers });
  return pictures.map((image, at) => (image?.attributes.srcset && drawn[at] ? drawn[at].sizes : undefined));
}

/**
 * HTML of a body with the pictures of each series at its top, and in an accordion at its top, given the sizes of the
 * place it stands in, where the part around the body knows it: a card's picture in :::cards, of navigation and behind
 * its text, and a teaser's of Konzilo's presentations. A series anywhere else, or where its place is not known,
 * keeps what it has: the widest of every place, or within a part, the room's upper bound.
 * @param {string} html @param {object} ctx The page's context.
 * @param {{ series?: string, accordion?: string }} places Where a series and an accordion at the top stand, each one of
 *   SERIES_ROWS in src/design/images.js, or undefined where it is not known.
 */
export function withSeriesSizes(html, ctx, { series, accordion } = {}) {
  const { design } = ctx;
  const edits = [];
  const write = (found, place) => {
    if (found) seriesSizes(found, design, place).forEach((sizes, at) => sizes !== undefined && edits.push({ image: found.pictures[at], sizes }));
  };
  for (const element of topElements(html)) {
    if (series !== undefined) write(seriesAt(html, element), series);
    if (accordion === undefined || element.name !== 'div' || !hasClass(element, ACCORDION_MARKUP.accordion)) continue;
    const questions = Object.hasOwn(element.attributes, ACCORDION_MARKUP.questions);
    for (const item of childElements(html, element).filter((one) => hasClass(one, ACCORDION_MARKUP.item))) {
      for (const answer of childElements(html, item).filter((one) => hasClass(one, ACCORDION_MARKUP.answer))) {
        for (const one of childElements(html, answer)) write(seriesAt(html, one), { accordion, questions });
      }
    }
  }
  return withImageSizes(html, edits);
}

// A block's picture as an <img> of the design's: the core's attributes, a class of the design's first, and the block's
// mark, which a figure holds and its image does not.
function picture(block, values = {}) {
  const image = pictureOf(block);
  const { class: own, src, ...rest } = attributesFrom(image);
  const classes = [values.class, own].filter(Boolean).join(' ') || undefined;
  const { class: _, ...extra } = values;
  return voidTag('img', { class: classes, src, ...rest, alt: rest.alt ?? '', ...extra, ...markOf(block) });
}

// A section's photo: its picture, and where it has a caption, the caption's HTML, under it as a Figure's; otherwise the
// bare picture. The directive and the page parts' Section both draw it so (parts.js, photoFrom()).
export function sectionPhoto(image, caption) {
  if (caption === undefined) return image;
  return tag('figure', { class: 'kz-section-figure' }, image, tag('figcaption', { class: 'kz-section-caption', 'data-konzilo-type': 'small' }, caption));
}

// A section's own attributes, as the directive and the page parts' Section write them, each only where it departs from
// the default: its anchor, its Surface, its body in columns and its alignment.
export const sectionAttributes = ({ anchor, surface, body, align }) => ({
  class: 'kz-band kz-section', id: anchor || undefined, 'data-konzilo-surface': surface,
  'data-konzilo-body': body === 'columns' ? 'columns' : undefined, 'data-konzilo-align': align === 'center' ? 'center' : undefined,
});

// A section's photo from its block, the caption as the editor gave it, at the width the section draws it at (`sizes`).
// The block's mark stays on the picture, as on a picture without a caption.
function photo(block, sizes) {
  const caption = isElement(block, 'figure') ? blocksOf(block.children).find((part) => isElement(part, 'figcaption')) : undefined;
  return sectionPhoto(picture(block, { class: 'kz-section-picture', ...sizes }), caption && inner(caption));
}
const imageAttributes = (block) => attributesFrom(pictureOf(block));

const isActions = (node) => directiveOf(node) === 'list' && attributesOf(node).type === 'actions';
const isEyebrow = (node) => directiveOf(node) === 'eyebrow';

// What sectionParts() needs to know of a block.
function kindOf(node) {
  if (pictureOf(node)) return 'picture';
  const name = directiveOf(node);
  if (name === 'eyebrow') return 'eyebrow';
  if (isActions(node)) return 'actions';
  if (name === 'form') return 'form';
  if (name === 'choice') return 'choice';
  if (isElement(node, 'h2')) return 'heading';
  if (isElement(node, 'p')) return 'paragraph';
  return 'other';
}

// A form's items, as items.js parts them: at its headings, and for cards with each card's picture and eyebrows written
// before its heading or after it.
const levelOfHeading = (node) => (isHeading(node) ? levelOf(node) : null);
export const itemsOf = (blocks) => seriesItems(blocks, { levelOf: levelOfHeading });
const cardItems = (blocks) => seriesItems(blocks, {
  levelOf: levelOfHeading,
  kindOf: (node) => (pictureOf(node) ? 'picture' : isEyebrow(node) ? 'eyebrow' : null),
  leading: true,
});

// Under a tab or an answer, whose own heading is drawn as a button, the headings go up one level, never above h2, those of
// the directives within too.
function raise(blocks) {
  for (const block of blocks) for (const node of walk(block)) if (/^h[3-6]$/.test(node.tagName)) node.tagName = `h${levelOf(node) - 1}`;
}

// What a directive made, for panelParts(): anything but a text role.
const isComponent = (node) => {
  const name = directiveOf(node);
  return !!name && !['eyebrow', 'small', 'breadcrumbs'].includes(name);
};

// An attribute of markerAttributes() as a hast property: data-konzilo-sign is dataKonziloSign.
const hastName = (name) => name.replace(/-([a-z])/g, (_, letter) => letter.toUpperCase());

// An address's words with a place to break after each @ and before each full stop, for a long address in a narrow card.
const breakable = (text) => escapeText(text).replace(/@/g, '@<wbr>').replace(/\./g, '<wbr>.');

// A link as written, with the contact fact where its words are a number or an address, and an address that may break.
function contactLink(link) {
  const words = textOf(link);
  const contact = contactOf(link.properties?.href, words);
  if (!contact) return outer(link);
  return tag('a', { ...attributesFrom(link), 'data-konzilo-contact': contact }, contact === 'email' ? breakable(words.trim()) : inner(link));
}

// A contact on a person's card, from its paragraph: an item of its list of contacts with the paragraph's mark, its link
// as written with the icon of its kind before its words, an address that may break (Card.astro, `person`).
function personContact(node) {
  const link = loneLink(node);
  const words = textOf(link);
  const contact = contactIn(node);
  return tag('li', markOf(node), tag('a', attributesFrom(link), iconHtml(contact === 'email' ? 'mail' : 'phone'), contact === 'email' ? breakable(words.trim()) : inner(link)));
}

// A paragraph whose only content is one link, as a card's number or address stands.
const loneLink = (node) => {
  const parts = blocksOf(node.children);
  return parts.length === 1 && isElement(parts[0], 'a') ? parts[0] : null;
};

// The kind of contact a paragraph is, 'phone' or 'email', where it is one link to a number or an address, or null.
function contactIn(node) {
  const link = isElement(node, 'p') ? loneLink(node) : null;
  return link ? contactOf(link.properties?.href, textOf(link)) : null;
}

// ---------- Blocks through the core's slots ----------

// The text roles, which an item reads from its tree: an eyebrow joins a heading, and small print and the breadcrumbs
// are text.
const TEXT_ROLES = new Set(['eyebrow', 'small', 'breadcrumbs']);

// Whether a part draws a block of its body through the block's slot, as the core draws it: a component, a site's own
// or Konzilo's but a text role, a post list, a form, and a picture standing alone, with its lightbox there. A
// picture Konzilo draws itself, a card's, a hero's or a section's, it draws from its tree and never asks the slot.
const throughSlot = (node) => !!pictureOf(node) || (!!directiveOf(node) && !TEXT_ROLES.has(directiveOf(node)));

// A block as its slot drew it, in a part: under a tab or an answer its headings raised a level, as raise() raises the
// tree's, and in a part drawn within others, its figures and series in the room the parts leave them (withRoom()).
function fromSlot(html, ctx) {
  const raised = ctx.raised ? raisedHtml(html) : html;
  return ctx.parts?.length ? withRoom(raised, ctx) : raised;
}

/**
 * HTML with each heading from h3 to h6 raised a level, at any depth, as raise() raises a tree's: under a tab or an
 * answer, whose own heading is drawn as a button. Its attributes, its id among them, stay as they are.
 * @param {string} html
 */
export function raisedHtml(html) {
  let out = html;
  for (const element of allElements(html)) {
    if (!/^h[3-6]$/.test(element.name)) continue;
    const name = `h${Number(element.name[1]) - 1}`;
    out = `${out.slice(0, element.open.start + 1)}${name}${out.slice(element.open.start + 3)}`;
    const close = endOf(html, element.open);
    if (html.startsWith(`</${element.name}`, close.start)) out = `${out.slice(0, close.start + 2)}${name}${out.slice(close.start + 4)}`;
  }
  return out;
}

// What each element of a part's markup stands for as a part a block stands in, as placed() names it: an accordion's
// answer, a tab's panel, a choice's panel, a fact box, a callout's text, a table of contents' flow and a hero's text. A card's, a step's or
// a reason's words stand in an item of its series, which partsAround() counts.
const PARTS = Object.freeze({
  'kz-accordion-content': 'accordion', 'kz-tabs-panel': 'tabs', 'kz-choice-panel': 'choice', 'kz-fact-box': 'aside',
  'kz-callout-content': 'callout',
  'kz-reading-area-flow': 'toc', 'kz-hero-text': 'hero',
});
const ITEMS = Object.freeze(['kz-card', 'kz-timeline-item', 'kz-reason']);
// Where a part places its blocks one after another, each passed through as the core wrote it: those above, a tab's runs
// of text and of parts, a choice's label, what stands under the label of tabs, of cards that lead on and of a list of
// logos, and an item of a series.
const PLACES = new Set([...Object.keys(PARTS), 'kz-tabs-text', 'kz-tabs-parts', 'kz-choice-label', 'kz-tabs-intro', 'kz-cards-intro', 'kz-logos-intro', ...ITEMS]);

// The elements around one in `html`, from the outermost in, each as allElements() gives it.
const around = (elements, element) => elements.filter((one) => one.start < element.start && one.end >= element.end);

// The parts an element stands in within `html`, from the outermost in, by the elements around it: `{ series: count }` for
// an item of a series of so many, as placed() names it.
function partsAround(html, elements, element) {
  return around(elements, element).flatMap((one) => {
    const part = Object.entries(PARTS).find(([name]) => hasClass(one, name));
    if (part) return [part[1]];
    if (!ITEMS.some((name) => hasClass(one, name))) return [];
    const series = around(elements, one).findLast((other) => hasClass(other, 'kz-cards') || hasClass(other, 'kz-timeline') || hasClass(other, 'kz-reasons'));
    return series ? [{ series: childElements(html, series).length }] : [];
  });
}

// The <img> a figure or a paragraph in `html` shows alone, as pictureOf() reads a block: a figure of one image, but a
// gallery, an embed and a section's photo, or a paragraph of one image and nothing else.
function shownAlone(html, element) {
  if (element.name === 'figure') {
    if (['kz-gallery', 'kz-embed', 'kz-section-figure'].some((name) => hasClass(element, name))) return null;
    const images = allElements(html.slice(element.open.end, element.end), element.open.end).filter((one) => one.name === 'img');
    return images.length === 1 ? images[0] : null;
  }
  if (element.name !== 'p') return null;
  const children = childElements(html, element);
  const rest = html.slice(element.open.end, endOf(html, element.open).start).replace(/<img\b[^>]*>/, '');
  return children.length === 1 && children[0].name === 'img' && rest.trim() === '' ? children[0] : null;
}

/**
 * HTML a part was given through a block's slot, with the `sizes` of the room the parts it stands in leave each picture
 * whose width hangs on them, as a part drawn from its tree gives them: a figure or a paragraph of one picture passed
 * through, at the top or in a place a part of Konzilo's draws inside it, and a card's picture in a series of
 * `:::cards`, each `within` the parts of `ctx.parts` and those of the HTML around it. The component that drew the HTML
 * knew only the parts inside it, so the part around it writes them again; a post list's teasers keep those their
 * presentation made for the place the slot told it, its grid being no `:::cards` series, and the lightbox's dialog its
 * own.
 * @param {string} html @param {object} ctx The page's context, its parts those the slot stands in.
 */
export function withRoom(html, ctx) {
  const { design } = ctx;
  const elements = allElements(html);
  const edits = [];
  for (const element of elements) {
    const image = shownAlone(html, element);
    if (image) {
      const parent = around(elements, element).at(-1);
      if (parent && ![...PLACES].some((name) => hasClass(parent, name))) continue;
      const { sizes } = imageSizes(image.attributes, design, 'figure', { within: [...ctx.parts, ...partsAround(html, elements, element)] });
      if (sizes !== undefined) edits.push({ image, sizes });
      continue;
    }
    const found = seriesAt(html, element);
    if (!found || found.list || around(elements, element).some((one) => hasClass(one, 'kz-post-list'))) continue;
    const within = [...ctx.parts, ...partsAround(html, elements, element)];
    found.pictures.forEach((picture) => {
      const { sizes } = picture ? imageSizes(picture.attributes, design, 'series', { count: found.pictures.length, behind: found.behind, person: found.person, within }) : {};
      if (sizes !== undefined) edits.push({ image: picture, sizes });
    });
  }
  return withImageSizes(html, edits);
}

// ---------- Marks ----------

const UNSHOWN = new Set(['script', 'style', 'link', 'meta', 'template', 'noscript']);

/**
 * What a part drew, with its block's mark on each element at its top that holds no mark of its own, as the core's
 * live preview asks (docs/site-design.md, The live preview): a part with a level of its own and no element, such as a
 * series' intro beside its grid, leaves the marked blocks as they are.
 * @param {string} html
 * @param {string | undefined} block The mark, or undefined on the public site.
 */
export function withMark(html, block) {
  if (block === undefined || block === null) return html;
  let marked = html;
  for (const element of topElements(html).toReversed()) {
    if (UNSHOWN.has(element.name) || Object.hasOwn(element.attributes, BLOCK)) continue;
    const at = element.start + 1 + element.name.length;
    marked = `${marked.slice(0, at)} ${BLOCK}="${escapeAttribute(block)}"${marked.slice(at)}`;
  }
  return marked;
}

// ---------- Blocks within a part ----------

// A heading's attributes as the core wrote them, its id and its mark, under a class of the design's.
const headingAttributes = (node) => attributesFrom(node, { omit: ['className'] });

// A run of eyebrows and the heading after it, in a heading group, the heading as `drawn` where its part draws it itself.
function headingGroup(eyebrows, heading, drawn = tag(heading.tagName, { class: 'kz-heading-group-heading', ...headingAttributes(heading) }, inner(heading))) {
  return tag('hgroup', { class: 'kz-heading-group' },
    eyebrows.map((eyebrow) => tag('p', { class: 'kz-heading-group-eyebrow', 'data-konzilo-type': 'label', ...markOf(eyebrow) }, inner(eyebrow))),
    drawn);
}

// A block passed through as the core wrote it; a figure of one picture in a part drawn from its tree, with
// the sizes of the room the parts it stands in leave it, in place of the body's, since a tab, an answer or a panel may
// stand wider than the reading column.
function passed(node, ctx) {
  const image = ctx.parts?.length ? pictureOf(node) : null;
  const { sizes } = image ? drawnSizes(attributesFrom(image), ctx, 'figure') : {};
  if (sizes !== undefined) image.properties.sizes = sizes;
  return outer(node);
}

// Blocks inside a part, in order: an eyebrow before a heading stands with it in a heading group, and one with no heading
// after it is a plain label; a directive is drawn by its renderer, and everything else as the core wrote it.
export function renderBlocks(blocks, ctx) {
  const out = [];
  for (let at = 0; at < blocks.length; at += 1) {
    const node = blocks[at];
    if (isEyebrow(node)) {
      const run = [node];
      while (isEyebrow(blocks[at + 1])) run.push(blocks[(at += 1)]);
      if (isHeading(blocks[at + 1])) out.push(headingGroup(run, blocks[(at += 1)]));
      else out.push(...run.map((eyebrow) => tag('p', { 'data-konzilo-type': 'label', ...markOf(eyebrow) }, inner(eyebrow))));
      continue;
    }
    const slotted = throughSlot(node) ? ctx.slotOf?.(node, blockPlace(ctx)) : undefined;
    if (slotted !== undefined) out.push(fromSlot(slotted, ctx));
    else out.push(directiveOf(node) ? renderNested(node, ctx) : passed(node, ctx));
  }
  return out.join('');
}

// A directive within a part's tree: Konzilo's own drawn by its renderer, with its mark; any other, a post list, a
// form or a site's own component, as the core's plain rendering, where the core gave no slot for its block, as it gives
// none where raw HTML in a body reads otherwise than its tree.
function renderNested(node, ctx) {
  const name = directiveOf(node);
  const renderer = RENDERERS[name];
  if (!renderer) {
    ctx.warn(`the directive ${name} stands in a part Konzilo draws from its tree, and the core gave no slot for its block; it is left as the core's plain rendering`);
    return outer(node);
  }
  const children = name === 'eyebrow' || name === 'small' ? (node.children ?? []) : blocksOf(node.children);
  return withMark(renderer(attributesOf(node), children, ctx, {}), markOf(node)[BLOCK]);
}

// ---------- The intro of tabs, of cards that lead on and of a list of logos ----------

// A line of text, as a table of contents' label is one: a paragraph of words, an eyebrow or small print.
const isLine = (node) => (isElement(node, 'p') && !pictureOf(node)) || isEyebrow(node) || directiveOf(node) === 'small';

// What stands where the label of tabs, of cards that lead on and of a list of logos is written, drawn as written: the
// first block is the label where it is a line of text, and names the component; every other block is drawn as what it
// is, in the order written, between the label and the component's row, as blocks inside any part are. An eyebrow first
// is the label also where a heading follows it, as over logos, the one intro that holds a heading: the heading is then
// drawn as a heading under the label. An eyebrow further down, right before a heading, is the heading's own, as
// everywhere.
function introParts(intro) {
  const [first] = intro;
  const label = isLine(first) ? first : null;
  return { label, rest: label ? intro.slice(1) : intro };
}
// The blocks under the label, in the component's own element for them, `name`; nothing where there is none.
const introBlocks = (rest, name, ctx) => (rest.length ? tag('div', { class: name }, renderBlocks(rest, ctx)) : '');

// ---------- logos ----------

// The narrowest version a logo's mask reads: one that covers the widest the design draws a logo at, at density 2, in px:
// 16rem in a hero, and four times the largest height, 4.5rem, in a list of logos (images.js, LOGO and LOGOS).
const LOGO_MASK = Object.freeze({ hero: 2 * 16 * LOGO.widest, list: 2 * 16 * LOGOS.widest * Number(/([\d.]+)rem\)$/.exec(LOGOS.height)[1]) });

// A hero's logo or a logo in a list of logos, its <img> as drawn, in `.kz-logo`, a one-colour picture of it: the design
// draws it in the text's colour by its shape, or as its file, by its `logos.colors`, which the stylesheet reads, so the
// HTML is the same for both. `colors` is the hero's own choice, written as `data-konzilo-colors`.
function drawnLogo({ src, srcset }, img, least, colors) {
  const one = oneColor(narrowestVersion(src, srcset, least), { class: 'kz-logo' });
  return tag('span', { class: one.class, 'data-konzilo-colors': colors, ...one }, img);
}

// A hero's or a list's own choice of its logos' colours, `one` or `own`, over the design's `logos.colors`, or none:
// left out, and for a value the core refuses, which reaches the renderer all the same, the design's holds. Each
// directive passes the values its own declaration gives, the hero's `logoColors` and the list's `colors`.
const logoColors = (value, values) => (values.includes(value) ? value : undefined);

// ---------- hero ----------

// The shares of the screen a hero's height takes, as the directive declares them. Another value, which the core refuses,
// leaves the design's height, so a hero never stands without one.
const HERO_HEIGHTS = components.hero.attributes.height.values;

function hero(attrs, blocks, ctx) {
  const settings = ctx.design.settings.hero;
  if (typeof ctx.title !== 'string' || ctx.title === '') throw new Error('A hero draws the post\'s title as its heading: give it to designPage(Astro, { title }).');
  const breadcrumbs = blocks.find((node) => directiveOf(node) === 'breadcrumbs') ?? null;
  const firstText = blocks.findIndex((node) => !pictureOf(node) && directiveOf(node) !== 'breadcrumbs');
  const pictures = blocks.filter((node) => pictureOf(node));
  // A picture before the text is a logo; the last picture is the hero's.
  const logo = pictures.find((node) => firstText >= 0 && blocks.indexOf(node) < firstText) ?? null;
  const main = [...pictures].reverse().find((node) => node !== logo) ?? null;
  const eyebrows = blocks.filter(isEyebrow);
  const deck = blocks.find((node) => isElement(node, 'p') && !pictureOf(node)) ?? null;
  const rest = blocks.filter((node) => node !== breadcrumbs && node !== logo && node !== main && !eyebrows.includes(node) && node !== deck && directiveOf(node) !== 'breadcrumbs');
  const behind = settings.picture === 'behind' && !!main;
  const chosen = attrs.surface || (settings.surface === 'none' ? undefined : settings.surface);
  const surface = behind ? `picture-${settings.overlay ?? 'dark'}` : chosen;
  const side = main && !behind ? (['start', 'end', 'start-bleed', 'end-bleed'].includes(settings.picture) ? settings.picture : 'end') : undefined;
  const below = settings.h1 === 'below';
  const group = tag(below ? 'div' : 'hgroup', { class: 'kz-heading-group' },
    eyebrows.map((eyebrow) => tag('p', { class: 'kz-heading-group-eyebrow', 'data-konzilo-type': 'label', ...markOf(eyebrow) }, inner(eyebrow))),
    tag(below ? 'p' : 'h1', { class: 'kz-heading-group-heading', 'data-konzilo-type': settings.type ?? 'heading-1' }, escapeText(ctx.title)),
    deck ? tag('p', { class: 'kz-heading-group-deck', 'data-konzilo-type': 'lead', ...markOf(deck) }, inner(deck)) : '');
  const band = placed(within(ctx, surface === 'page' ? undefined : surface), 'hero');
  const height = HERO_HEIGHTS.includes(attrs.height) ? attrs.height : settings.height;
  return tag('section', {
    class: 'kz-band kz-hero',
    'data-konzilo-surface': surface === 'page' ? undefined : surface,
    ...heroAttributes({ side, height, place: settings.place, align: settings.align }),
  }, tag('div', { class: 'kz-band-content kz-hero-content' },
    tag('div', { class: 'kz-hero-text' },
      // Where the H1 stands under the hero, the breadcrumbs stand before it there, which PageBody writes.
      breadcrumbs && !below ? withMark(breadcrumbsHtml(ctx), markOf(breadcrumbs)[BLOCK]) : '',
      logo ? drawnLogo(imageAttributes(logo), picture(logo, { class: 'kz-hero-logo', loading: 'eager', ...drawnSizes(imageAttributes(logo), ctx, 'hero-logo', { side }) }), LOGO_MASK.hero, logoColors(attrs.logoColors, components.hero.attributes.logoColors.values)) : '',
      group,
      renderBlocks(rest, band)),
    main && !behind ? tag('div', { class: 'kz-hero-media' }, picture(main, { loading: 'eager', ...drawnSizes(imageAttributes(main), ctx, 'hero', { side, height }) })) : ''),
  // A picture behind is the band's, as Band draws it, after the text, which a screen reader meets first. It keeps the
  // core's srcset, and its sizes is the band's, by the hero's height, where the core gives every image in a body the
  // body's.
  behind ? picture(main, { class: 'kz-band-picture', loading: 'eager', ...drawnSizes(imageAttributes(main), ctx, 'band', { height }) }) : '');
}

// ---------- section ----------

// In a body the core drew, eyebrows right before a heading join it in a heading group, as they do in a part drawn from
// its tree. An eyebrow is the only label of Konzilo's that a heading follows at the top of a body: a list's intro
// label stands before its list.
export function groupEyebrows(html) {
  const elements = topElements(html);
  const isLabel = (element) => element?.name === 'p' && element.attributes['data-konzilo-type'] === 'label' && element.attributes.class === undefined;
  const isBare = (element) => /^h[2-6]$/.test(element?.name ?? '') && element.attributes.class === undefined;
  const adjoining = (one, other) => html.slice(one.end, other.start).trim() === '';
  let out = '';
  let from = 0;
  for (let at = 0; at < elements.length; at += 1) {
    if (!isLabel(elements[at])) continue;
    let next = at;
    while (isLabel(elements[next + 1]) && adjoining(elements[next], elements[next + 1])) next += 1;
    const heading = elements[next + 1];
    if (!isBare(heading) || !adjoining(elements[next], heading)) {
      at = next;
      continue;
    }
    const classed = (element, name) => {
      const where = element.start + 1 + element.name.length;
      return `${html.slice(element.start, where)} class="${name}"${html.slice(where, element.end)}`;
    };
    out += html.slice(from, elements[at].start);
    out += `<hgroup class="kz-heading-group">${elements.slice(at, next + 1).map((label) => classed(label, 'kz-heading-group-eyebrow')).join('')}${classed(heading, 'kz-heading-group-heading')}</hgroup>`;
    from = heading.end;
    at = next + 1;
  }
  return out + html.slice(from);
}

// A call to action, `type="cta"`, on the section's Surface and with its anchor. Its text is what it
// holds but its actions, in the order written: an eyebrow right before its first heading with it in a heading group, a
// paragraph as it is, and any other block as any item's block, through its slot
// where it is a form, a post list, a component or a picture. Its actions stand after the text, at the end side. An
// eyebrow, a heading, a paragraph and the actions it draws from its tree, so a call to action of those alone asks the
// core for no slot. What the check refuses it draws with a warning: a block written after the actions among its words,
// before them, and the band neither in columns nor centred.
function callToAction(attrs, blocks, ctx, surface) {
  const band = within(ctx, surface);
  const actions = blocks.filter(isActions);
  const text = blocks.filter((node) => !isActions(node));
  const at = text.findIndex(isHeading);
  if (afterActions(blocks, isActions).length) ctx.warn('a :::section of the type cta holds a block after its actions; it is drawn among its words, before them');
  if (attrs.body === 'columns' || attrs.align === 'center') ctx.warn('a :::section of the type cta stands neither in columns nor centred, since its actions stand beside its words; it is drawn at the start edge, in one row');
  const words = [];
  for (let index = 0; index < text.length; index += 1) {
    const node = text[index];
    if (isEyebrow(node) && isHeading(text[index + 1]) && index === at - 1) continue;
    if (index === at) {
      // The section's own id wins over its heading's of the same name.
      const { id, ...own } = headingAttributes(node);
      const eyebrow = isEyebrow(text[index - 1]) ? [text[index - 1]] : [];
      words.push(tag('hgroup', { class: 'kz-heading-group' },
        eyebrow.map((one) => tag('p', { class: 'kz-heading-group-eyebrow', 'data-konzilo-type': 'label', ...markOf(one) }, inner(one))),
        tag(node.tagName, { class: 'kz-heading-group-heading', 'data-konzilo-type': 'heading-3', id: id === attrs.anchor ? undefined : id, ...own }, inner(node))));
    } else if (isElement(node, 'p') && !pictureOf(node)) words.push(outer(node));
    else words.push(renderBlocks([node], band));
  }
  return tag('section', { class: 'kz-band kz-cta-band', id: attrs.anchor || undefined, 'data-konzilo-surface': surface },
    tag('div', { class: 'kz-band-content kz-cta-band-content' },
      tag('div', { class: 'kz-cta-band-text' }, words),
      actions.length ? tag('div', { class: 'kz-cta-band-actions' }, actions.map((node) => renderNested(node, band))) : ''));
}

function section(attrs, blocks, ctx) {
  const surface = attrs.surface && attrs.surface !== 'page' ? attrs.surface : undefined;
  if (attrs.type === 'cta') return callToAction(attrs, blocks, ctx, surface);
  const band = within(ctx, surface);
  const kinds = blocks.map((node) => ({ kind: kindOf(node), text: isElement(node, 'p') ? textOf(node) : undefined }));
  const parts = sectionParts(kinds);
  const layout = sectionLayout(kinds, parts, { align: attrs.align, body: attrs.body, corners: cornerToCorner(ctx.design) });
  const out = [];
  if (parts.media.length) {
    const [first, ...badges] = parts.media.map((at) => blocks[at]);
    out.push(tag('div', { class: 'kz-section-media' },
      photo(first, drawnSizes(imageAttributes(first), ctx, 'section-photo', { layout: layout.photo })),
      badges.length ? tag('ul', { class: 'kz-section-badges', role: 'list' }, badges.map((badge) => tag('li', {}, picture(badge, drawnSizes(imageAttributes(badge), ctx, 'badge'))))) : ''));
  }
  if (parts.head.length) {
    const head = parts.head.map((at) => blocks[at]);
    const heading = head.find((node) => isElement(node, 'h2'));
    // The section's own id wins over its heading's of the same name.
    const { id, ...own } = headingAttributes(heading);
    out.push(tag('header', { class: 'kz-section-head' },
      tag('hgroup', { class: 'kz-heading-group' },
        head.filter(isEyebrow).map((eyebrow) => tag('p', { class: 'kz-heading-group-eyebrow', 'data-konzilo-type': 'label', ...markOf(eyebrow) }, inner(eyebrow))),
        tag('h2', { class: 'kz-heading-group-heading', 'data-konzilo-type': 'heading-2', id: id === attrs.anchor ? undefined : id, ...own }, inner(heading)),
        parts.deck !== null ? tag('p', { class: 'kz-heading-group-deck', 'data-konzilo-type': 'lead', 'data-konzilo-deck': parts.deckLong ? 'long' : undefined, ...markOf(blocks[parts.deck]) }, inner(blocks[parts.deck])) : ''),
      head.filter(isActions).map((node) => renderNested(node, band))));
  }
  // The body: each block as its slot drew it, the core's own drawing of it, where the core gave every block one, and
  // else from the tree.
  const body = blocks.slice(parts.media.length + parts.head.length);
  // Each block's slot asked for with the place the section's layout gives it: an accordion's, and a series' for any other.
  const places = placesInTree(body, layout);
  const slotted = body.map((node) => ctx.slotOf?.(node, directiveOf(node) === 'accordion' ? places.accordion : places.series));
  const drawn = body.length && slotted.every((html) => html !== undefined) ? groupEyebrows(slotted.join('\n')).trim() : renderBlocks(body, band);
  const rest = withBodySizes(drawn, ctx, layout);
  if (rest !== '') out.push(tag('div', { class: 'kz-section-body kz-body-text' }, rest));
  return tag('section', sectionAttributes({ anchor: attrs.anchor, surface, body: attrs.body, align: attrs.align }), tag('div', { class: 'kz-band-content' }, out));
}

// ---------- aside ----------

function aside(attrs, blocks, ctx) {
  const heading = blocks.find(isHeading);
  const plate = surfaceOf('fact-box', ctx.ground);
  const inside = placed(within(ctx, plate), 'aside');
  return tag('aside', { class: 'kz-fact-box', id: attrs.anchor || undefined, 'data-konzilo-surface': plate },
    blocks.map((node) => {
      if (isEyebrow(node)) return tag('p', { class: 'kz-fact-box-label', 'data-konzilo-type': 'label', ...markOf(node) }, inner(node));
      if (node === heading) {
        const { id, ...own } = headingAttributes(node);
        return tag(node.tagName, { class: 'kz-fact-box-heading', 'data-konzilo-type': 'heading-5', id: id === attrs.anchor ? undefined : id, ...own }, inner(node));
      }
      return renderBlocks([node], inside);
    }));
}

// ---------- callout ----------

// The icon of each status.
const STATUS_ICONS = Object.freeze({ info: 'info', success: 'circle-check', warning: 'triangle-alert', error: 'circle-x' });

// The status is told by its icon's name where the callout has a title of its own, and else in words in the title's place,
// beside an icon that then is decoration. Its title is the heading it begins with, after any eyebrows; a heading further
// down belongs to the text.
function callout(attrs, blocks, ctx) {
  const status = Object.hasOwn(STATUS_ICONS, attrs.status) ? attrs.status : 'info';
  const style = attrs.style === 'outlined' ? 'outlined' : 'filled';
  const surface = style === 'filled' ? `status-${status}` : undefined;
  const at = blocks.findIndex((node) => !isEyebrow(node));
  const title = isHeading(blocks[at]) ? blocks[at] : null;
  const eyebrows = title ? blocks.slice(0, at) : [];
  const look = { class: 'kz-callout-title', 'data-konzilo-type': 'heading-6' };
  const heading = title && tag(title.tagName, { ...look, ...headingAttributes(title) }, inner(title));
  const text = renderBlocks(title ? blocks.slice(at + 1) : blocks, placed(within(ctx, surface ?? ctx.ground), 'callout'));
  return tag('div', { class: 'kz-callout', role: 'note', 'data-konzilo-variant': status, 'data-konzilo-style': style, 'data-konzilo-surface': surface },
    tag('div', { class: 'kz-callout-heading' },
      iconHtml(STATUS_ICONS[status], 'kz-callout-icon', title ? ctx.words[status] : undefined),
      eyebrows.length ? headingGroup(eyebrows, title, heading) : heading ?? tag('p', look, escapeText(ctx.words[status]))),
    text === '' ? '' : tag('div', { class: 'kz-callout-content kz-body-text' }, text));
}

// ---------- sidenote ----------

// Its own paragraphs and the heading it may begin with, which is all the checks let it hold. A part's plate is drawn
// where the note stands in the text; beside it, the stylesheet takes the plate away (sidenote.css).
function sidenote(attrs, blocks, ctx) {
  const plate = surfaceOf('sidenote', ctx.ground);
  return tag('aside', { class: 'kz-sidenote', role: 'note', 'data-konzilo-type': 'small', 'data-konzilo-surface': plate },
    blocks.map((node, index) => (index === 0 && isHeading(node)
      ? tag(node.tagName, { class: 'kz-sidenote-heading', 'data-konzilo-type': 'heading-6', ...headingAttributes(node) }, inner(node))
      : renderBlocks([node], within(ctx, plate)))));
}

// ---------- list ----------

// An item of a Markdown list: its own content, without a loose list's paragraph, the lists it holds and their items.
function itemParts(item) {
  const lists = item.children.filter((child) => isElement(child, 'ul', 'ol'));
  const own = item.children.filter((child) => !isElement(child, 'ul', 'ol')).flatMap((child) => (isElement(child, 'p') ? child.children : [child]));
  return { own, lists, subs: lists.flatMap((list) => list.children.filter((child) => isElement(child, 'li'))) };
}
const ownHtml = (nodes) => inner({ children: nodes }).trim();
const itemsOfList = (list) => list.children.filter((child) => isElement(child, 'li'));
const labels = (intro, ctx) => intro.map((node) => (isElement(node, 'p') ? tag('p', { 'data-konzilo-type': 'label', ...markOf(node) }, inner(node)) : renderBlocks([node], ctx))).join('');

// A value as written, an address that may break where it is a mailto: link alone.
function valueHtml(nodes) {
  const parts = blocksOf(nodes);
  if (parts.length === 1 && isElement(parts[0], 'a')) return contactLink(parts[0]);
  return ownHtml(nodes);
}

// What a value or a description holds: its own words, drawn by `words`, and after them each list written under it as
// the core wrote it, so `<ul>` or `<ol>` with its `start`, its items' marks and links, their marks of the live preview,
// and every level under it.
function withLists(sub, words) {
  const { own, lists } = itemParts(sub);
  return [words(own), lists.map(outer)];
}

function markList(list, markers, level = 1) {
  for (const [name, value] of Object.entries(markerAttributes(markers, level, list.tagName === 'ol'))) list.properties[hastName(name)] = value;
  for (const item of itemsOfList(list)) for (const child of item.children) if (isElement(child, 'ul', 'ol')) markList(child, markers, level + 1);
}

// The main action is the link written in bold: bold round the link, or all the link's words in bold. Bold on a part of
// its words is a mark on the label, which a button does not draw.
function inBold(item, link) {
  const words = blocksOf(link.children);
  return [...walk(item)].some((node) => node.tagName === 'strong' && [...walk(node)].includes(link)) || (words.length > 0 && words.every((node) => isElement(node, 'strong')));
}

function actions(list) {
  return tag('ul', { class: 'kz-actions', role: 'list', ...markOf(list) }, itemsOfList(list).map((item) => {
    const link = [...walk(item)].find((node) => node.tagName === 'a');
    if (!link) return tag('li', markOf(item), inner(item));
    const main = inBold(item, link);
    const { class: _, href, ...own } = attributesFrom(link);
    const label = escapeText(textOf(link).trim());
    const known = serviceOf(href);
    const values = { class: 'kz-action', href, ...own, 'data-konzilo-main-action': main ? '' : undefined };
    return tag('li', markOf(item), known
      ? tag('a', { ...values, 'data-konzilo-service': known.service }, iconHtml(known.icon), tag('span', { class: 'kz-action-label' }, label))
      : tag('a', values, label));
  }));
}

// A figure of Key Figures from a list item: the bold it begins with is the value, the words after it the label, before
// the value in document order, and each sub-item a note. An item that begins with no bold is drawn as a label alone, as
// written.
function figure(item) {
  const { own, subs } = itemParts(item);
  const at = own.findIndex((node) => !(node.type === 'text' && node.value.trim() === ''));
  const bold = isElement(own[at], 'strong') ? own[at] : null;
  const label = bold ? own.slice(at + 1) : own;
  return tag('div', { class: 'kz-key-figures-item', ...markOf(item) },
    tag('dt', { 'data-konzilo-type': 'small' }, ownHtml(label)),
    bold ? tag('dd', { class: 'kz-key-figures-value', 'data-konzilo-type': 'heading-1' }, inner(bold)) : '',
    subs.map((sub) => tag('dd', { class: 'kz-key-figures-note', 'data-konzilo-type': 'small', ...markOf(sub) }, ownHtml(itemParts(sub).own))));
}

function list(attrs, blocks, ctx) {
  const at = blocks.findIndex((node) => isElement(node, 'ul', 'ol'));
  if (at < 0) {
    ctx.warn('a :::list holds no Markdown list');
    return renderBlocks(blocks, ctx);
  }
  const [intro, body, outro] = [blocks.slice(0, at), blocks[at], blocks.slice(at + 1)];
  const after = renderBlocks(outro, placed(ctx, 'list'));
  switch (attrs.type) {
    case 'description':
      return labels(intro, ctx) + tag('dl', { class: 'kz-description-list', ...markOf(body) }, itemsOfList(body).map((item) => {
        const { own, subs } = itemParts(item);
        return tag('div', { class: 'kz-description-list-item', ...markOf(item) }, tag('dt', { 'data-konzilo-type': 'heading-6' }, ownHtml(own)),
          subs.map((sub) => tag('dd', markOf(sub), withLists(sub, ownHtml))));
      })) + after;
    case 'values':
      return labels(intro, ctx) + tag('dl', { class: 'kz-value-list', ...markOf(body) }, itemsOfList(body).map((item) => {
        const { own, subs } = itemParts(item);
        return tag('div', { class: 'kz-value-list-item', ...markOf(item) }, tag('dt', { 'data-konzilo-type': 'small' }, ownHtml(own)),
          subs.map((sub) => tag('dd', { class: 'kz-value-list-value', ...markOf(sub) }, withLists(sub, valueHtml))));
      })) + after;
    case 'logos': {
      const { label, rest } = introParts(intro);
      const id = label ? ctx.id('logos') : undefined;
      return tag('div', { class: 'kz-logos', 'data-konzilo-colors': logoColors(attrs.colors, components.list.attributes.colors.values) },
        label ? tag('p', { class: 'kz-logos-label', id, 'data-konzilo-type': 'label', ...markOf(label) }, inner(label)) : '',
        introBlocks(rest, 'kz-logos-intro', ctx),
        tag('ul', { class: 'kz-logos-list', role: 'list', 'aria-labelledby': id, ...markOf(body) }, itemsOfList(body).map((item) => {
          const link = [...walk(item)].find((node) => node.tagName === 'a');
          const image = [...walk(item)].find((node) => node.tagName === 'img');
          if (!image) return tag('li', markOf(item), inner(item));
          const logo = drawnLogo(attributesFrom(image), voidTag('img', { ...attributesFrom(image), alt: image.properties.alt ?? '', ...drawnSizes(attributesFrom(image), ctx, 'logo') }), LOGO_MASK.list);
          return tag('li', markOf(item), link ? tag('a', attributesFrom(link), logo) : logo);
        }))) + after;
    }
    case 'actions':
      return labels(intro, ctx) + actions(body) + after;
    case 'figures':
      return labels(intro, ctx) + tag('dl', { class: 'kz-key-figures', ...markOf(body) }, itemsOfList(body).map(figure)) + after;
    default:
      if (attrs.type) ctx.warn(`a :::list of the type ${attrs.type}, which Konzilo does not draw, stands as a plain list`);
      if (attrs.markers) markList(body, attrs.markers);
      return renderBlocks(intro, placed(ctx, 'list')) + outer(body) + after;
  }
}

// ---------- cards: series, steps, reasons ----------

function cards(attrs, blocks, ctx) {
  const { intro, items } = cardItems(blocks);
  const numbering = markerAttributes(attrs.markers, 1, true);
  const sign = markerAttributes(attrs.markers, 1, false);
  const navigation = attrs.type === 'navigation';
  // Cards that lead on take no markers, which the check refuses; drawn all the same, they are left out with a warning,
  // and each card is a link card.
  if (navigation && attrs.markers !== undefined) ctx.warn(`a :::cards of the type navigation takes no markers; markers="${attrs.markers}" is left out, and each card is drawn as a link card`);
  // People's cards take no markers, picture behind or symbol, which the check refuses; drawn all the same, they are left
  // out, and the series stays one of people.
  const people = attrs.type === 'people';
  const pictured = items.some((item) => [...item.before, ...item.blocks].some((node) => pictureOf(node)));
  const headingOf = (item, name, type = 'heading-5') => tag(item.heading.tagName, { class: name, 'data-konzilo-type': type, ...headingAttributes(item.heading) }, inner(item.heading));
  const withActions = items.map((item) => item.blocks.some(isActions));
  const actionCards = withActions.includes(true) && withActions.includes(false);
  if (people) {
    const options = { people, actionCards, count: items.length };
    return renderBlocks(intro, ctx) + tag('div', { class: 'kz-card-grid kz-cards' }, items.map((item) => card(item, options, ctx)));
  }
  // Steps: numbered as written, or marked by their headings, each heading as written standing where a number would, in
  // the mark's look.
  const marked = attrs.markers === 'heading';
  if ((marked || numbering['data-konzilo-numbering']) && !navigation) {
    return renderBlocks(intro, ctx) + tag('ol', { class: 'kz-timeline', ...(marked ? { 'data-konzilo-marker': 'heading' } : numbering) }, items.map((item) => tag('li', { class: 'kz-timeline-item' },
      headingOf(item, 'kz-timeline-heading', marked ? 'heading-6' : 'heading-5'), renderBlocks([...item.before, ...item.blocks], placed(ctx, { series: items.length })))));
  }
  if (sign['data-konzilo-sign'] && !pictured && !attrs.picture && !attrs.symbol && !navigation) {
    return renderBlocks(intro, ctx) + tag('ul', { class: 'kz-reasons', role: 'list', ...sign }, items.map((item) => tag('li', { class: 'kz-reason' },
      headingOf(item, 'kz-reason-heading'), renderBlocks([...item.before, ...item.blocks], placed(ctx, { series: items.length })))));
  }
  const options = {
    behind: attrs.picture === 'behind',
    symbol: attrs.symbol === 'item' || attrs.symbol === 'heading' ? attrs.symbol : undefined,
    navigation,
    actionCards,
    // Every item counts towards the series' columns, with a picture or not (cards.css).
    count: items.length,
  };
  const series = {
    'data-konzilo-picture': options.behind ? 'behind' : undefined,
    'data-konzilo-symbol': options.symbol,
  };
  if (navigation) {
    const { label, rest } = introParts(intro);
    const id = label ? ctx.id('navigation') : undefined;
    // A navigation landmark takes a name. With an intro that gives no label it has the site's word for one, as a table
    // of contents has; with no intro it is left without one.
    return tag('nav', { class: 'kz-cards-nav', 'aria-labelledby': id, 'aria-label': !label && intro.length ? ctx.words.seeAlso : undefined },
      label ? tag('div', { class: 'kz-cards-label', id }, tag('p', { 'data-konzilo-type': 'label', ...markOf(label) }, inner(label))) : '',
      introBlocks(rest, 'kz-cards-intro', ctx),
      tag('ul', { class: 'kz-card-grid kz-cards', role: 'list', ...series }, items.map((item) => tag('li', {}, card(item, options, ctx)))));
  }
  return renderBlocks(intro, ctx) + tag('div', { class: 'kz-card-grid kz-cards', ...(pictured ? sign : {}), ...series }, items.map((item) => card(item, options, ctx)));
}

// One item of a series. A person's card is Card's person variant: its heading is never a link over the card, and its
// contacts, the paragraphs that are one link to a number or an address, stand together in its list of contacts, where
// the first of them is written, each an ordinary link with its icon.
function card(item, { behind, symbol, navigation, people = false, actionCards, count }, ctx) {
  const blocks = [...item.before, ...item.blocks];
  const pictureBlock = blocks.find((node) => pictureOf(node));
  const eyebrows = blocks.filter(isEyebrow);
  const rest = blocks.filter((node) => node !== pictureBlock && !eyebrows.includes(node));
  const link = [...walk(item.heading)].find((node) => node.tagName === 'a');
  // A link in any block of the card, its eyebrow among them, keeps the card from being a link as a whole.
  const otherLink = [...eyebrows, ...rest].some((node) => [...walk(node)].some((element) => element.tagName === 'a'));
  const whole = !!link && !otherLink && !people;
  const hasActions = rest.some(isActions);
  const surface = behind && pictureBlock ? surfaceOf('behind-card', ctx.ground)
    : whole ? surfaceOf('link-card', ctx.ground)
      : hasActions && actionCards ? surfaceOf('action-card', ctx.ground) : undefined;
  if (whole) link.properties = { className: ['kz-card-link'], ...link.properties };
  // A symbol is decorative beside the heading that names the card, so its alternative text is empty. It is drawn in the
  // accent by its own shape, the narrowest of the core's versions the mask's source (one-color.js).
  const { src: symbolSrc, srcset: symbolSrcset } = pictureBlock ? imageAttributes(pictureBlock) : {};
  const mark = symbol && pictureBlock ? tag('span', oneColor(narrowestVersion(symbolSrc, symbolSrcset), { class: 'kz-card-symbol' }), picture(pictureBlock, { alt: '', ...drawnSizes(imageAttributes(pictureBlock), ctx, 'symbol', { layout: symbol }) })) : '';
  const inside = placed(within(ctx, surface ?? ctx.ground), { series: count });
  const heading = headingAttributes(item.heading);
  const contacts = people ? rest.filter((node) => contactIn(node)) : [];
  return tag('article', { class: 'kz-card', 'data-konzilo-variant': navigation ? 'link' : people ? 'person' : undefined, 'data-konzilo-surface': surface ?? undefined },
    pictureBlock && !symbol ? picture(pictureBlock, { class: 'kz-card-picture', ...drawnSizes(imageAttributes(pictureBlock), ctx, 'series', { count, behind, person: people }) }) : '',
    symbol === 'item' ? mark : '',
    eyebrows.map((eyebrow) => tag('p', { class: 'kz-card-eyebrow', 'data-konzilo-type': 'label', ...markOf(eyebrow) }, inner(eyebrow))),
    tag(item.heading.tagName, { class: 'kz-card-heading', 'data-konzilo-type': 'heading-5', ...heading }, symbol === 'heading' ? mark : '', inner(item.heading)),
    rest.map((node) => {
      if (contacts.includes(node)) return node === contacts[0] ? tag('ul', { class: 'kz-card-contacts', 'data-konzilo-type': 'small' }, contacts.map(personContact)) : '';
      if (isElement(node, 'p') && !pictureOf(node)) {
        const lone = loneLink(node);
        return tag('p', { class: 'kz-card-text', 'data-konzilo-type': 'small', ...markOf(node) }, lone ? contactLink(lone) : inner(node));
      }
      return renderBlocks([node], inside);
    }),
    navigation ? iconHtml('arrow-right', 'kz-card-arrow') : '');
}

// ---------- accordion, tabs, toc, choice ----------

// What withSeriesSizes() reads of the accordion's markup, which accordion() writes: its root's class and its mark of an
// accordion of questions, and each item's and its answer's class.
const ACCORDION_MARKUP = Object.freeze({ accordion: 'kz-accordion', questions: 'data-konzilo-all-questions', item: 'kz-accordion-item', answer: 'kz-accordion-content' });

function accordion(attrs, blocks, ctx) {
  const { intro, items } = itemsOf(blocks);
  const single = attrs.expand === 'one';
  const name = single ? ctx.id('accordion') : undefined;
  const questions = allQuestions(items.map((item) => textOf(item.heading)));
  // An answer of an accordion of questions stands 2.5em in, which the place of a block in it says (blockPlace()).
  const answer = { ...placed(ctx, 'accordion'), questions };
  return renderBlocks(intro, ctx) + tag('div', {
    class: ACCORDION_MARKUP.accordion, 'data-konzilo-accordion-mode': single ? 'single' : 'multiple',
    [ACCORDION_MARKUP.questions]: questions ? '' : undefined,
  }, items.map((item, index) => tag('details', { class: ACCORDION_MARKUP.item, name, open: attrs.first === 'open' && index === 0 },
    tag('summary', { class: 'kz-accordion-summary' },
      tag(item.heading.tagName, { class: 'kz-accordion-label', 'data-konzilo-type': 'heading-6', ...headingAttributes(item.heading) }, inner(item.heading)),
      iconHtml('chevron-down', 'kz-accordion-chevron')),
    tag('div', { class: `kz-body-text ${ACCORDION_MARKUP.answer}` }, renderBlocks(item.blocks, answer)))));
}

function tabs(attrs, blocks, ctx) {
  const { intro, items } = itemsOf(blocks);
  const name = ctx.id('tabs');
  const { label, rest } = introParts(intro);
  return tag('div', { class: 'kz-tabs', role: label ? 'group' : undefined, 'aria-labelledby': label ? name : undefined },
    label ? tag('div', { class: 'kz-tabs-label', id: name }, tag('p', { 'data-konzilo-type': 'label', ...markOf(label) }, inner(label))) : '',
    introBlocks(rest, 'kz-tabs-intro', ctx),
    items.map((item, index) => {
      raise(item.blocks);
      const parts = panelParts(item.blocks.map((node) => ({ component: isComponent(node) })));
      const inside = { ...placed(ctx, 'tabs'), raised: true };
      const panel = parts
        ? tag('div', { class: 'kz-tabs-text' }, renderBlocks(parts.text.map((at) => item.blocks[at]), inside)) + tag('div', { class: 'kz-tabs-parts' }, renderBlocks(parts.parts.map((at) => item.blocks[at]), inside))
        : renderBlocks(item.blocks, inside);
      // A tab has no element of its own for its heading's mark but its summary.
      return tag('details', { class: 'kz-tabs-item', name, open: index === 0 },
        tag('summary', { class: 'kz-tabs-tab', ...markOf(item.heading) }, inner(item.heading)), tag('div', { class: 'kz-tabs-panel' }, panel));
    }));
}

function toc(attrs, blocks, ctx, { loader = '' } = {}) {
  const { intro, items } = itemsOf(blocks);
  const id = ctx.id('toc');
  const label = intro.length ? intro[0] : null;
  if (intro.length > 1) ctx.warn('a :::toc whose intro is more than its label; the rest is left out');
  return tag('div', { class: 'kz-reading-area', 'data-konzilo-side': 'start', 'data-konzilo-stack': 'before' },
    tag('div', { class: 'kz-reading-area-aside' }, tag('aside', { class: 'kz-aside-block', 'data-konzilo-sticky': 'true' },
      tag('nav', { class: 'kz-toc', 'aria-labelledby': label ? id : undefined, 'aria-label': label ? undefined : ctx.words.contents, 'data-konzilo-type': 'small', 'data-konzilo-follow': '' },
        label ? tag('p', { class: 'kz-toc-label', id, 'data-konzilo-type': 'heading-6', ...markOf(label) }, isElement(label, 'p') || isEyebrow(label) || directiveOf(label) === 'small' ? inner(label) : escapeText(textOf(label))) : '',
        tag('ol', { role: 'list' }, items.filter((item) => item.heading.properties?.id !== undefined)
          .map((item) => tag('li', {}, tag('a', { href: `#${item.heading.properties.id}` }, escapeText(textOf(item.heading).trim()))))),
        loader))),
    tag('div', { class: 'kz-reading-area-flow' }, items.map((item) => outer(item.heading) + renderBlocks(item.blocks, placed(ctx, 'toc')))));
}

function choice(attrs, blocks, ctx) {
  const { intro, items } = itemsOf(blocks);
  const name = ctx.id('choice');
  const labelled = intro.length > 0;
  return tag('div', { class: 'kz-choice', role: labelled ? 'group' : undefined, 'aria-labelledby': labelled ? name : undefined },
    labelled ? tag('div', { class: 'kz-choice-label', id: name }, renderBlocks(intro, ctx)) : '',
    items.map((item) => {
      raise(item.blocks);
      const onlyForm = item.blocks.length === 1 && directiveOf(item.blocks[0]) === 'form';
      const plate = onlyForm ? undefined : surfaceOf('choice-panel', ctx.ground);
      return tag('details', { class: 'kz-choice-item', name },
        tag('summary', { class: 'kz-choice-answer', 'data-konzilo-surface': surfaceOf('choice-answer', ctx.ground), ...markOf(item.heading) }, inner(item.heading)),
        tag('div', { class: 'kz-choice-panel', 'data-konzilo-surface': plate }, renderBlocks(item.blocks, { ...placed(within(ctx, plate ?? ctx.ground), 'choice'), raised: true })));
    }));
}

// ---------- the text roles and the breadcrumbs ----------

/**
 * The page's breadcrumbs, with the design's settings, from the core's levels in the page's context, the page's own level
 * shown or hidden as the design's `current` says: nothing where no step but the start page is
 * left to show.
 * @param {object} ctx The page's context.
 */
export function breadcrumbsHtml(ctx) {
  const [home, ...rest] = ctx.breadcrumbs ?? [];
  if (!home) return '';
  const levels = rest.map((level, at) => (at === rest.length - 1 ? { label: level.name } : { label: level.name, href: level.href }));
  const props = breadcrumbProps(ctx.design.settings.breadcrumbs, ctx.siteName, { levels, home: home.href, homeWord: home.name });
  // The design's `current` says whether the page itself is the last of them, whatever the core's setting for its type,
  // which marks the level `hidden` for the core's own Breadcrumbs.
  const current = props.current !== false;
  const shown = props.items.length - (current ? 0 : 1);
  if (shown < 2) return '';
  return tag('nav', {
    class: 'kz-breadcrumbs', 'aria-label': ctx.words.breadcrumbs, 'data-konzilo-type': 'small', 'data-konzilo-separator': props.separator ?? 'slash',
    'data-konzilo-home': props.home ?? 'word', 'data-konzilo-current': String(current), 'data-konzilo-narrow': props.narrow ?? 'whole',
  }, tag('ol', { role: 'list' }, props.items.map((item, index) => tag('li', {},
    index > 0 ? '<span class="kz-breadcrumbs-separator" aria-hidden="true"></span>' : '',
    index === props.items.length - 1 ? tag('span', { 'aria-current': 'page' }, escapeText(item.label))
      : item.href ? tag('a', { href: item.href }, index === 0 ? iconHtml('house', 'kz-breadcrumbs-house') : '', tag('span', { class: 'kz-breadcrumbs-label' }, escapeText(item.label)))
        : tag('span', {}, escapeText(item.label))))));
}

const RENDERERS = {
  hero, section, aside, callout, sidenote, list, cards, accordion, tabs, toc, choice,
  eyebrow: (attrs, children) => tag('p', { 'data-konzilo-type': 'label' }, inner({ children })),
  small: (attrs, children) => tag('p', { class: 'kz-fine-print', 'data-konzilo-type': 'small' }, inner({ children })),
  breadcrumbs: (attrs, children, ctx) => breadcrumbsHtml(ctx),
};

// The directives whose body is blocks, which the core gives a slot for each.
const CONTAINERS = new Set(Object.entries(components).filter(([, one]) => one.body === 'blocks').map(([name]) => name));

// A directive drawn with `slotOf(node)`, the HTML a block at the top of its body has through its slot, or undefined.
function draw(name, attributes, content, ctx, slotOf, { loader } = {}) {
  if (!Object.hasOwn(RENDERERS, name)) throw new Error(`Konzilo draws no component ${name}; it draws ${DIRECTIVES.join(', ')}.`);
  const nodes = content?.children ?? [];
  const children = name === 'eyebrow' || name === 'small' ? nodes : blocksOf(nodes);
  return RENDERERS[name](attributes ?? {}, children, { ...ctx, slotOf }, { loader });
}

// The name of the slot through which the core gives a component the node at `index` in its tree (the core's
// blockSlot()).
const slotName = (index) => `block-${index}`;

/**
 * The slots a directive's component asks the core for, by name, in the order of its body: `block-<index>` for each
 * block at the top of its body it draws through its slot (throughSlot()), every block of a section's body. A component
 * renders these, and only these, before it draws, since Astro renders a slot only when it is asked for, and a block
 * rendered is one more on the page, its pictures' dialogs and its ids counted. Each with the place its block stands in,
 * where the part knows it (blockPlace()), which the component renders the slot with, so that the core hands it on.
 * Worked out by drawing a copy of the tree, which a renderer may change, with no id counted and no warning given.
 * @param {string} name @param {object} attributes @param {object | undefined} content @param {object} ctx
 * @param {{ place?: unknown }} [options] As renderDirective() takes them.
 * @returns {{ name: string, place?: unknown }[]}
 */
export function blockSlots(name, attributes, content, ctx, { place } = {}) {
  if (!CONTAINERS.has(name) || !content) return [];
  const copy = structuredClone(content);
  const indexes = new Map((copy.children ?? []).map((node, index) => [node, index]));
  const asked = new Map();
  const slotOf = (node, where) => {
    if (!indexes.has(node)) return undefined;
    if (!asked.has(indexes.get(node))) asked.set(indexes.get(node), where);
    return '';
  };
  draw(name, attributes, copy, { ...ctx, place, id: (prefix) => `${prefix}-0`, warn: () => {} }, slotOf);
  return [...asked].sort(([a], [b]) => a - b).map(([index, where]) => (where === undefined ? { name: slotName(index) } : { name: slotName(index), place: where }));
}

/**
 * A directive as Konzilo draws it.
 * @param {string} name The directive's name, one of DIRECTIVES.
 * @param {object} attributes Its attributes, as the core hands its component them: typed, with their defaults.
 * @param {object | undefined} content Its body as the core's tree, a hast root; none for `breadcrumbs`.
 * @param {object} ctx The page's context (context.js).
 * @param {{ slots?: Record<string, string>, block?: string, loader?: string, place?: unknown }} [options] `slots`: the
 *   HTML the core rendered for each slot blockSlots() names, by its name, where the core gave it; a block without one is
 *   drawn from the tree. `block`: the directive's mark in the live preview, which its root takes; `loader`: for `toc`,
 *   the polyfill's loader its following menu ends with, which only a component can give, having the polyfill's address
 *   (Toc.astro); `place`: the place the core gave the component, where the part around it said one (blockPlace()).
 * @returns {string} Its HTML.
 */
export function renderDirective(name, attributes, content, ctx, { slots = {}, block, loader, place } = {}) {
  const names = new Map((content?.children ?? []).map((node, index) => [node, slotName(index)]));
  const slotOf = (node) => (names.has(node) && Object.hasOwn(slots, names.get(node)) ? String(slots[names.get(node)] ?? '') : undefined);
  return withMark(draw(name, attributes, content, { ...ctx, place }, slotOf, { loader }), block);
}
