// What an Admin's *Redirects* page asks of the service in its role for editors (ADR 0036): every
// post and term a rule may lead to, by title, with each post's other addresses as its source holds
// them, and the automatic old addresses of each post and term's page as the last build wrote them,
// beside the site's own rules, which the page reads from the source's `redirects.json` with what
// the Admin signed in with, and saves there. An Admin's alone, an Editor told only that, and
// whoever may not write nothing.

import { answerJson, answerMethods, asAdmin } from './answers.js';

export const REDIRECTS_PAGE_PATH = '/_konzilo/redirects';

// The page's answers. `titles`: the list of titles, as titles.js gives it. `site()`: the site
// description in use, as checked, or null. `adminOf(credential)`: as answers.js's asAdmin() takes
// it. `warn`: the service's log.
//
// Gives { owns(pathname), answer(incoming, outgoing, pathname) }.
export function redirectsPage({ titles, site, adminOf, warn = console.error }) {
  return {
    owns: (pathname) => pathname === REDIRECTS_PAGE_PATH,

    async answer(incoming, outgoing) {
      if (incoming.method !== 'GET') return answerMethods(incoming, outgoing, ['GET']);
      if (!await asAdmin(incoming, outgoing, adminOf)) return undefined;
      incoming.resume();
      if (site() === null) return answerJson(outgoing, 404, {});
      try {
        return answerJson(outgoing, 200, await titles.addresses());
      } catch (error) {
        warn(`What the Redirects page lists could not be read: ${error.message}`);
        return answerJson(outgoing, 502, {});
      }
    },
  };
}
