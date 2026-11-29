// What the body field asks of the service for the list of titles internal links are chosen from
// (ADR 0035), with what Sveltia signed in with: each post and term a link may lead to, drafts
// among them, as the service lists them (src/service/titles.js). It holds no editor.

import { askSignedIn, fetching } from '../service.js';

const TITLES = '/_konzilo/titles';
// An answer this old is asked for again, so that a post saved meanwhile is in the list.
const FRESH_FOR = 15_000;

// The list as the field reads it: `held()`, the last list read, or null before one is; and
// `read()`, the list, asked for once while an answer is on its way and again once the last is
// `freshFor` old, which throws where nobody is signed in or the service answers otherwise, and
// leaves the last list held.
export function titlesFrom({ credential, ask = fetching(), now = Date.now, freshFor = FRESH_FOR }) {
  let held = null;
  let readAt = null;
  let asking = null;

  const fetchList = async () => {
    const answer = await askSignedIn(TITLES, {}, { credential, ask });
    if (answer === null) throw new Error('nobody is signed in');
    if (!answer.ok) throw new Error(`the service answered ${answer.status}`);
    const { titles } = await answer.json();
    if (!Array.isArray(titles)) throw new Error('the service gave no list');
    held = titles;
    readAt = now();
    return titles;
  };

  return {
    held: () => held,
    read() {
      if (held !== null && readAt !== null && now() - readAt < freshFor) return Promise.resolve(held);
      asking ??= fetchList().finally(() => {
        asking = null;
      });
      return asking;
    },
  };
}
