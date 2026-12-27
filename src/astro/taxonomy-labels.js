// What a page calls each taxonomy the site's description gives a label: `site` as readSiteDescription()
// gives it, `locale` the page's language. By the taxonomy's name, as a filtered list's row has it, and one
// of the site's own by its terms' collection too, as a term has it, where no taxonomy has that name. A
// built-in taxonomy is here only where its label is another than the editor's own word, so the site's:
// the components have a word of their own for it (../design/words.js), which a label comes before.

import { labelIn } from '../catalogues.js';
import { BUILT_IN_TAXONOMIES, catalogueLabel } from '../format/built-in-types.js';

export function taxonomyLabels(site, locale) {
  const given = Object.values(site.taxonomies)
    .map(({ name, builtIn, collection, label }) => ({ name, builtIn, collection, label: labelIn(label, locale) }))
    .filter(({ builtIn, label }) => !builtIn || label !== labelIn(catalogueLabel(BUILT_IN_TAXONOMIES[builtIn].label), locale));
  return Object.fromEntries([
    ...given.filter(({ builtIn, collection }) => !builtIn && !Object.hasOwn(site.taxonomies, collection)).map(({ collection, label }) => [collection, label]),
    ...given.map(({ name, label }) => [name, label]),
  ]);
}
