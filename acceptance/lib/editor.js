// Sveltia in a real browser, signing in as a person does, with both factors, and
// watching for what a strict policy would stop.

import { chromium, firefox, webkit } from 'playwright-core';

import { takeTurn } from '../../scripts/turn.js';
import { browserNote } from './failure-report.js';
import { noteBrowser } from './failure-watch.js';
import { goingCalls, sendFromHere } from './going.js';
import { liveCopy, opensOn } from './live-copy.js';
import { BINDING, inEachFrame, lockAnswer, trailOf } from './trail.js';
import { noteSave, passOver } from './turned-away.js';
import { waits } from './waits.js';

// Each engine as Playwright has it, but that a browser it launches waits for the machine's one
// turn first, where the run has none (scripts/turn.js, ADR 0014), and that on a live copy with
// browsers of its own it is one of those, which this machine drives and does not run.
const inTurn = (engine) => new Proxy(engine, {
  get(target, key) {
    const value = Reflect.get(target, key);
    if (key === 'launch' && liveCopy?.browsers) return () => target.connect(liveCopy.browsers, { timeout: 60_000 });
    if (key === 'launch') return async (...args) => { await takeTurn(); return value.apply(target, args); };
    return typeof value === 'function' ? value.bind(target) : value;
  },
});

export const ENGINES = { chromium: inTurn(chromium), firefox: inTurn(firefox), webkit: inTurn(webkit) };

// This machine's time zone, which a browser that runs elsewhere is told, so that a test reads a time
// in the editor as this machine writes it; a browser here has it already.
const HERE = liveCopy?.browsers ? Intl.DateTimeFormat().resolvedOptions().timeZone : undefined;

// Whether the browsers' keys are a Mac's, by the machine they run on.
export const MAC_KEYS = process.platform === 'darwin' && !liveCopy?.browsers;

