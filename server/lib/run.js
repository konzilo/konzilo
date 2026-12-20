// What each file of the server test does alike (server/site.test.js, server/budgets.test.js): the
// CA a run takes its certificates from, and the roots they are checked against; asking a host over
// HTTPS; Forgejo's API; waiting until something is so; works run beside each other; and removing
// what a run made, once, at its end or on a signal.

import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { ask as askWith } from '../../acceptance/lib/own-server.js';

export const wait = (ms) => new Promise((go) => setTimeout(go, ms));

// The CA a run of the checkout `core` takes its certificates from, by `environment`, and the roots
// they are checked against: Let's Encrypt's staging CA, whose roots the checkout keeps, or, with
// KONZILO_TEST_CA=production, at a release, its production CA, whose roots every system trusts:
// { production, directory, roots, trusted }, `directory` the CA's ACME directory, `roots` the
// files of the roots and `trusted` their texts, none for the production CA.
export function certificateAuthority(core, environment) {
  if (environment.KONZILO_TEST_CA === 'production') return { production: true, directory: 'https://acme-v02.api.letsencrypt.org/directory', roots: [], trusted: undefined };
  const folder = join(core, 'server/roots/letsencrypt-staging');
  const roots = readdirSync(folder).sort().map((file) => join(folder, file));
  return { production: false, directory: 'https://acme-staging-v02.api.letsencrypt.org/directory', roots, trusted: roots.map((file) => readFileSync(file, 'utf8')) };
}

// How a run asks a host: an answer of `name` at `path`, over HTTPS with its certificate checked
// against `trusted`, the CA's roots, as own-server.js asks. A name this machine's resolver does not
// find for a moment, as it may while the run's records are new, is looked up again, three times at
// most.
export function asking(trusted) {
  const ask = async (options, tries = 3) => {
    try {
      return await askWith({ ca: trusted, ...options });
    } catch (error) {
      if (tries <= 1 || !['ENOTFOUND', 'EAI_AGAIN'].includes(error.code)) throw error;
      await wait(5000);
      return ask(options, tries - 1);
    }
  };
  return ask;
}

// What Forgejo's API at the host `name` answers `method` at `path`, with `body` where given, asked
// by `ask` with `token`: the answer, parsed, or null where it is empty; an error with what it said
// where it refuses.
export async function forgejoApi(ask, { name, token }, method, path, body) {
  const answer = await ask({ name, path: `/api/v1${path}`, method, headers: { authorization: `token ${token}`, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  if (answer.status >= 400) throw new Error(`${method} ${path}: ${answer.status} ${answer.body.slice(0, 300)}`);
  return answer.body ? JSON.parse(answer.body) : null;
}

// What `look` finds, asked every `every` ms until it finds something, for `within` ms at most, then
// failing with `what` was not found, or with what `look` last threw.
export async function until(what, look, within = 120_000, every = 2000) {
  const deadline = Date.now() + within;
  for (;;) {
    let found;
    try {
      found = await look();
    } catch (error) {
      if (Date.now() > deadline) throw error;
    }
    if (found) return found;
    if (Date.now() > deadline) assert.fail(`no ${what} within ${within / 1000} s`);
    await wait(every);
  }
}

// What each of `works` gave, begun at once and given once all have ended; or, where any failed,
// the first one's failure, thrown once every other has ended too, so that none goes on beside the
// cleanup that follows.
export async function together(...works) {
  const ended = await Promise.allSettled(works.map(async (work) => work()));
  const failed = ended.find(({ status }) => status === 'rejected');
  if (failed) throw failed.reason;
  return ended.map(({ value }) => value);
}

// `remove`, which removes what a run made, run once however often it is asked for, at the run's end
// or on SIGINT or SIGTERM, after which the run ends.
export function removedOnce(remove) {
  let removed = null;
  const once = () => (removed ??= remove());
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.once(signal, () => once().finally(() => process.exit(1)));
  }
  return once;
}
