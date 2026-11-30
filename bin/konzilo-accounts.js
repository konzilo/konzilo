#!/usr/bin/env node
// The accounts' container's one program (ADR 0008): it holds the one credential that may make an
// account, open or shut its sign-in and change a team, a token of the instance's account with
// `write:admin` and `write:organization`, and `read:user` to look an account up, takes nothing from
// outside but what the service for editors asks in the folder the two of them alone share, a
// colleague to add or a new link to send, a role to change, a colleague to remove, the removed
// accounts to list or one to give a role again, and sleeps until one is asked. It runs nothing of
// the site's code. It finds Forgejo and its credential where the arrangement says
// (src/arrangement.js).

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { accountsControl } from '../src/accounts/control.js';
import { forgejoAccounts } from '../src/accounts/forgejo.js';
import { accountsOnRequest } from '../src/accounts/program.js';
import { arrangement } from '../src/arrangement.js';

const { forgejo: FORGEJO, secrets } = arrangement();
const organisation = process.env.KONZILO_REPOSITORY.split('/')[0];
const token = readFileSync(join(secrets, 'token'), 'utf8').trim();

let stopping = false;
process.on('SIGTERM', () => {
  stopping = true;
  process.exit(0);
});

await accountsOnRequest({
  control: accountsControl('/accounts-control'),
  accounts: forgejoAccounts({ forgejo: FORGEJO, organisation, token }),
  going: () => !stopping,
});
