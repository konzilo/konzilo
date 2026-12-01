// The check of the waiting posts (ADR 0031): after each public build that made its release current,
// between public builds, each scheduled post that waits is run through the intake as it would be at
// its moment (src/intake/foresee.js), and what would refuse it is kept with the build's record, by
// the post, which the publish status reads. It publishes nothing, and the build's outcome, its line
// in the build log and what goes out stay as the build left them.
//
// It gives way to a build that is asked for, and to a purge that holds the builds back, at once:
// while it runs it looks for one at each `every`, and stops the intake where it finds one, so that
// a save waits for nothing; a check cut short keeps nothing and is due again, and the build that
// stopped it is checked in its turn. One that breaks is said, and made again after the next build.

// A post that waits, for its moment or its triggers, or held back by its publishing set (ADR 0084).
const WAITS = new Set(['waiting', 'held-back']);
const waits = (record) => Object.values(record.posts ?? {}).some(({ state }) => WAITS.has(state));

// `control`: as record.js gives it. `foresee({ moment, signal })`: the intake's check at the moment
// `moment`, the build's, when its record was written, as an ISO 8601 text, so that the check
// reckons against the site the record describes, which gives each waiting post's foreseen
// refusals by its source file, or rejects with the signal's reason once `signal` aborts.
export function waitingCheck({ control, foresee, every = 1000, warn = console.error }) {
  // The build whose record was last checked, or whose check broke, by when it was recorded.
  let checked = null;
  const givesWay = () => control.requested() || control.buildsHeld?.() === true;

  return {
    // Whether the last build's record has not been checked, which the builder asks each second
    // while it has nothing to do.
    due() {
      const at = control.recordAt();
      return at !== null && at !== checked;
    },

    async run() {
      const record = control.record();
      if (record === null) return;
      if (record.reason !== null || !waits(record)) {
        checked = record.at;
        return;
      }
      const stop = new AbortController();
      const looking = setInterval(() => {
        if (givesWay()) stop.abort();
      }, every);
      let found;
      try {
        found = await foresee({ moment: record.at, signal: stop.signal });
      } catch (error) {
        if (stop.signal.aborted) return;
        checked = record.at;
        warn(`The waiting posts could not be checked, and are checked again after the next build: ${error.message}`);
        return;
      } finally {
        clearInterval(looking);
      }
      checked = record.at;
      const current = control.record();
      if (current?.at !== record.at) return;
      const posts = Object.fromEntries(Object.entries(current.posts).map(([file, { foreseen, ...post }]) => [file, WAITS.has(post.state) && found[file]?.length > 0 ? { ...post, foreseen: found[file] } : post]));
      control.writeRecord({ ...current, posts });
    },
  };
}
