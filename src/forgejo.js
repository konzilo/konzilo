// What the core asks of the site's Forgejo in more than one place.

import { totp } from './totp.js';

// The folder of the system's roots in the core's images, Debian's, one certificate a file.
const SYSTEM_ROOTS = '/etc/ssl/certs';

// The credential of the account `user` whose token is `token`, as an HTTP header gives it.
export const basicOf = ({ user, token }) => `Basic ${Buffer.from(`${user}:${token}`).toString('base64')}`;

// What Git needs to reach a repository with a credential that is never written to disk. The
// credential is for `to` alone, a repository's address or Forgejo's own, and goes to no other host,
// whoever names it: Git and Git LFS send it only with what is asked at `to` or below it, and Git
// goes nowhere else than where it is told to, whatever an answer says, nor to a submodule.
// `settings`: more settings of Git's, by their names. Where `environment`, the program's, names the
// CA's roots in KONZILO_CERTIFICATE_ROOTS, as a server whose CA no system trusts does, those roots
// beside the system's own, which Git and Git LFS check Forgejo's certificate against where an LFS
// answer leads to its public address, and any other host's: Git takes the file in place of the
// system's bundle, and the system's folder of roots beside it, while Git LFS adds both to the
// system's roots by itself.
export function gitEnvironment({ user, token, home, to, settings = {} }, environment = process.env) {
  if (!to) throw new Error('Git is given a credential with no address it is for');
  const given = Object.entries({
    [`http.${to}.extraHeader`]: `Authorization: ${basicOf({ user, token })}`,
    'http.followRedirects': 'false',
    'fetch.recurseSubmodules': 'false',
    ...settings,
  });
  return {
    PATH: environment.PATH,
    HOME: home,
    GIT_TERMINAL_PROMPT: '0',
    ...(environment.KONZILO_CERTIFICATE_ROOTS ? { GIT_SSL_CAINFO: environment.KONZILO_CERTIFICATE_ROOTS, GIT_SSL_CAPATH: SYSTEM_ROOTS } : {}),
    GIT_CONFIG_COUNT: String(given.length),
    ...Object.fromEntries(given.flatMap(([key, value], at) => [[`GIT_CONFIG_KEY_${at}`, key], [`GIT_CONFIG_VALUE_${at}`, value]])),
  };
}

// The body of an answer of Forgejo's API, { status, body }, whose status is one of `expected`;
// else throws, saying `what` was asked, with the status and the body Forgejo answered.
export function must(what, { status, body }, ...expected) {
  if (!expected.includes(status)) throw new Error(`${what}: ${status} ${JSON.stringify(body)}`);
  return body;
}

// A browser's visit to Forgejo at `forgejo`, through `get`, with its cookies, following no
// redirect by itself: { send(path, init), form(path, fields) }.
function visitor(forgejo, get) {
  const cookies = new Map();
  const send = async (path, init = {}) => {
    const answer = await get(`${forgejo}${path}`, {
      redirect: 'manual',
      ...init,
      headers: { ...init.headers, cookie: [...cookies].map(([name, value]) => `${name}=${value}`).join('; ') },
    });
    for (const cookie of answer.headers.getSetCookie()) {
      const [pair] = cookie.split(';');
      const at = pair.indexOf('=');
      cookies.set(pair.slice(0, at), pair.slice(at + 1));
    }
    return answer;
  };
  const form = (path, fields) => send(path, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(fields),
  });
  return { send, form };
}

// Signs in as `user` with `password` through Forgejo's forms at `forgejo`, as a person does, and
// enrols a second factor, since Forgejo's API has none for it (ADR 0007). Forgejo makes the key
// and shows it once, so what this gives is the one chance to keep it: { key }, or { refused },
// why it could not, `password` where Forgejo does not sign `user` in with `password`, or `second
// factor` where the account has one already, whose key Forgejo shows no one. Throws where Forgejo
// refuses the enrolment itself.
export async function enrolSecondFactor({ forgejo, get = fetch }, user, password) {
  const { send, form } = visitor(forgejo, get);
  const signedIn = await form('/user/login', { user_name: user, password });
  if (signedIn.status !== 303) return { refused: 'password' };
  const page = await (await send('/user/settings/security/two_factor/enroll')).text();
  const key = /Or enter the secret: ([A-Z2-7]+)/.exec(page)?.[1];
  // A second factor already there is shown on no page, so its account is signed in only half.
  if (!key) return { refused: 'second factor' };
  const enrolled = await form('/user/settings/security/two_factor/enroll', { passcode: totp(key) });
  if (enrolled.status !== 303) throw new Error(`enrolling ${user}: ${enrolled.status}`);
  return { key };
}

// The instance's account, whose credential the core pushes with, holds the purge's and reads who
// pushed what (ADR 0007, ADR 0078).
export const INSTANCE_ACCOUNT = 'konzilo';

// What a Forgejo account is called where the core names it to a person: its full name, else its
// login, given as Forgejo's API gives a user.
export const accountName = ({ login, full_name: fullName }) => (typeof fullName === 'string' && fullName.trim() !== '' ? fullName.trim() : login);

// What a browser may send as a credential, and nothing else is passed on to Forgejo.
export const CREDENTIAL = /^(?:token|Bearer) [\w.~+/=-]+$/;

// What Forgejo says the one holding this credential may do with the repository: { reads, writes }.
// An Admin and an Editor may write to the source repository, a Reviewer may read it alone, and
// someone in none of the site's teams may do neither, since it is private (ADR 0008).
export async function accessTo({ forgejo, repository, credential, get = fetch }) {
  if (!CREDENTIAL.test(credential ?? '')) return { reads: false, writes: false };
  const asked = await get(`${forgejo}/api/v1/repos/${repository}`, { headers: { authorization: credential } });
  if (!asked.ok) return { reads: false, writes: false };
  const { permissions } = await asked.json();
  const writes = permissions?.push === true;
  return { reads: writes || permissions?.pull === true, writes };
}

