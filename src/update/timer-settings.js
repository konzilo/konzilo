// The update timer's settings in a server's server.env (ADR 0013): KONZILO_AUTO_UPDATE, whether it
// takes updates, only tells of them or does not run, and KONZILO_AUTO_UPDATE_WINDOW, the hours of the
// night, in the server's time, in which it takes a minor. No program of the site reads either, so
// one it cannot read stops the timer alone, which takes and asks nothing until it is put right.

import { chmodSync, chownSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { MODES, windowOf } from './timer-choice.js';
import { UpdateRefusal } from './refusals.js';

export const MODE_SETTING = 'KONZILO_AUTO_UPDATE';
export const WINDOW_SETTING = 'KONZILO_AUTO_UPDATE_WINDOW';

// Every setting of the timer's, which Konzilo's public API lists (docs/public-api.md).
export const TIMER_SETTINGS = Object.freeze([MODE_SETTING, WINDOW_SETTING]);

// The window where none is set: late enough that nobody writes, early enough that whoever runs the
// server finds in the morning what the night did.
export const WINDOW = '03:00-05:00';

// The timer's settings among `settings`, KEY to value, as serverSettings() gives them
// (update.js): { mode, window }, `window` as windowOf() gives it. An UpdateRefusal where one is
// neither left out nor a value it takes.
export function timerSettings(settings) {
  const mode = settings[MODE_SETTING]?.trim() || MODES[0];
  if (!MODES.includes(mode)) throw new UpdateRefusal(`${MODE_SETTING} in server.env is ${JSON.stringify(mode)}, which is none of take, tell and off, so the update timer takes and asks nothing: set it with konzilo auto-update take, tell or off`);
  const given = settings[WINDOW_SETTING]?.trim() || WINDOW;
  const window = windowOf(given);
  if (!window) throw new UpdateRefusal(`${WINDOW_SETTING} in server.env is ${JSON.stringify(given)}, which is no window of the day, so the update timer takes and asks nothing: write it as two times of the server's day, at least ten minutes apart, such as ${WINDOW}`);
  return { mode, window };
}

const MODE_LINE = new RegExp(`^\\s*(?:export\\s+)?${MODE_SETTING}\\s*[=:]`);

// Writes the mode `mode` into server.env in the site's folder `folder`, in the place of the last
// line that sets one, or at its end; every other line, and the file's owner and rights, as they
// were, and the file whole at any moment.
export function setMode(folder, mode) {
  const file = realpathSync(join(folder, 'server.env'));
  const lines = readFileSync(file, 'utf8').split('\n');
  if (lines.at(-1) === '') lines.pop();
  const last = lines.findLastIndex((line) => MODE_LINE.test(line));
  const line = `${MODE_SETTING}=${mode}`;
  const written = last === -1 ? [...lines, line] : lines.flatMap((one, at) => (at === last ? [line] : MODE_LINE.test(one) ? [] : [one]));
  const { mode: rights, uid, gid } = statSync(file);
  const beside = `${file}.new-${process.pid}`;
  try {
    writeFileSync(beside, `${written.join('\n')}\n`, { mode: 0o600 });
    chownSync(beside, uid, gid);
    chmodSync(beside, rights & 0o777);
    renameSync(beside, file);
  } finally {
    rmSync(beside, { force: true });
  }
}
