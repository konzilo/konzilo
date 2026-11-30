// What the accounts' program asks of the site's Forgejo (ADR 0008), by the one credential that may
// make an account and change a team, a token of the instance's account with `write:admin` and
// `write:organization`, and `read:user`, without which Forgejo tells no token of an account by its
// name: a colleague added, with a password nobody is given, put in the team of their role and in no
// other; a role changed; a colleague removed, their sign-in shut (`prohibit_login`, which Forgejo
// checks at every call, a token's too) and out of every team, the account kept so that every
// form's history still names them; the removed accounts listed; one given a role again, or
// deleted; and the one mail of Forgejo's account recovery sent them, whose link
// leads straight to choosing their own password, after which Forgejo asks for their second factor
// (ADR 0007). Forgejo 17.0.2's notice of a new account links only to the page of a forgotten
// password, where the person would have to ask for a second mail, so no notice is sent, and the
// mail is asked for on that page as the person would ask for it, which needs no credential.

import { randomBytes } from 'node:crypto';

import { accountName, FORGOT_PASSWORD, forgejoSendsMail, holdsMailForm } from '../forgejo.js';
import { CORE_ACCOUNTS, putInRoleTeam, roleOf, ROLES } from '../people.js';

// How many of a list Forgejo is asked for at a time.
const LISTED = 50;
// The accounts no person has, which no request touches: the ones Konzilo makes itself.
const CORE = new Set(CORE_ACCOUNTS.map((name) => name.toLowerCase()));

// Whether `user` is an account the instance made for a person: never the instance administrator,
// nor an account Konzilo makes itself.
const isPerson = (user) => typeof user?.login === 'string' && user.is_admin !== true && !CORE.has(user.login.toLowerCase());

// Whether an account has ever signed in, by when Forgejo says it last did: never, for an account
// made by the API, is the start of 1970.
export const hasSignedIn = (user) => Date.parse(user?.last_login ?? '') > 0;

