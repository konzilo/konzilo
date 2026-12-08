// `konzilo first-password <name>` (ADR 0006, ADR 0003, ADR 0007): a person's way in where no mail
// can bring one, after a scrubbed import, which leaves no one a password or a second factor, and as
// a reset done by command. Run in the site's folder while the site runs, it gives the person a new
// password, made here, never typed, so that no shell's history keeps it, and printed once, which
// Forgejo has them change at their first sign-in; it removes their second factor, which Forgejo
// then has them set up; and it forgets the key of it `state` kept, on a local copy, so that the
// `code` command gives no code that no longer works. Each by Forgejo's own commands, in the
// project's running Forgejo, and in a throwaway container for `state`.

import { randomBytes } from 'node:crypto';
import { readFileSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { INSTANCE_ACCOUNT } from '../forgejo.js';
import { ACCOUNT_NAME, isCoreAccount, keyFileOf } from '../people.js';
import { dockerOf } from './compose-project.js';

// A first password that cannot be given, said in plain words.
export class FirstPasswordRefusal extends Error {
  constructor(message) {
    super(message);
    this.name = 'FirstPasswordRefusal';
  }
}

// A password of 24 characters, letters, digits, `-` and `_`, from 18 random bytes.
const makePassword = () => randomBytes(18).toString('base64url');

const forgejo = (docker, ...args) => docker.compose('exec', '-T', 'forgejo', 'forgejo', 'admin', 'user', ...args);

// Gives the person `name` of the site in `folder` a first password, `password`, one made here
// where none is given, and gives { login, password }, `login` as Forgejo writes the account's name.
export async function firstPassword({ folder, name, docker = dockerOf({ folder }), password = makePassword() }) {
  if (name.toLowerCase() === INSTANCE_ACCOUNT) {
    throw new FirstPasswordRefusal(`The instance's account, ${INSTANCE_ACCOUNT}, takes the password in this machine's instance-password, which the import gave it, and its second factor from the seed.`);
  }
  if (isCoreAccount(name)) throw new FirstPasswordRefusal(`${name} is an account of Konzilo's own, whose credential the seed makes; no person signs in as it.`);
  const project = docker.project();
  if (!docker.compose('ps', '--status', 'running', '--services').split('\n').includes('forgejo')) {
    throw new FirstPasswordRefusal('Forgejo does not run, and it gives the password: start the site with docker compose up --wait, and ask again.');
  }
  const login = forgejo(docker, 'list').split('\n').slice(1).map((line) => line.trim().split(/\s+/)[1]).find((one) => one?.toLowerCase() === name.toLowerCase());
  if (!login) throw new FirstPasswordRefusal(`Forgejo has no account ${name}. The Users page lists the site's people.`);
  forgejo(docker, 'change-password', `--username=${login}`, `--password=${password}`, '--must-change-password');
  forgejo(docker, 'reset-mfa', `--username=${login}`);
  docker.run({ image: project.images.core, volumes: { [project.volumes.state]: '/state' }, command: ['node', '/konzilo/src/archive/in-container.js', 'forget-key', login] });
  return { login, password };
}

const exists = (file) => {
  try {
    return statSync(file).isFile();
  } catch {
    return false;
  }
};

// Forgets the key of the second factor of the person `name` that the seed keeps in `state`, the
// folder `folder` (src/people.js, keyFileOf()): { forgot }, whether there was one.
export function forgetKey(folder, name) {
  const account = exists(join(folder, ACCOUNT_NAME)) ? readFileSync(join(folder, ACCOUNT_NAME), 'utf8').trim() : null;
  const file = join(folder, keyFileOf(name, account));
  if (!exists(file)) return { forgot: false };
  rmSync(file);
  return { forgot: true };
}
