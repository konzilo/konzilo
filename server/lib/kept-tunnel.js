// A forward over SSH that stands until it is closed. SSH ends one whose connection is cut, as where
// this machine goes from a cable to Wi-Fi, and what the test then asks through it would be refused,
// a red that says nothing of Konzilo.

const wait = (ms) => new Promise((go) => setTimeout(go, ms));

// `start()` starts the forward's program and gives its child process. `clear()`, asked before each
// later start, takes away what the cut one left. `log` is told of each cut. Gives { ended(), keep(),
// close() }: whether the program has ended, that it is to be started again from now on where it
// ends, `every` ms later, and its end.
export function keptTunnel(start, { every = 2000, clear = async () => {}, log = () => {} } = {}) {
  let child;
  let kept = false;
  let closed = false;
  const ended = () => child.exitCode !== null || child.signalCode !== null;
  const again = async () => {
    if (!kept || closed) return;
    log('was cut, and is opened again');
    await wait(every);
    await clear().catch(() => {});
    if (!closed) begin();
  };
  const begin = () => {
    child = start();
    child.once('exit', again);
  };
  begin();
  return {
    ended,
    keep() {
      kept = true;
      if (ended()) again();
    },
    close() {
      closed = true;
      child.kill();
    },
  };
}
