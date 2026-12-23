// A person of a site, as a raise signs them in (raise/lib/filled.js): through Forgejo's own forms, with
// their password and a code of their second factor, and back to the editor with the credential it
// saves with, by the addresses a browser asks and in no browser, so that a computer and a server are
// asked alike, and nothing but the site has to run.
//
// `get(address, init)` asks as fetch does. `origin`: { site, admin, git }, the site's hosts.

import { createHash, randomBytes } from 'node:crypto';

import { enrolSecondFactor } from '../../src/forgejo.js';
import { totp } from '../../src/totp.js';

// What Sveltia asks of Forgejo for the editor.
const SCOPE = 'read:repository,write:repository,read:user';

const random = () => randomBytes(32).toString('base64url');
const wait = (ms) => new Promise((go) => setTimeout(go, ms));

// A visit with cookies of its own: { send(address, init), form(address, fields) }, each the answer as
// it came, no redirect followed.
export function visitBy(get) {
  const cookies = new Map();
  const send = async (address, init = {}) => {
    const answer = await get(address, { redirect: 'manual', ...init, headers: { ...init.headers, cookie: [...cookies].map(([name, value]) => `${name}=${value}`).join('; ') } });
    for (const cookie of answer.headers.getSetCookie()) {
      const [, name, value] = /^([^=]+)=([^;]*)/.exec(cookie);
      cookies.set(name, value);
    }
    return answer;
  };
  const form = (address, fields) => send(address, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(fields).toString() });
  return { send, form };
}

const leadsTo = (answer) => ([302, 303].includes(answer.status) ? answer.headers.get('location') : null);

// The value an attribute of a page holds, `text` as the page writes it.
export const unescaped = (text) => text.replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code))).replace(/&(amp|lt|gt|quot);/g, (_, name) => ({ amp: '&', lt: '<', gt: '>', quot: '"' })[name]);
// The hidden fields of a page of Forgejo's.
const hiddenIn = (page) => Object.fromEntries([...page.matchAll(/<input type="hidden" name="([^"]+)" value="([^"]*)">/g)].map(([, name, value]) => [name, unescaped(value)]));

// A code of `person`'s that they have not used, since Forgejo takes each once.
async function freshCode(person) {
  for (;;) {
    const code = totp(person.key);
    if (code !== person.used) {
      person.used = code;
      return code;
    }
    await wait(1000);
  }
}

// Signs `person`, { login, password, key }, in to the editor of the site at `origin`, as the editor
// has Forgejo do it: the credential the editor then saves with, for an `authorization` header. An
// error says at which step it stopped.
export async function signIn({ origin, get }, person) {
  const stopped = (at, { status }) => new Error(`${person.login} does not sign in: ${at} answered ${status}`);
  const { send, form } = visitBy(get);
  const password = await form(`${origin.git}/user/login`, { user_name: person.login, password: person.password });
  if (!leadsTo(password)?.endsWith('/user/two_factor')) throw stopped('their password', password);
  // A code from the seconds around a change of period can miss, so it may take two.
  let code;
  for (let tries = 0; tries < 2 && !leadsTo(code ?? password)?.match(/^(?!.*two_factor)/); tries += 1) code = await form(`${origin.git}/user/two_factor`, { passcode: await freshCode(person) });
  if (!leadsTo(code) || leadsTo(code).endsWith('/user/two_factor')) throw stopped('a code of their second factor', code);

  const { backend } = await (await get(`${origin.admin}/config.json`)).json();
  const [state, verifier] = [random(), random()];
  const back = `${origin.admin}/`;
  let asked = await send(`${origin.git}/login/oauth/authorize?${new URLSearchParams({
    client_id: backend.app_id,
    redirect_uri: back,
    response_type: 'code',
    scope: SCOPE,
    state,
    code_challenge: createHash('sha256').update(verifier).digest('base64url'),
    code_challenge_method: 'S256',
  })}`);
  if (asked.status === 200) asked = await form(`${origin.git}/login/oauth/grant`, { ...hiddenIn(await asked.text()), granted: 'true' });
  const returned = leadsTo(asked)?.startsWith(back) ? new URL(leadsTo(asked)).searchParams : null;
  if (!returned?.get('code') || returned.get('state') !== state) throw stopped('the way back to the editor', asked);
  const given = await get(`${origin.git}/login/oauth/access_token`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
    body: new URLSearchParams({ grant_type: 'authorization_code', code: returned.get('code'), redirect_uri: back, client_id: backend.app_id, code_verifier: verifier }).toString(),
  });
  if (!given.ok) throw stopped('the editor\'s credential', given);
  return `Bearer ${(await given.json()).access_token}`;
}

// Takes `person`, { login, password }, from the link `link` they were mailed to a password and a
// second factor of their own, by Forgejo's forms: { login, password, key, used }, `key` the second
// factor's.
export async function comeIn({ origin, get }, { login, password }, link) {
  const { send, form } = visitBy(get);
  const page = await (await send(link)).text();
  const chosen = await form(`${origin.git}/user/recover_account`, { ...hiddenIn(page), code: new URL(link).searchParams.get('code'), password });
  if (!leadsTo(chosen)) throw new Error(`${login} chose no password: it answered ${chosen.status}`);
  const { key, refused } = await enrolSecondFactor({ forgejo: origin.git, get }, login, password);
  if (!key) throw new Error(`${login} set up no second factor: ${refused}`);
  return { login, password, key, used: totp(key) };
}
