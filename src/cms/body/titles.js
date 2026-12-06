// What the body field asks of the service for the list of titles internal links are chosen from
// (ADR 0035), with what Sveltia signed in with: each post and term a link may lead to, drafts
// among them, as the service lists them (src/service/titles.js). It holds no editor.

import { askSignedIn, fetching } from '../service.js';

const TITLES = '/_konzilo/titles';
// An answer this old is asked for again, so that a post saved meanwhile is in the list.
const FRESH_FOR = 15_000;

// What the service answers that says the credential does not do: none, or one it does not take.
const WANTS_CREDENTIAL = [401, 403];

// The list as the field reads it: `held()`, the last list read for the one signed in now, or null
// before one is; and `read()`, the list, asked for once while an answer is on its way and again
// once the last is `freshFor` old or was read for another, which throws where nobody is signed in
// or the service answers otherwise. A failure for want of a credential drops the list held, and
// any other leaves it.
// `every`: the posts of a type without an address too, which a field of the type `post` chooses
// among (ADR 0088), and no link leads to.
export function titlesFrom({ credential, ask = fetching(), now = Date.now, freshFor = FRESH_FOR, every = false }) {
  // The last list read, the credential it was read with, and when.
  let last = null;
  // The answer on its way, and the credential it was asked with.
  let asking = null;

  const fetchList = async (signedIn) => {
    const answer = await askSignedIn(every ? `${TITLES}?posts=every` : TITLES, {}, { credential: () => signedIn, ask });
    if (answer === null || WANTS_CREDENTIAL.includes(answer.status)) {
      if (last?.signedIn === signedIn || signedIn === null) last = null;
      throw new Error(answer === null ? 'nobody is signed in' : `the service answered ${answer.status}`);
    }
    if (!answer.ok) throw new Error(`the service answered ${answer.status}`);
    const { titles } = await answer.json();
    if (!Array.isArray(titles)) throw new Error('the service gave no list');
    if (signedIn === credential()) last = { titles, signedIn, readAt: now() };
    return titles;
  };

  const held = () => (last !== null && last.signedIn === credential() ? last.titles : null);

  return {
    held,
    read() {
      const signedIn = credential();
      if (held() !== null && now() - last.readAt < freshFor) return Promise.resolve(last.titles);
      if (asking?.signedIn !== signedIn) {
        const promise = fetchList(signedIn).finally(() => {
          if (asking?.promise === promise) asking = null;
        });
        asking = { promise, signedIn };
      }
      return asking.promise;
    },
  };
}

// The page's one list with every post in it, which every field that chooses posts reads, a body's
// post lists and each field of the type `post` (ADR 0088), so that the page asks for it once: made
// with `options` (titlesFrom()) on the first call, and the same list on each after.
let everyPost = null;
export function titlesWithEveryPost(options) {
  everyPost ??= titlesFrom({ ...options, every: true });
  return everyPost;
}
