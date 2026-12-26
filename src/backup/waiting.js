// What a command says as it begins to wait for something else that holds the site's builds, that
// collects its parts (marks.js), or that has a backup destination locked (restic.js), so that nobody
// takes a command that waits for one that hangs: what it waits for, and for how long at the most.

// Each holder, as a wait names it: a build, a purge, or whom a collection collects for.
const HOLDERS = {
  build: 'the build that runs',
  purge: 'the purge that runs',
  backup: 'the backup that runs',
  export: 'the export that runs',
  update: 'the copy of the site an update tries its new version on',
};
const minutes = (ms) => {
  const count = Math.ceil(ms / 60_000);
  return `${count} minute${count === 1 ? '' : 's'}`;
};

const named = (holder) => HOLDERS[holder] ?? 'another collection of the site\'s parts';

// The wait for `holder` to end, or for `what`, said, for `atMost` ms at the most.
export const waitSaid = ({ holder, what = `${named(holder)} to end`, atMost }) => `waiting for ${what}, for ${minutes(atMost)} at the most`;

// That `holder` had not ended when it had been waited for as long, said.
export const heldFor = ({ holder, atMost }) => `${named(holder)} has held the site's builds back for ${minutes(atMost)}`;

// That `holder` holds the builds still, said, where nothing waits for it any longer.
export const stillHeld = (holder) => `${named(holder)} still holds the site's builds back`;

// What says each wait it is given by `log`, that for the same holder once.
export function waitTeller(log) {
  const told = new Set();
  return (wait) => {
    if (told.has(wait.holder)) return;
    told.add(wait.holder);
    log(waitSaid(wait));
  };
}
