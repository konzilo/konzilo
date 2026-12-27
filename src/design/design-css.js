// The stylesheet a design becomes (ADR 0100): its values as custom properties on the page's root, each
// as the design has it, byte for byte, with what its settings say in CSS and its typefaces' rules.
// Konzilo calculates none of the values. It works out one thing here, the windows in which a reading
// area has two columns, since a media query cannot read a custom property.
//
// The other half is css/surfaces.css, which is the same on every site and holds no value. Whatever
// serves the two leaves this one as it is written: a minifier would write `#ffffff` and a `clamp()`
// in words of its own.

import { withAddresses } from './css-value.js';
import { TEXT_STYLES } from './format.js';
import { readingColumnQueries } from './lengths.js';

// The line round a plate and a button, by the setting `frame.color`. With the Surface's border a
// filled button, a small plate on the Surface, has a border of its own, its fill as it is under the
// pointer.
const FRAME = {
  text: ['--kz-frame-color: var(--kz-text);'],
  border: ['--kz-frame-color: var(--kz-border);', '--kz-frame-ring: var(--kz-button-background-hover);'],
  own: ['--kz-frame-color: var(--kz-on-light, var(--kz-frame-color-light))var(--kz-on-dark, var(--kz-frame-color-dark));'],
};

function typefaceRules({ family, weight, stretch, slant, upright, italic }, folder) {
  const rule = (path, style) => `@font-face { font-family: "${family}"; src: url("${folder}${path}") format("woff2"); font-weight: ${weight};${stretch === undefined ? '' : ` font-stretch: ${stretch};`} font-style: ${style}; font-display: swap; }`;
  return [rule(upright, slant === undefined ? 'normal' : `oblique ${slant}`), ...(italic === undefined ? [] : [rule(italic, 'italic')])];
}

/**
 * The stylesheet of a design.
 * @param {{ values: object, settings: object, assets: object }} design A whole design, as
 *   siteDesign() and wholeDesign() give it.
 * @param {string} [folder] The address the design's files are served below, from the root of the host,
 *   with a slash at its end or none, which each address in the stylesheet then begins with, a typeface's
 *   and a value's own. Most
 *   browsers read an address in a custom property from the stylesheet that uses the property, not from
 *   the one that has it, so a path from this one would lead astray.
 * @returns {string} The stylesheet. Without `folder`, each address in it is a path from the design's
 *   file, as the design has it.
 */
export function designCss(design, folder = '') {
  const { settings, assets } = design;
  const below = folder === '' || folder.endsWith('/') ? folder : `${folder}/`;
  const values = below === '' ? design.values : Object.fromEntries(Object.entries(design.values).map(([name, value]) => [name, withAddresses(value, (path) => `${below}${path}`) ?? value]));
  // A text style whose features come first from a window of some width has none on the root itself.
  const staged = new Map(TEXT_STYLES.map((style) => [`--kz-type-${style}-features`, settings.type[style]['features-from']]).filter(([, from]) => from !== '0'));
  const root = [
    ...Object.entries(values).map(([name, value]) => `${name}: ${staged.has(name) ? 'normal' : value};`),
    // What the components' own CSS asks by a style query, since a site's content is written alike in
    // every design.
    `--kz-tabs-rule-place: ${settings.tabs['rule-place']};`,
    `--kz-page-band-line: ${settings.page['band-line']};`,
    `--kz-section-picture-side: ${settings.section['picture-side']};`,
    `--kz-logos-colors: ${settings.logos.colors};`,
    '--kz-reading-columns: 1;',
  ];
  const surface = [
    `--kz-text-heading-1: var(${settings.type['heading-1'].color === 'accent' ? '--kz-accent' : '--kz-text'});`,
    ...FRAME[settings.frame.color],
  ];
  const lines = (list) => list.map((line) => `  ${line}`).join('\n');
  return `${[
    '/* The design of the site, as Konzilo writes it from the design\'s file. */',
    ...assets.typefaces.flatMap((typeface) => typefaceRules(typeface, below)),
    '@layer kz-design, kz-base, kz-components, kz-core;',
    '@layer kz-design.values, kz-design.surfaces;',
    '@layer kz-design.values {',
    `:root {\n${lines(root)}\n}`,
    `:root,\n[data-konzilo-surface],\n[data-konzilo-mode] {\n${lines(surface)}\n}`,
    ...[...staged].map(([name, from]) => `@media (min-width: ${from}) {\n  :root { ${name}: ${values[name]}; }\n}`),
    ...readingColumnQueries(design).map((query) => `@media screen and ${query} {\n  :root { --kz-reading-columns: 2; }\n}`),
    '}',
  ].join('\n')}\n`;
}
