// What an Admin's *Users* page asks of the service in its role for editors (ADR 0008): who has a
// role on the site, read with the credential that reads the teams, and, when asked, every removed
// account; a colleague added; a new link sent to whoever has not signed in yet; a role changed; a
// colleague removed, whose account is shut and kept; and a removed account given a role again, or
// deleted, once the Admin has typed its username, after the service has learnt from the feed who
// pushed each save, since Forgejo forgets that with the account. All but the listing of those with
// a role is asked of the accounts' program, which alone holds a credential that may make an
// account, shut it, delete it and change a team, in the folder only the two of them share, one
// request at a time, and which keeps the last Admin. A new link goes to one person, or to everyone
// listed who has not signed in yet at once, in one request, which says whom it went to and why it
// went to nobody else. To an Admin alone, an Editor told only that, and whoever may not write
// nothing.
//
// Listed are the members of the teams `admins`, `editors` and `reviewers`, each in the role the
// build counts, a Reviewer wherever they are in `reviewers`. The instance administrator, the
// operator's account, is listed to nobody, and a question about it is answered as about an account
// that does not exist; the machine accounts, which are in no team, are left out wherever they are.
// Where Forgejo cannot send mail, nobody is added and no link is sent, since a first password shown to an
// Admin would let them set up the person's second factor (ADR 0007).

import { randomUUID } from 'node:crypto';

import { checkColleague } from '../accounts/colleague.js';
import { hasSignedIn } from '../accounts/forgejo.js';
import { accountName, forgejoSendsMail, organisationTeams } from '../forgejo.js';
import { isCoreAccount, isPersonName, ROLES } from '../people.js';
import { answerJson, answerMethods, asAdmin, jsonOf } from './answers.js';

export const USERS_PATH = '/_konzilo/users';

// The most a colleague to add takes, as JSON, and a role to give or a username typed to confirm.
const COLLEAGUE_LIMIT = 4096;
const ROLE_LIMIT = 256;
// How long the accounts' program is waited for, which makes an account, puts it in a team and has
// Forgejo send a mail, and how often its answer is looked for.
const ANSWERED_WITHIN = 60_000;
const LOOK_EVERY = 250;
// How much longer it is waited for, for each person sent a link at once, which the program sends
// one after the other, each asking Forgejo some eight times.
const LINK_WITHIN = 10_000;
// The role each team gives, in the order the build counts them: a Reviewer first, whatever other
// team they are in (ADR 0008).
const COUNTED = ['reviewer', 'admin', 'editor'];

