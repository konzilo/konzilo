// The pages a share link's own address answers (ADR 0032), in the site's language, since whoever
// follows a link reads them as a visitor does: the page that takes the secret out of the address
// bar and posts it, which loads nothing and runs one script, allowed by its hash; a share link that
// has ended, which says nothing of the draft, and, where its post was published, leads to the
// published page; and a share's build being made, which loads itself again. Each is a heading and
// a sentence, with no image, font or style from elsewhere.

import { createHash } from 'node:crypto';

import { interfaceLanguageTag, text } from '../catalogues.js';
import { UTC } from '../format/time-zone.js';

// Each page by what it says, its texts named whole, so that tests/catalogues.test.js finds them.
export const SHARE_PAGES = Object.freeze({
  opening: { title: 'share.openingTitle', says: 'share.opening' },
  ended: { title: 'share.endedTitle', says: 'share.ended' },
  published: { title: 'share.endedTitle', says: 'share.published' },
  preparing: { title: 'share.preparingTitle', says: 'share.preparing' },
  // A personal link's, each with the forms it shows, posted to the share's own address.
  personal: { title: 'share.personalTitle', says: 'share.personal', forms: ['send'] },
  codeSent: { title: 'share.personalTitle', says: 'share.codeSent', forms: ['code', 'sendAgain'] },
  wrongCode: { title: 'share.personalTitle', says: 'share.wrongCode', forms: ['code', 'sendAgain'] },
  codeSpent: { title: 'share.personalTitle', says: 'share.codeSpent', forms: ['send'] },
  codeNotSent: { title: 'share.personalTitle', says: 'share.codeNotSent', forms: ['send'] },
  tooManyCodes: { title: 'share.personalTitle', says: 'share.tooManyCodes', forms: ['code'] },
  tooManyTries: { title: 'share.personalTitle', says: 'share.tooManyTries', forms: ['code'] },
});

// A number of minutes, `count`, in words of `language`.
export const minutesIn = (language, count) => new Intl.NumberFormat(interfaceLanguageTag(language), { style: 'unit', unit: 'minute', unitDisplay: 'long' }).format(count);

// A personal link's forms, by their names in SHARE_PAGES, in `language`, posted to `action`: one
// that asks for a code, first or anew, and one that takes it.
const FORMS = {
  send: (language) => `<button name="send" value="1">${escaped(text(language, 'share.sendCode'))}</button>`,
  sendAgain: (language) => `<button name="send" value="1">${escaped(text(language, 'share.sendNewCode'))}</button>`,
  code: (language) => `<label for="code">${escaped(text(language, 'share.code'))}</label>
<input id="code" name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6" required autofocus>
<button>${escaped(text(language, 'share.openWithCode'))}</button>`,
};

// The mails a personal link sends its recipient, in the site's language: the link, and a one-time
// code. Neither names the post or holds anything of the draft.
export const SHARE_MAILS = Object.freeze({
  link: { subject: 'share.mail.linkSubject', says: 'share.mail.link' },
  code: { subject: 'share.mail.codeSubject', says: 'share.mail.code' },
});

// The mail `mail` (one of SHARE_MAILS) in `language`, { subject, text }, its placeholders filled
// from `values`, a moment, `ends`, written in `timeZone`, the site's, which it names, since its
// recipient reads it as a visitor does (format/time-zone.js).
export function shareMail(mail, language, values = {}, timeZone = UTC) {
  const tag = interfaceLanguageTag(language);
  const filled = { ...values };
  if (values.ends instanceof Date) filled.ends = `${new Intl.DateTimeFormat(tag, { dateStyle: 'long', timeStyle: 'short', timeZone }).format(values.ends)} ${timeZone}`;
  return { subject: text(language, mail.subject, filled), text: text(language, mail.says, filled) };
}

const STYLE = ':root { color-scheme: light dark; font-family: system-ui, sans-serif; line-height: 1.5; } body { margin: 0; min-height: 100vh; display: grid; place-items: center; padding: 1rem; box-sizing: border-box; } main { max-width: 32rem; } h1 { font-size: 1.375rem; margin: 0 0 0.5rem; } form { display: flex; flex-wrap: wrap; gap: 0.5rem; align-items: center; margin: 1rem 0 0; } label { flex-basis: 100%; } input, button { font: inherit; padding: 0.375rem 0.75rem; } input { width: 8ch; letter-spacing: 0.2em; }';

// The script of the page that opens a link: the secret, which a browser never sends, taken out of
// the address bar at once, so that it stays in no history, and posted to the same address, whose
// answer sets the share's cookie and leads on.
const OPENING = "const s=location.hash.slice(1);history.replaceState(null,'',location.pathname);if(/^[A-Za-z0-9_-]{43}$/.test(s)){const f=document.createElement('form');f.method='post';f.action=location.pathname;const i=document.createElement('input');i.type='hidden';i.name='secret';i.value=s;f.append(i);document.body.append(f);f.submit();}";

const hashOf = (code) => `'sha256-${createHash('sha256').update(code).digest('base64')}'`;

// The policy of every page here: nothing loaded, its style and the one script allowed by their
// hashes, a form sent to this host alone, and no frame.
export const SHARE_PAGE_POLICY = `default-src 'none'; style-src ${hashOf(STYLE)}; script-src ${hashOf(OPENING)}; form-action 'self'; base-uri 'none'; frame-ancestors 'none'`;

const escaped = (value) => String(value).replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);

// The page `page` (one of SHARE_PAGES) in `language`, its text's placeholders filled from
// `values`, with a link to `to` where it is given, which loads itself again every `refresh` seconds
// where that is given, and whose forms post to `action`.
export function sharePage(page, language, { to = null, refresh = null, action = null, values = {} } = {}) {
  const title = text(language, page.title);
  return `<!doctype html>
<html lang="${escaped(interfaceLanguageTag(language))}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<meta name="referrer" content="no-referrer">
${refresh === null ? '' : `<meta http-equiv="refresh" content="${Number(refresh)}">\n`}<title>${escaped(title)}</title>
<style>${STYLE}</style>
</head>
<body>
<main>
<h1>${escaped(title)}</h1>
<p>${escaped(text(language, page.says, values))}</p>
${to === null ? '' : `<p><a href="${escaped(to)}">${escaped(text(language, 'share.publishedLink'))}</a></p>\n`}${(page.forms ?? []).map((form) => `<form method="post" action="${escaped(action)}">\n${FORMS[form](language)}\n</form>\n`).join('')}</main>
${page === SHARE_PAGES.opening ? `<script>${OPENING}</script>\n` : ''}</body>
</html>
`;
}
