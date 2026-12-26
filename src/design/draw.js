// Drawing in a design without a site (ADR 0100): a post's body, a post list or a page's frame, by the same code that
// draws them on a site's pages, for what shows a design, such as a gallery, a presentation or a preview in a tool that
// makes designs. It runs in Node, since Sätteri reads the Markdown; header-html.js, footer-html.js, page-html.js and
// render/ run in a browser too.

import { readFileSync } from 'node:fs';

import { directiveRegistry, bodyParts } from '../astro/directives.js';
import { withLightboxes } from '../astro/lightbox.js';
import { formulaPlugins, markdownFeatures, markdownHastPluginsIn } from '../astro/reader.js';
import { directiveReader } from '../astro/directives.js';
import { label } from '../checks.js';
import { readComponents, withComponents } from '../format/components.js';
import { KONZILO_COMPONENTS, KONZILO_PRESENTATIONS } from '../format/konzilo-components.js';
import rules from '../format/rules.json' with { type: 'json' };
import { markdownToHtml } from 'satteri';
import { designCss } from './design-css.js';
import { footerFromDesign, headerProps, languageProps, menuProps, pageProps } from './frame/design-props.js';
import { footerHtml } from './frame/footer-html.js';
import { headerHtml } from './frame/header-html.js';
import { pageHtml } from './frame/page-html.js';
import { imageContexts } from './images.js';
import { pageContext } from './render/context.js';
import { headingIdOf, pageBody } from './render/parts.js';
import { blockSlots, renderDirective } from './render/render.js';
import { presentationHtml } from './render/teasers.js';
import { headerWords } from './words.js';

const fileOf = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');

// ---------- The body ----------

// The registry of the components a body may hold: the core's directives, Konzilo's components and those `declared`, as a
// site description declares a component of the site's own.
function registryWith(declared) {
  const problems = [];
  const components = readComponents({ ...KONZILO_COMPONENTS, ...declared }, rules, 'components', problems, label);
  if (problems.length) throw new Error(`Konzilo: the components a body is drawn with: ${problems.join('; ')}`);
  return directiveRegistry(withComponents(rules, components));
}

// An id for each heading without one, by its text, as Astro gives it: a second heading of the same words has `-1` after
// it. A plugin of one body's, since it counts.
function headingIds() {
  const seen = new Map();
  const textOf = (node) => (node.type === 'text' ? node.value : (node.children ?? []).map(textOf).join(''));
  return {
    name: 'konzilo-heading-ids',
    element: {
      filter: ['h1', 'h2', 'h3', 'h4', 'h5', 'h6'],
      visit(node, ctx) {
        if (node.properties.id !== undefined) return;
        const own = headingIdOf(textOf(node));
        const count = seen.get(own) ?? 0;
        seen.set(own, count + 1);
        ctx.setProperty(node, 'id', count ? `${own}-${count}` : own);
      },
    },
  };
}

// Each picture as `picture(address)` says it is served.
const pictures = (picture) => ({
  name: 'konzilo-pictures',
  element: {
    filter: ['img'],
    visit(node, ctx) {
      for (const [name, value] of Object.entries(picture(String(node.properties.src ?? '')) ?? {})) if (value !== undefined) ctx.setProperty(node, name, String(value));
    },
  },
});

/**
 * A body's Markdown as HTML, read as a site's build reads it, its components still in their plain rendering. A directive
 * that a site's build would refuse throws, naming its line and what is wrong.
 */
function plainBody(markdown, { known, picture, locale }) {
  const reader = directiveReader(({ line, reason }) => { throw new Error(`Konzilo: line ${line} of the body: ${reason}`); }, { known });
  return markdownToHtml(String(markdown).trim(), {
    features: markdownFeatures,
    mdastPlugins: [...formulaPlugins, reader],
    hastPlugins: [...markdownHastPluginsIn(locale), headingIds(), ...(picture ? [pictures(picture)] : [])],
  }).html;
}

// A post list's options from its attributes, typed as its presentation declares them.
function optionsOf(presentation, attributes) {
  const declared = Object.entries(KONZILO_PRESENTATIONS[presentation]?.options ?? {});
  return Object.fromEntries(declared.map(([name, { type }]) => [name, type === 'boolean' ? String(attributes[name]) === 'true' : attributes[name]]));
}

// What a site's <Body> draws of a body's parts (../astro/Body.astro), with nothing of Astro's.
async function drawnParts(parts, page, place) {
  let html = '';
  for (const part of parts) {
    if (typeof part === 'string') {
      html += withLightboxes(part, page.lightboxes);
    } else if (part.name === 'post-list') {
      const { presentation, empty } = part.attributes;
      const found = (await page.posts?.(part.attributes)) ?? { posts: [] };
      html += await presentationHtml(presentation, { empty, ...found, options: optionsOf(presentation, part.attributes), place }, page.ctx, page.astro);
    } else if (Object.hasOwn(KONZILO_COMPONENTS, part.name)) {
      const content = part.content ?? undefined;
      const slots = {};
      const blocks = new Map((part.blocks ?? []).map(({ slot, parts: within }) => [slot, within]));
      for (const { name, place: at } of blockSlots(part.name, part.attributes, content, page.ctx, { place })) {
        if (blocks.has(name)) slots[name] = await drawnParts(blocks.get(name), page, at);
      }
      html += renderDirective(part.name, part.attributes, content, page.ctx, { slots, place });
    } else {
      html += page.other?.(part.name, part.attributes, { body: part.body, place }) ?? '';
    }
  }
  return html;
}

