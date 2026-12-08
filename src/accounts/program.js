// The life of the accounts' program (ADR 0008): it sleeps until the service for editors asks, in
// the folder the two of them alone share, for a colleague to be added or sent a new link, a new
// link sent to each of several who have not signed in yet, a role changed, a colleague removed, the
// removed accounts listed, or one given a role again or deleted, does it by its own credential, and
// answers there by the request's name. What it cannot read it refuses, and what breaks it answers
// as failed, saying why in its own log alone, so that the service is never left waiting.

import { checkColleague } from './colleague.js';
import { isPersonName, ROLES } from '../people.js';

// What the program answers a request it cannot read.
const MALFORMED = { refused: 'malformed' };
// What a request that names a person does, `made(accounts, request)`, only where its login is a
// person's name, and where it gives a role, only where that is one of the roles.
const byLogin = (made) => (accounts, request) => (isPersonName(request.login) ? made(accounts, request) : MALFORMED);
const withRole = (made) => byLogin((accounts, request) => (Object.hasOwn(ROLES, request.role) ? made(accounts, request) : MALFORMED));

// A new link sent to each of `logins` in turn, { links }, each { login, ... } with what came of it,
// and `failed` for one that broke, which is said in the program's log by `warn` alone, so that the
// others are still sent and told of; or a refusal of a list it cannot read, an empty one among
// them.
const eachLink = async (accounts, { logins }, warn) => {
  if (!Array.isArray(logins) || logins.length === 0 || !logins.every(isPersonName)) return MALFORMED;
  const links = [];
  for (const login of logins) {
    try {
      links.push({ ...await accounts.sendLink(login), login });
    } catch (error) {
      warn(`The accounts' program could not send a new link to ${login}: ${error.stack ?? error.message}`);
      links.push({ login, failed: true });
    }
  }
  return { links };
};

// Each kind of request: what the program says in its log of one that broke, and what it does by
// `accounts`, which gives what came of it, and `warn`.
const KINDS = {
  add: {
    doing: 'add a colleague',
    made: (accounts, request) => {
      const checked = checkColleague(request.colleague);
      return checked.colleague ? accounts.add(checked.colleague) : MALFORMED;
    },
  },
  link: { doing: 'send a new link', made: byLogin((accounts, { login }) => accounts.sendLink(login)) },
  links: { doing: 'send new links', made: eachLink },
  role: { doing: 'change a role', made: withRole((accounts, { login, role }) => accounts.setRole(login, role)) },
  remove: { doing: 'remove a colleague', made: byLogin((accounts, { login }) => accounts.remove(login)) },
  removed: { doing: 'list the removed accounts', made: (accounts) => accounts.removed() },
  restore: { doing: 'give a removed account a role', made: withRole((accounts, { login, role }) => accounts.restore(login, role)) },
  delete: { doing: 'delete a removed account', made: byLogin((accounts, { login, confirmation }) => accounts.delete(login, confirmation)) },
};

// `control`: as control.js gives it. `accounts`: as forgejo.js gives it, { add, sendLink, setRole,
// remove, removed, restore, delete }.
export async function accountsOnRequest({ control, accounts, every = 500, sleep = (ms) => new Promise((go) => setTimeout(go, ms)), going = () => true, warn = console.error }) {
  while (going()) {
    const request = control.request();
    if (request === null) {
      await sleep(every);
      continue;
    }
    const { id } = request;
    control.takeRequest(id);
    const kind = Object.hasOwn(KINDS, request.kind) ? KINDS[request.kind] : null;
    try {
      control.answer({ ...(kind ? await kind.made(accounts, request, warn) : MALFORMED), id });
    } catch (error) {
      warn(`The accounts' program could not ${kind?.doing ?? 'do what it was asked'}: ${error.stack ?? error.message}`);
      control.answer({ id, failed: true });
    }
  }
}
