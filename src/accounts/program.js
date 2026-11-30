// The life of the accounts' program (ADR 0008): it sleeps until the service for editors asks, in
// the folder the two of them alone share, for a colleague to be added or sent a new link, does it
// by its own credential, and answers there by the request's name. What it cannot read it refuses,
// and what breaks it answers as failed, saying why in its own log alone, so that the service is
// never left waiting.

import { checkColleague } from './colleague.js';
import { isPersonName } from '../people.js';

// `control`: as control.js gives it. `accounts`: as forgejo.js gives it, { add, sendLink }.
export async function accountsOnRequest({ control, accounts, every = 500, sleep = (ms) => new Promise((go) => setTimeout(go, ms)), going = () => true, warn = console.error }) {
  const made = async (request) => {
    if (request.kind === 'add') {
      const checked = checkColleague(request.colleague);
      return checked.colleague ? accounts.add(checked.colleague) : { refused: 'malformed' };
    }
    if (request.kind === 'link' && isPersonName(request.login)) return accounts.sendLink(request.login);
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
      warn(`The accounts' program could not ${request.kind === 'add' ? 'add a colleague' : 'send a new link'}: ${error.stack ?? error.message}`);
      control.answer({ id, failed: true });
    }
  }
}
