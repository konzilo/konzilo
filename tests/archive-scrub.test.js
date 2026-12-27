// What a scrubbed archive leaves out of the two databases it holds (ADR 0006): what logs in, resets
// a login or opens something, in Forgejo's database by a list of its tables and columns, and in the
// service's the mail password, each data source's secret settings, the share links with their codes,
// tries and openings, and the service's key, each written anew by `VACUUM INTO`, so that no free
// page holds what went; the customer's own data kept; and a table either list does not know
// refused, since it may hold a secret. The list is checked against the schema the pinned Forgejo
// makes in the acceptance suite, and against the service's own steps here.

import assert from 'node:assert/strict';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, test } from 'node:test';

import { ExportRefusal, steps } from '../src/archive/export.js';
import { FORGEJO_SCRUB, scrubForgejoDatabase, scrubServiceData, SERVICE_SETTINGS, SERVICE_TABLES } from '../src/archive/scrub.js';
import { checkMailSettings } from '../src/service/mail-settings.js';
import { ADAPTERS, FAILURE_SETTING, MAIL_SETTING } from '../src/service/mail.js';
import { openStore } from '../src/service/store.js';
import { secretsIn } from './lib/secrets.js';
import { STAT4, WITHOUT_STAT4 } from './lib/sqlite.js';

const folder = mkdtempSync(join(tmpdir(), `konzilo-archive-scrub-${process.pid}-`));
after(() => rmSync(folder, { recursive: true, force: true }));
let count = 0;
const fileIn = (name) => join(folder, `${(count += 1)}-${name}`);

const rowsOf = (file, sql) => {
  const database = new DatabaseSync(file, { readOnly: true });
  try {
    return database.prepare(sql).all().map((row) => ({ ...row }));
  } finally {
    database.close();
  }
};
const tablesOf = (file) => rowsOf(file, "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").map(({ name }) => name);

// Forgejo's tables that hold what a scrub takes, as Forgejo 17.0.2 makes them, with columns enough
// to hold it, beside some of what it keeps.
const FORGEJO_TABLES = `
  CREATE TABLE user (id INTEGER PRIMARY KEY, lower_name TEXT, name TEXT, full_name TEXT, email TEXT, passwd TEXT, passwd_hash_algo TEXT, rands TEXT, salt TEXT, last_login_unix INTEGER, is_admin INTEGER);
  CREATE TABLE two_factor (id INTEGER PRIMARY KEY, uid INTEGER, secret TEXT, scratch_salt TEXT, scratch_hash TEXT, last_used_passcode TEXT);
  CREATE TABLE webauthn_credential (id INTEGER PRIMARY KEY, user_id INTEGER, credential_id BLOB, public_key BLOB);
  CREATE TABLE access_token (id INTEGER PRIMARY KEY, uid INTEGER, name TEXT, token_hash TEXT, token_salt TEXT, token_last_eight TEXT, scope TEXT);
  CREATE TABLE forgejo_auth_token (id INTEGER PRIMARY KEY, uid INTEGER, lookup_key TEXT, hashed_validator TEXT, purpose TEXT);
  CREATE TABLE oauth2_application (id INTEGER PRIMARY KEY, uid INTEGER, name TEXT, client_id TEXT, client_secret TEXT, redirect_uris TEXT);
  CREATE TABLE oauth2_grant (id INTEGER PRIMARY KEY, user_id INTEGER, application_id INTEGER, nonce TEXT);
  CREATE TABLE oauth2_authorization_code (id INTEGER PRIMARY KEY, grant_id INTEGER, code TEXT, code_challenge TEXT);
  CREATE TABLE session (key TEXT PRIMARY KEY, data BLOB, expiry INTEGER);
  CREATE TABLE webhook (id INTEGER PRIMARY KEY, repo_id INTEGER, url TEXT, secret TEXT, header_authorization_encrypted TEXT);
  CREATE TABLE hook_task (id INTEGER PRIMARY KEY, hook_id INTEGER, payload_content TEXT, request_content TEXT);
  CREATE TABLE action (id INTEGER PRIMARY KEY, user_id INTEGER, op_type INTEGER, act_user_id INTEGER, repo_id INTEGER, ref_name TEXT, content TEXT);
  CREATE TABLE team (id INTEGER PRIMARY KEY, org_id INTEGER, lower_name TEXT, name TEXT);
  CREATE TABLE team_user (id INTEGER PRIMARY KEY, org_id INTEGER, team_id INTEGER, uid INTEGER);
  CREATE TABLE user_setting (id INTEGER PRIMARY KEY, user_id INTEGER, setting_key TEXT, setting_value TEXT);
`;

