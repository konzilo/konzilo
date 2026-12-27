// What the live preview's one dev server shows (ADR 0032): one moment of the timeline at a time,
// since it reads one content folder. What is asked of a moment, a page or a draft's look, waits
// until the folder shows that moment as it last ran, and the folder is made to show another only
// once nothing is being asked of the one it shows, so that no page is drawn from a folder that
// changes under it. What is asked is taken in turn: a moment asked for later waits for the one
// asked for first, but for a moment held for a page that will look again, which that page is
// shown when it looks, whatever waits meanwhile, and which lets the rest go on once it has.
//
// A moment with a source file asked for as its post, `coming` (ADR 0098), is shown as another
// moment is, apart from the moment without it: the folder holds one or the other. So is a moment
// with a refused draft's last good page, `staying` being that draft's source file.

import { sceneKey } from '../cms/preview/paths.js';

// How long a moment shown for a page that will look again stays for it, at most.
const HOLD = 6000;

// `runner`: the preview's runs, whose shows(moment, coming, staying) says whether the folder shows a
// moment as it last ran, with `coming` asked for and the page of `staying`, and whose show() of the
// same makes it so, giving { changed }. `dev`: the dev server, whose
// changing(work) does that work and waits until it has the change.
export function previewStage({ runner, dev, hold = HOLD, now = Date.now, later = setTimeout }) {
  // What is asked, in turn: { moment, coming, staying, work, resolve, reject, asking }.
  const queue = [];
  let running = 0;
  let runningAt = null;
  let switching = false;
  // A moment shown for a page that will look again, until it does or `until`.
  let held = null;
  let waking = null;

  const holds = () => held !== null && now() < held.until;
  const keyOf = ({ moment, coming, staying }) => sceneKey(moment, coming, staying);

  const run = (item) => {
    queue.splice(queue.indexOf(item), 1);
    running += 1;
    runningAt = keyOf(item);
    if (item.asking) held = { key: runningAt, until: now() + hold };
    else if (held?.key === runningAt) held = null;
    // Begun at once, while the folder shows what was asked for: a draft taken a moment later makes a
    // newer version of it, which it does not show yet.
    Promise.try(item.work).then(item.resolve, item.reject).finally(() => {
      running -= 1;
      pump();
    });
  };

  const pump = () => {
    if (switching) return;
    // What the folder shows now runs, in turn, until something asked of another moment comes,
    // and what is asked of a moment held runs while it is held.
    for (const item of [...queue]) {
      const key = keyOf(item);
      const runs = runner.shows(item.moment, item.coming, item.staying) && (running === 0 || runningAt === key);
      if (holds() && key !== held.key) continue;
      if (!runs) break;
      run(item);
    }
    if (running > 0 || queue.length === 0) return;
    const next = queue.find((item) => !holds() || keyOf(item) === held.key) ?? null;
    if (next === null) {
      clearTimeout(waking);
      waking = later(pump, Math.max(0, held.until - now()));
      return;
    }
    switching = true;
    const { moment, coming, staying } = next;
    const key = keyOf(next);
    Promise.resolve().then(() => dev.changing(() => runner.show(moment, coming, staying))).then(() => {
      switching = false;
      // Shown, but something newer ran there meanwhile: that comes next, as asked.
      if (runner.shows(moment, coming, staying)) for (const item of queue.filter((one) => keyOf(one) === key)) run(item);
      pump();
    }, (error) => {
      switching = false;
      for (const item of queue.filter((one) => keyOf(one) === key)) {
        queue.splice(queue.indexOf(item), 1);
        item.reject(error);
      }
      pump();
    });
  };

  const enqueue = ({ moment, coming, staying = null }, work, asking = false) => new Promise((resolve, reject) => {
    queue.push({ moment, coming, staying, work, resolve, reject, asking });
    pump();
  });

  return {
    // Runs `work` once the folder shows `moment`, with `coming` asked for and the page of `staying`,
    // and gives what it gives.
    at: (moment, work, coming = null, staying = null) => enqueue({ moment, coming, staying }, work),

    // Whether what is asked of `moment` would run at once: where the folder shows it, and it is
    // held, whatever waits for another, which waits for the hold, or else where nothing waits.
    ready: (moment, coming = null, staying = null) => {
      const key = sceneKey(moment, coming, staying);
      return !switching && runner.shows(moment, coming, staying) && (running === 0 || runningAt === key) && (holds() ? held.key === key : queue.length === 0);
    },

    // Makes the folder show `moment`, in its turn, and holds it there for a while for a page that
    // will look again.
    ask: (moment, coming = null) => {
      enqueue({ moment, coming }, async () => {}, true).catch(() => {});
    },
  };
}
