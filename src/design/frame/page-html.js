// The sheet a page's header, content and footer stand on, as HTML: what Page.astro writes, and what draws a page with no
// site (../draw.js). page.css draws it.

import { tag } from '../render/html.js';

/**
 * A page: the header, a main that takes the room left, and the footer.
 * @param {{ shadow?: boolean, edgeLine?: boolean, mainId?: string, class?: string }} props As pageProps() gives them, and
 *   the main's id, which the header's first link skips to; any attribute besides.
 * @param {{ header?: string, main?: string, footer?: string }} parts The HTML of each.
 */
export function pageHtml({ shadow = false, edgeLine = false, mainId = 'content', class: className, ...attributes } = {}, { header = '', main = '', footer = '' } = {}) {
  return tag('div', { ...attributes, class: ['kz-page', className].filter(Boolean).join(' '), 'data-konzilo-surface': 'page' },
    header,
    tag('main', { id: mainId, tabindex: '-1', class: 'kz-page-main', 'data-konzilo-shadow': shadow ? 'true' : undefined, 'data-konzilo-edge-line': edgeLine ? 'true' : undefined }, main),
    footer);
}
