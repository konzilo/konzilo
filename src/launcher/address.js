// The release address (ADR 0011): where the launcher, `konzilo update` and its timer ask which core
// releases there are, a setting, by default GitHub's list of Konzilo's releases, read with no token
// and no account. Any other address answers in the same form, as a mirror's static file may: a JSON
// array of releases, each `{ tag_name, draft, prerelease, assets: [{ name, browser_download_url }] }`,
// with the next page, where there is one, in a `Link` header's `rel="next"`, as GitHub pages it.
//
// GitHub answers 60 requests an hour from one IP address signed out, so the launcher on a computer
// keeps the last answer in the store and asks again only once it is older than a while, and a server's
// update timer, which asks every five minutes, reads no more pages than it needs, and stays away for
// as long as an answer asks it to. That nothing has changed since the last answer, which GitHub says
// for free to those who sign in, it counts for those who do not.

import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { writeWhole } from './files.js';
import { versionOf } from './pick.js';

export const RELEASE_ADDRESS = 'https://api.github.com/repos/konzilo/konzilo/releases?per_page=100';

// The files a release attaches that the launcher takes, each with the bundle of its signature beside
// it, by the release's version.
export const releaseFiles = (version) => [`kntnt-konzilo-${version}.tgz`, `konzilo-compose-${version}.tgz`];

// How many pages it reads at most, a hundred releases each at GitHub's.
const PAGES = 10;

// How long it waits for each answer.
const WAIT = 20_000;

// Why the fetch that failed with `error` failed, as Node's fetch says it: the code or the message of
// its cause, else its own message.
export const whyUnfetched = (error) => error.cause?.code ?? error.cause?.message ?? error.message;

// The address did not answer, or answered with nothing it could read: `why` says how, and `until`
// when it asked not to be asked before, in ms, or null.
export class AddressSilence extends Error {
  constructor(address, why, { until = null } = {}) {
    super(`the release address ${address} did not answer: ${why}`);
    this.address = address;
    this.why = why;
    this.until = until;
  }
}

// When the answer whose headers are `headers`, which turned a request away at the moment `now`, asks
// not to be asked before, in ms, or null: `Retry-After`, in seconds or as a date, else the moment
// GitHub counts anew from, where it has counted all it answers.
function leftAloneUntil(headers, now) {
  const after = headers.get('retry-after');
  const until = after === null ? (headers.get('x-ratelimit-remaining') === '0' ? Number(headers.get('x-ratelimit-reset') ?? NaN) * 1000 : NaN) : /^\d+$/.test(after) ? now + Number(after) * 1000 : Date.parse(after);
  return Number.isFinite(until) ? until : null;
}

// The releases `listed`, one page of the address's answer, that the launcher may take: each one
// published, its tag a version, with every file it takes and the bundle of each signature, as
// { version, files: { name: url } }. A release GitHub marks a pre-release stays out, whatever its tag.
export function releasesIn(listed) {
  if (!Array.isArray(listed)) throw new Error('its answer is no list of releases');
  const releases = [];
  for (const release of listed) {
    if (release?.draft || release?.prerelease) continue;
    const version = versionOf(release?.tag_name);
    if (!version) continue;
    const plain = String(release.tag_name).replace(/^v/, '');
    const attached = Object.fromEntries((release.assets ?? []).map((asset) => [asset?.name, asset?.browser_download_url]));
    const names = releaseFiles(plain).flatMap((name) => [name, `${name}.sigstore.json`]);
    if (names.every((name) => typeof attached[name] === 'string')) releases.push({ version: plain, files: Object.fromEntries(names.map((name) => [name, attached[name]])) });
  }
  return releases;
}

// The next page's address in the `Link` header `link`, or null.
const nextPage = (link) => /<([^>]+)>\s*;\s*rel="next"/.exec(link ?? '')?.[1] ?? null;

// Where the store keeps the last answer.
const keptFile = (store) => join(store, 'listed.json');

// The releases the address `address` lists, as releasesIn() gives them, read by `fetch`: the answer
// the store `store` kept where it was of this address and is younger than `maxAge` milliseconds,
// else the address's own, which the store then keeps. { releases, asked }, `asked` whether the
// address was asked. `enough(releases)` says of those read so far whether no further page is needed;
// with none given, every page is read. Without `store`, nothing is kept. An AddressSilence where the
// address does not answer, or answers with what is no list of releases.
export async function listedReleases({ address, store, maxAge = 0, enough = () => false, fetch: get = globalThis.fetch, now = Date.now() }) {
  if (store && maxAge > 0 && existsSync(keptFile(store))) {
    try {
      const kept = JSON.parse(readFileSync(keptFile(store), 'utf8'));
      if (kept.address === address && now - kept.read >= 0 && now - kept.read < maxAge) return { releases: kept.releases, asked: false };
    } catch {
      // A kept answer that cannot be read is asked again.
    }
  }
  const releases = [];
  let page = address;
  for (let pages = 0; page && pages < PAGES; pages += 1) {
    let answer;
    try {
      // Plain JSON, which GitHub answers in its own form, and a mirror as it is: GitHub's own media
      // type, application/vnd.github+json, has been answered 500 without a compressed answer asked.
      answer = await get(page, { headers: { accept: 'application/json', 'user-agent': 'konzilo' }, signal: AbortSignal.timeout(WAIT) });
    } catch (error) {
      throw new AddressSilence(address, whyUnfetched(error));
    }
    if (!answer.ok) throw new AddressSilence(address, `it answered ${answer.status}${answer.statusText ? ` ${answer.statusText}` : ''}`, { until: leftAloneUntil(answer.headers, now) });
    try {
      releases.push(...releasesIn(await answer.json()));
    } catch (error) {
      throw new AddressSilence(address, error instanceof SyntaxError ? 'its answer is not JSON' : error.message);
    }
    page = enough(releases) ? null : nextPage(answer.headers.get('link'));
  }
  if (store) {
    mkdirSync(store, { recursive: true });
    writeWhole(keptFile(store), `${JSON.stringify({ address, read: now, releases })}\n`);
  }
  return { releases, asked: true };
}
