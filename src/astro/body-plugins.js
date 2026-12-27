// Sätteri's features and plugins that read a body, the same for a site's build (reader.js) and for what draws a body
// without a site (../design/plain-body.js), which has no Astro.

import { embedsIn } from './embeds.js';
import { figures } from './figures.js';
import { formulaReading, formulas } from './formulas.js';
import { markdownFeatures } from './reader-features.js';
import { tables } from './tables.js';

export { markdownFeatures };

const headingTags = ['h1', 'h2', 'h3', 'h4', 'h5', 'h6'];

// A heading's anchor is written as an empty raw <a> with its id, before the
// heading's text; the heading takes that id as its own. Astro then keeps the
// id and gives a heading without one an id of its text.
const headingAnchors = {
  name: 'konzilo-heading-anchors',
  element: {
    filter: headingTags,
    visit(node, ctx) {
      const [first] = node.children;
      const anchor = first?.type === 'element' && first.tagName === 'a' && first.children.length === 0
        && Object.keys(first.properties).join() === 'id' && typeof first.properties.id === 'string';
      if (!anchor || node.properties.id !== undefined) return;
      ctx.setProperty(node, 'id', first.properties.id);
      ctx.removeChildAt(node, 0);
    },
  },
};

// Sätteri's HTML tree plugins, in the order they run, for a site in
// `locale` (null for none), or, on a site in several,
// its main language's, with its `languages`. A paragraph holding only the
// address of content the site embeds becomes its embed, whose
// sentence for a visitor whose browser does not run the site's script is in
// the site's language, the language of the post on a site in several, and one
// holding only an image, with its caption, if any, a figure, and each table
// stands in a box a design can size and scroll (tables.js).
export function markdownHastPluginsIn(locale, languages = []) {
  return [headingAnchors, embedsIn(locale, languages), figures, tables];
}

// Sätteri's Markdown tree plugins that read a body's formulas and write them as MathML
// (formulas.js), first among the site's.
export const formulaPlugins = Object.freeze([formulaReading, formulas]);
