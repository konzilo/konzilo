// What the editor's list of the open form's refusals reads of Sveltia's draft of the form, which
// holds each language's values flat by key path, and which languages are on for the post.

import { ONE_LANGUAGE } from '../history/language.js';

// The bodies a draft of Sveltia's holds, each language's that is on for the post, in Sveltia's
// order, as the list takes them: { locale, body }, `locale` null on a site in one language.
export const bodiesIn = (draft) => Object.entries(draft?.currentValues ?? {})
  .filter(([locale, values]) => draft.currentLocales?.[locale] !== false && typeof values?.body === 'string')
  .map(([locale, values]) => ({ locale: locale === ONE_LANGUAGE ? null : locale, body: values.body }));
