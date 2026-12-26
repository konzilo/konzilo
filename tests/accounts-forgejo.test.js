// What the accounts' program asks of Forgejo (ADR 0008), against a stand-in that answers as
// Forgejo 17.0.2 does: a colleague added with a password nobody keeps, put in their role's team and
// no other, and sent the one mail of Forgejo's account recovery, whose link leads straight to
// choosing a password; a name or an address that is taken refused, the instance administrator's
// among them; a new link sent to whoever has not signed in yet; and nothing done where Forgejo
// cannot send mail. The whole is proved against a real Forgejo in the acceptance suite's
// users.test.js.

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { forgejoAccounts } from '../src/accounts/forgejo.js';
import { forgejoSendsMail } from '../src/forgejo.js';

const TOKEN = 'accounts-token';
const NEVER = '1970-01-01T00:00:00Z';

// The page of a forgotten password as Forgejo 17.0.2 writes it: with its form where it can send
// mail, without where it cannot, and, after a mail is sent, with what it said instead of the form.
const FORM = '<form method="post"><input id="email" name="email" type="email"  value="" autofocus required></form>';
const DISABLED = '<p class="center">Account recovery is disabled because no email is set up.</p>';
const SENT = '<p>A confirmation email has been sent to <b>ebba@example.org</b>.</p>';

const answerOf = (body, status = 200, type = 'application/json') => new Response(status === 204 ? null : typeof body === 'string' ? body : JSON.stringify(body), { status, headers: { 'content-type': type } });

