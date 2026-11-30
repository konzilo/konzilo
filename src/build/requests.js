// The builder's life: it sleeps until a build is requested, takes the request, and builds. A
// request written during a build stays, and gives one more, however many there were (ADR 0031).
// While a purge holds the builds back, it builds nothing, and the purge waits for a build that
// runs to end (ADR 0078): the builder says it builds, then looks whether a purge holds it back.
// Between public builds it builds each share link's build that is due, one at a time, a public
// build that waits always first (ADR 0032).
//
// `shares`: { due(), build(share) }, `due()` the share whose build is due, or null, and
// `build(share)` that build, as shares.js gives them; none where omitted.

export async function buildOnRequest({ control, build, shares = null, every = 1000, sleep = (ms) => new Promise((go) => setTimeout(go, ms)), going = () => true, built = () => {} }) {
  control.building?.(false);
  while (going()) {
    const share = control.buildsHeld?.() || control.requested() ? null : shares?.due() ?? null;
    if ((!control.requested() && share === null) || control.buildsHeld?.()) {
      await sleep(every);
      continue;
    }
    control.building?.(true);
    if (control.buildsHeld?.()) {
      control.building(false);
      continue;
    }
    const asked = share === null;
    try {
      if (asked) {
        control.takeRequest();
        await build();
      } else {
        await shares.build(share);
      }
    } finally {
      control.building?.(false);
    }
    if (asked) built();
  }
}
