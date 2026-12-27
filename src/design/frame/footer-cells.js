// What a site's texts and social links are in the cells of its footer, as HTML: on a site's page (../../astro/design-page.js),
// and in a frame drawn without a site (../draw.js), each given as a cell's `content`.
//
// Each address goes through `based`, by which a site leads one of its own below its base; as it is written where it is
// left out.

import { serviceOf } from '../directives/actions.js';
import { iconHtml } from '../directives/icons.js';
import { isSitePath } from '../../format/site-path.js';
import { escapeText, tag } from '../render/html.js';

const asWritten = (address) => address;

// Whether a text of the settings may link to an address.
const mayLead = (address) => /^(?:https?:\/\/|mailto:|tel:|#)/i.test(address) || isSitePath(address);

// A setting's text as a cell of the footer shows it: its lines kept, and a link written as Markdown
// writes one, `[Konzilo](https://www.konzilo.com/)`, drawn as a link. Nothing for an empty text.
export function footerLines(text, based = asWritten) {
  if (typeof text !== 'string' || text.trim() === '') return '';
  const line = (words) => {
    let html = '';
    let at = 0;
    for (const { index, 0: whole, 1: label, 2: href } of words.matchAll(/\[([^\]]+)\]\(([^)\s]+)\)/g)) {
      if (!mayLead(href)) continue;
      html += escapeText(words.slice(at, index)) + tag('a', { href: based(href) }, escapeText(label));
      at = index + whole.length;
    }
    return html + escapeText(words.slice(at));
  };
  return tag('p', { class: 'kz-footer-muted' }, text.trim().split(/\r\n|\r|\n/).map(line).join('<br>'));
}

// The menu of the social links as a row of icons, each a service's by its address, an envelope for an
// email address and the sign of a feed for a feed, named by its entry's title.
export function socialRow(entries, based = asWritten) {
  const links = entries.filter(({ url }) => url);
  if (links.length === 0) return '';
  const icon = (href) => (href.startsWith('mailto:') ? 'mail' : /\/feed\/?$|\.rss$/.test(href) ? 'rss' : serviceOf(href)?.icon ?? 'external-link');
  return tag('ul', { class: 'kz-footer-social' }, links.map(({ title, url }) => tag('li', {}, tag('a', { href: based(url), 'aria-label': title }, iconHtml(icon(url))))).join(''));
}
