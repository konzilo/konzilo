// Where each of a site's programs finds its peers and its own folders (ADR 0002), and how long the
// builder waits for a command of a build (ADR 0031): settings, each with what Compose arranges as
// its default, so that Compose sets none of them, while a hosting layer or a site may arrange the
// same programs otherwise, on other machines or several in one container. compose/README.md lists
// them, under What another arrangement sets, with the folders and ports that no setting moves,
// which arrangement-fixed.js lists beside this.

import { posix } from 'node:path';

import { HOST } from './checks.js';

// Each setting by its name, with its default: a peer address, where a program reaches Forgejo,
// Typesense, the service's two roles, the live preview or the web server's own word on whether the
// programs behind it answer inside the site's network, as an origin;
// where the service reaches a local copy's mailbox by SMTP, as a host and a port;
// a program's own folders; the address the service's roles listen on, every address where none is
// given; and how long the builder waits for the intake, the site's build or its search documents
// before it stops it, in whole seconds or minutes.
export const ARRANGEMENT = Object.freeze({
  KONZILO_PEER_FORGEJO: 'http://forgejo:3000',
  KONZILO_PEER_TYPESENSE: 'http://typesense:8108',
  KONZILO_PEER_EDITORS: 'http://editors:4100',
  KONZILO_PEER_VISITORS: 'http://visitors:4200',
  KONZILO_PEER_PREVIEW: 'http://127.0.0.1:4000',
  KONZILO_PEER_WEB: 'http://web:2082',
  KONZILO_PEER_MAILBOX: 'mailbox:1025',
  KONZILO_FOLDER_SECRET: '/secret',
  KONZILO_FOLDER_WORK: '/work',
  KONZILO_LISTEN: null,
  KONZILO_COMMAND_TIME_LIMIT: '10m',
});

// An origin and nothing more, as the web server takes an upstream: a scheme, a host and a port.
const ORIGIN = /^https?:\/\/[^/?#@\s]+$/;

const peer = (name, value) => {
  if (!ORIGIN.test(value) || !URL.canParse(value)) throw new Error(`${name} is "${value}", which is no origin, such as ${ARRANGEMENT[name]}`);
  return value;
};

// A host, as an Admin names an SMTP server on the *Mail* page (HOST), a colon, and a port.
const hostAndPort = (name, value) => {
  const [, host, port] = /^([^:]*):([1-9]\d{0,4})$/.exec(value) ?? [];
  if (host === undefined || !HOST.test(host) || Number(port) > 65_535) throw new Error(`${name} is "${value}", which is no host and port, such as ${ARRANGEMENT[name]}`);
  return Object.freeze({ host, port: Number(port) });
};

const folder = (name, value) => {
  if (!posix.isAbsolute(value)) throw new Error(`${name} is "${value}", which is no absolute folder, such as ${ARRANGEMENT[name]}`);
  return value;
};

// A time limit in milliseconds, from whole seconds or minutes, such as 90s or 10m. A timer holds no
// more than 2^31 - 1 milliseconds, and one set longer runs out at once.
const LONGEST = 2 ** 31 - 1;
const timeLimit = (name, value) => {
  const [, count, unit] = /^([1-9]\d*)([sm])$/.exec(value) ?? [];
  const limit = count === undefined ? NaN : Number(count) * (unit === 'm' ? 60_000 : 1_000);
  if (!(limit <= LONGEST)) throw new Error(`${name} is "${value}", which is no whole number of seconds or minutes the builder can wait, such as ${ARRANGEMENT[name]} or 90s`);
  return limit;
};

const settingIn = (environment, name) => environment[name] || ARRANGEMENT[name];

// The settings as `environment` gives them, each in its default's place where it gives none or
// an empty one, but the time limit, which the builder alone reads (commandTimeLimit()), and the
// mailbox's address, which only a local copy with a mailbox reads (mailboxPeer()), so that the
// others start whatever they hold. Throws, naming the setting, where one is not what it may be.
export function arrangement(environment = process.env) {
  const setting = (name) => settingIn(environment, name);
  return {
    forgejo: peer('KONZILO_PEER_FORGEJO', setting('KONZILO_PEER_FORGEJO')),
    typesense: peer('KONZILO_PEER_TYPESENSE', setting('KONZILO_PEER_TYPESENSE')),
    editors: peer('KONZILO_PEER_EDITORS', setting('KONZILO_PEER_EDITORS')),
    visitors: peer('KONZILO_PEER_VISITORS', setting('KONZILO_PEER_VISITORS')),
    preview: peer('KONZILO_PEER_PREVIEW', setting('KONZILO_PEER_PREVIEW')),
    web: peer('KONZILO_PEER_WEB', setting('KONZILO_PEER_WEB')),
    secrets: folder('KONZILO_FOLDER_SECRET', setting('KONZILO_FOLDER_SECRET')),
    work: folder('KONZILO_FOLDER_WORK', setting('KONZILO_FOLDER_WORK')),
    listen: setting('KONZILO_LISTEN'),
  };
}

// How long the builder waits for a command of a build, in milliseconds, as `environment` gives
// it, read as the builder starts. Throws, naming the setting, where it is not what it may be.
export const commandTimeLimit = (environment = process.env) => timeLimit('KONZILO_COMMAND_TIME_LIMIT', settingIn(environment, 'KONZILO_COMMAND_TIME_LIMIT'));

// Where the service reaches a local copy's mailbox by SMTP, { host, port }, as `environment` gives
// it, read only where the copy has a mailbox, as the service's role for editors starts; a server has
// none, and never reaches it. Throws, naming the setting, where it is not what it may be.
export const mailboxPeer = (environment = process.env) => hostAndPort('KONZILO_PEER_MAILBOX', settingIn(environment, 'KONZILO_PEER_MAILBOX'));
