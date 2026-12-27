// The *Users* page in the service's role for editors (ADR 0008), against a stand-in for Forgejo and
// for the accounts' program: who is listed, each in the role the build counts, and who is left out,
// the instance administrator and the machine accounts among them; a colleague added through the
// accounts' program, alone of what the service holds, and what it refuses with its reason by name;
// a new link for whoever has not signed in yet, one by one or to everyone at once; what is said where Forgejo cannot send mail; a role
// changed and the last Admin kept, by a new role and by removing; a person removed and given a role
// again; a removed account deleted once its username is typed, after the feed is learnt; the
// removed accounts hidden unless asked for, and then marked; and the page for an Admin alone. The
// page's own asking is proved in users-client.test.js, the program's Forgejo in
// accounts-forgejo.test.js, and the whole in the acceptance suite's users.test.js.

import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';

import { accountsControl } from '../src/accounts/control.js';
import { accountsOnRequest } from '../src/accounts/program.js';
import { buildControl } from '../src/build/record.js';
import { editorsService } from '../src/service/editors.js';
import { localMailbox } from '../src/service/local-mailbox.js';

const NEVER = '1970-01-01T00:00:00Z';
const LATELY = '2026-11-30T08:00:00Z';
const PERMISSIONS = { anna: { push: true }, ebba: { push: true }, rut: { push: false, pull: true }, ivar: { push: true } };
// Each account as Forgejo's API gives it to the instance's account, and the teams it is in.
const ACCOUNTS = [
  { login: 'anna', full_name: 'Anna Admin', email: 'anna@example.org', is_admin: false, last_login: LATELY, teams: ['admins'] },
  { login: 'olle', full_name: '', email: 'olle@example.org', is_admin: false, last_login: NEVER, teams: ['admins'] },
  { login: 'ebba', full_name: 'Ebba Editor', email: 'ebba@example.org', is_admin: false, last_login: LATELY, teams: ['editors'] },
  { login: 'rut', full_name: 'Rut Reviewer', email: 'rut@example.org', is_admin: false, last_login: LATELY, teams: ['reviewers'] },
  { login: 'ivar', full_name: 'Ivar Both', email: 'ivar@example.org', is_admin: false, last_login: LATELY, teams: ['editors', 'reviewers'] },
  { login: 'konzilo', full_name: '', email: 'konzilo@localhost.invalid', is_admin: true, last_login: LATELY, teams: ['Owners', 'admins'] },
  { login: 'operator', full_name: 'Olga Operator', email: 'ops@example.org', is_admin: true, last_login: LATELY, teams: ['editors'] },
  { login: 'builder', full_name: '', email: 'builder@localhost.invalid', is_admin: false, last_login: LATELY, teams: ['editors'] },
  { login: 'nils', full_name: 'Nils Nobody', email: 'nils@example.org', is_admin: false, last_login: LATELY, teams: [] },
];
// The removed accounts, as the accounts' program lists them.
const REMOVED = [{ login: 'Ebba', name: 'Ebba Again', email: 'ebba2@example.org' }, { login: 'stig', name: 'Stig Shut', email: 'stig@example.org' }];
const TEAMS = ['Owners', 'admins', 'editors', 'reviewers'].map((name, at) => ({ id: at + 1, name }));

const answerOf = (body, status = 200, type = 'application/json') => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, headers: { 'content-type': type } });

