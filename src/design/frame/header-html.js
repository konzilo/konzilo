// The header as HTML, from its props as headerProps() gives them (design-props.js): what Header.astro writes, and what
// draws a frame with no site (../draw.js), in Node and in a browser alike. header.css draws it, and its panels are the
// browser's own: a modal dialog, opened by a button's `command`, and a popover, with no script.

import { iconHtml } from '../directives/icons.js';
import { escapeText, headingName, tag, voidTag } from '../render/html.js';
import { headerWords } from '../words.js';
import { arrangementGroups, givingWaySteps } from './header.js';
import { FETCH, polyfillScript } from './scripts.js';

const link = (item, ...content) => tag('a', { href: item.href, 'aria-current': item.current ? 'page' : undefined }, ...content);
const headingTag = (level) => headingName(level, 2);

// A button of the design's: a link where it is given `href`, and else a <button>.
function button({ href, variant = 'filled', icon, type = 'button', class: className, ...attributes }, ...content) {
  return tag(href === undefined ? 'button' : 'a', {
    ...attributes, href, type: href === undefined ? type : undefined, class: ['kz-button', className].filter(Boolean).join(' '), 'data-konzilo-variant': variant,
  }, icon ? iconHtml(icon) : '', ...content);
}

// What a button that opens a modal dialog says of it, by the dialog's id.
const opens = (target) => (target ? { commandfor: target, command: 'show-modal', 'aria-haspopup': 'dialog', 'aria-controls': target } : {});

function identityHtml(identity) {
  const { label, href, name, slogan, logo, brandAxis = 'row', sloganPlace = 'beside' } = identity;
  if (!name && !logo) throw new TypeError('A header shows the site\'s logo or its name, and it was given neither.');
  if (logo && !logo.light) throw new TypeError('A header\'s logo has the address of its light version, `light`.');
  const image = (src, mode) => (src ? voidTag('img', { src, alt: name ? '' : label, 'data-konzilo-logo': mode }) : '');
  return tag('a', { class: 'kz-header-identity', href, 'aria-label': label, 'data-konzilo-slogan-place': sloganPlace },
    tag('span', { class: 'kz-brand', 'data-konzilo-axis': brandAxis },
      logo ? tag('span', { class: 'kz-brand-logo' }, image(logo.light, 'light'), image(logo.dark, 'dark')) : '',
      name ? tag('span', { class: 'kz-brand-name' }, tag('span', {}, escapeText(name))) : ''),
    slogan ? tag('span', { class: 'kz-header-slogan', 'aria-hidden': 'true' }, tag('span', {}, escapeText(slogan))) : '');
}

const linkMenuHtml = (items, words) => tag('nav', { class: 'kz-header-link-menu', 'aria-label': words.linkMenu },
  tag('ul', {}, items.filter((item) => item.linkMenu !== false).map((item) => tag('li', {}, link(item, escapeText(item.label))))));

// The menu button, whose name is its visible word where it shows one, so that what is heard is what is seen.
// `automatic` says that it shows only where the bar is too narrow for what the menu holds.
function menuButtonHtml(controls, { word, icon = 'chevron-down', label }, automatic) {
  return button({
    class: 'kz-header-menu-button kz-header-control', variant: 'outline', 'aria-label': label, ...opens(controls), 'data-konzilo-trigger': 'menu',
    'data-konzilo-automatic': automatic ? 'true' : undefined, 'data-konzilo-icon': word ? icon || 'none' : 'menu',
  },
  word ? tag('span', { class: 'kz-header-menu-word' }, escapeText(word)) : '',
  word && icon === 'chevron-down' ? iconHtml('chevron-down', 'kz-header-chevron') : '',
  iconHtml('menu', 'kz-header-hamburger'));
}

const languageLink = (language) => tag('a', { href: language.href, lang: language.code, hreflang: language.code, 'aria-current': language.current ? 'true' : undefined }, escapeText(language.label));

// The globe opens a popover, so the browser itself says whether it is open.
function languagesHtml(languages, id, words) {
  const current = languages.find((language) => language.current);
  return tag('div', { class: 'kz-header-language' },
    button({ class: 'kz-header-control kz-header-icon-button', variant: 'outline', icon: 'globe', 'aria-label': `${words.language}${current ? `: ${current.label}` : ''}`, 'aria-controls': id, popovertarget: id, 'data-konzilo-trigger': 'language' }),
    tag('ul', { id, class: 'kz-header-panel kz-header-language-list', 'data-konzilo-panel': 'language', 'data-konzilo-surface': 'page', popover: 'auto' }, languages.map((language) => tag('li', {}, languageLink(language)))));
}