// A stand-in for Forgejo: its accounts, the site's teams, whether it sends mail, and the mails it
// sent, each by its address, as `sent` lists them. `failing`: what answers 500, of 'teams' (reading
// the site's teams), 'put' (putting an account in a team) and 'mail' (asking for the mail of
// account recovery), until it is emptied.
function standIn({ mail = true, heldBack = [], owning = [], failing = new Set() } = {}) {
  const users = new Map([
    ['konzilo', { login: 'konzilo', email: 'konzilo@localhost.invalid', is_admin: true, prohibit_login: false, last_login: '2026-11-30T08:00:00Z' }],
    ['anna', { login: 'anna', full_name: 'Anna Admin', email: 'anna@example.org', is_admin: false, prohibit_login: false, last_login: '2026-11-30T08:00:00Z' }],
    ['builder', { login: 'builder', email: 'builder@localhost.invalid', is_admin: false, prohibit_login: false, last_login: '2026-11-30T08:00:00Z' }],
  ]);
  const teams = [{ id: 1, name: 'Owners' }, { id: 2, name: 'admins' }, { id: 3, name: 'editors' }, { id: 4, name: 'reviewers' }];
  const members = new Map([[1, new Set(['konzilo'])], [2, new Set(['anna'])], [3, new Set()], [4, new Set()]]);
  const sent = [];
  const limited = new Set(heldBack);
  const made = [];
  const patched = [];
  const deleted = [];
  // The accounts that own a repository or a package, or belong to an organisation, which Forgejo
  // deletes only with a purge.
  const holding = new Set(owning);
  const get = async (url, init = {}) => {
    const { pathname, searchParams } = new URL(url);
    const method = init.method ?? 'GET';
    // Forgejo's lists come a page at a time; the stand-in's fit on the first.
    const paged = (list) => answerOf(Number(searchParams.get('page') ?? 1) > 1 ? [] : list);
    if (pathname === '/user/forgot_password') {
      if (method === 'GET') return answerOf(`<html>${mail ? FORM : DISABLED}</html>`, 200, 'text/html');
      if (!mail) return answerOf('<html>Not found</html>', 404, 'text/html');
      if (failing.has('mail')) return answerOf('<html>Internal Server Error</html>', 500, 'text/html');
      const email = new URLSearchParams(init.body.toString()).get('email');
      const user = [...users.values()].find((one) => one.email === email);
      if (user && limited.has(user.login)) return answerOf(`<html>${FORM}</html>`, 200, 'text/html');
      if (user) {
        limited.add(user.login);
        sent.push({ to: email, link: `/user/recover_account?code=${user.login}-code` });
      }
      return answerOf(`<html>${SENT}</html>`, 200, 'text/html');
    }
    assert.equal(init.headers?.authorization, `token ${TOKEN}`, `the accounts' token for ${method} ${pathname}`);
    const user = /^\/api\/v1\/users\/([^/]+)$/.exec(pathname);
    if (user && method === 'GET') {
      const found = users.get(decodeURIComponent(user[1]).toLowerCase());
      return found ? answerOf(found) : answerOf({ message: 'user does not exist' }, 404);
    }
    if (pathname === '/api/v1/admin/users' && method === 'POST') {
      const given = JSON.parse(init.body);
      made.push(given);
      if (users.has(given.username.toLowerCase())) return answerOf({ message: 'user already exists [name: x]' }, 422);
      if ([...users.values()].some((one) => one.email === given.email)) return answerOf({ message: 'e-mail already in use [email: x]' }, 422);
      if (given.username === 'admin') return answerOf({ message: 'name is reserved [name: admin]' }, 422);
      if (given.email.endsWith('@invalid.example')) return answerOf({ message: `e-mail invalid [email: ${given.email}]` }, 422);
      if (given.email.startsWith('ö')) return answerOf({ message: `e-mail address contains unsupported character [email: ${given.email}]` }, 422);
      const account = { login: given.username, full_name: given.full_name, email: given.email, is_admin: false, prohibit_login: false, last_login: NEVER };
      users.set(given.username.toLowerCase(), account);
      return answerOf(account, 201);
    }
    if (pathname === '/api/v1/admin/users' && method === 'GET') return paged([...users.values()]);
    const edited = /^\/api\/v1\/admin\/users\/([^/]+)$/.exec(pathname);
    if (edited && method === 'PATCH') {
      const found = users.get(decodeURIComponent(edited[1]).toLowerCase());
      if (!found) return answerOf({ message: 'user does not exist' }, 404);
      const given = JSON.parse(init.body);
      patched.push([found.login, given]);
      Object.assign(found, given);
      return answerOf(found);
    }
    if (edited && method === 'DELETE') {
      const login = decodeURIComponent(edited[1]).toLowerCase();
      if (!users.has(login)) return answerOf({ message: 'user does not exist' }, 404);
      assert.equal(searchParams.get('purge'), null, 'never a purge, which deletes what the account owns');
      if (holding.has(login) || [...members.values()].some((team) => team.has(users.get(login).login))) return answerOf({ message: 'user still has ownership of repositories or membership of organizations' }, 422);
      deleted.push(users.get(login).login);
      users.delete(login);
      return answerOf(null, 204);
    }
    if (pathname === '/api/v1/orgs/site/teams' && method === 'GET') return failing.has('teams') ? answerOf({ message: 'broke' }, 500) : paged(teams);
    const listed = /^\/api\/v1\/teams\/(\d+)\/members$/.exec(pathname);
    if (listed && method === 'GET') return paged([...members.get(Number(listed[1]))].map((login) => users.get(login)));
    const member = /^\/api\/v1\/teams\/(\d+)\/members\/([^/]+)$/.exec(pathname);
    if (member) {
      const team = members.get(Number(member[1]));
      const login = decodeURIComponent(member[2]);
      if (method === 'GET') return team.has(login) ? answerOf(users.get(login)) : answerOf({ message: 'not found' }, 404);
      if (method === 'PUT') {
        if (failing.has('put')) return answerOf({ message: 'broke' }, 500);
        team.add(login);
        return answerOf(null, 204);
      }
      if (method === 'DELETE') {
        team.delete(login);
        return answerOf(null, 204);
      }
    }
    throw new Error(`the stand-in has no ${method} ${pathname}`);
  };
  const teamsOf = (login) => teams.filter(({ id }) => members.get(id).has(login)).map(({ name }) => name);
  return {
    get,
    users,
    sent,
    made,
    patched,
    deleted,
    teamsOf,
    // An account Forgejo has, `teams` naming the site's it is in.
    has: (user, inTeams = []) => {
      users.set(user.login, { is_admin: false, prohibit_login: false, last_login: '2026-11-30T08:00:00Z', ...user });
      for (const team of inTeams) members.get(teams.find(({ name }) => name === team).id).add(user.login);
    },
    join: (login, team) => members.get(teams.find(({ name }) => name === team).id).add(login),
    leave: (login, team) => members.get(teams.find(({ name }) => name === team).id).delete(login),
    signIn: (login) => {
      users.get(login).last_login = '2026-11-30T09:00:00Z';
    },
    wait: () => limited.clear(),
  };
}

