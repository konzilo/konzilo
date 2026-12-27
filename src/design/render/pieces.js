// The markup that more than one part of a page has, each piece written once: for a component of a body, which reads it
// from its tree (render.js), for a page part, which has it from a template (parts.js), and for the Astro component of the
// same name (../../astro/components/). Whoever calls hands over HTML that is safe to write.
import { escapeAttribute, tag } from './html.js';

// A piece's own class with those a template gives its component.
const classed = (own, given) => [own, given].filter(Boolean).join(' ');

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
export function asideBlock({ heading, level = 2, sticky = false, surface, class: className, ...attributes } = {}, html = '') {
  return tag('aside', { ...attributes, class: classed('kz-aside-block', className), 'data-konzilo-sticky': sticky ? 'true' : undefined, 'data-konzilo-surface': surface },
    heading ? tag(`h${level}`, { 'data-konzilo-type': 'heading-6' }, heading) : '',
    html);
}
