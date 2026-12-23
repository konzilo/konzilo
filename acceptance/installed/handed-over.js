// Signing in in a browser whose driver may touch no sign-in form (webdriver.js): Safari. Forgejo's
// form is filled in outside the browser, by its own requests, with both factors, and the session
// that gives is handed over as cookies. The editor's own button, Forgejo's popup, its consent and
// the editor's token are then the browser's, as ever. The form itself is not proved there: the
// suite's WebKit goes through it, against a site in Compose and in the live run (ADR 0014).

import assert from 'node:assert/strict';

import { freshCode, seeded } from '../lib/editor.js';
import { until } from '../lib/waits.js';

// A cookie as a browser is given it, of a `Set-Cookie` header, and whether the header ends it.
function cookieOf(header) {
  const [pair, ...attributes] = header.split(';').map((one) => one.trim());
  const at = pair.indexOf('=');
  const given = new Map(attributes.map((one) => [one.split('=')[0].toLowerCase(), one.split('=')[1] ?? '']));
  return {
    cookie: { name: pair.slice(0, at), value: pair.slice(at + 1), path: given.get('path') ?? '/', httpOnly: given.has('httponly'), secure: given.has('secure'), sameSite: given.get('samesite') ?? 'Lax' },
    over: Number(given.get('max-age') ?? 1) <= 0,
  };
}

// The cookies of a session of Forgejo's at `origin`, signed in as `person`, { login, password,
// code() }, with both factors.
export async function sessionOf(origin, { login, password, code }) {
  const held = new Map();
  const send = async (path, fields) => {
    const answer = await fetch(`${origin}${path}`, {
      redirect: 'manual',
      headers: { cookie: [...held.values()].map(({ name, value }) => `${name}=${value}`).join('; '), ...(fields ? { origin, 'sec-fetch-site': 'same-origin' } : {}) },
      ...(fields ? { method: 'POST', body: new URLSearchParams(fields) } : {}),
    });
    await answer.arrayBuffer();
    for (const { cookie, over } of answer.headers.getSetCookie().map(cookieOf)) {
      if (over) held.delete(cookie.name);
      else held.set(cookie.name, cookie);
    }
    return answer;
  };
  await send('/user/login');
  const first = await send('/user/login', { user_name: login, password });
  if (first.status !== 303 || !first.headers.get('location')?.endsWith('/user/two_factor')) throw new Error(`Forgejo did not sign ${login} in and ask for a second factor: ${first.status}`);
  // A code from the seconds around a change of period can miss, so it may take two.
  let second;
  for (let attempt = 0; attempt < 3 && second?.status !== 303; attempt += 1) second = await send('/user/two_factor', { passcode: await freshCode(login, code) });
  // Whoever is signed in is led on from the form.
  const { status } = await send('/user/login');
  if (second.status !== 303 || status !== 303) throw new Error(`Forgejo took no code of ${login}'s: ${second.status}, and then ${status}`);
  return [...held.values()];
}

// Signs in to the editor of `site` in the session `{ context, page }`, as openSession() gives one,
// as acceptance/lib/editor.js's signIn() does, but with Forgejo's session handed over. A popup that
// shows Forgejo's form all the same ends it at once.
export async function signInHanded({ context, page }, site) {
  const cookies = await sessionOf(site.origin.git, seeded(site));
  // A browser takes a site's cookies on a page of the site's, and this one has no form.
  await page.goto(`${site.origin.git}/api/healthz`);
  await context.addCookies(cookies);
  const held = new Set((await context.cookies()).map(({ name }) => name));
  assert.deepEqual(cookies.filter(({ name }) => !held.has(name)).map(({ name }) => name), [], 'every cookie of the session is taken');

  await page.goto(`${site.origin.site}/admin`);
  const button = page.getByRole('button', { name: /Forgejo/ });
  await button.waitFor();
  // Safari opened no popup for a click right after a load (ADR 0007).
  await page.waitForTimeout(1000);
  const [popup] = await Promise.all([context.waitForEvent('page'), button.click()]);
  await until('Forgejo\'s window to have signed in and closed', async () => {
    const at = await popup.url().catch((error) => {
      if (error.code === 'no such window') return null;
      throw error;
    });
    assert.doesNotMatch(at ?? '', /\/user\//, 'the session handed over is taken, with no form shown');
    return at === null;
  });
}
