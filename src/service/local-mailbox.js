// A local copy's mailbox (ADR 0003): Mailpit, a service of its own in Compose, which a local copy's
// settings start and a server never does. It takes every mail sent to it by SMTP, the forms' and
// Forgejo's alike, keeps each, sends none on, and shows them on a page of its own. The service is
// told the address of that page where the copy has one, and sends the forms' mail there until an
// Admin keeps settings of their own on the *Mail* page.

import { mailboxPeer } from '../arrangement.js';

// The sender of the forms' mail it starts with: a name that reaches no one (RFC 6761), as
// Forgejo's own is in Compose.
export const MAILBOX_SENDER = 'konzilo@localhost.invalid';

// An origin and nothing more: a scheme, a host and a port.
const ORIGIN = /^https?:\/\/[^/?#@\s]+$/;

// The local mailbox from the address of its page, as Compose gives it, or null where there is
// none, or where what is given is no origin: { page, start, receives(smtp) }, `start` the mail
// settings a site has before an Admin keeps any, as mail.js keeps them, and `receives(smtp)`
// whether SMTP settings, { host, port }, name the mailbox. It takes mail where the arrangement in
// `environment` says (mailboxPeer()), `mailbox:1025` in Compose, by plain SMTP with no password, as
// a relay in the same network is reached; that setting is read only where there is a mailbox, and
// one that is no host and port throws, naming it.
export function localMailbox(page, environment = {}) {
  if (typeof page !== 'string' || !ORIGIN.test(page.trim()) || !URL.canParse(page.trim())) return null;
  const { host, port } = mailboxPeer(environment);
  return Object.freeze({
    page: page.trim(),
    start: Object.freeze({ adapter: 'smtp', smtp: Object.freeze({ host, port, security: 'none', username: '', password: '', sender: MAILBOX_SENDER }) }),
    receives: (smtp) => smtp !== null && typeof smtp === 'object' && smtp.host === host && Number(smtp.port) === port,
  });
}
