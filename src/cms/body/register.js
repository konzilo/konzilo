// The body field in Sveltia: its field type, the count of a page's refusals beside Save, and the
// check before a save. This module loads with the editor's first paint, so it holds neither Crepe,
// nor Sätteri, nor the rule data.

import { authorsIn } from '../authors/terms.js';
import { signedInCredential } from '../credential.js';
import { registerRefusalsCount } from '../form-refusals/register.js';
import { refuseAtSave } from '../refusals.js';
import { sourceOf } from '../source.js';
import { bodyControl } from './control.js';
import { imageLibrary } from './library.js';
import './open-fields.js';
import { STRUCTURE_WIDGET } from '../structure/widget.js';
import { titlesFrom, titlesWithEveryPost } from './titles.js';
import { BODY_WIDGET } from './widget.js';
import { publishedInForm } from '../post-status/standing.js';

export function registerBodyField(CMS, config) {
  // The host no link may lead to is this one, unless the site's address has the same name,
  // as on a local copy, where they differ only by port.
  const here = globalThis.location.hostname;
  const adminHost = new URL(config.site_url).hostname === here ? null : here;
  const bodies = new Map();
  const i18n = config.i18n ?? null;
  for (const collection of config.collections) {
    const field = collection.fields?.find((one) => one.widget === BODY_WIDGET || one.widget === STRUCTURE_WIDGET);
    if (field) bodies.set(collection.name, { elements: field.elements, forms: field.forms, editable: field.editable, adminHost, i18n });
  }

  const { api, repository, branch } = sourceOf(config);
  const library = api ? imageLibrary({ api, repository, branch, credential: signedInCredential }) : null;
  // A taxonomy's terms, which a post list names, read from the source as an article's authors are,
  // with the signed-in credential, one reader for each folder while the page is open.
  const readers = new Map();
  const terms = api ? (folder) => {
    if (!readers.has(folder)) readers.set(folder, authorsIn({ api, repository, branch, folder, credential: signedInCredential }));
    return readers.get(folder).list();
  } : null;
  // One list of titles for every body field on the page, which each internal link is chosen from.
  const titles = titlesFrom({ credential: signedInCredential });
  // And the page's list with every post in it, which a post list's condition on a field of the type
  // `post` chooses from (ADR 0088).
  const posts = api ? titlesWithEveryPost({ credential: signedInCredential }) : null;
  // The count of a page's refusals beside Save, in every form with a body, the structure field's
  // among them (ADR 0097).
  registerRefusalsCount({ bodies });
  CMS.registerFieldType(BODY_WIDGET, bodyControl({ adminHost, library, terms, titles, posts, languages: config.i18n?.locales ?? [] }));
  CMS.registerEventListener({
    name: 'preSave',
    handler: async ({ entry }) => {
      const body = bodies.get(entry.get('collection'));
      if (!body) return;
      const refusal = await import('./pre-save.js').then(({ refusalAtSave }) => refusalAtSave(entry, body, undefined, { published: publishedInForm }), (error) => {
        // The intake remains the check that counts, so a check that could not load stops nothing.
        console.warn(`The early check did not load: ${error.message}`);
        return null;
      });
      if (refusal === null) return;
      refuseAtSave(refusal.reason, refusal.above);
    },
  });
}