// The languages as they stand in the large menu, once the bar has no room for the globe.
const movedLanguagesHtml = (languages, words) => tag('nav', { class: 'kz-header-moved-languages', 'aria-label': words.languages, 'data-konzilo-moved': 'language' }, iconHtml('globe'), languages.map(languageLink));

// A search form's row, its field and its button. What the empty field shows, `placeholder`: the site's own word, its
// label where it gives none (`word`); nothing (`none`); or a magnifier, which goes as the visitor types, as a placeholder
// does (`icon`). The magnifier's field has a placeholder of one space, so that the stylesheet can tell an empty field from
// a filled one (:placeholder-shown).
function searchForm(search, words, attributes) {
  const label = search.label ?? words.searchLabel;
  const shows = search.placeholder ?? 'word';
  const placeholder = shows === 'word' ? search.word ?? label : shows === 'icon' ? ' ' : undefined;
  return tag('form', { role: 'search', action: search.action, method: 'get', ...attributes },
    tag('span', { class: 'kz-search-field', 'data-konzilo-surface': 'page', 'data-konzilo-placeholder': shows },
      voidTag('input', { 'data-konzilo-surface': 'page', type: 'search', name: 'q', placeholder, 'aria-label': label }),
      shows === 'icon' ? iconHtml('search') : ''),
    button({ type: 'submit' }, escapeText(words.search)));
}

// The search panel, a modal dialog. A click beside it lands on a button behind it that closes it, as a click on the bar
// does by the dialog's own light dismiss, so that it closes without its close button too, as it does by Esc.
//
// The field comes first of all that takes the focus, the close button and the button behind the panel after it, since a
// dialog gives the focus to the first such thing as it opens, and the field is to have it. `autofocus` would say the
// same, and a browser complains of it in a frame from another origin, as the preview is.
function searchPanelHtml(search, id, level, words) {
  return tag('dialog', { id, class: 'kz-header-panel kz-header-search-overlay', 'data-konzilo-panel': 'search', 'data-konzilo-surface': 'page', 'data-konzilo-blur': search.blur === false ? 'false' : undefined, 'aria-labelledby': `${id}-heading`, closedby: 'any' },
    tag('div', { class: 'kz-header-search-box kz-search-panel', 'data-konzilo-surface': search.surface ?? 'inverse' },
      tag(headingTag(level), { id: `${id}-heading`, 'data-konzilo-type': 'heading-5', hidden: search.heading === false }, escapeText(words.searchHeading)),
      searchForm(search, words, { class: 'kz-header-search-row kz-search-row' }),
      search.links?.length ? tag('ul', { class: 'kz-header-search-links kz-search-links' }, search.links.map((one) => tag('li', {}, tag('a', { href: one.href }, escapeText(one.label))))) : '',
      search.close !== false ? button({ class: 'kz-header-control kz-header-icon-button kz-header-search-close', variant: 'outline', icon: 'x', 'aria-label': words.closeSearch, 'data-konzilo-close': true, commandfor: id, command: 'close' }) : ''),
    tag('button', { class: 'kz-header-search-dismiss', type: 'button', tabindex: '-1', 'aria-hidden': 'true', commandfor: id, command: 'close' }));
}

