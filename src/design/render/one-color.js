// A picture drawn in one colour by its own shape (one-color.css): the attributes of the element round its <img>,
// which name the picture as the mask's source. A card's symbol is drawn so (docs/spec/directives.md, `symbol="item"`
// and `symbol="heading"`), and a hero's logo and each logo of a list of logos (`type="logos"`), where the design draws
// its logos in one colour; any other picture a design draws in one colour may be.

// A CSS string of any text: a quotation mark and a backslash escaped, and a line break as its code point.
const cssString = (text) => `"${String(text).replace(/[\\"]/g, '\\$&').replace(/\r\n|[\n\r\f]/g, '\\a ')}"`;

// An address a browser reads the same from a page and from a stylesheet: one with a scheme, or from the root or the host.
// One relative to the page it would read from the folder of the stylesheet that uses the custom property.
const SETTLED = /^(?:[a-z][a-z\d+.-]*:|\/)/i;

/**
 * The attributes that draw the picture at `src` in one colour, with the classes and the style given: the class
 * `kz-one-color` and the custom property `--kz-one-color-shape`. Without a `src`, or with one relative to the page,
 * the attributes stay as they are, and the picture is drawn as its file.
 * @param {string | undefined} src The picture's address, as the <img> inside has it.
 * @param {{ class?: string, style?: string, [name: string]: unknown }} [attributes]
 */
export function oneColor(src, { class: own, style, ...rest } = {}) {
  if (typeof src !== 'string' || !SETTLED.test(src)) return { ...(own === undefined ? {} : { class: own }), ...(style === undefined ? {} : { style }), ...rest };
  return {
    ...rest,
    class: [own, 'kz-one-color'].filter(Boolean).join(' '),
    style: [style, `--kz-one-color-shape: url(${cssString(src)})`].filter(Boolean).join('; '),
  };
}

/**
 * The narrowest version a `srcset` of widths names that is at least `least` px wide, or its widest where none is, or
 * `src` where it names none, as for an SVG, which has no versions. A one-colour picture takes it as the mask's source: a
 * card's symbol, drawn at most about 4rem wide, the narrowest of all, which covers it at any density, and a logo the
 * narrowest that covers the widest it is drawn at, at density 2 (issue #9). A photo, drawn as it is, so fetches no wide
 * version only to be told apart.
 * @param {string | undefined} src @param {string | undefined} srcset @param {number} [least]
 */
export function narrowestVersion(src, srcset, least = 0) {
  const versions = [...(srcset ?? '').matchAll(/(?:^|,)\s*(\S+)\s+(\d+)w\s*(?=,|$)/g)].map(([, url, width]) => ({ url, width: Number(width) }));
  if (versions.length === 0) return src;
  const wide = versions.filter((one) => one.width >= least);
  return wide.length ? wide.reduce((a, b) => (b.width < a.width ? b : a)).url : versions.reduce((a, b) => (b.width > a.width ? b : a)).url;
}