const accountsOf = (forgejo) => forgejoAccounts({ forgejo: 'http://forgejo:3000', organisation: 'site', token: TOKEN, get: forgejo.get });
const EBBA = { login: 'ebba', name: 'Ebba Editor', email: 'ebba@example.org', role: 'editor' };

describe('whether Forgejo sends mail', () => {
  test('is read from its page of a forgotten password, which has its form only where it can', async () => {
    assert.equal(await forgejoSendsMail({ forgejo: 'http://forgejo:3000', get: standIn().get }), true);
    assert.equal(await forgejoSendsMail({ forgejo: 'http://forgejo:3000', get: standIn({ mail: false }).get }), false);
  });
});

describe('the Admins\' addresses', () => {
  test('are those of every person with the role whose sign-in is open, and nobody else\'s', async () => {
    const forgejo = standIn();
    forgejo.has({ login: 'adam', email: 'adam@example.org' }, ['admins']);
    forgejo.has({ login: 'shut', email: 'shut@example.org', prohibit_login: true }, ['admins']);
    forgejo.has({ login: 'ebba', email: 'ebba@example.org' }, ['editors']);
    assert.deepEqual(await accountsOf(forgejo).adminAddresses(), ['adam@example.org', 'anna@example.org']);
  });
});

describe('adding a colleague', () => {
  test('makes the account with a password nobody is given, puts it in its role\'s team alone, and sends one mail with the link to choose a password', async () => {
    const forgejo = standIn();
    assert.deepEqual(await accountsOf(forgejo).add(EBBA), { added: true, sent: true });
    const [made] = forgejo.made;
    assert.equal(made.username, 'ebba');
    assert.equal(made.full_name, 'Ebba Editor');
    assert.equal(made.email, 'ebba@example.org');
    assert.equal(made.send_notify, false, 'Forgejo\'s own notice links only to the page of a forgotten password');
    assert.equal(made.must_change_password, false);
    assert.match(made.password, /^.{24,}$/);
    assert.deepEqual(forgejo.teamsOf('ebba'), ['editors']);
    assert.deepEqual(forgejo.sent, [{ to: 'ebba@example.org', link: '/user/recover_account?code=ebba-code' }]);
  });

  test('puts an Admin in admins and a Reviewer in reviewers, each alone', async () => {
    const forgejo = standIn();
    await accountsOf(forgejo).add({ ...EBBA, login: 'adam', email: 'adam@example.org', role: 'admin' });
    await accountsOf(forgejo).add({ ...EBBA, login: 'rut', email: 'rut@example.org', role: 'reviewer' });
    assert.deepEqual(forgejo.teamsOf('adam'), ['admins']);
    assert.deepEqual(forgejo.teamsOf('rut'), ['reviewers']);
  });

  test('refuses a name that is taken, the instance administrator\'s and a machine account\'s among them, in any case, and makes nothing', async () => {
    const forgejo = standIn();
    for (const login of ['anna', 'konzilo', 'Konzilo', 'builder']) {
      assert.deepEqual(await accountsOf(forgejo).add({ ...EBBA, login }), { refused: 'taken' }, login);
    }
    assert.deepEqual(forgejo.made, []);
    assert.deepEqual(forgejo.sent, []);
  });

  test('refuses an address another account has, and a name Forgejo keeps for itself', async () => {
    const forgejo = standIn();
    assert.deepEqual(await accountsOf(forgejo).add({ ...EBBA, email: 'anna@example.org' }), { refused: 'emailTaken' });
    assert.deepEqual(await accountsOf(forgejo).add({ ...EBBA, login: 'admin' }), { refused: 'notAllowed' });
    assert.deepEqual(forgejo.sent, []);
  });

  test('refuses an address Forgejo will not take as refused, and never as taken', async () => {
    const forgejo = standIn();
    assert.deepEqual(await accountsOf(forgejo).add({ ...EBBA, email: 'ebba@invalid.example' }), { refused: 'emailRefused' });
    assert.deepEqual(await accountsOf(forgejo).add({ ...EBBA, email: 'öbba@example.org' }), { refused: 'emailRefused' });
    assert.equal(forgejo.users.has('ebba'), false);
  });

  test('makes no account where Forgejo cannot send mail, since nobody may know a first password', async () => {
    const forgejo = standIn({ mail: false });
    assert.deepEqual(await accountsOf(forgejo).add(EBBA), { refused: 'noMail' });
    assert.deepEqual(forgejo.made, []);
  });

  test('removes the account it made where anything after making it fails, so that adding again works', async () => {
    for (const step of ['teams', 'put', 'mail']) {
      const failing = new Set([step]);
      const forgejo = standIn({ failing });
      await assert.rejects(accountsOf(forgejo).add(EBBA), undefined, step);
      assert.equal(forgejo.users.has('ebba'), false, step);
      assert.deepEqual(forgejo.deleted, ['ebba'], step);
      failing.clear();
      assert.deepEqual(await accountsOf(forgejo).add(EBBA), { added: true, sent: true }, step);
      assert.deepEqual(forgejo.teamsOf('ebba'), ['editors'], step);
    }
  });

  test('completes, on adding again, an account an add that stopped halfway left in no team, never signed in, by its address', async () => {
    const forgejo = standIn();
    forgejo.has({ login: 'ebba', full_name: 'Ebba Editor', email: 'Ebba@Example.org', last_login: NEVER });
    assert.deepEqual(await accountsOf(forgejo).add(EBBA), { added: true, sent: true });
    assert.deepEqual(forgejo.made, [], 'no second account');
    assert.deepEqual(forgejo.teamsOf('ebba'), ['editors']);
    assert.deepEqual(forgejo.sent.map(({ to }) => to), ['Ebba@Example.org']);
  });

  test('completes, on adding again, an add the service stopped waiting for, which went on to the end, with a new mail where Forgejo sends one', async () => {
    const forgejo = standIn();
    const accounts = accountsOf(forgejo);
    await accounts.add(EBBA);
    assert.deepEqual(await accounts.add(EBBA), { added: true, sent: false }, 'Forgejo holds a second mail back for minutes');
    forgejo.wait();
    assert.deepEqual(await accounts.add(EBBA), { added: true, sent: true });
    assert.equal(forgejo.made.length, 1);
    assert.deepEqual(forgejo.teamsOf('ebba'), ['editors']);
    assert.deepEqual(await accounts.add({ ...EBBA, role: 'admin' }), { refused: 'taken' }, 'never a role changed by adding');
  });

  test('completes no account that is someone else\'s: another address, one that has signed in, or one in a team', async () => {
    const forgejo = standIn();
    forgejo.has({ login: 'ebba', email: 'other@example.org', last_login: NEVER });
    forgejo.has({ login: 'eva', email: 'eva@example.org', last_login: '2026-11-30T08:00:00Z' });
    forgejo.has({ login: 'emil', email: 'emil@example.org', last_login: NEVER }, ['Owners']);
    for (const [login, email] of [['ebba', EBBA.email], ['eva', 'eva@example.org'], ['emil', 'emil@example.org']]) {
      assert.deepEqual(await accountsOf(forgejo).add({ ...EBBA, login, email }), { refused: 'taken' }, login);
    }
    assert.deepEqual(forgejo.sent, []);
  });

  test('says an account made whose mail Forgejo held back, so that a new link can be sent', async () => {
    const forgejo = standIn({ heldBack: ['ebba'] });
    assert.deepEqual(await accountsOf(forgejo).add(EBBA), { added: true, sent: false });
    assert.deepEqual(forgejo.teamsOf('ebba'), ['editors']);
    assert.deepEqual(forgejo.sent, []);
  });
});

