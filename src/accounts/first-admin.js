// The first Admin of a server (ADR 0007): the person the server's settings name, whom the accounts'
// program adds as it starts where the site has no Admin, by the path the Users page takes for a
// colleague, so that Forgejo mails them the link to choose a password and then has them set up a
// second factor before anything else. Nobody who reaches a new server first can become its Admin,
// since no page makes one. The program's log says where the mail went, and that `konzilo
// first-password` lets the person in where it never comes; a local copy's settings name no first
// Admin, and nothing is done.

import { checkColleague } from './colleague.js';

// The settings that name the first Admin.
export const FIRST_ADMIN_SETTINGS = Object.freeze({ login: 'KONZILO_FIRST_ADMIN_USERNAME', name: 'KONZILO_FIRST_ADMIN_NAME', email: 'KONZILO_FIRST_ADMIN_EMAIL' });

// What the log says where nobody was added, by the refusal's reason, of the person `login` at
// `email`.
const REFUSED = {
  noMail: () => 'Forgejo cannot send mail, so nobody would get the link: set Forgejo\'s mail in server.env, and start again',
  taken: ({ login }) => `${login} is the username of another account already`,
  emailTaken: ({ email }) => `${email} is the address of another account already`,
  emailRefused: ({ email }) => `Forgejo does not take ${email} as an address`,
  notAllowed: ({ login }) => `Forgejo keeps the username ${login} for itself`,
  removed: ({ login }) => `${login} is a removed account`,
};

// `accounts`: as forgejo.js gives them. `environment`: where the settings are. `log`: a line of the
// program's log. Throws nothing, so that the program goes on to take what the Users page asks.
export async function inviteFirstAdmin({ accounts, environment, log = console.log }) {
  const given = Object.fromEntries(Object.entries(FIRST_ADMIN_SETTINGS).map(([field, setting]) => [field, environment[setting] ?? '']));
  if (Object.values(given).every((value) => value.trim() === '')) return;
  const { colleague, problems } = checkColleague({ ...given, role: 'admin' });
  if (!colleague) {
    log(`accounts: the first Admin is not added, since ${Object.keys(problems).map((field) => FIRST_ADMIN_SETTINGS[field]).join(' and ')} ${Object.keys(problems).length === 1 ? 'is' : 'are'} refused, as the Users page would refuse them.`);
    return;
  }
  const { login, name, email } = colleague;
  const lettingIn = `If it never comes, \`konzilo first-password ${login}\`, run in the site's folder on the server, gives ${login} a first password, which they change at their first sign-in.`;
  let answer;
  try {
    answer = await accounts.firstAdmin({ login, name, email });
  } catch (error) {
    log(`accounts: the first Admin, ${login}, could not be added just now, and the next start tries again: ${error.stack ?? error.message}`);
    return;
  }
  if (answer.admin) log(`accounts: the site has an Admin, ${answer.admin}, so the first Admin is not added again.`);
  else if (answer.added && answer.sent) log(`accounts: the first Admin, ${login}, is added, and Forgejo mailed the link to choose a password to ${email}. ${lettingIn}`);
  else if (answer.added) log(`accounts: the first Admin, ${login}, is added, but Forgejo held the mail back to ${email}, having sent one within the last minutes. ${lettingIn}`);
  else log(`accounts: the first Admin, ${login}, is not added: ${(REFUSED[answer.refused] ?? (() => `Forgejo refused, ${answer.refused}`))(colleague)}.`);
}
