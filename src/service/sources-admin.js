// What an Admin's *Sources* page asks of the service in its role for editors about the data sources
// (ADR 0079): each source the site declares, with its runs, its settings and its run held back; to
// set its settings, a secret one never shown back, and turn it off and on; to run it at once, outside
// its interval, so that a key just set is tried; and to confirm its run held back, since it would
// take most of the source's posts off the site or remove most of a dataset's rows, which writes it,
// and is the build's yes for exactly what it removes. To an Admin alone, an Editor told only that,
// and whoever may not write nothing.

import { SOURCE_FAILURES } from '../sources/failures.js';
import { answerJson, answerMethods, asAdmin, jsonOf } from './answers.js';
import { sourceRecords } from './source-records.js';
import { checkSourceSettings } from './source-settings.js';
import { sourcesShown } from './sources-shown.js';

export const SOURCES_PAGE_PATH = '/_konzilo/sources';

// A source's settings, `/_konzilo/sources/<name>`; its run at once, `…/<name>/run`; and its held
// run confirmed, `…/<name>/confirm`.
const BELOW = /^\/([a-z][a-z0-9]*(?:-[a-z0-9]+)*)(?:\/(run|confirm))?$/;

// The most a source's settings take, as JSON, and a confirmation's request.
const SETTINGS_LIMIT = 64 * 1024;
const CONFIRM_LIMIT = 1024;

// The failures of a confirmed run whose answer fits the site description, and which was not written.
const NOT_WRITTEN = new Set([SOURCE_FAILURES.NOT_SAVED, SOURCE_FAILURES.DATASET_TOO_LARGE]);

// The page's answers. `store`: as store.js opens it, or null. `sources`: the data sources' duty, as
// sources.js gives it, or null. `site()`: the site description in use, as checked. `record()`: the
// last build's record, as record.js reads it, which says what it refused. `adminOf(credential)`:
// as answers.js's asAdmin() takes it. `personOf(credential)`: who asks, { login }, or null.
// `now()`: the moment. `since`: when the service started, from which a source that has never
// succeeded is counted stale.
//
// A confirmation is `POST /_konzilo/sources/<name>/confirm` with `{ "at": "<moment>" }`, the held
// run's `at` as the source's record gives it (source-records.js), so that what is written is the run
// the Admin was shown, never a later one held in its place. It is answered once the run is written,
// 200 `{ written: true }`, or refused: 409 `{ held: false }` where no run is held, 409 `{ held }`,
// the `at` of the run held now, where it is another, 409 `{ failure }` where the held answer no
// longer fits the site description, `invalid` or `too-large` with its reasons, 423 `{ purging: true }`
// while an Admin's purge waits or runs, and 502 `{ failure }`, `not-saved` or `dataset-too-large`,
// where it could not be written. A request without `at` as text is answered 400. A run at once,
// `POST …/<name>/run`, is answered once it is over, 200 with how it went, `ran`, `succeeded`,
// `held` or `failed`, with the `failure` kept where it failed, beside the sources as they then
// stand; or refused: 409 `{ off: true }` for a source turned off, and 409 `{ paused: true }` while
// an Admin's purge waits or runs, or where one came in the middle of the run, which is then kept as
// no run at all; or 502 `{ broke: true }` where the run broke off without an outcome, which the
// service's log says why.
// A save that turns a source off, `PUT …/<name>` with `off` true, is answered once no run of the
// source is being written, with the sources as they then stand: a run under way is kept as no run
// at all from then on, so that nothing is written or kept of a source after its Admin is told it
// is off.
//
// Gives { owns(pathname), answer(incoming, outgoing, pathname) }.
export function sourcesPage({ store, sources, site, record = () => null, adminOf, personOf, now = () => new Date(), since = now() }) {
  const records = store ? sourceRecords(store) : null;
  const shown = () => sourcesShown({ records, site: site(), record: record(), now: now(), since });
  return {
    owns: (pathname) => pathname === SOURCES_PAGE_PATH || pathname.startsWith(`${SOURCES_PAGE_PATH}/`),

    async answer(incoming, outgoing, pathname) {
      const below = pathname.slice(SOURCES_PAGE_PATH.length);
      const [, name = null, action = null] = BELOW.exec(below) ?? [];
      const methods = below === '' ? ['GET'] : action === null ? ['PUT'] : ['POST'];
      if (!methods.includes(incoming.method)) return answerMethods(incoming, outgoing, methods);
      if (!sources || !site() || (action !== 'confirm' && !records)) {
        incoming.resume();
        return answerJson(outgoing, 404, {});
      }
      if (!await asAdmin(incoming, outgoing, adminOf)) return undefined;
      if (below === '') return answerJson(outgoing, 200, shown());
      if (name === null || !Object.hasOwn(site().sources, name)) {
        incoming.resume();
        return answerJson(outgoing, 404, {});
      }

      if (action === 'run') {
        incoming.resume();
        const done = await sources.runNow(name);
        if (done.none) return answerJson(outgoing, 404, {});
        if (done.off || done.paused) return answerJson(outgoing, 409, done.off ? { off: true } : { paused: true });
        if (done.broke) return answerJson(outgoing, 502, { broke: true });
        return answerJson(outgoing, 200, { ran: done.ran, ...(done.failure ? { failure: done.failure } : {}), ...shown() });
      }

      if (action === 'confirm') {
        const given = await jsonOf(incoming, outgoing, CONFIRM_LIMIT);
        if (given === undefined) return undefined;
        if (typeof given?.at !== 'string') return answerJson(outgoing, 400, {});
        const by = (await personOf(incoming.headers.authorization))?.login ?? 'an Admin';
        const done = await sources.confirm(name, by, given.at);
        if (done.none) return answerJson(outgoing, 409, { held: false });
        if (done.held) return answerJson(outgoing, 409, { held: done.held });
        if (done.off) return answerJson(outgoing, 409, { off: true });
        if (done.paused) return answerJson(outgoing, 423, { purging: true });
        if (done.failure) return answerJson(outgoing, NOT_WRITTEN.has(done.failure.kind) ? 502 : 409, { failure: done.failure });
        return answerJson(outgoing, 200, { written: true });
      }

      const given = await jsonOf(incoming, outgoing, SETTINGS_LIMIT);
      if (given === undefined) return undefined;
      const kept = records.of(name);
      const checked = checkSourceSettings(given, { declared: site().sources[name], kept: kept.settings, off: kept.off });
      if (checked.problems) return answerJson(outgoing, 400, { problems: checked.problems });
      records.setSettings(name, checked.settings);
      records.setOff(name, checked.off);
      // Told as off only once nothing more of the source's run is written or kept.
      if (checked.off) await sources.settled(name);
      return answerJson(outgoing, 200, shown());
    },
  };
}
