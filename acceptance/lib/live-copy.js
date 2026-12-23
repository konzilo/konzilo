// The live copy the suite runs against, in place of a site of its own in Compose on this machine
// (ADR 0014): a site already installed on a server, over HTTPS, with its own certificates, which
// whoever runs the suite made for it and removes after it. The environment names it by one file,
// KONZILO_LIVE_COPY, as JSON, and nothing in the suite names one by default:
//
//   name       the site's name
//   origins    its hosts, `site`, `admin`, `git` and `preview`, each an https:// origin
//   mailbox    the page of the mailbox its mail lands in, as an Admin's *Mail* page has it sent there
//              (ADR 0045), at this machine's loopback, which a tunnel brings here
//   asOperator the command, an argument each, that runs one more argument, a line of shell, on the
//              server as its operator, such as ssh and where to
//   compose    the line of shell that runs Compose for the site there, before Compose's arguments
//   password   the password the suite gives the people it adds there
//   address    where the hosts' names lead, where this machine is not to look them up
//   roots      the files of the roots its certificates are checked against, where its CA is none
//              that every system trusts
//   browsers   the address of Playwright's server whose browsers the suite drives, where they are
//              not this machine's
//
// A copy one of whose hosts is not over https:// is refused, so that no run against a server says
// that HTTPS works where it was never asked.

import { readFileSync } from 'node:fs';

import { isLocalName, isLocalOrigin } from '../../src/local-names.js';

const HOSTS = ['site', 'admin', 'git', 'preview'];

const isText = (value) => typeof value === 'string' && value.trim() !== '';
const isTexts = (value) => Array.isArray(value) && value.length > 0 && value.every(isText);

const FIELDS = {
  name: [isText, 'the site\'s name'],
  mailbox: [isLocalOrigin, 'the mailbox\'s page at this machine\'s loopback, http://127.0.0.1:<port>'],
  asOperator: [isTexts, 'a list, the command that runs a line of shell on the server and its arguments'],
  compose: [isText, 'the line of shell that runs Compose for the site on the server'],
  password: [isText, 'the password of the people the suite adds'],
  address: [(value) => value === undefined || isText(value), 'an address, or none'],
  roots: [(value) => value === undefined || isTexts(value), 'a list of certificates\' files, or none'],
  browsers: [(value) => value === undefined || (URL.canParse(value) && new URL(value).protocol === 'ws:' && isLocalName(new URL(value).hostname)), 'Playwright\'s server at this machine\'s loopback, ws://127.0.0.1:<port>/, or none'],
};

// The live copy `environment` names, as its file gives it, or null where it names none. Throws,
// naming the setting and the field, where the file is none, or says what no live copy is.
export function liveCopyOf(environment = process.env) {
  const file = environment.KONZILO_LIVE_COPY;
  if (!file) return null;
  const refuse = (why) => {
    throw new Error(`KONZILO_LIVE_COPY names ${file}: ${why}`);
  };
  let copy;
  try {
    copy = JSON.parse(readFileSync(file, 'utf8'));
  } catch (error) {
    refuse(`it cannot be read as JSON: ${error.message}`);
  }
  for (const host of HOSTS) {
    const origin = copy?.origins?.[host];
    if (!URL.canParse(origin) || new URL(origin).protocol !== 'https:' || new URL(origin).origin !== origin) refuse(`its host ${host} is an https:// origin, and nothing after it, so that every host of a live copy is asked over HTTPS; it says ${JSON.stringify(origin) ?? 'none'}`);
  }
  for (const [field, [holds, what]] of Object.entries(FIELDS)) {
    if (!holds(copy[field])) refuse(`its ${field} is ${what}`);
  }
  return Object.freeze(copy);
}

// Where a server says that it is a throwaway one, and of what site: whoever made it for a run writes
// there, as JSON, the site's name and its origins, as the copy's file gives them. The suite makes
// people, posts, rules and menus and takes them away, so no site without it is ever touched
// (live-site.js), whatever a file somebody wrote by hand names.
export const THROWAWAY = '/etc/konzilo-throwaway.json';

// The live copy this process runs against, or null.
export const liveCopy = liveCopyOf();

// Why a test is skipped on the live copy `copy`, for its `skip`, where it needs the machine the
// site runs on for `reason`: Docker, the site's files, a clock or a setting of its own; false
// where there is no live copy, and it runs.
export function machineNeeded(reason, copy = liveCopy) {
  if (!isText(reason)) throw new Error('a test that needs the machine says the reason');
  return copy === null ? false : `needs the machine: ${reason}`;
}

// Whether a browser may ask for `url`, a URL, at `site`, as makeSite() gives it: on a live copy
// what is at one of its own hosts, over HTTPS alone, and on a local one what is at any local name,
// as it goes by any, or at its own hosts; and on both what is no address on the network.
export function opensOn(site) {
  const { mail, ...hosts } = site.origin;
  if (site.live) {
    const own = new Set(Object.values(hosts));
    return (url) => !/^(?:http|ws)s?:$/.test(url.protocol) || own.has(url.origin);
  }
  const own = new Set([...Object.values(hosts), ...(mail ? [mail] : [])].map((origin) => new URL(origin).hostname));
  return (url) => isLocalName(url.hostname) || own.has(url.hostname) || !url.protocol.startsWith('http');
}
