// A call a page sends as it goes, such as the editor's release of its form's lock (ADR 0073),
// which a browser sends however the page goes, and which the suite's route must let through as a
// browser would. Playwright's WebKit holds every request of a context with a route until the route
// lets it go, and drops one that the page sent as it loaded another document, as `page.goto()` or
// `page.reload()` makes it, however the route lets it go, so that the lock would stand until the
// service's sweep. In WebKit, a call other than a read that a page sends while it loads another
// document is therefore sent from here, as the page asked it, until the new document is there, and
// its answer handed back where the page is still there to take it. A read goes on as the browser sends it, and so does every call in
// the other engines, which send such a call themselves.

const READS = new Set(['GET', 'HEAD', 'OPTIONS']);

// Whether the route should send `request` from here, in `engine`: one that is no read, from a page
// that loads another document, from the request of its document until that document is there, by
// its DOMContentLoaded, once the page it leaves has had its pagehide, or until that request fails,
// which leaves the page where it was; so that a call of the new page's own, such as the live
// preview's first draft, goes as the browser sends it.
export function goingCalls(engine) {
  if (engine !== 'webkit') return () => false;
  const loading = new WeakSet();
  return (request) => {
    let page;
    let main;
    try {
      page = request.frame().page();
      main = request.frame() === page.mainFrame();
    } catch {
      // A service worker's request, which has no frame, and no document to leave.
      return false;
    }
    if (main && request.isNavigationRequest()) {
      if (!loading.has(page)) {
        loading.add(page);
        const failed = (one) => {
          if (one === request) there();
        };
        const there = () => {
          loading.delete(page);
          page.off('domcontentloaded', there);
          page.off('requestfailed', failed);
        };
        page.on('domcontentloaded', there);
        page.on('requestfailed', failed);
      }
      return false;
    }
    return loading.has(page) && !READS.has(request.method());
  };
}

// `route`'s request sent from here, with its method, address, headers and body, and its answer
// handed back as it came, a redirect included, waited for as long as the browser would wait; where
// the page is gone, nobody takes it, and where the request fails, it fails in the page too.
export async function sendFromHere(route) {
  let answer;
  try {
    answer = await route.fetch({ maxRedirects: 0, timeout: 0 });
  } catch {
    await route.abort().catch(() => {});
    return;
  }
  await route.fulfill({ response: answer }).catch(() => {});
}
