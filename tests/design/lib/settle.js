// Waits for what a browser test looks at, by its condition rather than by a fixed time, so that a test fails only by a
// fault in the code, on an idle machine and on a busy one alike.

// What moves on a page by itself: the window's scroll position and size, and every transition or animation on the
// document's timeline still running. One the scrolling drives, or one that never ends, is not counted.
function motion() {
  const running = document.getAnimations()
    .filter((animation) => (animation.pending || animation.playState === 'running') && animation.timeline === document.timeline && Number.isFinite(animation.effect?.getComputedTiming().endTime))
    .map((animation) => `${animation.constructor.name} ${animation.transitionProperty ?? animation.animationName ?? animation.id}`);
  return { place: [scrollX, scrollY, innerWidth, innerHeight].join(), running };
}

// Asks `check` in the tab until it holds, and fails saying `what` once `within` ms have passed. Asked from here, not
// from the page, since a page whose script is off runs neither a timer nor an animation frame of its own.
async function until(tab, check, arg, { what = 'the page', within = 60000 } = {}) {
  const end = Date.now() + within;
  while (!(await tab.evaluate(check, arg))) {
    if (Date.now() > end) throw new Error(`${what} did not come in ${within / 1000} s`);
    await new Promise((done) => setTimeout(done, 20));
  }
}

// How many frames in a row a page at rest stands still.
const FRAMES = 3;

// One step of the count towards rest: what moves now, `moved`, against what moved at the step before, `last`. Fails once
// `late` and not yet at rest, saying what still moves.
function step({ still, last }, moved, late, [frames, within]) {
  const now = JSON.stringify(moved);
  const next = { still: now === last && !moved.running.length ? still + 1 : 0, last: now };
  if (late && next.still < frames) throw new Error(`the page did not come to rest in ${within / 1000} s: ${now}`);
  return next;
}

// Waits for a tab to come to rest: until its window has stood still, and no transition or animation on the document's
// timeline has run, for `FRAMES` frames in a row. Counted in frames rather than in time, so that a busy machine, which
// draws fewer frames a second, waits as long as it takes and an idle one no longer than it must. A page whose script is
// off, `script: false`, draws no frame a test can count, and moves only by its CSS, which `motion` sees as it begins:
// there the same is asked from here, `FRAMES` times in a row. A page that does not come to rest within `within` ms
// fails, saying what still moved, and so does one that draws no frame by then, such as a hidden tab; the deadline is
// far beyond what a loaded machine needs, and is there only so that a fault names itself before the test's own
// deadline does.
export async function settle(tab, { within = 60000, script = true } = {}) {
  if (!script) {
    const end = Date.now() + within;
    for (let count = { still: 0, last: null }; count.still < FRAMES;) {
      await new Promise((done) => setTimeout(done, 20));
      count = step(count, await tab.evaluate(motion), Date.now() > end, [FRAMES, within]);
    }
    return;
  }
  await tab.evaluate(async ([motionSource, stepSource, frames, within]) => {
    const motion = new Function(`return (${motionSource})();`);
    const step = new Function(`return (${stepSource});`)();
    const end = performance.now() + within;
    for (let count = { still: 0, last: null }; count.still < frames;) {
      // The next frame, or the deadline, whichever comes first.
      await new Promise((done) => {
        const late = setTimeout(done, Math.max(0, end - performance.now()));
        requestAnimationFrame(() => { clearTimeout(late); done(); });
      });
      count = step(count, motion(), performance.now() >= end, [frames, within]);
    }
  }, [motion.toString(), step.toString(), FRAMES, within]);
}

// Turns the mouse wheel by `by` with the pointer at `x`, `y`, and waits for the scrolling it starts to begin, unless the
// window is already at that end, and then for the page to come to rest. A wheel's scrolling may begin some frames after
// the wheel turns, and on a busy machine later still, so a page still at rest before it has begun is not taken as done.
export async function wheel(tab, by, { x = 600, y = 400, script = true } = {}) {
  const before = await tab.evaluate(() => scrollY);
  await tab.mouse.move(x, y);
  await tab.mouse.wheel(0, by);
  await until(tab, ([before, by]) => {
    const end = by > 0 ? document.documentElement.scrollHeight - innerHeight : 0;
    return scrollY !== before || Math.abs(before - end) < 1;
  }, [before, by], { what: `scrolling by ${by}` });
  await settle(tab, { script });
}

// A screenshot of what `target`, a tab or a locator, shows once it has been drawn the same twice in a row, with
// Playwright's screenshot `options`. A picture, a mask or a background may be decoded apart from the page and drawn some
// frames later, later still on a busy machine, so one screenshot may show it not yet drawn; two alike show it done.
export async function steady(target, options = {}) {
  const within = 60000;
  const end = Date.now() + within;
  let last = await target.screenshot(options);
  for (;;) {
    const now = await target.screenshot(options);
    if (now.equals(last)) return now;
    if (Date.now() > end) throw new Error(`what was drawn did not hold still in ${within / 1000} s`);
    last = now;
  }
}
