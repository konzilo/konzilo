// Where the editor's link to the live preview leads (ADR 0032), with nothing of the page in it: from
// a post's form, to the page the preview beside it shows, at the moment the post goes out, *now* for
// one out already or with none, as the pane tells it here; from anywhere else, to the site's start
// page, now. It leads nowhere, and says why, for a post never saved, whose page the live preview
// cannot have, and for one the site cannot publish, which has no page there.

import { localeTextIn } from '../../catalogues.js';
import { formOf } from '../lock/keeper.js';
import { atMoment } from './client.js';
import { momentKey } from './paths.js';

// The address of a page in the live preview, the preview's own, at the moment it is shown at.
export const liveAddress = ({ origin, address, moment }) => `${origin}${atMoment(address, momentKey(moment))}`;

// The page the preview last showed: { form, address, moment, refusals }, `address` null where the
// form has none, or null before it has shown anything.
let shown = null;
const watchers = new Set();
export const pageShown = {
  set(page) {
    shown = page;
    for (const watcher of [...watchers]) watcher();
  },
  get: () => shown,
  watch(watcher) {
    watchers.add(watcher);
    return () => watchers.delete(watcher);
  },
};

// The collection of a new entry's form, `#/collections/<collection>/new`, else null.
const newIn = (hash) => /^#\/collections\/([^/?]+)\/new(?:[/?]|$)/.exec(hash ?? '')?.[1] ?? null;
const collectionOf = (form) => form.slice(0, form.indexOf('/'));

// Where the link leads from the view at `hash`: { href, to, why }, `to` being `post` or `start`, and
// `href` null where it leads nowhere, `why` then `unsaved` or `refused`. `posts`: the collections the
// preview shows beside their forms; `start`: the start page's address; `shown`: pageShown.get().
export function liveLink({ hash, origin, start, posts, shown: page }) {
  const startPage = { href: liveAddress({ origin, address: start, moment: null }), to: 'start', why: null };
  const created = newIn(hash);
  if (created !== null) return posts.includes(created) ? { href: null, to: 'post', why: 'unsaved' } : startPage;
  const form = formOf(hash);
  if (form === null || !posts.includes(collectionOf(form)) || page?.form !== form) return startPage;
  if (page.address !== null) return { href: liveAddress({ origin, address: page.address, moment: page.moment }), to: 'post', why: null };
  return page.refusals.length > 0 ? { href: null, to: 'post', why: 'refused' } : startPage;
}

// The start page's address in the editor's language, `language`, where the site has it, else in the
// site's main language: `starts` by locale, the main language's first.
export const startOf = (starts, language) => localeTextIn(starts, language);