// The large menu, a modal dialog the menu button opens: Esc and a click outside close it, and the focus stays in it and
// goes back to the button. An entry with entries under it heads a column of them, and one without stands as a link in a
// row after the columns, rather than as a column with nothing in it. A description shows under its entry in all three.
function megamenuHtml({ id, items, level, numbered, languages, search, cta, above, below, words }) {
  const hasChildren = (item) => (item.children?.length ?? 0) > 0;
  const columns = items.filter(hasChildren);
  const singles = items.filter((item) => !hasChildren(item) && item.href);
  const description = (item, name) => (item.description ? tag(name, { class: 'kz-megamenu-description' }, escapeText(item.description)) : '');
  return tag('dialog', { id, class: 'kz-header-panel kz-megamenu', 'data-konzilo-panel': 'menu', 'aria-label': words.menu, 'data-konzilo-surface': 'page', closedby: 'any' },
    tag('nav', { class: 'kz-megamenu-inner', 'aria-label': words.mainMenu },
      search || languages.length || cta ? tag('div', { class: 'kz-header-moved' },
        search ? searchForm(search, words, { class: 'kz-header-moved-search kz-header-search-row kz-search-row', 'data-konzilo-moved': 'search' }) : '',
        languages.length ? movedLanguagesHtml(languages, words) : '',
        cta ? ctaHtml(cta, { 'data-konzilo-moved': 'cta' }) : '') : '',
      above ? tag('div', { class: 'kz-megamenu-above' }, above) : '',
      columns.length ? tag('div', { class: 'kz-megamenu-columns', style: `--kz-header-menu-columns: ${Math.min(6, columns.length)}` }, columns.map((item, at) => tag('div', { class: 'kz-megamenu-column' },
        tag(headingTag(level), { class: 'kz-megamenu-heading', 'data-konzilo-type': 'heading-6' },
          link(item, numbered ? `${tag('span', { class: 'kz-megamenu-number', 'aria-hidden': 'true' }, `${String(at + 1).padStart(2, '0')} /`)} ` : '', escapeText(item.label))),
        description(item, 'p'),
        tag('ul', {}, item.children.map((child) => tag('li', {}, link(child, tag('span', {}, escapeText(child.label)), description(child, 'span')))))))) : '',
      singles.length ? tag('ul', { class: 'kz-megamenu-links' }, singles.map((item) => tag('li', {}, link(item, tag('span', { 'data-konzilo-type': 'heading-6' }, escapeText(item.label)), description(item, 'span'))))) : '',
      below ? tag('div', { class: 'kz-megamenu-below' }, below) : ''));
}

// The call to action, a link, or a button that opens a dialog of the site's by its id.
const ctaHtml = (cta, attributes = {}) => button({ ...attributes, class: 'kz-header-cta', href: cta.href, ...opens(cta.href === undefined ? cta.dialog : undefined) }, escapeText(cta.label));

const TIMELINE_LACKING = 'const follows = () => { const host = document.createElement(\'span\'), tree = host.attachShadow({ mode: \'open\' }), sheet = new CSSStyleSheet(); sheet.replaceSync(\'@keyframes f { from, to { --f: 1; } } b { animation: f 1s paused both; } @container style(--f: 1) { i { --g: 1; } }\'); tree.adoptedStyleSheets = [sheet]; const child = tree.appendChild(document.createElement(\'b\')).appendChild(document.createElement(\'i\')); document.documentElement.append(host); const seen = getComputedStyle(child).getPropertyValue(\'--g\'); host.remove(); return seen.trim() === \'1\'; };\nif (!CSS.supports(\'animation-timeline: scroll()\') || !follows()) ' + FETCH;

/**
 * A page's header.
 * @param {object} props As headerProps() gives them:
 *   - `identity`, `{ label, href, name, slogan, logo: { light, dark }, brandAxis, sloganPlace }`;
 *   - `arrangement`, `A`, `B` or `C`; `attachment`, `flow` or `sticky`; `start`, `below` or `under`, and `autohide`, a
 *     sticky header's only; `surface`; `translucent`;
 *   - `menu`, entries of `{ label, href, description, current, linkMenu, children }`, as menuProps() gives them;
 *     `linkMenu`, whether the bar shows them; `menuButton`, `{ word, icon, label }`, or false for one that shows only
 *     where the bar is too narrow; `numbered`; `menuAbove` and `menuBelow`, whether the large menu's rows show;
 *   - `languages`, `{ label, href, code, current }` each; `search`, `{ action, label, word, placeholder, links, surface,
 *     blur, heading, close }`; `cta`, `{ label, href | dialog }`;
 *   - `level`, the level of the headings in its panels, 2 by default; `skipTo`, the address the first link skips to;
 *     `words`, as headerWords() gives them; `id`, its id, unique on the page, from which its panels take theirs; and
 *     `class`.
 * @param {{ above?: string, below?: string, fit?: string, scrollTimeline?: string, scrollState?: string }} [parts]
 *   `above` and `below` are the HTML of the large menu's rows, which show where they hold something; `fit` is the text of
 *   header-fit.js, written inline and last, so that it fits the header before the page is painted; `scrollTimeline` and
 *   `scrollState` are the addresses of the two polyfills, each loaded only where the browser lacks its feature. Each left
 *   out writes no script.
 * @returns {string}
 */
