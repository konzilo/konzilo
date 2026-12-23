// The data sources of a trial build (ADR 0013, ADR 0044): the module of each that the site's
// description declares is loaded, by the new version's core and Node, and none is run, so that
// nothing outside is asked for anything. Each in a process of its own, with nothing of the
// trial's environment, as a run has it (src/sources/run.js).

import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import { siteFile } from '../site-repository.js';

const run = promisify(execFile);
const LOADER = fileURLToPath(new URL('./load-source.js', import.meta.url));
const LIMIT = 60_000;

// An entry of the verdict, { source, message }, for each data source of the site description
// `described` whose module cannot be loaded from the prepared code in `folder`, none where all can.
export async function unloadedSources(described, folder, { limit = LIMIT } = {}) {
  const unloaded = [];
  for (const [source, { module }] of Object.entries(described.sources ?? {})) {
    try {
      await run(process.execPath, [LOADER, siteFile(module, folder)], { cwd: folder, env: { PATH: process.env.PATH }, timeout: limit, killSignal: 'SIGKILL' });
    } catch (error) {
      const said = String(error.stderr ?? '').trim();
      unloaded.push({ source, message: error.killed ? `it had not loaded after ${limit / 1000} seconds` : said || error.message.split('\n')[0] });
    }
  }
  return unloaded;
}
