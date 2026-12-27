// The markup that more than one part of a page has, each piece written once: for a component of a body, which reads it
// from its tree (render.js), for a page part, which has it from a template (parts.js), and for the Astro component of the
// same name (../../astro/components/). Whoever calls hands over HTML that is safe to write.
import { serviceOf } from '../directives/actions.js';
import { iconHtml } from '../directives/icons.js';
import { surfaceOf } from '../directives/surfaces.js';
import { escapeAttribute, escapeText, headingName, tag, voidTag } from './html.js';

// A piece's own class with those a template gives its component.
const classed = (own, given) => [own, given].filter(Boolean).join(' ');

// ---------- A heading group ----------

// What is written on each of a heading group's words: on those drawn here, and on those the core drew, which are given it
// (retagged()). `type` is the heading's text style, and `long` says that the deck has many words.
export const eyebrowLook = () => ({ class: 'kz-heading-group-eyebrow', 'data-konzilo-type': 'label' });
export const headingLook = (type) => ({ class: 'kz-heading-group-heading', 'data-konzilo-type': type });
export const deckLook = (long) => ({ class: 'kz-heading-group-deck', 'data-konzilo-type': 'lead', 'data-konzilo-deck': long ? 'long' : undefined });

// A heading group round words already drawn, in the element `name`.
export const grouped = (words, name = 'hgroup') => tag(name, { class: 'kz-heading-group' }, words);

/**
 * A heading group: its eyebrows, its heading, its subheadline and its deck, those it has.
 * @param {object} words Each `{ html, attributes }`, its HTML and any attribute besides, such as its mark or its id.
 * @param {{ html: string, attributes?: object }[]} [words.eyebrows]
 * @param {{ name: string, type?: string, html: string, attributes?: object } | string} words.heading Its element and its
 *   text style too, or its HTML where its part draws it itself.
 * @param {{ html: string }} [words.subheadline]
 * @param {{ html: string, long?: boolean, attributes?: object } | null} [words.deck]
 * @param {string} [name] The group's own element, where it is no `hgroup`.
 */
export function headingGroup({ eyebrows = [], heading, subheadline, deck }, name) {
  return grouped([
    eyebrows.map(({ html, attributes }) => tag('p', { ...eyebrowLook(), ...attributes }, html)),
    typeof heading === 'string' ? heading : tag(heading.name, { ...headingLook(heading.type), ...heading.attributes }, heading.html),
    subheadline ? tag('p', { class: 'kz-heading-group-subheadline' }, subheadline.html) : '',
    deck ? tag('p', { ...deckLook(deck.long), ...deck.attributes }, deck.html) : '',
  ], name);
}

// ---------- Links ----------

/**
 * An action, a link drawn as a button, or by its icon where it leads to a service the design knows.
 * @param {{ href: string, words: string, main: boolean, attributes?: object }} link `words` as text; `main`, whether it is
 *   the main action, a filled button.
 */
export function actionLink({ href, words, main, attributes = {} }) {
  const known = serviceOf(href);
  const values = { class: 'kz-action', href, ...attributes, 'data-konzilo-main-action': main ? '' : undefined };
  return known
    ? tag('a', { ...values, 'data-konzilo-service': known.service }, iconHtml(known.icon), tag('span', { class: 'kz-action-label' }, escapeText(words)))
    : tag('a', values, escapeText(words));
}

// A row of actions, each an <li>.
export const actionsRow = (items, attributes = {}) => tag('ul', { class: 'kz-actions', role: 'list', ...attributes }, items);

// An e-mail address's words with a place to break after each @ and before each full stop, for a long one in a narrow box.
export const breakable = (address) => escapeText(address).replace(/@/g, '@<wbr>').replace(/\./g, '<wbr>.');

// ---------- A text with something beside it ----------

/**
 * A column of text with an aside beside it, written in reading order; reading-area.css places them.
 * @param {{ side?: 'end' | 'start' | 'none', stack?: 'before' | 'after', class?: string }} [props] `side`, where the aside
 *   stands, and `stack`, where it goes in a narrow window; any attribute besides.
 * @param {{ flow?: string, aside?: string, bodyText?: boolean }} [parts] The HTML of each, an aside left out where it is
 *   not given; `bodyText`, whether the text has the typography of a body.
 */
export function readingArea({ side = 'end', stack = 'before', class: className, ...attributes } = {}, { flow = '', aside, bodyText = false } = {}) {
  const beside = aside === undefined ? '' : tag('div', { class: 'kz-reading-area-aside' }, aside);
  return tag('div', { ...attributes, class: classed('kz-reading-area', className), 'data-konzilo-side': side, 'data-konzilo-stack': stack },
    stack === 'before' ? beside : '',
    tag('div', { class: classed('kz-reading-area-flow', bodyText && 'kz-body-text') }, flow),
    stack === 'after' ? beside : '');
}

