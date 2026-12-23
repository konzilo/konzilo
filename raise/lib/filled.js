// A site as a raise fills it, and as it reads what the site holds (ADR 0014): by the addresses the
// site's own people and visitors use, over HTTP, with the credentials of the people the raise made,
// so that one reading serves the release before and the release after it, on a computer and on a
// server, and none of either's own modules is asked. What it reads raise/lib/kept.js compares.
//
// A site is `{ origin, get, repository }`: `origin` its hosts, { site, admin, git }, `get` asking as
// fetch does, and `repository` its source repository in Forgejo, `<site>/source`.

import { randomUUID } from 'node:crypto';

import { mailsTo } from '../../acceptance/lib/mailbox.js';
import { sourcePost } from '../../tests/lib/intake.js';
import { comeIn, signIn, unescaped } from './person.js';

const wait = (ms) => new Promise((go) => setTimeout(go, ms));

// What `look` finds, asked every two seconds for `within` ms at most.
export async function until(what, look, within = 300_000) {
  const deadline = Date.now() + within;
  for (let last = null; ; ) {
    try {
      const found = await look();
      if (found) return found;
    } catch (error) {
      last = error;
    }
    if (Date.now() > deadline) throw new Error(`no ${what} within ${within / 1000} s${last ? `: ${last.message}` : ''}`);
    await wait(2000);
  }
}

// What the site answers `method` at `address` with `body`, as JSON, asked with `credential`.
async function json({ get }, address, { credential, method = 'GET', body, headers = {} } = {}) {
  const answer = await get(address, { method, headers: { accept: 'application/json', ...(credential ? { authorization: credential } : {}), ...(body ? { 'content-type': 'application/json' } : {}), ...headers }, ...(body ? { body: JSON.stringify(body) } : {}) });
  const said = await answer.text();
  if (!answer.ok) throw new Error(`${method} ${address}: ${answer.status} ${said.slice(0, 300)}`);
  return said ? JSON.parse(said) : null;
}
const forgejo = (site, path, options) => json(site, `${site.origin.git}/api/v1/repos/${site.repository}${path}`, options);
const service = (site, path, options) => json(site, `${site.origin.admin}/_konzilo${path}`, options);

// Saves `files`, { path: text }, new or changed, in one commit to the source, as the editor does.
async function save(site, credential, message, files) {
  const changes = [];
  for (const [path, text] of Object.entries(files)) {
    const there = await site.get(`${site.origin.git}/api/v1/repos/${site.repository}/contents/${path}?ref=main`, { headers: { authorization: credential } });
    const sha = there.ok ? (await there.json()).sha : null;
    changes.push({ operation: sha ? 'update' : 'create', path, content: Buffer.from(text).toString('base64'), ...(sha ? { sha } : {}) });
  }
  return forgejo(site, '/contents', { credential, method: 'POST', body: { branch: 'main', message, files: changes } });
}

// How the posts of the site stand, as the editor shows them, each { file, version, status, title,
// address }, `version` the ID of what its source file holds.
const standing = async (site, credential) => (await service(site, '/status', { credential })).posts;

// The text of the page visitors meet at `address`, or null where there is none.
async function shownAt({ origin, get }, address) {
  const answer = await get(`${origin.site}${address}`);
  return answer.status === 200 ? answer.text() : null;
}

// Saves a post by `credential`, with words no other has, and waits until visitors meet it:
// { file, words }, or an error, by which a site whose save does not reach the public page is told.
export async function publishes(site, credential, title) {
  const words = `Words of the post ${randomUUID()}.`;
  const id = randomUUID().replaceAll('-', '').slice(0, 12);
  const slug = title.toLowerCase().replaceAll(/[^a-z0-9]+/g, '-');
  const file = `articles/${id}.md`;
  await save(site, credential, `Add ${title}`, { [file]: sourcePost({ title, slug, status: 'published', date: '2026-01-01T10:00:00Z', headline: title }, words) });
  await until(`page with the post ${title}`, async () => {
    const post = (await standing(site, credential)).find((one) => one.file === file);
    if (post?.status === 'failed') throw new Error(JSON.stringify(post));
    return post?.status === 'live' && (await shownAt(site, post.address))?.includes(words);
  });
  return { file, words };
}

// Asks the Admin's *Users* page for a colleague, who is mailed a link: `colleague` as { login, name,
// email, role }.
const invites = (site, credential, colleague) => service(site, '/users', { credential, method: 'POST', body: colleague });

