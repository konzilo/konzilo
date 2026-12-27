// What draws a page in the live preview again without an empty frame (ADR 0067). The dev server
// shows a change by reloading the page, and a frame being reloaded is empty for a moment. Where
// the browser has view transitions across documents, the page holds that reload, and replaces
// itself with its own address under such a transition instead, which keeps the page in view until
// the new one is drawn; it keeps where it was scrolled to, for the new page to go back to when it
// is revealed. A browser without them reloads, on the white behind the frame, and keeps the scroll
// itself.
//
// A page whose pane sends the frame to another address stands there until the page at that address
// has come, and hears the dev server's reloads meanwhile, as that of the draft sent after the one
// that gave its post the address. A page that replaced itself then would cut the way there off, and
// the frame would keep it, since the pane sends the frame to an address once. So the pane tells the
// page that it is leaving, and the page lets the reloads be. Should it still be there after a while,
// it is drawn again after all, once.
//
// It is written into the page as it stands, so it holds all it needs. It is on the live preview's
// pages alone, and does nothing in a tab of its own, which a reload does not empty.

// `leavingKind`: what the page knows the pane's word by that the frame is sent to another address.
export function previewRedraw(leavingKind) {
  if (window.parent === window || !globalThis.navigation) return;

  // How long a page the frame is sent away from lets reloads be, at most: far longer than the page
  // it goes to takes to come, also where the dev server shows a change first.
  const GONE_WITHIN = 30_000;
  const without = (href) => href.replace(/#.*$/, '');
  const address = () => without(location.href);

  // The pane, or, for a window of its own, the editor that opened it.
  const fromEditor = (source) => {
    try {
      return [window.parent, window.top, window.parent.opener, window.top.opener].includes(source);
    } catch {
      return source === window.parent || source === window.top;
    }
  };
  // While the frame is sent elsewhere: the timer until the page takes it that it stays, and whether
  // it has let a reload be.
  let leaving = null;
  let missed = false;
  window.addEventListener('message', ({ source, data }) => {
    if (!fromEditor(source) || data?.type !== leavingKind || !URL.canParse(data.to)) return;
    clearTimeout(leaving);
    leaving = null;
    missed = false;
    // The page is at the address already: the word came after it did, or the frame is sent back.
    if (without(new URL(data.to).href) === address()) return;
    leaving = setTimeout(() => {
      leaving = null;
      if (missed) location.reload();
      missed = false;
    }, GONE_WITHIN);
  });

  navigation.addEventListener('navigate', (event) => {
    if (leaving === null || event.navigationType !== 'reload' || !event.cancelable) return;
    missed = true;
    event.preventDefault();
  });

  if (!('CSSViewTransitionRule' in window)) return;

  const KEPT = 'konzilo-preview-scroll';

  // Both the page that goes and the page that comes ask for the transition. A sheet of the
  // page's own, which no stylesheet of the site's lists.
  const asking = new CSSStyleSheet();
  asking.replaceSync('@view-transition { navigation: auto; }');
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, asking];

  // A transition the browser skips only leaves the fade out, as where the frame changes size
  // before the page that comes is drawn, which the pane's notes above it may do, or where the pane
  // sends the frame to another address as the page goes: the page is drawn all the same. So the
  // page that goes and the page that comes each hold the promise a skip rejects, which would
  // otherwise be an error that nothing handled.
  for (const at of ['pageswap', 'pagereveal']) {
    window.addEventListener(at, (event) => {
      event.viewTransition?.ready.catch(() => {});
    });
  }

  // The page drawn again goes back to where the page it replaced was scrolled to. It may be
  // shorter when it is first drawn than when it is all there, so it goes there again until it is.
  // What was kept is read once, by the next page in the frame, which is the one that replaced it.
  // WebKit does not say how a page came in a frame of a window another window opened, such as the
  // preview's window of its own, so where the browser does not say, it is taken to be so.
  let kept = null;
  try {
    kept = JSON.parse(sessionStorage.getItem(KEPT));
    sessionStorage.removeItem(KEPT);
  } catch {
    kept = null;
  }
  if (kept?.at === address() && (navigation.activation?.navigationType ?? 'replace') === 'replace') {
    const back = () => {
      if (!kept) return;
      window.scrollTo({ left: kept.x, top: kept.y, behavior: 'instant' });
      if (window.scrollX === kept.x && window.scrollY === kept.y) kept = null;
    };
    window.addEventListener('pagereveal', back, { once: true });
    document.addEventListener('DOMContentLoaded', back, { once: true });
    window.addEventListener('load', back, { once: true });
  }

  // The dev server's reload, or the page's own. Where the scroll cannot be kept, it reloads.
  navigation.addEventListener('navigate', (event) => {
    if (event.navigationType !== 'reload' || !event.cancelable || event.defaultPrevented) return;
    try {
      sessionStorage.setItem(KEPT, JSON.stringify({ at: address(), x: window.scrollX, y: window.scrollY }));
    } catch {
      return;
    }
    event.preventDefault();
    location.replace(address());
  });
}
