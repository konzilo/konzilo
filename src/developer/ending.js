// The signals that end a developer's command, on the computer (one-off.js) and in the container
// (script-end.js): SIGTERM, as a program that stops it sends, SIGHUP, as a terminal window that is
// closed does, and SIGINT, as Ctrl-C does. The first asks for the end, and a later one for it at
// once, as a person who presses Ctrl-C again means. One that comes within half a second of the first
// is the same one come another way, as where a closed window ends both the launcher, which hands it
// on, and the command itself.

import { constants } from 'node:os';

export const ENDS = Object.freeze(['SIGINT', 'SIGTERM', 'SIGHUP']);

// How long a site's script has to end by itself once a signal has asked it to, in milliseconds:
// Docker's own time for a container.
export const TIME_TO_END = 10_000;

const SAME = 500;

// The exit status that says that `signal` ended a program.
export const statusBy = (signal) => 128 + constants.signals[signal];

// Calls `first(signal)` at the first such signal to this process, and `again(signal)` at each later
// one, until the function it gives is called, from when a signal does what it does by itself.
export function onEnding({ first, again }) {
  let from = null;
  const handlers = ENDS.map((signal) => [signal, () => {
    if (from === null) {
      from = Date.now();
      first(signal);
    } else if (Date.now() - from >= SAME) {
      again(signal);
    }
  }]);
  for (const [signal, handler] of handlers) process.on(signal, handler);
  return () => {
    for (const [signal, handler] of handlers) process.off(signal, handler);
  };
}
