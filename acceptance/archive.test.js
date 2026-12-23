// The archive's round trip (ADR 0006), against real Compose projects: a site holding every kind of
// data, a published post, a draft, a scheduled post, a deleted post, a purge's record, a
// submission, a consent record, mail settings with a password, an incoming feed's post, a data
// source with a secret setting and the post it wrote, an open share link, redirects, an image and a
// document, is exported whole by `konzilo export`, locked to a key pair, while a save that comes as
// the web server holds the saves waits and goes through, after the export is refused while a purge
// waits and with changes Git tracks; the release alone, exported, serves its pages from a plain
// static web server and is refused by an import; the archive is refused by an import without its
// secret key, into another site's folder and into a project that holds data, which it leaves as it
// was, and imported, with its secret key and `--replace`, into a second project under another name
// and other ports, cloned from the archive's own site repository. Exporting that one again,
// unlocked, gives the same refs and objects, LFS objects and rows, but for what a start writes; and
// there a person signs in with the same password and second factor, a save goes through the hooks
// Forgejo wrote itself, its webhook asking for the build that publishes it and its feed naming who
// saved it, a form is taken, the History names who saved each revision, the consent record is found
// by its ID, the scheduled post is still scheduled, and the data source's next run changes its post
// rather than writing another. The first project is then exported scrubbed, and no value that logs
// in, resets a login or opens something is left at any depth, as typed or as each place stored it,
// each planted first where Forgejo or the service would not keep it by itself, a session, an OAuth
// authorization code, a recovery code, and a personal share link with its one-time code, while the
// list of Forgejo's tables the scrub knows is the pinned Forgejo's own; imported into a third
// project, a local copy, every person signs in with the local copy's known password and the code
// the `code` command gives, a colleague the copy's settings do not list among them, and a person
// given a first password by `konzilo first-password` chooses their own, sets up a second factor,
// publishes and sends a form (ADR 0006's exit test). Exported once more, leaving visitors' data on
// the server, whole and scrubbed, it holds nothing a visitor gave at any depth and the rest of the
// service's data as it was, and imported in place of the second project's data, that one starts
// with no submission or consent record, not even in the consent records' day view, reads back each
// form's recipients and retention, the data source, the policy's counts, who pushed each save and
// the consent revisions, and takes a consent and a form. One project's start serves every export
// (ADR 0014).

import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { appendFileSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { dockerOf } from '../src/archive/compose-project.js';
import { FORGEJO_SCRUB } from '../src/archive/scrub.js';
import { exportSite } from '../src/archive/export.js';
import { readArchive } from '../src/archive/index.js';
import { makeKeyPair } from '../src/archive/lock.js';
import { totp } from '../src/totp.js';
import { sourcePost } from '../tests/lib/intake.js';
import { secretsInFile } from '../tests/lib/secrets.js';
import { reported } from './lib/editor.js';
import { mailsTo } from './lib/mailbox.js';
import { makeSite, newSiteIn, openEditor, seeded, signIn, signInOf, siteIn, usedCode } from './lib/site.js';

const core = fileURLToPath(new URL('../', import.meta.url));
const version = (key) => execFileSync(join(core, 'scripts/versions'), [key], { encoding: 'utf8' }).trim();
const CORE_VERSION = JSON.parse(readFileSync(join(core, 'package.json'), 'utf8')).version;
const KEY = 'register-key-4711';
const MAIL_PASSWORD = 'smtp-password-4711';
// What the scrubbed archive must not hold, planted as typed before it is made.
const ANNA_PASSWORD = 'annas-own-password-4711-harbour';
const INSTANCE_PASSWORD = 'instance-password-4711-lantern';
const HOOK_SECRET = 'webhook-secret-4711-breakwater';
const ANNA_OWN = 'Annas-chosen-password-4711';
const INES_PASSWORD = 'ines-own-password-4711-capstan';
// What Forgejo keeps only a while, or not as typed, planted in its database while it is stopped.
const SESSION_KEY = 'session-key-4711-quayside';
const SESSION_DATA = 'session-data-4711-quayside';
const OAUTH_CODE = 'oauth-code-4711-gangway-xyz';
const RECOVERY_CODE = 'recovery-code-4711-bollard';
const FEED = 'http://feed-stand-in:8080/news.rss';
const PDF = Buffer.from('%PDF-1.7\n% the annual report\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n');

// A data source of the site's own, which needs its key, and writes one post, saying how many
// times it was read, so that each run changes it. It knows the key by its SHA-256 alone, so that
// the site repository does not hold it.
const REGISTER = `import { createHash } from 'node:crypto';

export async function read({ settings, state }) {
  if (createHash('sha256').update(settings.apiKey ?? '').digest('hex') !== ${JSON.stringify(createHash('sha256').update(KEY).digest('hex'))}) throw new Error('the register refused the key');
  const runs = (state?.runs ?? 0) + 1;
  return { posts: [{ key: 'annual-1', type: 'report', title: 'Annual figures', date: '2026-11-03T07:00:00Z', body: \`Read \${runs} times.\` }], state: { runs } };
}
`;
const rss = (...items) => `<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0"><channel><title>News</title><link>https://news.example.com/</link>${items.map(({ id, title, date }) => `<item><title>${title}</title><guid isPermaLink="false">${id}</guid><link>https://news.example.com/${id}</link><pubDate>${date.toUTCString()}</pubDate><description><![CDATA[<p>The text of ${title}.</p>]]></description></item>`).join('')}</channel></rss>\n`;
const OLD_ITEM = { id: 'release-a', title: 'Release A', date: new Date('2026-11-01T08:00:00Z') };

const wait = (ms) => new Promise((go) => setTimeout(go, ms));
async function until(what, check, within = 180_000) {
  const deadline = Date.now() + within;
  for (;;) {
    const found = await check();
    if (found) return found;
    if (Date.now() > deadline) throw new Error(`waited in vain for ${what}`);
    await wait(1000);
  }
}
const get = async (url, init) => {
  try {
    return await fetch(url, init);
  } catch (error) {
    if (!['ECONNRESET', 'UND_ERR_SOCKET'].includes(error.cause?.code)) throw error;
    return fetch(url, init);
  }
};
const base64 = (contents) => Buffer.from(contents).toString('base64');
// The ID of a category the seed made, which every article names.
let category;
const article = (slug, fields = {}, body = 'Plain words.') => sourcePost({ title: slug, slug, status: 'published', date: '2026-01-01T10:00:00Z', headline: slug, category: [category], ...fields }, body);

// What a site gives, with its instance's token and its people's credentials.
function reach(site) {
  const reached = {
    token: null,
    sessions: {},
    credentialOf: (login) => `token ${JSON.parse(reached.sessions[login]).token}`,
    async api(path, init = {}, expect = [200, 201, 204]) {
      const answer = await get(`${site.origin.git}/api/v1${path}`, { ...init, headers: { authorization: `token ${reached.token}`, ...(init.body ? { 'content-type': 'application/json' } : {}), ...init.headers } });
      const text = await answer.text();
      assert.ok(expect.includes(answer.status), `${path}: ${answer.status} ${text}`);
      return text ? JSON.parse(text) : null;
    },
    // One commit of `files` as `login`, each { operation, path, content?, sha? }.
    change: (login, message, files) => reached.api(`/repos/${site.name}/source/contents?sudo=${login}`, { method: 'POST', body: JSON.stringify({ branch: 'main', message, files }) }),
    fileOf: async (path) => {
      const answer = await get(`${site.origin.git}/api/v1/repos/${site.name}/source/contents/${path}`, { headers: { authorization: `token ${reached.token}` } });
      if (answer.status === 404) return null;
      const { content, sha } = await answer.json();
      return { text: Buffer.from(content, 'base64').toString(), sha };
    },
    async filesIn(folder) {
      const answer = await get(`${site.origin.git}/api/v1/repos/${site.name}/source/contents/${folder}`, { headers: { authorization: `token ${reached.token}` } });
      return answer.status === 200 ? (await answer.json()).map(({ path }) => path) : [];
    },
    async service(path, { credential = `token ${reached.token}`, method = 'GET', body } = {}) {
      const answer = await get(`${site.origin.admin}${path}`, { method, headers: { authorization: credential, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
      const text = await answer.text();
      let json = null;
      try {
        json = JSON.parse(text);
      } catch {
        // Not JSON.
      }
      return { status: answer.status, body: json ?? text };
    },
    head: async () => (await reached.api(`/repos/${site.name}/source/branches/main`)).commit.id,
    record: () => JSON.parse(site.compose('exec', '-T', 'builder', 'cat', '/control/published.json')),
    // The build of the source as it is now, done.
    async built() {
      const head = await reached.head();
      const record = await until(`a build of ${head.slice(0, 12)}`, () => {
        try {
          const found = reached.record();
          return found.source === head && site.compose('exec', '-T', 'builder', 'sh', '-c', 'test ! -e /control/building && echo idle').trim() === 'idle' && found;
        } catch {
          return false;
        }
      }, 600_000);
      const refused = Object.entries(record.posts ?? {}).filter(([, post]) => post.refusals?.length > 0).map(([file, post]) => `${file}: ${JSON.stringify(post.refusals)}`);
      assert.deepEqual([...refused, ...(record.refusals ?? []).map((one) => JSON.stringify(one))], [], 'nothing refused');
      assert.equal(record.outcome, 'live', JSON.stringify({ reason: record.reason, stopped: record.stopped }));
      return record;
    },
    async onTheSite(address) {
      const answer = await get(`${site.origin.site}${address}`);
      return answer.status === 200 ? answer.text() : null;
    },
    async signIn(login, person = seeded(site, login)) {
      const session = await openEditor('chromium', site);
      try {
        await signIn(session, site, person);
        await session.page.getByText('Articles').first().waitFor({ timeout: 60_000 });
        reached.sessions[login] = await signInOf(session.page);
        assert.deepEqual(reported(session.seen), { outside: [], refused: [], errors: [] });
      } finally {
        await session.browser.close();
      }
    },
    // A form sent as a page of the site sends it, by `name` and `email`: { status, outcome }.
    async sendForm(message, { name = 'Ada Lovelace', email = 'ada@example.com' } = {}) {
      const fromThePage = { 'Sec-Fetch-Site': 'same-origin', Origin: site.origin.site, Accept: 'application/json' };
      const { token } = await (await get(`${site.origin.site}/_konzilo/forms/contact/token`, { headers: fromThePage })).json();
      await wait(3500);
      const sent = await get(`${site.origin.site}/_konzilo/forms/contact`, {
        method: 'POST',
        headers: { ...fromThePage, 'Content-Type': 'application/json' },
        body: JSON.stringify({ _page: '/pages/contact/', _website: '', _token: token, name, email, message, privacy: true }),
      });
      return { status: sent.status, ...(await sent.json()) };
    },
    // A visitor's consent, by its ID, chosen on the page at `path`, kept as the banner keeps it.
    async keepConsent(id, path = '/') {
      const consent = JSON.parse(site.compose('exec', '-T', 'visitors', 'node', '-e', "process.stdout.write(require('node:fs').readFileSync('/public/current/consent.json'))"));
      const services = [...new Set(Object.values(consent.categories).flat())];
      const kept = await get(`${site.origin.site}/_konzilo/consent`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: site.origin.site, 'Sec-Fetch-Site': 'same-origin' },
        body: JSON.stringify({ id, chosen: new Date().toISOString(), revision: consent.revision, categories: Object.fromEntries(Object.keys(consent.categories).map((name) => [name, true])), services: Object.fromEntries(services.map((name) => [name, true])), how: 'banner', control: 'accept', path, language: 'en-GB' }),
      });
      assert.ok([200, 204].includes(kept.status), `${kept.status} ${await kept.text()}`);
    },
    async submissions() {
      const { body } = await reached.service('/_konzilo/submissions/contact');
      return body.submissions.map(({ fields }) => fields.find(({ name }) => name === 'message').value);
    },
  };
  return reached;
}

// `konzilo` in the site's folder, as whoever runs the site runs it: { status, stdout, stderr }.
const konzilo = (site, ...args) => spawnSync(process.execPath, [join(core, 'bin/konzilo.js'), ...args], { cwd: site.directory, env: site.env, encoding: 'utf8', maxBuffer: 1 << 26 });

// The archive in `file`, read into a folder of its own, unlocked by `unlock` where it is locked:
// { manifest, folder }.
async function opened(file, into, unlock) {
  const manifest = await readArchive(file, { into, core: CORE_VERSION, forgejo: version('FORGEJO'), unlock });
  return { manifest, folder: into };
}

// What a bundle holds: its refs, and every object they reach.
function bundled(file, work) {
  const repository = mkdtempSync(join(work, 'bundle-'));
  execFileSync('git', ['init', '-q', '--bare', repository]);
  execFileSync('git', ['fetch', '-q', file, 'refs/*:refs/*'], { cwd: repository });
  const refs = execFileSync('git', ['for-each-ref', '--format=%(refname) %(objectname)'], { cwd: repository, encoding: 'utf8' }).trim();
  const objects = execFileSync('git', ['cat-file', '--batch-all-objects', '--batch-check=%(objectname)'], { cwd: repository, encoding: 'utf8' }).trim().split('\n').sort();
  return { refs, objects };
}

// Every row of every table of the SQLite in `file`, but `left`'s, by table, each as JSON, sorted.
function rows(file, left = {}) {
  const database = new DatabaseSync(file, { readOnly: true });
  try {
    const tables = database.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map(({ name }) => name);
    const held = {};
    for (const table of tables) {
      if (left[table] === true) continue;
      const columns = new Set(left[table] ?? []);
      const statement = database.prepare(`SELECT * FROM "${table}"`);
      // Forgejo's IDs and moments are larger than a number holds.
      statement.setReadBigInts(true);
      const shown = (value) => (value instanceof Uint8Array ? Buffer.from(value).toString('hex') : typeof value === 'bigint' ? String(value) : value);
      held[table] = statement.all().map((row) => JSON.stringify(Object.fromEntries(Object.entries(row).filter(([name]) => !columns.has(name)).map(([name, value]) => [name, shown(value)])))).sort();
    }
    return held;
  } finally {
    database.close();
  }
}

// The rows only one of `before` and `after` holds, by table, as rows() gives them: none where
// they hold the same.
function differences(before, after) {
  const found = {};
  for (const table of new Set([...Object.keys(before), ...Object.keys(after)])) {
    const [was, is] = [new Set(before[table] ?? []), new Set(after[table] ?? [])];
    const gone = [...was].filter((row) => !is.has(row));
    const come = [...is].filter((row) => !was.has(row));
    if (gone.length > 0 || come.length > 0) found[table] = { gone, come };
  }
  return found;
}

// A plain static web server of the folder `root`, on a port free just now: { origin, close() }.
function staticServer(root) {
  const types = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.webp': 'image/webp' };
  const server = createServer((incoming, outgoing) => {
    let path = decodeURIComponent(new URL(incoming.url, 'http://static').pathname);
    if (path.endsWith('/')) path += 'index.html';
    const file = join(root, path);
    if (!file.startsWith(root) || !existsSync(file)) {
      outgoing.writeHead(404);
      return outgoing.end();
    }
    outgoing.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream' });
    return outgoing.end(readFileSync(file));
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ origin: `http://127.0.0.1:${server.address().port}`, close: () => server.close() })));
}

