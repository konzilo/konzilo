// What the accounts' program asks of the site's Forgejo (ADR 0008), by the one credential that may
// make an account and change a team, a token of the instance's account with `write:admin` and
// `write:organization`, and `read:user`, without which Forgejo tells no token of an account by its
// name: a colleague added, with a password nobody is given, put in the team of
// their role and in no other; and the one mail of Forgejo's account recovery sent them, whose link
// leads straight to choosing their own password, after which Forgejo asks for their second factor
// (ADR 0007). Forgejo 17.0.2's notice of a new account links only to the page of a forgotten
// password, where the person would have to ask for a second mail, so no notice is sent, and the
// mail is asked for on that page as the person would ask for it, which needs no credential.

import { randomBytes } from 'node:crypto';

import { FORGOT_PASSWORD, forgejoSendsMail, holdsMailForm } from '../forgejo.js';
import { putInRoleTeam, ROLES } from '../people.js';

// Whether an account has ever signed in, by when Forgejo says it last did: never, for an account
// made by the API, is the start of 1970.
export const hasSignedIn = (user) => Date.parse(user?.last_login ?? '') > 0;

// `forgejo`: where to ask, behind the proxy. `organisation`: the site's. `token`: the accounts'
// credential. `password()`: a password nobody is given, which the account is made with.
//
// Gives { add(colleague), sendLink(login) }, each with what came of it, or a refusal by its reason.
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
  const teams = async () => {
    const listed = await call('GET', `/orgs/${encodeURIComponent(organisation)}/teams`);
    if (listed.status !== 200) throw new Error(`listing the teams: ${listed.status}`);
    return listed.body;
  };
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

  return {
    // `colleague`: { login, name, email, role }, each as the service checked it. Gives { added,
    // sent }, `sent` false where Forgejo held the mail back, or { refused }: `noMail` where Forgejo
    // cannot send mail, so that nobody would know the first password; `taken`, a name any account
    // has, the instance administrator's and the machine accounts' among them; `emailTaken`, an
    // address another account has; `notAllowed`, a name Forgejo keeps for itself.
    async add({ login, name, email, role }) {
      if (!await forgejoSendsMail({ forgejo, get })) return { refused: 'noMail' };
      if (await accountOf(login) !== null) return { refused: 'taken' };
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
        if (/e-?mail/i.test(message)) return { refused: 'emailTaken' };
        return { refused: 'notAllowed' };
      }
      if (made.status !== 201) throw new Error(`making the account ${login}: ${made.status} ${JSON.stringify(made.body)}`);
      await putInRoleTeam(call, await teams(), { name: login, team: ROLES[role] });
      return { added: true, sent: await recoveryMail(email) };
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
