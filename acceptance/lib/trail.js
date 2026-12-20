// A short trail of what a browser of the editor's session met, in every frame of every page:
// where each frame went, the size of the viewport and of each frame as it changed, the view
// transitions across documents a frame took part in, and the errors, console errors and promise
// rejections no code handled, each with its sanitised stack. An error the browser makes itself,
// as a skipped view transition's is, comes with no stack and no frame, and the error check that
// finds it at the end of a session cannot say where it came from: the trail beside it does
// (ADR 0101). It is a bounded list, and a note of an error carries the part of it before.
//
// A page is only watched, never changed: nothing here handles a promise of the page's or stops
// an event, since that would hide what the error check is there to find.

import { sanitise, sanitisedUrl } from '../../scripts/sanitise.js';

// The name the script in each frame tells the trail by.
export const BINDING = '__konziloTrail';
// The entries kept, and those before an error that its note carries, within the span before it.
const KEPT = 100;
const BEFORE = 12;
const SPAN = 10_000;
const WIDE = 400;
const STACK = 20;

const cut = (text, width = WIDE) => (text.length > width ? `${text.slice(0, width)}…` : text);

// What runs in each frame before the frame's own scripts, and tells the trail by `binding`:
// the frame's size once it has changed, a transition across documents as the frame's document
// goes or comes, and a promise rejected that nothing handles, all with the frame's size then. It
// touches no view transition's promises, which would hold a rejection as handled.
export function inEachFrame(binding) {
  const tell = (what) => {
    try {
      globalThis[binding]?.({ ...what, size: `${innerWidth}×${innerHeight}` });
    } catch {
      // A frame going away has no one to tell.
    }
  };
  let pending = null;
  addEventListener('resize', () => {
    pending ??= setTimeout(() => {
      pending = null;
      tell({ kind: 'resized' });
    }, 50);
  });
  addEventListener('pageswap', (event) => {
    if (event.viewTransition) tell({ kind: 'transition', how: 'goes' });
  });
  addEventListener('pagereveal', (event) => {
    if (event.viewTransition) tell({ kind: 'transition', how: 'comes' });
  });
  addEventListener('unhandledrejection', ({ reason }) => {
    const error = reason instanceof Object ? reason : null;
    tell({ kind: 'rejection', name: error?.name ?? typeof reason, message: String(error?.message ?? reason), stack: typeof error?.stack === 'string' ? error.stack : null });
  });
}

// `origins`: the site's, by role, which a frame's address is told by. `now`: the clock.
export function trailOf({ engine, origins = {}, now = () => new Date() } = {}) {
  const entries = [];

  // An entry as the trail keeps it: `kind`, and of `frame`, `top`, `size`, `how`, `name`,
  // `message`, `stack`, `method`, `status` and `path` what it has, each sanitised.
  const keep = ({ kind, frame, top, size, how, name, message, stack, method, status, path }, at = now()) => {
    const entry = { at: at.toISOString(), engine, kind };
    if (frame) entry.frame = sanitisedUrl(frame, origins);
    if (top !== undefined) entry.top = top;
    if (size) entry.size = cut(String(size), 40);
    if (how) entry.how = cut(String(how), 40);
    if (name) entry.name = cut(sanitise(String(name)), 80);
    if (message !== undefined && message !== null) entry.message = cut(sanitise(String(message)), 1000);
    if (stack) entry.stack = sanitise(String(stack)).split('\n').slice(0, STACK).map((line) => cut(line));
    if (method) entry.method = cut(String(method), 10);
    if (status) entry.status = status;
    if (path) entry.path = path;
    entries.push(entry);
    if (entries.length > KEPT) entries.shift();
    return entry;
  };

  // The entries in the span before `entry`, at most BEFORE of them, without it.
  const before = (entry) => {
    const at = Date.parse(entry.at);
    return entries.filter((one) => one !== entry && Date.parse(one.at) <= at && Date.parse(one.at) > at - SPAN).slice(-BEFORE);
  };

  return { entries, keep, before };
}

const LOCKS = '/_konzilo/locks';

// What the trail keeps of an answer to a lock request (ADR 0073), with the answer's time, or null
// for any other answer: its method, its operation, told by the method and the address's shape
// alone, as `how`, and its status, with nothing of the tab, the credential or the form it names,
// so that a 502 on a lock is seen beside the lock's answers before it.
export function lockAnswer({ method, url, status }) {
  let address;
  try {
    address = new URL(url);
  } catch {
    return null;
  }
  const { pathname, searchParams } = address;
  if (pathname !== LOCKS && !pathname.startsWith(`${LOCKS}/`)) return null;
  const one = pathname !== LOCKS;
  const how = method === 'PUT' && one ? (searchParams.get('takeOver') === 'true' ? 'take over' : 'hold') : method === 'DELETE' ? (one ? 'release' : 'end') : method === 'GET' && !one ? 'watch' : 'other';
  return { kind: 'lock', method, how, status };
}
