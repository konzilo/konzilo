// The feed reader (ADR 0079): a timed duty of the service in its role for editors (ADR 0044),
// which alone has a way out, that reads each incoming feed an Admin has added at its interval, and
// makes, corrects and deletes the posts that mirror its items, each read one commit to the source
// repository by an account of its own, the feed reader's, so that the History and the build's role
// check name it. A site with no feeds reads nothing and reaches nothing. A feed that cannot be
// read, or whose answer is no feed, is tried again at its next interval, its failure kept until a
// read succeeds; so is one whose posts could not be saved, which changes nothing it knows.
//
// Removing a feed releases its posts first: one commit takes out of each what marks it as the
// feed's, so that it is a post like any other, and only then is the feed forgotten.

import { randomUUID } from 'node:crypto';
import { lookup as resolved } from 'node:dns/promises';

import { FEED_FAILURES } from '../feeds/failures.js';
import { followRedirects, UNREACHED, Unreached } from '../public-addresses.js';
import { readFeed } from '../feeds/read.js';
import { feedPostFile, freeSlug, postDate, releasedFile } from '../feeds/post.js';
import { reconcile } from '../feeds/reconcile.js';
import { forgejoWriter, SavesPaused } from './forgejo-writer.js';

// The most a feed's answer may be, and how long a read may take, its answer whole.
export const FEED_BYTES = 5 * 1024 * 1024;
export const FEED_WAIT = 30_000;

const ACCEPT = 'application/rss+xml, application/atom+xml, application/xml;q=0.9, text/xml;q=0.9, */*;q=0.1';
const moment = (date) => date.toISOString().replace(/\.\d{3}Z$/, 'Z');

// The text of an answer, decoded by the charset its type names, else the one its XML declaration
// names, else UTF-8.
function decoded(bytes, type) {
  const named = /charset\s*=\s*"?([\w.:-]+)/i.exec(type ?? '')?.[1] ?? /^<\?xml[^>]*encoding\s*=\s*["']([\w.:-]+)/.exec(bytes.subarray(0, 200).toString('latin1'))?.[1] ?? 'utf-8';
  try {
    return new TextDecoder(named).decode(bytes);
  } catch {
    return new TextDecoder('utf-8').decode(bytes);
  }
}

// Each piece of `stream`, until `stopped` throws.
async function* untilStopped(stream, stopped) {
  const pieces = stream[Symbol.asyncIterator]();
  for (;;) {
    const { done, value } = await Promise.race([pieces.next(), stopped]);
    if (done) return;
    yield value;
  }
}

// A feed's answer: { text }, or { failure: { kind, status } }, `kind` one of `unreachable`,
// `timeout`, `status`, with the HTTP `status` it answered, `too-large`, and `not-public`, for an
// address, or one a redirect leads to, on the service's own network or another private one, of
// which nothing more is said. Redirects are followed by hand, at most five, each address checked
// before it is asked, by the loop the core's fetch for a data source shares (followRedirects()). `lookup`: what tells the addresses a host leads to, as DNS does.
// `privateHosts`: the hosts a feed may be read from despite a private address. `stop`: a signal
// that gives the read up before its time, as the feed's removal does.
export async function fetchFeed(address, { get = fetch, lookup = resolved, privateHosts = [], bytes = FEED_BYTES, waitAtMost = FEED_WAIT, stop = null } = {}) {
  const signal = stop ? AbortSignal.any([AbortSignal.timeout(waitAtMost), stop]) : AbortSignal.timeout(waitAtMost);
  const failed = (error) => ({ failure: { kind: error?.name === 'TimeoutError' || signal.aborted ? FEED_FAILURES.TIMEOUT : FEED_FAILURES.UNREACHABLE } });
  const unreachable = { failure: { kind: FEED_FAILURES.UNREACHABLE } };
  // What does not answer within the wait is given up, whether or not it heeds the signal.
  const givenUp = new Promise((_, giveUp) => signal.addEventListener('abort', () => giveUp(signal.reason), { once: true }));
  givenUp.catch(() => {});
  let url;
  try {
    url = new URL(address);
  } catch {
    return unreachable;
  }
  let answer;
  try {
    ({ answer } = await Promise.race([followRedirects(url, {
      ask: (at, how) => get(at.href, { signal, redirect: 'manual', headers: Object.fromEntries(how.headers) }),
      lookup,
      privateHosts,
      headers: { accept: ACCEPT, 'user-agent': 'Konzilo feed reader' },
    }), givenUp]));
  } catch (error) {
    if (error instanceof Unreached && !signal.aborted) return error.kind === UNREACHED.NOT_PUBLIC ? { failure: { kind: FEED_FAILURES.NOT_PUBLIC } } : unreachable;
    return failed(error);
  }
  if (!answer.ok) {
    await answer.body?.cancel().catch(() => {});
    return { failure: { kind: FEED_FAILURES.STATUS, status: answer.status } };
  }
  if (Number(answer.headers.get('content-length') ?? 0) > bytes) {
    await answer.body?.cancel().catch(() => {});
    return { failure: { kind: FEED_FAILURES.TOO_LARGE } };
  }
  const pieces = [];
  let length = 0;
  try {
    for await (const piece of untilStopped(answer.body ?? [], givenUp)) {
      length += piece.length;
      if (length > bytes) {
        await answer.body.cancel().catch(() => {});
        return { failure: { kind: FEED_FAILURES.TOO_LARGE } };
      }
      pieces.push(Buffer.from(piece));
    }
  } catch (error) {
    return failed(error);
  }
  return { text: decoded(Buffer.concat(pieces), answer.headers.get('content-type')) };
}

