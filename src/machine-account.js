// A machine account's credential, as the seed keeps one (ADR 0007): an account of Konzilo's own,
// the builder's, a reader's, the feed reader's or a data source's, whose token alone it is for, in
// a volume of its own. Its password nobody keeps, since the token is all it is for, and its second
// factor's key `state` keeps. Where Forgejo has the account already and its token is gone, as
// after an import, which brings Forgejo's data and leaves the volumes of credentials behind, the
// account is given a new password through the instance's credential, signed in with the second
// factor `state` kept, or one enrolled anew, and a new token is made.

import { randomBytes } from 'node:crypto';

import { must } from './forgejo.js';

// `call(method, path, body)`: Forgejo's API as the instance's account. `enrol(name, password,
// keyFile)`: the account's second factor's key, kept in `state` under `keyFile`, enrolled where
// it keeps none. `token(name, password, key, scopes)`: a token made by signing in as the account.
// `exists(file)` and `write(file, text)`: the account's token's file. `grant()`: what the account
// may do, given each time its token is made.
export async function keepMachineAccount({ call, enrol, token, exists, write }, { name, tokenFile, scopes, keyFile = `${name}-totp`, grant }) {
  if (exists(tokenFile)) return;
  const password = randomBytes(24).toString('base64url');
  const found = await call('GET', `/users/${encodeURIComponent(name)}`);
  must(`looking for the account ${name}`, found, 200, 404);
  if (found.status === 200) {
    must(`giving the account ${name} a new password`, await call('PATCH', `/admin/users/${encodeURIComponent(name)}`, { password, must_change_password: false }), 200);
  } else {
    must(`making the account ${name}`, await call('POST', '/admin/users', {
      username: name,
      email: `${name}@localhost.invalid`,
      password,
      must_change_password: false,
      send_notify: false,
      visibility: 'private',
    }), 201);
  }
  const key = await enrol(name, password, keyFile);
  await grant();
  write(tokenFile, `${await token(name, password, key, scopes)}\n`);
}
