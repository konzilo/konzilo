// Where each of a site's programs finds its peers and its own folders (ADR 0002): settings, each
// with what Compose arranges as its default, so that Compose sets none of them, while a hosting
// layer or a site may arrange the same programs otherwise.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { arrangement, commandTimeLimit, mailboxPeer } from '../src/arrangement.js';
import { localMailbox } from '../src/service/local-mailbox.js';
import { checkMailSettings } from '../src/service/mail-settings.js';

test('gives what Compose arranges where nothing is set', () => {
  assert.deepEqual(arrangement({}), {
    forgejo: 'http://forgejo:3000',
    typesense: 'http://typesense:8108',
    editors: 'http://editors:4100',
    visitors: 'http://visitors:4200',
    preview: 'http://127.0.0.1:4000',
    web: 'http://web:2082',
    secrets: '/secret',
    work: '/work',
    listen: null,
  });
  assert.equal(commandTimeLimit({}), 600_000);
});

// One container, say, with every peer on the loopback and each program's folders of its own.
test('takes each setting where it is given, and leaves the others as they were', () => {
  const compose = arrangement({});
  for (const [name, value, key] of [
    ['KONZILO_PEER_FORGEJO', 'http://127.0.0.1:3000', 'forgejo'],
    ['KONZILO_PEER_TYPESENSE', 'http://127.0.0.1:8108', 'typesense'],
    ['KONZILO_PEER_EDITORS', 'http://127.0.0.1:4100', 'editors'],
    ['KONZILO_PEER_VISITORS', 'http://127.0.0.1:4200', 'visitors'],
    ['KONZILO_PEER_PREVIEW', 'https://preview.internal:8443', 'preview'],
    ['KONZILO_PEER_WEB', 'http://127.0.0.1:2082', 'web'],
    ['KONZILO_FOLDER_SECRET', '/builder-secret', 'secrets'],
    ['KONZILO_FOLDER_WORK', '/var/lib/konzilo/builder-work', 'work'],
    ['KONZILO_LISTEN', '127.0.0.1', 'listen'],
  ]) {
    assert.deepEqual(arrangement({ [name]: value }), { ...compose, [key]: value }, name);
  }
});

// How long the builder waits for a command of a build before it stops it (ADR 0031), in whole
// seconds or minutes, as ten minutes is said by default.
test('takes the builder\'s time limit in whole seconds or minutes', () => {
  for (const [value, limit] of [['90s', 90_000], ['1s', 1_000], ['15m', 900_000], ['1m', 60_000], ['600s', 600_000]]) {
    assert.equal(commandTimeLimit({ KONZILO_COMMAND_TIME_LIMIT: value }), limit, value);
  }
});

// A limit the builder cannot keep would stop every command at once, or never.
test('refuses a time limit that is not a positive whole number of seconds or minutes, naming the setting', () => {
  for (const value of ['10', '0m', '0s', '-5m', '1.5m', '10 m', '10min', '1h', 'm', 'ten minutes', '99999999m']) {
    assert.throws(() => commandTimeLimit({ KONZILO_COMMAND_TIME_LIMIT: value }), /^Error: KONZILO_COMMAND_TIME_LIMIT is ".*", which is no whole number of seconds or minutes the builder can wait, such as 10m or 90s$/, value);
  }
});

// Only the builder waits for a command, so only the builder reads the limit, and the service
// and the live preview, which read the same arrangement, start whatever it holds.
test('leaves the time limit to the builder, so that the service and the preview start with one it refuses', () => {
  assert.deepEqual(arrangement({ KONZILO_COMMAND_TIME_LIMIT: 'ten minutes' }), arrangement({}));
});

// Where the service reaches a local copy's mailbox by SMTP (ADR 0003): where Compose puts it unless
// another arrangement names it, such as one container with every program on the loopback.
test('takes the mailbox\'s address as a host and a port, where Compose puts it unless one is given', () => {
  assert.deepEqual(mailboxPeer({}), { host: 'mailbox', port: 1025 });
  assert.deepEqual(mailboxPeer({ KONZILO_PEER_MAILBOX: '' }), { host: 'mailbox', port: 1025 });
  for (const [value, host, port] of [['127.0.0.1:1025', '127.0.0.1', 1025], ['mail.internal:2525', 'mail.internal', 2525], ['localhost:65535', 'localhost', 65535]]) {
    assert.deepEqual(mailboxPeer({ KONZILO_PEER_MAILBOX: value }), { host, port }, value);
  }
});

