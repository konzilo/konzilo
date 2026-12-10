// Where the editor's link to the live preview leads (ADR 0032), with nothing of the page in it: from
// a post's form, to the page the preview beside it shows, at the moment the post goes out, *now* for
// one out already or with none, as the pane tells it here, and, until the pane has shown it or
// where there is no pane, to the live preview's own address of the saved post, which leads on to
// its page; from anywhere else, to the site's start page, now. It leads nowhere, and says why, for
// a post never saved, whose page the live preview cannot have, and for one the site cannot
// publish, as the pane has found, which has no page there.

import { localeTextIn } from '../../catalogues.js';
import { formOf } from '../lock/keeper.js';
import { atMoment } from './client.js';
import { momentKey, postPageAddress } from './paths.js';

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

// A new entry's form is at `#/collections/<collection>/new`.
const NEW_ENTRY = /^#\/collections\/([^/?]+)\/new(?:[/?]|$)/;
// The collection of a new entry's form, else null.
const newIn = (hash) => NEW_ENTRY.exec(hash ?? '')?.[1] ?? null;
// Whether the view at `hash` is a new entry's form.
export const isNewEntry = (hash) => newIn(hash) !== null;
const collectionOf = (form) => form.slice(0, form.indexOf('/'));
// An entry's ID, as its file is named.
const ID = /^[A-Za-z0-9_-]+$/;

// Where the link leads from the view at `hash`: { href, to, why }, `to` being `post` or `start`, and
// `href` null where it leads nowhere, `why` then `unsaved` or `refused`. `posts`: the collections the
// preview shows beside their forms; `start`: the start page's address; `folder`: the folder of the
// language a saved post's page is asked for in, on a site in several, else null; `shown`:
// pageShown.get().
export function liveLink({ hash, origin, start, posts, folder = null, shown: page }) {
  const startPage = { href: liveAddress({ origin, address: start, moment: null }), to: 'start', why: null };
  const created = newIn(hash);
  if (created !== null) return posts.includes(created) ? { href: null, to: 'post', why: 'unsaved' } : startPage;
  const form = formOf(hash);
  const collection = form === null ? null : collectionOf(form);
  const id = form?.slice(collection.length + 1);
  if (form === null || !posts.includes(collection) || !ID.test(id)) return startPage;
  if (page?.form === form && page.address !== null) return { href: liveAddress({ origin, address: page.address, moment: page.moment }), to: 'post', why: null };
  if (page?.form === form && page.refusals.length > 0) return { href: null, to: 'post', why: 'refused' };
  return { href: `${origin}${postPageAddress(`${collection}/${folder === null ? '' : `${folder}/`}${id}.md`)}`, to: 'post', why: null };
}

// The start page's address in the editor's language, `language`, where the site has it, else in the
// site's main language: `starts` by locale, the main language's first.
export const startOf = (starts, language) => localeTextIn(starts, language);
// The folder of the editor's language, `language`, where the site has it, else of the site's main
// language, on a site in several: `folders` by locale, the main language's first; else null.
export const folderOf = (folders, language) => (folders ? localeTextIn(folders, language) : null);
