// The *Searches without results* page (ADR 0053): the words visitors searched the site for in the
// last 30 days and found nothing by, most searched first, each with how often and when it was
// last searched, in the site's time zone, named; the entries as CSV by the separator the reader
// chooses; and an entry deleted after a confirmation, such as a name a visitor typed. Admins' and
// Editors', as the service says. It is React, since that is what Sveltia takes, with its styles
// on the elements.

import { CELL, LINE, pageOf, TEXT, useAnswer } from '../admin-page.js';
import { signedInCredential } from '../credential.js';
import { say } from '../interface-language.js';
import { UTC } from '../../format/time-zone.js';
import { momentShown } from '../submissions/client.js';
import { Download } from '../submissions/view.js';
import { deleteSearch, downloadSearches, readSearches } from './client.js';

const NUMBER = { ...CELL, textAlign: 'end', fontVariantNumeric: 'tabular-nums' };
const ROW_HEAD = { ...CELL, fontWeight: 400 };
const WAYS = { display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' };
const TOLD = { ...LINE, padding: '6px 8px', borderRadius: 4, background: 'var(--sui-info-background-color, #e8f0fe)', color: '#222' };

const react = () => globalThis.__SVELTIA_CMS_REACT__;

// The way to delete one entry: a button that asks first, what deleting does said, and the button
// that deletes and one that cancels. `onDelete()` deletes, and gives whether it was done.
function Delete({ words, busy, onDelete }) {
  const { createElement: h, useState } = react();
  const [confirming, setConfirming] = useState(false);
  if (!confirming) return h('button', { type: 'button', disabled: busy, 'aria-label': say('searchesWithoutResults.deleteOne', { words }), onClick: () => setConfirming(true) }, say('searchesWithoutResults.delete'));
  return h('div', { role: 'group', 'aria-label': say('searchesWithoutResults.deleteOne', { words }), style: WAYS },
    h('p', { style: { ...TEXT, margin: 0, flexBasis: '100%' } }, say('searchesWithoutResults.deleteConfirm', { words })),
    h('button', { type: 'button', disabled: busy, onClick: async () => {
      if (!await onDelete()) setConfirming(false);
    } }, say('searchesWithoutResults.deleteYes', { words })),
    h('button', { type: 'button', disabled: busy, onClick: () => setConfirming(false) }, say('searchesWithoutResults.cancel')));
}

// `timeZone`: the site's, which the page's moments are in.
export function searchesPage({ credential = signedInCredential, timeZone = UTC } = {}) {
  return function KonziloSearchesWithoutResultsPage() {
    const { createElement: h, useState } = react();
    const [tried, setTried] = useState(0);
    // What the service answered: undefined until it has, null where it cannot be told, else
    // { searches }; asked again at each *Try again*.
    const [shown, setShown] = useAnswer(() => readSearches({ credential }), [tried]);
    // What the last thing done says: { words, alert }, or null.
    const [told, setTold] = useState(null);
    const [busy, setBusy] = useState(false);
    const remove = async (words) => {
      setBusy(true);
      const given = await deleteSearch({ credential, words });
      setBusy(false);
      if (given?.searches || given?.gone) {
        setShown((held) => (given.searches ? { searches: given.searches } : { searches: (held?.searches ?? []).filter((one) => one.words !== words) }));
        setTold({ words: say('searchesWithoutResults.deleted', { words }), alert: false });
        return true;
      }
      setTold({ words: say('searchesWithoutResults.deleteFailed'), alert: true });
      return false;
    };

    if (shown === undefined) return pageOf([h('p', { style: LINE, role: 'status' }, say('searchesWithoutResults.loading'))]);
    if (shown === null) {
      return pageOf([
        h('p', { style: LINE, role: 'alert' }, say('searchesWithoutResults.unknown')),
        h('button', { type: 'button', onClick: () => setTried(tried + 1) }, say('searchesWithoutResults.retry')),
      ]);
    }
    return pageOf([
      h('p', { style: LINE }, say('searchesWithoutResults.intro')),
      h('p', { style: told ? TOLD : { display: 'none' }, role: told?.alert ? 'alert' : 'status' }, told?.words ?? ''),
      shown.searches.length === 0
        ? h('p', { style: LINE, role: 'status' }, say('searchesWithoutResults.none'))
        : h('div', { style: { overflowX: 'auto' } }, h('table', { style: { borderCollapse: 'collapse', margin: '12px 0', width: '100%' } },
          h('caption', { style: { ...TEXT, textAlign: 'start', fontWeight: 600, marginBottom: 8 } }, say('searchesWithoutResults.list')),
          h('thead', null, h('tr', null,
            h('th', { scope: 'col', style: CELL }, say('searchesWithoutResults.words')),
            h('th', { scope: 'col', style: NUMBER }, say('searchesWithoutResults.count')),
            h('th', { scope: 'col', style: CELL }, say('searchesWithoutResults.last', { timeZone })),
            h('th', { scope: 'col', style: CELL }, say('searchesWithoutResults.actions')))),
          h('tbody', null, shown.searches.map(({ words, count, last }) => h('tr', { key: words, 'data-words': words },
            h('th', { scope: 'row', style: ROW_HEAD }, words),
            h('td', { style: NUMBER }, String(count)),
            h('td', { style: CELL }, h('time', { dateTime: last }, momentShown(last, timeZone))),
            h('td', { style: CELL }, h(Delete, { words, busy, onDelete: () => remove(words) }))))))),
      h(Download, { download: (separator) => downloadSearches({ credential, separator, timeZone }) }),
    ]);
  };
}
