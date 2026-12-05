// What the container `sources` does with a run the service for editors hands it (ADR 0044): it
// finds the source in the site's code as it prepared it, its module as `componentChecks` is found
// (site-repository.js), and runs it in a process of its own (run.js). A run of a source the site's
// code does not declare, or whose module cannot be found, or of any source where the site's code
// could not be prepared, it answers with `threw`, saying why, which an Admin then reads.

import { siteFile } from '../site-repository.js';
import { RUN_FAILURES, runSource } from './run.js';

const threw = (message) => ({ failure: RUN_FAILURES.THREW, message });

// `folder`: the site's code, with its dependencies. `prepared`: what gives the site description of
// that code, as checked, once the code is there, and rejects where it could not be prepared.
// `privateHosts`, `timeLimit`: as runSource() takes them. Gives `runOne({ name, state, settings,
// now })`, as the hand-in's serve() takes it.
export function sourceRunner({ folder, prepared, privateHosts = [], timeLimit }) {
  prepared.catch(() => {});
  return async ({ name, state, settings, now }) => {
    let site;
    try {
      site = await prepared;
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
    return runSource({ module, state, settings, now, cwd: folder, privateHosts, ...(timeLimit ? { timeLimit } : {}) });
  };
}