// What Firefox and Vite's client write of a socket to the dev server that a page was still opening as
// it was left: the client tries the gate's address first, and then the server's own.
const SOCKET_LEFT = /^\[JavaScript Error: "Firefox can’t establish a connection to the server at wss?:\/\/[^"]*" \{file: "[^"]*\/@vite\/client"|^\[vite\] failed to connect to websocket\./;

// `timeZone`: the browser's, by its IANA name, this machine's where none is given. `start`: the
// address the page first goes to, the editor's own by default. `launch`: the browser of `engine`,
// one this machine starts where none is given, as a server's test has one on its server. `held`:
// what the browser's local storage holds of the editor's from the start, by its keys.
export async function openEditor(engine, site, { locale = 'en-GB', timeZone = HERE, start = `${site.origin.admin}/`, launch = (name) => ENGINES[name].launch(), held = null } = {}) {
  const browser = await launch(engine);
  const viewport = { width: 1400, height: 900 };
  const storageState = held ? { cookies: [], origins: [{ origin: site.origin.admin, localStorage: Object.entries(held).map(([name, value]) => ({ name, value })) }] } : undefined;
  const context = await browser.newContext({ locale, viewport, storageState, ...(timeZone ? { timezoneId: timeZone } : {}) });
  // `details`: each of `errors` as a failure report keeps it, with its time, its stack, the frame
  // it came from and the trail before it, and each promise a frame left rejected with the frame
  // it was in, which a test that clears `errors` leaves. `trail`: the last of what the browser
  // met, in every frame (trail.js). `saves`: each save Forgejo turned away, until it goes through
  // (turned-away.js).
  const trail = trailOf({ engine, origins: site.origin });
  const seen = { outside: [], refused: [], errors: [], details: [], trail: trail.entries, saves: [] };

  // Nothing may leave this copy of the site: what is asked for outside its own hosts, a local
  // copy's local names or a live copy's names over HTTPS (live-copy.js), is noted and stopped, as a
  // strict policy would. What a page sends as it goes still goes, as a browser sends it (going.js).
  const opens = opensOn(site);
  const going = goingCalls(engine);
  await context.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (opens(url)) return going(route.request()) ? sendFromHere(route) : route.continue();
    seen.outside.push(url.href);
    return route.abort();
  });

  // What the page reports, kept for a failure report (failure-watch.js) and in `seen.details`,
  // with the trail before it.
  const detail = (what) => {
    const note = browserNote({ engine, origins: site.origin, ...what });
    const entry = trail.keep({ kind: what.kind, frame: what.frame, message: note.message, stack: what.error?.stack, method: note.method, status: note.status, path: note.path });
    note.before = trail.before(entry);
    seen.details.push(note);
    noteBrowser(note);
  };

  // What each frame tells of itself (trail.js): its size as it changes, a transition across
  // documents, and a promise rejected that nothing handled, which is also a detail of its own,
  // since an error the browser makes has no frame where the page reports it.
  trail.keep({ kind: 'viewport', size: `${viewport.width}×${viewport.height}` });
  const TOLD = new Set(['resized', 'transition', 'rejection']);
  const textIn = (value) => (typeof value === 'string' ? value : undefined);
  await context.exposeBinding(BINDING, ({ frame }, told) => {
    if (!TOLD.has(told?.kind)) return;
    let address = null;
    let top = false;
    try {
      address = frame.url();
      top = frame.parentFrame() === null;
    } catch {
      // A frame gone already: what it said all the same.
    }
    const entry = trail.keep({ kind: told.kind, frame: address, top, size: textIn(told.size), how: textIn(told.how), name: textIn(told.name), message: textIn(told.message), stack: textIn(told.stack) });
    if (told.kind !== 'rejection') return;
    const note = { ...entry, before: trail.before(entry) };
    seen.details.push(note);
    noteBrowser(note);
  });
  await context.addInitScript(inEachFrame, BINDING);

  // `into`: where what the page reports is noted, the browser's `seen` where none is given.
  const watch = (page, { into = seen } = {}) => {
    page.on('framenavigated', (frame) => {
      trail.keep({ kind: 'navigated', frame: frame.url(), top: frame === page.mainFrame() });
    });
    page.on('console', (message) => {
      if (message.type() !== 'error') return;
      const text = message.text();
      // Firefox reports each typeface a page was still loading as it was left (NS_BINDING_ABORTED),
      // which is the page going, not a fault: the sign-in's popup, which loads the editor and closes
      // at once, and a page in the live preview, which gives way to the next.
      if (/downloadable font: download failed .*status=2152398850 /.test(text)) return;
      // It also reports a socket to the dev server that a page of the live preview was still opening
      // as its frame was sent on, and Vite's client then says that it cannot connect. A dev server
      // that cannot be reached at all still fails the test, whose page never shows the change it
      // waits for, and the other engines report it too.
      if (engine === 'firefox' && SOCKET_LEFT.test(text)) return;
      // Sveltia's viewport says how a phone's keyboard takes its room, a key WebKit does not know,
      // and which WebKit on Linux, as a live copy's browsers are, reports and WebKit on macOS does not.
      if (/^Viewport argument key "interactive-widget" not recognized/.test(text)) return;
      if (/content.security.policy|refused to/i.test(text)) into.refused.push(text);
      else if (!/^Failed to load resource/.test(text)) {
        into.errors.push(text);
        const { url, lineNumber, columnNumber } = message.location() ?? {};
        detail({ kind: 'console', text, error: url ? { message: text, stack: `${text}\n    at ${url}:${lineNumber}:${columnNumber}` } : null, frame: page.url() });
      }
    });
    page.on('pageerror', (error) => {
      into.errors.push(error.message);
      detail({ kind: 'pageerror', error, frame: page.url() });
    });
    // WebKit reports a refused address only as a line with no address, so note it here.
    // Forgejo's pages link a web app manifest, which WebKit alone asks for, and which
    // the proxy rightly leaves closed.
    page.on('response', (response) => {
      // Each answer to a lock request, by its method, operation and status, with its time.
      const lock = lockAnswer({ method: response.request().method(), url: response.url(), status: response.status() });
      if (lock) trail.keep(lock);
      noteSave(into, { method: response.request().method(), url: response.url(), body: () => response.request().postData(), status: response.status(), answer: () => response.text() });
      if (response.status() >= 400 && new URL(response.url()).pathname !== '/manifest.json') {
        into.errors.push(`${response.status()} ${response.url()}`);
        let frame = page.url();
        try {
          frame = response.frame().url();
        } catch {
          // A service worker's request has no frame: the page's.
        }
        detail({ kind: 'response', method: response.request().method(), url: response.url(), status: response.status(), frame });
      }
    });
  };

  const page = await context.newPage();
  watch(page);
  await page.goto(start);

  // A browser or a context closed at once leaves its tabs no moment to let their forms go, since
  // Playwright closes them with no pagehide that sends anything, whose locks then stand for two
  // minutes (ADR 0073), in the way of the next test that opens one: each tab with a form open goes
  // back to the list first, as a person leaves it.
  const letFormsGo = async () => {
    for (const one of context.pages()) {
      try {
        if (!/^#\/collections\/[^/]+\/entries\//.test(new URL(one.url()).hash)) continue;
        const letGo = one.waitForResponse((response) => response.request().method() === 'DELETE' && response.url().includes('/_konzilo/locks/'), { timeout: 5000 });
        await one.evaluate(() => {
          window.location.hash = '#/';
        });
        await letGo;
      } catch {
        // A tab that cannot be asked, or holds no lock, has none to let go.
      }
    }
  };
  const closeBrowser = browser.close.bind(browser);
  browser.close = async (...args) => {
    await letFormsGo();
    return closeBrowser(...args);
  };
  const closeContext = context.close.bind(context);
  context.close = async (...args) => {
    await letFormsGo();
    return closeContext(...args);
  };
  return { browser, context, page, seen, watch };
}

// What a session's `seen` holds to nothing where all went well: what was asked of outside, what
// was refused and the errors, but a save Forgejo turned away since another came first, which then
// went through (turned-away.js). `details`, `trail` and `saves` hold what any session meets.
export function reported(seen) {
  passOver(seen);
  const { outside, refused, errors } = seen;
  return { outside, refused, errors };
}

