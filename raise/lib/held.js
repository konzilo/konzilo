// What a site holds of what a raise has to keep (ADR 0014), as raise/lib/kept.js compares it: read
// from outside, by the site's own answers to its people and its visitors, with the credentials of the
// people the raise made (raise/lib/filled.js), so that one reading serves the release before and the
// release after it. A step of a release that moves the service's data to a new shape so changes
// nothing here, since no table is read; what a step changes of the source on purpose
// raise/lib/brought.js says.

import { createHash } from 'node:crypto';

import { forgejo, service, shownAt } from './answers.js';
import { signIn, unescaped, visitBy } from './person.js';

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
const bytesOf = async (answer) => Buffer.from(await answer.arrayBuffer());

// What a site can hold that heldBy() reads nothing of, for the last line of a raise, so that nobody
// takes it for kept.
export const UNREAD = Object.freeze(['incoming feeds', 'data sources', 'a site in several languages', 'personal share links', 'services an Admin declared', 'violation reports', 'counts of addresses not found and of searches without results', 'migration steps of the site\'s own that it had run before']);

// What a raise says `held`, as heldBy() gives it with the site's backup and files, holds of each kind.
export function countOf(held) {
  const kinds = { people: 'people', posts: 'posts', coming: 'coming versions', met: 'things visitors meet', originals: 'originals', submissions: 'submissions', consentRecords: 'consent records', shares: 'share links', purges: 'purges', saves: 'saves', backup: 'backup destinations' };
  return [`${Object.keys(held.source).length} source files`, ...Object.entries(kinds).filter(([kind]) => held[kind]).map(([kind, called]) => `${held[kind].length} ${called}`)].join(', ');
}

// Every file `main` holds, { path: the ID of what it holds }.
async function sourceOf(site, credential) {
  const files = {};
  for (let page = 1; ; page += 1) {
    const { tree, truncated } = await forgejo(site, `/git/trees/main?recursive=true&per_page=1000&page=${page}`, { credential });
    for (const { path, sha, type } of tree) if (type === 'blob') files[path] = sha;
    if (!truncated) return files;
  }
}

// Every save of `main`, { sha, by, message }, the latest first.
async function savesOf(site, credential) {
  const saves = [];
  for (let page = 1; ; page += 1) {
    const some = await forgejo(site, `/commits?sha=main&limit=50&page=${page}&stat=false&files=false&verification=false`, { credential });
    if (some.length === 0) return saves;
    saves.push(...some.map(({ sha, commit }) => ({ sha, by: commit.author.name, message: commit.message })));
  }
}

// A page's text as whoever reads it sees it, without its tags.
const textOf = (page) => unescaped(page.replaceAll(/<[^>]*>/g, ' '));

// How each post and each coming version the source holds stands, as the editor shows it, `posts` with
// whether the page of one that is live shows its title and its `words`, those the raise knows it by.
async function postsOf(site, credential, words) {
  const { posts, coming } = await service(site, '/status', { credential });
  const standing = ({ file: path, status, title = null, address = null, at = null, versionOf = null, heldBy = null }) => ({ path, status, title, address, at, versionOf, heldBy: heldBy?.file ?? null });
  return {
    posts: await Promise.all(posts.map(async (post) => {
      const page = post.status === 'live' ? textOf(await shownAt(site, post.address) ?? '') : null;
      return { ...standing(post), shown: page === null ? null : page.includes(post.title) && page.includes(words[post.file] ?? '') };
    })),
    coming: coming.map(standing),
  };
}

