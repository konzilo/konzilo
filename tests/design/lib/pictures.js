// Pictures as the core writes them into a body, with their versions, and a body's Markdown that holds them.

import { sizesNoWider } from '../../../src/astro/image-versions.js';
import { imageContexts } from '../../../src/design/images.js';
import { pageContext } from '../../../src/design/render/context.js';
import { DESIGNS } from './image-widths.js';
import { encodePng } from './png.js';

// A picture of `width` × `height` pixels, all of one colour, as a PNG, to stand for a version of `width` px: a browser
// draws it at its sizes' width wherever the CSS sizes it by its own, as the density its descriptor gives says.
const PLAIN = new Map();
export function plain(width, height) {
  const key = `${width}x${height}`;
  if (!PLAIN.has(key)) PLAIN.set(key, `data:image/png;base64,${encodePng(width, height, () => [0x88, 0xaa, 0x88]).toString('base64')}`);
  return PLAIN.get(key);
}

export const contextFor = (design = DESIGNS.default) => pageContext({ design, title: 'A page', warn: () => {}, id: (prefix) => `${prefix}-1` });

// A picture as the core writes it into a body: its versions with the body's sizes, at its widest version's size, or at
// the display width the editor gave it, its sizes then no wider; an SVG as it is, with no versions.
export const BODY_SIZES = imageContexts(DESIGNS.default).body.sizes;
export const master = (name, { width = 2520, height = 1680, display } = {}) => {
  const [w, h] = display ? [display, Math.round(display * height / width)] : [width, height];
  return `<img src="/_astro/${name}.webp" srcset="/_astro/${name}_360.webp 360w, /_astro/${name}_${width}.webp ${width}w" sizes="${display ? sizesNoWider(BODY_SIZES, display) : BODY_SIZES}" alt="" width="${w}" height="${h}" loading="lazy" decoding="async">`;
};
export const svgMaster = (name) => `<img src="/_astro/${name}.svg" alt="" width="200" height="50">`;
export const figure = (image) => `<figure>${image}</figure>`;
export const imagesIn = (html) => [...html.matchAll(/<img ([^>]*)>/g)].map(([, attributes]) => Object.fromEntries([...attributes.matchAll(/([\w-]+)(?:="([^"]*)")?/g)].map(([, key, value]) => [key, (value ?? '').replaceAll('&amp;', '&')])));
export const imageOf = (html, className) => imagesIn(html).find((image) => (image.class ?? '').split(' ').includes(className));
// A body as Markdown, as an editor writes it, each picture `![](../media/<id>-<width>x<height>.webp)`, which the core
// writes with versions, a single one here, and the body's sizes, at its widest version's size.
export const pic = (id, width = 2520, height = 1680) => `![](../media/${id}-${width}x${height}.webp)`;
// The version is 720 px wide, which every picture's proportions here divide, so it has them exactly.
export const withVersions = (html) => html.replace(/<img src="\/_astro\/([\w-]+)-(\d+)x(\d+)\.webp" alt(?:="[^"]*")?>/g, (_, id, width, height) => {
  const version = plain(720, 720 * Number(height) / Number(width));
  return `<img id="${id}" src="${version}" srcset="${version} 720w" sizes="${BODY_SIZES}" alt="" width="${width}" height="${height}" loading="eager" decoding="async">`;
});
export const cardsMd = (id, count, colons = 3, { attributes = '', width = 1600, height = 900 } = {}) => `${':'.repeat(colons)}cards${attributes}\n\n${Array.from({ length: count }, (_, i) => `### Card ${i}\n\n${pic(`${id}-${i}`, width, height)}\n\nIts words.`).join('\n\n')}\n\n${':'.repeat(colons)}`;
// A list that asked for nine and shows `count` posts on the last of its three pages, as the core hands it: a series of so
// many, whose lone teaser keeps its column, since one found in all fills its row.
export const lastPage = (count) => ({
  list: { number: 9, total: 18 + count },
  pager: { label: 'Pages', items: [1, 2, 3].map((number) => ({ number, url: `/${number}/`, label: `Page ${number}`, current: number === 3 })), previous: { url: '/2/', label: 'Previous' }, next: null },
});

