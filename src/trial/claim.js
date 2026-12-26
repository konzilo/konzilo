// An update's claim on the site's builds (ADR 0013), which `konzilo-trial claim` holds in a container of
// its own for as long as the update's command keeps its standard input open: from before the update
// holds what people save until the new version's first build is made. The new version is up once it has
// built the site, and its builder builds nothing while the builds are held. So no purge begins while the
// claim stands (src/purge/program.js), nor a collection of the site's parts that is not the update's own
// (src/backup/collect.js), and the update goes on once nothing holds the builds any more.

import { createInterface } from 'node:readline';

import { LOOK, WAIT_FOR_OTHER } from '../backup/limits.js';
import { collectorOf, HOLDER, holderOf } from '../backup/marks.js';
import { heldFor, waitTeller } from '../backup/waiting.js';
import { buildControl } from '../build/record.js';

// Claims the builds whose marks lie in `folder` until `input`, the program's standard input, ends: at
// once, by a lock that goes with this process, and then waits until nothing holds them, `within` ms at
// the most: `say({ waits })` for each thing it waits for, said, `say({ taken: true })` once nothing holds
// them, or `say({ refused })`, why not, after which the claim is given up. What a collection that was
// killed left it takes away, since the builder waits for any mark there.
export async function claimWhileAsked({ folder, input, say, every = LOOK, within = WAIT_FOR_OTHER, now = Date.now }) {
  const control = buildControl(folder);
  const claim = control.beginUpdate();
  try {
    let ended = false;
    const end = new Promise((go) => {
      createInterface({ input }).on('close', () => {
        ended = true;
        go();
      });
    });
    const onWait = waitTeller((waits) => say({ waits }));
    const until = now() + within;
    for (;;) {
      const read = control.buildsHeldBy();
      const holding = holderOf(read, now());
      if (holding === HOLDER.none) break;
      if (holding === HOLDER.left) {
        control.releaseBuildsIf(read);
        continue;
      }
      const holder = holding === HOLDER.purge ? 'purge' : collectorOf(read);
      if (now() >= until) return void say({ refused: heldFor({ holder, atMost: within }) });
      onWait({ holder, atMost: within });
      let timer;
      await Promise.race([end, new Promise((go) => {
        timer = setTimeout(go, every);
      })]);
      clearTimeout(timer);
      if (ended) return;
    }
    say({ taken: true });
    await end;
  } finally {
    claim.release();
  }
}
