// A post's body read without a site, for what draws it in a design (draw.js): its Markdown as a site's build reads it,
// each component in the plain rendering that a component of its own takes the place of.

import { markdownToHtml } from 'satteri';

import { formulaPlugins, markdownFeatures, markdownHastPluginsIn } from '../astro/body-plugins.js';
import { directiveReader, directiveRegistry } from '../astro/directives.js';
import { label } from '../checks.js';
import { readComponents, withComponents } from '../format/components.js';
import { KONZILO_COMPONENTS } from '../format/konzilo-components.js';
import rules from '../format/rules.json' with { type: 'json' };
import { headingIdOf } from './render/parts.js';

// The registry of the components a body may hold: the core's directives, Konzilo's components and those `declared`, as a
// site description declares a component of the site's own.
export function registryWith(declared) {
  const problems = [];
  const konzilos = readComponents(KONZILO_COMPONENTS, rules, 'components', problems, label, { konzilos: true });
  const own = readComponents(declared, withComponents(rules, konzilos), 'components', problems, label);
  if (problems.length) throw new Error(`Konzilo: the components a body is drawn with: ${problems.join('; ')}`);
  return directiveRegistry(withComponents(rules, { ...konzilos, ...own }));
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
 * A body's Markdown as HTML, read as a site's build reads it, its components still in their plain rendering.
 * @param {string} markdown
 * @param {object} options
 * @param {Map} options.known The registry of its components, as registryWith() gives it.
 * @param {(problem: { line: number, reason: string }) => void} options.problem Told of each directive a site's build
 *   would refuse.
 * @param {(address: string) => object | undefined} [options.picture] The attributes of a picture as it is served.
 * @param {string} [options.locale] The body's language.
 * @param {object[]} [options.plugins] Sätteri's plugins of the HTML tree that run after the rest.
 * @returns {string}
 */
export function plainBody(markdown, { known, problem, picture, locale, plugins = [] }) {
  const reader = directiveReader(problem, { known });
  return markdownToHtml(String(markdown).trim(), {
    features: markdownFeatures,
    mdastPlugins: [...formulaPlugins, reader],
    hastPlugins: [...markdownHastPluginsIn(locale), headingIds(), ...(picture ? [pictures(picture)] : []), ...plugins],
  }).html;
}
