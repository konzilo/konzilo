// The site's brand, its logo, its name or both, as the header shows it and as a cell of the footer may.

import { escapeText, tag, voidTag } from '../render/html.js';

// What of a brand shows, by a design's `header.identity`: `logo`, `name` or `both`. Without a logo there is the name, and
// beside a logo that is a placeholder, which says nothing of whose the site is, there is the name too.
export const brandParts = (identity, logo) => {
  const has = Boolean(logo?.light || logo?.dark);
  return { logo: has && identity !== 'name', name: !has || identity !== 'logo' || logo.placeholder === true };
};

// A Surface that is dark in both modes takes the dark logo, and one that follows the mode has both, for the stylesheet to
// choose.
const DARK_SURFACES = ['brand', 'brand-secondary', 'brand-tertiary', 'inverse'];

/**
 * The brand for a cell of a footer, as the header shows it: give it as the cell's `content` to footerFromDesign().
 * @param {object} design The site's design, whole.
 * @param {{ name: string, logo?: { light?: string, dark?: string, alt?: string, placeholder?: boolean } }} site The site's
 *   name, the addresses its logos are served at, and what its logo's text alternative says, where it has one.
 * @param {'upper' | 'lower'} [band] The footer's band the cell is in.
 */
export function footerBrand({ settings }, { name, logo }, band = 'upper') {
  const light = logo?.light || logo?.dark;
  const dark = logo?.dark || logo?.light;
  const show = brandParts(settings.header.identity, logo);
  const image = (src, mode) => voidTag('img', { class: mode ? 'kz-footer-logo' : undefined, 'data-konzilo-logo': mode, src, alt: show.name ? '' : logo.alt || name });
  const logos = () => (DARK_SURFACES.includes(settings.footer[band].surface) ? image(dark) : light === dark ? image(light) : image(light, 'light') + image(dark, 'dark'));
  return tag('span', { class: 'kz-brand', 'data-konzilo-axis': settings.header['brand-axis'] },
    show.logo ? tag('span', { class: 'kz-brand-logo' }, logos()) : '',
    show.name ? tag('span', { class: 'kz-brand-name' }, tag('span', {}, escapeText(name))) : '');
}