// A local copy's mailbox is read from the environment alone, its page's address and where it takes
// mail, the process's where none is given, as each of the arrangement's settings is.
test('reads a local copy\'s mailbox from the environment, the process\'s where none is given', () => {
  const mailbox = localMailbox({ KONZILO_LOCAL_MAILBOX: ' http://localhost:20005 ', KONZILO_PEER_MAILBOX: '127.0.0.1:2525' });
  assert.equal(mailbox.page, 'http://localhost:20005');
  assert.deepEqual({ host: mailbox.start.smtp.host, port: mailbox.start.smtp.port }, { host: '127.0.0.1', port: 2525 });
  assert.equal(localMailbox({}), null, 'none where Compose names no page');
  assert.equal(localMailbox({ KONZILO_LOCAL_MAILBOX: '' }), null, 'none where it names an empty one');
  const kept = { page: process.env.KONZILO_LOCAL_MAILBOX, peer: process.env.KONZILO_PEER_MAILBOX };
  try {
    process.env.KONZILO_LOCAL_MAILBOX = 'http://localhost:20006';
    process.env.KONZILO_PEER_MAILBOX = 'mail.internal:2526';
    assert.equal(localMailbox().page, 'http://localhost:20006');
    assert.deepEqual(mailboxPeer(), { host: 'mail.internal', port: 2526 });
    assert.equal(localMailbox().start.smtp.host, 'mail.internal');
  } finally {
    for (const [name, value] of [['KONZILO_LOCAL_MAILBOX', kept.page], ['KONZILO_PEER_MAILBOX', kept.peer]]) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
});

// The address goes into the forms' mail settings, which name a host as an Admin names one on the
// Mail page, and a port, and nothing more.
test('refuses a mailbox\'s address that is no host and port, naming the setting, and only where a local copy has a mailbox', () => {
  for (const value of ['mailbox', 'mailbox:', ':1025', 'mailbox:0', 'mailbox:65536', 'mailbox:01025', 'smtp://mailbox:1025', 'mailbox:1025/', 'some one:1025', '[::1]:1025', 'mailbox:1025:1', '-mailbox:1025']) {
    assert.throws(() => mailboxPeer({ KONZILO_PEER_MAILBOX: value }), /^Error: KONZILO_PEER_MAILBOX is ".*", which is no host and port, such as mailbox:1025$/, value);
    assert.throws(() => localMailbox({ KONZILO_LOCAL_MAILBOX: 'http://localhost:20005', KONZILO_PEER_MAILBOX: value }), /KONZILO_PEER_MAILBOX/, value);
    assert.equal(localMailbox({ KONZILO_PEER_MAILBOX: value }), null, `a copy with no mailbox starts with ${value}`);
  }
});

// The mailbox's host is a host as an Admin names an SMTP server on the Mail page, and the one is
// taken where the other is.
test('takes as the mailbox\'s host what the Mail page takes as an SMTP server\'s, and no other', () => {
  const store = { setting: () => null, formSettings: () => ({}) };
  const label = (length) => 'a'.repeat(length);
  for (const host of ['mailbox', 'MAILBOX', '127.0.0.1', 'mail.internal', 'a-b.c-d', `${label(63)}.example`, `${label(64)}.example`, '-mailbox', 'mailbox-', 'mail..box', '.mailbox', 'mailbox.', 'mail_box', 'mail box', `${[label(63), label(63), label(63), label(61)].join('.')}`, `${[label(63), label(63), label(63), label(62)].join('.')}`]) {
    const { problems } = checkMailSettings({ adapter: 'smtp', smtp: { host, port: 1025, security: 'none', sender: 'konzilo@localhost.invalid' } }, { store, forms: {} });
    const taken = problems === undefined;
    if (taken) assert.deepEqual(mailboxPeer({ KONZILO_PEER_MAILBOX: `${host}:1025` }), { host, port: 1025 }, host);
    else assert.throws(() => mailboxPeer({ KONZILO_PEER_MAILBOX: `${host}:1025` }), /no host and port/, host);
  }
});

// A server has no mailbox, so the service's role for visitors, the builder, the preview and the
// others never read the address, and start whatever it holds.
test('leaves the mailbox\'s address to a local copy with a mailbox, so that a program starts with one it refuses', () => {
  assert.deepEqual(arrangement({ KONZILO_PEER_MAILBOX: 'no address' }), arrangement({}));
});

test('reads an empty setting as none, as Compose reads one', () => {
  assert.deepEqual(arrangement({ KONZILO_PEER_FORGEJO: '', KONZILO_FOLDER_WORK: '', KONZILO_LISTEN: '' }), arrangement({}));
  assert.equal(commandTimeLimit({ KONZILO_COMMAND_TIME_LIMIT: '' }), commandTimeLimit({}));
});

// A peer's address goes into addresses, a Git remote and the web server's configuration, which
// takes an origin and nothing more, and a folder is joined to the names in it.
test('refuses a peer that is not an origin, and a folder that is not absolute, naming the setting', () => {
  for (const [name, value] of [
    ['KONZILO_PEER_FORGEJO', 'forgejo:3000'],
    ['KONZILO_PEER_FORGEJO', 'http://forgejo:3000/'],
    ['KONZILO_PEER_TYPESENSE', 'http://typesense:8108/collections'],
    ['KONZILO_PEER_EDITORS', 'ftp://editors:4100'],
    ['KONZILO_PEER_VISITORS', 'http://someone:secret@visitors:4200'],
    ['KONZILO_PEER_PREVIEW', 'http://127.0.0.1:4000?x'],
    ['KONZILO_PEER_PREVIEW', 'http://127.0.0.1 :4000'],
    ['KONZILO_FOLDER_SECRET', 'secret'],
    ['KONZILO_FOLDER_WORK', './work'],
  ]) {
    assert.throws(() => arrangement({ [name]: value }), new RegExp(name), `${name}=${value}`);
  }
  assert.equal(arrangement({ KONZILO_PEER_FORGEJO: 'http://[::1]:3000' }).forgejo, 'http://[::1]:3000');
});

test('reads the environment it runs in where it is given none', () => {
  const before = process.env.KONZILO_PEER_TYPESENSE;
  process.env.KONZILO_PEER_TYPESENSE = 'http://127.0.0.1:8108';
  try {
    assert.equal(arrangement().typesense, 'http://127.0.0.1:8108');
  } finally {
    if (before === undefined) delete process.env.KONZILO_PEER_TYPESENSE;
    else process.env.KONZILO_PEER_TYPESENSE = before;
  }
});
