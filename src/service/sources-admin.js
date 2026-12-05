// What an Admin asks of the service in its role for editors about the data sources (ADR 0079): to
// confirm a source's run held back, since it would withdraw most of the source's posts or remove most
// of a dataset's rows, which writes it, and is the build's yes for exactly what it removes. To an
// Admin alone, an Editor told only that, and whoever may not write nothing.

import { answerJson, answerMethods, asAdmin, jsonOf } from './answers.js';
import { SOURCE_FAILURES } from './source-records.js';

export const SOURCES_PAGE_PATH = '/_konzilo/sources';

// A source's held run, confirmed: `/_konzilo/sources/<name>/confirm`.
const CONFIRM = /^\/([a-z][a-z0-9]*(?:-[a-z0-9]+)*)\/confirm$/;

// The most a confirmation's request takes, as JSON.
const CONFIRM_LIMIT = 1024;

// The page's answers. `sources`: the data sources' duty, as sources.js gives it, or null. `site()`:
// the site description in use, as checked. `adminOf(credential)`: as answers.js's asAdmin() takes
// it. `personOf(credential)`: who asks, { login }, or null.
//
// A confirmation is `POST /_konzilo/sources/<name>/confirm` with `{ "at": "<moment>" }`, the held
// run's `at` as the source's record gives it (source-records.js), so that what is written is the run
// the Admin was shown, never a later one held in its place. It is answered once the run is written,
// 200 `{ written: true }`, or refused: 409 `{ held: false }` where no run is held, 409 `{ held }`,
// the `at` of the run held now, where it is another, 409 `{ failure }` where the held answer no
// longer fits the site description, `invalid` or `too-large` with its reasons, 423 `{ purging: true }`
// while an Admin's purge waits or runs, and 502 `{ failure }`, `not-saved`, where it could not be
// written. A request without `at` as text is answered 400.
//
// Gives { owns(pathname), answer(incoming, outgoing, pathname) }.
export function sourcesPage({ sources, site, adminOf, personOf }) {
  return {
    owns: (pathname) => pathname === SOURCES_PAGE_PATH || pathname.startsWith(`${SOURCES_PAGE_PATH}/`),

    async answer(incoming, outgoing, pathname) {
      const name = CONFIRM.exec(pathname.slice(SOURCES_PAGE_PATH.length))?.[1] ?? null;
      if (incoming.method !== 'POST') return answerMethods(incoming, outgoing, ['POST']);
      if (!sources) {
        incoming.resume();
        return answerJson(outgoing, 404, {});
      }
      if (!await asAdmin(incoming, outgoing, adminOf)) return undefined;
      if (name === null || !Object.hasOwn(site()?.sources ?? {}, name)) {
        incoming.resume();
        return answerJson(outgoing, 404, {});
      }
      const given = await jsonOf(incoming, outgoing, CONFIRM_LIMIT);
      if (given === undefined) return undefined;
      if (typeof given?.at !== 'string') return answerJson(outgoing, 400, {});
      const by = (await personOf(incoming.headers.authorization))?.login ?? 'an Admin';
      const done = await sources.confirm(name, by, given.at);
      if (done.none) return answerJson(outgoing, 409, { held: false });
      if (done.held) return answerJson(outgoing, 409, { held: done.held });
      if (done.paused) return answerJson(outgoing, 423, { purging: true });
      if (done.failure) return answerJson(outgoing, done.failure.kind === SOURCE_FAILURES.NOT_SAVED ? 502 : 409, { failure: done.failure });
      return answerJson(outgoing, 200, { written: true });
    },
  };
}
