// The builder's life: it sleeps until a build is requested, takes the request, and builds. A
// request written during a build stays, and gives one more, however many there were (ADR 0031).
// While a purge holds the builds back, it builds nothing, and the purge waits for a build that
// runs to end (ADR 0078): the builder says it builds, then looks whether a purge holds it back.
// Between public builds it builds each share link's build that is due, one at a time, a public
// build that waits always first (ADR 0032); and after them, the check of the waiting posts, which
// gives way to a public build asked for while it runs (ADR 0031). Last of all, once nothing else is
// due, it asks the feed again about the pushes a change waits on that only an Admin, the feed reader
// or a data source may make, which asks for a build where the feed has named one (ADR 0008).
//
// `shares`: { due(), build(share) }, `due()` the share whose build is due, or null, and
// `build(share)` that build, as shares.js gives them; none where omitted. `check`: { due(), run() },
// the check of the waiting posts, as waiting.js gives it; none where omitted. `recheck`: { due(),
// run() }, the feed asked again, as roles.js gives it; none where omitted.

export async function buildOnRequest({ control, build, shares = null, check = null, recheck = null, every = 1000, sleep = (ms) => new Promise((go) => setTimeout(go, ms)), going = () => true, built = () => {} }) {
  control.building?.(false);
  while (going()) {
    const free = !control.buildsHeld?.() && !control.requested();
    const share = free ? shares?.due() ?? null : null;
    const checking = free && share === null && check?.due() === true;
    const rechecking = free && share === null && !checking && recheck?.due() === true;
    if ((!control.requested() && share === null && !checking && !rechecking) || control.buildsHeld?.()) {
      await sleep(every);
      continue;
    }
    control.building?.(true);
    if (control.buildsHeld?.()) {
      control.building(false);
      continue;
    }
    const asked = share === null && !checking && !rechecking;
    try {
      if (asked) {
        control.takeRequest();
        await build();
      } else if (share !== null) {
        await shares.build(share);
      } else if (checking) {
        await check.run();
      } else {
        await recheck.run();
      }
    } finally {
      control.building?.(false);
    }
    if (asked) built();
  }
}
