// How an update's mail reaches the site's Admins (ADR 0013): in a container of the accounts' service,
// whose credential tells who they are, from the server's own settings for Forgejo's mail, which every
// server that sends any has, rather than the ones an Admin sets on the *Mail* page, which are the
// forms' and which the update could not count on.

import { mimeMessage } from '../service/mail-delivery.js';
import { MailFailure, SECURITIES, sendBySmtp } from '../service/smtp.js';

// How each protocol Forgejo's setting names encrypts, and what it takes a port for where the settings
// name no protocol, any other port encrypted from the first byte, as Forgejo itself does.
const PROTOCOLS = { smtp: 'none', smtps: 'tls', 'smtp+starttls': 'starttls' };
const BY_PORT = { 25: 'none', 465: 'tls', 587: 'starttls' };

// The mail server the server's settings `settings`, KEY to value, name for Forgejo's mail: { from,
// smtp, passwordFile }, `from` the sender's address alone, `smtp` { host, port, security, username }
// as sendBySmtp() takes them, `passwordFile` the password's file on the server, or null; or null where
// the site sends no mail.
export function mailServerOf(settings) {
  const given = (name) => settings[`KONZILO_FORGEJO_${name}`]?.trim() ?? '';
  const host = given('SMTP_ADDR');
  if (given('MAIL') !== 'true' || !host) return null;
  const port = given('SMTP_PORT');
  const security = PROTOCOLS[given('MAIL_PROTOCOL').toLowerCase()] ?? BY_PORT[port] ?? 'tls';
  const from = given('MAIL_FROM');
  return {
    from: /<([^<>]+)>\s*$/.exec(from)?.[1] ?? from,
    smtp: { host, port: Number(port) || SECURITIES[security], security, username: given('SMTP_USER') },
    passwordFile: given('SMTP_PASSWORD_FILE') || null,
  };
}

// Whether `error`, which a mail was not sent for, is the mail server's, which then takes no other mail
// either, as where it does not answer, rather than about the mail or whom it is to.
export const isUnreached = (error) => error instanceof MailFailure && !['sender', 'recipients', 'message', 'other'].includes(error.kind);

// Sends `mail`, { subject, text, language }, from `from` through `smtp`, as mailServerOf() gives both,
// its password among them, to every Admin of the site, by the addresses `accounts`, forgejoAccounts(),
// has for them, else to `known`, those it named last, else to `first`, the first Admin's by the
// server's settings, who may have left since, where whoever asks gives it; or to `only`, some of them,
// whom an earlier try did not reach: { addresses, asked, refused, later }, whom it went to, whether
// Forgejo named them now, and whom of them the mail server refused, and only put off for the moment
// (smtp.js). With no mail, it only asks who they are. Throws, saying why, where it reached nobody.
export async function tellAdmins({ mail = null, from, smtp, accounts, known = [], only = null, first = '', date = new Date() }) {
  let addresses = only ?? [];
  let silent = '';
  try {
    if (!only) addresses = await accounts.adminAddresses();
  } catch (error) {
    silent = `, since Forgejo did not say who they are: ${error.message}`;
  }
  const asked = !only && addresses.length > 0;
  if (addresses.length === 0) addresses = known.length > 0 ? known : [first].filter(Boolean);
  if (!mail) return { addresses, asked, refused: [], later: [] };
  if (addresses.length === 0) throw new Error(`no Admin of the site is known to mail${silent}`);
  const { refused, later } = await sendBySmtp(smtp, { from, to: addresses, data: mimeMessage({ ...mail, from, to: addresses, date }) });
  return { addresses, asked, refused, later };
}
