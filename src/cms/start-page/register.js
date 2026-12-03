// At Save of the site settings, on a site in several languages, a start page is refused until the
// chosen page has a translation in every language, naming the languages it lacks, each by its name
// in the editor's interface language (check.js). The source is read through Forgejo, as the editor
// reads what a field of Sveltia's cannot (source.js); a configuration that names no Forgejo, as a
// test repository's, leaves the check to the build.

import { signedInCredential } from '../credential.js';
import { languageTag, say } from '../interface-language.js';
import { plain } from '../plain.js';
import { refuseAtSave } from '../refusals.js';
import { sourceOf, sourceReader } from '../source.js';
import { lackingTranslations, startPageChoice } from './check.js';

// A language's name in the interface language, by its tag.
const nameOf = (tag) => {
  try {
    return new Intl.DisplayNames([languageTag()], { type: 'language' }).of(tag) ?? tag;
  } catch {
    return tag;
  }
};

export function registerStartPage(CMS, config) {
  const choice = startPageChoice(config);
  const source = sourceOf(config);
  if (choice === null || !source.api) return;
  const reader = sourceReader({ ...source, credential: signedInCredential });
  CMS.registerEventListener({
    name: 'preSave',
    handler: async ({ entry }) => {
      if (entry.get('path') !== 'settings.json') return;
      const id = plain(entry.get('data'))?.startPage?.page;
      if (typeof id !== 'string' || id === '') return;
      const lacking = await lackingTranslations(id, choice, (path) => reader.exists(path));
      if (lacking.length === 0) return;
      const languages = new Intl.ListFormat(languageTag(), { type: 'conjunction' }).format(lacking.map(nameOf));
      refuseAtSave(say('startPage.lacking', { languages }), say('startPage.refused'));
    },
  });
}
