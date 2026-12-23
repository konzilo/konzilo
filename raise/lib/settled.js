// Waits until a site has come to rest after a raise: the release's own first build may still be under
// way as its hosts answer, and a container's check of itself takes a while.

const pause = (ms) => new Promise((go) => setTimeout(go, ms));

// What is off with `what` at the last look, a line each, as `look()` gives them, which is asked every
// two seconds until nothing is, for `within` ms at most, and `say` told how long that took. Where the
// last look could not be made, its fault is thrown, so that a site that answers nothing says why.
export async function settled(what, look, { within = 300_000, say = () => {}, now = Date.now, wait = pause } = {}) {
  const began = now();
  for (;;) {
    const { lines, fault } = await look().then((found) => ({ lines: found }), (error) => ({ fault: error }));
    if (lines?.length === 0) {
      say(`${what} was as it is to be after ${Math.round((now() - began) / 1000)} s`);
      return lines;
    }
    if (now() - began >= within) {
      say(`${what} was not as it is to be within ${within / 1000} s`);
      if (fault) throw fault;
      return lines;
    }
    await wait(2000);
  }
}
