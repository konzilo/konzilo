// The program that holds the saves for an update that moves the site's data (update-hold.js), in a
// container of its own, `konzilo-trial hold`, for as long as the update's command keeps its standard
// input open, and that the command asks whether the hold has stood all the while.

import { createInterface } from 'node:readline';

import { buildControl } from '../build/record.js';
import { backupStateIn } from '../service/backup-shown.js';
import { backupMarks, STALE } from './marks.js';
import { backingUp } from './under-way.js';
import { updateHold } from './update-hold.js';
import { waitTeller } from './waiting.js';

// How often the hold is moved on, and how long it waits for the site's builds and backups to be at
// rest, in ms.
const EVERY = 500;
const WITHIN = 15 * 60_000;

// Holds the saves in `folder` until `input`, the program's standard input, ends: first waits until
// no build of the site's runs or is asked for, by the marks in the folder `builds`, no backup or export
// collects, and no backup is sent to a destination or lets go of what is old there, which keeps
// another from it by restic's lock, so that the backup taken under the hold waits for none of them,
// `within` ms at the most, since builds may follow on each other, a line saying each thing it waits for;
// then says `held`. To each line it reads it answers `whole` where it has held unbroken since, else
// `broken`. Throws where the hold cannot begin.
export async function holdWhileAsked({ folder, builds, input, say, every = EVERY, within = WITHIN, now = Date.now }) {
  const hold = updateHold(folder, { now });
  const control = buildControl(builds);
  const marks = backupMarks(folder, { now });
  // What is not at rest, by the name a wait gives it, or null.
  const atWork = () => {
    if (control.requested() || control.isBuilding()) return 'build';
    const collection = marks.collecting();
    if (collection !== null && now() - Date.parse(collection.at) <= STALE) return collection.by;
    return backingUp(backupStateIn(folder), now()) === null ? null : 'backup';
  };
  const onWait = waitTeller(say);
  let ended = false;
  const lines = createInterface({ input });
  const end = new Promise((go) => {
    lines.on('close', () => {
      ended = true;
      go();
    });
  });
  const until = Date.now() + within;
  for (let holder = atWork(); !ended && holder !== null && Date.now() < until; holder = atWork()) {
    onWait({ holder, atMost: within });
    await Promise.race([end, new Promise((go) => setTimeout(go, every))]);
  }
  if (ended) return;
  let moving = null;
  try {
    hold.begin();
    moving = setInterval(() => hold.renew(), every);
    lines.on('line', () => say(hold.renew() ? 'whole' : 'broken'));
    say('held');
    await end;
  } finally {
    clearInterval(moving);
    hold.release();
  }
}
