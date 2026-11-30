// What the *Share links* field in a post's form asks of the service (ADR 0032), and what it makes
// of the answers: a post's links, a link made, and one revoked; where the field is offered; the
// source files a post's links are made for; and each link in words. It holds no React.

import { say } from '../interface-language.js';
import { askSignedIn, fetching } from '../service.js';
import { momentShown } from '../submissions/client.js';

const SHARES_PATH = '/_konzilo/shares';

// What the service answers, as `read(answer)` makes it, or { failed } where it could not be asked
// or answered otherwise, or null where nothing is signed in.
async function answered(address, init, { credential, ask, read }) {
  try {
    const answer = await askSignedIn(address, init, { credential, ask });
    if (answer === null) return null;
    return (await read(answer)) ?? { failed: true };
  } catch {
    return { failed: true };
  }
}

// What a refused answer says: { adminOnly } for a legal page's links asked for by an Editor, or
// { published } for a post published; else null.
async function refusalOf(answer) {
  if (answer.status !== 403 && answer.status !== 409) return null;
  const { adminOnly, published } = await answer.json();
  if (adminOnly) return { adminOnly: true };
  if (published) return { published: true };
  return null;
}

// A post's links, by its ID, and how many days a link lasts: { shares, days }; or { adminOnly }
// for a legal page's, which an Admin alone lists.
export const readShares = ({ credential, post, ask = fetching() }) => answered(`${SHARES_PATH}?post=${encodeURIComponent(post)}`, { method: 'GET' }, {
  credential,
  ask,
  read: async (answer) => {
    if (!answer.ok) return refusalOf(answer);
    const { shares, days } = await answer.json();
    return { shares, days };
  },
});

// A link made for the post's source file at `path`: { link, share }, the link shown this once;
// { adminOnly } for a legal page an Editor asked for, or { published } for a post published.
export const makeShare = ({ credential, path, ask = fetching() }) => answered(SHARES_PATH, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ path }) }, {
  credential,
  ask,
  read: async (answer) => {
    if (answer.status === 201) {
      const { link, share } = await answer.json();
      return { link, share };
    }
    return refusalOf(answer);
  },
});

// The link `id` revoked: { share }; or { adminOnly } for a legal page's, which an Admin alone
// revokes.
export const revokeShare = ({ credential, id, ask = fetching() }) => answered(`${SHARES_PATH}/${encodeURIComponent(id)}`, { method: 'DELETE' }, {
  credential,
  ask,
  read: async (answer) => (answer.ok ? { share: (await answer.json()).share } : refusalOf(answer)),
});

// Whether a post may be shared, by its status as the form holds it: while it is a draft, one with
// no status among them, or scheduled.
export const sharingOffered = (status) => status !== 'published';

// The source files a post's links are made for, by its collection and ID: its one file, or one in
// each of the site's languages, `languages`, where it has several, each { path, language }.
export const sharedPaths = (collection, id, languages = []) => (languages.length > 1
  ? languages.map((language) => ({ path: `${collection}/${language}/${id}.md`, language }))
  : [{ path: `${collection}/${id}.md`, language: null }]);

// A link's state in words: open until when and made by whom, or how it ended.
function stateShown(share) {
  if (share.state === 'open') return say('shares.open', { ends: momentShown(share.endsAt), by: share.madeBy });
  if (share.state === 'revoked') return say('shares.revoked', { at: momentShown(share.revokedAt) });
  if (share.state === 'published') return say('shares.published');
  return say('shares.expired', { at: momentShown(share.endsAt) });
}

// A link in words, with its language on a site in several.
export const shareShown = (share) => (share.language ? say('shares.inLanguage', { language: share.language, state: stateShown(share) }) : stateShown(share));

// What a share link does, and for how many days, `days`, as the service says.
export const sharesHint = (days) => (days === 1 ? say('shares.hintOneDay') : say('shares.hint', { days }));