// The errors of `seen` so far, taken out of it, for a test to hold to exactly what it provoked,
// the same save passed over: each without what no two of the same share, the stack below a logged
// error's words and the tab a form's lock is asked for.
export function errorsMet(seen) {
  passOver(seen);
  seen.saves?.splice(0);
  return seen.errors.splice(0).map((one) => one.replace(/\n {4}at [^]*$/, '').replace(/\?tab=[0-9a-f-]+$/, ''));
}

// How an icon of the core's own beside its words, in `control`, is drawn: its font, its size, its
// box, a glyph's and not its name's in words, whether it stands before the words, and whether its
// stroke is that of Sveltia's own icons. DRAWN is how each is drawn.
export const iconOf = (control) => control.evaluate((element) => {
  const icon = element.querySelector('[aria-hidden="true"]');
  const style = getComputedStyle(icon);
  const box = icon.getBoundingClientRect();
  const sveltia = getComputedStyle(document.querySelector('.sui.icon.material-symbols-outlined'));
  return {
    font: style.fontFamily.replaceAll('"', ''),
    size: style.fontSize,
    box: [Math.round(box.width), Math.round(box.height)],
    before: box.right <= icon.nextElementSibling.getBoundingClientRect().left,
    stroke: style.fontVariationSettings === sveltia.fontVariationSettings,
  };
});
export const DRAWN = { font: 'Material Symbols Outlined, sans-serif', size: '20px', box: [20, 20], before: true, stroke: true };

const lastCodes = new Map();

// A code once used is refused until the next one, so wait for a new one, each person's own.
export async function freshCode(login, make) {
  for (;;) {
    const code = make();
    if (code !== lastCodes.get(login)) {
      lastCodes.set(login, code);
      return code;
    }
    await new Promise((resolve) => setTimeout(resolve, 2000));
  }
}

// A code a person has used elsewhere, as at their enrolment, which their next sign-in waits past.
export const usedCode = (login, code) => lastCodes.set(login, code);

// One of the people the seed makes, `login`, with the password they share, a live copy's own, and a
// code from `konzilo-code <login>`; without one, the account a site's teams have as an Admin, with the
// code `konzilo-code` gives without a name.
export const seeded = (site, login) => ({ login: login ?? 'anna', password: site.password ?? 'local-only-account-password', code: () => site.code(login) });

// What the download `download` holds, read through the browser it came to, which may be on another
// machine, where its file is not here.
export const bytesOf = async (download) => Buffer.concat(await (await download.createReadStream()).toArray());

// A new post of `collection` in Sveltia, once its own form is shown, with `ready` in it. Sveltia
// changes its view inside a view transition, a frame or more after the address changes, and
// until then the form it leaves is still there and takes what is typed. So the fields shown are
// marked first, and the new form is the one shown once none of them is left. A new post of the
// collection that is already shown stays, with what it holds: Playwright's goto to the address
// shown would open it anew a moment later, or in WebKit load the page again.
export async function openNew(page, collection, ready = '.kz-body-visual .ProseMirror') {
  const left = await page.evaluate((hash) => {
    if (window.location.hash === hash) return false;
    for (const field of document.querySelectorAll('section.field')) field.dataset.left = '';
    window.location.hash = hash;
    return true;
  }, `#/collections/${collection}/new`);
  if (left) await page.locator('section.field[data-left]').first().waitFor({ state: 'detached' });
  await page.locator(ready).first().waitFor();
}

// Forgejo's sign-in on `page`, as a person goes through it, with both factors: the seeded
// account's, or `person`'s, { login, password, code() }. `through` settles once it has gone
// through, which is all that says a code was taken.
export async function throughForgejo(page, site, through, person = seeded(site)) {
  let done = false;
  through.then(() => {
    done = true;
  }, () => {});
  await page.locator('#user_name').waitFor();
  await page.locator('#user_name').fill(person.login);
  await page.locator('#password').fill(person.password);
  await page.locator('#password').press('Enter');
  await page.waitForURL(/two_factor/);
  // A code from the seconds around a change of period can miss, so it may take two.
  for (let attempt = 0; attempt < 3 && !done; attempt += 1) {
    await page.locator('input[name=passcode]').fill(await freshCode(person.login, person.code));
    await page.locator('input[name=passcode]').press('Enter');
    await Promise.race([through, new Promise((resolve) => setTimeout(resolve, waits(8000)))]);
  }
  await through;
}

// `person`: who signs in, the seeded account where none is given.
export async function signIn({ context, page, watch }, site, person = seeded(site)) {
  const button = page.getByRole('button', { name: /Forgejo/ });
  await button.waitFor();
  // Safari opened no popup for a click right after a load (ADR 0007).
  await page.waitForTimeout(1000);
  const [popup] = await Promise.all([context.waitForEvent('page'), button.click()]);
  watch(popup);
  await throughForgejo(popup, site, popup.waitForEvent('close', { timeout: 120_000 }), person);
}
