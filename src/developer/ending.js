// The signals that end a developer's command, on the computer (one-off.js) and in the container
// (script-end.js): SIGTERM, as a program that stops it sends, SIGHUP, as a terminal window that is
// closed does, and SIGINT, as Ctrl-C does. The first asks for the end, a second for the script's end at
// once, as a person who presses Ctrl-C again means, and a third for the end of everything.
//
// Which of them are one, and which are two, the command alone decides, and tells the container of each
// that comes after the first by a signal that means nothing else, AGAIN. Only a key pressed in a
// terminal, which Compose hands on without the command, reaches the container as itself each time.

import { constants } from 'node:os';

export const ENDS = Object.freeze(['SIGINT', 'SIGTERM', 'SIGHUP']);
export const AGAIN = 'SIGUSR2';

// How long a site's script has to end by itself once a signal has asked it to, in milliseconds:
// Docker's own time for a container.
export const TIME_TO_END = 10_000;

// A closed window ends both the launcher, which hands its signal on, and the command itself, so that
// SIGTERM or SIGHUP within this many milliseconds of the last is the same one come another way. The
// launcher never hands on SIGINT, which is a person's each time.
const SAME = 500;

// The exit status that says that `signal` ended a program.
export const statusBy = (signal) => 128 + constants.signals[signal];

const listening = (handlers) => {
  for (const [signal, handler] of handlers) process.on(signal, handler);
  return () => {
    for (const [signal, handler] of handlers) process.off(signal, handler);
  };
};

// On the computer: calls `asked(signal)` each time this process is asked to end, until the function it
// gives is called, from when a signal does what it does by itself.
export function onEnding(asked) {
  let last = null;
  return listening(ENDS.map((signal) => [signal, () => {
    if (signal !== 'SIGINT' && last !== null && Date.now() - last < SAME) return;
    last = Date.now();
    asked(signal);
  }]));
}

// In the container, whose streams are a terminal's where `terminal` is set, from now until this process
// ends: { by, hurried, first, second }, `by` the signal that first asked for the end, or null, `hurried`
// whether another has come after it, and `first` and `second` a promise for each. `third()` is called at
// the one after that.
export function askedToEnd({ terminal, third }) {
  const came = {};
  const asked = { by: null, hurried: false };
  for (const which of ['first', 'second']) asked[which] = new Promise((done) => { came[which] = done; });
  const again = () => {
    if (asked.hurried) return third();
    asked.hurried = true;
    return came.second();
  };
  listening([[AGAIN, again], ...ENDS.map((signal) => [signal, () => {
    if (asked.by === null) {
      asked.by = signal;
      came.first(signal);
    } else if (terminal && signal === 'SIGINT') {
      again();
    }
  }])]);
  return asked;
}
