// The *Privacy texts* page (ADR 0052): Konzilo's suggested texts for the site's privacy policy, a
// section per feature the site uses, each with its text, in the content's language, its gaps marked
// for the Admin to fill in, its explanation, in the interface language, how it stands since an
// Admin last copied it, and a button that copies its text without the explanation. On a site in
// several languages a choice at its top gives every section in one of them, the main one as the
// page opens, each marked for that language alone. The texts alone, their headings and paragraphs,
// are marked as in their language, so that what the page says round them stays in the interface
// language (WCAG 2.2, SC 3.1.2). An Admin alone sees it. It is React, since that is what Sveltia
// takes, with its styles on the elements.

import { heldBack, LINE, pageOf, TEXT, useAnswer } from '../admin-page.js';
import { signedInCredential } from '../credential.js';
import { languageName, languageTag, say } from '../interface-language.js';
import { momentShown } from '../submissions/client.js';
import { copyPrivacyText, readPrivacyTexts, toClipboard } from './client.js';

const SECTION = { ...TEXT, maxWidth: '60em', margin: '0 0 24px', padding: '12px 16px', border: '1px solid rgba(128, 128, 128, 0.3)', borderRadius: 6 };
const HEAD = { display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', justifyContent: 'space-between', gap: 8 };
const HEADING = { fontSize: 16, fontWeight: 600, margin: '0 0 8px' };
const SUGGESTION = { ...LINE, margin: '0 0 8px' };
const EXPLANATION = { ...LINE, opacity: 0.75, fontStyle: 'italic', margin: '8px 0' };
const STATE = { ...TEXT, fontSize: 13 };
const CHANGED = { ...STATE, fontWeight: 600 };
const GAP = { padding: '0 2px' };
const CHOICE = { ...TEXT, display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', gap: 8, margin: '0 0 12px' };

const react = () => globalThis.__SVELTIA_CMS_REACT__;

// The choice of the site's language the texts are in, on a site in several: its languages, the main
// one first, `contentLanguage` the one shown.
function LanguageChoice({ languages, contentLanguage, onChoose }) {
  const { createElement: h } = react();
  return h('div', { style: CHOICE },
    h('label', { htmlFor: 'konzilo-privacy-language' }, say('privacyTexts.language')),
    h('select', { id: 'konzilo-privacy-language', className: 'konzilo-privacy-language', value: contentLanguage, onChange: (event) => onChoose(event.target.value) },
      languages.map((tag) => h('option', { key: tag, value: tag }, languageName(tag, { alone: true })))));
}

// How a section stands since an Admin last copied it, in words.
const stateShown = ({ state, copiedAt }) => {
  if (state === 'copied') return say('privacyTexts.copied', { moment: momentShown(copiedAt) });
  return say(state === 'changed' ? 'privacyTexts.changed' : 'privacyTexts.new');
};

// A section, its heading and text in the language `lang`, a gap's description in the interface
// language with its words in the text's.
function Section({ section, lang, onCopy, told }) {
  const { createElement: h } = react();
  const headingId = `konzilo-privacy-${section.id}`;
  return h('section', { className: 'konzilo-privacy-section', 'data-section': section.id, 'data-state': section.state, 'aria-labelledby': headingId, style: SECTION },
    h('div', { style: HEAD },
      h('h2', { id: headingId, lang, style: HEADING }, section.heading),
      h('span', { className: 'konzilo-privacy-state', style: section.state === 'changed' ? CHANGED : STATE }, stateShown(section))),
    section.paragraphs.map((paragraph, at) => h('p', { key: at, className: 'konzilo-privacy-text', lang, style: SUGGESTION },
      paragraph.map((part, index) => (typeof part === 'string' ? part : h('mark', { key: index, lang: languageTag(), title: say('privacyTexts.gap', { gap: part.gap }), style: GAP },
        h('span', { lang }, `[${part.gap}]`)))))),
    h('p', { className: 'konzilo-privacy-explanation', style: EXPLANATION }, section.explanation),
    h('button', { type: 'button', onClick: () => onCopy(section) }, say('privacyTexts.copy')),
    told ? h('p', { role: 'status', style: LINE }, say(told)) : null);
}

export function privacyTextsPage({ credential = signedInCredential, clipboard = undefined } = {}) {
  return function KonziloPrivacyTextsPage() {
    const { createElement: h, useState } = react();
    // The site's language chosen, by its tag, or null for its main one, as the page opens.
    const [contentLanguage, setContentLanguage] = useState(null);
    const [answer, setAnswer] = useAnswer(() => readPrivacyTexts({ credential, contentLanguage }), [contentLanguage]);
    // What was last said of a section's copy, by its ID: { id, said }.
    const [told, setTold] = useState(null);
    const held = heldBack(answer, { unknown: 'privacyTexts.unknown', adminOnly: 'privacyTexts.adminOnly', className: 'konzilo-privacy-texts' });
    if (held !== undefined) return held;
    const { page } = answer;
    if (page.unpublished) return pageOf([h('p', { role: 'status', style: LINE }, say('privacyTexts.unpublished'))], 'konzilo-privacy-texts');

    const copy = async (section) => {
      try {
        await toClipboard(section, clipboard);
      } catch {
        setTold({ id: section.id, said: 'privacyTexts.copyFailed' });
        return;
      }
      const kept = await copyPrivacyText({ credential, section, contentLanguage: page.contentLanguage ?? null });
      if (kept === null) return setTold({ id: section.id, said: 'privacyTexts.unknown' });
      setAnswer({ page: kept.page });
      return setTold(kept.stale ? { id: section.id, said: 'privacyTexts.stale' } : null);
    };

    const choose = (tag) => {
      setTold(null);
      setContentLanguage(tag);
    };

    // The language the texts are written in: the one chosen, else the suggestion's, as on a site in
    // one language, or where the core has no catalogue for the one chosen.
    const lang = page.untranslated || !page.contentLanguage ? page.language : page.contentLanguage;
    return pageOf([
      page.languages ? h(LanguageChoice, { languages: page.languages, contentLanguage: page.contentLanguage, onChoose: choose }) : null,
      h('p', { style: LINE }, say('privacyTexts.intro')),
      page.untranslated ? h('p', { role: 'note', className: 'konzilo-privacy-untranslated', style: { ...LINE, fontWeight: 600 } }, page.contentLanguage ? say('privacyTexts.untranslatedIn', { language: languageName(page.contentLanguage.split('-')[0]) }) : say('privacyTexts.untranslated')) : null,
      ...page.sections.map((section) => h(Section, { key: section.id, section, lang, onCopy: copy, told: told?.id === section.id ? told.said : null })),
    ], 'konzilo-privacy-texts');
  };
}
