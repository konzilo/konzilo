// The window the editor's sign-in opened, loaded at the editor's address again while the sign-in
// waits, as the link beside a recovery key leads it once a second factor is set up (ADR 0007).
// Sveltia would start the whole editor in it only to send it on to Forgejo, and an engine then
// reports what the editor was still at work on as the window left: WebKit the reads of what the
// editor made in memory, which it refuses once the page goes, Firefox the fetches it stops. So
// it goes on at once, as Sveltia's own start would send it, to the address Sveltia keeps for the
// sign-in that waits, with Sveltia's mark in its session storage, and the editor starts in it no
// further: the page's script, main.js, asks this before it loads the editor.
//
// Only that window: one named as Sveltia names it, opened by the editor's own origin, with no code
// or error from Forgejo yet, which Sveltia takes itself, and a sign-in waiting that leads to
// Forgejo's authorisation.

const WAITING = 'sveltia-cms.auth';
const MARK = 'sveltia-cms.auth-popup';

// Whether `window` was sent on.
export function handOn(window) {
  try {
    if (window.name !== 'auth' || !window.opener || window.opener.origin !== window.location.origin) return false;
  } catch {
    return false;
  }
  const search = new URLSearchParams(window.location.search);
  if (search.has('code') || search.has('error')) return false;
  let waiting;
  try {
    waiting = JSON.parse(window.localStorage.getItem(WAITING));
  } catch {
    return false;
  }
  const to = waiting?.realAuthURL;
  if (typeof to !== 'string' || !URL.canParse(to) || !new URL(to).pathname.endsWith('/login/oauth/authorize')) return false;
  try {
    window.sessionStorage.setItem(MARK, waiting.csrfToken);
  } catch {
    // Sveltia goes on without it where the opener is still there, as it is here.
  }
  window.location.replace(to);
  return true;
}

export const handedOn = typeof window === 'object' && handOn(window);
