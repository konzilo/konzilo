// Waiting for a state in the acceptance suite, in place of a pause of a set length (ADR 0105): a
// test goes on once what it waits for is so, and fails saying what it waited for where that never
// comes, so that a slow machine makes a test slower and never makes it pass or fail by chance.

// Settles with what `check()` gives once it gives something truthy, asking again each `every`
// milliseconds, and fails once `within` milliseconds have passed, saying that it waited in vain
// for `what`.
export async function until(what, check, { within = 30_000, every = 100 } = {}) {
  const deadline = Date.now() + within;
  for (;;) {
    const found = await check();
    if (found) return found;
    if (Date.now() >= deadline) throw new Error(`waited ${within} ms in vain for ${what}`);
    await new Promise((go) => setTimeout(go, every));
  }
}

// Settles once `page` has drawn `count` frames after it is called, by which time what the page
// does in the frame after an event has been done and drawn.
export const drawn = (page, count = 2) => page.evaluate((frames) => new Promise((done) => {
  const next = (left) => (left === 0 ? done() : requestAnimationFrame(() => next(left - 1)));
  next(frames);
}), count);