// What a visitor meets at `address`, `what` the raise calls it: the status and where it leads; whether
// the page shows each of `shows`; the bytes of a `whole` file; and the type of the picture whose
// alternative text is `picture`, null where the page has none or it is not there.
async function metAt({ origin, get }, { what, address, shows, whole = false, picture }) {
  const answer = await get(`${origin.site}${address}`, { redirect: 'manual' });
  const bytes = await bytesOf(answer);
  const page = bytes.toString('utf8');
  const met = { what, address, status: answer.status, location: answer.headers.get('location') };
  if (shows) met.shown = shows.every((text) => textOf(page).includes(text));
  if (whole) met.sha256 = sha256(bytes);
  if (picture) {
    const tag = [...page.matchAll(/<img\s[^>]*>/g)].map(([one]) => one).find((one) => unescaped(/\salt="([^"]*)"/.exec(one)?.[1] ?? '') === picture);
    const drawn = tag && await get(new URL(unescaped(/\ssrc="([^"]*)"/.exec(tag)[1]), `${origin.site}${address}`).href);
    await drawn?.arrayBuffer();
    met.picture = drawn?.status === 200 ? drawn.headers.get('content-type') : null;
  }
  return met;
}

// The original at `path` of the source, as Git LFS gives it.
async function originalAt({ origin, get, repository }, credential, path) {
  const answer = await get(`${origin.git}/api/v1/repos/${repository}/media/${path}?ref=main`, { headers: { authorization: credential } });
  const bytes = await bytesOf(answer);
  return { path, status: answer.status, sha256: answer.status === 200 ? sha256(bytes) : null };
}

// Whether whoever follows the share link `link`, with no session, reads the draft with `words`.
export async function opens({ get }, { link, words }) {
  const { send, form } = visitBy(get);
  const { origin, pathname, hash } = new URL(link);
  let answer = await form(`${origin}${pathname}`, { secret: hash.slice(1) });
  for (let steps = 0; answer.headers.get('location') && steps < 5; steps += 1) answer = await send(new URL(answer.headers.get('location'), origin).href);
  return answer.status === 200 && textOf(await answer.text()).includes(words);
}

// What the site holds of what a raise has to keep, but its own files and its backup, by what the raise
// knows of it, as raise/lib/filled.js gives it: each of `people`, who signs in anew, the first of them an
// Admin, in the role the site counts; every file of the source and every save; every post and coming
// version, `words` those of some posts by their files; what visitors meet, `meets`, as metAt() takes
// each; the `originals`, by their paths; the submissions of the form `form`; the records of the consent
// IDs `consentIds`; every share link, and the draft behind `share`, { link, words }; the settings of
// each form; and the record of purges.
export async function heldBy(site, { people, words = {}, meets, originals, form = 'contact', consentIds, share }) {
  const signedIn = await Promise.all(people.map(async (person) => {
    const credential = await signIn(site, person).catch((error) => error);
    const { permissions = {} } = credential instanceof Error ? {} : await forgejo(site, '', { credential });
    return { credential, login: person.login, signsIn: credential instanceof Error ? credential.message : true, reads: permissions.pull === true, writes: permissions.push === true };
  }));
  const [{ credential }] = signedIn;
  if (credential instanceof Error) throw credential;
  const asks = (path) => service(site, path, { credential });
  const listed = (await asks('/users')).people;
  const consentRecords = [];
  for (const id of consentIds) consentRecords.push(...(await asks(`/consent-records?id=${id}`)).records);
  const met = await Promise.all(meets.map((one) => metAt(site, one)));
  const { adapter, forms } = await asks('/mail');
  return {
    people: signedIn.map(({ credential: _, ...person }) => {
      const { role = null, name = null, email = null } = listed.find(({ login }) => login === person.login) ?? {};
      return { ...person, role, name, email };
    }),
    source: await sourceOf(site, credential),
    saves: await savesOf(site, credential),
    ...await postsOf(site, credential, words),
    met: [...met, { what: 'the draft behind the share link', shown: await opens(site, share) }],
    originals: await Promise.all(originals.map((path) => originalAt(site, credential, path))),
    submissions: (await asks(`/submissions/${form}`)).submissions,
    consentRecords,
    shares: (await asks('/shares')).shares.map(({ id, kind, path, state, madeBy, madeAt, endsAt }) => ({ id, kind, path, state, madeBy, madeAt, endsAt })),
    forms: forms.map((one) => ({ ...one, adapter })),
    purges: (await asks('/purge')).purges,
  };
}