// `store`: the service's data, as store.js opens it. `site()`: the site description in use, as
// checked. `forgejo`, `repository`: where the source repository is. `token`: the feed reader's
// credential, which may write it, or null where the seed made none. `get`: what reaches the feeds
// and Forgejo, and `lookup`, `privateHosts`: as fetchFeed() takes them. `newId()`: a new post's ID,
// as the editor makes one.
//
// Gives { run(), read(id), release(id) }: `run` reads each feed whose interval has passed, one
// after another; `read` reads one now, whatever its interval; `release` releases a feed's posts
// and forgets it, or throws where they could not be saved, the feed then kept. What is asked of a
// feed waits for what was asked of it before, so that no two touch a feed at once, but for no
// other feed's; and a release gives up the feed's read under way, which then keeps nothing.
export function feedReader({ store, site, forgejo, repository, token, get = fetch, lookup = resolved, privateHosts = [], now = () => new Date(), warn = console.error, newId = () => randomUUID().replace(/-/g, '').slice(-12), bytes = FEED_BYTES, waitAtMost = FEED_WAIT, pause = (ms) => new Promise((go) => setTimeout(go, ms)), paused = () => false }) {
  const { fileOf, slugsIn, forget, commit } = forgejoWriter({ forgejo, repository, token, who: 'the feed reader', get, pause, paused });

  const typeOfPath = (path) => Object.values(site().types).find(({ collection }) => collection === path.split('/')[0]) ?? null;

  const folderOf = (path) => path.slice(0, path.lastIndexOf('/'));

  const readOne = async (feed, stop) => {
    const at = now();
    const atText = moment(at);
    if (paused()) return undefined;
    const failed = (failure) => store.feedRead(feed.id, { at, failure: { at: atText, ...failure } });
    const answer = await fetchFeed(feed.address, { get, lookup, privateHosts, bytes, waitAtMost, stop });
    if (stop.aborted) return undefined;
    if (answer.failure) return failed(answer.failure);
    const read = readFeed(answer.text, feed.address);
    if (read.problem) return failed({ kind: read.problem });
    const described = site();
    const type = Object.hasOwn(described.types, feed.type) ? described.types[feed.type] : null;
    if (type === null) return failed({ kind: FEED_FAILURES.NO_TYPE });
    const known = store.feedItems(feed.id);
    const done = reconcile({ known, first: !feed.firstRead, items: read.items, now: atText });
    const tag = described.languages.length > 1 ? feed.language : null;
    const changes = [];
    const kept = [];
    for (const item of done.hold) kept.push({ item: item.id, seen: atText, moment: postDate(item, { seen: atText, now: atText }), state: 'held' });
    // The slugs taken in each folder a post is made in, the source's and those this read gives. A
    // new post's slug is one no other post there holds, the oldest item's chosen first; one made
    // again takes its own where it is still free; a correction keeps its own.
    const taken = new Map();
    const takenIn = async (path) => {
      if (!taken.has(folderOf(path))) taken.set(folderOf(path), await slugsIn(folderOf(path)));
      return taken.get(folderOf(path));
    };
    const dateOf = ({ item }) => postDate(item, { seen: atText, now: atText });
    try {
      for (const { item } of [...done.make].sort((one, other) => (dateOf(one) < dateOf(other) ? -1 : dateOf(one) > dateOf(other) ? 1 : 0))) {
        const path = `${type.collection}/${tag ? `${tag}/` : ''}${newId()}.md`;
        const held = await takenIn(path);
        const file = feedPostFile(item, { site: described, type, seen: atText, now: atText, slug: freeSlug(item, held) });
        held.add(file.slug);
        changes.push({ path, text: file.text });
        kept.push({ item: item.id, seen: atText, moment: file.date, state: 'live', path, version: file.version, slug: file.slug });
      }
      for (const { item, known: held } of done.restore) {
        const slugs = await takenIn(held.path);
        const file = feedPostFile(item, { site: described, type: typeOfPath(held.path) ?? type, seen: held.seen, now: atText, slug: slugs.has(held.slug) ? freeSlug(item, slugs) : held.slug });
        slugs.add(file.slug);
        changes.push({ path: held.path, text: file.text });
        kept.push({ item: item.id, seen: held.seen, moment: file.date, state: 'live', path: held.path, version: file.version, slug: file.slug });
      }
    } catch (error) {
      warn(`The feed reader could not tell the slugs of ${type.collection} for ${feed.address}: ${error.message}`);
      return failed({ kind: FEED_FAILURES.NOT_SAVED });
    }
    for (const { item, known: held } of done.correct) {
      const file = feedPostFile(item, { site: described, type: typeOfPath(held.path) ?? type, seen: held.seen, now: atText, slug: held.slug });
      changes.push({ path: held.path, text: file.text });
      kept.push({ item: item.id, seen: held.seen, moment: file.date, state: 'live', path: held.path, version: file.version, slug: file.slug });
    }
    for (const { id, ...held } of done.withdraw) {
      changes.push({ path: held.path, gone: true });
      kept.push({ item: id, ...held, state: 'withdrawn' });
    }
    if (changes.length > 0) {
      try {
        await commit(changes, `Read the feed ${feed.address}`);
      } catch (error) {
        // A purge begun while the feed was read is no failure: the feed is read again once it is
        // over, as its read is not kept.
        if (error instanceof SavesPaused) return undefined;
        warn(`The feed reader could not save what it read of ${feed.address}: ${error.message}`);
        return failed({ kind: FEED_FAILURES.NOT_SAVED });
      }
    }
    return store.feedRead(feed.id, { at, items: kept });
  };

  // What is asked of a feed waits for what was asked of it before, each feed's in a queue of its
  // own, with the read under way, which a release stops.
  const turns = new Map();
  const inTurn = (id, work) => {
    const held = turns.get(id) ?? { queue: Promise.resolve(), reading: null };
    turns.set(id, held);
    const turn = held.queue.then(() => work(held));
    held.queue = turn.catch(() => {});
    return turn;
  };
  const feedOf = (id) => store.feeds().find((one) => one.id === id) ?? null;
  const readNow = async (held, feed) => {
    held.reading = new AbortController();
    try {
      await readOne(feed, held.reading.signal);
    } finally {
      held.reading = null;
      forget();
    }
  };
  const due = (feed, at) => feed.readAt === null || at - new Date(feed.readAt).getTime() >= feed.every * 60_000 - 5000;

  // A run asked for while one is running is the one running.
  let running = null;
  return {
    run: () => (running ??= (async () => {
      for (const { id } of store.feeds()) {
        await inTurn(id, async (held) => {
          const feed = feedOf(id);
          if (feed === null || !due(feed, now().getTime())) return;
          try {
            await readNow(held, feed);
          } catch (error) {
            warn(`The feed reader broke on ${feed.address}: ${error.stack ?? error.message}`);
          }
        });
      }
    })().finally(() => {
      running = null;
    })),
    read: (id) => inTurn(id, async (held) => {
      const feed = feedOf(id);
      if (feed) await readNow(held, feed);
    }),
    release: (id) => {
      turns.get(id)?.reading?.abort();
      return inTurn(id, async () => {
        const feed = feedOf(id);
        if (!feed) {
          turns.delete(id);
          return 0;
        }
        const posts = store.feedPosts().filter((post) => post.feed === id);
        const changes = [];
        for (const { path } of posts) {
          const held = await fileOf(path);
          if (held) changes.push({ path, text: releasedFile(held.text) });
        }
        if (changes.length > 0) await commit(changes, `Release the posts of the feed ${feed.address}`);
        store.removeFeed(id);
        turns.delete(id);
        return posts.length;
      });
    },
  };
}
