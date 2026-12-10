// What the *Addresses not found* page asks of the service and of Forgejo (ADR 0040): the addresses
// visitors asked for in vain, as the service counts them, one hidden, and a rule made for one.
// *Redirect…* and *Answer 410* add the rule to the source's redirects.json by the editor's one
// save of the redirect rules, which the *Redirects* page makes too (rules-save.js, ADR 0036): one
// commit made through Forgejo's API with what Sveltia signed in with, checked first as the intake
// checks it, and made again from the file as it then is where another commit came first. It holds
// no React.

import { saveRules } from '../rules-save.js';
import { askAsAdmin, fetching } from '../service.js';
import { adminPathAt } from '../../format/admin-path.js';
import { isSource, keyOf, reservedBy } from '../../format/redirects.js';
import { isPattern } from '../../format/patterns.js';

const NOT_FOUND = '/_konzilo/not-found';
// A redirect made from the log leads on for good, as an old address does.
const REDIRECT = 301;
const GONE = 410;

// What the service answers, as the page takes it: { addresses }, { adminOnly } for one who may write
// and is no Admin, or null where it cannot be told.
const listedBy = (path, init, { credential, ask }) => askAsAdmin(path, init, {
  credential,
  ask,
  read: async (answer) => (answer.ok ? { addresses: (await answer.json()).addresses } : null),
});

// The addresses not found, most asked first, each { address, count, last }.
export const readNotFound = ({ credential, ask = fetching() }) => listedBy(NOT_FOUND, { method: 'GET' }, { credential, ask });

// An address hidden, and the addresses not found as they are then.
export const hideNotFound = ({ credential, address, ask = fetching() }) => listedBy(`${NOT_FOUND}/hidden`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ address }) }, { credential, ask });

// Whether a rule may have an address as its source: a path as a browser sends it, which the core
// keeps for no file of its own, nor as the site's admin path, at any of `adminPaths` (ADR 0093).
export const ruleMayBeMade = (address, adminPaths = []) => isSource(address) && !address.includes('?') && reservedBy(address) === null && adminPathAt(address, adminPaths) === null;

// Whether a rule of the source answers an address already: an exact rule, without a query, at it,
// or at it with a last slash, which also answers without. One at it without its last slash answers
// it not, and the intake refuses a second, so the check says so.
const holds = (rule, address) => {
  const source = rule?.pattern ?? rule?.from;
  if (typeof source !== 'string' || isPattern(source) || !isSource(source) || source.includes('?')) return false;
  return keyOf(source) === keyOf(address) && (source.endsWith('/') || source === address);
};

/**
 * Adds a rule for `address` to the source's rules: a 301 to `to`, or, without `to`, a 410, by the
 * editor's one save of them (rules-save.js). `api`, `repository` and `branch`: the source, as
 * sourceOf() names it. `credential()`: what Sveltia signed in with. Gives { saved: true }, also
 * where a rule holds the address already, or { refusal }, by its name and values; throws where
 * Forgejo cannot be asked or answers otherwise. `adminPaths`: the addresses of the site's admin
 * path, at which no rule may answer (ADR 0093).
 */
export function saveRule({ api, repository, branch, credential, address, to, adminPaths = [], ask, pause }) {
  const made = to === undefined ? { from: address, status: GONE } : { from: address, to, status: REDIRECT };
  return saveRules({
    api,
    repository,
    branch,
    credential,
    ask,
    pause,
    adminPaths,
    message: to === undefined ? `Answer ${address} with 410` : `Redirect ${address} to ${to}`,
    change: (rules) => (rules.some((rule) => holds(rule, address)) ? { unchanged: true } : { rules: [...rules, made] }),
  });
}