// The first Admin of a server (ADR 0007), whom a start adds from the server's settings where the
// site has no Admin, as the Users page adds a colleague, and nobody where it has one.
describe('the first Admin', () => {
  const FIRST = { login: 'adam', name: 'Adam Admin', email: 'adam@example.org' };

  test('is added as an Admin where the site has none, with the one mail of the link to choose a password', async () => {
    const forgejo = standIn();
    forgejo.leave('anna', 'admins');
    assert.deepEqual(await accountsOf(forgejo).firstAdmin(FIRST), { added: true, sent: true });
    assert.deepEqual(forgejo.teamsOf('adam'), ['admins']);
    assert.equal(forgejo.made[0].send_notify, false);
    assert.deepEqual(forgejo.sent, [{ to: 'adam@example.org', link: '/user/recover_account?code=adam-code' }]);
  });

  test('is not added where the site has an Admin, who is named, and no mail is sent', async () => {
    const forgejo = standIn();
    assert.deepEqual(await accountsOf(forgejo).firstAdmin(FIRST), { admin: 'anna' });
    assert.deepEqual(forgejo.made, []);
    assert.deepEqual(forgejo.sent, []);
  });

  test('counts no shut account, Reviewer or instance administrator in admins as the site\'s Admin', async () => {
    const forgejo = standIn();
    forgejo.leave('anna', 'admins');
    forgejo.join('konzilo', 'admins');
    forgejo.has({ login: 'stig', email: 'stig@example.org', prohibit_login: true }, ['admins']);
    forgejo.has({ login: 'rut', email: 'rut@example.org' }, ['admins', 'reviewers']);
    assert.deepEqual(await accountsOf(forgejo).firstAdmin(FIRST), { added: true, sent: true });
  });

  test('is refused as a colleague is, where Forgejo cannot send mail or the name is taken', async () => {
    const noMail = standIn({ mail: false });
    noMail.leave('anna', 'admins');
    assert.deepEqual(await accountsOf(noMail).firstAdmin(FIRST), { refused: 'noMail' });
    const taken = standIn();
    taken.leave('anna', 'admins');
    assert.deepEqual(await accountsOf(taken).firstAdmin({ ...FIRST, login: 'builder' }), { refused: 'taken' });
  });

  test('completes, at the next start, an Admin a start that stopped halfway made and mailed, with a new mail', async () => {
    const forgejo = standIn();
    forgejo.leave('anna', 'admins');
    forgejo.has({ login: 'adam', full_name: 'Adam Admin', email: 'adam@example.org', last_login: NEVER });
    forgejo.wait();
    assert.deepEqual(await accountsOf(forgejo).firstAdmin(FIRST), { added: true, sent: true });
    assert.deepEqual(forgejo.teamsOf('adam'), ['admins']);
  });
});

