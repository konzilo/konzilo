// The first Admin of a server (ADR 0007): the accounts' program, as it starts, adds the person the
// server's settings name as an Admin where the site has none, as the Users page adds a colleague,
// and says in its log where Forgejo mailed the link to choose a password, and what lets them in if
// it never comes. A start that finds an Admin adds nobody, and a local copy, whose settings name no
// first Admin, nothing at all. What it asks of Forgejo is proved in accounts-forgejo.test.js.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { inviteFirstAdmin } from '../src/accounts/first-admin.js';

const SETTINGS = { KONZILO_FIRST_ADMIN_USERNAME: 'anna', KONZILO_FIRST_ADMIN_NAME: ' Anna Andersson ', KONZILO_FIRST_ADMIN_EMAIL: 'anna@example.org' };

// The accounts as forgejo.js gives them, firstAdmin() answering `answer`, or throwing it where it
// is an error, and noting what it was asked.
const accountsAnswering = (answer) => {
  const asked = [];
  return {
    asked,
    firstAdmin: async (colleague) => {
      asked.push(colleague);
      if (answer instanceof Error) throw answer;
      return answer;
    },
  };
};

const invited = async (answer, environment = SETTINGS) => {
  const accounts = accountsAnswering(answer);
  const lines = [];
  await inviteFirstAdmin({ accounts, environment, log: (line) => lines.push(line) });
  return { asked: accounts.asked, said: lines.join('\n') };
};

test('adds the first Admin the settings name, and says where the link went and what lets them in without it', async () => {
  const { asked, said } = await invited({ added: true, sent: true });
  assert.deepEqual(asked, [{ login: 'anna', name: 'Anna Andersson', email: 'anna@example.org' }]);
  assert.match(said, /anna/);
  assert.match(said, /anna@example\.org/);
  assert.match(said, /konzilo first-password anna/);
});

test('says, where the site has an Admin, that it added nobody', async () => {
  const { said } = await invited({ admin: 'ebba' });
  assert.match(said, /ebba/);
  assert.doesNotMatch(said, /first-password/);
});

test('says why it added nobody where Forgejo refused, or held the mail back', async () => {
  assert.match((await invited({ refused: 'noMail' })).said, /cannot send mail/);
  assert.match((await invited({ refused: 'taken' })).said, /anna.*another account/);
  assert.match((await invited({ refused: 'emailTaken' })).said, /anna@example\.org.*another account/);
  assert.match((await invited({ added: true, sent: false })).said, /held the mail back[\s\S]*konzilo first-password anna/);
});

test('says what broke, and goes on, so that the program takes the Users page\'s requests all the same', async () => {
  const { said } = await invited(new Error('Forgejo answered 502'));
  assert.match(said, /Forgejo answered 502/);
  assert.match(said, /next start/);
});

test('does nothing where the settings name no first Admin, as on a local copy', async () => {
  const { asked, said } = await invited({ added: true, sent: true }, {});
  assert.deepEqual(asked, []);
  assert.equal(said, '');
});

test('adds nobody where the settings name a first Admin the Users page would refuse, and says why', async () => {
  const { asked, said } = await invited({ added: true, sent: true }, { ...SETTINGS, KONZILO_FIRST_ADMIN_EMAIL: 'anna' });
  assert.deepEqual(asked, []);
  assert.match(said, /KONZILO_FIRST_ADMIN_EMAIL/);
});