const PASSWORD_HASH = 'a3f1c2d4e5b6a7980123456789abcdef0123456789abcdef0123456789abcdef';
const SECRETS = {
  passwordHash: PASSWORD_HASH,
  salt: 'salt-of-anna-4711-xyz',
  rands: 'rands-of-anna-4711-xyz',
  totp: 'ENCRYPTEDTOTPSECRETOFANNA4711',
  scratch: 'scratch-hash-of-anna-4711',
  webauthn: 'webauthn-credential-4711-key',
  token: 'token-hash-of-the-builder-4711',
  authToken: 'remember-me-validator-4711',
  clientSecret: 'client-secret-hash-4711-abc',
  grant: 'oauth-grant-nonce-4711-abc',
  code: 'oauth-authorization-code-4711',
  session: 'session-of-anna-4711-cookie',
  hookSecret: 'webhook-secret-4711-harbour',
  privatePem: '-----BEGIN RSA PRIVATE KEY-----\nMIIEactivitypub4711privatekey\n-----END RSA PRIVATE KEY-----',
};

function forgejoDatabase() {
  const file = fileIn('forgejo.db');
  const database = new DatabaseSync(file);
  database.exec('PRAGMA secure_delete = OFF');
  database.exec(FORGEJO_TABLES);
  database.prepare("INSERT INTO user VALUES (1, 'konzilo', 'konzilo', '', 'konzilo@localhost.invalid', 'instance-hash-4711-abcdef', 'pbkdf2', 'r', 's', 1700000000, 1)").run();
  database.prepare("INSERT INTO user VALUES (2, 'anna', 'anna', 'Anna Andersson', 'anna@example.com', ?, 'pbkdf2', ?, ?, 1700000000, 0)").run(SECRETS.passwordHash, SECRETS.rands, SECRETS.salt);
  database.prepare('INSERT INTO two_factor VALUES (1, 2, ?, ?, ?, ?)').run(SECRETS.totp, 'scratch-salt', SECRETS.scratch, '123456');
  database.prepare('INSERT INTO webauthn_credential VALUES (1, 2, ?, ?)').run(Buffer.from(SECRETS.webauthn), Buffer.from('public'));
  database.prepare("INSERT INTO access_token VALUES (1, 3, 'builder-1', ?, 'token-salt', 'last8888', 'write:repository')").run(SECRETS.token);
  database.prepare("INSERT INTO forgejo_auth_token VALUES (1, 2, 'lookup', ?, 'long_term_authorization')").run(SECRETS.authToken);
  database.prepare("INSERT INTO oauth2_application VALUES (1, 1, 'Konzilo', 'client-id-1', ?, '[\"http://localhost:4001/\"]')").run(SECRETS.clientSecret);
  database.prepare('INSERT INTO oauth2_grant VALUES (1, 2, 1, ?)').run(SECRETS.grant);
  database.prepare("INSERT INTO oauth2_authorization_code VALUES (1, 1, ?, 'challenge')").run(SECRETS.code);
  database.prepare('INSERT INTO session VALUES (?, ?, 0)').run(SECRETS.session, Buffer.from('uid=2'));
  database.prepare("INSERT INTO webhook VALUES (1, 1, 'http://editors:4100/webhook', ?, '')").run(SECRETS.hookSecret);
  database.prepare("INSERT INTO hook_task VALUES (1, 1, '{}', ?)").run(`X-Forgejo-Signature: ${SECRETS.hookSecret}`);
  database.prepare("INSERT INTO action VALUES (1, 2, 5, 2, 1, 'refs/heads/main', '{\"Commits\":[{\"Sha1\":\"abc\"}]}')").run();
  database.prepare("INSERT INTO team VALUES (1, 4, 'admins', 'admins')").run();
  database.prepare('INSERT INTO team_user VALUES (1, 4, 1, 2)').run();
  database.prepare("INSERT INTO user_setting VALUES (1, 2, 'activitypub.priv_pem', ?)").run(SECRETS.privatePem);
  database.prepare("INSERT INTO user_setting VALUES (2, 2, 'activitypub.pub_pem', '-----BEGIN PUBLIC KEY-----')").run();
  database.prepare("INSERT INTO user_setting VALUES (3, 2, 'issue.hidden_comment_types', '256')").run();
  database.close();
  return file;
}