describe('a new link', () => {
  test('is sent to a colleague who has not signed in yet, by the mail of Forgejo\'s account recovery', async () => {
    const forgejo = standIn();
    const accounts = accountsOf(forgejo);
    await accounts.add(EBBA);
    forgejo.wait();
    assert.deepEqual(await accounts.sendLink('ebba'), { sent: true });
    assert.equal(forgejo.sent.length, 2);
  });

  test('is held back within the minutes Forgejo sends no second mail in, and says so', async () => {
    const forgejo = standIn();
    const accounts = accountsOf(forgejo);
    await accounts.add(EBBA);
    assert.deepEqual(await accounts.sendLink('ebba'), { refused: 'tooSoon' });
    assert.equal(forgejo.sent.length, 1);
  });

  test('is sent to no one who has signed in, no one without a role, and not the instance administrator, who is as no account', async () => {
    const forgejo = standIn();
    const accounts = accountsOf(forgejo);
    await accounts.add(EBBA);
    forgejo.wait();
    forgejo.signIn('ebba');
    assert.deepEqual(await accounts.sendLink('ebba'), { refused: 'signedIn' });
    assert.deepEqual(await accounts.sendLink('builder'), { refused: 'unknown' });
    assert.deepEqual(await accounts.sendLink('konzilo'), { refused: 'unknown' });
    assert.deepEqual(await accounts.sendLink('nobody'), { refused: 'unknown' });
    assert.equal(forgejo.sent.length, 1);
  });

  test('is sent nowhere while Forgejo cannot send mail', async () => {
    const without = standIn({ mail: false });
    without.users.set('ebba', { login: 'ebba', email: 'ebba@example.org', is_admin: false, last_login: NEVER });
    without.join('ebba', 'editors');
    assert.deepEqual(await accountsOf(without).sendLink('ebba'), { refused: 'noMail' });
  });
});

