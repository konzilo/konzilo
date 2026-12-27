// A post's body drawn by Konzilo's components in the default design, for the tests of what draws them
// (src/design/render/), without a site: its Markdown read by the core's own reader, and its parts drawn as
// Body.astro draws them, with stand-ins for what Astro alone draws, a post list, a form and a component of a site's
// own, `site-note`, a leaf with a label.

import { htmlToHast } from 'satteri';

import { BLOCK_ATTRIBUTE, blockMarks } from '../../src/astro/block-marks.js';
import { bodyParts } from '../../src/astro/directives.js';
import { withLightboxes } from '../../src/astro/lightbox.js';
import { siteDesign } from '../../src/design/index.js';
import { plainBody, registryWith } from '../../src/design/plain-body.js';
import { pageContext } from '../../src/design/render/context.js';
import { blockSlots, renderDirective } from '../../src/design/render/render.js';
import { KONZILO_COMPONENTS } from '../../src/format/konzilo-components.js';

const KNOWN = registryWith({ 'site-note': { label: 'Note', form: 'leaf', body: 'text' } });

// A master, which an editor writes by its address from the post's folder, as a site serves it.
const served = (address) => {
  const master = /^(?:\.\.\/)*media\/([^/]+)$/.exec(address);
  return master ? { src: `/_astro/${master[1]}` } : {};
};

const design = siteDesign(new URL('../../', import.meta.url));

// The default design, with the settings a test changes, by component, over it.
export function testDesign(settings = {}) {
  const changed = Object.fromEntries(Object.entries(settings).map(([component, own]) => [component, { ...design.settings[component], ...own }]));
  return { ...design, settings: { ...design.settings, ...changed } };
}

// A body's Markdown as the HTML the core renders for it, before its components are drawn; with the live preview's marks
// where `preview` says so. What a build would refuse is passed over, unless `problem` is told of it.
export const bodyHtml = (markdown, { preview = false, problem = () => {} } = {}) => plainBody(markdown, { known: KNOWN, problem, picture: served, plugins: preview ? [blockMarks] : [] });

const partsOf = (html) => bodyParts(html, [...KNOWN.keys()], KNOWN);

function drawn(parts, ctx, page, place) {
  return parts.map((part) => {
    if (typeof part === 'string') return withLightboxes(part, { locale: 'en-GB', sizes: '100vw', next: () => { page.dialogs += 1; return page.dialogs; } });
    const { name, attributes, block } = part;
    const mark = block === null ? '' : ` ${BLOCK_ATTRIBUTE}="${block}"`;
    if (name === 'post-list' && page.postList) return page.postList(attributes, place);
    if (name === 'post-list') return `<div class="test-post-list"${mark} data-presentation="${attributes.presentation}"></div>`;
    if (name === 'form') return `<form class="kz-form"${mark} data-name="${attributes.name}"></form>`;
    if (!Object.hasOwn(KONZILO_COMPONENTS, name)) return `<p class="test-own"${mark} data-component="${name}">${part.body ?? ''}</p>`;
    const content = part.content ?? undefined;
    const blocks = new Map(page.slots === false ? [] : (part.blocks ?? []).map(({ slot, parts: within }) => [slot, within]));
    const slots = {};
    for (const { name: slot, place: at } of blockSlots(name, attributes, content, ctx, { place })) if (blocks.has(slot)) slots[slot] = drawn(blocks.get(slot), ctx, page, at);
    return renderDirective(name, attributes, content, ctx, { slots, block: block ?? undefined, place });
  }).join('');
}

/**
 * What Body.astro draws of a body's HTML, as bodyHtml() gives it.
 * @param {string} html
 * @param {object} ctx The page's context.
 * @param {{ dialogs: number, postList?: (attributes: object, place?: unknown) => string, slots?: false }} [page]
 *   `postList` draws a post list, given the place the component around it says it stands in; `slots` false gives no
 *   container its blocks' slots, as where raw HTML in its body reads otherwise than its tree.
 * @param {unknown} [place] The place the component around the body says it stands in.
 */
export const renderBody = (html, ctx, page = { dialogs: 0 }, place = undefined) => drawn(partsOf(html), ctx, page, place);

// A body's Markdown drawn on a page of the title `Planning a garden`, in the default design unless the options say
// another; the options are pageContext()'s.
export function renderMarkdown(markdown, { preview = false, ...options } = {}) {
  const ctx = pageContext({ design: testDesign(), title: 'Planning a garden', siteName: 'Example Gardens', warn: () => {}, ...options });
  return renderBody(bodyHtml(markdown, { preview }), ctx);
}

// The first component of a body as its part: its name, its attributes, typed, and its body's tree, `content`.
export function treeOf(markdown, options) {
  const part = partsOf(bodyHtml(markdown, options)).find((one) => typeof one !== 'string');
  return { ...part, content: part.content === null ? undefined : htmlToHast(part.body, { fragment: true }) };
}