async function drawnBody(markdown, ctx, { components = {}, picture, posts, other, astro, title }) {
  const known = registryWith(components);
  let dialogs = 0;
  const lightboxes = { locale: ctx.language, sizes: imageContexts(ctx.design).lightbox.sizes, next: () => { dialogs += 1; return dialogs; } };
  const parts = bodyParts(plainBody(markdown, { known, picture, locale: ctx.language }), [...known.keys()], known);
  return pageBody(await drawnParts(parts, { ctx, lightboxes, posts, other, astro }, undefined), ctx, { title });
}

// ---------- The frame ----------

function drawnFrame(frame, design, main, { language, texts }) {
  const { site, home = '/', current, base, menu = [], linkMenu, languages, search, cta, above, below, footer = {}, slots, scripts = {} } = frame;
  const { settings } = design;
  const header = headerHtml(headerProps(settings.header, site, {
    menu: menuProps(menu, { current, base, linkMenu }), languages: languageProps(languages), search, cta, home, words: headerWords(texts, language),
  }), { above, below, fit: fileOf('./frame/header-fit.js'), scrollTimeline: scripts.scrollTimeline, scrollState: scripts.scrollState });
  return pageHtml(pageProps(settings.page), {
    header, main, footer: footerHtml(footerFromDesign(settings.footer, footer), { slots, fit: scripts.footerFit, scrollTimeline: scripts.scrollTimeline }),
  });
}

// ---------- The styles ----------

// A stylesheet of css/ with each it imports in its place.
const flat = (name) => fileOf(`./css/${name}`).replace(/^@import "\.\/([\w-]+\.css)";$/gm, (_, imported) => flat(imported).trimEnd());

/**
 * The stylesheet a page drawn in a design needs: the design's own and the fixed ones, in one text. Its addresses, the
 * typefaces' and any a value holds, are paths from the design's file, so whoever serves it puts the design's assets
 * beside it.
 * @param {object} design The design, whole, as wholeDesign() gives it.
 * @returns {string}
 */
export const designStyles = (design) => [designCss(design), fileOf('./css/surfaces.css'), flat('index.css')].join('\n');

/**
 * A body, a post list or a page's frame drawn in a design, as a site draws it.
 *
 * With `body` or `list` alone, the HTML is what stands in a page's <main>; with `frame`, it is a whole page's content,
 * header, main and footer, around the body or the list, if any. Put it in the <body> of a page with the CSS, its root
 * with `data-konzilo-mode="light"` or `"dark"`.
 *
 * @param {object} design The design, whole, as wholeDesign() gives it: `{ values, settings, assets }`.
 * @param {object} what
 * @param {string} [what.body] A post's body, its Markdown.
 * @param {{ presentation: string, posts: object[], options?: object, empty?: string, pager?: object, list?: object }} [what.list]
 *   A post list: the name of one of Konzilo's presentations, and what the core hands a presentation.
 * @param {object} [what.frame] What the site gives the frame:
 *   - `site`, `{ name, slogan, logo: { light, dark, placeholder } }`; `home`, where its identity leads;
 *   - `menu`, entries of `{ title, url, description, items }`; `current`, the page's address, and `base`, the site's;
 *     `linkMenu(entry, index)`, which entries the bar shows, all by default;
 *   - `languages`, `{ links: [{ language, name, url, current }] }`, as languageSwitcher() gives them; `search`,
 *     `{ action, label, word, links }`; `cta`, `{ label, href }`;
 *   - `above` and `below`, the HTML of the large menu's rows; `footer`, `{ upper, lower }`, each cell's data by `a1`, `a2`,
 *     `b1` and `b2`, `{ heading, text, links, content }`; `slots`, cells' HTML by `upper-a1` to `lower-b2`;
 *   - `scripts`, the addresses the page serves the frame's scripts at, `{ footerFit, scrollTimeline, scrollState }`, of
 *     frame/footer-fit.js, frame/scroll-timeline-polyfill.js and frame/scroll-state-polyfill.js. One left out is not
 *     loaded.
 * @param {object} [page] What pageContext() takes besides the design, `title`, which an opening draws as the page's
 *   heading, `breadcrumbs`, `siteName`, `search`, `language`, `timeZone`, `texts` and the rest, and for a body:
 *   - `titleBand`, false for a body with no title over it where it has no opening;
 *   - `picture(address)`, the attributes of a picture of the body's as it is served, such as `{ src, srcset, sizes, width,
 *     height }`; as the body writes it where this is left out;
 *   - `posts(attributes)`, the posts of a post list in the body, `{ posts, pager, list }`; none where it is left out;
 *   - `components`, the declarations of a site's own components the body holds, as its site description has them, and
 *     `other(name, attributes, { body, place })`, the HTML of one, and of a form; nothing where it is left out;
 *   - `getEntry` and `getImage`, as Astro's, by which a teaser finds its terms and its picture's versions.
 * @returns {Promise<{ html: string, css: string }>}
 */
export async function draw(design, { body, list, frame }, page = {}) {
  if (body === undefined && !list && !frame) throw new TypeError('draw(design, { body | list | frame }) draws a body, a list or a frame, and was given none.');
  const { titleBand = true, picture, posts, components, other, getEntry, getImage, ...rest } = page;
  const ctx = pageContext({ siteName: frame?.site?.name, ...rest, design });
  const astro = { getEntry, getImage };
  const main = [
    body === undefined ? '' : await drawnBody(body, ctx, { components, picture, posts, other, astro, title: titleBand }),
    list ? await presentationHtml(list.presentation, list, ctx, astro) : '',
  ].join('');
  return { html: frame ? drawnFrame(frame, design, main, rest) : main, css: designStyles(design) };
}
