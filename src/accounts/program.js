// The life of the accounts' program (ADR 0008): it sleeps until the service for editors asks, in
// the folder the two of them alone share, for a colleague to be added or sent a new link, a role
// changed, a colleague removed, the removed accounts listed, or one given a role again or deleted,
// does it by its own credential, and answers there by the request's name. What it cannot read it
// refuses, and what breaks it answers as failed, saying why in its own log alone, so that the
// service is never left waiting.

import { checkColleague } from './colleague.js';
import { isPersonName, ROLES } from '../people.js';

// What the program says in its log of a request that broke, by its kind.
const DOING = {
  add: 'add a colleague',
  link: 'send a new link',
  role: 'change a role',
  remove: 'remove a colleague',
  removed: 'list the removed accounts',
  restore: 'give a removed account a role',
  delete: 'delete a removed account',
};

// `control`: as control.js gives it. `accounts`: as forgejo.js gives it, { add, sendLink, setRole,
// remove, removed, restore, delete }.
export async function accountsOnRequest({ control, accounts, every = 500, sleep = (ms) => new Promise((go) => setTimeout(go, ms)), going = () => true, warn = console.error }) {
  const made = async (request) => {
    if (request.kind === 'add') {
      const checked = checkColleague(request.colleague);
      return checked.colleague ? accounts.add(checked.colleague) : { refused: 'malformed' };
    }
    if (request.kind === 'removed') return accounts.removed();
    if (!isPersonName(request.login)) return { refused: 'malformed' };
    const role = Object.hasOwn(ROLES, request.role) ? request.role : null;
    if (request.kind === 'link') return accounts.sendLink(request.login);
    if (request.kind === 'remove') return accounts.remove(request.login);
    if (request.kind === 'delete') return accounts.delete(request.login, request.confirmation);
    if (request.kind === 'role' && role) return accounts.setRole(request.login, role);
    if (request.kind === 'restore' && role) return accounts.restore(request.login, role);
    return { refused: 'malformed' };
  };
  while (going()) {
    const request = control.request();
    if (request === null) {
      await sleep(every);
      continue;
    }
    const { id } = request;
    control.takeRequest(id);
    try {
      control.answer({ ...await made(request), id });
    } catch (error) {
      warn(`The accounts' program could not ${DOING[request.kind] ?? 'do what it was asked'}: ${error.stack ?? error.message}`);
      control.answer({ id, failed: true });
    }
  }
}
