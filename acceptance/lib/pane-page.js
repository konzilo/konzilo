// The page in the preview pane's frame, as a suite asks it through Playwright. Playwright's
// Firefox at times loses that frame when the dev server has its page drawn again: the page is
// there, has told its pane so and shows, but Playwright is told of no navigation, and whatever
// it asks of the frame is never answered, until the frame next loads a page. So what a suite asks
// of the page while it may be drawn again goes through here: a page that gives no answer in a
// while is loaded again from its pane, which Playwright still reaches, and asked again.
//
// A wait of Playwright's own cannot tell such a page from one that does not show yet what is
// waited for, and ends as the one would. So a suite looks into the page by one reading at a time
// that waits for nothing (readOfPage()), and waits by taking that reading until it holds.

// How long the page may take to answer: longer than the gate holds a page while the dev server
// reads a change.
const ANSWERS_WITHIN = 15_000;
const TRIES = 3;
const NO_ANSWER = Symbol('no answer');

// `shown`: where the page is, a frame locator of the pane's frame, or a page of its own, a tab,
// which is asked and never loaded again. `ask()`: what is asked of the page, made anew for each
// try. Gives what the page answers, or throws where a page in a frame answers nothing though
// loaded again. `told`: where a page loaded again is told of.
export async function askedOfPage(shown, ask, { within = ANSWERS_WITHIN, told = console.warn } = {}) {
  if (typeof shown.owner !== 'function') return ask();
  for (let turn = 1; ; turn += 1) {
    let timer;
    const answer = await Promise.race([ask(), new Promise((resolve) => {
      timer = setTimeout(() => resolve(NO_ANSWER), within);
    })]).finally(() => clearTimeout(timer));
    if (answer !== NO_ANSWER) return answer;
    if (turn === TRIES) throw new Error(`The page in the pane gave no answer in ${within} ms, though loaded again ${TRIES - 1} times.`);
    told(`The page in the pane gave no answer in ${within} ms, and is loaded again.`);
    // Asked again once the frame says its page has loaded, so that what answers is the new page,
    // whole, or once an answer's time has passed where the frame says nothing. A frame its pane
    // has given no page yet has none to load again.
    await shown.owner().evaluate((frame, atMost) => new Promise((go) => {
      const address = frame.getAttribute('src');
      if (!address) {
        go();
        return;
      }
      frame.addEventListener('load', () => go(), { once: true });
      setTimeout(go, atMost);
      frame.src = address;
    }), within);
  }
}

// What `reading(elements, given)`, run in the page, makes of the elements `found` locates there,
// a locator made from `shown`: all of them at once and none waited for, so that a page that
// answers at all answers at once, also where it has none of them, and only a page Playwright has
// lost gives no answer, which is loaded again as askedOfPage() does it. `options`: as
// askedOfPage() takes them.
export const readOfPage = (shown, found, reading, given, options) => askedOfPage(shown, () => found.evaluateAll(reading, given), options);

// A reading for readOfPage(): how many of the elements show, each drawn in a box of some size and
// not hidden, which is what Playwright's own wait for an element waits for.
export const showing = (elements) => elements.filter((one) => {
  const box = one.getBoundingClientRect();
  return box.width > 0 && box.height > 0 && getComputedStyle(one).visibility === 'visible';
}).length;
