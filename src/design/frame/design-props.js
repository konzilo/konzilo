// What a design's settings mean for the page's frame, given a site's own content: the settings `header`, `footer`,
// `page` and `breadcrumbs`, and the site's name, slogan and logo, into the props of the header, the footer, the page and
// the breadcrumbs. A setting that is off leaves out what the site gave for it.
//
// `site` is `{ name, slogan, logo: { light, dark, alt, placeholder }, homeWord }`: `name` left out where the site has
// none; `light` and `dark` the addresses the logos are served at, `dark` left out where the site has one logo for both,
// `alt` the logo's text alternative, where it has one, which names the link where the logo stands without the site's
// name, and `placeholder` true where the logo is the default design's, not the site's own; and `homeWord` the start
// page's word in the page's language, which names the link of a logo with no text alternative on a site with no name.

import { brandParts, logoWords } from './brand.js';

export { footerBrand } from './brand.js';
export { FRAME_CELLS, footerFromDesign, footerSlot } from './footer.js';

// The header's identity. `href` is where it leads, the site's start page.
export function identityProps(settings, site, { href = '/' } = {}) {
  const { light, dark } = site.logo ?? {};
  const show = brandParts(settings.identity, site);
  return {
    label: show.name ? site.name : logoWords(site),
    href,
    name: show.name ? site.name : undefined,
    slogan: site.slogan || undefined,
    logo: show.logo ? { light: light || dark, dark: dark || light } : undefined,
    brandAxis: settings['brand-axis'],
    sloganPlace: settings['slogan-place'],
  };
}

// A menu as the core gives it, entries of `{ title, url, description, items }`, `description` a line of plain text an
// entry may have, in the shape the header takes; the large menu shows the line under its entry. `current` is the page's
// address, Astro.url.pathname, since the data has no mark of its own, and `base` the site's base, which an address on
// the site starts at, so that it stays in a preview. `linkMenu(entry, index)` says which top entries stand in the link
// menu, all by default, and an entry with no address, which only holds others, never does. The header's children are
// one level, so lower entries follow theirs in order, and one with no address gives way to the entries it holds.
export function menuProps(entries = [], { current, base = '/', linkMenu } = {}) {
  const start = base.endsWith('/') ? base : `${base}/`;
  const based = (url) => (url.startsWith('/') && !url.startsWith('//') ? `${start}${url.slice(1)}` : url);
  const bare = (address) => String(address).replace(/\/+$/, '');
  const link = ({ title, url, description }) => {
    const href = url ? based(url) : undefined;
    return { label: title, ...(href ? { href } : {}), ...(typeof description === 'string' && description.trim() ? { description: description.trim() } : {}), ...(href && current !== undefined && bare(href) === bare(current) ? { current: true } : {}) };
  };
  const below = (items = []) => items.flatMap((entry) => [...(entry.url ? [link(entry)] : []), ...below(entry.items)]);
  return entries.map((entry, index) => {
    const children = below(entry.items);
    return {
      ...link(entry),
      ...(children.length ? { children } : {}),
      ...(!entry.url || (linkMenu && !linkMenu(entry, index)) ? { linkMenu: false } : {}),
    };
  });
}

// The languages a page is in, in the shape the header takes, from what languageSwitcher() gives: `{ label,
// links }`, each link `{ language, name, url, current }`, its language with its `tag`, and null where the page is in one
// language alone, which gives none. Each language is named in its own words and linked to the page in it.
export function languageProps(switcher) {
  return (switcher?.links ?? []).map(({ language, name, url, current }) => ({
    label: name,
    href: url,
    code: typeof language === 'string' ? language : language?.tag,
    ...(current ? { current: true } : {}),
  }));
}

// The header's props (header-html.js). `menu`, `languages`, `search` and `cta` are the site's, in the shapes the header
// takes, `home` where its identity leads, and `words` its words in the page's language, as headerWords() gives them. The
// languages show where the page is in several, and the word in an empty search field, where the design shows one, is
// `search.word`, or else the field's label. The rows above and below the large menu show where the design has them on.
export function headerProps(settings, site, { menu = [], languages = [], search, cta, home, words } = {}) {
  const sticky = settings.attachment === 'sticky';
  const button = { word: {}, icon: { word: '', icon: 'menu' }, off: false }[settings['menu-button']];
  return {
    identity: identityProps(settings, site, { href: home }),
    arrangement: settings.arrangement,
    attachment: settings.attachment,
    start: sticky ? settings.start : 'below',
    autohide: sticky && settings.autohide,
    surface: settings.surface,
    translucent: settings.translucent,
    menu,
    linkMenu: settings['link-menu'],
    menuButton: button,
    languages: languages.length > 1 ? languages : [],
    search: settings.search && search
      ? { ...search, links: settings['search-links'] ? search.links : undefined, surface: settings['search-surface'], blur: settings['search-blur'], heading: settings['search-heading'], close: settings['search-close'], placeholder: settings['search-placeholder'] }
      : undefined,
    cta: settings.cta ? cta : undefined,
    numbered: settings.numbered,
    menuAbove: settings['menu-above'],
    menuBelow: settings['menu-below'],
    words,
  };
}

// The breadcrumbs' props. `levels` is what follows the first step, `{ label, href }` each and the last without `href`. The
// first step is the site's name, or `homeWord`, or a house, and leads to `home`. A design whose breadcrumbs are off gives
// no steps, and they are then left out.
export const breadcrumbProps = (settings, siteName, { levels = [], home = '/', homeWord }) => ({
  items: settings.show === false ? [] : [{ label: settings.home === 'name' && siteName ? siteName : homeWord, href: home }, ...levels],
  separator: settings.separator,
  home: settings.home === 'icon' ? 'icon' : 'word',
  current: settings.current,
  narrow: settings.narrow,
});

// The sheet's props (page-html.js).
export const pageProps = (settings) => ({ shadow: settings.shadow, edgeLine: settings['edge-line'] });