// The page's answers. `forgejo`: where to ask. `organisation`: the site's. `rolesToken`: the
// credential that reads the teams, or null, without which the page tells nothing. `control`: what
// the service shares with the accounts' program, as accounts/control.js gives it. `people()`: the
// names of the people the seed puts back in their role's team at every start, which
// `KONZILO_PEOPLE` lists. `adminOf(credential)`: as answers.js's asAdmin() takes it.
// `learnPushes()`: learns from the repository's feed who pushed each save and keeps it, as
// revisions.js's learn() does, which a deletion waits for, since Forgejo's feed no longer names a
// deleted account. `mailbox`: a local copy's mailbox, as local-mailbox.js gives it, or null, and
// `forgejoSmtp`, the SMTP server Forgejo sends its mail through, { host, port }, as Compose gives
// it, by which the page tells whether Forgejo's mail lands in the mailbox. `answeredWithin`: how
// long the program is waited for, and `linkWithin`, how much longer for each person a link is sent
// to at once.
//
// Gives { owns(pathname), answer(incoming, outgoing, pathname) }.
export function usersPage({ forgejo, organisation, rolesToken, control, people = () => [], adminOf, learnPushes = async () => {}, mailbox = null, forgejoSmtp = null, get = fetch, warn = console.error, answeredWithin = ANSWERED_WITHIN, linkWithin = LINK_WITHIN, lookEvery = LOOK_EVERY, sleep = (ms) => new Promise((go) => setTimeout(go, ms)) }) {
  // The names no colleague may have, the accounts Konzilo makes, a data source's among them, and the
  // site's organisation.
  const reserved = { has: (name) => name.toLowerCase() === organisation.toLowerCase() || isCoreAccount(name) };
  // Whether Forgejo can send mail, without which nobody is added and no link is sent.
  const sendsMail = () => forgejoSendsMail({ forgejo, get });

  // Everyone with a role, each { login, name, email, role, signedIn, seeded }, by login.
  const listed = async () => {
    const teams = organisationTeams({ forgejo, organisation, token: rolesToken, get });
    const seeded = new Set(people().map((name) => name.toLowerCase()));
    const found = new Map();
    for (const role of COUNTED) {
      for (const user of await teams.accounts(ROLES[role])) {
        const { login } = user;
        if (typeof login !== 'string' || found.has(login) || user.is_admin === true || reserved.has(login.toLowerCase())) continue;
        found.set(login, {
          login,
          name: accountName(user),
          email: typeof user.email === 'string' ? user.email : '',
          role,
          signedIn: hasSignedIn(user),
          seeded: seeded.has(login.toLowerCase()),
        });
      }
    }
    return [...found.values()].sort((one, other) => one.login.localeCompare(other.login));
  };
  // One request to the accounts' program at a time, its answer waited for, `within` so long, and
  // taken as soon as it is read: the answer, or { unanswered } where none came in time, its request
  // taken back.
  let queue = Promise.resolve();
  const askOnce = async (request, within) => {
    const id = randomUUID();
    control.ask({ ...request, id });
    try {
      for (let waited = 0; ; waited += lookEvery) {
        const answer = control.answerTo(id);
        if (answer !== null) {
          const { id: _, ...rest } = answer;
          return rest;
        }
        if (waited >= within) return { unanswered: true };
        await sleep(lookEvery);
      }
    } finally {
      control.takeRequest(id);
      control.takeAnswer(id);
    }
  };
  const ask = (request, within = answeredWithin) => {
    const asked = queue.then(() => askOnce(request, within));
    queue = asked.catch(() => {});
    return asked;
  };
  // Whether the program's answer was trouble, which is then answered: 502 for what broke, 503 for
  // none.
  const troubled = (outgoing, answer) => {
    if (answer.failed) answerJson(outgoing, 502, {});
    else if (answer.unanswered) answerJson(outgoing, 503, { refused: 'unanswered' });
    else return false;
    return true;
  };
  // Every removed account, each { login, name, email, removed, seeded }, by login, as the program
  // lists them; or the program's trouble, { failed } or { unanswered }.
  const removedAccounts = async () => {
    const answer = await ask({ kind: 'removed' });
    if (answer.failed || answer.unanswered) return answer;
    if (!Array.isArray(answer.removed)) return { failed: true };
    const seeded = new Set(people().map((name) => name.toLowerCase()));
    return {
      removed: answer.removed
        .filter((one) => isPersonName(one?.login) && !reserved.has(one.login.toLowerCase()))
        .map(({ login, name, email }) => ({ login, name: typeof name === 'string' ? name : login, email: typeof email === 'string' ? email : '', removed: true, seeded: seeded.has(login.toLowerCase()) })),
    };
  };
  // The page's people, { people, mail, mailbox }, `mailbox` the address of the local mailbox's page
  // where Forgejo sends its mail there, else null, and with `removed` where the page shows them; or
  // the program's trouble, as removedAccounts() gives it.
  const shown = async (withRemoved = false) => {
    const mail = await sendsMail();
    const listing = { people: await listed(), mail, mailbox: mail && mailbox !== null && mailbox.receives(forgejoSmtp) ? mailbox.page : null };
    if (!withRemoved) return listing;
    const removed = await removedAccounts();
    return removed.removed ? { ...listing, removed: removed.removed } : removed;
  };
  // Answers the page's people as shown() gives them, with `more` beside them. After a change the
  // program made, `done`, the people are answered without the removed accounts where these could
  // not be listed, since the change itself is made.
  const answerShown = async (outgoing, status, withRemoved, { done = false, more = {} } = {}) => {
    let listing = await shown(withRemoved);
    if (done && listing.people === undefined) listing = await shown(false);
    if (troubled(outgoing, listing)) return undefined;
    return answerJson(outgoing, status, { ...listing, ...more });
  };

  const PROBLEMS = { taken: { login: 'taken' }, emailTaken: { email: 'taken' }, emailRefused: { email: 'refused' }, notAllowed: { login: 'notAllowed' } };

  const add = async (incoming, outgoing, withRemoved) => {
    const given = await jsonOf(incoming, outgoing, COLLEAGUE_LIMIT);
    if (given === undefined) return undefined;
    const checked = checkColleague(given);
    if (checked.problems) return answerJson(outgoing, 400, { problems: checked.problems });
    const { colleague } = checked;
    if (reserved.has(colleague.login.toLowerCase())) return answerJson(outgoing, 400, { problems: { login: 'taken' } });
    if (!await sendsMail()) return answerJson(outgoing, 409, { refused: 'noMail' });
    const answer = await ask({ kind: 'add', colleague });
    if (troubled(outgoing, answer)) return undefined;
    if (Object.hasOwn(PROBLEMS, answer.refused)) return answerJson(outgoing, 400, { problems: PROBLEMS[answer.refused] });
    if (answer.refused === 'removed' && isPersonName(answer.login)) return answerJson(outgoing, 409, { refused: 'removed', login: answer.login });
    if (answer.refused) return answerJson(outgoing, 409, { refused: answer.refused });
    if (answer.added !== true) return answerJson(outgoing, 502, {});
    return answerShown(outgoing, 201, withRemoved, { done: true, more: { added: { login: colleague.login, sent: answer.sent === true } } });
  };

  // The role a request's body gives, { role }, or undefined where it has been answered.
  const roleGiven = async (incoming, outgoing) => {
    const given = await jsonOf(incoming, outgoing, ROLE_LIMIT);
    if (given === undefined) return undefined;
    const role = typeof given?.role === 'string' ? given.role.trim() : '';
    if (role === '') return void answerJson(outgoing, 400, { problems: { role: 'missing' } });
    if (!Object.hasOwn(ROLES, role)) return void answerJson(outgoing, 400, { problems: { role: 'unknown' } });
    return role;
  };
  // Answers what the program made of a change to `login`, `done` naming what it says when done.
  const changed = (outgoing, answer, done, withRemoved) => {
    if (troubled(outgoing, answer)) return undefined;
    if (answer.refused === 'unknown') return answerJson(outgoing, 404, {});
    if (answer.refused) return answerJson(outgoing, 409, { refused: answer.refused });
    if (answer[done] !== true) return answerJson(outgoing, 502, {});
    return answerShown(outgoing, 200, withRemoved, { done: true });
  };
  // The listed person `login` is, or undefined.
  const personOf = async (login) => (isPersonName(login) ? (await listed()).find((one) => one.login.toLowerCase() === login.toLowerCase()) : undefined);

  const setRole = async (incoming, outgoing, login, withRemoved) => {
    const role = await roleGiven(incoming, outgoing);
    if (role === undefined) return undefined;
    const person = await personOf(login);
    if (person === undefined) return answerJson(outgoing, 404, {});
    return changed(outgoing, await ask({ kind: 'role', login: person.login, role }), 'changed', withRemoved);
  };

  const remove = async (incoming, outgoing, login, withRemoved) => {
    incoming.resume();
    const person = await personOf(login);
    if (person === undefined) return answerJson(outgoing, 404, {});
    return changed(outgoing, await ask({ kind: 'remove', login: person.login }), 'removed', withRemoved);
  };

  const restore = async (incoming, outgoing, login, withRemoved) => {
    const role = await roleGiven(incoming, outgoing);
    if (role === undefined) return undefined;
    if (!isPersonName(login) || reserved.has(login.toLowerCase())) return answerJson(outgoing, 404, {});
    return changed(outgoing, await ask({ kind: 'restore', login, role }), 'restored', withRemoved);
  };

  // A removed account deleted, once the name typed to confirm it, `confirmation`, is its username
  // exactly, case included, as the removed accounts are listed and as the accounts' program reads
  // it from Forgejo again, never as the address names it: learnt from the feed first who pushed
  // each of its saves, else nothing is deleted. A name typed that is not the listed username is
  // refused before the feed is read, so that a typing mistake says so whatever the feed does.
  const MISMATCH = { problems: { confirmation: 'mismatch' } };
  const erase = async (incoming, outgoing, login, withRemoved) => {
    const given = await jsonOf(incoming, outgoing, ROLE_LIMIT);
    if (given === undefined) return undefined;
    const { confirmation } = given ?? {};
    if (typeof confirmation !== 'string' || confirmation === '') return answerJson(outgoing, 400, MISMATCH);
    if (!isPersonName(login) || reserved.has(login.toLowerCase())) return answerJson(outgoing, 404, {});
    const removed = await removedAccounts();
    if (troubled(outgoing, removed)) return undefined;
    const account = removed.removed.find((one) => one.login.toLowerCase() === login.toLowerCase());
    if (account === undefined) return answerJson(outgoing, 404, {});
    if (confirmation !== account.login) return answerJson(outgoing, 400, MISMATCH);
    await learnPushes();
    const answer = await ask({ kind: 'delete', login, confirmation });
    if (answer.refused === 'mismatch') return answerJson(outgoing, 400, MISMATCH);
    return changed(outgoing, answer, 'deleted', withRemoved);
  };

  const sendLink = async (incoming, outgoing, login) => {
    incoming.resume();
    const person = await personOf(login);
    if (person === undefined) return answerJson(outgoing, 404, {});
    if (person.signedIn) return answerJson(outgoing, 409, { refused: 'signedIn' });
    if (!await sendsMail()) return answerJson(outgoing, 409, { refused: 'noMail' });
    const answer = await ask({ kind: 'link', login: person.login });
    if (troubled(outgoing, answer)) return undefined;
    if (answer.refused === 'unknown') return answerJson(outgoing, 404, {});
    if (answer.refused) return answerJson(outgoing, 409, { refused: answer.refused });
    return answer.sent === true ? answerJson(outgoing, 202, { sent: true }) : answerJson(outgoing, 502, {});
  };

  // A new link to each person listed who has not signed in yet, asked of the program in one request:
  // { sent, notSent }, the logins it went to, and each other { login, refused } by why it did not,
  // `failed` where it broke.
  const sendLinks = async (incoming, outgoing) => {
    incoming.resume();
    const waiting = (await listed()).filter((person) => !person.signedIn).map((person) => person.login);
    if (waiting.length === 0) return answerJson(outgoing, 409, { refused: 'allSignedIn' });
    if (!await sendsMail()) return answerJson(outgoing, 409, { refused: 'noMail' });
    const answer = await ask({ kind: 'links', logins: waiting }, answeredWithin + waiting.length * linkWithin);
    if (troubled(outgoing, answer)) return undefined;
    if (answer.refused) return answerJson(outgoing, 409, { refused: answer.refused });
    if (!Array.isArray(answer.links)) return answerJson(outgoing, 502, {});
    const sent = [];
    const notSent = [];
    for (const login of waiting) {
      const link = answer.links.find((one) => one?.login === login);
      if (link?.sent === true) sent.push(login);
      else notSent.push({ login, refused: typeof link?.refused === 'string' ? link.refused : 'failed' });
    }
    return answerJson(outgoing, 202, { sent, notSent });
  };

  // What may be asked of a person below the page's path, `/<login>/<action>`, each by POST alone,
  // and what answers it.
  const ACTIONS = { link: sendLink, role: setRole, remove, restore, delete: erase };

  return {
    owns: (pathname) => pathname === USERS_PATH || pathname.startsWith(`${USERS_PATH}/`),

    async answer(incoming, outgoing, pathname) {
      const below = pathname.slice(USERS_PATH.length);
      const [, login, action] = /^\/([^/]+)\/([a-z]+)$/.exec(below) ?? [];
      const everyone = below === '/links';
      if (below !== '' && !everyone && !Object.hasOwn(ACTIONS, action ?? '')) {
        incoming.resume();
        return answerJson(outgoing, 404, {});
      }
      const methods = below === '' ? ['GET', 'POST'] : ['POST'];
      if (!methods.includes(incoming.method)) return answerMethods(incoming, outgoing, methods);
      if (rolesToken === null) {
        incoming.resume();
        return answerJson(outgoing, 404, {});
      }
      if (!await asAdmin(incoming, outgoing, adminOf)) return undefined;
      // Whether the page shows the removed accounts, which each answer with the people then holds.
      const withRemoved = new URL(incoming.url ?? '/', 'http://service').searchParams.has('removed');
      try {
        if (everyone) return await sendLinks(incoming, outgoing);
        if (login !== undefined) {
          let decoded;
          try {
            decoded = decodeURIComponent(login);
          } catch {
            decoded = '';
          }
          return await ACTIONS[action](incoming, outgoing, decoded, withRemoved);
        }
        if (incoming.method === 'POST') return await add(incoming, outgoing, withRemoved);
        incoming.resume();
        return await answerShown(outgoing, 200, withRemoved);
      } catch (error) {
        warn(`The Users page could not be answered: ${error.message}`);
        if (!outgoing.headersSent) return answerJson(outgoing, 502, {});
        return undefined;
      }
    },
  };
}