/**
 * The menu of a text's headings, which marks where the reader is (reading-area.css): each heading a link to its id.
 * @param {{ id: string, words: string }[]} stops Each heading's id and its words as HTML.
 * @param {{ label?: { html: string, id: string, attributes?: object }, name?: string, loader?: string }} [options]
 *   `label`, the line over them, which names the menu; `name`, what names it where it has no label; `loader`, the HTML of
 *   the polyfill's loader it ends with, which only a component can give.
 */
export function headingsMenu(stops, { label, name, loader = '' } = {}) {
  return tag('nav', { class: 'kz-toc', 'aria-labelledby': label?.id, 'aria-label': label ? undefined : name, 'data-konzilo-type': 'small', 'data-konzilo-follow': '' },
    label ? tag('p', { class: 'kz-toc-label', id: label.id, 'data-konzilo-type': 'heading-6', ...label.attributes }, label.html) : '',
    tag('ol', { role: 'list' }, stops.map(({ id, words }) => tag('li', {}, `<a href="#${escapeAttribute(id)}">${words}</a>`))),
    loader);
}

/**
 * An aside, beside or among the text, with a heading of its own where it is given one.
 * @param {{ heading?: string, level?: number, sticky?: boolean, surface?: string, class?: string }} [props] `heading`, its
 *   words as HTML, and its `level`; `sticky`, whether it follows the reader in a Reading Area; `surface`, the Surface it
 *   stands on; any attribute besides.
 * @param {string} [html] What it holds.
 */
export function asideBlock({ heading, level, sticky = false, surface, class: className, ...attributes } = {}, html = '') {
  return tag('aside', { ...attributes, class: classed('kz-aside-block', className), 'data-konzilo-sticky': sticky ? 'true' : undefined, 'data-konzilo-surface': surface },
    heading ? tag(headingName(level, 2), { 'data-konzilo-type': 'heading-6' }, heading) : '',
    html);
}

// ---------- A callout and a sidenote ----------

// The icon of each status.
const STATUS_ICONS = Object.freeze({ info: 'info', success: 'circle-check', warning: 'triangle-alert', error: 'circle-x' });

const CALLOUT_STYLES = new Set(['filled', 'outlined']);

/**
 * A callout's `status` and `style`, each its first value where it is given none it takes, and the `surface` it stands on,
 * which what it holds then stands on too: its status's where it is filled, and none where it is outlined.
 * @param {{ status?: string, style?: string }} given
 */
export function calloutLook({ status, style }) {
  const known = Object.hasOwn(STATUS_ICONS, status ?? '') ? status : 'info';
  return style === 'outlined' ? { status: known, style } : { status: known, style: 'filled', surface: `status-${known}` };
}

/**
 * A callout, a note set apart from the text. The status is told by its icon's name where the callout has a heading, and
 * else in words in the heading's place, beside an icon that then is decoration.
 * @param {{ status?: string, style?: string, heading?: string, level?: number, role?: string, class?: string }} [props]
 *   `status`, `info`, `success`, `warning` or `error`; `style`, `filled` or `outlined`, or else CSS for the
 *   callout, which is then filled; `heading`, its words as HTML, and its `level`; any attribute besides, such as `role`, for one that is a live region.
 * @param {{ html?: string, words: object, eyebrows?: object[], headingAttributes?: object }} parts `html`, what it holds;
 *   `words`, the page's own, each status's by its name; `eyebrows`, over the heading, as a heading group takes them; and
 *   `headingAttributes`, any attribute the heading has besides, such as its id.
 */
export function callout({ status: given, style: styled, heading, level, class: className, ...attributes } = {}, { html = '', words, eyebrows = [], headingAttributes = {} }) {
  const { status, style, surface } = calloutLook({ status: given, style: styled });
  // The callout's own setting, and else a template's CSS, as on any element.
  const css = CALLOUT_STYLES.has(styled) ? undefined : styled;
  const look = { class: 'kz-callout-title', 'data-konzilo-type': 'heading-6' };
  const title = heading ? tag(headingName(level, 3), { ...look, ...headingAttributes }, heading) : tag('p', look, escapeText(words[status]));
  return tag('div', { class: classed('kz-callout', className), role: 'note', style: css, ...attributes, 'data-konzilo-variant': status, 'data-konzilo-style': style, 'data-konzilo-surface': surface },
    tag('div', { class: 'kz-callout-heading' },
      iconHtml(STATUS_ICONS[status], 'kz-callout-icon', heading ? words[status] : undefined),
      eyebrows.length ? headingGroup({ eyebrows, heading: title }) : title),
    html.trim() === '' ? '' : tag('div', { class: 'kz-callout-content kz-body-text' }, html));
}