test('a scrub of Forgejo\'s database leaves nothing that logs in, resets a login or opens something, at any depth', () => {
  const file = forgejoDatabase();
  assert.ok(secretsIn(readFileSync(file), SECRETS).length > 0, 'the secrets are there to begin with');
  assert.deepEqual(scrubForgejoDatabase(file), { unknown: [] });
  assert.deepEqual(secretsIn(readFileSync(file), SECRETS), []);
  for (const table of ['two_factor', 'webauthn_credential', 'access_token', 'forgejo_auth_token', 'oauth2_grant', 'oauth2_authorization_code', 'session', 'webhook', 'hook_task']) {
    assert.deepEqual(rowsOf(file, `SELECT * FROM ${table}`), [], table);
  }
});

test('a scrub of Forgejo\'s database takes the ActivityPub key pair out of the accounts\' settings, both halves, and keeps every other setting', () => {
  const file = forgejoDatabase();
  scrubForgejoDatabase(file);
  assert.deepEqual(rowsOf(file, 'SELECT user_id, setting_key, setting_value FROM user_setting'), [{ user_id: 2, setting_key: 'issue.hidden_comment_types', setting_value: '256' }]);
});

test('a scrub of Forgejo\'s database keeps every account\'s name, full name and address, the teams, who pushed what and the OAuth clients, and marks no one signed in', () => {
  const file = forgejoDatabase();
  scrubForgejoDatabase(file);
  assert.deepEqual(rowsOf(file, 'SELECT name, full_name, email, passwd, salt, rands, last_login_unix, is_admin FROM user ORDER BY id'), [
    { name: 'konzilo', full_name: '', email: 'konzilo@localhost.invalid', passwd: '', salt: '', rands: '', last_login_unix: 0, is_admin: 1 },
    { name: 'anna', full_name: 'Anna Andersson', email: 'anna@example.com', passwd: '', salt: '', rands: '', last_login_unix: 0, is_admin: 0 },
  ]);
  assert.deepEqual(rowsOf(file, 'SELECT user_id, act_user_id, ref_name FROM action'), [{ user_id: 2, act_user_id: 2, ref_name: 'refs/heads/main' }]);
  assert.deepEqual(rowsOf(file, 'SELECT team_id, uid FROM team_user'), [{ team_id: 1, uid: 2 }]);
  assert.deepEqual(rowsOf(file, 'SELECT name, client_id, client_secret FROM oauth2_application'), [{ name: 'Konzilo', client_id: 'client-id-1', client_secret: '' }]);
});

test('a scrub refuses a table of Forgejo\'s its list does not know, changing nothing', () => {
  const file = forgejoDatabase();
  const database = new DatabaseSync(file);
  database.exec("CREATE TABLE mystery_credential (id INTEGER PRIMARY KEY, value TEXT); CREATE TABLE another_one (id INTEGER); INSERT INTO mystery_credential VALUES (1, 'what is this')");
  database.close();
  const before = readFileSync(file);
  assert.deepEqual(scrubForgejoDatabase(file), { unknown: ['another_one', 'mystery_credential'] });
  assert.ok(readFileSync(file).equals(before));
});

const isWay = (how) => ['keep', 'empty'].includes(how) || (how !== null && typeof how === 'object') || typeof how === 'function';

