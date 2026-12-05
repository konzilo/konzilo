// The *Sources* page in Sveltia (ADR 0079), in Swedish *Datakällor*: the site's data sources, for an
// Admin alone. It is put in the menu once the service, asked for the sources with what the browser
// signed in with, gives them, which it gives an Admin alone, so that an Editor has no way to the
// page; the service's refusal stays what keeps the sources from her. Until someone is signed in,
// or after one who is no Admin, the browser's sign-in is looked at again, and the service asked
// again once it holds another.

import { signedInCredential } from '../credential.js';
import { say } from '../interface-language.js';
import { readSources } from './client.js';
import { sourcesPage } from './view.js';

// How often the sign-in is looked at, and how long to wait where the service could not tell.
const LOOK_EVERY = 1000;
const ASK_AGAIN_AFTER = 30_000;

// `timeZone`: the site's. `credential()`: what the browser signed in with, or null. `ask`: how the
// service is asked, the browser's own fetch where none is given. `later(look, ms)`: how a look waits.
export function registerSources(CMS, { timeZone = null, credential = signedInCredential, ask = undefined, later = (look, ms) => setTimeout(look, ms) } = {}) {
  let askedAs = null;
  const look = async () => {
    const held = credential();
    let wait = LOOK_EVERY;
    if (held && held !== askedAs) {
      askedAs = held;
      const answer = await readSources({ credential: () => held, ask });
      if (answer?.sources) {
        CMS.registerCustomPage({ id: 'sources', label: say('sources.page'), icon: 'database', component: sourcesPage({ timeZone }) });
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