/**
 * A sidenote, a short note on the text beside it, and no landmark. Its plate is drawn where the note stands in the text;
 * beside it, the stylesheet takes the plate away (sidenote.css).
 * @param {{ heading?: string, level?: number, surface?: string, class?: string }} [props] `heading`, its words as HTML,
 *   and its `level`; `surface`, its plate, the page's where it is left out; any attribute besides.
 * @param {{ html?: string, headingAttributes?: object }} [parts] `html`, its paragraphs, and `headingAttributes`, any
 *   attribute the heading has besides, such as its id.
 */
export function sidenote({ heading, level, surface = surfaceOf('sidenote'), class: className, ...attributes } = {}, { html = '', headingAttributes = {} } = {}) {
  return tag('aside', { class: classed('kz-sidenote', className), role: 'note', ...attributes, 'data-konzilo-type': 'small', 'data-konzilo-surface': surface },
    heading ? tag(headingName(level, 3), { class: 'kz-sidenote-heading', 'data-konzilo-type': 'heading-6', ...headingAttributes }, heading) : '',
    html);
}

// ---------- A card ----------

/**
 * A series of cards, whose number sets its columns (cards.css).
 * @param {string | string[]} cards Each card's HTML, or in a list each `<li>`'s.
 * @param {object} [attributes] Any attribute of the series besides its class.
 * @param {string} [name] Its element, `ul` where it is a list.
 */
export const cardGrid = (cards, { class: className, ...attributes } = {}, name = 'div') => tag(name, { class: classed('kz-card-grid kz-cards', className), ...attributes }, cards);

/**
 * A card: its picture, its eyebrows, its heading and what it holds under it, those it has.
 * @param {object} parts
 * @param {string} [parts.picture] Its `<img class="kz-card-picture">`, or the symbol that stands in its place.
 * @param {{ html: string, attributes?: object }[]} [parts.eyebrows]
 * @param {{ name?: string, type?: string, html: string, attributes?: object }} [parts.heading] Its element, its text
 *   style, its words as HTML, and any attribute besides, such as its id.
 * @param {string | string[]} [parts.html] What it holds.
 * @param {boolean} [parts.together] Whether its words stand in a box of their own, as beside a picture.
 * @param {{ variant?: string, surface?: string, class?: string }} [props] `variant`, what kind of card it is; `surface`,
 *   its plate; any attribute besides.
 */
export function card({ picture = '', eyebrows = [], heading, html = '', together = false }, { variant, surface, class: className, ...attributes } = {}) {
  const words = [
    eyebrows.map((eyebrow) => tag('p', { class: 'kz-card-eyebrow', 'data-konzilo-type': 'label', ...eyebrow.attributes }, eyebrow.html)),
    heading ? tag(heading.name ?? 'h3', { class: 'kz-card-heading', 'data-konzilo-type': heading.type ?? 'heading-5', ...heading.attributes }, heading.html) : '',
    html,
  ];
  return tag('article', { class: classed('kz-card', className), 'data-konzilo-variant': variant, 'data-konzilo-surface': surface, ...attributes },
    picture, together ? tag('div', { class: 'kz-card-body' }, words) : words);
}

// A card's picture, from its attributes as an <img>; none for none.
export const cardPictureLook = () => ({ class: 'kz-card-picture' });
export const cardPicture = (image) => (image ? voidTag('img', { ...cardPictureLook(), ...image }) : '');

// A card's heading that leads where the whole card then leads.
export const cardLink = (href, html) => tag('a', { class: 'kz-card-link', href }, html);

// What is written on a paragraph of a card's: on one drawn here, and on one the core drew, which is given it (retagged()).
export const cardTextLook = () => ({ class: 'kz-card-text', 'data-konzilo-type': 'small' });
export const cardText = (html, attributes = {}) => tag('p', { ...cardTextLook(), ...attributes }, html);

// The icon of each kind of contact.
const CONTACT_ICONS = Object.freeze({ phone: 'phone', email: 'mail', address: 'map-pin' });

/**
 * One of a card's contacts, an item of their list: the icon of its kind and its words, a link where it leads somewhere,
 * and a note after them.
 * @param {{ kind: string, html: string, boxed?: boolean, link?: object, note?: string }} contact `kind`, one of
 *   CONTACT_ICONS; `html`, its words; `boxed`, whether they stand in an element of their own, as lines of text do, and no
 *   link to a number or an address for mail; `link`, the link's attributes, left out where it is none; `note`, words of
 *   its own, as HTML.
 * @param {object} [attributes] Any attribute of the item, such as its mark.
 */
export const cardContact = ({ kind, html, boxed = false, link, note }, attributes = {}) => tag('li', attributes,
  tag(link ? 'a' : 'span', { ...(boxed ? { class: 'kz-card-contact' } : {}), ...link }, iconHtml(CONTACT_ICONS[kind]), boxed ? tag('span', {}, html) : html),
  note ? ` ${tag('span', { class: 'kz-card-contact-note' }, note)}` : '');
export const cardContacts = (items) => tag('ul', { class: 'kz-card-contacts', 'data-konzilo-type': 'small' }, items);