test('every table of the service\'s data is classified on both axes, what a scrub does with it and whether it holds visitors\' data, and no list names a way it does not know', () => {
  const file = fileIn('service.sqlite');
  openStore(file).close();
  assert.deepEqual(Object.keys(SERVICE_TABLES).sort(), tablesOf(file));
  for (const [table, classes] of Object.entries(SERVICE_TABLES)) {
    assert.ok(isWay(classes.secret), `${table}: what a scrub does with it`);
    assert.equal(typeof classes.visitors, 'boolean', `${table}: whether it holds visitors' data`);
  }
  for (const [table, how] of Object.entries(FORGEJO_SCRUB)) assert.ok(isWay(how), table);
  assert.deepEqual(Object.keys(SERVICE_TABLES).filter((table) => SERVICE_TABLES[table].visitors), ['consent_record', 'submission'], 'visitors\' data: each form\'s submissions and the consent records');
});

const SERVICE_SECRETS = {
  mail: 'smtp-password-4711-harbour',
  apiKey: 'register-api-key-4711-lantern',
  oldSecret: 'stale-undeclared-secret-4711',
  share: 'share-link-secret-hash-4711',
  shareCode: 'share-code-hash-4711-abcdef',
  opening: 'share-cookie-hash-4711-abcd',
};

// The service's data, its steps all taken, with a secret in each place the service keeps one, and
// the customer's own data beside them.
function serviceData() {
  const file = fileIn('service.sqlite');
  const store = openStore(file);
  store.setSetting('mail', { adapter: 'smtp', smtp: { host: 'smtp.example.com', port: 587, security: 'starttls', username: 'site', password: SERVICE_SECRETS.mail, sender: 'site@example.com' } });
  store.setSetting('mail-failure', { at: '2026-12-01T00:00:00.000Z', kind: 'auth', reply: '535 Authentication failed' });
  store.close();
  const database = new DatabaseSync(file);
  database.exec('PRAGMA secure_delete = OFF');
  database.prepare("INSERT INTO source (name, settings, state, off) VALUES ('register', ?, ?, 0)").run(JSON.stringify({ apiKey: SERVICE_SECRETS.apiKey, region: 'eu-north', old: SERVICE_SECRETS.oldSecret }), JSON.stringify({ runs: 3 }));
  database.prepare("INSERT INTO source (name, settings, state, off) VALUES ('taken-out', ?, '{}', 0)").run(JSON.stringify({ token: 'taken-out-token-4711' }));
  database.prepare("INSERT INTO source_item (source, item, path, version, slug, title, documents) VALUES ('register', 'annual-1', 'reports/b0c000000001.md', 'v1', 'annual', 'Annual', '[]')").run();
  database.prepare("INSERT INTO share_link (id, kind, post, language, path, secret_hash, made_by, made_at, ends_at) VALUES ('link-1', 'personal', 'articles/a.md', 'en', '/a/', ?, 'ebba', '2026-12-01T00:00:00Z', '2026-12-31T00:00:00Z')").run(Buffer.from(SERVICE_SECRETS.share));
  database.prepare("INSERT INTO share_code (link, code_hash, asked_at, used) VALUES ('link-1', ?, '2026-12-01T00:00:00Z', 0)").run(Buffer.from(SERVICE_SECRETS.shareCode));
  database.prepare("INSERT INTO share_try (link, tried_at) VALUES ('link-1', '2026-12-01T00:00:00Z')").run();
  database.prepare("INSERT INTO share_opening (link, cookie_hash, opened_at) VALUES ('link-1', ?, '2026-12-01T00:00:00Z')").run(Buffer.from(SERVICE_SECRETS.opening));
  database.prepare("INSERT INTO push (sha, login, name, at, source) VALUES ('abc123', 'anna', 'Anna Andersson', '2026-12-01T00:00:00Z', 'feed')").run();
  database.prepare("INSERT INTO submission (form, sent_at, language, spam, fields, mail, mail_tries, mail_at) VALUES ('contact', '2026-12-01T00:00:00Z', 'en', NULL, '[]', 'sent', 0, NULL)").run();
  const key = Buffer.from(database.prepare("SELECT value FROM secret WHERE name = 'key'").get().value);
  database.close();
  return { file, key };
}