// The consent registry a page of the site gives its script: { revision, categories }, each category's
// services by its ID.
async function consentOf(site) {
  const [, given] = /\sdata-konzilo-consent="([^"]*)"/.exec(await shownAt(site, '/') ?? '') ?? [];
  if (!given) throw new Error('the site\'s page gives its script no consent registry');
  return JSON.parse(unescaped(given));
}

const fromThePage = ({ origin }) => ({ origin: origin.site, 'sec-fetch-site': 'same-origin' });

// Makes `count` consent records, as visitors who accept everything on the site's own pages: their IDs.
export async function consents(site, count) {
  const { revision, categories } = await consentOf(site);
  const accepted = (names) => Object.fromEntries(names.map((name) => [name, true]));
  const ids = Array.from({ length: count }, () => randomUUID());
  for (const id of ids) {
    await json(site, `${site.origin.site}/_konzilo/consent`, {
      method: 'POST',
      headers: fromThePage(site),
      body: { id, chosen: new Date().toISOString(), revision, categories: accepted(Object.keys(categories)), services: accepted([...new Set(Object.values(categories).flat())]), how: 'banner', control: 'accept', path: '/', language: 'en-GB' },
    });
  }
  return ids;
}

const FORM = 'contact';

// Sends the site's contact form `count` times, as a visitor who takes the time a person takes.
export async function sendsForm(site, count) {
  const address = `${site.origin.site}/_konzilo/forms/${FORM}`;
  const { token } = await json(site, `${address}/token`, { headers: fromThePage(site) });
  await wait(4000);
  for (let at = 1; at <= count; at += 1) {
    await json(site, address, { method: 'POST', headers: fromThePage(site), body: { _page: '/', _website: '', _token: token, name: 'Ada Lovelace', email: 'ada@example.com', message: `Message ${at} of ${count}.`, privacy: true } });
  }
}

// The people a raise asks in beside the first Admin, one with each other role.
const COLLEAGUES = [
  { login: 'erik', name: 'Erik Editor', email: 'erik@example.org', role: 'editor' },
  { login: 'rut', name: 'Rut Reviewer', email: 'rut@example.org', role: 'reviewer' },
];

// The link by which whoever has the address `email` chooses a password, from the mail the site sent
// them, in the mailbox whose page is at `mailbox`.
export const linkTo = (mailbox, email) => until(`mail to ${email}`, async () => {
  const mail = (await mailsTo(mailbox, email)).find(({ text }) => text.includes('/user/recover_account?code='));
  return mail && /https?:\S+\/user\/recover_account\?code=\S+/.exec(mail.text)[0];
});

// Fills the site by its first Admin `admin`, { login, password, key }: colleagues who come in by the
// mails in `mailbox`, each with a second factor of their own, a post, submissions and consent records:
// { people, consentIds }, as heldBy() reads the site by, the Admin first.
export async function fill(site, { admin, mailbox }) {
  const credential = await signIn(site, admin);
  const colleagues = await Promise.all(COLLEAGUES.map(async (colleague) => {
    await invites(site, credential, colleague);
    return comeIn(site, { login: colleague.login, password: `The-password-${colleague.login}-chose-1` }, await linkTo(mailbox, colleague.email));
  }));
  await publishes(site, credential, 'Written before the raise');
  await sendsForm(site, 3);
  return { people: [admin, ...colleagues], consentIds: await consents(site, 3) };
}

// What the site holds of what a raise has to keep, but its files, as raise/lib/kept.js compares it:
// each of `people`, who signs in anew, the first of them an Admin; every post visitors meet; each
// submission; and the records of the consent IDs `consentIds`.
export async function heldBy(site, { people, consentIds }) {
  const signedIn = await Promise.all(people.map(async (person) => {
    const credential = await signIn(site, person).catch((error) => error);
    const { permissions = {} } = credential instanceof Error ? {} : await forgejo(site, '', { credential });
    return { credential, login: person.login, signsIn: credential instanceof Error ? credential.message : true, reads: permissions.pull === true, writes: permissions.push === true };
  }));
  const [{ credential: admin }] = signedIn;
  if (admin instanceof Error) throw admin;
  const posts = [];
  for (const { file: path, version, status, title, address } of await standing(site, admin)) {
    if (status !== 'live') continue;
    posts.push({ path, version, title, address, shown: (await shownAt(site, address)) !== null });
  }
  const { submissions } = await service(site, `/submissions/${FORM}`, { credential: admin });
  const consentRecords = [];
  for (const id of consentIds) consentRecords.push(...(await service(site, `/consent-records?id=${id}`, { credential: admin })).records);
  return { people: signedIn.map(({ credential, ...person }) => person), posts, submissions, consentRecords };
}
