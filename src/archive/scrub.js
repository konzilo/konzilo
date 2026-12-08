// What a scrubbed archive leaves out of the two databases it holds (ADR 0006): what logs in, resets
// a login or opens something goes, and the customer's own data stays. Each database is scrubbed in
// a copy by SQL, never by editing text, by a list that names every one of its tables, each kept,
// emptied, or with columns set, and then written anew by `VACUUM INTO`, so that no free page or
// log holds what went. A table a list does not name may hold a secret, so the scrub refuses it,
// changing nothing, until a person has added it to the list.

import { renameSync, rmSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

import { FAILURE_SETTING, MAIL_SETTING } from '../service/mail.js';

// Forgejo's tables, as Forgejo 17.0.2 makes them, each `keep`, `empty`, or the columns set and to
// what. A raise of Forgejo checks this list against the schema it makes (the acceptance suite).
//
// Emptied: what logs in or opens something, the second factors and their recovery codes, tokens
// and what they reach, the long-term sign-ins and the keys of account recovery, OAuth's grants and
// codes, sessions, the webhooks with their secrets and their deliveries, which the seed makes
// again, the keys an account signs in by over SSH or by another service, and what holds another
// service's credentials. Set: every account's password, salt and random seed, and when it last
// signed in, so that the *Users* page counts no one as signed in on the copy an import makes; the
// OAuth clients' secrets; a mirror's address with its credentials. Filtered: the accounts'
// settings lose the ActivityPub key pair Forgejo signs as an account with, both halves, since
// Forgejo makes a new pair only where it finds neither; every other setting is a person's choice
// in Forgejo's interface or where they signed up from, none of which logs in or opens anything.
const FORGEJO_EMPTY = [
  'access_token', 'access_token_resource_repo', 'action_runner', 'action_runner_token', 'action_task', 'action_task_output',
  'authorized_integ_resource_repo', 'authorized_integration', 'deploy_key', 'external_login_user', 'forgejo_auth_token', 'hook_task',
  'login_source', 'oauth2_authorization_code', 'oauth2_grant', 'public_key', 'push_mirror', 'secret', 'session', 'task', 'team_invite',
  'two_factor', 'user_open_id', 'webauthn_credential', 'webhook',
];
const FORGEJO_SET = {
  user: { passwd: '', salt: '', rands: '', last_login_unix: 0 },
  oauth2_application: { client_secret: '' },
  mirror: { encrypted_remote_address: '' },
};
const FORGEJO_FILTER = {
  user_setting(database) {
    database.exec("DELETE FROM user_setting WHERE setting_key IN ('activitypub.priv_pem', 'activitypub.pub_pem')");
  },
};
const FORGEJO_KEEP = [
  'abuse_report', 'abuse_report_shadow_copy', 'access', 'action', 'action_artifact', 'action_run', 'action_run_index', 'action_run_job',
  'action_schedule', 'action_schedule_spec', 'action_task_step', 'action_task_step_summary', 'action_tasks_version', 'action_user',
  'action_variable', 'app_state', 'attachment', 'badge', 'branch', 'collaboration', 'comment', 'commit_status', 'commit_status_index',
  'commit_status_summary', 'dbfs_data', 'dbfs_meta', 'email_address', 'email_hash', 'federated_user', 'federated_user_activity',
  'federated_user_follower', 'federation_host', 'follow', 'following_repo', 'forgejo_blocked_user', 'forgejo_migration',
  'forgejo_repo_flag', 'forgejo_sem_ver', 'forgejo_version', 'gpg_key', 'gpg_key_import', 'issue', 'issue_assignees',
  'issue_content_history', 'issue_dependency', 'issue_index', 'issue_label', 'issue_user', 'issue_watch', 'label', 'language_stat',
  'lfs_lock', 'lfs_meta_object', 'milestone', 'notice', 'notification', 'org_user', 'package', 'package_blob', 'package_blob_upload',
  'package_cleanup_rule', 'package_file', 'package_property', 'package_version', 'project', 'project_board', 'project_issue',
  'protected_branch', 'protected_tag', 'pull_auto_merge', 'pull_request', 'quota_group', 'quota_group_mapping', 'quota_group_rule_mapping',
  'quota_rule', 'reaction', 'release', 'renamed_branch', 'repo_archive_download_count', 'repo_archiver', 'repo_indexer_status',
  'repo_redirect', 'repo_topic', 'repo_transfer', 'repo_unit', 'repository', 'review', 'review_state', 'star', 'stopwatch',
  'system_setting', 'team', 'team_repo', 'team_unit', 'team_user', 'topic', 'tracked_time', 'upload', 'user_badge', 'user_redirect',
  'version', 'watch',
];
export const FORGEJO_SCRUB = Object.freeze(Object.fromEntries([
  ...FORGEJO_EMPTY.map((table) => [table, 'empty']),
  ...Object.entries(FORGEJO_SET),
  ...Object.entries(FORGEJO_FILTER),
  ...FORGEJO_KEEP.map((table) => [table, 'keep']),
].sort(([a], [b]) => (a < b ? -1 : 1))));

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

// Every setting the service keeps (src/service/store.js), by its name, with every key of its value,
// each `keep`, `secret`, which is blanked, or the keys of the value it holds: the mail adapter
// with each adapter's settings by its name (src/service/mail.js, ADAPTERS), `none` having none,
// and the last mail that could not be sent. A setting, or a key of one, the list does not name
// may hold a secret, so the scrub refuses it, as it does a table.
export const SERVICE_SETTINGS = Object.freeze({
  [MAIL_SETTING]: { adapter: 'keep', smtp: { host: 'keep', port: 'keep', security: 'keep', username: 'keep', password: 'secret', sender: 'keep' } },
  [FAILURE_SETTING]: { at: 'keep', kind: 'keep', reply: 'keep' },
});

// `value` with what `keys` says is secret blanked, the place it lies at `at`: { value, unknown },
// the places of what `keys` does not name. Null holds nothing to name.
function scrubbedValue(value, keys, at) {
  if (value === null) return { value, unknown: [] };
  if (!isObject(value)) return { value, unknown: [at] };
  const unknown = [];
  const kept = {};
  for (const [key, held] of Object.entries(value)) {
    const how = Object.hasOwn(keys, key) ? keys[key] : undefined;
    if (how === 'keep') kept[key] = held;
    else if (how === 'secret') kept[key] = '';
    else if (isObject(how)) {
      const inner = scrubbedValue(held, how, `${at}.${key}`);
      kept[key] = inner.value;
      unknown.push(...inner.unknown);
    } else unknown.push(`${at}.${key}`);
  }
  return { value: kept, unknown };
}

// The service's tables, as its steps make them (src/service/store.js), each classified on two
// axes: `secret`, what a scrub does with it, as FORGEJO_SCRUB says it, and `visitors`, whether it
// holds visitors' data, which an export leaves on the server where asked to. A scrub empties the
// service's key, which its first start makes again, so that a timing token given before is
// refused, and the share links, which open a draft, with their codes, tries and openings. Each
// setting is scrubbed by SERVICE_SETTINGS, which takes the mail adapter's password out, and each
// data source keeps only the settings its declaration in the site description says are not
// secret, so that an Admin enters the secret ones again on *Sources*; one no longer declared
// keeps none, since nothing says whether it was secret. Visitors' data is each form's
// submissions and the consent records; each form's recipients and retention, the consent
// revisions, the days' counts of records not stored and the policy's counts are no visitor's.
export const SERVICE_TABLES = Object.freeze({
  consent_record: { secret: 'keep', visitors: true },
  consent_revision: { secret: 'keep', visitors: false },
  consent_unstored: { secret: 'keep', visitors: false },
  feed: { secret: 'keep', visitors: false },
  feed_item: { secret: 'keep', visitors: false },
  form: { secret: 'keep', visitors: false },
  privacy_copy: { secret: 'keep', visitors: false },
  push: { secret: 'keep', visitors: false },
  push_feed: { secret: 'keep', visitors: false },
  secret: { secret: 'empty', visitors: false },
  setting: {
    secret(database) {
      const change = database.prepare('UPDATE setting SET value = ? WHERE name = ?');
      const unknown = [];
      for (const { name, value } of database.prepare('SELECT name, value FROM setting ORDER BY name').all()) {
        if (!Object.hasOwn(SERVICE_SETTINGS, name)) {
          unknown.push(`setting.${name}`);
          continue;
        }
        const scrubbed = scrubbedValue(JSON.parse(value), SERVICE_SETTINGS[name], `setting.${name}`);
        unknown.push(...scrubbed.unknown);
        change.run(JSON.stringify(scrubbed.value), name);
      }
      return { unknown };
    },
    visitors: false,
  },
  share_code: { secret: 'empty', visitors: false },
  share_link: { secret: 'empty', visitors: false },
  share_opening: { secret: 'empty', visitors: false },
  share_try: { secret: 'empty', visitors: false },
  source: {
    secret(database, { sources = {} }) {
      const change = database.prepare('UPDATE source SET settings = ? WHERE name = ?');
      for (const { name, settings: stored } of database.prepare('SELECT name, settings FROM source').all()) {
        const kept = new Set((sources[name]?.settings ?? []).filter((one) => one.secret !== true).map((one) => one.name));
        const settings = JSON.parse(stored ?? '{}');
        change.run(JSON.stringify(Object.fromEntries(Object.entries(isObject(settings) ? settings : {}).filter(([key]) => kept.has(key)))), name);
      }
    },
    visitors: false,
  },
  source_item: { secret: 'keep', visitors: false },
  submission: { secret: 'keep', visitors: true },
  violation: { secret: 'keep', visitors: false },
});

// The list scrub() takes for the service's data: what a scrub does with each table where
// `scrubbed`, else `keep`, and a table that holds visitors' data emptied where
// `visitorsLeftOnServer`. A table not classified on both axes is not in it, so that scrub()
// refuses it as a table it does not know.
function serviceList({ scrubbed, visitorsLeftOnServer }) {
  return Object.fromEntries(Object.entries(SERVICE_TABLES)
    .filter(([, { secret, visitors }]) => secret !== undefined && typeof visitors === 'boolean')
    .map(([table, { secret, visitors }]) => [table, visitorsLeftOnServer && visitors ? 'empty' : scrubbed ? secret : 'keep']));
}

const quoted = (name) => `"${name.replaceAll('"', '""')}"`;

// Scrubs the SQLite file `file` in place by `list`, `context` handed to a table's own function,
// which may give { unknown }, the places in its rows its own list does not name: gives { unknown },
// the tables `list` does not name and those places, in which case nothing is changed. The
// statistics ANALYZE writes go too, since `VACUUM INTO` keeps them: `sqlite_stat1`, and
// `sqlite_stat4` where the SQLite that ran ANALYZE was built with STAT4, which holds samples of
// each index's keys, which may be what a table lost. Each is dropped by its name's prefix, so that
// a file analysed by one build of SQLite is scrubbed by any.
function scrub(file, list, context = {}) {
  const database = new DatabaseSync(file);
  const written = `${file}.scrubbed`;
  try {
    const tables = database.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite\\_%' ESCAPE '\\' ORDER BY name").all().map(({ name }) => name);
    const unknown = tables.filter((table) => !Object.hasOwn(list, table));
    if (unknown.length > 0) return { unknown };
    database.exec('BEGIN');
    for (const table of tables) {
      const how = list[table];
      if (how === 'keep') continue;
      if (how === 'empty') database.exec(`DELETE FROM ${quoted(table)}`);
      else if (typeof how === 'function') unknown.push(...(how(database, context)?.unknown ?? []));
      else database.prepare(`UPDATE ${quoted(table)} SET ${Object.keys(how).map((column) => `${quoted(column)} = ?`).join(', ')}`).run(...Object.values(how));
    }
    for (const { name } of database.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'sqlite\\_stat%' ESCAPE '\\'").all()) database.exec(`DROP TABLE ${quoted(name)}`);
    if (unknown.length > 0) {
      database.exec('ROLLBACK');
      return { unknown };
    }
    database.exec('COMMIT');
    rmSync(written, { force: true });
    database.prepare('VACUUM INTO ?').run(written);
  } catch (error) {
    if (database.isTransaction) database.exec('ROLLBACK');
    rmSync(written, { force: true });
    throw error;
  } finally {
    database.close();
  }
  for (const log of ['-wal', '-shm', '-journal']) rmSync(`${file}${log}`, { force: true });
  renameSync(written, file);
  return { unknown: [] };
}

// Leaves visitors' data out of the service's data in the file `file`, the tables SERVICE_TABLES
// says hold it emptied, every other kept, and the file written anew, so that no free page holds
// what went: { unknown }, as scrub() gives it.
export const leaveVisitorsOut = (file) => scrub(file, serviceList({ scrubbed: false, visitorsLeftOnServer: true }));

// Scrubs Forgejo's database in the file `file`, by FORGEJO_SCRUB: { unknown }, as scrub() gives it.
export const scrubForgejoDatabase = (file) => scrub(file, FORGEJO_SCRUB);

// Scrubs the service's data in the file `file`, by SERVICE_TABLES, with `sources` the data sources
// the site description declares, by name, each with its `settings` as readSiteDescription() gives
// them, and leaves visitors' data out too where `visitorsLeftOnServer`, so that the file is
// written anew once: { unknown }, as scrub() gives it.
export const scrubServiceData = (file, { sources, visitorsLeftOnServer = false }) => scrub(file, serviceList({ scrubbed: true, visitorsLeftOnServer }), { sources });
