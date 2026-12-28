// An incoming feed read as read.js and body.js read it, in a process of its own (src/apart, ADR 0114), so
// that the service goes on meanwhile, whatever the feed holds, and stands when reading it takes more memory
// than there is. An item that takes too much is taken as its text, without its format; an answer that does,
// before its items are known, is no feed the site reads.

import { apart, TookTooMuch, WorkFailed } from '../apart/index.js';
import { feedBody, textBody } from './body.js';
import { FEED_FAILURES } from './failures.js';

// What the process may take: the most memory, in MB, which is what the service's container of 384 MB has
// beside the service itself, and of it what JavaScript may hold; the most of the processors' time for one
// item, or for the answer as a whole, in ms, and the longest by the clock. An article of 1.2 million
// characters, longer than a long novel, takes 210 MB and half a second. It rests a while between two, since
// a read asks for several, and the feeds are read one after another.
const LIMITS = { memory: 304, heap: 160, work: 10_000, within: 60_000, rests: 10_000 };

/**
 * readFeed() of read.js and feedBody() of body.js, each in a process of its own.
 * @param {Partial<typeof LIMITS>} [limits] LIMITS by default.
 * @returns {{ readFeed: (text: string, address: string) => Promise<object>, feedBody: (text: object, given: object) => Promise<object> }}
 *   `readFeed` gives { problem: FEED_FAILURES.TOO_HEAVY } of an answer that takes too much; and `feedBody`
 *   the item's text alone, as textBody() gives it, of an item that does, or that cannot be read. Both reject
 *   where no process could do the work, which says nothing of the feed.
 */
export function readerApart(limits = {}) {
  const reading = apart(new URL('./reading.js', import.meta.url), { ...LIMITS, ...limits, alone: true });
  // The clock and the system may have ended it for what else the server did, and then only once.
  const tried = async (name, ...values) => {
    try {
      return await reading.call(name, ...values);
    } catch (error) {
      if (!(error instanceof TookTooMuch) || !['clock', 'system'].includes(error.by)) throw error;
      return reading.call(name, ...values);
    }
  };
  return {
    async readFeed(text, address) {
      try {
        return await tried('readFeed', text, address);
      } catch (error) {
        if (error instanceof TookTooMuch) return { problem: FEED_FAILURES.TOO_HEAVY };
        throw error;
      }
    },
    async feedBody(text, given) {
      // A plain text is gone through line by line, and grows by nothing.
      if (text.plain !== undefined) return feedBody(text, given);
      try {
        return await tried('feedBody', text, given);
      } catch (error) {
        if (error instanceof TookTooMuch || error instanceof WorkFailed) return textBody(text);
        throw error;
      }
    },
  };
}