describe('changing a role', () => {
  test('moves the person to the new role\'s team and out of the other two', async () => {
    const forgejo = standIn();
    forgejo.has({ login: 'ebba', email: 'ebba@example.org' }, ['editors']);
    forgejo.has({ login: 'ivar', email: 'ivar@example.org' }, ['editors', 'reviewers']);
    const accounts = accountsOf(forgejo);
    assert.deepEqual(await accounts.setRole('ebba', 'admin'), { changed: true });
    assert.deepEqual(forgejo.teamsOf('ebba'), ['admins']);
    assert.deepEqual(await accounts.setRole('ivar', 'editor'), { changed: true });
    assert.deepEqual(forgejo.teamsOf('ivar'), ['editors']);
  });

  test('refuses to take the last Admin out of admins, and changes nothing', async () => {
    const forgejo = standIn();
    forgejo.has({ login: 'ebba', email: 'ebba@example.org' }, ['editors']);
    const accounts = accountsOf(forgejo);
    assert.deepEqual(await accounts.setRole('anna', 'editor'), { refused: 'lastAdmin' });
    assert.deepEqual(forgejo.teamsOf('anna'), ['admins']);
    await accounts.setRole('ebba', 'admin');
    assert.deepEqual(await accounts.setRole('anna', 'editor'), { changed: true });
    assert.deepEqual(await accounts.setRole('ebba', 'reviewer'), { refused: 'lastAdmin' });
  });

  test('counts no Reviewer, shut account or instance administrator in admins as an Admin', async () => {
    const forgejo = standIn();
    forgejo.join('konzilo', 'admins');
    forgejo.has({ login: 'ivar', email: 'ivar@example.org' }, ['admins', 'reviewers']);
    forgejo.has({ login: 'stig', email: 'stig@example.org', prohibit_login: true }, ['admins']);
    assert.deepEqual(await accountsOf(forgejo).setRole('anna', 'editor'), { refused: 'lastAdmin' });
  });

  test('is refused for anyone without a role, the instance administrator and the machine accounts among them', async () => {
    const forgejo = standIn();
    forgejo.join('konzilo', 'editors');
    forgejo.join('builder', 'editors');
    forgejo.has({ login: 'nils', email: 'nils@example.org' });
    const accounts = accountsOf(forgejo);
    for (const login of ['konzilo', 'builder', 'nils', 'nobody']) assert.deepEqual(await accounts.setRole(login, 'admin'), { refused: 'unknown' }, login);
    assert.deepEqual(forgejo.teamsOf('nils'), []);
  });
});

