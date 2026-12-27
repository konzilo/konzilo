// An archive whose export left visitors' data on the server (ADR 0006): each form's submissions and
// the consent records are not in it at any depth, not in a free page, a log or the statistics
// ANALYZE writes, as the service forgets what it erases (ADR 0044), searched as the test of a
// scrubbed archive searches it; and every other table's rows are, whole or scrubbed.

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, test } from 'node:test';

import { ExportRefusal, steps } from '../src/archive/export.js';
import { readArchive, writeArchive } from '../src/archive/index.js';
import { scrubServiceData } from '../src/archive/scrub.js';
import { openStore } from '../src/service/store.js';
import { secretsInFile } from './lib/secrets.js';
import { STAT4, WITHOUT_STAT4 } from './lib/sqlite.js';

const folder = mkdtempSync(join(tmpdir(), `konzilo-archive-visitors-${process.pid}-`));
after(() => rmSync(folder, { recursive: true, force: true }));
let count = 0;
const fresh = (name) => join(folder, `${(count += 1)}-${name}`);

// What visitors gave, each value as a visitor typed it or as the service stores it.
const VISITORS = {
  name: 'Vera Visitor-4711',
  email: 'vera.visitor-4711@example.com',
  message: 'visitor-message-4711-quayside',
  forgotten: 'forgotten-message-4711-harbour',
  consent: '0c3e1f8a-4711-4b6e-9d2a-7f1e2d3c4b5a',
  consentPath: '/visitor-page-4711-lantern/',
};
const MAIL_PASSWORD = 'smtp-password-4711-breakwater';

// Every row of every table of the SQLite in `file`, by table, each as JSON, sorted.
function rows(file) {
  const database = new DatabaseSync(file, { readOnly: true });
  try {
    const tables = database.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map(({ name }) => name);
    return Object.fromEntries(tables.map((table) => [table, database.prepare(`SELECT * FROM "${table}"`).all().map((row) => JSON.stringify(row, (key, value) => (value instanceof Uint8Array ? Buffer.from(value).toString('hex') : value))).sort()]));
  } finally {
    database.close();
  }
}

// The service's data with what visitors gave, a submission the service forgot among it, beside an
// Admin's settings and the counts that are no visitor's, in a folder of parts as the export takes it.
function parts() {
  const at = fresh('parts');
  mkdirSync(join(at, 'service'), { recursive: true });
  const file = join(at, 'service/service.sqlite');
  const store = openStore(file);
  store.setSetting('mail', { adapter: 'smtp', smtp: { host: 'smtp.example.com', port: 587, security: 'starttls', username: 'site', password: MAIL_PASSWORD, sender: 'site@example.com' } });
  store.close();
  const database = new DatabaseSync(file);
  // As a copy may be: what was deleted left in its pages.
  database.exec('PRAGMA secure_delete = OFF');
  const fields = (message) => JSON.stringify([{ name: 'name', label: 'Name', value: VISITORS.name }, { name: 'email', label: 'E-mail', value: VISITORS.email }, { name: 'message', label: 'Message', value: message }]);
  const submit = database.prepare("INSERT INTO submission (form, sent_at, language, spam, fields, mail, mail_tries, mail_at) VALUES ('contact', ?, 'en', NULL, ?, 'pending', 1, '2026-12-08T10:01:00Z')");
  submit.run('2026-12-08T10:00:00Z', fields(VISITORS.message));
  const forgotten = submit.run('2026-11-01T10:00:00Z', fields(VISITORS.forgotten)).lastInsertRowid;
  database.prepare('DELETE FROM submission WHERE id = ?').run(forgotten);
  database.prepare("INSERT INTO consent_record (consent_id, chosen, revision, categories, services, how, control, path, language) VALUES (?, '2026-12-08T10:02:00Z', 'r1', '{\"statistics\":true}', '{\"matomo\":true}', 'banner', 'accept', ?, 'en-GB')").run(VISITORS.consent, VISITORS.consentPath);
  database.prepare("INSERT INTO consent_revision (revision, categories, language, shown, since) VALUES ('r1', '[\"statistics\"]', 'en-GB', '{}', '2026-12-01T00:00:00Z')").run();
  database.prepare("INSERT INTO consent_unstored (day, count) VALUES ('2026-12-08', 3)").run();
  database.prepare("INSERT INTO form (name, recipients, retention) VALUES ('contact', '[\"office@example.com\"]', 90)").run();
  database.prepare("INSERT INTO violation (page, directive, blocked, count, last_seen) VALUES ('/', 'script-src', 'https://tracker.example.com', 2, '2026-12-08T10:03:00Z')").run();
  database.prepare("INSERT INTO feed (id, address, type, language, every, added_at) VALUES (1, 'https://news.example.com/feed.rss', 'article', 'en', 60, '2026-12-01T00:00:00Z')").run();
  database.prepare("INSERT INTO source (name, settings, state, off) VALUES ('register', '{\"region\":\"eu-north\"}', '{\"runs\":3}', 0)").run();
  database.prepare("INSERT INTO push (sha, login, name, at, source) VALUES ('abc123', 'anna', 'Anna Andersson', '2026-12-01T00:00:00Z', 'feed')").run();
  database.close();
  return { parts: at, file };
}

