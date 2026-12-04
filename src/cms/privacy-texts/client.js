// What the *Privacy texts* page asks of the service (ADR 0052), and what it makes of the answers:
// the suggested texts, a section per feature the site uses, on a site in several languages in the
// one chosen, their explanations in the interface language, an Admin's alone; a copy kept by the
// digest of the text the Admin was shown; and a section as the clipboard takes it, without its
// explanation. It holds no React.

import { interfaceLanguage } from '../interface-language.js';
import { askAsAdmin, fetching } from '../service.js';

const PRIVACY_TEXTS_PATH = '/_konzilo/privacy-texts';

// The page's address, in the interface language, and for `contentLanguage`, the tag of the site's
// language chosen, where one is.
const address = (contentLanguage) => `${PRIVACY_TEXTS_PATH}?${new URLSearchParams({ language: interfaceLanguage(), ...(contentLanguage ? { contentLanguage } : {}) })}`;

// What the service answers, as the page takes it: { page }, { stale, page } for a copy of a text
// that changed before it was kept, { adminOnly } for one who may write and is no Admin, or null
// where it cannot be told. A page is { language, untranslated, sections }, on a site in several
// languages with `languages`, their tags, the main one first, and `contentLanguage`, the chosen
// one's; or { unpublished }.
const answered = (init, { credential, contentLanguage, ask }) => askAsAdmin(address(contentLanguage), init, {
  credential,
  ask,
  read: async (answer) => {
    if (answer.status === 409) return { stale: true, page: await answer.json() };
    return answer.ok ? { page: await answer.json() } : null;
  },
});

// The sections, each { id, heading, paragraphs, explanation, text, digest, state, copiedAt }, in
// the site's language `contentLanguage`, a tag, or as the page opens, its main one.
export const readPrivacyTexts = ({ credential, contentLanguage = null, ask = fetching() }) => answered({ method: 'GET' }, { credential, contentLanguage, ask });

// A section the Admin copied, kept by its ID, the digest of its text as the page showed it, and the
// site's language it was shown in, `contentLanguage`.
export const copyPrivacyText = ({ credential, section, contentLanguage = null, ask = fetching() }) => answered({
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ section: section.id, digest: section.digest }),
}, { credential, contentLanguage, ask });

const escaped = (text) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const partText = (part) => (typeof part === 'string' ? part : `[${part.gap}]`);

// A section as the clipboard takes it: { plain, html }, its text as the service gave it, and as
// HTML its heading and its paragraphs, each gap in square brackets, so that an editor that takes
// HTML keeps them apart.
export const clipboardOf = (section) => ({
  plain: section.text,
  html: `<h2>${escaped(section.heading)}</h2>${section.paragraphs.map((paragraph) => `<p>${escaped(paragraph.map(partText).join(''))}</p>`).join('')}`,
});

// Puts a section on the clipboard, as HTML and plain text where the browser takes both, else as
// plain text. Throws where the browser refuses.
export async function toClipboard(section, clipboard = globalThis.navigator?.clipboard) {
  const { plain, html } = clipboardOf(section);
  if (typeof globalThis.ClipboardItem === 'function' && typeof clipboard?.write === 'function') {
    await clipboard.write([new globalThis.ClipboardItem({ 'text/plain': new Blob([plain], { type: 'text/plain' }), 'text/html': new Blob([html], { type: 'text/html' }) })]);
    return;
  }
  await clipboard.writeText(plain);
}