const SOURCES = { register: { name: 'register', settings: [{ name: 'apiKey', label: 'API key', secret: true }, { name: 'region', label: 'Region', secret: false }] } };

test('a scrub of the service\'s data leaves out the mail password, the data sources\' secret settings, the share links and the service\'s key, at any depth', () => {
  const { file, key } = serviceData();
  const secrets = { ...SERVICE_SECRETS, key };
  assert.ok(secretsIn(readFileSync(file), secrets).length > 0, 'the secrets are there to begin with');
  assert.deepEqual(scrubServiceData(file, { sources: SOURCES }), { unknown: [] });
  assert.deepEqual(secretsIn(readFileSync(file), secrets), []);
  for (const table of ['share_link', 'share_code', 'share_try', 'share_opening', 'secret']) assert.deepEqual(rowsOf(file, `SELECT * FROM ${table}`), [], table);
});

// The statistics ANALYZE writes: `sqlite_stat1`, each index's counts, and, where SQLite is built
// with STAT4, `sqlite_stat4`, which samples an index's keys.
const statisticsOf = (file) => rowsOf(file, "SELECT name FROM sqlite_master WHERE name LIKE 'sqlite\\_stat%' ESCAPE '\\'").map(({ name }) => name);
function analysed(file) {
  const database = new DatabaseSync(file);
  database.exec('ANALYZE');
  database.close();
  assert.ok(statisticsOf(file).includes('sqlite_stat1'), 'the statistics are there to begin with');
  if (STAT4) assert.ok(statisticsOf(file).includes('sqlite_stat4'), 'the samples are there to begin with');
}

test('a scrub leaves out the statistics ANALYZE writes', () => {
  const forgejo = forgejoDatabase();
  analysed(forgejo);
  assert.deepEqual(scrubForgejoDatabase(forgejo), { unknown: [] });
  assert.deepEqual(statisticsOf(forgejo), []);
  assert.deepEqual(secretsIn(readFileSync(forgejo), SECRETS), []);
  const { file, key } = serviceData();
  analysed(file);
  assert.deepEqual(scrubServiceData(file, { sources: SOURCES }), { unknown: [] });
  assert.deepEqual(statisticsOf(file), []);
  assert.deepEqual(secretsIn(readFileSync(file), { ...SERVICE_SECRETS, key }), []);
});

test('a scrub leaves out sqlite_stat4, whose samples of an index\'s keys may hold a secret', { skip: STAT4 ? false : WITHOUT_STAT4 }, () => {
  const { file, key } = serviceData();
  analysed(file);
  assert.ok(rowsOf(file, 'SELECT sample FROM sqlite_stat4').some(({ sample }) => Buffer.from(sample).includes(SERVICE_SECRETS.share)), 'a share link\'s secret among the samples');
  assert.deepEqual(scrubServiceData(file, { sources: SOURCES }), { unknown: [] });
  assert.deepEqual(statisticsOf(file), []);
  assert.deepEqual(secretsIn(readFileSync(file), { ...SERVICE_SECRETS, key }), []);
});

test('a scrub of the service\'s data keeps the mail\'s other settings, each source\'s settings that are not secret, its state and posts, who pushed what and the submissions, and the service makes a new key', () => {
  const { file, key } = serviceData();
  scrubServiceData(file, { sources: SOURCES });
  const [mail] = rowsOf(file, "SELECT value FROM setting WHERE name = 'mail'");
  assert.deepEqual(JSON.parse(mail.value), { adapter: 'smtp', smtp: { host: 'smtp.example.com', port: 587, security: 'starttls', username: 'site', password: '', sender: 'site@example.com' } });
  assert.deepEqual(rowsOf(file, 'SELECT name, settings, state FROM source ORDER BY name'), [
    { name: 'register', settings: '{"region":"eu-north"}', state: '{"runs":3}' },
    { name: 'taken-out', settings: '{}', state: '{}' },
  ]);
  assert.equal(rowsOf(file, 'SELECT count(*) AS n FROM source_item')[0].n, 1);
  assert.deepEqual(rowsOf(file, 'SELECT login, name FROM push'), [{ login: 'anna', name: 'Anna Andersson' }]);
  assert.equal(rowsOf(file, 'SELECT count(*) AS n FROM submission')[0].n, 1);
  const store = openStore(file);
  assert.notDeepEqual(Buffer.from(store.key), key, 'a new key');
  store.close();
});

