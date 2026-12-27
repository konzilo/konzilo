// A page of the site in its design (ADR 0100), reached as `@konzilo/core/astro/design`: what a
// template asks for before it draws anything, and what the layout every template shares hands the
// frame.
//
//   import { designPage } from '@konzilo/core/astro/design';
//   await designPage(Astro, { entry });
//
//   import { siteFrame } from '@konzilo/core/astro/design';
//   const frame = await siteFrame(Astro.url, entry);
//   <Page {...frame.page}><Header {...frame.header} slot="header" /> … <Footer {...frame.footer} slot="footer" /></Page>
//
// Both take everything but the post itself from the site: its design, its settings and menus, its
// description, and the core's texts, all in the page's language. A part of the frame the site has
// given nothing for leaves no trace on the page.

import { getImage } from 'astro:assets';
import { design, folder } from 'virtual:konzilo/design';
import { labelIn } from '../catalogues.js';
import { iconHtml } from '../design/directives/icons.js';
import { serviceOf } from '../design/directives/actions.js';
import { FRAME_CELLS, footerBrand, footerFromDesign, footerSlot, headerProps, languageProps, menuProps, pageProps } from '../design/frame/design-props.js';
import { contextIfAny, designPage as pageContext } from '../design/render/context.js';
import { escapeText, tag } from '../design/render/html.js';
import { headerWords } from '../design/words.js';
import { breadcrumbTexts } from './breadcrumb-levels.js';
import { breadcrumbs as breadcrumbsOf } from './breadcrumbs.js';
import { builtInType, legalPages, oneLine, postalAddress } from './helpers.js';
import { describedSite } from './languages.js';
import { publicSite } from './public-site.js';
import { searchPage } from './search.js';
import { languageSwitcher, pageLanguage, pageTexts, startPage } from './site-languages.js';
import { siteMenu, siteSettings } from './site-settings.js';

const BASE = import.meta.env.BASE_URL.replace(/\/$/, '');
const based = (address) => (address.startsWith('/') && !address.startsWith('//') ? `${BASE}${address}` : address);

/**
 * Gives a page its context, which the components, the presentations and the page's parts on it read:
 * the site's design and texts, and what the page shows. Called in a template's frontmatter before
 * anything is drawn; a page that draws a body alone is given one by Body where its template has not.
 * @param {object} Astro The template's Astro global.
 * @param {object} [options]
 * @param {object} [options.entry] The entry the page shows, a post or a term, as Astro gives it.
 * @param {string} [options.title] The page's heading, which a hero or the title band draws: the
 *   entry's title, or a term's name, by default.
 * @param {boolean | { name: string, href: string, hidden?: boolean }[]} [options.breadcrumbs] The
 *   page's breadcrumbs: those of its entry or its title by default, none where it is false, or the
 *   levels themselves.
 */
export async function designPage(Astro, { entry = null, title = entry?.data?.title ?? entry?.data?.name, breadcrumbs = true } = {}) {
  const { locale, languageTag, timeZone } = publicSite(Astro.url);
  const site = describedSite();
  const settings = await siteSettings(Astro.url);
  const search = searchPage(Astro.url);
  return pageContext(Astro, {
    design,
    title,
    breadcrumbs: Array.isArray(breadcrumbs) ? breadcrumbs : breadcrumbs ? await breadcrumbsOf(entry, Astro.url, { title }) : [],
    siteName: settings?.title,
    search: search ? based(search.address) : undefined,
    types: Object.fromEntries(Object.values(site.types).map((type) => [type.collection, { name: type.name, label: labelIn(type.label, locale), plural: labelIn(type.plural, locale) }])),
    taxonomies: Object.fromEntries(Object.values(site.taxonomies).filter((taxonomy) => taxonomy?.builtIn === undefined && taxonomy?.label !== undefined).map((taxonomy) => [taxonomy.name, labelIn(taxonomy.label, locale)])),
    language: languageTag,
    timeZone,
    texts: pageTexts(Astro.url),
  });
}

// The page's context where its template gave one, and else one made for `entry`, once for the page,
// however many bodies it draws at the same time.
export const designedPage = (Astro, entry) => contextIfAny(Astro) ?? (Astro.locals.konziloDesignedPage ??= designPage(Astro, { entry }));

