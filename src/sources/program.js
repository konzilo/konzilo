// What the container `sources` does with a run the service for editors hands it (ADR 0044): it
// finds the source in the site's code as it prepared it, its module as a site description names one
// (site-repository.js), and runs it in a process of its own (run.js). A run of a source the site's
// code does not declare, or whose module cannot be found, or of any source where the site's code
// could not be prepared, it answers with `threw`, saying why, which an Admin then reads.
//
// It keeps the site's code as the site's folder now declares it (keptSiteCode()): it prepares
// nothing while the folder's site description declares no source, and prepares the code once one
// does, and again whenever that description changes, so that a source declared later runs without
// a restart.

import { siteFile } from '../site-repository.js';
import { RUN_FAILURES, runSource } from './run.js';

const threw = (message) => ({ failure: RUN_FAILURES.THREW, message });

// `described()`: the site's folder's site description as it now is, { text, declares }, its text
// and whether it declares a source, or null where it cannot be read. `prepare()`: prepares the copy
// of the site's code and gives its site description, as checked, rejecting where it could not be
// prepared. `preparing(promise)`: what is told of each preparation as it is asked for. Gives
// `prepared({ again })`: null while the folder declares no source, or else what prepare() gave,
// prepared again where the description has changed since, or, unless `again` is false, as where
// it is only looked at between runs, where the last preparation failed.
export function keptSiteCode({ described, prepare, preparing = () => {} }) {
  let from = null;
  let made = null;
  let failed = false;
  return ({ again = true } = {}) => {
    const now = described();
    if (now === null || !now.declares) return null;
    if (made === null || (failed && again) || now.text !== from) {
      from = now.text;
      failed = false;
      // One preparation at a time, in the one copy: a new one waits for the last to end.
      const making = made === null ? prepare() : made.then(prepare, prepare);
      made = making;
      making.catch(() => {
        if (made === making) failed = true;
      });
      preparing(making);
    }
    return made;
  };
}

// `folder`: the site's code, with its dependencies. `prepared()`: the site description of that
// code, as checked, once the code is there, which rejects where it could not be prepared, or null
// where the site declares no source, as keptSiteCode() gives it. `privateHosts`, `proxies`,
// `timeLimit`, `afterRun`: as runSource() takes them. Gives `runOne({ name, state, settings,
// now })`, as the hand-in's serve() takes it.
export function sourceRunner({ folder, prepared, privateHosts = [], proxies = {}, timeLimit, afterRun }) {
  return async ({ name, state, settings, now }) => {
    const preparing = prepared();
    if (preparing === null) return threw(`the site's code declares no data source ${name}`);
    let site;
    try {
      site = await preparing;
    } catch (error) {
      return threw(`the site's code could not be prepared: ${error.message}`);
    }
    const source = Object.hasOwn(site.sources, name) ? site.sources[name] : null;
    if (source === null) return threw(`the site's code declares no data source ${name}`);
    let module;
    try {
      module = siteFile(source.module, folder);
    } catch (error) {
      return threw(error.message);
    }
    return runSource({ module, state, settings, now, cwd: folder, privateHosts, proxies, ...(timeLimit ? { timeLimit } : {}), ...(afterRun ? { afterRun } : {}) });
  };
}
