// The page in the preview pane's frame, as a suite asks it through Playwright. Playwright's
// Firefox at times loses that frame when the dev server has its page drawn again: the page is
// there, has told its pane so and shows, but Playwright is told of no navigation, and whatever
// it asks of the frame is never answered, until the frame next loads a page. So what a suite asks
// of the page while it may be drawn again goes through here: a page that gives no answer in a
// while is loaded again from its pane, which Playwright still reaches, and asked again.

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
    })]);
    clearTimeout(timer);
    if (answer !== NO_ANSWER) return answer;
    if (turn === TRIES) throw new Error(`The page in the pane gave no answer in ${within} ms, though loaded again ${TRIES - 1} times.`);
    told(`The page in the pane gave no answer in ${within} ms, and is loaded again.`);
    await shown.owner().evaluate((frame) => {
      frame.src = frame.getAttribute('src');
    });
  }
}