test('a scrub of the service\'s data keeps the last mail that could not be sent', () => {
  const { file } = serviceData();
  scrubServiceData(file, { sources: SOURCES });
  assert.deepEqual(rowsOf(file, "SELECT value FROM setting WHERE name = 'mail-failure'").map(({ value }) => JSON.parse(value)), [{ at: '2026-12-01T00:00:00.000Z', kind: 'auth', reply: '535 Authentication failed' }]);
});

test('the service\'s settings list names every setting the service keeps, every key of each, and every mail adapter\'s', () => {
  assert.deepEqual(Object.keys(SERVICE_SETTINGS).sort(), [FAILURE_SETTING, MAIL_SETTING].sort());
  for (const adapter of ADAPTERS.filter((one) => one !== 'none')) assert.ok(Object.hasOwn(SERVICE_SETTINGS[MAIL_SETTING], adapter), adapter);
  const file = fileIn('service.sqlite');
  const store = openStore(file);
  const checked = checkMailSettings({ adapter: 'smtp', smtp: { host: 'smtp.example.com', port: 587, security: 'starttls', username: 'site', password: 'x', sender: 'site@example.com' } }, { store, forms: {} });
  store.setSetting(MAIL_SETTING, checked.mail);
  store.close();
  assert.deepEqual(scrubServiceData(file, { sources: {} }), { unknown: [] });
});

test('a scrub refuses a setting, or a key of one, its list does not know, changing nothing', () => {
  for (const [name, value, unknown] of [
    ['colour-scheme', { dark: true }, ['setting.colour-scheme']],
    ['mail', { adapter: 'smtp', smtp: { host: 'h', password: 'p', token: 'oauth-token-4711' } }, ['setting.mail.smtp.token']],
    ['mail', { adapter: 'api', api: { key: 'api-key-4711' } }, ['setting.mail.api']],
    ['mail', { adapter: 'smtp', smtp: 'smtp://site:password@smtp.example.com' }, ['setting.mail.smtp']],
  ]) {
    const { file } = serviceData();
    const database = new DatabaseSync(file);
    database.prepare('INSERT INTO setting (name, value) VALUES (?, ?) ON CONFLICT (name) DO UPDATE SET value = excluded.value').run(name, JSON.stringify(value));
    database.close();
    const before = readFileSync(file);
    assert.deepEqual(scrubServiceData(file, { sources: SOURCES }), { unknown }, name);
    assert.ok(readFileSync(file).equals(before), `${name}: nothing changed`);
  }
});

test('a scrub refuses a table of the service\'s its list does not know', () => {
  const { file } = serviceData();
  const database = new DatabaseSync(file);
  database.exec('CREATE TABLE token_cache (value TEXT)');
  database.close();
  assert.deepEqual(scrubServiceData(file, { sources: SOURCES }), { unknown: ['token_cache'] });
});

// A site's folder, with templates of its own and the data source `register` declared, and the parts an
// export took of its databases.
function exported() {
  const site = mkdtempSync(join(folder, 'site-'));
  const description = JSON.parse(readFileSync(new URL('../site-template/files/site-description.json', import.meta.url), 'utf8'));
  description.sources = { register: { label: 'Register', module: 'sources/register.js', types: ['report'], every: 1440, staleAfter: 1440, settings: { apiKey: { label: 'API key', secret: true }, region: { label: 'Region' } } } };
  writeFileSync(join(site, 'site-description.json'), JSON.stringify(description));
  writeFileSync(join(site, 'astro.config.mjs'), '');
  const parts = join(site, 'parts');
  mkdirSync(join(parts, 'forgejo'), { recursive: true });
  mkdirSync(join(parts, 'service'), { recursive: true });
  copyFileSync(forgejoDatabase(), join(parts, 'forgejo/forgejo.db'));
  const { file, key } = serviceData();
  copyFileSync(file, join(parts, 'service/service.sqlite'));
  return { folder: site, parts, key };
}