describe('the Users page', () => {
  let folder;
  let count = 0;
  before(() => {
    folder = mkdtempSync(join(tmpdir(), `konzilo-service-users-${process.pid}-`));
  });
  after(() => rmSync(folder, { recursive: true, force: true }));

  // The service with a stand-in for Forgejo, which sends mail where `mail` says so, and for the
  // accounts' program, which answers as `accounts` does, or not at all where it is null; with the
  // names the seed puts back at every start, `people`. The repository's feed answers as `feed`
  // says: 'empty', or 'broken' where it cannot be read. `mailbox`: a local copy's mailbox, as
  // local-mailbox.js gives it, and `forgejoSmtp`, Forgejo's SMTP server, { host, port }, as Compose
  // gives it. `notSignedIn`: the
  // accounts that have never signed in, beside those that never have, and `signedIn` those that
  // have, in place of what ACCOUNTS says.
  const running = async ({ mail = true, mailbox = null, forgejoSmtp = { host: '', port: '' }, accounts = {}, people = ['anna', 'Ebba'], rolesToken = 'roles-token', feed = 'empty', notSignedIn = [], signedIn = [] } = {}) => {
    const lastLogin = ({ login, last_login: last }) => (notSignedIn.includes(login) ? NEVER : signedIn.includes(login) ? LATELY : last);
    const asked = [];
    const get = async (url, init = {}) => {
      const { pathname, searchParams } = new URL(url);
      const credential = init.headers?.authorization;
      const login = /^token (\w+)$/.exec(credential ?? '')?.[1];
      if (pathname === '/user/forgot_password') return answerOf(mail ? '<input id="email" name="email" type="email">' : '<p>disabled</p>', 200, 'text/html');
      if (pathname === '/api/v1/user') return PERMISSIONS[login] ? answerOf({ login, is_admin: false }) : answerOf({}, 401);
      if (pathname === '/api/v1/repos/org/source') return PERMISSIONS[login] ? answerOf({ permissions: { pull: true, ...PERMISSIONS[login] } }) : answerOf({}, 404);
      if (pathname === '/api/v1/repos/org/source/activities/feeds') {
        asked.push(['feed']);
        return feed === 'broken' ? answerOf({}, 500) : answerOf([]);
      }
      assert.equal(credential, 'token roles-token', `the roles' token reads ${pathname}`);
      if (Number(searchParams.get('page') ?? 1) > 1) return answerOf([]);
      if (pathname === '/api/v1/orgs/org/teams') return answerOf(TEAMS);
      const team = /^\/api\/v1\/teams\/(\d+)\/members$/.exec(pathname);
      if (team) {
        const { name } = TEAMS.find(({ id }) => id === Number(team[1]));
        return answerOf(ACCOUNTS.filter(({ teams }) => teams.includes(name)).map(({ teams, ...user }) => ({ ...user, last_login: lastLogin(user) })));
      }
      throw new Error(`nothing to say of ${pathname}`);
    };
    const control = accountsControl(null);
    let going = true;
    const program = accounts === null ? Promise.resolve() : accountsOnRequest({
      control,
      accounts: {
        add: async (colleague) => (asked.push(['add', colleague]), accounts.add?.(colleague) ?? { added: true, sent: true }),
        sendLink: async (login) => (asked.push(['link', login]), accounts.sendLink?.(login) ?? { sent: true }),
        setRole: async (login, role) => (asked.push(['role', login, role]), accounts.setRole?.(login, role) ?? { changed: true }),
        remove: async (login) => (asked.push(['remove', login]), accounts.remove?.(login) ?? { removed: true }),
        removed: async () => (asked.push(['removed']), accounts.removed?.() ?? { removed: REMOVED }),
        restore: async (login, role) => (asked.push(['restore', login, role]), accounts.restore?.(login, role) ?? { restored: true }),
        delete: async (login, typed) => (asked.push(['delete', login, typed]), accounts.delete?.(login, typed) ?? { deleted: true }),
      },
      every: 2,
      going: () => going,
      warn: () => {},
    });
    count += 1;
    const service = editorsService({
      forgejo: 'http://forgejo',
      repository: 'org/source',
      token: 'read-token',
      rolesToken,
      control: buildControl(join(folder, `control-${count}`)),
      accounts: { control, people: () => people, forgejoSmtp, answeredWithin: 300, linkWithin: 50, lookEvery: 2 },
      mailbox,
      get,
      warn: () => {},
    });
    const server = createServer((incoming, outgoing) => service.request(incoming, outgoing));
    await new Promise((go) => server.listen(0, '127.0.0.1', go));
    const origin = `http://127.0.0.1:${server.address().port}`;
    const call = async (method, path, who, body) => {
      const answer = await fetch(`${origin}${path}`, { method, headers: { ...(who ? { authorization: `token ${who}` } : {}), ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
      const text = await answer.text();
      return { status: answer.status, body: text ? JSON.parse(text) : null };
    };
    return {
      asked,
      control,
      shown: (who = 'anna', query = '') => call('GET', `/_konzilo/users${query}`, who),
      role: (login, role, who = 'anna', query = '') => call('POST', `/_konzilo/users/${encodeURIComponent(login)}/role${query}`, who, { role }),
      remove: (login, who = 'anna', query = '') => call('POST', `/_konzilo/users/${encodeURIComponent(login)}/remove${query}`, who),
      restore: (login, role, who = 'anna', query = '') => call('POST', `/_konzilo/users/${encodeURIComponent(login)}/restore${query}`, who, { role }),
      erase: (login, confirmation, who = 'anna', query = '') => call('POST', `/_konzilo/users/${encodeURIComponent(login)}/delete${query}`, who, { confirmation }),
      add: (body, who = 'anna') => call('POST', '/_konzilo/users', who, body),
      link: (login, who = 'anna') => call('POST', `/_konzilo/users/${encodeURIComponent(login)}/link`, who),
      links: (who = 'anna') => call('POST', '/_konzilo/users/links', who),
      call,
      close: async () => {
        going = false;
        await program;
        server.closeAllConnections();
        await new Promise((go) => server.close(go));
      },
    };
  };
  const withService = (options, work) => async () => {
    const one = await running(options);
    try {
      await work(one);
    } finally {
      await one.close();
    }
  };
  const EBBE = { login: 'ebbe', name: 'Ebbe Editor', email: 'ebbe@example.org', role: 'editor' };

  describe('who is listed', () => {
    test('the members of the three teams, each with their role, and nobody else: not the instance administrators, a machine account, or someone in no team', withService({}, async ({ shown }) => {
      const answer = await shown();
      assert.equal(answer.status, 200);
      assert.deepEqual(answer.body.people.map(({ login, role }) => [login, role]), [
        ['anna', 'admin'],
        ['ebba', 'editor'],
        ['ivar', 'reviewer'],
        ['olle', 'admin'],
        ['rut', 'reviewer'],
      ]);
    }));

    test('each with their full name, else their login, their address, whether they have signed in, and whether the seed puts them back at every start', withService({}, async ({ shown }) => {
      const { people } = (await shown()).body;
      assert.deepEqual(people.find(({ login }) => login === 'anna'), { login: 'anna', name: 'Anna Admin', email: 'anna@example.org', role: 'admin', signedIn: true, seeded: true });
      assert.deepEqual(people.find(({ login }) => login === 'olle'), { login: 'olle', name: 'olle', email: 'olle@example.org', role: 'admin', signedIn: false, seeded: false });
      assert.equal(people.find(({ login }) => login === 'ebba').seeded, true, 'by the name in any case');
    }));

    test('says whether Forgejo can send mail, without which no colleague can be added', async () => {
      for (const mail of [true, false]) {
        const one = await running({ mail });
        try {
          assert.equal((await one.shown()).body.mail, mail);
        } finally {
          await one.close();
        }
      }
    });

    // A local copy's mailbox (ADR 0003): the page links to it where Forgejo's mail goes there, and
    // says nothing of it where it does not.
    test('links to the local mailbox\'s page where Forgejo sends its mail there, and nowhere else', async () => {
      const MAILBOX = localMailbox({ KONZILO_LOCAL_MAILBOX: 'http://localhost:20005' });
      for (const [given, shown] of [
        [{ mailbox: MAILBOX, forgejoSmtp: { host: 'mailbox', port: '1025' } }, 'http://localhost:20005'],
        [{ mailbox: MAILBOX, forgejoSmtp: { host: 'smtp.example.com', port: '587' } }, null],
        [{ mailbox: MAILBOX, forgejoSmtp: { host: 'mailbox', port: '1025' }, mail: false }, null],
        [{ mailbox: null, forgejoSmtp: { host: 'mailbox', port: '1025' } }, null],
        [{}, null],
      ]) {
        const one = await running(given);
        try {
          assert.equal((await one.shown()).body.mailbox, shown, JSON.stringify(given));
        } finally {
          await one.close();
        }
      }
    });

    // An arrangement other than Compose names where its mailbox takes mail (ADR 0002), and Forgejo's
    // mail lands there where Forgejo's SMTP server is that address, not Compose's.
    test('takes Forgejo\'s mail to land in the local mailbox where its SMTP server is the address the arrangement names', async () => {
      const MAILBOX = localMailbox({ KONZILO_LOCAL_MAILBOX: 'http://localhost:20005', KONZILO_PEER_MAILBOX: '127.0.0.1:2525' });
      for (const [forgejoSmtp, shown] of [
        [{ host: '127.0.0.1', port: '2525' }, 'http://localhost:20005'],
        [{ host: 'mailbox', port: '1025' }, null],
        [{ host: '127.0.0.1', port: '1025' }, null],
      ]) {
        const one = await running({ mailbox: MAILBOX, forgejoSmtp });
        try {
          assert.equal((await one.shown()).body.mailbox, shown, JSON.stringify(forgejoSmtp));
        } finally {
          await one.close();
        }
      }
    });

    test('tells nothing where the service cannot read the teams', withService({ rolesToken: null }, async ({ shown }) => {
      assert.equal((await shown()).status, 404);
    }));
  });

  describe('for an Admin alone', () => {
    test('an Editor is told only that the page is an Admin\'s, and a Reviewer and anyone signed out nothing', withService({}, async ({ shown, add, link, links, role, remove, restore, erase, asked }) => {
      for (const ask of [shown, (who) => shown(who, '?removed'), (who) => add(EBBE, who), (who) => link('olle', who), links, (who) => role('olle', 'editor', who), (who) => remove('olle', who), (who) => restore('stig', 'editor', who), (who) => erase('stig', 'stig', who)]) {
        const asEditor = await ask('ebba');
        assert.equal(asEditor.status, 403);
        assert.deepEqual(asEditor.body, {});
        assert.equal((await ask('rut')).status, 401);
        assert.equal((await ask(null)).status, 401);
      }
      assert.deepEqual(asked, []);
    }));

    test('answers no other method', withService({}, async ({ call }) => {
      assert.equal((await call('DELETE', '/_konzilo/users', 'anna')).status, 405);
      assert.equal((await call('GET', '/_konzilo/users/olle/link', 'anna')).status, 405);
      assert.equal((await call('GET', '/_konzilo/users/links', 'anna')).status, 405);
      assert.equal((await call('POST', '/_konzilo/users/other', 'anna')).status, 404);
      for (const action of ['role', 'remove', 'restore', 'delete']) assert.equal((await call('GET', `/_konzilo/users/olle/${action}`, 'anna')).status, 405, action);
      assert.equal((await call('POST', '/_konzilo/users/olle/purge', 'anna')).status, 404);
    }));
  });

  describe('adding a colleague', () => {
    test('asks the accounts\' program, and shows them listed afterwards, with whether their mail went', withService({}, async ({ add, asked }) => {
      const answer = await add({ ...EBBE, name: '  Ebbe Editor ' });
      assert.equal(answer.status, 201);
      assert.deepEqual(answer.body.added, { login: 'ebbe', sent: true });
      assert.ok(Array.isArray(answer.body.people));
      assert.deepEqual(asked, [['add', EBBE]]);
    }));

    test('refuses each field the program would not take, by its reason, and asks nothing', withService({}, async ({ add, asked }) => {
      const answer = await add({ login: 'not a name', name: '', email: 'nowhere', role: 'owner' });
      assert.equal(answer.status, 400);
      assert.deepEqual(answer.body.problems, { login: 'notName', name: 'missing', email: 'notAddress', role: 'unknown' });
      assert.equal((await add({ ...EBBE, name: 'x'.repeat(101) })).body.problems.name, 'tooLong');
      assert.deepEqual(asked, []);
    }));

    test('refuses the instance administrator\'s name, a machine account\'s and the site\'s as taken, without asking', withService({}, async ({ add, asked }) => {
      for (const login of ['konzilo', 'Builder', 'feed-reader', 'source-exchange', 'Source-wire', 'org']) {
        const answer = await add({ ...EBBE, login });
        assert.equal(answer.status, 400, login);
        assert.deepEqual(answer.body.problems, { login: 'taken' }, login);
      }
      assert.deepEqual(asked, []);
    }));

    test('says what the program refused, a taken name or address beside its field', withService({ accounts: { add: ({ login }) => ({ refused: { anna: 'taken', operator: 'taken', eve: 'emailTaken', ewa: 'emailRefused', admin: 'notAllowed' }[login] }) } }, async ({ add }) => {
      assert.deepEqual((await add({ ...EBBE, login: 'ewa' })).body, { problems: { email: 'refused' } });
      assert.deepEqual((await add({ ...EBBE, login: 'anna' })).body, { problems: { login: 'taken' } });
      assert.deepEqual((await add({ ...EBBE, login: 'operator' })).body, { problems: { login: 'taken' } });
      assert.deepEqual((await add({ ...EBBE, login: 'eve' })).body, { problems: { email: 'taken' } });
      assert.deepEqual((await add({ ...EBBE, login: 'admin' })).body, { problems: { login: 'notAllowed' } });
    }));

    test('adds no one where Forgejo cannot send mail, and says so', withService({ mail: false }, async ({ add, asked }) => {
      const answer = await add(EBBE);
      assert.equal(answer.status, 409);
      assert.deepEqual(answer.body, { refused: 'noMail' });
      assert.deepEqual(asked, []);
    }));

    test('says so where the program could not, or did not answer', async () => {
      const broke = await running({ accounts: { add: () => { throw new Error('Forgejo answered 500'); } } });
      try {
        assert.equal((await broke.add(EBBE)).status, 502);
      } finally {
        await broke.close();
      }
      const asleep = await running({ accounts: null });
      try {
        const answer = await asleep.add(EBBE);
        assert.equal(answer.status, 503);
        assert.deepEqual(answer.body, { refused: 'unanswered' });
        assert.equal(asleep.control.request(), null, 'its request taken back');
      } finally {
        await asleep.close();
      }
    });

    test('takes a body of JSON alone', withService({}, async ({ call }) => {
      const answer = await call('POST', '/_konzilo/users', 'anna');
      assert.equal(answer.status, 415);
    }));
  });

  describe('a new link', () => {
    test('is asked of the program for someone listed who has not signed in', withService({}, async ({ link, asked }) => {
      const answer = await link('olle');
      assert.equal(answer.status, 202);
      assert.deepEqual(answer.body, { sent: true });
      assert.deepEqual(asked, [['link', 'olle']]);
    }));

    test('is refused for someone who has signed in, and for anyone not listed, the instance administrator as an account that does not exist', withService({}, async ({ link, asked }) => {
      assert.deepEqual(await link('anna'), { status: 409, body: { refused: 'signedIn' } });
      for (const login of ['konzilo', 'builder', 'nils', 'nobody', '..']) assert.equal((await link(login)).status, 404, login);
      assert.deepEqual(asked, []);
    }));

    test('says what the program refused', withService({ accounts: { sendLink: () => ({ refused: 'tooSoon' }) } }, async ({ link }) => {
      assert.deepEqual(await link('olle'), { status: 409, body: { refused: 'tooSoon' } });
    }));

    test('is sent nowhere while Forgejo cannot send mail', withService({ mail: false }, async ({ link, asked }) => {
      assert.deepEqual(await link('olle'), { status: 409, body: { refused: 'noMail' } });
      assert.deepEqual(asked, []);
    }));
  });

  describe('new links to everyone who has not signed in yet', () => {
    test('are asked of the program in one request, one for each listed person who has not signed in, and say whom they went to', withService({ notSignedIn: ['ebba', 'rut'] }, async ({ links, asked }) => {
      const answer = await links();
      assert.equal(answer.status, 202);
      assert.deepEqual(answer.body, { sent: ['ebba', 'olle', 'rut'], notSent: [] });
      assert.deepEqual(asked, [['link', 'ebba'], ['link', 'olle'], ['link', 'rut']]);
    }));

    test('name each person no link went to, and why: Forgejo sent one minutes ago, they signed in meanwhile, or it broke', withService({
      notSignedIn: ['ebba', 'rut', 'ivar'],
      accounts: { sendLink: (login) => ({ ebba: { refused: 'tooSoon' }, rut: { refused: 'signedIn' } })[login] ?? (login === 'ivar' ? assert.fail('Forgejo answered 500') : { sent: true }) },
    }, async ({ links }) => {
      assert.deepEqual(await links(), { status: 202, body: { sent: ['olle'], notSent: [{ login: 'ebba', refused: 'tooSoon' }, { login: 'ivar', refused: 'failed' }, { login: 'rut', refused: 'signedIn' }] } });
    }));

    test('are refused where everyone listed has signed in, and nothing is asked of the program', withService({ signedIn: ['olle'] }, async ({ links, asked }) => {
      assert.deepEqual(await links(), { status: 409, body: { refused: 'allSignedIn' } });
      assert.deepEqual(asked, []);
    }));

    test('are sent nowhere while Forgejo cannot send mail', withService({ mail: false, notSignedIn: ['ebba'] }, async ({ links, asked }) => {
      assert.deepEqual(await links(), { status: 409, body: { refused: 'noMail' } });
      assert.deepEqual(asked, []);
    }));

    test('say so where the program does not answer', withService({ accounts: null }, async ({ links }) => {
      assert.deepEqual(await links(), { status: 503, body: { refused: 'unanswered' } });
    }));
  });

  describe('the removed accounts', () => {
    test('are not listed unless asked for, and then each is shown marked as removed, with the mark of a person the seed puts back', withService({}, async ({ shown, asked }) => {
      assert.equal((await shown()).body.removed, undefined);
      assert.deepEqual(asked, [], 'the program is not asked');
      const answer = await shown('anna', '?removed');
      assert.equal(answer.status, 200);
      assert.deepEqual(answer.body.people.map(({ login }) => login), ['anna', 'ebba', 'ivar', 'olle', 'rut']);
      assert.deepEqual(answer.body.removed, [
        { login: 'Ebba', name: 'Ebba Again', email: 'ebba2@example.org', removed: true, seeded: true },
        { login: 'stig', name: 'Stig Shut', email: 'stig@example.org', removed: true, seeded: false },
      ]);
      assert.deepEqual(asked, [['removed']]);
    }));

    test('say so where the program did not answer', withService({ accounts: null }, async ({ shown }) => {
      assert.deepEqual(await shown('anna', '?removed'), { status: 503, body: { refused: 'unanswered' } });
    }));

    test('are left out after a change the program made, where they cannot be listed, since the change is made', withService({ accounts: { removed: () => { throw new Error('Forgejo answered 500'); } } }, async ({ shown, role }) => {
      assert.equal((await shown('anna', '?removed')).status, 502);
      const answer = await role('ebba', 'reviewer', 'anna', '?removed');
      assert.equal(answer.status, 200);
      assert.equal(answer.body.removed, undefined);
      assert.ok(Array.isArray(answer.body.people));
    }));
  });

  describe('changing a role', () => {
    test('asks the program for someone listed, and shows the people afterwards', withService({}, async ({ role, asked }) => {
      const answer = await role('ebba', 'admin');
      assert.equal(answer.status, 200);
      assert.ok(Array.isArray(answer.body.people));
      assert.equal(answer.body.removed, undefined);
      assert.deepEqual(asked, [['role', 'ebba', 'admin']]);
      assert.ok(Array.isArray((await role('rut', 'editor', 'anna', '?removed')).body.removed), 'with the removed accounts where the page shows them');
    }));

    test('keeps the last Admin, as the program refuses', withService({ accounts: { setRole: () => ({ refused: 'lastAdmin' }) } }, async ({ role }) => {
      assert.deepEqual(await role('anna', 'reviewer'), { status: 409, body: { refused: 'lastAdmin' } });
    }));

    test('refuses a role the site does not have, and anyone not listed, the instance administrator as an account that does not exist', withService({}, async ({ role, asked }) => {
      assert.deepEqual(await role('ebba', 'owner'), { status: 400, body: { problems: { role: 'unknown' } } });
      assert.deepEqual(await role('ebba', ''), { status: 400, body: { problems: { role: 'missing' } } });
      for (const login of ['konzilo', 'operator', 'builder', 'nils', 'nobody', '..']) assert.equal((await role(login, 'editor')).status, 404, login);
      assert.deepEqual(asked, []);
    }));
  });

  describe('removing a colleague', () => {
    test('asks the program for someone listed, and shows the people afterwards', withService({}, async ({ remove, asked }) => {
      const answer = await remove('ebba');
      assert.equal(answer.status, 200);
      assert.ok(Array.isArray(answer.body.people));
      assert.deepEqual(asked, [['remove', 'ebba']]);
    }));

    test('keeps the last Admin, as the program refuses', withService({ accounts: { remove: () => ({ refused: 'lastAdmin' }) } }, async ({ remove }) => {
      assert.deepEqual(await remove('anna'), { status: 409, body: { refused: 'lastAdmin' } });
    }));

    test('removes nobody who is not listed', withService({}, async ({ remove, asked }) => {
      for (const login of ['konzilo', 'builder', 'nils', 'nobody']) assert.equal((await remove(login)).status, 404, login);
      assert.deepEqual(asked, []);
    }));
  });

  describe('giving a removed account a role', () => {
    test('asks the program, and shows the people afterwards', withService({}, async ({ restore, asked }) => {
      const answer = await restore('stig', 'reviewer', 'anna', '?removed');
      assert.equal(answer.status, 200);
      assert.ok(Array.isArray(answer.body.removed));
      assert.deepEqual(asked.slice(0, 1), [['restore', 'stig', 'reviewer']]);
    }));

    test('is refused for an account that is not removed, and never asks of the instance administrator or a machine account', withService({ accounts: { restore: () => ({ refused: 'unknown' }) } }, async ({ restore, asked }) => {
      assert.equal((await restore('nils', 'editor')).status, 404);
      for (const login of ['konzilo', 'builder', '..']) assert.equal((await restore(login, 'editor')).status, 404, login);
      assert.deepEqual(await restore('stig', 'owner'), { status: 400, body: { problems: { role: 'unknown' } } });
      assert.deepEqual(asked, [['restore', 'nils', 'editor']]);
    }));

    test('is what adding a colleague with a removed account\'s username offers', withService({ accounts: { add: () => ({ refused: 'removed', login: 'stig' }) } }, async ({ add }) => {
      assert.deepEqual(await add({ ...EBBE, login: 'Stig' }), { status: 409, body: { refused: 'removed', login: 'stig' } });
    }));
  });
  describe('deleting a removed account', () => {
    test('asks the program with the name typed, after learning from the feed who pushed each save, and shows the people afterwards', withService({}, async ({ erase, asked }) => {
      const answer = await erase('stig', 'stig', 'anna', '?removed');
      assert.equal(answer.status, 200);
      assert.ok(Array.isArray(answer.body.people));
      assert.ok(Array.isArray(answer.body.removed));
      assert.deepEqual(asked.slice(0, 3), [['removed'], ['feed'], ['delete', 'stig', 'stig']], 'the name typed compared with the removed account listed first');
    }));

    test('deletes nothing where the name typed is not the removed account\'s username as listed, exactly, whatever the address names, and asks the feed nothing', withService({ feed: 'broken' }, async ({ erase, asked }) => {
      for (const [login, typed] of [['Stig', 'Stig'], ['stig', 'Stig'], ['stig', 'stig '], ['stig', 'sti'], ['ebba', 'ebba']]) {
        assert.deepEqual(await erase(login, typed), { status: 400, body: { problems: { confirmation: 'mismatch' } } }, `${login} ${typed}`);
      }
      assert.deepEqual(asked.filter(([kind]) => kind !== 'removed'), [], 'a mismatch, though the feed cannot be read');
    }));

    // The program compares the name typed with the account's username as Forgejo has it, should
    // the account have changed since it was listed.
    test('deletes nothing where the program finds the name typed is not the username as Forgejo has it', withService({ accounts: { delete: () => ({ refused: 'mismatch' }) } }, async ({ erase, asked }) => {
      assert.deepEqual(await erase('stig', 'stig'), { status: 400, body: { problems: { confirmation: 'mismatch' } } });
      assert.deepEqual(asked.at(-1), ['delete', 'stig', 'stig']);
    }));

    test('asks nothing where no name is typed', withService({}, async ({ erase, call, asked }) => {
      for (const typed of ['', 42, null]) assert.deepEqual(await erase('stig', typed), { status: 400, body: { problems: { confirmation: 'mismatch' } } }, String(typed));
      assert.equal((await call('POST', '/_konzilo/users/stig/delete', 'anna')).status, 415, 'a body of JSON alone');
      assert.deepEqual(asked, []);
    }));

    test('deletes nothing where the feed cannot be read, since the account\'s saves would lose its name', withService({ feed: 'broken' }, async ({ erase, asked }) => {
      assert.equal((await erase('stig', 'stig')).status, 502);
      assert.deepEqual(asked.filter(([kind]) => kind === 'delete'), []);
    }));

    test('is refused for an account that is not removed, and never asks of the instance administrator or a machine account', withService({ accounts: { delete: () => ({ refused: 'unknown' }) } }, async ({ erase, asked }) => {
      assert.equal((await erase('olle', 'olle')).status, 404, 'an account not listed as removed');
      assert.equal((await erase('stig', 'stig')).status, 404, 'one the program no longer finds removed');
      for (const login of ['konzilo', 'builder', '..']) assert.equal((await erase(login, login)).status, 404, login);
      assert.deepEqual(asked.filter(([kind]) => kind === 'delete'), [['delete', 'stig', 'stig']]);
    }));

    test('says what broke where the removed accounts cannot be listed, and deletes nothing', withService({ accounts: { removed: () => ({ failed: true }) } }, async ({ erase, asked }) => {
      assert.equal((await erase('stig', 'stig')).status, 502);
      assert.deepEqual(asked.filter(([kind]) => kind === 'delete' || kind === 'feed'), []);
    }));

    test('says what the program refused: an account Forgejo deletes only with a purge', withService({ accounts: { delete: () => ({ refused: 'holds' }) } }, async ({ erase }) => {
      assert.deepEqual(await erase('stig', 'stig'), { status: 409, body: { refused: 'holds' } });
    }));
  });
});