describe('removing a colleague', () => {
  test('shuts their sign-in, takes them out of every team of the site, and keeps the account', async () => {
    const forgejo = standIn();
    forgejo.has({ login: 'ivar', email: 'ivar@example.org' }, ['Owners', 'editors', 'reviewers']);
    assert.deepEqual(await accountsOf(forgejo).remove('ivar'), { removed: true });
    assert.deepEqual(forgejo.teamsOf('ivar'), []);
    assert.equal(forgejo.users.get('ivar').prohibit_login, true);
    assert.deepEqual(forgejo.patched, [['ivar', { prohibit_login: true }]], 'shut before it leaves the teams, so that a half-done removal still lists it');
  });

  test('refuses to remove the last Admin, and anyone without a role', async () => {
    const forgejo = standIn();
    forgejo.has({ login: 'nils', email: 'nils@example.org' });
    const accounts = accountsOf(forgejo);
    assert.deepEqual(await accounts.remove('anna'), { refused: 'lastAdmin' });
    for (const login of ['konzilo', 'builder', 'nils', 'nobody']) assert.deepEqual(await accounts.remove(login), { refused: 'unknown' }, login);
    assert.deepEqual(forgejo.teamsOf('anna'), ['admins']);
    assert.deepEqual(forgejo.patched, []);
  });
});

describe('the removed accounts', () => {
  test('are the accounts made for a person, shut and in none of the site\'s teams, never the instance administrator or a machine account', async () => {
    const forgejo = standIn();
    forgejo.has({ login: 'ebba', full_name: 'Ebba Editor', email: 'ebba@example.org' }, ['editors']);
    forgejo.has({ login: 'stig', full_name: 'Stig Shut', email: 'stig@example.org', prohibit_login: true });
    forgejo.has({ login: 'olle', full_name: '', email: 'olle@example.org', prohibit_login: true });
    forgejo.has({ login: 'half', email: 'half@example.org', prohibit_login: true }, ['editors']);
    forgejo.has({ login: 'nils', email: 'nils@example.org' });
    forgejo.users.get('builder').prohibit_login = true;
    forgejo.has({ login: 'operator', email: 'ops@example.org', is_admin: true, prohibit_login: true });
    await accountsOf(forgejo).remove('ebba');
    assert.deepEqual(await accountsOf(forgejo).removed(), { removed: [
      { login: 'ebba', name: 'Ebba Editor', email: 'ebba@example.org' },
      { login: 'olle', name: 'olle', email: 'olle@example.org' },
      { login: 'stig', name: 'Stig Shut', email: 'stig@example.org' },
    ] });
  });
});

describe('giving a removed account a role', () => {
  test('opens its sign-in and puts it in that role\'s team alone', async () => {
    const forgejo = standIn();
    forgejo.has({ login: 'ebba', email: 'ebba@example.org' }, ['editors']);
    const accounts = accountsOf(forgejo);
    await accounts.remove('ebba');
    assert.deepEqual(await accounts.restore('ebba', 'reviewer'), { restored: true });
    assert.deepEqual(forgejo.teamsOf('ebba'), ['reviewers']);
    assert.equal(forgejo.users.get('ebba').prohibit_login, false);
  });

  test('mends a removal left half done, a shut account still in a team', async () => {
    const forgejo = standIn();
    forgejo.has({ login: 'half', email: 'half@example.org', prohibit_login: true }, ['editors']);
    assert.deepEqual(await accountsOf(forgejo).restore('half', 'admin'), { restored: true });
    assert.deepEqual(forgejo.teamsOf('half'), ['admins']);
    assert.equal(forgejo.users.get('half').prohibit_login, false);
  });

  test('is refused for an account that is not shut, the instance administrator\'s and a machine account', async () => {
    const forgejo = standIn();
    forgejo.has({ login: 'nils', email: 'nils@example.org' });
    forgejo.users.get('builder').prohibit_login = true;
    forgejo.has({ login: 'operator', email: 'ops@example.org', is_admin: true, prohibit_login: true });
    const accounts = accountsOf(forgejo);
    for (const login of ['anna', 'nils', 'builder', 'operator', 'konzilo', 'nobody']) assert.deepEqual(await accounts.restore(login, 'editor'), { refused: 'unknown' }, login);
    assert.deepEqual(forgejo.patched, []);
  });

  test('is what adding a colleague with a removed account\'s username offers instead', async () => {
    const forgejo = standIn();
    forgejo.has({ login: 'ebba', email: 'ebba@example.org' }, ['editors']);
    const accounts = accountsOf(forgejo);
    await accounts.remove('ebba');
    assert.deepEqual(await accounts.add({ ...EBBA, login: 'Ebba', email: 'other@example.org' }), { refused: 'removed', login: 'ebba' });
    assert.deepEqual(forgejo.made, []);
  });
});