test('the export\'s scrub takes the secrets out of both databases it took, by the data sources the site\'s folder declares', async () => {
  const { folder: site, parts, key } = exported();
  await steps.scrub({ folder: site, parts });
  for (const part of ['forgejo/forgejo.db', 'service/service.sqlite']) assert.deepEqual(secretsIn(readFileSync(join(parts, part)), { ...SECRETS, ...SERVICE_SECRETS, key }), [], part);
  assert.deepEqual(rowsOf(join(parts, 'service/service.sqlite'), "SELECT settings FROM source WHERE name = 'register'"), [{ settings: '{"region":"eu-north"}' }]);
});

test('the export scrubs a site with no templates of its own, whose folder holds no site description, by the built-in templates\'', async () => {
  const { folder: site, parts, key } = exported();
  for (const own of ['site-description.json', 'astro.config.mjs']) rmSync(join(site, own), { force: true });
  await steps.scrub({ folder: site, parts });
  for (const part of ['forgejo/forgejo.db', 'service/service.sqlite']) assert.deepEqual(secretsIn(readFileSync(join(parts, part)), { ...SECRETS, ...SERVICE_SECRETS, key }), [], part);
});

test('the export refuses a table either list does not know, naming it and what to do', async () => {
  const { folder: site, parts } = exported();
  const database = new DatabaseSync(join(parts, 'forgejo/forgejo.db'));
  database.exec('CREATE TABLE mystery_credential (value TEXT)');
  database.close();
  await assert.rejects(steps.scrub({ folder: site, parts }), (error) => error instanceof ExportRefusal && /^Forgejo's database holds mystery_credential, which the scrub's list does not name/.test(error.message) && /src\/archive\/scrub\.js/.test(error.message) && !error.message.endsWith('.'));
});

test('the export refuses a table of the service\'s its list does not know, telling the developer to classify it on both axes', async () => {
  for (const visitorsLeftOnServer of [false, true]) {
    const { folder: site, parts } = exported();
    const database = new DatabaseSync(join(parts, 'service/service.sqlite'));
    database.exec('CREATE TABLE token_cache (value TEXT)');
    database.close();
    await assert.rejects(steps.scrub({ folder: site, parts, visitorsLeftOnServer }), (error) => error instanceof ExportRefusal
      && /^the service's data holds token_cache, which the service's list does not name/.test(error.message)
      && /what a scrub does with it/.test(error.message) && /whether it holds visitors' data/.test(error.message)
      && /src\/archive\/scrub\.js/.test(error.message) && !error.message.endsWith('.'), String(visitorsLeftOnServer));
  }
});

test('with visitors\' data left on the server, the export\'s scrub also empties each form\'s submissions and the consent records', async () => {
  const { folder: site, parts } = exported();
  const file = join(parts, 'service/service.sqlite');
  const database = new DatabaseSync(file);
  database.prepare("INSERT INTO consent_record (consent_id, chosen, revision, categories, services, how, control, path, language) VALUES ('0c3e1f8a-4711-4b6e-9d2a-7f1e2d3c4b5a', '2026-12-08T10:02:00Z', 'r1', '{}', '{}', 'banner', 'accept', '/', 'en-GB')").run();
  database.close();
  await steps.scrub({ folder: site, parts, visitorsLeftOnServer: true });
  assert.deepEqual(rowsOf(file, 'SELECT count(*) AS n FROM submission'), [{ n: 0 }]);
  assert.deepEqual(rowsOf(file, 'SELECT count(*) AS n FROM consent_record'), [{ n: 0 }]);
  assert.deepEqual(secretsIn(readFileSync(file), { consent: '0c3e1f8a-4711-4b6e-9d2a-7f1e2d3c4b5a' }), []);
  assert.deepEqual(rowsOf(file, 'SELECT * FROM share_link'), []);
  assert.deepEqual(rowsOf(file, 'SELECT login FROM push'), [{ login: 'anna' }]);
});
