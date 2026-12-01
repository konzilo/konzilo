// The live preview's page of a post of a type without an address, an insert, which has no page of
// its own on the site, as the pane beside its form shows it (ADR 0082): every such post the
// content folder holds, at INSERT_PATH, by its type's collection and its entry's ID, which is
// its content file's path within the collection without `.md`. Only the live preview's dev server
// has the page, which the integration puts there; no build has it.

import { getCollection } from 'astro:content';
import { languageTag } from '../site-description.js';
import { describedSite } from './languages.js';

// The route's paths: each post of each type without an address, `{ collection, entry }`, given
// its entry and the language tag of its language.
export async function insertPreviewPaths() {
  const { types, languages } = describedSite();
  const several = languages.length > 1;
  const paths = [];
  for (const { collection, address } of Object.values(types)) {
    if (address !== null) continue;
    for (const entry of await getCollection(collection)) {
      const tag = several ? entry.id.split('/')[0] : null;
      const language = languages.find((one) => one.tag === tag) ?? languages[0] ?? null;
      paths.push({ params: { collection, entry: entry.id }, props: { entry, lang: language?.tag ?? languageTag(null) } });
    }
  }
  return paths;
}
