// Which saves of a site's design and settings the site takes, as the design's store asks it (store.js):
// who pushed each, which only Forgejo's feed knows, who the Admins are, and what the last build says it
// has taken. The editor's service learns who pushed what as it goes (src/service/revisions.js), and the
// command goes on from what the builder has learnt (src/build/roles.js), so that neither reads a site's
// whole feed for one design.

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { INSTANCE_ACCOUNT, organisationTeams } from '../forgejo.js';
import { ROLES } from '../people.js';
import { pushRecord } from '../service/pushes.js';
import { sourceHistory } from '../service/revisions.js';
import { openStore } from '../service/store.js';

/**
 * What designStore() is to know.
 * @param {object} options
 * @param {string} options.forgejo Where Forgejo answers.
 * @param {string} options.repository The source repository, `<site>/source`.
 * @param {string | null} options.rolesToken A credential that reads the organisation's teams, or null,
 *   where the instance's own account is the only one known to be an Admin's.
 * @param {(saves: { sha: string, date: string | null }[], options: { wait: boolean }) => Promise<object>} options.accountsOf
 *   Who pushed each save, as sourceHistory() says it.
 * @param {() => object | null} options.record The last build's record.
 * @param {(commit: string) => string | null} [options.savedBy] The account a commit was made with by
 *   whoever asks, which knows it before Forgejo's feed does, or null.
 */
export function knownSaves({ forgejo, repository, rolesToken, accountsOf, record, savedBy = () => null, get = fetch }) {
  return {
    async pushersOf(saves) {
      const asked = saves.filter(({ sha }) => savedBy(sha) === null);
      const pushes = asked.length === 0 ? {} : await accountsOf(asked, { wait: true });
      return Object.fromEntries(saves.map(({ sha }) => [sha, savedBy(sha) ?? pushes[sha]?.account?.login ?? null]));
    },
    // A Reviewer's change is never meant, whatever else they are, as the intake has it (ADR 0008).
    async admins() {
      if (rolesToken === null) return [INSTANCE_ACCOUNT];
      const teams = organisationTeams({ forgejo, organisation: repository.split('/')[0], token: rolesToken, get });
      const reviewers = new Set(await teams.members(ROLES.reviewer));
      return [INSTANCE_ACCOUNT, ...(await teams.members(ROLES.admin)).filter((login) => !reviewers.has(login))];
    },
    built: () => record()?.design ?? null,
  };
}

/**
 * Who pushed what, as sourceHistory() says it, from what the builder has learnt on.
 * @param {string} folder Where the builder keeps it (rolesFolderOf()).
 */
export function learntFrom(folder, { forgejo, repository, token, get = fetch, sleep }) {
  const store = openStore(':memory:');
  const file = join(folder, 'pushers-known.json');
  if (existsSync(file)) {
    const { last, commits } = JSON.parse(readFileSync(file, 'utf8'));
    pushRecord(store).learnt(Object.fromEntries(Object.entries(commits).map(([sha, login]) => [sha, { login, name: login, at: null }])), last);
  }
  return sourceHistory({ forgejo, repository, token, store, get, ...(sleep ? { sleep } : {}) });
}
