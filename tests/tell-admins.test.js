// How an update's mail reaches the site's Admins (ADR 0013): through the SMTP server Forgejo sends
// its own mail by, as the server's settings name it, to the addresses Forgejo has for them, else to
// those it named last, else, where that is allowed, to the first Admin's, which the settings name.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { isUnreached, mailServerOf, tellAdmins } from '../src/update/tell-admins.js';
import { smtpServer } from './lib/smtp-server.js';

const SETTINGS = { KONZILO_FORGEJO_MAIL: 'true', KONZILO_FORGEJO_MAIL_FROM: 'konzilo@example.org', KONZILO_FORGEJO_SMTP_ADDR: 'smtp.example.org' };
const smtpOf = (given) => mailServerOf({ ...SETTINGS, ...given })?.smtp;

test('names the server, its port and how it is encrypted as Forgejo reads the same settings', () => {
  assert.deepEqual(mailServerOf({ ...SETTINGS, KONZILO_FORGEJO_MAIL_PROTOCOL: 'smtp+starttls', KONZILO_FORGEJO_SMTP_USER: 'konzilo', KONZILO_FORGEJO_SMTP_PASSWORD_FILE: '/srv/konzilo/secrets/forgejo-smtp-password' }), {
    from: 'konzilo@example.org',
    smtp: { host: 'smtp.example.org', port: 587, security: 'starttls', username: 'konzilo' },
    passwordFile: '/srv/konzilo/secrets/forgejo-smtp-password',
  });
  assert.deepEqual(smtpOf({ KONZILO_FORGEJO_MAIL_PROTOCOL: 'smtps' }), { host: 'smtp.example.org', port: 465, security: 'tls', username: '' });
  assert.deepEqual(smtpOf({ KONZILO_FORGEJO_MAIL_PROTOCOL: 'smtp' }), { host: 'smtp.example.org', port: 25, security: 'none', username: '' });
  assert.deepEqual(smtpOf({ KONZILO_FORGEJO_MAIL_PROTOCOL: 'smtp', KONZILO_FORGEJO_SMTP_PORT: '1025' }), { host: 'smtp.example.org', port: 1025, security: 'none', username: '' });
  // With no protocol, by the port, and else encrypted.
  assert.deepEqual(['25', '465', '587', '2525', ''].map((port) => [smtpOf({ KONZILO_FORGEJO_SMTP_PORT: port })].map(({ port: at, security }) => `${at} ${security}`)[0]), ['25 none', '465 tls', '587 starttls', '2525 tls', '465 tls']);
});

test('takes the address alone of a sender with a name, and names none where the site sends no mail', () => {
  assert.equal(mailServerOf({ ...SETTINGS, KONZILO_FORGEJO_MAIL_FROM: '"The site" <konzilo@example.org>' }).from, 'konzilo@example.org');
  for (const none of [{ KONZILO_FORGEJO_MAIL: 'false' }, { KONZILO_FORGEJO_MAIL: '' }, { KONZILO_FORGEJO_SMTP_ADDR: '' }]) assert.equal(mailServerOf({ ...SETTINGS, ...none }), null);
});

const MAIL = { subject: 'example.org kör nu Konzilo 1.4.3', text: 'Servern har uppdaterat example.org.\n', language: 'sv' };
const people = (...addresses) => ({ adminAddresses: async () => addresses });
const silent = { adminAddresses: async () => { throw new Error('fetch failed'); } };

test('sends one mail to every Admin, and says who they are', async (t) => {
  const server = await smtpServer();
  t.after(() => server.close());
  const smtp = { host: '127.0.0.1', port: server.port, security: 'none', username: '' };
  const given = { mail: MAIL, from: 'konzilo@example.org', smtp, date: new Date('2026-12-23T03:10:00Z') };
  assert.deepEqual(await tellAdmins({ ...given, accounts: people('anna@example.org', 'adam@example.org') }), { addresses: ['anna@example.org', 'adam@example.org'], asked: true, refused: [], later: [] });
  const [{ from, to, data }] = server.received;
  assert.equal(server.received.length, 1);
  assert.deepEqual([from, to], ['konzilo@example.org', ['anna@example.org', 'adam@example.org']]);
  assert.match(data, /^Content-Language: sv$/m);
  assert.equal(Buffer.from(data.split('\r\n\r\n')[1], 'base64').toString(), 'Servern har uppdaterat example.org.\r\n');

  // Where Forgejo does not answer, to those known before, else to the first Admin, where one is given.
  assert.equal((await tellAdmins({ ...given, accounts: silent, known: ['anna@example.org'], first: 'first@example.org' })).asked, false);
  await tellAdmins({ ...given, accounts: silent, first: 'first@example.org' });
  // And to some alone, whoever the Admins are.
  await tellAdmins({ ...given, accounts: people('anna@example.org', 'adam@example.org'), only: ['adam@example.org'] });
  assert.deepEqual(server.received.slice(1).map((one) => one.to), [['anna@example.org'], ['first@example.org'], ['adam@example.org']]);
});

test('says why where there is nobody to tell, or the server takes none of them, and sends nothing where it is only asked who they are', async (t) => {
  const server = await smtpServer({ refuse: ['anna@example.org'] });
  t.after(() => server.close());
  const given = { from: 'konzilo@example.org', smtp: { host: '127.0.0.1', port: server.port, security: 'none', username: '' } };
  await assert.rejects(tellAdmins({ ...given, mail: MAIL, accounts: silent }), /no Admin of the site is known to mail, since Forgejo did not say who they are: fetch failed/);
  await assert.rejects(tellAdmins({ ...given, mail: MAIL, accounts: people('anna@example.org') }), /anna@example\.org|recipient/);
  assert.deepEqual(await tellAdmins({ accounts: people('anna@example.org') }), { addresses: ['anna@example.org'], asked: true, refused: [], later: [] });
  assert.equal(server.received.length, 0);
});

test('says whom the mail server put off for the moment, apart from whom it refused', async (t) => {
  const server = await smtpServer({ refuse: ['adam@example.org'], answer: (line) => (/^RCPT TO:<berit/.test(line) ? '451 4.7.1 Greylisted, try again later' : null) });
  t.after(() => server.close());
  const told = await tellAdmins({ mail: MAIL, from: 'konzilo@example.org', smtp: { host: '127.0.0.1', port: server.port, security: 'none', username: '' }, accounts: people('adam@example.org', 'anna@example.org', 'berit@example.org') });
  assert.deepEqual([told.refused, told.later], [['adam@example.org', 'berit@example.org'], ['berit@example.org']]);
  assert.deepEqual(server.received.map(({ to }) => to), [['anna@example.org']]);
});

test('tells a mail server that takes no mail at all, as where it does not answer, from one that refuses a mail or whom it is to', async (t) => {
  const refusing = await smtpServer({ refuse: ['anna@example.org'] });
  const closing = await smtpServer({ answer: (line) => (/^EHLO/.test(line) ? '421 4.3.2 Not now' : null) });
  t.after(() => Promise.all([refusing.close(), closing.close()]));
  const errorOf = (port, accounts = people('anna@example.org')) => tellAdmins({ mail: MAIL, from: 'konzilo@example.org', smtp: { host: '127.0.0.1', port, security: 'none', username: '' }, accounts }).then(() => null, isUnreached);
  // Port 1 is nobody's.
  assert.deepEqual([await errorOf(1), await errorOf(closing.port), await errorOf(refusing.port), await errorOf(refusing.port, silent)], [true, true, false, false]);
});