// Whether Forgejo says that the one holding this credential may write to the repository.
export async function mayWrite(asked) {
  return (await accessTo(asked)).writes;
}

// Forgejo lists a page at a time, and this many at most on each.
const LISTED = 50;

// Each of the list Forgejo's API gives at `path`, read a page at a time, so that none past the
// first is missed. `page(asked)` asks for the path with its page's query, and gives that page's
// list, or throws where Forgejo would not give it.
export async function everyListed(path, page) {
  const found = [];
  for (let at = 1; ; at += 1) {
    const listed = await page(`${path}?limit=${LISTED}&page=${at}`);
    found.push(...listed);
    if (listed.length < LISTED) return found;
  }
}

// The commits of a repository's history from `head` back, newest first, as Forgejo's API lists
// them: to `before`, and none of it or before it, or to the first where `before` is null.
// `ask(path)` asks Forgejo below the repository, and gives its answer. `files`: whether each commit
// names the files it changed.
export async function commitsFrom(ask, head, before = null, { files = false } = {}) {
  const found = [];
  for (let page = 1; ; page += 1) {
    const shown = await (await ask(`/commits?sha=${encodeURIComponent(head)}${before ? `&not=${encodeURIComponent(before)}` : ''}&limit=${LISTED}&page=${page}&stat=false&verification=false&files=${files}`)).json();
    found.push(...shown);
    if (shown.length < LISTED) return found;
  }
}

// The latest commit of a repository's branch `branch`, its ID, or null where Forgejo names none.
// `ask(path)` as commitsFrom() has it.
export async function branchHead(ask, branch) {
  const head = (await (await ask(`/branches/${branch}`)).json())?.commit?.id;
  return typeof head === 'string' ? head : null;
}

// The files of a repository as the commit `head` left them, each { path, version, size }, `version` the
// ID of its contents and `size` how many bytes they are, read page after page. `ask(path)` as commitsFrom() has it.
export async function filesAt(ask, head) {
  const files = [];
  for (let page = 1; ; page += 1) {
    const { tree, truncated } = await (await ask(`/git/trees/${encodeURIComponent(head)}?recursive=true&per_page=1000&page=${page}`)).json();
    for (const { path, type, sha, size } of tree ?? []) if (type === 'blob') files.push({ path, version: sha, size });
    if (!truncated) return files;
  }
}

// The teams of `organisation`, as Forgejo shows them to `token`, a credential that may read them
// (ADR 0008): members(name), the logins of the members of the team `name`, none where it has no
// such team, and accounts(name), the members as Forgejo's API gives a user to the instance's
// account, with their address and when they last signed in. Who is in a team Forgejo tells only
// those in it and the instance administrator, so the token is one of the instance's account that
// can read the teams and nothing else. The teams, and a team's members, are read page after page,
// so that none past the first is missed.
export function organisationTeams({ forgejo, organisation, token, get = fetch }) {
  const every = (path) => everyListed(path, async (asked) => {
    const answer = await get(`${forgejo}/api/v1${asked}`, { headers: { authorization: `token ${token}` } });
    if (!answer.ok) throw new Error(`Forgejo answered ${answer.status} to ${path}`);
    return answer.json();
  });
  let teams = null;
  const accounts = async (name) => {
    teams ??= every(`/orgs/${encodeURIComponent(organisation)}/teams`);
    const team = (await teams).find((one) => one.name === name);
    return team ? every(`/teams/${team.id}/members`) : [];
  };
  return {
    accounts,
    members: async (name) => (await accounts(name)).map(({ login }) => login),
  };
}

// Forgejo's page of a forgotten password, where a person asks for the mail of its account
// recovery, which has its form only where Forgejo can send mail (ADR 0007).
export const FORGOT_PASSWORD = '/user/forgot_password';
// The form's field of the address the mail goes to, as Forgejo 17.0.2 writes it.
const MAIL_FIELD = /<input\b[^>]*\bname="email"/;

// Whether a page of Forgejo's holds the form of a forgotten password.
export const holdsMailForm = (page) => MAIL_FIELD.test(page);

// Asks Forgejo at `forgejo` for the mail of its account recovery to `email`, on its page of a
// forgotten password, as a person would, which needs no credential, and whose link leads straight
// to choosing a password: whether Forgejo sent it. Within three minutes of the last to the same
// account Forgejo sends none, and shows the form again.
export async function askRecoveryMail({ forgejo, get = fetch }, email) {
  const answer = await get(`${forgejo}${FORGOT_PASSWORD}`, {
    method: 'POST',
    redirect: 'manual',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ email }),
  });
  if (answer.status !== 200) throw new Error(`asking for the mail of account recovery: ${answer.status}`);
  return !holdsMailForm(await answer.text());
}

// Whether Forgejo at `forgejo` can send mail, as its page of a forgotten password says: with no
// mailer set, it shows a notice in place of the form, since Forgejo's API says nothing of its
// mailer (ADR 0007).
export async function forgejoSendsMail({ forgejo, get = fetch }) {
  const answer = await get(`${forgejo}${FORGOT_PASSWORD}`, { redirect: 'manual' });
  if (!answer.ok) throw new Error(`Forgejo answered ${answer.status} to ${FORGOT_PASSWORD}`);
  return holdsMailForm(await answer.text());
}
