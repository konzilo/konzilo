// How long this process has worked, for a test that holds some work to a time: what the processor spent on it, which
// what else the machine does meanwhile leaves much as it is, where the clock on the wall counts every wait for a turn.

/** Begins to count: gives a function of the milliseconds worked since. */
export function working() {
  const from = process.cpuUsage();
  return () => {
    const { user, system } = process.cpuUsage(from);
    return Math.round((user + system) / 1000);
  };
}