// `forgejo`: where to ask, behind the proxy. `organisation`: the site's. `token`: the accounts'
// credential. `password()`: a password nobody is given, which the account is made with.
//
// Gives { add(colleague), setRole(login, role), remove(login), removed(), restore(login, role),
// delete(login, typed), sendLink(login) }, each with what came of it, or a refusal by its reason.
export function forgejoAccounts({ forgejo, organisation, token, get = fetch, password = () => randomBytes(24).toString('base64url') }) {
  const call = async (method, path, body) => {
    const answer = await get(`${forgejo}/api/v1${path}`, {
      method,
      headers: { authorization: `token ${token}`, ...(body ? { 'content-type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await answer.text();
    return { status: answer.status, body: text && answer.headers.get('content-type')?.includes('json') ? JSON.parse(text) : text };
  };
  // Each of a list of Forgejo's, read a page at a time.
  const every = async (path, what) => {
    const found = [];
    for (let page = 1; ; page += 1) {
      const listed = await call('GET', `${path}?limit=${LISTED}&page=${page}`);
      if (listed.status !== 200) throw new Error(`listing ${what}: ${listed.status}`);
      found.push(...listed.body);
      if (listed.body.length < LISTED) return found;
    }
  };
  const teams = () => every(`/orgs/${encodeURIComponent(organisation)}/teams`, 'the teams');
  // Everyone with a role, by login in lower case, each { user, role }, never the instance
  // administrator or an account Konzilo makes, with `all` the site's teams.
  const withRoles = async (all) => {
    const found = new Map();
    for (const team of Object.values(ROLES)) {
      const id = all.find((one) => one.name === team)?.id;
      if (id === undefined) continue;
      for (const user of await every(`/teams/${id}/members`, `the members of ${team}`)) {
        if (!isPerson(user)) continue;
        const key = user.login.toLowerCase();
        found.set(key, { user, teams: [...found.get(key)?.teams ?? [], team] });
      }
    }
    return new Map([...found].map(([key, { user, teams: of }]) => [key, { user, role: roleOf(of) }]));
  };
  // Whether taking `login` out of the role of Admin leaves the site with none: the Admins counted
  // are those the build counts, whose sign-in is open.
  const lastAdmin = (people, login) => people.get(login.toLowerCase())?.role === 'admin'
    && ![...people].some(([key, { user, role }]) => key !== login.toLowerCase() && role === 'admin' && user.prohibit_login !== true);
  // The mail of Forgejo's account recovery to `email`, asked for on the page of a forgotten
  // password: whether Forgejo sent it. Within three minutes of the last to the same account
  // Forgejo sends none, and shows the form again.
  const recoveryMail = async (email) => {
    const answer = await get(`${forgejo}${FORGOT_PASSWORD}`, {
      method: 'POST',
      redirect: 'manual',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ email }),
    });
    if (answer.status !== 200) throw new Error(`asking for the mail of account recovery: ${answer.status}`);
    return !holdsMailForm(await answer.text());
  };
  // The account `login`, as Forgejo gives it to the instance's account, or null where it has none.
  const accountOf = async (login) => {
    const found = await call('GET', `/users/${encodeURIComponent(login)}`);
    if (found.status === 404) return null;
    if (found.status !== 200) throw new Error(`looking for the account ${login}: ${found.status}`);
    return found.body;
  };

  // Whether `login` is in the team `id`.
  const inTeam = async (id, login) => {
    const asked = await call('GET', `/teams/${id}/members/${encodeURIComponent(login)}`);
    if (![200, 404].includes(asked.status)) throw new Error(`asking whether ${login} is in team ${id}: ${asked.status}`);
    return asked.status === 200;
  };
  // Whether `user` is shut and in none of `all`, the site's teams: a removed account, where it is a
  // person's.
  const isRemoved = async (user, all) => {
    if (!isPerson(user) || user.prohibit_login !== true) return false;
    for (const { id } of all) if (await inTeam(id, user.login)) return false;
    return true;
  };
  // Whether `user` is what an earlier add of the same colleague left, which adding them again as
  // `role` with `email` completes: a person's account, its sign-in open, never signed in, with that
  // address, and in none of `all`, the site's teams, but that role's, where an add the service
  // stopped waiting for went on to the end.
  const isUnfinished = async (user, all, { email, role }) => {
    if (!isPerson(user) || user.prohibit_login === true || hasSignedIn(user)) return false;
    if (typeof user.email !== 'string' || user.email.toLowerCase() !== email.toLowerCase()) return false;
    for (const { id, name } of all) if (name !== ROLES[role] && await inTeam(id, user.login)) return false;
    return true;
  };
  // `login` put in the team of `role`, and the mail of account recovery sent to `email`: { added,
  // sent }.
  const complete = async (login, role, email) => {
    await putInRoleTeam(call, await teams(), { name: login, team: ROLES[role] });
    return { added: true, sent: await recoveryMail(email) };
  };
  // The account `login`, just made and never signed in to, taken out of each team of the site it is
  // in, where the teams can be read, and deleted, never by Forgejo's purge, which would delete what
  // it owns.
  const unmake = async (login) => {
    const all = await teams().catch(() => []);
    for (const { id, name } of all) {
      if (!await inTeam(id, login)) continue;
      const taken = await call('DELETE', `/teams/${id}/members/${encodeURIComponent(login)}`);
      if (taken.status !== 204) throw new Error(`taking ${login} out of ${name}: ${taken.status}`);
    }
    const deleted = await call('DELETE', `/admin/users/${encodeURIComponent(login)}`);
    if (deleted.status !== 204) throw new Error(`deleting the account ${login}: ${deleted.status} ${JSON.stringify(deleted.body)}`);
  };
  // Opens or shuts `login`'s sign-in.
  const shut = async (login, prohibited) => {
    const edited = await call('PATCH', `/admin/users/${encodeURIComponent(login)}`, { prohibit_login: prohibited });
    if (edited.status !== 200) throw new Error(`${prohibited ? 'shutting' : 'opening'} the sign-in of ${login}: ${edited.status} ${JSON.stringify(edited.body)}`);
  };

  return {
    // `colleague`: { login, name, email, role }, each as the service checked it. Gives { added,
    // sent }, `sent` false where Forgejo held the mail back, or { refused }: `noMail` where Forgejo
    // cannot send mail, so that nobody would know the first password; `removed`, with the account's
    // `login`, a removed account's name, which is given a role again in place of a new account;
    // `taken`, a name any other account has, the instance administrator's and the machine accounts'
    // among them; `emailTaken`, an address another account has; `emailRefused`, an address Forgejo
    // will not take for another reason, such as one it holds invalid; `notAllowed`, a name Forgejo
    // keeps for itself. Where anything after the account is made fails, the account is removed
    // again and the failure thrown, so that no account is left in no team; and adding the same
    // colleague again completes what an earlier add left, an account never signed in, with the same
    // address, in no team, as where the program stopped halfway, or in the same role's, as where
    // the service stopped waiting for it, with a new mail.
    async add({ login, name, email, role }) {
      if (!await forgejoSendsMail({ forgejo, get })) return { refused: 'noMail' };
      const found = await accountOf(login);
      if (found !== null) {
        const all = await teams();
        if (await isRemoved(found, all)) return { refused: 'removed', login: found.login };
        if (await isUnfinished(found, all, { email, role })) return complete(found.login, role, found.email);
        return { refused: 'taken' };
      }
      const made = await call('POST', '/admin/users', {
        username: login,
        full_name: name,
        email,
        password: password(),
        must_change_password: false,
        send_notify: false,
        visibility: 'private',
      });
      if (made.status === 422) {
        const message = String(made.body?.message ?? '');
        if (/already exists/i.test(message)) return { refused: 'taken' };
        if (/e-?mail.*\b(?:already|in use)\b/i.test(message)) return { refused: 'emailTaken' };
        if (/e-?mail/i.test(message)) return { refused: 'emailRefused' };
        return { refused: 'notAllowed' };
      }
      if (made.status !== 201) throw new Error(`making the account ${login}: ${made.status} ${JSON.stringify(made.body)}`);
      try {
        return await complete(login, role, email);
      } catch (error) {
        // The account, which nobody has signed in to, goes again, so that no account is left in no
        // team and adding again works; where it cannot, adding again completes it.
        try {
          await unmake(login);
        } catch (failed) {
          error.message += `; and the account ${login} made for it could not be removed: ${failed.message}`;
        }
        throw error;
      }
    },

    // `login`, who has a role, given `role` in its place: put in that role's team and taken out of
    // the other two. Gives { changed: true }, or { refused }: `unknown` for an account with no
    // role, the instance administrator's and those of the machine accounts among them; `lastAdmin`
    // where it would leave the site with no Admin.
    async setRole(login, role) {
      const all = await teams();
      const people = await withRoles(all);
      const person = people.get(login.toLowerCase());
      if (person === undefined) return { refused: 'unknown' };
      if (role !== 'admin' && lastAdmin(people, login)) return { refused: 'lastAdmin' };
      await putInRoleTeam(call, all, { name: person.user.login, team: ROLES[role] });
      return { changed: true };
    },

    // `login`, who has a role, removed: their sign-in shut, and then taken out of every team of the
    // site, so that a removal left half done is still listed with its role, and the account kept,
    // so that every form's history still names them. Gives { removed: true }, or { refused } as
    // setRole() does.
    async remove(login) {
      const all = await teams();
      const people = await withRoles(all);
      const person = people.get(login.toLowerCase());
      if (person === undefined) return { refused: 'unknown' };
      if (lastAdmin(people, login)) return { refused: 'lastAdmin' };
      const { login: name } = person.user;
      await shut(name, true);
      for (const { id, name: team } of all) {
        if (!await inTeam(id, name)) continue;
        const taken = await call('DELETE', `/teams/${id}/members/${encodeURIComponent(name)}`);
        if (taken.status !== 204) throw new Error(`taking ${name} out of ${team}: ${taken.status} ${JSON.stringify(taken.body)}`);
      }
      return { removed: true };
    },

    // Every removed account, { removed: [{ login, name, email }] } by login: an account made for a
    // person, shut, and in none of the site's teams.
    async removed() {
      const all = await teams();
      const inTeams = new Set();
      for (const { id, name } of all) for (const user of await every(`/teams/${id}/members`, `the members of ${name}`)) inTeams.add(user.login.toLowerCase());
      const removed = (await every('/admin/users', 'the accounts'))
        .filter((user) => isPerson(user) && user.prohibit_login === true && !inTeams.has(user.login.toLowerCase()))
        .map((user) => ({ login: user.login, name: accountName(user), email: typeof user.email === 'string' ? user.email : '' }));
      return { removed: removed.sort((one, other) => one.login.localeCompare(other.login)) };
    },

    // A removed account, `login`, given `role`: put in that role's team alone of the three, and
    // its sign-in opened, in that order, so that a step left half done is still listed. Also mends
    // a removal left half done, a shut account still in a team. Gives { restored: true }, or
    // { refused: 'unknown' } for an account that is not shut, or is no person's.
    async restore(login, role) {
      const user = await accountOf(login);
      if (!isPerson(user) || user.prohibit_login !== true) return { refused: 'unknown' };
      await putInRoleTeam(call, await teams(), { name: user.login, team: ROLES[role] });
      await shut(user.login, false);
      return { restored: true };
    },

    // A removed account, `login`, deleted from Forgejo once `typed`, the name an Admin typed to
    // confirm it, is its username as Forgejo has it, exactly, case included, after which its
    // username and address are free again. Never with Forgejo's purge, which would delete the
    // repositories and packages the account owns: a removed account is out of every team of the
    // site, and so out of its organisation, and where Forgejo still refuses it, since it owns
    // something or belongs to another organisation, nothing is deleted. Gives { deleted: true }, or
    // { refused }: `unknown` for an account that is not removed, the instance administrator's and
    // those of the machine accounts among them; `mismatch` where the name typed is not its
    // username; `holds` for one Forgejo deletes only with a purge.
    async delete(login, typed) {
      const user = await accountOf(login);
      if (!await isRemoved(user, await teams())) return { refused: 'unknown' };
      if (typed !== user.login) return { refused: 'mismatch' };
      const deleted = await call('DELETE', `/admin/users/${encodeURIComponent(user.login)}`);
      if (deleted.status === 422) return { refused: 'holds' };
      if (deleted.status !== 204) throw new Error(`deleting the account ${user.login}: ${deleted.status} ${JSON.stringify(deleted.body)}`);
      return { deleted: true };
    },

    // A new mail of account recovery to `login`, who has a role and has never signed in. Gives
    // { sent: true }, or { refused }: `unknown` for an account with no role, the instance
    // administrator's and those of the machine accounts among them, and one Forgejo does not have;
    // `signedIn` for one that has; `noMail` where Forgejo cannot send mail; `tooSoon` where it sent
    // one within the last minutes.
    async sendLink(login) {
      const user = await accountOf(login);
      if (user === null || user.is_admin === true) return { refused: 'unknown' };
      const all = await teams();
      let member = false;
      for (const team of Object.values(ROLES)) {
        const id = all.find((one) => one.name === team)?.id;
        if (id === undefined) continue;
        const asked = await call('GET', `/teams/${id}/members/${encodeURIComponent(user.login)}`);
        if (asked.status === 200) member = true;
        else if (asked.status !== 404) throw new Error(`asking whether ${login} is in ${team}: ${asked.status}`);
      }
      if (!member) return { refused: 'unknown' };
      if (hasSignedIn(user)) return { refused: 'signedIn' };
      if (!await forgejoSendsMail({ forgejo, get })) return { refused: 'noMail' };
      return await recoveryMail(user.email) ? { sent: true } : { refused: 'tooSoon' };
    },
  };
}
