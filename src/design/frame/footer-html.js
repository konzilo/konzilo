// The footer as HTML, from its props as footerFromDesign() gives them (footer.js): what Footer.astro writes, and what
// draws a frame with no site (../draw.js), in Node and in a browser alike. footer.css draws it.

import { escapeText, headingName, tag } from '../render/html.js';
import { FOOTER_CELLS, layoutFooter } from './footer.js';
import { FETCH, polyfillScript } from './scripts.js';

const isGiven = (html) => typeof html === 'string' && html.trim() !== '';

// A cell's contents: its heading, its text and its links, the HTML it is given and the HTML of its slot, in that order.
// The empty text where it holds none of them.
function cellContents(cell, slot) {
  const { heading, level, text, links: given, content } = cell !== null && typeof cell === 'object' ? cell : {};
  // A link that leads nowhere is left out.
  const links = (given ?? []).filter((link) => link?.href || link?.consentOpen);
  return [
    heading ? tag(headingName(level, 2), { 'data-konzilo-type': 'heading-5' }, escapeText(heading)) : '',
    text ? tag('p', { class: 'kz-footer-muted' }, escapeText(text)) : '',
    links.length ? tag('ul', { class: 'kz-footer-links' }, links.map((link) => tag('li', {},
      tag('a', { href: link.href, 'data-konzilo-consent-open': link.consentOpen || undefined, 'aria-current': link.current ? 'page' : undefined }, escapeText(link.label))))) : '',
    isGiven(content) ? content : '',
    isGiven(slot) ? slot : '',
  ].join('');
}

function bandHtml(band, contents) {
  const rule = (attributes) => tag('div', { 'aria-hidden': 'true', ...attributes });
  return tag('div', { class: 'kz-footer-band', 'data-konzilo-band': band.name, 'data-konzilo-surface': band.surface, 'data-konzilo-rows': String(band.rows), 'data-konzilo-joined': band.joined ? 'true' : undefined },
    band.join ? rule({ class: 'kz-footer-rule', 'data-konzilo-join': 'true' }) : '',
    band.horizontal ? rule({ class: 'kz-footer-rule', 'data-konzilo-only': band.horizontal }) : '',
    band.vertical ? rule({ class: 'kz-footer-vertical-rule', 'data-konzilo-row': band.vertical }) : '',
    band.cells.map((cell) => tag('div', { class: 'kz-footer-cell', 'data-konzilo-cell': cell.name, 'data-konzilo-column': cell.column, 'data-konzilo-columns': String(cell.columns), 'data-konzilo-row': cell.row },
      tag('div', { class: 'kz-footer-box' }, contents[`${band.name}-${cell.name}`]))));
}

/**
 * A page's footer: two bands of four cells, each cell with something in it. A cell with nothing in it is left out, and
 * the others take its room as `fill` says; a band with no cell is left out, and a footer with no band is the empty text.
 * @param {object} props As footerFromDesign() gives them: `upper` and `lower`, each `{ surface, cells }`, a cell the data
 *   `{ heading, level, text, links, content }`, `true` for one its slot alone fills, or `false` for one the design has
 *   off, whatever it is given; `fill`, `column` or `row`; `attachment`, `flow` or `reveal`; `rules`, `content` or `full`;
 *   `bAlign`, `start` or `end`, how the text in column B stands on a wide screen; `horizontalRules`, `verticalRule`;
 *   `class`, and any attribute besides.
 * @param {{ slots?: Record<string, string>, fit?: string, scrollTimeline?: string }} [parts] `slots` is each cell's HTML
 *   by its slot's name, `upper-a1` to `lower-b2`, which stands after the cell's data; `fit` and `scrollTimeline` are the
 *   addresses of footer-fit.js and of the scroll timelines' polyfill, which a footer at the edge of the screen alone
 *   needs. Each left out writes no script.
 * @returns {string}
 */
export function footerHtml(props, { slots = {}, fit, scrollTimeline } = {}) {
  const { upper, lower, fill, attachment = 'flow', rules = 'content', bAlign = 'start', horizontalRules, verticalRule, class: className, ...attributes } = props;
  const contents = {};
  const filled = (name, band) => ({
    ...band,
    cells: Object.fromEntries(FOOTER_CELLS.map((cell) => {
      const given = band?.cells?.[cell];
      const slot = `${name}-${cell}`;
      contents[slot] = given === false ? '' : cellContents(given, slots[slot]);
      return [cell, contents[slot] !== ''];
    })),
  });
  const { bands } = layoutFooter({ upper: filled('upper', upper), lower: filled('lower', lower), fill, horizontalRules, verticalRule });
  if (!bands.length) return '';
  const atEdge = attachment === 'reveal';
  return tag('footer', { ...attributes, class: ['kz-footer', className].filter(Boolean).join(' '), 'data-konzilo-attachment': attachment, 'data-konzilo-rules': rules, 'data-konzilo-b-align': bAlign === 'end' ? 'end' : undefined },
    bands.map((band) => bandHtml(band, contents)),
    atEdge && scrollTimeline ? polyfillScript('scroll-timeline', scrollTimeline, `if (!CSS.supports('animation-timeline: scroll()')) ${FETCH}`) : '',
    atEdge && fit ? tag('script', { type: 'module', src: fit, 'data-konzilo-footer-fit': true }) : '');
}
