// What the *Share links* field in a post's form and the *Share links* page ask of the service
// (ADR 0032), and what they make of the answers: a post's links, every link of the site, a link
// made, open or personal, and one revoked; where the field is offered; the source files a post's
// links are made for; the page's filters and the form each link leads to; and each link in words,
// a personal link's recipient and openings among them. A coming version's form has the field too
// (ADR 0098): its links are made for the version's own files, and are told from a post's by the
// folder of the file each is made for. It holds no React.

import { isComingFolder } from '../../format/coming-version.js';
import groups from '../../format/settings-groups.json' with { type: 'json' };
import { say } from '../interface-language.js';
import { askAsAdmin, askSignedIn, fetching } from '../service.js';
import { momentShown } from '../submissions/client.js';

const SHARES_PATH = '/_konzilo/shares';

// The kinds of share link, where the service names none, as an older one did not.
export const SHARE_KINDS = ['open', 'personal'];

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

// What a refused answer says: { adminOnly } for a legal page's links asked for by an Editor,
// { published } for a post published, or a coming version that has gone out, { postUnpublished }
// for a coming version whose post is not published, { noPost } for one whose post is not there,
// { kindOff } for a kind of link the server does not allow, and, for a personal link, { notEmail }
// for an address that is none, { mailOff } where the site sends no mail, or { mailFailed } where
// its mail failed; else null.
async function refusalOf(answer) {
  if (![400, 403, 409, 502].includes(answer.status)) return null;
  const { adminOnly, published, postUnpublished, noPost, kindOff, address, mailOff, mailFailed } = await answer.json();
  if (adminOnly) return { adminOnly: true };
  if (published) return { published: true };
  if (postUnpublished) return { postUnpublished: true };
  if (noPost) return { noPost: true };
  if (kindOff) return { kindOff: true };
  if (address === 'not-email') return { notEmail: true };
  if (mailOff) return { mailOff: true };
  if (mailFailed) return { mailFailed: true };
  return null;
}

// A post's links, by its ID, the kinds of link the server allows, how many days a new link lasts,
// and whether a personal link can be made, which it cannot where the site sends no mail: { shares,
// kinds, days, personal }; or { adminOnly } for a legal page's, which an Admin alone lists.
export const readShares = ({ credential, post, ask = fetching() }) => answered(`${SHARES_PATH}?post=${encodeURIComponent(post)}`, { method: 'GET' }, {
  credential,
  ask,
  read: async (answer) => {
    if (!answer.ok) return refusalOf(answer);
    const { shares, kinds, days, personal } = await answer.json();
    return { shares, kinds: Array.isArray(kinds) ? kinds : SHARE_KINDS, days, personal: personal === true };
  },
});

