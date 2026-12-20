// A site's start that finds one of its host ports taken (ADR 0104). A test's site takes ports free
// just now, and something else on the machine may take one of them before Docker binds it, such as
// a connection out, which takes its own port from the same range. Such a start chooses that host
// another port and starts once more, saying so; one more choice and no more, so that a port
// that stays taken, or any other failure, still fails the start.

import { execFileSync } from 'node:child_process';
import { createServer } from 'node:net';

// The errors of a machine that has no [::1] to listen on.
const NO_LOOPBACK = new Set(['EADDRNOTAVAIL', 'EAFNOSUPPORT']);

// A port free just now on both loopbacks, 127.0.0.1 and [::1], which every host of a site binds
// (compose/compose.yaml): one the system gives on the first, held while the second is asked for
// it, by `listen(host, port)`, which gives { port, close() } or throws its error; on a machine with
// no [::1], the first's. A port taken on the second is let go and another asked for, `tries` times.
export async function choosePort(listen, { tries = 20 } = {}) {
  for (let at = 0; at < tries; at += 1) {
    const first = await listen('127.0.0.1', 0);
    try {
      const second = await listen('::1', first.port);
      await second.close();
      return first.port;
    } catch (error) {
      if (NO_LOOPBACK.has(error.code)) return first.port;
      if (error.code !== 'EADDRINUSE') throw error;
    } finally {
      await first.close();
    }
  }
  throw new Error(`no port free on both loopbacks in ${tries} tries`);
}

// A listener on `host` at `port`, 0 for one the system chooses.
const listenOn = (host, port) => new Promise((resolve, reject) => {
  const server = createServer();
  server.once('error', reject);
  server.listen(port, host, () => resolve({ port: server.address().port, close: () => new Promise((closed) => server.close(closed)) }));
});

// A port free just now on both loopbacks.
export const freePort = () => choosePort(listenOn);

// The same, chosen by a Node of its own, so that a start, which runs Compose and waits for it, can
// choose one without waiting for a promise.
const CHOOSE = `const { freePort } = await import(${JSON.stringify(import.meta.url)}); process.stdout.write(String(await freePort()));`;
export const freePortNow = () => Number(execFileSync(process.execPath, ['--input-type=module', '-e', CHOOSE], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }));

// The host port Docker said it could not bind, in what a failed start said, `said`, or null where
// the start failed for any other reason. Docker words it in three ways, by its version and by what
// holds the port: its own bind, its allocator, and its proxy.
const TAKEN = [
  /failed to bind host port (?:for )?(?:\[[^\]]*\]|[0-9.]+):([0-9]+)\b[^\n]*address already in use/,
  /Bind for (?:\[[^\]]*\]|[0-9.]+):([0-9]+) failed: port is already allocated/,
  /listen tcp[46]? (?:\[[^\]]*\]|[0-9.]+):([0-9]+): bind: address already in use/,
];
export function takenPortIn(said) {
  for (const pattern of TAKEN) {
    const found = pattern.exec(String(said ?? ''));
    if (found) return Number(found[1]);
  }
  return null;
}

// Starts a site by `start()`. Where that fails on a host port of the site's, `ports`, each host's
// by its name, as `site`, `admin` or `git`, the host is given another by `choose(which)`, which
// gives the port it chose, `say(words)` is told, and the site starts once more; what that second
// start gives or throws is the start's.
export function startOnFreePorts({ start, ports, choose, say }) {
  try {
    return start();
  } catch (error) {
    const port = takenPortIn(error?.message);
    const which = port === null ? undefined : Object.keys(ports).find((host) => ports[host] === port);
    if (which === undefined) throw error;
    const now = choose(which);
    say(`the ${which} host's port ${port} was taken when the site started, so it starts again with the ${which} host on ${now}`);
    return start();
  }
}
