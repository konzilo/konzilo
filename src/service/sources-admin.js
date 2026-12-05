// What an Admin asks of the service in its role for editors about the data sources (ADR 0079): to
// confirm a source's run held back, since it would withdraw most of the source's posts or remove most
// of a dataset's rows, which writes it, and is the build's yes for exactly what it removes. To an
// Admin alone, an Editor told only that, and whoever may not write nothing.

import { answerJson, answerMethods, asAdmin } from './answers.js';

export const SOURCES_PAGE_PATH = '/_konzilo/sources';

// A source's held run, confirmed: `/_konzilo/sources/<name>/confirm`.
const CONFIRM = /^\/([a-z][a-z0-9]*(?:-[a-z0-9]+)*)\/confirm$/;

// The page's answers. `sources`: the data sources' duty, as sources.js gives it, or null. `site()`:
// the site description in use, as checked. `adminOf(credential)`: as answers.js's asAdmin() takes
// it. `personOf(credential)`: who asks, { login }, or null.
//
// Gives { owns(pathname), answer(incoming, outgoing, pathname) }.
export function sourcesPage({ sources, site, adminOf, personOf }) {
  return {
    owns: (pathname) => pathname.startsWith(`${SOURCES_PAGE_PATH}/`),

    async answer(incoming, outgoing, pathname) {
      const name = CONFIRM.exec(pathname.slice(SOURCES_PAGE_PATH.length))?.[1] ?? null;
      if (incoming.method !== 'POST') return answerMethods(incoming, outgoing, ['POST']);
      incoming.resume();
      if (!sources) return answerJson(outgoing, 404, {});
      if (!await asAdmin(incoming, outgoing, adminOf)) return undefined;
      if (name === null || !Object.hasOwn(site()?.sources ?? {}, name)) return answerJson(outgoing, 404, {});
      const by = (await personOf(incoming.headers.authorization))?.login ?? 'an Admin';
      const done = await sources.confirm(name, by);
      if (done.none) return answerJson(outgoing, 409, { held: false });
      if (done.failure) return answerJson(outgoing, 502, { failure: done.failure });
      return answerJson(outgoing, 200, { written: true });
    },
  };
}