describe('deleting a removed account', () => {
  test('deletes it from Forgejo, without a purge, once the name typed is its username as Forgejo has it, after which its username and address make a new account', async () => {
    const forgejo = standIn();
    forgejo.has({ login: 'ebba', full_name: 'Ebba Editor', email: 'ebba@example.org' }, ['editors']);
    const accounts = accountsOf(forgejo);
    await accounts.remove('ebba');
    assert.deepEqual(await accounts.delete('Ebba', 'ebba'), { deleted: true });
    assert.deepEqual(forgejo.deleted, ['ebba']);
    assert.deepEqual(await accounts.removed(), { removed: [] });
    assert.deepEqual(await accounts.add(EBBA), { added: true, sent: true });
    assert.deepEqual(forgejo.teamsOf('ebba'), ['editors']);
  });

  test('deletes nothing where the name typed is not its username as Forgejo has it, exactly, case included, whatever the name it was asked by', async () => {
    const forgejo = standIn();
    forgejo.has({ login: 'ebba', email: 'ebba@example.org' }, ['editors']);
    const accounts = accountsOf(forgejo);
    await accounts.remove('ebba');
    for (const [login, typed] of [['Ebba', 'Ebba'], ['ebba', 'Ebba'], ['ebba', 'ebba '], ['ebba', ''], ['ebba', undefined]]) {
      assert.deepEqual(await accounts.delete(login, typed), { refused: 'mismatch' }, `${login} ${typed}`);
    }
    assert.deepEqual(forgejo.deleted, []);
  });

  test('is refused for an account with a role, one shut but still in a team, the instance administrator\'s and a machine account, and deletes nothing', async () => {
    const forgejo = standIn();
    forgejo.has({ login: 'ebba', email: 'ebba@example.org' }, ['editors']);
    forgejo.has({ login: 'half', email: 'half@example.org', prohibit_login: true }, ['editors']);
    forgejo.users.get('builder').prohibit_login = true;
    forgejo.has({ login: 'operator', email: 'ops@example.org', is_admin: true, prohibit_login: true });
    const accounts = accountsOf(forgejo);
    for (const login of ['anna', 'ebba', 'half', 'builder', 'operator', 'konzilo', 'nobody']) assert.deepEqual(await accounts.delete(login, login), { refused: 'unknown' }, login);
    assert.deepEqual(forgejo.deleted, []);
  });

  test('is refused where the account still owns something or belongs to another organisation, which only a purge would delete, and deletes nothing', async () => {
    const forgejo = standIn({ owning: ['ebba'] });
    forgejo.has({ login: 'ebba', email: 'ebba@example.org' }, ['editors']);
    const accounts = accountsOf(forgejo);
    await accounts.remove('ebba');
    assert.deepEqual(await accounts.delete('ebba', 'ebba'), { refused: 'holds' });
    assert.deepEqual(forgejo.deleted, []);
    assert.ok(forgejo.users.has('ebba'));
  });
});
