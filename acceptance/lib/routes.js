// A route a test puts in a page's or a context's way for a while (ADR 0105). Playwright's
// `unroute()` takes a handler away while it may still be answering a request, which then comes to
// the route next in line as well, or answers after the test has gone on; `off()` takes it away and
// settles once every request it took has been answered.

// `target`: a Playwright page or browser context. `url` and `handler`: as its `route()` takes them.
// Gives { off() }.
export async function routed(target, url, handler) {
  const running = new Set();
  const handling = (route, request) => {
    const answer = Promise.resolve().then(() => handler(route, request));
    const held = answer.catch(() => {});
    running.add(held);
    held.finally(() => running.delete(held));
    return answer;
  };
  await target.route(url, handling);
  return {
    async off() {
      await target.unroute(url, handling);
      await Promise.all([...running]);
    },
  };
}
