// Loaded first by every Node the gate's acceptance phase starts, by NODE_OPTIONS (ADR 0101): a
// test worker of `node --test` marks in the gate's report when its file starts and ends, so that
// the sampler samples at each file's edges (scripts/gate-sampler.js), and each browser it launches,
// by its engine, so that the gate record says which engines a file's run drove, through the
// playwright-core the file itself resolves. Any other Node does nothing.

import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const file = process.argv[1] ?? '';
if (process.env.NODE_TEST_CONTEXT && process.env.KONZILO_GATE_RUN && /\.test\.[cm]?js$/.test(file)) {
  const { runAt } = await import('./gate-report.js');
  const run = runAt(process.env.KONZILO_GATE_RUN);
  const named = file.replace(/^.*\/(acceptance|tests|server)\//, '$1/');
  run.mark({ mark: 'file', step: 'start', file: named, pid: process.pid });
  process.on('exit', (code) => run.mark({ mark: 'file', step: 'end', file: named, pid: process.pid, code }));
  // The playwright-core the file resolves, in the clone it runs in, which may not be the one beside
  // this marker, and this one's too, which a file may import by its path; each copy once. Its
  // module is one object by `import` and by `require`, so that a launch the file makes is marked.
  // A clone without one has no browser to mark.
  const require = createRequire(import.meta.url);
  const copies = new Set();
  for (const from of [pathToFileURL(resolve(file)), import.meta.url]) {
    try {
      copies.add(createRequire(from).resolve('playwright-core'));
    } catch {
      // No playwright-core from there.
    }
  }
  for (const copy of copies) {
    const playwright = require(copy);
    for (const engine of [playwright.chromium, playwright.firefox, playwright.webkit]) {
      const launch = engine.launch;
      engine.launch = function launchMarked(...args) {
        run.mark({ mark: 'browser', file: named, engine: engine.name() });
        return launch.apply(this, args);
      };
    }
  }
}
