// What has a page in the live preview's pane drawn again where it is behind the last draft answered
// (ADR 0032): the gate writes it into every page it draws in a frame, with what the page is of.
//
// The dev server shows a change by telling its pages to load themselves again, over a channel each
// page opens once it is read. The next draft is sent as soon as the one before is answered, so on a
// slow connection it may be shown before the page of the one before has its channel open, and that
// page never hears of it. So the pane tells the page in its frame which files the preview showed as
// it answered the last draft, and when, with each answer and when the page says it is there, and a
// page of other files, drawn before that, loads itself again, once, as the dev server would have had
// it do (preview-redraw.js), whether its channel is open or not.
//
// A page that has heard the dev server is on its way out by the time the draft is answered, and is
// left to go. So is one its pane sends the frame away from, since the word names the address it is
// for. A page does so only once it has been read and drawn, so that someone who goes on writing sees
// each page that comes, and one that goes finds its place again on the next.

import { LATEST_MESSAGE } from '../cms/preview/paths.js';
import { lastInBody, pageScript } from './last-in-body.js';

// The script of a page drawn from `of`, { version, turn }: the files the preview showed, by their
// version, null where that is not known, and when, by a number that is higher the later.
export const pageBehindScript = (of) => pageScript(pageBehind, { of, latest: LATEST_MESSAGE });

// A page of the site with that script last in its body.
export const withPageBehind = (html, of) => lastInBody(html, pageBehindScript(of));

// The script itself, run in the page. A browser without the Navigation API gives the page no way to
// let itself be sent elsewhere meanwhile, so there it hears the dev server alone.
export function pageBehind({ of, latest }) {
  // The body's children are the page's own from here on.
  document.currentScript?.remove();
  if (window.parent === window || !globalThis.navigation) return;

  // How long a page on its way out is left to go, at most: far longer than the page that comes
  // takes, also where the dev server shows a change first.
  const GONE_WITHIN = 30_000;
  const without = (href) => href.replace(/#.*$/, '');
  // As the pane asked for it, whatever the page makes of its address later.
  const address = without(location.href);
  // The last draft the page loaded itself again for, by its address, since a frame beside it may
  // hold another: a page that comes back the same, as from a copy the browser has, goes round no more.
  const DONE_FOR = `konzilo-preview-behind ${address}`;

  let told = null;
  let drawn = false;
  let leaving = null;

  const catchUp = () => {
    if (told === null || !drawn || leaving !== null) return;
    try {
      if (told.version === of.version || told.turn < of.turn) {
        sessionStorage.removeItem(DONE_FOR);
        return;
      }
      if (Number(sessionStorage.getItem(DONE_FOR)) >= told.turn) return;
      sessionStorage.setItem(DONE_FOR, String(told.turn));
    } catch {
      return;
    }
    location.reload();
  };

  window.addEventListener('beforeunload', () => {
    clearTimeout(leaving);
    leaving = setTimeout(() => {
      leaving = null;
      catchUp();
    }, GONE_WITHIN);
  });

  // The pane, or, for a window of its own, the editor that opened it.
  const fromEditor = (source) => {
    try {
      return [window.parent, window.top, window.parent.opener, window.top.opener].includes(source);
    } catch {
      return source === window.parent || source === window.top;
    }
  };
  window.addEventListener('message', ({ source, data }) => {
    if (!fromEditor(source) || data?.type !== latest || !Number.isFinite(data.turn) || !URL.canParse(data.to)) return;
    // A word for another address says that the frame is sent there, and none before it counts.
    told = without(new URL(data.to).href) === address ? { version: data.version, turn: data.turn } : null;
    catchUp();
  });

  const read = () => requestAnimationFrame(() => setTimeout(() => {
    drawn = true;
    catchUp();
  }));
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', read, { once: true });
  else read();
}