// Each file of the volume `volume` of `site`'s project, by its path, as a throwaway container of
// the core's image reads it, its text trimmed.
function volumeFiles(site, volume) {
  const listed = execFileSync('docker', ['run', '--rm', '--network', 'none', '--volume', `${site.project}_${volume}:/v:ro`, `konzilo-builder:${site.name}`, 'sh', '-c', 'cd /v && find . -type f | while read -r f; do printf "%s\\0" "$f"; cat "$f"; printf "\\0"; done'], { encoding: 'utf8' }).split('\0');
  const files = {};
  for (let at = 0; at + 1 < listed.length; at += 2) files[listed[at].replace(/^\.\//, '')] = listed[at + 1].trim();
  return files;
}

// The values `columns`, by table, of the SQLite file `file`, each a text or bytes of at least 12,
// as the database holds them.
function storedIn(file, columns) {
  const database = new DatabaseSync(file, { readOnly: true });
  try {
    const found = {};
    const tables = new Set(database.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map(({ name }) => name));
    for (const [table, names] of Object.entries(columns)) {
      if (!tables.has(table)) continue;
      for (const [index, row] of database.prepare(`SELECT ${names.map((name) => `"${name}"`).join(', ')} FROM "${table}"`).all().entries()) {
        for (const name of names) {
          const value = row[name];
          const bytes = value instanceof Uint8Array ? Buffer.from(value) : typeof value === 'string' ? Buffer.from(value) : null;
          if (bytes && bytes.length >= 12) found[`${table}.${name}#${index}`] = bytes;
        }
      }
    }
    return found;
  } finally {
    database.close();
  }
}

// Every row of each of `tables` of the service's data in `site`'s running project, by table, as
// rows() gives them, read by `editors` itself, which keeps the data open.
const SERVICE_TABLES_READ = `
import { DatabaseSync } from 'node:sqlite';
const database = new DatabaseSync('/service-data/service.sqlite', { readOnly: true });
const shown = (value) => (value instanceof Uint8Array ? Buffer.from(value).toString('hex') : typeof value === 'bigint' ? String(value) : value);
const held = {};
for (const table of process.argv.slice(1)) {
  const statement = database.prepare(\`SELECT * FROM "\${table}"\`);
  statement.setReadBigInts(true);
  held[table] = statement.all().map((row) => JSON.stringify(Object.fromEntries(Object.entries(row).map(([name, value]) => [name, shown(value)])))).sort();
}
database.close();
process.stdout.write(JSON.stringify(held));
`;
const serviceTables = (site, tables) => JSON.parse(site.compose('exec', '-T', 'editors', 'node', '--input-type=module', '-e', SERVICE_TABLES_READ, ...tables));

// Where each secret lies, in Forgejo's database and the service's, as each stores it.
const FORGEJO_SECRETS = {
  user: ['passwd', 'salt', 'rands'],
  two_factor: ['secret', 'scratch_salt', 'scratch_hash'],
  webauthn_credential: ['credential_id', 'public_key'],
  access_token: ['token_hash', 'token_salt'],
  forgejo_auth_token: ['lookup_key', 'hashed_validator'],
  oauth2_application: ['client_secret'],
  oauth2_grant: ['nonce'],
  oauth2_authorization_code: ['code', 'code_challenge'],
  session: ['key', 'data'],
  webhook: ['secret', 'header_authorization_encrypted'],
};
const SERVICE_SECRETS = { secret: ['value'], share_link: ['secret_hash'], share_code: ['code_hash'], share_opening: ['cookie_hash'] };

// Plants, in Forgejo's database at /var/lib/gitea, what Forgejo would not keep there by itself: a
// session, which it keeps in memory, an OAuth authorization code, which it deletes once used, and
// a person's recovery code as typed, where it keeps a hash of it. Each row is filled from its
// table's own columns, so that a column the pinned Forgejo adds takes a value of its type.
const PLANT = `
import { DatabaseSync } from 'node:sqlite';
const [sessionKey, sessionData, code, recovery, person] = process.argv.slice(1);
const database = new DatabaseSync('/var/lib/gitea/data/gitea.db');
const fill = (table, values) => {
  const columns = database.prepare(\`PRAGMA table_info("\${table}")\`).all().filter(({ name, pk }) => !(pk === 1 && name === 'id'));
  const value = ({ name, type }) => (Object.hasOwn(values, name) ? values[name] : /INT/i.test(type) ? 0 : '');
  database.prepare(\`INSERT INTO "\${table}" (\${columns.map(({ name }) => \`"\${name}"\`).join(', ')}) VALUES (\${columns.map(() => '?').join(', ')})\`).run(...columns.map(value));
};
fill('session', { key: sessionKey, data: Buffer.from(sessionData), expiry: 4102444800 });
fill('oauth2_authorization_code', { code, valid_until: 4102444800 });
const { changes } = database.prepare('UPDATE two_factor SET scratch_hash = ? WHERE uid = (SELECT id FROM user WHERE lower_name = ?)').run(recovery, person);
if (changes !== 1) throw new Error(\`no second factor of \${person}\`);
database.close();
`;

describe('the archive', () => {
  let first;
  let second;
  let other;
  let a;
  let b;
  const work = realpathSync(mkdtempSync(join(tmpdir(), 'konzilo-archive-')));
  // What the first site holds, as the tests find it again.
  const held = {};
  let whole;
  // The key pair the whole archive is locked to, its secret half in a file as age-keygen writes it.
  let keys;
  const identity = join(work, 'identity.txt');
  let saveWhileHeld;
  let third;
  let c;
  // The scrubbed archive's file.
  let scrubbed;

  before(async () => {
    first = await makeSite({ name: `accept-archive-${process.pid}`, people: 'anna:admin,ebba:editor' });
    a = reach(first);
    const described = join(first.directory, 'site-description.json');
    const description = JSON.parse(readFileSync(described, 'utf8'));
    description.sources = { register: { label: 'Register', module: 'sources/register.js', types: ['report'], every: 1440, staleAfter: 1440, settings: { apiKey: { label: 'API key', secret: true } } } };
    writeFileSync(described, `${JSON.stringify(description, null, 2)}\n`);
    mkdirSync(join(first.directory, 'sources'));
    writeFileSync(join(first.directory, 'sources/register.js'), REGISTER);
    // The feed's stand-in, of this machine alone, which the site repository does not hold.
    const standIn = join(first.directory, 'feed-stand-in');
    mkdirSync(join(standIn, 'feeds'), { recursive: true });
    copyFileSync(join(core, 'acceptance/lib/feed-stand-in.mjs'), join(standIn, 'serve.mjs'));
    writeFileSync(join(standIn, 'asked.log'), '');
    writeFileSync(join(standIn, 'feeds/news.rss'), rss(OLD_ITEM));
    writeFileSync(join(first.directory, 'compose.override.yaml'), [
      'services:',
      '  feed-stand-in:',
      `    image: node:${version('NODE_RELEASE')}-bookworm-slim@sha256:${version('NODE_DIGEST')}`,
      '    command: ["node", "/stand-in/serve.mjs"]',
      '    volumes:',
      '      - ./feed-stand-in:/stand-in',
      '  editors:',
      '    environment:',
      '      KONZILO_FEED_PRIVATE_HOSTS: feed-stand-in',
      '',
    ].join('\n'));
    appendFileSync(join(first.directory, '.git/info/exclude'), 'compose.override.yaml\nfeed-stand-in/\n');
    execFileSync('git', ['add', '--all'], { cwd: first.directory });
    execFileSync('git', ['-c', 'user.name=Developer', '-c', 'user.email=developer@example.com', 'commit', '-q', '-m', 'A data source and reports with documents'], { cwd: first.directory });
    first.up('--build');
    a.token = first.state('instance-token');
    await a.signIn('anna');
    await a.signIn('ebba');
    category = (await a.filesIn('categories'))[0].split('/').pop().replace(/\.json$/, '');

    // Posts, saved by people: a published one, a draft, one scheduled, one deleted, and one deleted
    // and purged; a document and a report that names it, an image, and redirects.
    held.published = 'articles/a0c000000001.md';
    held.draft = 'articles/a0c000000002.md';
    held.scheduled = 'articles/a0c000000003.md';
    held.deleted = 'articles/a0c000000004.md';
    held.purged = 'articles/a0c000000005.md';
    await a.change('anna', 'Write the harbour', [
      { operation: 'create', path: held.published, content: base64(article('the-harbour')) },
      { operation: 'create', path: held.deleted, content: base64(article('deleted-later')) },
      { operation: 'create', path: held.purged, content: base64(article('purged-later', {}, 'A secret that goes.')) },
      { operation: 'create', path: 'documents/annual-report-0123456789.pdf', content: base64(PDF) },
      { operation: 'create', path: 'document-library/d0c000000001.json', content: base64(JSON.stringify({ title: 'Annual report', slug: 'annual-report', file: '/documents/annual-report-0123456789.pdf', pages: 1 })) },
      { operation: 'create', path: 'reports/b0c000000001.md', content: base64('---\ntitle: The annual report\nslug: the-annual-report\nstatus: published\ndate: 2026-11-01T08:00:00Z\ndocuments: ["d0c000000001"]\n---\n\nRead it.\n') },
      { operation: 'create', path: 'media/harbour-at-dusk.svg', content: base64('<svg xmlns="http://www.w3.org/2000/svg" width="40" height="30"><rect width="40" height="30" fill="#246"/></svg>') },
      { operation: 'create', path: 'image-library/1ac000000001.json', content: base64(JSON.stringify({ src: '/media/harbour-at-dusk.svg', alt: 'The harbour at dusk' })) },
    ]);
    await a.change('ebba', 'Change the harbour', [{ operation: 'update', path: held.published, sha: (await a.fileOf(held.published)).sha, content: base64(article('the-harbour', {}, 'Plain words, changed.')) }]);
    await a.change('ebba', 'Draft and schedule', [
      { operation: 'create', path: held.draft, content: base64(sourcePost({ title: 'A draft', slug: 'a-draft', status: 'draft', headline: 'A draft', category: [category] }, 'Not yet.')) },
      { operation: 'create', path: held.scheduled, content: base64(article('comes-out-later', { status: 'scheduled', date: '2036-01-01T10:00:00Z' })) },
    ]);
    const redirects = JSON.parse((await a.fileOf('redirects.json')).text);
    redirects.rules.push({ from: '/old-harbour/', to: '/the-harbour/', status: 301 });
    await a.change('anna', 'Redirect the old harbour', [{ operation: 'update', path: 'redirects.json', sha: (await a.fileOf('redirects.json')).sha, content: base64(`${JSON.stringify(redirects, null, 2)}\n`) }]);
    await a.built();
    await a.change('anna', 'Delete two', [
      { operation: 'delete', path: held.deleted, sha: (await a.fileOf(held.deleted)).sha },
      { operation: 'delete', path: held.purged, sha: (await a.fileOf(held.purged)).sha },
    ]);
    await a.built();
    const anna = a.credentialOf('anna');
    const asked = await a.service('/_konzilo/purge', { credential: anna, method: 'POST', body: { path: held.purged, course: 'anyway' } });
    assert.equal(asked.status, 202, JSON.stringify(asked.body));
    const purge = asked.body.purge.id;
    const done = await until('the purge', async () => {
      const { body } = await a.service('/_konzilo/purge', { credential: anna });
      return body.purge?.id === purge && ['done', 'failed'].includes(body.purge.state) && body.purge;
    }, 600_000);
    assert.equal(done.state, 'done', JSON.stringify(done));
    await a.built();

    // The service's data: a submission, a consent record, mail settings with a password, a feed's
    // post, a data source's post with its secret setting, and an open share link.
    assert.equal((await a.sendForm('Before the move')).outcome, 'sent');
    held.consent = randomUUID();
    await a.keepConsent(held.consent);
    const mail = { adapter: 'smtp', smtp: { host: 'smtp.invalid', port: 587, security: 'starttls', username: 'site', password: MAIL_PASSWORD, sender: 'site@example.com' }, forms: {} };
    assert.equal((await a.service('/_konzilo/mail', { method: 'PUT', body: mail })).status, 200);

    const feed = await a.service('/_konzilo/feeds', { credential: anna, method: 'POST', body: { address: FEED, type: 'article', every: 1 } });
    assert.equal(feed.status, 201, JSON.stringify(feed.body));
    await until('the feed read', async () => (await a.service('/_konzilo/feeds', { credential: anna })).body.feeds.every(({ readAt }) => readAt !== null));
    writeFileSync(join(standIn, 'feeds/news.rss'), rss({ id: 'release-b', title: 'Harbour opens', date: new Date() }, OLD_ITEM));
    held.feedPost = await until('the feed\'s post', async () => {
      for (const path of await a.filesIn('articles')) if ((await a.fileOf(path))?.text.includes('"item":"release-b"')) return path;
      return null;
    });
    const { id: feedId } = (await a.service('/_konzilo/feeds', { credential: anna })).body.feeds[0];
    assert.equal((await a.service(`/_konzilo/feeds/${feedId}`, { credential: anna, method: 'PUT', body: { address: FEED, type: 'article', every: 1440 } })).status, 200);

    assert.equal((await a.service('/_konzilo/sources/register', { credential: anna, method: 'PUT', body: { settings: { apiKey: KEY } } })).status, 200);
    const ran = await a.service('/_konzilo/sources/register/run', { credential: anna, method: 'POST' });
    assert.equal(ran.body.ran, 'succeeded', JSON.stringify(ran.body));
    held.sourcePost = await until('the source\'s post', async () => {
      for (const path of await a.filesIn('reports')) if ((await a.fileOf(path))?.text.includes('"name":"register","item":"annual-1"')) return path;
      return null;
    });
    const shared = await a.service('/_konzilo/shares', { credential: a.credentialOf('ebba'), method: 'POST', body: { path: held.draft } });
    assert.equal(shared.status, 201, JSON.stringify(shared.body));
    await a.built();
    await until('the harbour on the site', () => a.onTheSite('/the-harbour/'));
  }, { timeout: 2_400_000 });

  after(async () => {
    third?.remove();
    second?.remove();
    other?.remove();
    first?.remove();
    rmSync(work, { recursive: true, force: true });
  });

  test('refuses an export while a purge waits, and with changes Git tracks, naming them', () => {
    appendFileSync(join(first.directory, '.env'), 'KONZILO_PEOPLE=anna:admin,ebba:editor,ines:reviewer\n');
    let refused = konzilo(first, 'export', '--whole', '--unlocked', work);
    assert.equal(refused.status, 1, refused.stderr);
    assert.match(refused.stderr, /changes Git tracks and no commit holds, which an archive would leave out: \.env\./);
    execFileSync('git', ['checkout', '.env'], { cwd: first.directory });

    // The purge's program stopped, so that the purge asked for waits.
    first.compose('stop', 'purge');
    try {
      first.compose('run', '--rm', '--no-deps', '-T', '--entrypoint', 'sh', 'purge', '-c', `echo '{"id":"waiting-1","path":"articles/a0c000000002.md","course":"anyway"}' > /purge-control/purge-request.json`);
      refused = konzilo(first, 'export', '--whole', '--unlocked', work);
      assert.equal(refused.status, 1, refused.stderr);
      assert.match(refused.stderr, /the purge of articles\/a0c000000002\.md waits to run/);
      assert.equal(first.compose('exec', '-T', 'builder', 'sh', '-c', 'test -e /control/purging && echo held || echo free').trim(), 'free', 'the builds go on');
    } finally {
      first.compose('run', '--rm', '--no-deps', '-T', '--entrypoint', 'rm', 'purge', '-f', '/purge-control/purge-request.json');
      first.compose('start', 'purge');
    }
    assert.deepEqual(readdirSync(work), [], 'no archive written');
  });

  test('exports the site whole while a save waits, held at the web server, and goes through', async () => {
    const path = 'articles/a0c000000006.md';
    let heldFor = null;
    keys = await makeKeyPair();
    writeFileSync(identity, `# public key: ${keys.publicKey}\n${keys.secretKey}\n`, { mode: 0o600 });
    const { file, manifest } = await exportSite({
      folder: first.directory,
      file: work,
      holds: ['site', 'release'],
      kind: 'whole',
      lock: { recipients: [keys.publicKey] },
      docker: dockerOf({ folder: first.directory, env: first.env }),
      async onHeld() {
        const started = Date.now();
        saveWhileHeld = a.change('anna', 'A save while the saves are held', [{ operation: 'create', path, content: base64(article('saved-while-held')) }]).then(() => Date.now() - started);
        await wait(3000);
        heldFor = 3000;
      },
    });
    assert.ok(heldFor);
    const took = await saveWhileHeld;
    assert.ok(took >= 2500, `the save waited, ${took} ms`);
    assert.ok(await a.fileOf(path), 'and went through');
    assert.equal(manifest.kind, 'whole');
    assert.deepEqual(manifest.holds, ['site', 'release']);
    assert.match(file, new RegExp(`/${first.name}-\\d{8}T\\d{6}Z\\.konzilo\\.age$`));
    assert.equal(readFileSync(file).subarray(0, 22).toString('latin1'), 'age-encryption.org/v1\n', 'locked in the age format');
    whole = await opened(file, join(work, 'whole'), { identities: [keys.secretKey] });
    const paths = manifest.parts.map((part) => part.path);
    for (const expected of ['README.md', 'site.bundle', 'forgejo/forgejo.db', `forgejo/repositories/${first.name}/source.bundle`, `forgejo/repositories/${first.name}/content.bundle`, 'forgejo/keys/app.ini', 'forgejo/keys/jwt/private.pem', 'state/instance-totp', 'state/instance-token', 'service/service.sqlite', 'release/web-rules.caddy', 'release/pages/the-harbour/index.html']) {
      assert.ok(paths.includes(expected), expected);
    }
    assert.ok(paths.some((one) => one.startsWith('forgejo/lfs/')), 'LFS objects');
    assert.ok(!paths.some((one) => /hooks\//.test(one)), 'no hook');
    assert.ok(!existsSync(join(whole.folder, 'forgejo/forgejo.db-wal')));
    assert.equal(first.compose('exec', '-T', 'builder', 'sh', '-c', 'test -e /control/purging && echo held || echo free').trim(), 'free', 'the builds go on');
    const service = rows(join(whole.folder, 'service/service.sqlite'));
    assert.ok(service.setting.some((row) => row.includes(MAIL_PASSWORD)), 'the mail password, kept in a whole archive');
    assert.ok(service.source.some((row) => row.includes(KEY)), 'the data source\'s secret setting');
  }, { timeout: 600_000 });

  test('exports the release alone, which a plain static web server serves, and which no import takes', async () => {
    const made = konzilo(first, 'export', '--release-only', join(work, 'release.konzilo'));
    assert.equal(made.status, 0, made.stderr);
    assert.doesNotMatch(made.stderr, /warning/);
    const { manifest, folder } = await opened(join(work, 'release.konzilo'), join(work, 'release'));
    assert.equal(manifest.kind, 'release');
    assert.deepEqual(manifest.holds, ['release']);
    const server = await staticServer(join(folder, 'release/pages'));
    try {
      const page = await get(`${server.origin}/the-harbour/`);
      assert.equal(page.status, 200);
      assert.match(await page.text(), /Plain words, changed\./);
      const redirect = await get(`${server.origin}/old-harbour/`);
      assert.equal(redirect.status, 200, 'a redirect, as a page');
      assert.match(await redirect.text(), /\/the-harbour\//);
      assert.equal((await get(`${server.origin}/`)).status, 200);
    } finally {
      server.close();
    }
  });

  test('refuses an import of the release alone, into another site\'s folder, and into a project that holds data, each before it changes anything', async () => {
    const clone = realpathSync(mkdtempSync(join(tmpdir(), 'konzilo-acceptance-')));
    execFileSync('git', ['clone', '-q', join(whole.folder, 'site.bundle'), join(clone, first.name)]);
    second = await siteIn({ folder: clone, directory: join(clone, first.name), name: first.name, project: `${first.name}-b`, images: false });
    b = reach(second);
    const archive = join(work, readdirSync(work).find((name) => name.endsWith('.konzilo.age') && name.startsWith(first.name)));

    let refused = konzilo(second, 'import', join(work, 'release.konzilo'));
    assert.equal(refused.status, 1);
    assert.match(refused.stderr, /holds the release in use alone/);

    const elsewhere = realpathSync(mkdtempSync(join(tmpdir(), 'konzilo-acceptance-')));
    newSiteIn(elsewhere, first.name);
    other = await siteIn({ folder: elsewhere, directory: join(elsewhere, first.name), name: first.name, project: `${first.name}-c`, images: false });
    refused = konzilo(second, 'import', archive);
    assert.equal(refused.status, 1);
    assert.match(refused.stderr, /locked to a key pair, and opens with its secret key: give the file that holds it with --identity/);

    refused = konzilo(other, 'import', '--identity', identity, archive);
    assert.equal(refused.status, 1);
    assert.match(refused.stderr, /lacks the commit the archive's is at/);

    const volumes = () => execFileSync('docker', ['volume', 'ls', '--format', '{{.Name}}'], { encoding: 'utf8' }).split('\n').filter((name) => name.startsWith(`${first.name}-`));
    assert.deepEqual(volumes(), [], 'nothing made');

    let imported = konzilo(second, 'import', '--identity', identity, archive);
    assert.equal(imported.status, 0, imported.stderr);
    // Each volume of the project, by its name, when Docker made it and a digest of every file in it.
    const volumesNow = () => volumes().map((name) => [
      name,
      JSON.parse(execFileSync('docker', ['volume', 'inspect', name], { encoding: 'utf8' }))[0].CreatedAt,
      execFileSync('docker', ['run', '--rm', '--network', 'none', '--volume', `${name}:/volume:ro`, `konzilo-builder:${first.name}`, 'sh', '-c', 'cd /volume && find . -print0 | sort -z | xargs -0 -r sh -c \'for path; do if [ -L "$path" ]; then echo "$path -> $(readlink "$path")"; elif [ -f "$path" ]; then sha256sum "$path"; else echo "$path/"; fi; done\' sh | sha256sum'], { encoding: 'utf8' }).trim(),
    ]);
    const before = volumesNow();
    assert.ok(before.length >= 4, `the volumes the import fills: ${before.map(([name]) => name).join(', ')}`);
    refused = konzilo(second, 'import', '--identity', identity, archive);
    assert.equal(refused.status, 1);
    assert.match(refused.stderr, new RegExp(`holds data already, in ${first.name}-b_`));
    assert.deepEqual(volumesNow(), before, 'nothing changed by the import it refused');
    imported = konzilo(second, 'import', '--replace', '--identity', identity, archive);
    assert.equal(imported.status, 0, imported.stderr);
    assert.match(imported.stderr, /imported the site/);
    // The release in use, put back, which the web server serves before the first build.
    const current = execFileSync('docker', ['run', '--rm', '--network', 'none', '--volume', `${second.project}_site-public:/public`, `konzilo-builder:${first.name}`, 'readlink', '/public/current'], { encoding: 'utf8' }).trim();
    assert.match(current, /^releases\/\d{8}T\d{6}Z-imported$/);
  }, { timeout: 900_000 });

  test('the second project starts from the archive, and exporting it again gives the same content', async () => {
    second.up('--build');
    b.token = second.state('instance-token');
    assert.equal(b.token, a.token, 'the instance\'s token, from the archive');
    const again = konzilo(second, 'export', '--whole', '--unlocked', '--site-only', join(work, 'again.konzilo'));
    assert.equal(again.status, 0, again.stderr);
    assert.match(again.stderr, /^konzilo: warning: this archive is not locked, so whoever has the file can read every login and key of the site in it/m);
    const copy = await opened(join(work, 'again.konzilo'), join(work, 'again'));

    const repositories = (folder) => readdirSync(join(folder, 'forgejo/repositories', first.name)).sort();
    assert.deepEqual(repositories(copy.folder), repositories(whole.folder));
    for (const name of repositories(whole.folder)) {
      assert.deepEqual(bundled(join(copy.folder, 'forgejo/repositories', first.name, name), work), bundled(join(whole.folder, 'forgejo/repositories', first.name, name), work), name);
    }
    assert.deepEqual(readdirSync(join(copy.folder, 'forgejo/lfs')).sort(), readdirSync(join(whole.folder, 'forgejo/lfs')).sort());

    // What a start writes: the passwords the import and the seed give the instance's account and
    // the machine accounts, their new tokens, the OAuth clients moved to this copy's addresses, and
    // when each was last changed or used.
    const forgejo = { user: ['passwd', 'salt', 'updated_unix', 'last_login_unix'], access_token: ['updated_unix'], oauth2_application: ['client_secret', 'redirect_uris', 'updated_unix'] };
    const found = {
      service: differences(rows(join(whole.folder, 'service/service.sqlite')), rows(join(copy.folder, 'service/service.sqlite'))),
      forgejo: differences(rows(join(whole.folder, 'forgejo/forgejo.db'), forgejo), rows(join(copy.folder, 'forgejo/forgejo.db'), forgejo)),
    };
    const madeByTheStart = /^(?:builder|preview-reader|service-reader|feed-reader|migrator|version-writer|source-[a-z0-9-]+|roles|service-roles|service-pushes|purge|accounts)-[0-9a-f]{8}$/;
    const tokens = found.forgejo.access_token;
    if (tokens) {
      assert.deepEqual(tokens.gone, [], 'no token gone');
      assert.deepEqual(tokens.come.map((row) => JSON.parse(row).name).filter((name) => !madeByTheStart.test(name)), [], 'no token but the start\'s new');
      delete found.forgejo.access_token;
    }
    assert.deepEqual(found, { service: {}, forgejo: {} });
    // The site repository, a clone of the archive's, at its commit with the same objects.
    const headOf = (file) => execFileSync('git', ['bundle', 'list-heads', file, 'HEAD'], { encoding: 'utf8' }).split(' ')[0];
    assert.equal(headOf(join(copy.folder, 'site.bundle')), headOf(join(whole.folder, 'site.bundle')));
    assert.deepEqual(bundled(join(copy.folder, 'site.bundle'), work).objects, bundled(join(whole.folder, 'site.bundle'), work).objects);
  }, { timeout: 1_200_000 });

  test('there a person signs in with the same password and second factor, a save publishes, a form is taken, and what the site held is there', async () => {
    await b.signIn('anna', { ...seeded(second, 'anna'), code: () => first.code('anna') });
    const anna = b.credentialOf('anna');

    const { revisions } = (await b.service(`/_konzilo/revisions?path=${encodeURIComponent(held.published)}`, { credential: anna })).body;
    assert.deepEqual(revisions.map(({ account }) => account?.login), ['ebba', 'anna'], 'the History names who saved each revision');
    assert.equal((await b.service('/_konzilo/status')).body.posts.find(({ file }) => file === held.scheduled)?.status, 'scheduled');
    const records = await b.service(`/_konzilo/consent-records?id=${held.consent}`, { credential: anna });
    assert.equal(records.status, 200);
    assert.equal(records.body.records.length, 1, 'the consent record, by its ID');
    assert.deepEqual(await b.submissions(), ['Before the move']);
    assert.equal((await b.service('/_konzilo/mail')).body.smtp?.password, true, 'the mail password kept');
    assert.ok((await b.service('/_konzilo/deleted', { credential: anna })).body.deleted.some(({ path }) => path === held.deleted));
    const { purges } = (await b.service('/_konzilo/purge', { credential: anna })).body;
    assert.equal(purges.length, 1, 'the purge\'s record');

    // A save after the move goes through the hooks Forgejo wrote itself as it started, since none
    // came from the archive: its webhook asks for a build before the clock's next minute could, as
    // the service's clock asks at the start of each minute alone, and its feed names who saved it.
    await b.built();
    await until('a moment just after the clock\'s minute', () => {
      const seconds = new Date().getUTCSeconds();
      return seconds >= 3 && seconds <= 15;
    }, 70_000);
    const minute = Math.floor(Date.now() / 60_000);
    await b.change('anna', 'A save after the move', [{ operation: 'update', path: held.published, sha: (await b.fileOf(held.published)).sha, content: base64(article('the-harbour', {}, 'Moved, and saved again.')) }]);
    const saved = await b.head();
    const asked = await until('a build asked for', () => {
      const marks = second.compose('exec', '-T', 'builder', 'sh', '-c', 'test -e /control/build-request -o -e /control/building && echo asked || echo idle').trim();
      return (marks === 'asked' || b.record().source === saved) && Date.now();
    }, 60_000);
    assert.equal(Math.floor(asked / 60_000), minute, 'the webhook asked for the build, before the clock\'s next minute');
    await until('the save on the site', async () => (await b.onTheSite('/the-harbour/'))?.includes('Moved, and saved again.'), 300_000);
    const revisionsNow = (await b.service(`/_konzilo/revisions?path=${encodeURIComponent(held.published)}`, { credential: anna })).body.revisions;
    assert.deepEqual(revisionsNow.map(({ account }) => account?.login), ['anna', 'ebba', 'anna'], 'the History names who saved it after the move, from Forgejo\'s feed');
    assert.equal((await b.sendForm('After the move')).outcome, 'sent');
    assert.deepEqual((await b.submissions()).sort(), ['After the move', 'Before the move']);

    // A coming version that goes out after the move is brought into its post's own file by the
    // version writer, whose credential the start made anew, as it made every machine account's
    // (ADR 0098).
    const coming = 'articles-coming/c0c000000001.md';
    await b.change('anna', 'A coming version after the move', [{ operation: 'create', path: coming, content: base64(article('the-harbour', { versionOf: 'a0c000000001' }, 'Moved, and its coming version gone out.')) }]);
    await until('the coming version brought into its post\'s file', async () => (await b.fileOf(coming)) === null, 300_000);
    assert.match((await b.fileOf(held.published)).text, /Moved, and its coming version gone out\./);
    assert.doesNotMatch((await b.fileOf(held.published)).text, /^versionOf:/m);
    const broughtIn = await b.head();
    const byTheWriter = await until('the version writer in the History', async () => {
      const [latest] = (await b.service(`/_konzilo/revisions?path=${encodeURIComponent(held.published)}`, { credential: anna })).body.revisions ?? [];
      return latest?.commit === broughtIn && latest.account;
    }, 60_000);
    assert.equal(byTheWriter.login, 'version-writer');
    await until('a build of the version writer\'s save', () => b.record().source === broughtIn, 300_000);
    assert.match(await b.onTheSite('/the-harbour/'), /Moved, and its coming version gone out\./);

    const before = (await b.fileOf(held.sourcePost)).text;
    const ran = await b.service('/_konzilo/sources/register/run', { credential: anna, method: 'POST' });
    assert.equal(ran.body.ran, 'succeeded', JSON.stringify(ran.body));
    const after_ = await until('the source\'s post changed', async () => {
      const now = (await b.fileOf(held.sourcePost))?.text;
      return now !== before && now;
    }, 120_000);
    assert.match(after_, /Read 2 times\./);
    const written = [];
    for (const path of await b.filesIn('reports')) if ((await b.fileOf(path))?.text.includes('"name":"register"')) written.push(path);
    assert.deepEqual(written, [held.sourcePost], 'its post changed, and no other written');
  }, { timeout: 900_000 });
  test('exports the site scrubbed, leaving no secret at any depth, as typed or as each place stored it, and its people and data kept', async () => {
    // Secrets of the site's own, which no file of the site repository holds: a person's password,
    // the instance's, a webhook's secret and an open share link's.
    await a.api('/admin/users/anna', { method: 'PATCH', body: JSON.stringify({ password: ANNA_PASSWORD, must_change_password: false, login_name: 'anna', source_id: 0 }) });
    first.compose('exec', '-T', 'forgejo', 'forgejo', 'admin', 'user', 'change-password', '--username=konzilo', `--password=${INSTANCE_PASSWORD}`, '--must-change-password=false');
    const [hook] = await a.api(`/repos/${first.name}/source/hooks`);
    await a.api(`/repos/${first.name}/source/hooks/${hook.id}`, { method: 'PATCH', body: JSON.stringify({ config: { ...hook.config, secret: HOOK_SECRET } }) });
    const shared = await a.service('/_konzilo/shares', { credential: a.credentialOf('ebba'), method: 'POST', body: { path: held.draft } });
    assert.equal(shared.status, 201, JSON.stringify(shared.body));

    // A colleague added as the Users page adds one, whom the site's settings do not list, so that
    // only the import lets her in on the copy it makes.
    await a.api('/admin/users', { method: 'POST', body: JSON.stringify({ username: 'ines', email: 'ines@example.com', password: INES_PASSWORD, must_change_password: false, send_notify: false, visibility: 'private' }) });
    const editors = (await a.api(`/orgs/${first.name}/teams`)).find(({ name }) => name === 'editors');
    await a.api(`/teams/${editors.id}/members/ines`, { method: 'PUT' });

    // A personal share link, mailed to the local copy's mailbox, which the mail settings name for
    // the while, opened with the one-time code mailed there too, which leaves a browser's own
    // cookie; and the settings with their password back.
    const mailbox = { adapter: 'smtp', smtp: { host: 'mailbox', port: 1025, security: 'none', username: '', password: '', sender: 'konzilo@localhost.invalid' }, forms: {} };
    assert.equal((await a.service('/_konzilo/mail', { method: 'PUT', body: mailbox })).status, 200);
    const mailsHeld = async () => (await mailsTo(first.origin.mail, 'adviser@example.org')).map(({ text }) => text);
    const madePersonal = await a.service('/_konzilo/shares', { credential: a.credentialOf('ebba'), method: 'POST', body: { path: held.draft, kind: 'personal', address: 'adviser@example.org' } });
    assert.equal(madePersonal.status, 201, JSON.stringify(madePersonal.body));
    const personalSecret = await until('the personal link in the mailbox', async () => (await mailsHeld()).map((one) => new RegExp(`${first.origin.preview}/share/#([A-Za-z0-9_-]{43})`).exec(one)?.[1]).filter(Boolean).at(-1), 60_000);
    const fromThePreview = { 'content-type': 'application/x-www-form-urlencoded', origin: first.origin.preview };
    const opening = await get(`${first.origin.preview}/share/`, { method: 'POST', redirect: 'manual', headers: fromThePreview, body: new URLSearchParams({ secret: personalSecret }) });
    assert.equal(opening.status, 303, await opening.text());
    const shareId = /\/share\/([A-Za-z0-9_-]+)\//.exec(opening.headers.get('location'))[1];
    const asking = opening.headers.getSetCookie()[0].split(';')[0];
    const mailedBefore = (await mailsHeld()).length;
    const asked = await get(`${first.origin.preview}/share/${shareId}/`, { method: 'POST', headers: { ...fromThePreview, cookie: asking }, body: '' });
    assert.equal(asked.status, 200, await asked.text());
    const personalCode = await until('the one-time code in the mailbox', async () => (await mailsHeld()).slice(mailedBefore).map((one) => /Your code is ([0-9]{6})/.exec(one)?.[1]).find(Boolean), 60_000);
    const typedIn = await get(`${first.origin.preview}/share/${shareId}/`, { method: 'POST', redirect: 'manual', headers: { ...fromThePreview, cookie: asking }, body: new URLSearchParams({ code: personalCode }) });
    assert.equal(typedIn.status, 303, await typedIn.text());
    const personalCookie = typedIn.headers.getSetCookie().find((one) => one.startsWith('konzilo-share='))?.split(';')[0].slice('konzilo-share='.length);
    assert.ok(personalCookie, 'the browser\'s own cookie');
    const withPassword = { adapter: 'smtp', smtp: { host: 'smtp.invalid', port: 587, security: 'starttls', username: 'site', password: MAIL_PASSWORD, sender: 'site@example.com' }, forms: {} };
    assert.equal((await a.service('/_konzilo/mail', { method: 'PUT', body: withPassword })).status, 200);

    // What Forgejo would not keep by itself, planted while it is stopped, through a throwaway
    // container of the core's image as the owner of Forgejo's files.
    const forgejoVolume = `${first.project}_forgejo-data`;
    const image = `konzilo-builder:${first.name}`;
    first.compose('stop', 'forgejo');
    try {
      const owner = execFileSync('docker', ['run', '--rm', '--network', 'none', '--volume', `${forgejoVolume}:/var/lib/gitea`, '--entrypoint', 'stat', image, '-c', '%u:%g', '/var/lib/gitea/data/gitea.db'], { encoding: 'utf8' }).trim();
      execFileSync('docker', ['run', '--rm', '--network', 'none', '--user', owner, '--volume', `${forgejoVolume}:/var/lib/gitea`, '--entrypoint', 'node', image, '--input-type=module', '-e', PLANT, SESSION_KEY, SESSION_DATA, OAUTH_CODE, RECOVERY_CODE, 'ebba'], { stdio: 'pipe' });
    } finally {
      first.compose('start', 'forgejo');
    }
    await until('Forgejo again', async () => (await get(`${first.origin.git}/api/healthz`).catch(() => null))?.status === 200, 180_000);

    // What a whole archive made now holds of each secret, as each place stores it.
    const now = konzilo(first, 'export', '--whole', '--unlocked', '--site-only', join(work, 'before-scrub.konzilo'));
    assert.equal(now.status, 0, now.stderr);
    const before = await opened(join(work, 'before-scrub.konzilo'), join(work, 'before-scrub'));
    const keys = readFileSync(join(before.folder, 'forgejo/keys/app.ini'), 'utf8');
    const pem = readFileSync(join(before.folder, 'forgejo/keys/jwt/private.pem'), 'utf8');
    const planted = {
      'the session\'s key': SESSION_KEY,
      'the session\'s data': SESSION_DATA,
      'the OAuth authorization code': OAUTH_CODE,
      'ebba\'s recovery code': RECOVERY_CODE,
    };
    const plantedThere = new Set(secretsInFile(join(work, 'before-scrub.konzilo'), planted).map(({ name }) => name));
    for (const name of Object.keys(planted)) assert.ok(plantedThere.has(name), `${name}, planted where a whole archive holds it`);
    const hashOf = (text) => createHash('sha256').update(text).digest();
    const kept = new DatabaseSync(join(before.folder, 'service/service.sqlite'), { readOnly: true });
    try {
      assert.ok(kept.prepare('SELECT 1 FROM share_link WHERE secret_hash = ?').get(hashOf(personalSecret)), 'the personal link, planted');
      assert.ok(kept.prepare('SELECT 1 FROM share_code WHERE link = ? AND code_hash = ?').get(shareId, hashOf(`${shareId}:${personalCode}`)), 'its one-time code, planted');
      assert.ok(kept.prepare('SELECT 1 FROM share_opening WHERE link = ? AND cookie_hash = ?').get(shareId, hashOf(personalCookie)), 'the browser it opened in, planted');
    } finally {
      kept.close();
    }
    const secrets = {
      ...planted,
      'anna\'s password': ANNA_PASSWORD,
      'ines\'s password': INES_PASSWORD,
      'the instance\'s password': INSTANCE_PASSWORD,
      'the webhook\'s secret': HOOK_SECRET,
      'the share link\'s secret': shared.body.link.split('#')[1],
      'the personal link\'s secret': personalSecret,
      // Six digits alone would be found by chance; the service hashes the code with its link's ID.
      'the personal link\'s code': `${shareId}:${personalCode}`,
      'the browser\'s cookie of the personal link': personalCookie,
      'the mail password': MAIL_PASSWORD,
      'the data source\'s secret setting': KEY,
      'Forgejo\'s OAuth signing key': Buffer.from(pem.replace(/-----[A-Z ]+-----/g, '').replace(/\s+/g, ''), 'base64'),
      ...Object.fromEntries([...keys.matchAll(/^(\w+) = (.+)$/gm)].map(([, name, value]) => [`Forgejo's ${name}`, value])),
      ...storedIn(join(before.folder, 'forgejo/forgejo.db'), FORGEJO_SECRETS),
      ...storedIn(join(before.folder, 'service/service.sqlite'), SERVICE_SECRETS),
    };
    // Every token and key the seed made, in its state and in each program's volume of credentials.
    for (const volume of ['state', 'builder-secret', 'preview-secret', 'editors-secret', 'purge-secret', 'accounts-secret']) {
      for (const [file, value] of Object.entries(volumeFiles(first, volume))) {
        if (/oauth-client$|account-name$|seeded$|\.json$/.test(file) || value.length < 12) continue;
        secrets[`${volume}/${file}`] = value;
      }
    }
    for (const what of ['state/instance-totp', 'state/instance-token', 'state/people/ebba-totp', 'builder-secret/token', 'editors-secret/source-register-token', 'Forgejo\'s INTERNAL_TOKEN', 'user.passwd#0', 'two_factor.secret#0', 'two_factor.scratch_hash#0', 'access_token.token_hash#0', 'oauth2_authorization_code.code#0', 'session.key#0', 'session.data#0', 'secret.value#0', 'share_link.secret_hash#0', 'share_code.code_hash#0', 'share_opening.cookie_hash#0']) {
      assert.ok(Object.keys(secrets).includes(what), `${what} is planted, among ${Object.keys(secrets).join(', ')}`);
    }

    // The scrub's list knows every table of the pinned Forgejo's, and none it lacks.
    const tables = rows(join(before.folder, 'forgejo/forgejo.db'));
    assert.deepEqual(Object.keys(FORGEJO_SCRUB).sort(), Object.keys(tables).sort(), 'the scrub\'s list is the pinned Forgejo\'s tables');

    const made = konzilo(first, 'export', '--scrubbed', '--unlocked', work);
    assert.equal(made.status, 0, made.stderr);
    assert.match(made.stderr, /warning: this archive is not locked, so whoever has the file can read the personal data in it/);
    scrubbed = made.stdout.trim();
    assert.deepEqual(secretsInFile(scrubbed, secrets), [], 'no secret at any depth');

    const { manifest, folder } = await opened(scrubbed, join(work, 'scrubbed'));
    assert.equal(manifest.kind, 'scrubbed');
    assert.ok(!manifest.parts.some(({ path }) => path.startsWith('forgejo/keys/') || path.startsWith('state/')), 'no key and no state');
    const forgejo = rows(join(folder, 'forgejo/forgejo.db'));
    for (const table of ['two_factor', 'access_token', 'oauth2_grant', 'session', 'webhook', 'hook_task', 'forgejo_auth_token']) assert.deepEqual(forgejo[table], [], table);
    const people = forgejo.user.map((row) => JSON.parse(row)).filter(({ name }) => ['anna', 'ebba'].includes(name));
    assert.deepEqual(people.map(({ name, email, passwd }) => [name, email, passwd]).sort(), [['anna', 'anna@localhost.invalid', ''], ['ebba', 'ebba@localhost.invalid', '']]);
    assert.ok(forgejo.team_user.length >= 2, 'the teams kept');
    const service = rows(join(folder, 'service/service.sqlite'));
    assert.equal(service.submission.length, 1, 'the submission kept');
    assert.equal(service.consent_record.length, 1, 'the consent record kept');
    assert.ok(service.push.length > 0, 'who pushed what kept');
    assert.deepEqual(service.share_link, []);
    assert.deepEqual(service.secret, []);
    assert.ok(service.source_item.length === 1, 'the data source\'s post kept');
  }, { timeout: 600_000 });

  test('imported into a fresh project, a local copy, every person signs in with its known password, and one given a first password chooses their own, sets up a second factor, publishes and sends a form', async () => {
    const clone = realpathSync(mkdtempSync(join(tmpdir(), 'konzilo-acceptance-')));
    execFileSync('git', ['clone', '-q', join(work, 'scrubbed', 'site.bundle'), join(clone, first.name)]);
    third = await siteIn({ folder: clone, directory: join(clone, first.name), name: first.name, project: `${first.name}-d`, images: false });
    c = reach(third);
    const imported = konzilo(third, 'import', scrubbed);
    assert.equal(imported.status, 0, imported.stderr);
    assert.match(imported.stderr, /held no password/);
    third.up('--build');
    c.token = third.state('instance-token');
    assert.notEqual(c.token, a.token, 'a new instance token');
    assert.match(third.compose('logs', '--no-log-prefix', 'seed'), /after the scrubbed import, .*sign in with the local copy's password/);

    // Every person, with the local copy's known password and the code from `code`: one the copy's
    // settings list, and one they do not, whom the import alone lets in.
    assert.match(third.compose('logs', '--no-log-prefix', 'seed'), /after the scrubbed import, .*\bines\b.* sign in with the local copy's password/);
    await c.signIn('ebba');
    await c.signIn('ines');

    // A person given a first password by the command, which they change, setting up a second factor.
    const given = konzilo(third, 'first-password', 'anna');
    assert.equal(given.status, 0, given.stderr);
    const first_ = given.stdout.trim();
    assert.match(first_, /^[\w-]{24}$/);
    const session = await openEditor('chromium', third);
    let key;
    try {
      const button = session.page.getByRole('button', { name: /Forgejo/ });
      await button.waitFor();
      // Safari opened no popup for a click right after a load (ADR 0007).
      await session.page.waitForTimeout(1000);
      const [popup] = await Promise.all([session.context.waitForEvent('page'), button.click()]);
      await popup.locator('#user_name').waitFor();
      await popup.locator('#user_name').fill('anna');
      await popup.locator('#password').fill(first_);
      await popup.locator('#password').press('Enter');
      await popup.waitForURL(/change_password/, { timeout: 30_000 }).catch(async () => assert.fail(`at ${popup.url()}: ${(await popup.locator('body').innerText()).slice(0, 1500)}`));
      await popup.locator('input[name=retype]').waitFor({ timeout: 30_000 }).catch(async () => assert.fail(`at ${popup.url()}: ${(await popup.locator('body').innerText()).slice(0, 1500)}`));
      await popup.locator('input[name=password]').fill(ANNA_OWN);
      await popup.locator('input[name=retype]').fill(ANNA_OWN);
      await popup.locator('input[name=retype]').press('Enter');
      await popup.waitForURL((url) => !url.pathname.includes('change_password'), { timeout: 30_000 });
      await popup.goto(`${third.origin.git}/user/settings/security/two_factor/enroll`);
      key = /Or enter the secret: ([A-Z2-7]+)/.exec(await popup.content())?.[1];
      assert.ok(key, `Forgejo shows the key to enrol with: ${(await popup.locator('body').innerText()).slice(0, 1500)}`);
      const code = totp(key);
      usedCode('anna', code);
      await popup.locator('input[name=passcode]').fill(code);
      await popup.locator('input[name=passcode]').press('Enter');
      await popup.waitForURL(`${third.origin.git}/user/settings/security`, { timeout: 30_000 });
      assert.deepEqual(reported(session.seen), { outside: [], refused: [], errors: [] });
    } finally {
      await session.browser.close();
    }
    await c.signIn('anna', { login: 'anna', password: ANNA_OWN, code: () => totp(key) });

    // Anna publishes, by her own credential, and the webhook the seed made again builds it.
    const published = await get(`${third.origin.git}/api/v1/repos/${third.name}/source/contents`, {
      method: 'POST',
      headers: { authorization: c.credentialOf('anna'), 'content-type': 'application/json' },
      body: JSON.stringify({ branch: 'main', message: 'A save after leaving', files: [{ operation: 'update', path: held.published, sha: (await c.fileOf(held.published)).sha, content: base64(article('the-harbour', {}, 'Left, and saved again.')) }] }),
    });
    assert.equal(published.status, 201, await published.text());
    await until('the save on the site', async () => (await c.onTheSite('/the-harbour/'))?.includes('Left, and saved again.'), 300_000);
    const { revisions } = (await c.service(`/_konzilo/revisions?path=${encodeURIComponent(held.published)}`, { credential: c.credentialOf('anna') })).body;
    assert.deepEqual(revisions.map(({ account }) => account?.login).slice(0, 3), ['anna', 'ebba', 'anna'], 'the History names who saved each revision');
    assert.equal((await c.sendForm('After leaving')).outcome, 'sent');
    assert.deepEqual((await c.submissions()).sort(), ['After leaving', 'Before the move']);
    const mail = (await c.service('/_konzilo/mail')).body;
    assert.equal(mail.smtp?.password, false, 'the mail password, to be entered again');
    assert.equal(mail.smtp?.host, 'smtp.invalid', 'the mail\'s other settings kept');
  }, { timeout: 1_200_000 });

  test('an export that leaves visitors\' data on the server holds none of it at any depth, whole or scrubbed, and the second project, given it, starts with none of it, the rest of the service\'s data there, and takes new data from visitors', async () => {
    // What a visitor gives, as typed, which the site repository and Forgejo never hold.
    const visitor = { name: 'Vera Visitor-4711', email: 'vera.visitor-4711@example.com', message: 'visitor-message-4711-quayside', consent: randomUUID() };
    assert.equal((await a.sendForm(visitor.message, visitor)).outcome, 'sent');
    await a.keepConsent(visitor.consent, '/the-harbour/');
    const given = { ...visitor, before: 'Before the move', consentBefore: held.consent };
    assert.equal((await a.service(`/_konzilo/consent-records?id=${held.consent}`)).body.records.length, 1, 'the consent record planted before the move');
    // The days of the consent records' view, which, in the site's zone or in UTC, hold today's.
    const today = Date.now();
    const span = `from=${new Date(today - 2 * 86_400_000).toISOString().slice(0, 10)}&to=${new Date(today + 86_400_000).toISOString().slice(0, 10)}`;
    const chosen = ({ day, notStored, ...controls }) => Object.values(controls).reduce((sum, count) => sum + count, 0);
    assert.ok((await a.service(`/_konzilo/consent-records?${span}`)).body.days.some((day) => chosen(day) > 0), 'the day view of the consent records holds them');

    // What is no visitor's, which the import brings: each form's recipients and retention, and the
    // policy's counts of what it blocked.
    const mail = { adapter: 'smtp', smtp: { host: 'smtp.invalid', port: 587, security: 'starttls', username: 'site', password: MAIL_PASSWORD, sender: 'site@example.com' }, forms: { contact: { recipients: ['office@example.com'], retention: 90 } } };
    assert.equal((await a.service('/_konzilo/mail', { method: 'PUT', body: mail })).status, 200);
    const page = `${first.origin.site}/the-harbour/`;
    const reported = await get(`${first.origin.site}/_konzilo/violations`, {
      method: 'POST',
      headers: { 'content-type': 'application/reports+json', origin: first.origin.site },
      body: JSON.stringify([{ age: 0, type: 'csp-violation', url: page, body: { documentURL: page, effectiveDirective: 'script-src-elem', blockedURL: 'https://tracker.example.com/tag.js' } }]),
    });
    assert.equal(reported.status, 204, await reported.text());
    const blocked = (counts) => counts.violations.find((one) => one.page === '/the-harbour/' && one.directive === 'script-src-elem' && one.blocked === 'https://tracker.example.com');
    const counted = blocked((await a.service('/_konzilo/violations')).body);
    assert.ok(counted, 'the policy\'s count');
    const register = (shown) => shown.sources.find(({ name }) => name === 'register');
    const source = register((await a.service('/_konzilo/sources')).body);
    assert.ok(source.successAt && source.settings.find(({ name }) => name === 'apiKey').set, 'the data source, run, with its secret setting');
    const historyOf = async (reached) => (await reached.service(`/_konzilo/revisions?path=${encodeURIComponent(held.published)}`)).body.revisions.map(({ account }) => account?.login);
    const history = await historyOf(a);
    assert.deepEqual(history, ['ebba', 'anna'], 'who pushed each save');

    const kept = konzilo(first, 'export', '--whole', '--unlocked', '--site-only', join(work, 'with-visitors.konzilo'));
    assert.equal(kept.status, 0, kept.stderr);
    assert.deepEqual(Object.keys(given).filter((name) => secretsInFile(join(work, 'with-visitors.konzilo'), { [name]: given[name] }).length === 0), [], 'each is in an archive that holds visitors\' data');

    const made = konzilo(first, 'export', '--whole', '--unlocked', '--no-visitor-data', join(work, 'without-visitors.konzilo'));
    assert.equal(made.status, 0, made.stderr);
    assert.match(made.stderr, /^konzilo: leaving visitors' data, each form's submissions and the consent records, on the server$/m);
    const without = join(work, 'without-visitors.konzilo');
    assert.deepEqual(secretsInFile(without, given), [], 'nothing a visitor gave, at any depth');

    const { manifest, folder } = await opened(without, join(work, 'without-visitors'));
    assert.equal(manifest.visitorsLeftOnServer, true);
    assert.match(readFileSync(join(folder, 'README.md'), 'utf8'), /never as an archive/);
    const withVisitors = await opened(join(work, 'with-visitors.konzilo'), join(work, 'with-visitors'));
    const service = rows(join(folder, 'service/service.sqlite'));
    const reference = rows(join(withVisitors.folder, 'service/service.sqlite'));
    assert.deepEqual(service.submission, []);
    assert.deepEqual(service.consent_record, []);
    // The last mail failure, which a mail tried again between the two exports may change.
    const mailFailure = (table) => table.filter((row) => JSON.parse(row).name !== 'mail-failure');
    service.setting = mailFailure(service.setting);
    reference.setting = mailFailure(reference.setting);
    delete reference.submission;
    delete reference.consent_record;
    delete service.submission;
    delete service.consent_record;
    assert.deepEqual(service, reference, 'the rest of the service\'s data');
    assert.ok(reference.consent_revision.length > 0 && reference.feed.length === 1 && reference.source.length === 1 && reference.push.length > 0 && reference.violation.length > 0 && reference.form.length > 0, 'what the comparison holds');

    // The same choice beside a scrubbed archive, through the export's own steps: neither a secret
    // nor what a visitor gave, and the rest kept as a scrubbed archive keeps it.
    const scrubbedWithout = konzilo(first, 'export', '--scrubbed', '--unlocked', '--no-visitor-data', '--site-only', join(work, 'scrubbed-without-visitors.konzilo'));
    assert.equal(scrubbedWithout.status, 0, scrubbedWithout.stderr);
    assert.match(scrubbedWithout.stderr, /^konzilo: taking every secret out$/m);
    assert.match(scrubbedWithout.stderr, /^konzilo: leaving visitors' data, each form's submissions and the consent records, on the server$/m);
    assert.match(scrubbedWithout.stderr, /can read the personal data in it: the names and e-mail addresses of the site's people\. /);
    assert.deepEqual(secretsInFile(join(work, 'scrubbed-without-visitors.konzilo'), { ...given, 'the mail password': MAIL_PASSWORD, 'the data source\'s secret setting': KEY }), [], 'neither a secret nor what a visitor gave, at any depth');
    const both = await opened(join(work, 'scrubbed-without-visitors.konzilo'), join(work, 'scrubbed-without-visitors'));
    assert.equal(both.manifest.kind, 'scrubbed');
    assert.equal(both.manifest.visitorsLeftOnServer, true);
    const bothService = rows(join(both.folder, 'service/service.sqlite'));
    for (const table of ['submission', 'consent_record', 'share_link', 'secret']) assert.deepEqual(bothService[table], [], table);
    for (const table of ['form', 'consent_revision', 'violation', 'push', 'feed', 'source_item']) assert.deepEqual(bothService[table], reference[table], table);

    // Imported, in place of the second project's data, which starts with no visitors' data, and
    // takes new data from visitors.
    const imported = konzilo(second, 'import', '--replace', without);
    assert.equal(imported.status, 0, imported.stderr);
    assert.match(imported.stderr, /held no visitors' data/);
    second.up('--build');
    b.token = second.state('instance-token');
    assert.deepEqual(await b.submissions(), []);
    for (const id of [visitor.consent, held.consent]) assert.deepEqual((await b.service(`/_konzilo/consent-records?id=${id}`)).body.records, [], id);
    const days = (await b.service(`/_konzilo/consent-records?${span}`)).body.days;
    assert.ok(days.length > 0 && days.every((day) => chosen(day) === 0), `the day view of the consent records is empty: ${JSON.stringify(days)}`);

    // The rest, read back from the service: the mail settings with each form's recipients and
    // retention, the feed, the data source, the policy's counts and who pushed each save.
    const mailNow = (await b.service('/_konzilo/mail')).body;
    assert.equal(mailNow.smtp?.password, true, 'the mail settings kept');
    const contact = mailNow.forms.find(({ name }) => name === 'contact');
    assert.deepEqual([contact.recipients, contact.retention], [['office@example.com'], 90], 'the form\'s recipients and retention');
    assert.equal((await b.service('/_konzilo/feeds')).body.feeds.length, 1, 'the feed kept');
    const sourceNow = register((await b.service('/_konzilo/sources')).body);
    assert.deepEqual([sourceNow.successAt, sourceNow.settings], [source.successAt, source.settings], 'the data source, its last run and its settings');
    assert.deepEqual(blocked((await b.service('/_konzilo/violations')).body), counted, 'the policy\'s count');
    assert.deepEqual(await historyOf(b), history, 'who pushed each save');
    // And as the service keeps them: every row of the consent revisions, the days' counts of
    // records not stored, each form's settings, the policy's counts and the pushes the archive held.
    const live = serviceTables(second, ['consent_revision', 'consent_unstored', 'form', 'violation', 'push']);
    for (const [table, there] of Object.entries(live)) assert.deepEqual(reference[table].filter((row) => !there.includes(row)), [], table);

    // A new site's: a visitor's consent and form are taken.
    const consentAfter = randomUUID();
    await b.keepConsent(consentAfter);
    assert.equal((await b.service(`/_konzilo/consent-records?id=${consentAfter}`)).body.records.length, 1, 'a consent kept after the import');
    assert.equal((await b.sendForm('After the copy')).outcome, 'sent');
    assert.deepEqual(await b.submissions(), ['After the copy']);
  }, { timeout: 1_200_000 });
});
