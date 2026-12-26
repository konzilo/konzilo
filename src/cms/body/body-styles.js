// The site's body styles in the body field (ADR 0030, The look), as the editor's configuration
// names them (config.js): the stylesheet konzilo-cms built beside it (src/field-body-styles.js),
// which the first field to open loads, and the classes a body stands in on a page, the design's and
// the one the site's own templates wrap it in, if any, which the field puts on its editor's text
// with the class the stylesheet is confined to. Set once, as
// the editor starts, before any field opens. A site that names none keeps Crepe's frame theme.

import { TEXT_ROOT } from './text-root.js';

let given = null;
let loading = null;

export function useBodyStyles(bodyStyles) {
  given = bodyStyles ?? null;
}

// The site's body styles for a field that opens, { classes, ready }, ready once the stylesheet has
// loaded or failed to; null for a site that names none.
export function siteBodyStyles() {
  if (given === null) return null;
  if (loading === null) {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = new URL(given.stylesheet, document.baseURI).href;
    link.dataset.konziloBodyStyles = '';
    loading = new Promise((resolve) => {
      link.addEventListener('load', resolve, { once: true });
      // A stylesheet that does not come leaves the field as it is, and opens it all the same.
      link.addEventListener('error', () => {
        console.warn(`The site's body styles did not load from ${link.href}`);
        resolve();
      }, { once: true });
    });
    document.head.append(link);
  }
  return { classes: [TEXT_ROOT, ...(given.bodyClass ?? '').split(' ').filter(Boolean)], ready: loading };
}