// A link made for the post's source file at `path`, open, or personal for one e-mail address,
// `address`: { link, share }, an open link shown this once, or { share }, a personal link, which
// the service mails to its address alone; or why it was not made, as refusalOf() says.
export const makeShare = ({ credential, path, kind = 'open', address, ask = fetching() }) => answered(SHARES_PATH, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(kind === 'personal' ? { path, kind, address } : { path }) }, {
  credential,
  ask,
  read: async (answer) => {
    if (answer.status === 201) {
      const { link, share } = await answer.json();
      return link === undefined ? { share } : { link, share };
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

// Whether a link is a coming version's, by the folder of the source file it was made for.
export const ofVersion = (share) => isComingFolder(share.path?.split('/')[0]);

// Whether a post may be shared, by its status as the form holds it: while it is a draft, one with
// no status among them, or scheduled. A coming version, whose form is in the `collection` of its
// type's coming versions, is shared whatever its status, until it goes out.
export const sharingOffered = (status, collection) => isComingFolder(collection) || status !== 'published';

// The source files a post's links are made for, by its collection and ID: its one file, or one in
// each of the site's languages, `languages`, where it has several, each { path, language }.
export const sharedPaths = (collection, id, languages = []) => (languages.length > 1
  ? languages.map((language) => ({ path: `${collection}/${language}/${id}.md`, language }))
  : [{ path: `${collection}/${id}.md`, language: null }]);

// A link's state in words: open until when and made by whom, or how it ended.
function stateShown(share) {
  if (share.state === 'open') return say('shares.open', { ends: momentShown(share.endsAt), by: share.madeBy });
  if (share.state === 'revoked') return say('shares.revoked', { at: momentShown(share.revokedAt) });
  if (share.state === 'published') return ofVersion(share) ? say('shares.versionWentOut') : say('shares.published');
  return say('shares.expired', { at: momentShown(share.endsAt) });
}

// A link in words, with its recipient where it is personal, and its language on a site in several.
export function shareShown(share) {
  const state = share.kind === 'personal' ? say('shares.personalFor', { address: share.address, state: stateShown(share) }) : stateShown(share);
  return share.language ? say('shares.inLanguage', { language: share.language, state }) : state;
}

// When each browser first opened a personal link, each in words, or that none has yet; an open
// link tells no one.
export function openingsShown(share) {
  if (share.kind !== 'personal') return [];
  if (share.openings.length === 0) return [say('shares.notOpened')];
  return share.openings.map((at) => say('shares.opened', { at: momentShown(at) }));
}

// The kinds of link the form may make now, of those the server allows, `kinds`: a personal link
// only where one can be made, `personal`, which it cannot where the site sends no mail.
export const kindsOffered = (kinds, personal) => kinds.filter((kind) => kind !== 'personal' || personal);
// Every link of the site, for the *Share links* page, an Admin's alone, and the kinds the server
// allows: { shares, kinds }, each link as a post's form lists it, with its post's ID, `post`, and
// its title, or null where the service could not read it; or { adminOnly } for one who may write
// and is no Admin, or null where it cannot be told.
export const readSiteShares = ({ credential, ask = fetching() }) => askAsAdmin(SHARES_PATH, { method: 'GET' }, {
  credential,
  ask,
  read: async (answer) => {
    if (!answer.ok) return null;
    const { shares, kinds } = await answer.json();
    return { shares, kinds: Array.isArray(kinds) ? kinds : SHARE_KINDS };
  },
});

// The page's choices of kind, each [kind, words], of the kinds the server allows, `kinds`: none
// where it allows fewer than two, since a choice of one kind leaves nothing out, and a link of a
// kind it no longer allows, a personal link's record, is listed all the same.
const KIND_FILTERS = { open: 'shares.filterOpenLinks', personal: 'shares.filterPersonalLinks' };
export const kindChoices = (kinds) => (kinds.length < 2 ? [] : kinds.map((kind) => [kind, say(KIND_FILTERS[kind])]));

// The links the page shows, by `kind`, 'open' or 'personal', by who made them, `maker`, and by
// `state`, 'open' or 'ended', each left out, or empty, for any.
export const sharesFiltered = (shares, { kind = '', maker = '', state = '' } = {}) => shares.filter((share) => (kind === '' || share.kind === kind)
  && (maker === '' || share.madeBy === maker)
  && (state === '' || (state === 'open') === (share.state === 'open')));

// Who made the links, each once, in order, whom the page filters by.
export const makersOf = (shares) => [...new Set(shares.map(({ madeBy }) => madeBy))].sort();

// A link's post as the page names it: by its title, else its ID, a coming version's link as a
// coming version of its post, by the post's title, else the post's ID, and with its language on a
// site in several.
export function postShown(share) {
  const title = share.versionOf ? say('shares.pageVersion', { title: share.title ?? share.versionOf }) : share.title ?? share.post;
  return share.language ? say('shares.pageInLanguage', { title, language: share.language }) : title;
}

// The form of a link's post, by its source file's folder and the post's ID, a coming version's
// link leading to the version's own form.
export const shareFormOf = (share) => `#/collections/${encodeURIComponent(share.path.split('/')[0])}/entries/${encodeURIComponent(share.post)}`;

// A link's kind, who made it and when, its recipient, a personal link's address, and when it ends
// or how it ended, each in words.
export const kindShown = (share) => (share.kind === 'personal' ? say('shares.kindPersonalShort') : say('shares.kindOpenShort'));
export const madeShown = (share) => say('shares.madeByAt', { by: share.madeBy, at: momentShown(share.madeAt) });
export const recipientShown = (share) => (share.kind === 'personal' ? share.address : say('shares.anyHolder'));
export const shareEndShown = (share) => (share.state === 'open' ? say('shares.openUntil', { ends: momentShown(share.endsAt) }) : stateShown(share));

// What a share link does, and for how many days, `days`, as the service says: a post's, or, with
// `version`, a coming version's, which is shown in its post's place until the version goes out.
export function sharesHint(days, { version = false } = {}) {
  if (version) return days === 1 ? say('shares.versionHintOneDay') : say('shares.versionHint', { days });
  return days === 1 ? say('shares.hintOneDay') : say('shares.hint', { days });
}

// The same as it most often reads, for the days a link lasts until an Admin sets another, as the
// core declares its settings group, which a form that has not read its post's links yet keeps the
// room of.
export const usualHint = (about) => sharesHint(groups.shareLinks.settings.days.default, about);
