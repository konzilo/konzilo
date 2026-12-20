// Loaded first by every Node the gate's acceptance phase starts, by NODE_OPTIONS (ADR 0101): a
// test worker of `node --test` marks in the gate's report when its file starts and ends, so that
// the sampler samples at each file's edges (scripts/gate-sampler.js). Any other Node does nothing.

const file = process.argv[1] ?? '';
if (process.env.NODE_TEST_CONTEXT && process.env.KONZILO_GATE_RUN && /\.test\.[cm]?js$/.test(file)) {
  const { runAt } = await import('./gate-report.js');
  const run = runAt(process.env.KONZILO_GATE_RUN);
  const named = file.replace(/^.*\/(acceptance|tests|server)\//, '$1/');
  run.mark({ mark: 'file', step: 'start', file: named, pid: process.pid });
  process.on('exit', (code) => run.mark({ mark: 'file', step: 'end', file: named, pid: process.pid, code }));
}
