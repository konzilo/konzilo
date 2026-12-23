// `konzilo first-password <name>` (ADR 0006, ADR 0003, ADR 0007): a person's way in where no mail
// can bring one, after a scrubbed import, which leaves no one a password or a second factor, and as
// a reset done by command. Run in the site's folder while the site runs, it gives the person a new
// password, made here, never typed, so that no shell's history keeps it, and printed once, which
// Forgejo has them change at their first sign-in; it removes their second factor, which Forgejo
// then has them set up; and it forgets the key of it `state` kept, on a local copy, so that the
// `code` command gives no code that no longer works. The password goes through Forgejo's API, as
// the seed's and the accounts' program's do, from a container of the seed's own on the project's
// network, which reads it on its standard input and the instance's token from `state`, so that it
// is on no command line any list of processes shows. The second factor goes by Forgejo's own
// command, in the project's running Forgejo, which takes nothing secret.

import { randomBytes } from 'node:crypto';

import { everyListed, INSTANCE_ACCOUNT, must } from '../forgejo.js';
import { isCoreAccount } from '../people.js';
import { dockerOf, startOf } from './compose-project.js';
import { Refusal } from './refusal.js';

// A first password that cannot be given, said in plain words.
export class FirstPasswordRefusal extends Refusal {}

// A password of 24 characters, letters, digits, `-` and `_`, from 18 random bytes.
const makePassword = () => randomBytes(18).toString('base64url');

// Gives the person `name` of the site in `folder` a first password, `password`, one made here
// where none is given, and gives { login, password }, `login` as Forgejo writes the account's name.
// `server`: whether the site is a server's, which says how it is started.
export async function firstPassword({ folder, name, docker = dockerOf({ folder }), password = makePassword(), server = false }) {
  if (name.toLowerCase() === INSTANCE_ACCOUNT) {
    throw new FirstPasswordRefusal(`the instance's account, ${INSTANCE_ACCOUNT}, takes the password in this machine's instance-password, which the import gave it, and its second factor from the seed`);
  }
  if (isCoreAccount(name)) throw new FirstPasswordRefusal(`${name} is an account of Konzilo's own, whose credential the seed makes; no person signs in as it`);
  if (!docker.compose('ps', '--status', 'running', '--services').split('\n').includes('forgejo')) {
    throw new FirstPasswordRefusal(`Forgejo does not run, and it gives the password: start the site with ${startOf(server)}, and ask again`);
  }
  const given = JSON.parse(docker.composeWith({ input: password }, 'run', '--rm', '--no-deps', '-T', 'seed', 'node', '/konzilo/src/archive/in-container.js', 'first-password', name).trim().split('\n').at(-1));
  if (given.missing) throw new FirstPasswordRefusal(`Forgejo has no account ${name}. The Users page lists the site's people`);
  docker.compose('exec', '-T', 'forgejo', 'forgejo', 'admin', 'user', 'reset-mfa', `--username=${given.login}`);
  return { login: given.login, password };
}

// In the project, from the seed's container: gives the person `name` the password `password`
// through the API of Forgejo at `forgejo`, by the instance's token `token`, to be changed at their
// first sign-in: { login }, as Forgejo writes the account's name, or { missing } where Forgejo has
// no such person, in which case nothing is changed. Forgejo's list of people holds no organisation.
export async function givePassword({ forgejo, token, name, password, get = fetch }) {
  const call = async (method, path, body) => {
    const answer = await get(`${forgejo}/api/v1${path}`, {
      method,
      headers: { authorization: `token ${token}`, ...(body ? { 'content-type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await answer.text();
    return { status: answer.status, body: text && answer.headers.get('content-type')?.includes('json') ? JSON.parse(text) : text };
  };
  const users = await everyListed('/admin/users', async (path) => must('listing the accounts', await call('GET', path), 200));
  const login = users.find((user) => user.login.toLowerCase() === name.toLowerCase())?.login;
  if (!login) return { missing: true };
  must(`giving ${login} a first password`, await call('PATCH', `/admin/users/${encodeURIComponent(login)}`, { password, must_change_password: true }), 200);
  return { login };
}
