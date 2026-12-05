// What an Admin's *Sources* page asks of the service in its role for editors about the data sources
// (ADR 0079): each source the site declares, with its runs, its settings and its run held back; to
// set its settings, a secret one never shown back, and turn it off and on; to run it at once,
// outside its interval, so that a key just set is tried; and to confirm its run held back, since it
// would withdraw most of the source's posts or remove most of a dataset's rows, which writes it, and
// is the build's yes for exactly what it removes. To an Admin alone, an Editor told only that, and
// whoever may not write nothing.

import { answerJson, answerMethods, asAdmin, jsonOf } from './answers.js';
import { sourceRecords } from './source-records.js';
import { checkSourceSettings, sourcesShown } from './source-settings.js';

export const SOURCES_PAGE_PATH = '/_konzilo/sources';

// A source's settings, `/_konzilo/sources/<name>`; its run at once, `…/<name>/run`; and its held
// run confirmed, `…/<name>/confirm`.
const BELOW = /^\/([a-z][a-z0-9]*(?:-[a-z0-9]+)*)(?:\/(run|confirm))?$/;

// The most a source's settings take, as JSON, and a confirmation.
const SETTINGS_LIMIT = 64 * 1024;

// The page's answers. `store`: as store.js opens it, or null. `sources`: the data sources' duty, as
// sources.js gives it, or null. `site()`: the site description in use, as checked. `record()`: the
// last build's record, as record.js reads it, which says what it refused. `adminOf(credential)`:
// as answers.js's asAdmin() takes it. `personOf(credential)`: who asks, { login }, or null.
// `now()`: the moment. `since`: when the service started, from which a source that has never
// succeeded is counted stale.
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
        return answerJson(outgoing, 200, shown());
      }

      if (action === 'confirm') {
        // The held run the Admin was shown, by its moment, which a later held run replaces.
        const given = (incoming.headers['content-type'] ?? '') === '' ? {} : await jsonOf(incoming, outgoing, SETTINGS_LIMIT);
        if (given === undefined) return undefined;
        const by = (await personOf(incoming.headers.authorization))?.login ?? 'an Admin';
        const done = await sources.confirm(name, by, given?.at ?? null);
        if (done.none) return answerJson(outgoing, 409, { held: false });
        if (done.failure) return answerJson(outgoing, 502, { failure: done.failure });
        return answerJson(outgoing, 200, { written: true });
      }

      const given = await jsonOf(incoming, outgoing, SETTINGS_LIMIT);
      if (given === undefined) return undefined;
      const kept = records.of(name);
      const checked = checkSourceSettings(given, { declared: site().sources[name], kept: kept.settings, off: kept.off });
      if (checked.problems) return answerJson(outgoing, 400, { problems: checked.problems });
      records.setSettings(name, checked.settings);
      records.setOff(name, checked.off);
      return answerJson(outgoing, 200, shown());
    },
  };
}
