#!/usr/bin/env node
// Sends one mail of an update's to the site's Admins, or only says who they are (ADR 0013): run by the
// update timer (src/update/update-timer.js) in a container of the accounts' service, whose
// credential, a token of the instance's account, tells who they are (bin/konzilo-accounts.js), and
// which can reach the mail server. It reads what to send as JSON on its standard input, { mail, from,
// smtp, known }, as src/update/tell-admins.js takes them, the SMTP server's password from the file
// mounted at /smtp-password where the settings name one, and writes { addresses, refused } on its
// standard output; where it reached nobody, it says why on its standard error, and ends with 1.

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { forgejoAccounts } from '../src/accounts/forgejo.js';
import { arrangement } from '../src/arrangement.js';
import { tellAdmins } from '../src/update/tell-admins.js';

const PASSWORD = '/smtp-password';

const { forgejo, secrets } = arrangement();
const { mail, from, smtp, known } = JSON.parse(readFileSync(0, 'utf8'));
const accounts = forgejoAccounts({
  forgejo,
  organisation: process.env.KONZILO_REPOSITORY.split('/')[0],
  token: readFileSync(join(secrets, 'token'), 'utf8').trim(),
});
const password = existsSync(PASSWORD) ? readFileSync(PASSWORD, 'utf8').trim() : '';
try {
  const told = await tellAdmins({ mail, from, smtp: { ...smtp, password }, accounts, known, first: process.env.KONZILO_FIRST_ADMIN_EMAIL });
  process.stdout.write(`${JSON.stringify(told)}\n`);
} catch (error) {
  process.stderr.write(`${error.message}\n`);
  process.exitCode = 1;
}
