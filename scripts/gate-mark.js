// Loaded first by every Node the gate's acceptance phase starts, by NODE_OPTIONS (ADR 0101): a
// test worker of `node --test` marks in the gate's report when its file starts and ends, so that
// the sampler samples at each file's edges (scripts/gate-sampler.js), and each browser it launches,
// by its engine, so that the gate record says which engines a file's run drove. Any other Node does
// nothing.

const file = process.argv[1] ?? '';
if (process.env.NODE_TEST_CONTEXT && process.env.KONZILO_GATE_RUN && /\.test\.[cm]?js$/.test(file)) {
  const { runAt } = await import('./gate-report.js');
  const run = runAt(process.env.KONZILO_GATE_RUN);
  const named = file.replace(/^.*\/(acceptance|tests|server)\//, '$1/');
  run.mark({ mark: 'file', step: 'start', file: named, pid: process.pid });
  process.on('exit', (code) => run.mark({ mark: 'file', step: 'end', file: named, pid: process.pid, code }));
  // The core's playwright-core, whichever way the file reaches its engines; a clone without it
  // has no browser to mark.
  try {
    const playwright = await import('playwright-core');
    for (const engine of [playwright.chromium, playwright.firefox, playwright.webkit]) {
      const launch = engine.launch;
      engine.launch = function launchMarked(...args) {
        run.mark({ mark: 'browser', file: named, engine: engine.name() });
        return launch.apply(this, args);
      };
    }
  } catch {
    // No playwright-core: nothing launches a browser.
  }
}
