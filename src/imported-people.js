// People after a scrubbed import (ADR 0006, ADR 0007): the archive held no password and no second
// factor, so no person can sign in, and the seed's first start after the import lets them in, which
// it knows by the mark the import leaves in `state`. On a local copy every person gets the known
// password the local copy's own people have, and a second factor whose key `state` keeps, so that
// the `code` command gives their code, and no mail goes out. Elsewhere, where Forgejo sends mail,
// every person gets the link of its account recovery, which leads to choosing a password, after
// which Forgejo asks for a second factor. Otherwise whoever runs the site gives each a first
// password with `konzilo first-password <name>`, and the log says so. The instance's account and
// the machine accounts get their own credentials from the seed, and a removed person stays out.

import { everyListed, must } from './forgejo.js';
import { isCoreAccount, keyFileOf } from './people.js';

// The mark in `state` that a scrubbed import leaves for the seed's next start.
export const SCRUBBED_IMPORT = 'scrubbed-import';

// Whether `user` is a person who may sign in: not the instance's account, not one of Konzilo's
// own, and not removed.
const isPerson = (user) => user.is_admin !== true && !isCoreAccount(user.login) && user.prohibit_login !== true;

//   call          Forgejo's API as the instance's account: (method, path, body) => { status, body }
//   local         whether this is a local copy (ADR 0002)
//   sendsMail     () => whether Forgejo sends mail, as forgejoSendsMail() of forgejo.js says
//   passwordOf    a person's known password on a local copy, by their name
//   enrol         (name, password) => { key } or { refused }, as enrolSecondFactor() of forgejo.js
//   remember      (file, key), which keeps a key in `state`
//   account       the name whose key is `account-totp` (people.js, keyFileOf())
//   recoveryMail  (email) => whether Forgejo sent the mail of account recovery to `email`
//   log           a line of the seed's log
export async function letImportedPeopleIn({ call, local, sendsMail, passwordOf, enrol, remember, account, recoveryMail, log }) {
  const users = await everyListed('/admin/users', async (path) => must('listing the accounts', await call('GET', path), 200));
  const people = users.filter(isPerson);
  if (people.length === 0) return;
  const names = (list) => list.map(({ login }) => login).join(', ');
  if (local) {
    const unenrolled = [];
    for (const { login } of people) {
      const password = passwordOf(login);
      must(`giving ${login} the local copy's password`, await call('PATCH', `/admin/users/${encodeURIComponent(login)}`, { password, must_change_password: false }), 200);
      const enrolled = await enrol(login, password);
      if (enrolled.key) remember(keyFileOf(login, account), enrolled.key);
      else unenrolled.push(`${login} (${enrolled.refused === 'password' ? 'Forgejo did not sign them in with it' : 'they have a second factor already'})`);
    }
    log(`seed: after the scrubbed import, ${names(people)} sign in with the local copy's password and the code the code command gives.`);
    if (unenrolled.length > 0) log(`seed: no second factor could be enrolled for ${unenrolled.join(', ')}, so the code command gives no code for them.`);
    return;
  }
  if (await sendsMail()) {
    const reached = [];
    const missed = [];
    for (const person of people) {
      if (typeof person.email === 'string' && person.email !== '' && await recoveryMail(person.email)) reached.push(person);
      else missed.push(person);
    }
    if (reached.length > 0) log(`seed: after the scrubbed import, Forgejo sent a link to choose a password to ${names(reached)}.`);
    for (const { login } of missed) log(`seed: after the scrubbed import, no link reached ${login}; give them a first password with: konzilo first-password ${login}`);
    return;
  }
  log(`seed: after the scrubbed import, ${names(people)} have no password, and Forgejo sends no mail. Give each a first password with: konzilo first-password <name>`);
}
