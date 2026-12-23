// The notice over the editor while Konzilo is being updated on the server and the update holds the
// saves (ADR 0013): on every page, in the interface language, for as long as the web server says so,
// at /_konzilo/updating, which it answers by itself whatever else of the site is starting. An
// update that moves no data holds no save, and shows nothing. While the web server does not
// answer either, as where it is started again, the notice stays as it was.

import { made } from '../elements.js';
import { say } from '../interface-language.js';
import { watchStatus } from '../publishing/status.js';
import './updating.css';

const UPDATING = '/_konzilo/updating';
// How often the web server is asked, in ms: while an update runs, and otherwise often enough that
// whoever's save waits is told why before they wonder.
const SOON = 1000;
const LATER = 5000;

// Whether an update holds the saves, or null where that cannot be told.
async function updating(get) {
  try {
    const answer = await get(UPDATING, { cache: 'no-store' });
    return answer.ok ? (await answer.json()).updating === true : null;
  } catch {
    return null;
  }
}

export function registerUpdating({ get = (...args) => globalThis.fetch(...args), watch = watchStatus } = {}) {
  // There from the start, empty, so that a screen reader reads out what comes into it.
  const notice = made('div', 'konzilo-updating', document.body);
  notice.setAttribute('role', 'status');
  let held = false;
  return watch({
    read: () => updating(get),
    busy: () => held,
    changed: (now) => {
      if (now === null || now === held) return;
      held = now;
      notice.textContent = held ? say('updating.notice') : '';
    },
    soon: SOON,
    later: LATER,
  });
}
