// The process of one run of a data source (ADR 0044), which run.js starts and ends: it takes the
// run from its parent, imports the source's module, calls its `read({ state, settings, now,
// fetch })` with the core's fetch, which stands in for the global one too, through the proxy its
// environment names where it names one, as on a server (proxy.js), and gives its parent
// the answer as JSON carries it, or the failure. It is ended once it has answered, or at the run's
// limit, with every process it started, so it never ends itself.

import { pathToFileURL } from 'node:url';

import { answerJson, tooLargeFetched } from '../format/sources.js';
import { sourceFetch } from './fetch.js';
import { proxiesIn } from './proxy.js';

const told = (result) => new Promise((go) => process.send(result, go));

// What a thrown value says, as the module put it.
const messageOf = (thrown) => (thrown instanceof Error ? thrown.message : String(thrown));

process.once('message', async ({ module, state, settings, now, privateHosts, most }) => {
  let over = false;
  const fetch = sourceFetch({
    get: globalThis.fetch,
    privateHosts,
    proxies: proxiesIn(process.env),
    most,
    tooLarge: () => {
      over = true;
      void told(tooLargeFetched(most));
    },
  });
  globalThis.fetch = fetch;
  let answer;
  try {
    const { read } = await import(pathToFileURL(module).href);
    if (typeof read !== 'function') throw new TypeError('the module exports no function read({ state, settings, now, fetch })');
    answer = await read({ state, settings, now: new Date(now), fetch });
  } catch (thrown) {
    if (!over) await told({ failure: 'threw', message: messageOf(thrown) });
    return;
  }
  if (over) return;
  const json = answerJson(answer);
  await told(json.failure ? json : { text: json.text });
});