// ---------- The frame ----------

// The widest a logo is drawn, in the header or the footer, 14rem, on a screen of three device pixels
// to the pixel (header.css, footer.css).
const LOGO_WIDTH = 14 * 16 * 3;

// The address a logo of the site's settings is served at: an SVG as it is, and any other image no
// wider than it can be drawn.
async function logoAddress(image) {
  if (!image?.src) return undefined;
  const { src } = image;
  if (src.format === 'svg') return src.src;
  return (await getImage({ src, width: Math.min(src.width, LOGO_WIDTH) })).src;
}

// The logos of the frame: the site's own, the one an Admin has set for dark grounds beside it, and
// until there is one the design's, which is a placeholder and says nothing of whose the site is, so
// that the frame shows the site's title with it. It stands in the frame alone: what tells a machine
// of the site's logo, its structured data and its icons, reads the settings.
async function logosOf(settings) {
  const [light, dark] = await Promise.all([logoAddress(settings.logo), logoAddress(settings.logoDark)]);
  if (light || dark) return { light: light ?? dark, dark: dark ?? light, alt: settings.logo?.alt?.trim() || undefined };
  const served = (path) => (path === undefined ? undefined : `${BASE}${folder}${path}`);
  return { light: served(design.assets.logo), dark: served(design.assets['logo-dark']), placeholder: true };
}

// An address a text of the settings may link to.
const ADDRESS = /^(?:https?:\/\/|mailto:|tel:|\/(?!\/)|#)/i;

// A setting's text as a cell of the footer shows it: its lines kept, and a link written as Markdown
// writes one, `[Konzilo](https://www.konzilo.com/)`, drawn as a link. Nothing for an empty text.
function lines(text) {
  if (typeof text !== 'string' || text.trim() === '') return '';
  const line = (words) => {
    let html = '';
    let at = 0;
    for (const { index, 0: whole, 1: label, 2: href } of words.matchAll(/\[([^\]]+)\]\(([^)\s]+)\)/g)) {
      if (!ADDRESS.test(href)) continue;
      html += escapeText(words.slice(at, index)) + tag('a', { href: based(href) }, escapeText(label));
      at = index + whole.length;
    }
    return html + escapeText(words.slice(at));
  };
  return tag('p', { class: 'kz-footer-muted' }, text.trim().split(/\r\n|\r|\n/).map(line).join('<br>'));
}

// The menu of the social links as a row of icons, each a service's by its address, an envelope for an
// email address and the sign of a feed for a feed, named by its entry's title.
function socialRow(entries) {
  const links = entries.filter(({ url }) => url);
  if (links.length === 0) return '';
  const icon = (href) => (href.startsWith('mailto:') ? 'mail' : /\/feed\/?$|\.rss$/.test(href) ? 'rss' : serviceOf(href)?.icon ?? 'external-link');
  return tag('ul', { class: 'kz-footer-social' }, links.map(({ title, url }) => tag('li', {}, tag('a', { href: based(url), 'aria-label': title }, iconHtml(icon(url))))).join(''));
}

// The publisher's details, those Sweden's e-handelslagen asks a site that offers services to give,
// from the publisher of the search and sharing settings: its name, then, where filled, its
// organisation number, postal address, email, VAT number, trade register and supervisory authority;
// nothing without a name.
function publisherDetails(publisher, url, words) {
  if (!publisher?.name) return '';
  const { name, organisationNumber, email, vatNumber, tradeRegister } = publisher;
  const authority = oneLine(publisher.supervisoryAuthority);
  const told = [
    escapeText(name),
    organisationNumber && escapeText(`${words.organisationNumber} ${organisationNumber}`),
    escapeText(postalAddress(publisher, url)),
    email && tag('a', { href: `mailto:${email}` }, escapeText(email)),
    vatNumber && escapeText(`${words.vatNumber} ${vatNumber}`),
    tradeRegister && escapeText(words.tradeRegister.replace('{register}', () => tradeRegister)),
    authority && escapeText(`${words.supervisoryAuthority} ${authority}`),
  ];
  return tag('address', { class: 'kz-footer-muted' }, told.filter(Boolean).join('<br>'));
}

