// The design a site is drawn in (ADR 0100), as Konzilo's integration takes it: what the site's design
// says, with what the site's own astro.config.mjs adds to it, and what a page is served of it. This is
// the one place the integration, the editor's configuration (src/design-ratios.js) and the body field's
// stylesheet (src/field-body-styles.js) have a site's design from.
//
// The design's own stylesheet, designCss(), holds each value as the design has it, but for the address
// of a file, which is where the file is served. So it is written into a release as it stands and never
// goes through Vite, whose minifier rewrites values. It stands in a folder of the design's beside the
// build's other assets, with the design's typefaces, logos and pictures at the paths the design names
// them by. The folder is named by the assets' contents and the stylesheet by its own, so that an
// address always holds the same bytes, and a design whose values alone have changed has its typefaces
// where they were. Head.astro links the stylesheet on every page.
// The fixed stylesheets, which make every kind of Surface of the values and draw the components, are
// the same on every site and go through Vite as any other (DRAWING).

import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { designCss, siteDesign } from '../design/index.js';
import { imageContexts as designContexts } from '../design/images.js';
import { imageContexts } from './image-versions.js';

const stylesheet = (name) => fileURLToPath(new URL(`../design/css/${name}`, import.meta.url));

// The fixed stylesheets of a page, and of the field an editor writes a post's body in, which has a
// body's own text and none of the components.
export const DRAWING = Object.freeze({
  page: Object.freeze([stylesheet('surfaces.css'), stylesheet('index.css')]),
  field: Object.freeze([stylesheet('surfaces.css'), stylesheet('body-styles.css')]),
});

// The class a post's body stands in on a page and in the field, which the fixed stylesheets draw its
// text under.
export const BODY_CLASS = 'kz-body-text';

// The design's values that hold the site's colours, by the role each takes (theme-tokens.js).
export const DESIGN_TOKENS = Object.freeze({ primary: '--kz-theme-primary', base: '--kz-theme-base' });

/**
 * What the site at `root` is drawn in.
 * @param {string} root The site's folder.
 * @param {{ images?: object, bodyStyles?: { stylesheets: string[], bodyClass: string | null } | null }} [own]
 *   What the site's own configuration adds: `images`, konzilo({ images }), whose contexts win over the
 *   design's, and `bodyStyles`, as bodyStylesOf() gives them, which are loaded after the design's.
 * @returns {{ design: object, css: string, images: object, bodyStyles: object | null, bodyClasses: string[] }}
 *   The design, whole; its stylesheet, with each file of the design's by its path; the widths, sizes and
 *   aspect ratio it draws an image in, by context; the site's own body styles; and the classes a body
 *   stands in.
 */
export function drawnDesign(root, { images, bodyStyles = null } = {}) {
  const design = siteDesign(root);
  return {
    design,
    css: designCss(design),
    images: imageContexts(images, designContexts(design)),
    bodyStyles,
    bodyClasses: [BODY_CLASS, ...(bodyStyles?.bodyClass ? [bodyStyles.bodyClass] : [])],
  };
}

const hashOf = (...parts) => {
  const hash = createHash('sha256');
  for (const part of parts) hash.update(part);
  return hash.digest('hex').slice(0, 12);
};

const TYPES = {
  '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.avif': 'image/avif', '.gif': 'image/gif',
  '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8', '.md': 'text/plain; charset=utf-8',
};

// The design's stylesheet as a page takes it, each file of the design's by its address on the site,
// `folder` below the site's `base`.
const pageCss = (design, folder, base) => designCss(design, `${base.replace(/\/$/, '')}${folder}`);

/**
 * What a site's pages are served of its design.
 * @param {{ design: object }} drawn As drawnDesign() gives it.
 * @param {string} assets The folder of the build's assets, Astro's `build.assets`.
 * @param {string} base The path the site stands at, Astro's `base`.
 * @returns {{ folder: string, stylesheet: string, files: Map<string, () => Buffer> }} The address of the
 *   design's folder and of its stylesheet, from the site's root, and every file served there, by its
 *   address, each read when asked for.
 */
export function servedDesign({ design }, assets = '_astro', base = '/') {
  const paths = Object.keys(design.files).sort();
  const folder = `/${assets}/design.${hashOf(...paths.flatMap((path) => [path, '\0', readFileSync(design.files[path])]))}/`;
  const css = pageCss(design, folder, base);
  const address = `${folder}design.${hashOf(css)}.css`;
  return {
    folder,
    stylesheet: address,
    files: new Map([[address, () => Buffer.from(css)], ...paths.map((path) => [`${folder}${path}`, () => readFileSync(design.files[path])])]),
  };
}

// Write what a site's pages are served of its design into the release at `dir`, a folder.
export function writeDesign(dir, { files }) {
  for (const [address, read] of files) {
    const file = join(dir, ...address.split('/').filter(Boolean));
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, read());
  }
}

// Astro's dev server: the same files at the same addresses, below the site's `base`. A page asks for
// each of them every time it is drawn again, and is told that the one it has still stands.
export function devDesign({ files }, base = '/') {
  const prefix = base.replace(/\/$/, '');
  return (incoming, outgoing, next) => {
    const { pathname } = new URL(incoming.url, 'http://dev');
    const read = pathname.startsWith(`${prefix}/`) && ['GET', 'HEAD'].includes(incoming.method) ? files.get(pathname.slice(prefix.length)) : undefined;
    if (read === undefined) return next();
    const body = read();
    const headers = { 'Cache-Control': 'no-cache', ETag: `"${hashOf(body)}"` };
    if (incoming.headers['if-none-match'] === headers.ETag) {
      outgoing.writeHead(304, headers);
      return outgoing.end();
    }
    outgoing.writeHead(200, { ...headers, 'Content-Type': TYPES[extname(pathname).toLowerCase()] ?? 'application/octet-stream', 'Content-Length': body.length });
    outgoing.end(incoming.method === 'HEAD' ? undefined : body);
  };
}

// The design's stylesheet as a page itself holds it, in Astro's dev server. Nothing in it ends the
// element that holds it.
export const heldDesign = ({ design }, { folder }, base = '/') => pageCss(design, folder, base).replaceAll('</', '<\\/');

// The module a page takes its site's design from: `design`, whole, `stylesheet`, the address of its
// stylesheet, `held`, the stylesheet itself where the page is to hold it, else null, `folder`, the
// folder its assets are served in, each address from the site's root, and `bodyClasses`, the classes
// a post's body stands in.
const DESIGN = 'virtual:konzilo/design';

export function designModule({ design: { values, settings, assets }, bodyClasses }, { folder, stylesheet: address }, held = null) {
  const code = [
    `export const design = ${JSON.stringify({ values, settings, assets })};`,
    `export const stylesheet = ${JSON.stringify(address)};`,
    `export const held = ${JSON.stringify(held)};`,
    `export const folder = ${JSON.stringify(folder)};`,
    `export const bodyClasses = ${JSON.stringify(bodyClasses)};`,
  ].join('\n');
  return {
    name: 'konzilo-design',
    resolveId: (id) => (id === DESIGN ? `\0${DESIGN}` : undefined),
    load: (id) => (id === `\0${DESIGN}` ? code : undefined),
  };
}