const MANIFEST = { site: 'acme', made: new Date('2026-12-08T09:38:05Z'), core: '0.32.0', forgejo: '17.0.2', hosts: ['acme.example.com'], instruction: '# Acme\n' };

// The archive of the service's data in `at`, as the export writes it, with the choice taken.
async function archived(at, kind) {
  const file = fresh('acme.konzilo');
  await writeArchive(file, { ...MANIFEST, kind, holds: ['site'], visitorsLeftOnServer: true, parts: [{ path: 'service/service.sqlite', file: join(at, 'service/service.sqlite') }] });
  return file;
}

test('an archive whose export left visitors\' data on the server holds none of it at any depth, and says so', async () => {
  const { parts: at, file } = parts();
  assert.deepEqual(Object.keys(VISITORS).filter((name) => secretsInFile(file, { [name]: VISITORS[name] }).length === 0), [], 'each is there to begin with, the forgotten one in a free page');
  await steps.visitors({ parts: at });
  const archive = await archived(at, 'whole');
  assert.deepEqual(secretsInFile(archive, VISITORS), []);
  assert.equal((await readArchive(archive, { into: fresh('read'), core: '0.32.0', forgejo: '17.0.2' })).visitorsLeftOnServer, true);
});

test('leaving visitors\' data out empties each form\'s submissions and the consent records, and keeps every other table\'s rows as they were, the mail password among them in a whole archive', async () => {
  const { parts: at, file } = parts();
  const before = rows(file);
  await steps.visitors({ parts: at });
  const now = rows(file);
  assert.deepEqual(now.submission, []);
  assert.deepEqual(now.consent_record, []);
  for (const table of Object.keys(before).filter((name) => !['submission', 'consent_record'].includes(name))) assert.deepEqual(now[table], before[table], table);
  assert.equal(now.form.length, 1, 'the recipients and the retention');
  assert.equal(now.consent_unstored.length, 1, 'the days\' counts of records not stored');
  const store = openStore(file);
  try {
    assert.deepEqual(store.setting('mail').smtp.password, MAIL_PASSWORD, 'in a whole archive, the mail password');
  } finally {
    store.close();
  }
});

test('a scrubbed archive whose export left visitors\' data on the server holds neither a secret nor what visitors gave', async () => {
  const { parts: at, file } = parts();
  assert.deepEqual(scrubServiceData(file, { sources: {}, visitorsLeftOnServer: true }), { unknown: [] });
  const archive = await archived(at, 'scrubbed');
  assert.deepEqual(secretsInFile(archive, { ...VISITORS, MAIL_PASSWORD }), []);
  assert.equal(rows(join(at, 'service/service.sqlite')).push.length, 1, 'who pushed what kept');
});

test('the export refuses a table of the service\'s it does not know, which may hold what visitors gave', async () => {
  const { parts: at, file } = parts();
  const database = new DatabaseSync(file);
  database.exec('CREATE TABLE visitor_notes (value TEXT)');
  database.close();
  await assert.rejects(steps.visitors({ parts: at }), (error) => error instanceof ExportRefusal
    && /^the service's data holds visitor_notes, which the service's list does not name, and which may hold visitors' data/.test(error.message)
    && /whether it holds visitors' data/.test(error.message) && /src\/archive\/scrub\.js/.test(error.message) && !error.message.endsWith('.'));
});

// The statistics ANALYZE writes, by name, in the SQLite in `file`.
function statisticsOf(file) {
  const database = new DatabaseSync(file, { readOnly: true });
  try {
    return database.prepare("SELECT name FROM sqlite_master WHERE name LIKE 'sqlite\\_stat%' ESCAPE '\\'").all().map(({ name }) => name);
  } finally {
    database.close();
  }
}

test('leaving visitors\' data out leaves out the statistics ANALYZE writes', async () => {
  const { parts: at, file } = parts();
  const database = new DatabaseSync(file);
  database.exec('ANALYZE');
  database.close();
  assert.ok(statisticsOf(file).includes('sqlite_stat1'), 'the statistics are there to begin with');
  await steps.visitors({ parts: at });
  assert.deepEqual(statisticsOf(file), []);
  assert.deepEqual(secretsInFile(file, VISITORS), []);
});

test('leaving visitors\' data out leaves out sqlite_stat4, whose samples hold consent IDs', { skip: STAT4 ? false : WITHOUT_STAT4 }, async () => {
  const { parts: at, file } = parts();
  const database = new DatabaseSync(file);
  database.exec('ANALYZE');
  assert.ok(database.prepare('SELECT sample FROM sqlite_stat4').all().some(({ sample }) => Buffer.from(sample).includes(VISITORS.consent)), 'a consent ID among the samples');
  database.close();
  await steps.visitors({ parts: at });
  assert.deepEqual(statisticsOf(file), []);
  assert.deepEqual(secretsInFile(file, VISITORS), []);
});
