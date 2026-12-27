// The editor's pages that an Admin alone has in the menu (ADR 0079, ADR 0100). They are put there once
// the service, asked with what the browser signed in with, says that it is an Admin's, so that an
// Editor has no way to them; the service's refusal stays what keeps what the pages hold from anyone
// else. The question is answered to everyone alike, so that no browser logs a request refused at each
// load. Until someone is signed in, or after one who is no Admin, the browser's sign-in is looked at
// again, and the service asked again once it holds another.

import { signedInCredential } from './credential.js';
import { askSignedIn, fetching } from './service.js';

const IS_ADMIN_PATH = '/_konzilo/is-admin';
// How often the sign-in is looked at, and how long to wait where the service could not tell.
const LOOK_EVERY = 1000;
const ASK_AGAIN_AFTER = 30_000;

// Whether the credential `held` is an Admin's, or null where the service cannot tell.
async function isAdmin(held, ask) {
  try {
    const answer = await askSignedIn(IS_ADMIN_PATH, { method: 'GET' }, { credential: () => held, ask });
    const { admin } = answer.ok ? await answer.json() : {};
    return typeof admin === 'boolean' ? admin : null;
  } catch {
    return null;
  }
}

// Calls `register()`, once, as soon as the one signed in is an Admin. `credential()`: what the browser
// signed in with, or null. `ask`: how the service is asked, the browser's own fetch where none is
// given. `later(look, ms)`: how a look waits.
export function onceAdmin(register, { credential = signedInCredential, ask = fetching(), later = (look, ms) => setTimeout(look, ms) } = {}) {
  let askedAs = null;
  const look = async () => {
    const held = credential();
    let wait = LOOK_EVERY;
    if (held && held !== askedAs) {
      askedAs = held;
      const admin = await isAdmin(held, ask);
      if (admin) {
        register();
        return;
      }
      if (admin === null) {
        askedAs = null;
        wait = ASK_AGAIN_AFTER;
      }
    }
    later(look, wait);
  };
  look();
}
