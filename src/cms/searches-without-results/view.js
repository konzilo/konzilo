// The *Searches without results* page (ADR 0053): the words visitors searched the site for without
// finding anything, most searched first, each with its language on a site in several, how often
// and when it was last searched, in the site's time zone, named; the entries as CSV by the
// separator the reader chooses; and an entry deleted after a confirmation, such as a name a visitor
// typed. Admins' and Editors', as the service says. It is React, since that is what Sveltia takes,
// with its styles on the elements.
//
// Focus never falls to the page: the confirmation that opens in place of *Delete* takes it on
// *Cancel*, the least destructive way; *Cancel* gives it back to *Delete*; and a delete gives it to
// the message that says the entry is deleted. The messages are live regions that are always there,
// empty until there is something to say, so that a screen reader hears what comes into them.

import { CELL, LINE, pageOf, TEXT, useAnswer } from '../admin-page.js';
import { signedInCredential } from '../credential.js';
import { languageTag, say } from '../interface-language.js';
import { UTC } from '../../format/time-zone.js';
import { momentShown } from '../submissions/client.js';
import { Download } from '../submissions/view.js';
import { deleteSearch, downloadSearches, readSearches } from './client.js';

const NUMBER = { ...CELL, textAlign: 'end', fontVariantNumeric: 'tabular-nums' };
const ROW_HEAD = { ...CELL, fontWeight: 400 };
const WAYS = { display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' };
const TOLD = { ...LINE, padding: '6px 8px', borderRadius: 4, background: 'var(--sui-info-background-color, #e8f0fe)', color: '#222' };
// A message's region while it holds nothing: there, but taking no room.
const SILENT = { margin: 0 };

const react = () => globalThis.__SVELTIA_CMS_REACT__;

// A language's name in the interface language, by a locale, whose first two parts are its tag.
const languageName = (locale) => {
  try {
    return new Intl.DisplayNames([languageTag()], { type: 'language' }).of(locale.split('_').slice(0, 2).join('-')) ?? locale;
  } catch {
    return locale;
  }
};

// The words of an entry for one who deletes it, with its language where it has one.
const deleteLabel = ({ words, language }) => (language === null ? say('searchesWithoutResults.deleteOne', { words }) : say('searchesWithoutResults.deleteOneIn', { words, language: languageName(language) }));

// The way to delete one entry: a button that asks first, what deleting does said, and the button
// that deletes and one that cancels. `onDelete()` deletes, and gives whether it was done; where it
// was not, the question closes.
function Delete({ entry, busy, onDelete }) {
  const { createElement: h, useEffect, useRef, useState } = react();
  const [confirming, setConfirming] = useState(false);
  const opener = useRef(null);
  const cancel = useRef(null);
  // Where focus goes once the next draw is made: the opener or *Cancel*, or nowhere.
  const focusing = useRef(null);
  useEffect(() => {
    const to = focusing.current;
    focusing.current = null;
    to?.current?.focus();
  });
  const confirm = (open) => {
    focusing.current = open ? cancel : opener;
    setConfirming(open);
  };
  const label = deleteLabel(entry);
  if (!confirming) return h('button', { ref: opener, type: 'button', disabled: busy, 'aria-label': label, onClick: () => confirm(true) }, say('searchesWithoutResults.delete'));
  return h('div', { role: 'group', 'aria-label': label, style: WAYS },
    h('p', { style: { ...TEXT, margin: 0, flexBasis: '100%' } }, say('searchesWithoutResults.deleteConfirm', { words: entry.words })),
    h('button', { type: 'button', disabled: busy, onClick: async () => {
      if (!await onDelete()) confirm(false);
    } }, say('searchesWithoutResults.deleteYes', { words: entry.words })),
    h('button', { ref: cancel, type: 'button', disabled: busy, onClick: () => confirm(false) }, say('searchesWithoutResults.cancel')));
}

// `timeZone`: the site's, which the page's moments are in.
export function searchesPage({ credential = signedInCredential, timeZone = UTC } = {}) {
  return function KonziloSearchesWithoutResultsPage() {
    const { createElement: h, useEffect, useRef, useState } = react();
    const [tried, setTried] = useState(0);
    // What the service answered: undefined until it has, null where it cannot be told, else
    // { searches, keptDays }; asked again at each *Try again*.
    const [shown, setShown] = useAnswer(() => readSearches({ credential }), [tried]);
    // What the last thing done says: { message, alert }, or null.
    const [told, setTold] = useState(null);
    const [busy, setBusy] = useState(false);
    // The message that says an entry is deleted, which takes focus from the row that went.
    const status = useRef(null);
    const [deleted, setDeleted] = useState(0);
    useEffect(() => {
      if (deleted > 0) status.current?.focus();
    }, [deleted]);
    const remove = async ({ words, language }) => {
      setBusy(true);
      const given = await deleteSearch({ credential, words, language });
      setBusy(false);
      if (given?.searches || given?.gone) {
        setShown((held) => (given.searches ? given : { ...held, searches: (held?.searches ?? []).filter((one) => one.words !== words || one.language !== language) }));
        setTold({ message: say('searchesWithoutResults.deleted', { words }), alert: false });
        setDeleted((times) => times + 1);
        return true;
      }
      setTold({ message: say('searchesWithoutResults.deleteFailed'), alert: true });
      return false;
    };

    if (shown === undefined) return pageOf([h('p', { style: LINE, role: 'status' }, say('searchesWithoutResults.loading'))]);
    if (shown === null) {
      return pageOf([
        h('p', { style: LINE, role: 'alert' }, say('searchesWithoutResults.unknown')),
        h('button', { type: 'button', onClick: () => setTried(tried + 1) }, say('searchesWithoutResults.retry')),
      ]);
    }
    const period = new Intl.NumberFormat(languageTag(), { style: 'unit', unit: 'day', unitDisplay: 'long' }).format(shown.keptDays);
    // A language for each entry on a site in several, where the entries have one.
    const languages = shown.searches.some(({ language }) => language !== null);
    const said = (alert) => (told !== null && told.alert === alert ? told.message : '');
    return pageOf([
      h('p', { style: LINE }, say('searchesWithoutResults.intro', { period })),
      h('p', { ref: status, tabIndex: -1, role: 'status', style: said(false) ? TOLD : SILENT }, said(false)),
      h('p', { role: 'alert', style: said(true) ? TOLD : SILENT }, said(true)),
      shown.searches.length === 0
        ? h('p', { style: LINE, role: 'status' }, say('searchesWithoutResults.none'))
        : h('div', { style: { overflowX: 'auto' } }, h('table', { style: { borderCollapse: 'collapse', margin: '12px 0', width: '100%' } },
          h('caption', { style: { ...TEXT, textAlign: 'start', fontWeight: 600, marginBottom: 8 } }, say('searchesWithoutResults.list')),
          h('thead', null, h('tr', null,
            h('th', { scope: 'col', style: CELL }, say('searchesWithoutResults.words')),
            languages ? h('th', { scope: 'col', style: CELL }, say('searchesWithoutResults.language')) : null,
            h('th', { scope: 'col', style: NUMBER }, say('searchesWithoutResults.count')),
            h('th', { scope: 'col', style: CELL }, say('searchesWithoutResults.last', { timeZone })),
            h('th', { scope: 'col', style: CELL }, say('searchesWithoutResults.actions')))),
          h('tbody', null, shown.searches.map((entry) => h('tr', { key: `${entry.language ?? ''}\t${entry.words}`, 'data-words': entry.words, 'data-language': entry.language ?? undefined },
            h('th', { scope: 'row', style: ROW_HEAD }, entry.words),
            languages ? h('td', { style: CELL }, entry.language === null ? '' : languageName(entry.language)) : null,
            h('td', { style: NUMBER }, entry.count.toLocaleString(languageTag())),
            h('td', { style: CELL }, h('time', { dateTime: entry.last }, momentShown(entry.last, timeZone))),
            h('td', { style: CELL }, h(Delete, { entry, busy, onDelete: () => remove(entry) }))))))),
      h(Download, { download: (separator) => downloadSearches({ credential, separator, timeZone }) }),
    ]);
  };
}