// The design's settings of the footer, with a cell for what a site must always give a visitor, the
// publisher's details and the consent's controls: a design that has every cell off gets the two they
// stand in by default.
function footerSettings(settings) {
  if (footerSlot(settings, FRAME_CELLS.consent)) return settings;
  return { ...settings, lower: { ...settings.lower, cells: { ...settings.lower.cells, a1: true, b2: true } } };
}

/**
 * The frame of a page: the props of Page.astro, Header.astro and Footer.astro, from the design's
 * settings and what the site has in the page's language.
 *
 * In the header: the logo, or the site's title, with the setting `slogan`; the menu `main`; the search,
 * with the menu `search` under it; the languages the page is in; and the call to action, the settings
 * `headerActionLabel` and `headerActionPage`. In the footer: the brand, the menu `social`, the setting
 * `footerText`, the main menu's top level, the publisher's details, the setting `footerNote`, the legal
 * pages, and room for the consent's controls, which the layout puts in the slot `consent`. A setting or
 * a menu the site's description does not declare, or that is empty, shows nothing.
 * @param {URL} url The page's address, Astro.url.
 * @param {object} [entry] The entry the page shows.
 * @returns {Promise<{ page: object, header: object | null, footer: object | null }>} `header` and
 *   `footer` are null for a canvas, the blank page, whose body is the whole of it.
 */
export async function siteFrame(url, entry = null) {
  const page = pageProps(design.settings.page);
  if (builtInType(entry) === 'canvas') return { page, header: null, footer: null };
  const declared = describedSite().menus;
  const menuOf = async (name) => (Object.hasOwn(declared, name) ? (await siteMenu(name, url)) ?? [] : []);
  const settings = (await siteSettings(url)) ?? {};
  const [main, social, searches, switcher, logo] = await Promise.all([menuOf('main'), menuOf('social'), menuOf('search'), languageSwitcher(url, entry), logosOf(settings)]);
  const texts = pageTexts(url);
  const language = pageLanguage(url);
  const search = searchPage(url);
  const site = { name: settings.title || undefined, slogan: settings.slogan, logo };
  const menu = menuProps(main, { current: url.pathname, base: import.meta.env.BASE_URL });
  const { headerActionLabel: action, headerActionPage: to } = settings;
  const header = headerProps(design.settings.header, site, {
    menu,
    languages: languageProps(switcher),
    search: search ? { action: based(search.address), label: texts.search.label, links: menuProps(searches, { base: import.meta.env.BASE_URL }).filter(({ href }) => href) } : undefined,
    cta: action && to?.url ? { label: action, href: based(to.url) } : undefined,
    home: startPage(language),
    words: headerWords(texts, publicSite(url).languageTag),
  });
  // A site with no title yet has a placeholder alone in its header, which leads to its start page.
  header.identity.label ??= breadcrumbTexts(publicSite(url).locale).home;

  const footer = footerSettings(design.settings.footer);
  const content = {
    'upper-a1': { content: site.name || !logo.placeholder ? footerBrand(design, site) : '' },
    'upper-b1': { content: socialRow(social) },
    'upper-a2': { content: lines(settings.footerText) },
    'upper-b2': { links: menu.filter(({ href }) => href).map(({ label, href, current }) => ({ label, href, current })) },
    'lower-b1': { content: lines(settings.footerNote) },
    'lower-a2': { links: legalPages(settings).map(({ title, url: address }) => ({ label: title, href: based(address) })) },
  };
  const publisher = footerSlot(footer, FRAME_CELLS.publisher);
  content[publisher] = { ...content[publisher], content: `${publisherDetails(settings.search?.publisher, url, texts.frame)}${content[publisher]?.content ?? ''}` };
  const cells = { upper: {}, lower: {} };
  for (const [slot, given] of Object.entries(content)) {
    const [band, cell] = slot.split('-');
    cells[band][cell] = given;
  }
  return { page, header, footer: { ...footerFromDesign(footer, cells), consent: footerSlot(footer, FRAME_CELLS.consent) } };
}
