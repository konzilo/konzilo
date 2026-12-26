// How the builder ends as a signal stops it, as `docker compose stop` and `down` do: at once, since
// its next start builds anew, the mark that it builds taken away first, so that nothing waits for a
// build that is no more. One that is killed leaves the mark, which is then known by its lock
// (record.js). What the build had started ends with its container.

// `control`: as record.js gives it.
export function endOnSignal(control, { signals = ['SIGTERM', 'SIGINT'] } = {}) {
  for (const signal of signals) {
    process.on(signal, () => {
      control.building(false);
      process.exit(0);
    });
  }
}
