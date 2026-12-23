// `get(address, init)` as fetch has it, of what a raise asks of a site (raise/lib/person.js,
// raise/lib/answers.js), by `ask`, which checks a certificate against the CA's own roots, as
// server/lib/run.js's asking() gives it: Node's fetch takes no roots of its own for one address. The
// answer has what the raise reads of fetch's: { ok, status, headers, text(), json(), arrayBuffer() }.
// A GET whose connection broke on the way to a server is asked again, twice at most, which `say` tells;
// nothing else is, since it may have been done.
const BROKEN = new Set(['ECONNRESET', 'ECONNREFUSED', 'ETIMEDOUT', 'EPIPE']);
const pause = (ms) => new Promise((go) => setTimeout(go, ms));

export const fetchBy = (ask, { say = () => {}, wait = pause } = {}) => async (address, { method = 'GET', headers = {}, body } = {}) => {
  const url = new URL(address);
  const sent = body === undefined ? undefined : String(body);
  const length = sent === undefined ? {} : { 'content-length': String(Buffer.byteLength(sent)) };
  const asked = { name: url.hostname, path: `${url.pathname}${url.search}`, method, headers: { ...headers, ...length }, body: sent };
  let answer;
  for (let again = 0; !answer; again += 1) {
    answer = await ask(asked).catch((error) => {
      if (method !== 'GET' || again === 2 || !BROKEN.has(error.code)) throw error;
      say(`${url.hostname} broke the connection as ${url.pathname} was asked for, ${error.code}: asking again`);
      return null;
    });
    if (!answer) await wait(2000);
  }
  const got = new Headers();
  for (const [name, value] of Object.entries(answer.headers)) for (const one of [value].flat()) got.append(name, one);
  return { ok: answer.status >= 200 && answer.status < 300, status: answer.status, headers: got, text: async () => answer.body, json: async () => JSON.parse(answer.body), arrayBuffer: async () => answer.bytes };
};
