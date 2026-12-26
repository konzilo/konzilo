// A page of the editor's that is an Admin's alone, put in the menu once the service, asked what the
// page shows with what the browser signed in with, tells it, which it tells an Admin alone. So an
// Editor has no way to the page; the service's refusal stays what keeps what it holds from them. Until
// someone is signed in, or after one who is no Admin, the browser's sign-in is looked at again, and the
// service asked again once it holds another.

import { signedInCredential } from './credential.js';

// How often the sign-in is looked at, and how long to wait where the service could not tell.
const LOOK_EVERY = 1000;
const ASK_AGAIN_AFTER = 30_000;

// `read({ credential })`: what the service answers, as askAsAdmin() gives it. `shows(answer)`: whether
// it is what the page shows. `register()`: puts the page in the menu. `credential()`: what the browser
// signed in with, or null. `later(look, ms)`: how a look waits.
export function onceAdmin({ read, shows, register, credential = signedInCredential, later = (look, ms) => setTimeout(look, ms) }) {
  let askedAs = null;
  const look = async () => {
    const held = credential();
    let wait = LOOK_EVERY;
    if (held && held !== askedAs) {
      askedAs = held;
      const answer = await read({ credential: () => held });
      if (shows(answer)) {
        register();
        return;
      }
      if (!answer?.adminOnly) {
        askedAs = null;
        wait = ASK_AGAIN_AFTER;
      }
    }
    later(look, wait);
  };
  look();
}
