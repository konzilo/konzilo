// What an Admin's *Users* page asks of the service in its role for editors (ADR 0008): who has a
// role on the site, read with the credential that reads the teams; a colleague added; and a new
// link sent to whoever has not signed in yet. Adding and sending are asked of the accounts' program,
// which alone holds a credential that may make an account and change a team, in the folder only the
// two of them share, one request at a time. To an Admin alone, an Editor told only that, and
// whoever may not write nothing.
//
// Listed are the members of the teams `admins`, `editors` and `reviewers`, each in the role the
// build counts, a Reviewer wherever they are in `reviewers`. The instance administrator, Kntnt's
// account, is listed to nobody, and a question about it is answered as about an account that does
// not exist; the machine accounts, which are in no team, are left out wherever they are. Where
// Forgejo cannot send mail, nobody is added and no link is sent, since a first password shown to an
// Admin would let them set up the person's second factor (ADR 0007).

import { randomUUID } from 'node:crypto';

import { checkColleague } from '../accounts/colleague.js';
import { hasSignedIn } from '../accounts/forgejo.js';
import { accountName, forgejoSendsMail, organisationTeams } from '../forgejo.js';
import { CORE_ACCOUNTS, isPersonName, ROLES } from '../people.js';
import { answerJson, answerMethods, asAdmin, jsonOf } from './answers.js';

export const USERS_PATH = '/_konzilo/users';

// The most a colleague to add takes, as JSON.
const COLLEAGUE_LIMIT = 4096;
// How long the accounts' program is waited for, which makes an account, puts it in a team and has
// Forgejo send a mail, and how often its answer is looked for.
const ANSWERED_WITHIN = 60_000;
const LOOK_EVERY = 250;
// The role each team gives, in the order the build counts them: a Reviewer first, whatever other
// team they are in (ADR 0008).
const COUNTED = ['reviewer', 'admin', 'editor'];

// The page's answers. `forgejo`: where to ask. `organisation`: the site's. `rolesToken`: the
// credential that reads the teams, or null, without which the page tells nothing. `control`: what
// the service shares with the accounts' program, as accounts/control.js gives it. `people()`: the
// names of the people the seed puts back in their role's team at every start, which `KONZILO_PEOPLE`
// lists. `adminOf(credential)`: as answers.js's asAdmin() takes it.
//
// Gives { owns(pathname), answer(incoming, outgoing, pathname) }.
export function usersPage({ forgejo, organisation, rolesToken, control, people = () => [], adminOf, get = fetch, warn = console.error, answeredWithin = ANSWERED_WITHIN, lookEvery = LOOK_EVERY, sleep = (ms) => new Promise((go) => setTimeout(go, ms)) }) {
  // The names no colleague may have, the accounts Konzilo makes and the site's organisation.
  const reserved = new Set([...CORE_ACCOUNTS, organisation].map((name) => name.toLowerCase()));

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
  const shown = async () => ({ people: await listed(), mail: await forgejoSendsMail({ forgejo, get }) });

  // One request to the accounts' program at a time, its answer waited for, and taken as soon as
  // it is read: the answer, or { unanswered } where none came in time, its request taken back.
  let queue = Promise.resolve();
  const askOnce = async (request) => {
    const id = randomUUID();
    control.ask({ ...request, id });
    try {
      for (let waited = 0; ; waited += lookEvery) {
        const answer = control.answerTo(id);
        if (answer !== null) {
          const { id: _, ...rest } = answer;
          return rest;
        }
        if (waited >= answeredWithin) return { unanswered: true };
        await sleep(lookEvery);
      }
    } finally {
      control.takeRequest(id);
      control.takeAnswer(id);
    }
  };
  const ask = (request) => {
    const asked = queue.then(() => askOnce(request));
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
  const PROBLEMS = { taken: { login: 'taken' }, emailTaken: { email: 'taken' }, notAllowed: { login: 'notAllowed' } };

  const add = async (incoming, outgoing) => {
    const given = await jsonOf(incoming, outgoing, COLLEAGUE_LIMIT);
    if (given === undefined) return undefined;
    const checked = checkColleague(given);
    if (checked.problems) return answerJson(outgoing, 400, { problems: checked.problems });
    const { colleague } = checked;
    if (reserved.has(colleague.login.toLowerCase())) return answerJson(outgoing, 400, { problems: { login: 'taken' } });
    if (!await forgejoSendsMail({ forgejo, get })) return answerJson(outgoing, 409, { refused: 'noMail' });
    const answer = await ask({ kind: 'add', colleague });
    if (troubled(outgoing, answer)) return undefined;
    if (Object.hasOwn(PROBLEMS, answer.refused)) return answerJson(outgoing, 400, { problems: PROBLEMS[answer.refused] });
    if (answer.refused) return answerJson(outgoing, 409, { refused: answer.refused });
    if (answer.added !== true) return answerJson(outgoing, 502, {});
    return answerJson(outgoing, 201, { ...await shown(), added: { login: colleague.login, sent: answer.sent === true } });
  };

  const sendLink = async (incoming, outgoing, login) => {
    incoming.resume();
    const person = isPersonName(login) ? (await listed()).find((one) => one.login.toLowerCase() === login.toLowerCase()) : undefined;
    if (person === undefined) return answerJson(outgoing, 404, {});
    if (person.signedIn) return answerJson(outgoing, 409, { refused: 'signedIn' });
    if (!await forgejoSendsMail({ forgejo, get })) return answerJson(outgoing, 409, { refused: 'noMail' });
    const answer = await ask({ kind: 'link', login: person.login });
    if (troubled(outgoing, answer)) return undefined;
    if (answer.refused === 'unknown') return answerJson(outgoing, 404, {});
    if (answer.refused) return answerJson(outgoing, 409, { refused: answer.refused });
    return answer.sent === true ? answerJson(outgoing, 202, { sent: true }) : answerJson(outgoing, 502, {});
  };

  return {
    owns: (pathname) => pathname === USERS_PATH || pathname.startsWith(`${USERS_PATH}/`),

    async answer(incoming, outgoing, pathname) {
      const below = pathname.slice(USERS_PATH.length);
      const [, login] = /^\/([^/]+)\/link$/.exec(below) ?? [];
      if (below !== '' && login === undefined) {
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
      try {
        if (login !== undefined) {
          let decoded;
          try {
            decoded = decodeURIComponent(login);
          } catch {
            decoded = '';
          }
          return await sendLink(incoming, outgoing, decoded);
        }
        if (incoming.method === 'POST') return await add(incoming, outgoing);
        incoming.resume();
        return answerJson(outgoing, 200, await shown());
      } catch (error) {
        warn(`The Users page could not be answered: ${error.message}`);
        if (!outgoing.headersSent) return answerJson(outgoing, 502, {});
        return undefined;
      }
    },
  };
}
