// The *Share links* page (ADR 0032): every share link of the site, open, and ended while its record
// is kept, the latest made first, each with its post by title, which leads to the post's form, a
// coming version's link named as a coming version of its post (ADR 0098), its
// kind, who made it and when, a personal link's recipient and when each browser opened it, and when
// it ends or how it ended; filtered by kind, where the server allows both, by maker and by open or
// ended; and any open link revoked, a removed colleague's among them. Where the server allows no
// kind, or no longer the personal one, a personal link that has ended is still listed while its
// record is kept. Links are made in a post's form, not here. An Admin alone sees it. It is React,
// since that is what Sveltia takes, with its styles on the elements.

import { CELL as PLAIN_CELL, heldBack, LINE, pageOf, TEXT, useAnswer } from '../admin-page.js';
import { signedInCredential } from '../credential.js';
import { say } from '../interface-language.js';
import { kindChoices, kindShown, madeShown, makersOf, openingsShown, postShown, readSiteShares, recipientShown, revokeShare, shareEndShown, shareFormOf, sharesFiltered } from './client.js';

const TABLE = { ...TEXT, borderCollapse: 'collapse', width: '100%' };
const CAPTION = { fontWeight: 600, textAlign: 'start', marginBottom: 8 };
const CELL = { ...PLAIN_CELL, padding: '8px 12px 8px 0', borderBottom: '1px solid rgba(128, 128, 128, 0.3)' };
const HEAD = { ...CELL, fontWeight: 600 };
const ROW_HEAD = { ...CELL, fontWeight: 'normal' };
const FILTERS = { display: 'flex', flexWrap: 'wrap', gap: 16, margin: '0 0 12px' };
const FIELD = { ...TEXT, display: 'grid', gap: 4 };
const LIST = { margin: 0, padding: 0, listStyle: 'none' };
const BUTTON = { ...TEXT, padding: '2px 10px', cursor: 'pointer', marginTop: 4 };
const PROBLEM = { ...LINE, color: '#b3261e' };

const react = () => globalThis.__SVELTIA_CMS_REACT__;

// A filter's select, with its label, each choice [value, words], the first for any.
function Filter({ id, label, value, choices, onChange }) {
  const { createElement: h } = react();
  return h('div', { style: FIELD },
    h('label', { htmlFor: id }, label),
    h('select', { id, value, onChange: (event) => onChange(event.target.value) },
      choices.map(([choice, words]) => h('option', { key: choice, value: choice }, words))));
}

// A link's post, by its title, else its ID, and its language on a site in several, leading to its
// form; a coming version's link as a coming version of its post, leading to the version's form.
function PostShown({ share }) {
  const { createElement: h } = react();
  return h('a', { href: shareFormOf(share) }, postShown(share));
}

function Links({ shares, busy, onRevoke }) {
  const { createElement: h } = react();
  return h('table', { style: TABLE },
    h('caption', { style: CAPTION }, say('shares.pageCaption')),
    h('thead', null, h('tr', null,
      ['shares.pagePost', 'shares.pageKind', 'shares.pageMade', 'shares.pageRecipient', 'shares.pageOpened', 'shares.pageEnds'].map((words) => h('th', { key: words, scope: 'col', style: HEAD }, say(words))))),
    h('tbody', null, shares.map((share) => h('tr', { key: share.id, 'data-share': share.state },
      h('th', { scope: 'row', style: ROW_HEAD }, h(PostShown, { share })),
      h('td', { style: CELL }, kindShown(share)),
      h('td', { style: CELL }, madeShown(share)),
      h('td', { style: CELL }, recipientShown(share)),
      h('td', { style: CELL }, h('ul', { style: LIST }, openingsShown(share).map((words, at) => h('li', { key: at, 'data-share-opening': '' }, words)))),
      h('td', { style: CELL },
        shareEndShown(share),
        share.state === 'open' ? h('div', null, h('button', { type: 'button', style: BUTTON, disabled: busy, onClick: () => onRevoke(share) }, say('shares.revoke'))) : null)))));
}

export function sharesPage({ credential = signedInCredential } = {}) {
  return function KonziloSharesPage() {
    const { createElement: h, useState } = react();
    const [answer, setAnswer] = useAnswer(() => readSiteShares({ credential }));
    const [kind, setKind] = useState('');
    const [maker, setMaker] = useState('');
    const [state, setState] = useState('');
    const [busy, setBusy] = useState(false);
    const [told, setTold] = useState(null);
    const held = heldBack(answer, { unknown: 'shares.pageUnknown', adminOnly: 'shares.pageAdminOnly', className: 'konzilo-share-links' });
    if (held !== undefined) return held;

    const revoke = async (share) => {
      setBusy(true);
      const revoked = await revokeShare({ credential, id: share.id });
      const read = revoked?.share ? await readSiteShares({ credential }) : null;
      setBusy(false);
      if (read?.shares) setAnswer(read);
      setTold(revoked?.share ? { words: say('shares.pageRevoked'), role: 'status' } : { words: say('shares.failed'), role: 'alert' });
    };

    const { shares } = answer;
    const kinds = kindChoices(answer.kinds);
    const shown = sharesFiltered(shares, { kind, maker, state });
    return pageOf([
      h('p', { key: 'intro', style: LINE }, say('shares.pageIntro')),
      answer.kinds.length === 0 ? h('p', { key: 'off', role: 'status', style: LINE }, say('shares.pageOff')) : null,
      told ? h('p', { key: 'told', role: told.role, style: told.role === 'alert' ? PROBLEM : LINE }, told.words) : null,
      shares.length === 0 ? h('p', { key: 'none', role: 'status', style: LINE }, say('shares.pageNone')) : h('div', { key: 'filters', style: FILTERS },
        kinds.length === 0 ? null : h(Filter, { id: 'konzilo-shares-kind', label: say('shares.filterKind'), value: kind, onChange: setKind, choices: [['', say('shares.filterAnyKind')], ...kinds] }),
        h(Filter, { id: 'konzilo-shares-maker', label: say('shares.filterMaker'), value: maker, onChange: setMaker, choices: [['', say('shares.filterAnyone')], ...makersOf(shares).map((login) => [login, login])] }),
        h(Filter, { id: 'konzilo-shares-state', label: say('shares.filterState'), value: state, onChange: setState, choices: [['', say('shares.filterEither')], ['open', say('shares.filterOpen')], ['ended', say('shares.filterEnded')]] })),
      shares.length === 0 ? null : shown.length === 0
        ? h('p', { key: 'none', role: 'status', style: LINE }, say('shares.pageNoneFiltered'))
        : h(Links, { key: 'links', shares: shown, busy, onRevoke: revoke }),
    ], 'konzilo-share-links');
  };
}
