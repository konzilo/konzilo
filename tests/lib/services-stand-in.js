// A stand-in for every service a command may ask, loaded with `--import` before a command a test
// runs, so that nothing it asks reaches the network: `fetch` answers each request from the JSON
// file KONZILO_TEST_ANSWERS names, by the address of the video the request is about (its `url`
// parameter), each { status, body }, and never for one it does not name, and appends the address of
// each request, a line each, to the file KONZILO_TEST_ASKED names.

import { appendFileSync, readFileSync } from 'node:fs';

globalThis.fetch = async (address, { signal } = {}) => {
  appendFileSync(process.env.KONZILO_TEST_ASKED, `${address}\n`);
  const answers = JSON.parse(readFileSync(process.env.KONZILO_TEST_ANSWERS, 'utf8'));
  const answer = answers[new URL(address).searchParams.get('url')];
  if (!answer) return new Promise((_, reject) => signal?.addEventListener('abort', () => reject(signal.reason)));
  return new Response(JSON.stringify(answer.body ?? {}), { status: answer.status ?? 200, headers: { 'content-type': 'application/json' } });
};