export function headerHtml(props, { above = '', below = '', fit, scrollTimeline, scrollState } = {}) {
  const {
    identity, arrangement = 'A', attachment = 'flow', start = 'below', autohide = false, surface = 'page', translucent = false,
    menu = [], linkMenu = false, menuButton = false, languages = [], search, cta: action, level = 2, numbered = false, menuAbove = true, menuBelow = true,
    skipTo = '#content', words: given, id = 'konzilo-header', class: className, ...attributes
  } = props;
  const words = { ...headerWords(), ...given };
  // One with no address opens its dialog, and with neither it is none.
  const cta = action?.href ? action : action?.dialog ? { ...action, href: undefined } : undefined;
  // Where the header starts and whether it slides away are a sticky header's only.
  const sticky = attachment === 'sticky';
  const slides = sticky && autohide;
  const inLinkMenu = linkMenu && menu.some((item) => item.linkMenu !== false);
  const hasMenu = Boolean(menuButton || inLinkMenu || search || languages.length > 0 || cta);
  const chosen = menuButton || { word: linkMenu ? words.menu : '', icon: 'menu' };
  const shown = { ...chosen, word: chosen.word ?? words.menu, label: chosen.label ?? (chosen.word || words.menu) };
  // The steps by which this header can give way, in order, for header-fit.js to measure; the last resort, `scale`,
  // follows them all.
  const steps = givingWaySteps({ slogan: !!identity.slogan, logo: !!identity.logo, name: !!identity.name, links: inLinkMenu, word: hasMenu && shown.word !== '', language: languages.length > 0, cta: !!cta, search: !!search });
  const items = {
    identity: () => identityHtml(identity),
    links: () => linkMenuHtml(menu, words),
    search: () => button({ class: 'kz-header-control kz-header-icon-button kz-header-search-trigger', variant: 'outline', icon: 'search', 'aria-label': words.openSearch, ...opens(`${id}-search`), 'data-konzilo-trigger': 'search' }),
    language: () => languagesHtml(languages, `${id}-languages`, words),
    menu: () => menuButtonHtml(`${id}-menu`, shown, !menuButton),
    cta: () => ctaHtml(cta),
  };
  const groups = arrangementGroups(arrangement, { links: inLinkMenu, menu: hasMenu, language: languages.length > 0, search: !!search, cta: !!cta });
  const row = (html, on) => (on && html.trim() !== '' ? html : '');
  return tag('header', {
    ...attributes, id, class: ['kz-header', className].filter(Boolean).join(' '), 'data-konzilo-arrangement': arrangement, 'data-konzilo-attachment': attachment,
    'data-konzilo-start': sticky ? start : 'below', 'data-konzilo-autohide': String(slides), 'data-konzilo-translucent': String(translucent), 'data-konzilo-surface': surface, 'data-konzilo-header-steps': steps.join(' '),
  },
  tag('a', { class: 'kz-skip-link', href: skipTo }, escapeText(words.skip)),
  tag('div', { class: 'kz-header-bar' }, tag('div', { class: 'kz-header-inner' }, tag('div', { class: 'kz-header-row' },
    groups.map((group, at) => tag('div', { class: 'kz-header-group', 'data-konzilo-group': at === 0 ? 'start' : 'end' }, group.map((item) => items[item]()))),
    hasMenu ? megamenuHtml({ id: `${id}-menu`, items: menu, level, numbered, languages, search, cta, above: row(above, menuAbove), below: row(below, menuBelow), words }) : '',
    search ? searchPanelHtml(search, `${id}-search`, level, words) : ''))),
  fit ? tag('script', { 'data-konzilo-header-fit': true }, fit.replace(/^\s*\/\/.*\n/gm, '')) : '',
  // The scroll timelines' polyfill is loaded also where the browser's style queries miss what they set, as Firefox's do,
  // which this tests as the polyfill itself does.
  sticky && scrollTimeline ? polyfillScript('scroll-timeline', scrollTimeline, TIMELINE_LACKING) : '',
  slides && scrollState ? polyfillScript('scroll-state', scrollState, `if (!CSS.supports('container-type: scroll-state')) ${FETCH}`) : '');
}
