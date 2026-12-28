// Fill a new Forgejo: the instance's second factor and credential, an organisation with its
// three teams, the machine accounts, the feed reader's and each data source's among them, a source repository holding the
// demo content, the site repository's own where it
// has any, else the core's (ADR 0025), the editor's OAuth client and the live preview's,
// Typesense's keys, the purge's and the accounts' credentials, and the local copy's people, each with a known password and a second factor,
// in the team of their role (ADR 0002, ADR 0007, ADR 0008, ADR 0053). On a server, whose origins
// are no local copy's, it makes no person and keeps no person's key, and the source repository
// starts empty, with nothing but what keeps every original in Git LFS, or from an archive by
// `konzilo import`: the first Admin is the accounts' program's to invite (ADR 0007). It talks to Forgejo
// itself, behind the proxy, since the proxy refuses making a token, and there is no API for a
// second factor, so an account enrols through the forms a person uses. Each step looks first,
// so that a seed stopped half way can run again, and a copy seeded before gains what a later
// start asks for. What points at one of the site's addresses, the OAuth clients and the webhook,
// is kept at that address at every start (src/seed-addresses.js), so that a copy whose ports or
// peers change still signs in and publishes, and so is the source's `.gitattributes`, which keeps
// every original in Git LFS (src/source-attributes.js). It finds Forgejo, and the service for editors that
// Forgejo's webhook reaches, where the arrangement says (src/arrangement.js).

import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { arrangement } from '../../src/arrangement.js';
import { SIGN_IN_PATH } from '../../src/cms/preview/paths.js';
import { demoContentOf } from '../../src/demo-content.js';
import { DemoContentError, demoSource } from '../../src/demo-source.js';
import { enrolSecondFactor, gitEnvironment, INSTANCE_ACCOUNT, must } from '../../src/forgejo.js';
import { FEED_READER } from '../../src/format/feed-post.js';
import { sourceAccount } from '../../src/format/source-post.js';
import { VERSION_WRITER } from '../../src/format/version-save.js';
import { letImportedPeopleIn, SCRUBBED_IMPORT, SCRUBBED_IMPORT_MAILED } from '../../src/imported-people.js';
import { isLocalCopy } from '../../src/local-names.js';
import { MIGRATOR } from '../../src/migrations/migrator.js';
import { lastStep, recordText, STEPS_RECORD, stepsIn } from '../../src/migrations/steps.js';
import { ACCOUNT_NAME, CORE_ACCOUNTS, passwordFilesOf, peopleOf, seedPeople, sourceTokenFile } from '../../src/people.js';
import { keepMachineAccount } from '../../src/machine-account.js';
import { keepClient, keepHook } from '../../src/seed-addresses.js';
import { GIT_ATTRIBUTES, keepLfsAttributes } from '../../src/source-attributes.js';
import { keepSource } from '../../src/source-branches.js';
import { siteDescriptionFileOf } from '../../src/built-in-templates.js';
import { readSiteDescription } from '../../src/site-description.js';
import { totp } from '../../src/totp.js';

const { forgejo: FORGEJO, editors: EDITORS } = arrangement();
const STATE = '/state';
// The site repository, read-only.
const SITE = '/site';
const {
  KONZILO_SITE: site,
  KONZILO_ADMIN_ORIGIN: adminOrigin,
  KONZILO_PREVIEW_ORIGIN: previewOrigin,
  KONZILO_FORGEJO_ORIGIN: forgejoOrigin,
} = process.env;
// Whether this is a local copy, by its hosts alone (ADR 0002), which alone has demo content and
// people the seed makes.
const local = isLocalCopy([adminOrigin, previewOrigin, forgejoOrigin]);
const REPOSITORY = 'source';
const CONTENT = 'content';
const SERVICE_HOOK = `${EDITORS}/webhook`;
// Admins and Editors write to the source, and Reviewers read it alone, so that Forgejo refuses
// whatever a Reviewer pushes (ADR 0008).
const TEAMS = { admins: 'write', editors: 'write', reviewers: 'read' };
const READER = 'preview-reader';
const READ_TOKEN = '/preview-secret/read-token';
// The editor's OAuth client, whose client ID `state` keeps, and the live preview's own, for a
// sign-in in a tab of its own (ADR 0032): apart from the editor's, so that each has a grant and a
// scope of its own.
const EDITOR_CLIENT_NAME = 'Konzilo';
const PREVIEW_CLIENT = '/preview-secret/oauth-client';
const PREVIEW_CLIENT_NAME = 'Konzilo live preview';
const SERVICE_READER = 'service-reader';
const SERVICE_TOKEN = '/editors-secret/read-token';
const SERVICE_ROLES_TOKEN = '/editors-secret/roles-token';
const SERVICE_PUSHES_TOKEN = '/editors-secret/pushes-token';
const FEED_TOKEN = '/editors-secret/feed-token';
// Where each data source's token is kept: beside the feed reader's, where the service for editors
// alone reads it, and never in what `sources` reads.
const SOURCE_TOKENS = '/editors-secret';
const BUILDER = 'builder';
const BUILDER_TOKEN = '/builder-secret/token';
const BUILDER_CLIENT = '/builder-secret/oauth-client';
// The migrator's credential, which the builder alone holds, to save what the site's migration steps
// bring forward (ADR 0091).
const MIGRATOR_TOKEN = '/builder-secret/migrator-token';
// The version writer's credential, which the builder alone holds, to bring a coming version that
// has gone out into its post's own source file (ADR 0098).
const VERSION_WRITER_TOKEN = '/builder-secret/version-writer-token';
const ROLES_TOKEN = '/builder-secret/roles-token';
// The purge's credential (ADR 0078): a token of the instance's account, which alone may rewrite
// the source repository's history and have Forgejo let go of what no ref reaches (ADR 0007).
const PURGE_TOKEN = '/purge-secret/token';
// The accounts' credential (ADR 0008): a token of the instance's account, which alone may make an
// account and change a team.
const ACCOUNTS_TOKEN = '/accounts-secret/token';
// The names of the people the seed puts back in their role's team at every start, which the
// *Users* page marks, and nothing else of the setting that lists them.
const SEEDED_PEOPLE = '/editors-secret/people.json';
const SEARCH_ADMIN_KEY = '/builder-secret/typesense-admin-key';
const SEARCH_KEY = '/builder-secret/typesense-search-key';
const TYPESENSE_CONFIG = '/typesense-secret/typesense.ini';

const SECRETS = '/run/secrets';
const secret = (name) => readFileSync(join(SECRETS, name), 'utf8').trim();
const known = (name) => (existsSync(join(STATE, name)) ? readFileSync(join(STATE, name), 'utf8').trim() : null);
const remember = (name, value) => {
  mkdirSync(dirname(join(STATE, name)), { recursive: true, mode: 0o700 });
  writeFileSync(join(STATE, name), `${value}\n`);
  chmodSync(join(STATE, name), 0o600);
};

// The second factor of an account of the seed's own, the instance's or a machine's, in `state`
// under `keyFile`: enrolled once (src/forgejo.js), and kept, which is what gives the account a
// code the seed can sign in with. An account of the seed's own that cannot be enrolled stops the
// start.
async function enrol(user, password, keyFile) {
  const already = known(keyFile);
  if (already) return already;
  const { key, refused } = await enrolSecondFactor({ forgejo: FORGEJO }, user, password);
  if (refused === 'password') throw new Error(`signing in as ${user}: Forgejo does not sign it in with its password`);
  if (refused) throw new Error(`enrolling ${user}, who has a second factor the seed did not enrol, whose key it cannot keep`);
  remember(keyFile, key);
  return key;
}

const basic = (user, password) => `Basic ${Buffer.from(`${user}:${password}`).toString('base64')}`;

// The instance's credential. A password alone gets nothing once there is a second
// factor; with the code it makes a token that needs none from then on (ADR 0007).
async function instanceToken(password, key) {
  const already = known('instance-token');
  if (already) return already;
  const answer = await fetch(`${FORGEJO}/api/v1/users/konzilo/tokens`, {
    method: 'POST',
    headers: { authorization: basic('konzilo', password), 'x-forgejo-otp': totp(key), 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'konzilo', scopes: ['write:admin', 'write:organization', 'write:repository', 'write:user'] }),
  });
  if (answer.status !== 201) throw new Error(`making the instance's token: ${answer.status} ${await answer.text()}`);
  const { sha1 } = await answer.json();
  remember('instance-token', sha1);
  return sha1;
}

const api = (token) => async (method, path, body) => {
  const answer = await fetch(`${FORGEJO}/api/v1${path}`, {
    method,
    headers: { authorization: `token ${token}`, ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await answer.text();
  return { status: answer.status, body: text && answer.headers.get('content-type')?.includes('json') ? JSON.parse(text) : text };
};

const request = async (path, body, authorization, otp) => {
  const answer = await fetch(`${FORGEJO}/api/v1${path}`, {
    method: 'POST',
    headers: { authorization, 'x-forgejo-otp': otp, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  const text = await answer.text();
  return { status: answer.status, body: text && answer.headers.get('content-type')?.includes('json') ? JSON.parse(text) : text };
};

// The demo content as source files. What it says that no source can be made of, such as a coming
// version of a post it does not hold, stops the seed, with a line naming the file and what is wrong
// with it (ADR 0025); a start once it is put right seeds the copy.
function sourceOfDemoContent(description) {
  try {
    return demoSource(description, demoContentOf(SITE), { warn: (line) => console.log(`seed: ${line}`) });
  } catch (error) {
    if (!(error instanceof DemoContentError)) throw error;
    console.error(`seed: the demo content cannot be seeded: ${error.message}`);
    process.exit(1);
  }
}

// The first commit of the source repository, `message`, with the attributes that keep every
// original in LFS, and `files`, each { path, content }. Git is handed the instance's token in its
// environment, as its other uses are (src/forgejo.js), and not in the remote's address, which each
// program it starts would have among its arguments.
async function pushSource(token, files, message) {
  const folder = mkdtempSync(join(tmpdir(), 'source-'));
  const remote = `${FORGEJO}/${site}/${REPOSITORY}.git`;
  const git = (...args) => execFileSync('git', args, {
    cwd: folder,
    stdio: ['ignore', 'pipe', 'inherit'],
    env: gitEnvironment({ user: INSTANCE_ACCOUNT, token, home: folder, to: remote }),
  });
  git('init', '--quiet', '--initial-branch=main');
  git('config', 'advice.ignoredHook', 'false');
  git('config', 'user.name', 'Konzilo');
  git('config', 'user.email', 'konzilo@localhost.invalid');
  git('lfs', 'install', '--local', '--skip-repo');
  writeFileSync(join(folder, '.gitattributes'), GIT_ATTRIBUTES);
  for (const { path, content } of files) {
    mkdirSync(dirname(join(folder, path)), { recursive: true });
    writeFileSync(join(folder, path), content);
  }
  // The content is in the shape of the code that holds it, the demo content as `npm run dev`
  // copies it, and none at all: so it has been through every migration step the code has
  // (ADR 0091).
  const highest = lastStep(stepsIn(SITE));
  if (highest > 0) writeFileSync(join(folder, STEPS_RECORD), recordText(highest));
  git('add', '--all');
  git('commit', '--quiet', `--message=${message}`);
  git('remote', 'add', 'origin', remote);
  // Hooks cannot run from a noexec temporary folder, so LFS is pushed by name.
  git('lfs', 'push', '--all', 'origin', 'main');
  git('push', '--quiet', 'origin', 'main');
}

// The demo content as source files, the site repository's own where it has any, else the core's;
// its bodies are copied as they are, so the seed reads none. A mark of a publishing set the seed
// reads as none it says, naming the post (ADR 0025).
const demoContent = () => sourceOfDemoContent(readSiteDescription(siteDescriptionFileOf(SITE)));

// A machine's account and credential, in a volume of its own, so that it holds nothing else of
// what the seed knows (src/machine-account.js): made once, and made again for an account Forgejo
// has already where its token is gone, as after an import.
const machineAccount = (call, options) => keepMachineAccount({
  call,
  enrol,
  // Named apart from any the account had, since Forgejo takes a token's name once per account.
  token: async (name, password, key, scopes) => must(`making the token of ${name}`, await request(`/users/${name}/tokens`, { name: `${name}-${randomBytes(4).toString('hex')}`, scopes }, basic(name, password), totp(key)), 201).sha1,
  exists: existsSync,
  write: (file, text) => writeFileSync(file, text, { mode: 0o600 }),
}, options);

// A team that has this one repository and no other, so that the people in it never reach the
// content repository, which only a build writes (ADR 0001).
async function teamOfTheSource(call, name, permission) {
  const teams = must('listing the teams', await call('GET', `/orgs/${site}/teams`), 200);
  const found = teams.find((one) => one.name === name);
  const team = found ?? must(`making the team ${name}`, await call('POST', `/orgs/${site}/teams`, {
    name,
    permission,
    includes_all_repositories: false,
    can_create_org_repo: false,
    units: ['repo.code'],
  }), 201);
  if (found?.includes_all_repositories) {
    // Without what it may do, Forgejo answers 200 and changes nothing, so the answer is read.
    const changed = must(`keeping the team ${name} to the source`, await call('PATCH', `/teams/${team.id}`, { name, permission, includes_all_repositories: false, units_map: { 'repo.code': permission } }), 200);
    if (changed.includes_all_repositories !== false) throw new Error(`the team ${name} still has every repository`);
  }
  must(`giving the team ${name} the source`, await call('PUT', `/teams/${team.id}/repos/${site}/${REPOSITORY}`), 204);
  must(`keeping the team ${name} from the content`, await call('DELETE', `/teams/${team.id}/repos/${site}/${CONTENT}`), 204, 404);
  return team;
}

// The OAuth clients, one of each per Forgejo, public, with PKCE only (ADR 0007): the editor's, whose
// one address is the admin host's, and the live preview's, whose one address is the preview's
// sign-in, each as it is at this start, so that a copy whose ports change still signs in. The
// editor's keeps its client ID, which its configuration holds.
async function clients(call) {
  const editor = await keepClient(call, { name: EDITOR_CLIENT_NAME, address: `${adminOrigin}/`, id: known('oauth-client') });
  if (known('oauth-client') !== editor.client_id) remember('oauth-client', editor.client_id);
  writeFileSync(BUILDER_CLIENT, `${editor.client_id}\n`, { mode: 0o600 });
  const preview = await keepClient(call, { name: PREVIEW_CLIENT_NAME, address: `${previewOrigin}${SIGN_IN_PATH}` });
  writeFileSync(PREVIEW_CLIENT, `${preview.client_id}\n`, { mode: 0o600 });
}

// What publishing stands on, which every start makes sure of, so that a site seeded before it
// came gets it with its next start.
async function publishing(call, instancePassword, instanceKey) {
  for (const [name, permission] of Object.entries(TEAMS)) await teamOfTheSource(call, name, permission);
  const made = await call('POST', `/orgs/${site}/repos`, { name: CONTENT, private: true, auto_init: false, default_branch: 'main' });
  must('making the content repository', made, 201, 409);
  await machineAccount(call, {
    name: BUILDER,
    tokenFile: BUILDER_TOKEN,
    scopes: ['write:repository'],
    grant: async () => {
      must('letting the builder read the source', await call('PUT', `/repos/${site}/${REPOSITORY}/collaborators/${BUILDER}`, { permission: 'read' }), 204);
      must('letting the builder write the content', await call('PUT', `/repos/${site}/${CONTENT}/collaborators/${BUILDER}`, { permission: 'write' }), 204);
    },
  });
  // Who is an Admin, and what a private account pushed, Forgejo tells only those who run it: a
  // token of the instance's account that can do nothing but read.
  if (!existsSync(ROLES_TOKEN)) {
    const { sha1 } = must('making the token that reads the roles', await request('/users/konzilo/tokens', { name: `roles-${randomBytes(4).toString('hex')}`, scopes: ['read:organization', 'read:repository'] }, basic('konzilo', instancePassword), totp(instanceKey)), 201);
    writeFileSync(ROLES_TOKEN, `${sha1}\n`, { mode: 0o600 });
  }
  await machineAccount(call, {
    name: READER,
    tokenFile: READ_TOKEN,
    keyFile: 'reader-totp',
    scopes: ['read:repository'],
    grant: async () => must('letting the preview read', await call('PUT', `/repos/${site}/${REPOSITORY}/collaborators/${READER}`, { permission: 'read' }), 204),
  });
  // Who is an Admin, which only an Admin may set the site's mail by, the service asks by a token of
  // the instance's account that can read the teams and nothing else.
  if (!existsSync(SERVICE_ROLES_TOKEN)) {
    const { sha1 } = must('making the token that reads who is an Admin', await request('/users/konzilo/tokens', { name: `service-roles-${randomBytes(4).toString('hex')}`, scopes: ['read:organization'] }, basic('konzilo', instancePassword), totp(instanceKey)), 201);
    writeFileSync(SERVICE_ROLES_TOKEN, `${sha1}\n`, { mode: 0o600 });
  }
  // Who pushed each commit of a form's revisions, which a private account's pushes Forgejo's feed
  // tells only those who run it, the service asks by a token of the instance's account that can do
  // nothing but read (ADR 0074).
  if (!existsSync(SERVICE_PUSHES_TOKEN)) {
    const { sha1 } = must('making the token that reads who pushed what', await request('/users/konzilo/tokens', { name: `service-pushes-${randomBytes(4).toString('hex')}`, scopes: ['read:repository'] }, basic('konzilo', instancePassword), totp(instanceKey)), 201);
    writeFileSync(SERVICE_PUSHES_TOKEN, `${sha1}\n`, { mode: 0o600 });
  }
  // The purge's credential (ADR 0078).
  if (!existsSync(PURGE_TOKEN)) {
    const { sha1 } = must('making the purge\'s token', await request('/users/konzilo/tokens', { name: `purge-${randomBytes(4).toString('hex')}`, scopes: ['write:admin', 'write:repository'] }, basic('konzilo', instancePassword), totp(instanceKey)), 201);
    writeFileSync(PURGE_TOKEN, `${sha1}\n`, { mode: 0o600 });
  }
  // The accounts' credential, which the *Users* page asks to add a colleague (ADR 0008): Forgejo
  // tells even an admin token of an account by its name only with `read:user`.
  if (!existsSync(ACCOUNTS_TOKEN)) {
    const { sha1 } = must('making the accounts\' token', await request('/users/konzilo/tokens', { name: `accounts-${randomBytes(4).toString('hex')}`, scopes: ['write:admin', 'write:organization', 'read:user'] }, basic('konzilo', instancePassword), totp(instanceKey)), 201);
    writeFileSync(ACCOUNTS_TOKEN, `${sha1}\n`, { mode: 0o600 });
  }
  await clients(call);
  await machineAccount(call, {
    name: SERVICE_READER,
    tokenFile: SERVICE_TOKEN,
    scopes: ['read:repository'],
    grant: async () => must('letting the service read', await call('PUT', `/repos/${site}/${REPOSITORY}/collaborators/${SERVICE_READER}`, { permission: 'read' }), 204),
  });
  // The feed reader's account, which writes the posts made from an incoming feed's items, and alone
  // may change them (ADR 0079): a collaborator who may write the source, and no person in a team.
  await machineAccount(call, {
    name: FEED_READER,
    tokenFile: FEED_TOKEN,
    keyFile: 'feed-reader-totp',
    scopes: ['write:repository'],
    grant: async () => must('letting the feed reader write the source', await call('PUT', `/repos/${site}/${REPOSITORY}/collaborators/${FEED_READER}`, { permission: 'write' }), 204),
  });
  // The migrator's account, which saves what the site's migration steps bring forward, as one save
  // at the first build with new code (ADR 0091): a collaborator who may write the source, and no
  // person in a team, whose credential the builder alone holds.
  await machineAccount(call, {
    name: MIGRATOR,
    tokenFile: MIGRATOR_TOKEN,
    scopes: ['write:repository'],
    grant: async () => must('letting the migrator write the source', await call('PUT', `/repos/${site}/${REPOSITORY}/collaborators/${MIGRATOR}`, { permission: 'write' }), 204),
  });
  // The version writer's account, which brings a coming version that has gone out into its post's
  // own source file, as one save after the build that took it out (ADR 0098): a collaborator who
  // may write the source, and no person in a team, whose credential the builder alone holds.
  await machineAccount(call, {
    name: VERSION_WRITER,
    tokenFile: VERSION_WRITER_TOKEN,
    scopes: ['write:repository'],
    grant: async () => must('letting the version writer write the source', await call('PUT', `/repos/${site}/${REPOSITORY}/collaborators/${VERSION_WRITER}`, { permission: 'write' }), 204),
  });
  // Each data source's account, which writes what its source gives, and alone may change it (ADR
  // 0079): one for every source the site description declares at this start, so that a source added
  // later gets its account at the next, a collaborator who may write the source, and no person in a
  // team. The account of a source taken out stays, so that the History still names it.
  const { sources } = readSiteDescription(siteDescriptionFileOf(SITE));
  for (const name of Object.keys(sources)) {
    const account = sourceAccount(name);
    await machineAccount(call, {
      name: account,
      tokenFile: join(SOURCE_TOKENS, sourceTokenFile(name)),
      scopes: ['write:repository'],
      grant: async () => must(`letting the data source ${name} write the source`, await call('PUT', `/repos/${site}/${REPOSITORY}/collaborators/${account}`, { permission: 'write' }), 204),
    });
  }
  // At the service for editors as it is at this start, so that a changed address leaves no hook
  // whose every delivery fails.
  await keepHook(call, `${site}/${REPOSITORY}`, SERVICE_HOOK);
}

// Typesense's keys (ADR 0053): its admin key, which the builder indexes with, and the site's
// search key, which searches the site's collection alone and which each build makes the route's
// scoped key from. Each is made once. Typesense reads its admin key from the configuration
// written here, never from the environment (ADR 0005), and starts after the seed, so it takes
// the one written at this start.
function searchKeys() {
  for (const file of [SEARCH_ADMIN_KEY, SEARCH_KEY]) {
    if (!existsSync(file)) writeFileSync(file, `${randomBytes(24).toString('base64url')}\n`, { mode: 0o600 });
  }
  writeFileSync(TYPESENSE_CONFIG, `[server]\napi-key = ${readFileSync(SEARCH_ADMIN_KEY, 'utf8').trim()}\n`, { mode: 0o600 });
}

// The local copy's people (src/people.js), which every start makes sure of, so that a copy seeded
// before gains those added since, and none of whom stops a start; first, at the start after a
// scrubbed import, every person the archive brought is let in. The key of the account
// `KONZILO_ACCOUNT` named at the first start is `account-totp`, which the `code` command reads
// without a name, and `account-name` says whose it is, so that a later change of the setting
// never gives one person another's key.
async function people(call, listed) {
  const account = known(ACCOUNT_NAME) ?? (local ? process.env.KONZILO_ACCOUNT : undefined);
  if (account && !known(ACCOUNT_NAME)) remember(ACCOUNT_NAME, account);
  // After a scrubbed import no one has a password or a second factor (src/imported-people.js).
  if (known(SCRUBBED_IMPORT) !== null) {
    await letImportedPeopleIn({
      call,
      local,
      forgejo: FORGEJO,
      passwordOf,
      enrol: (name, password) => enrolSecondFactor({ forgejo: FORGEJO }, name, password),
      known,
      remember,
      account,
      log: (line) => console.log(line),
    });
    rmSync(join(STATE, SCRUBBED_IMPORT_MAILED), { force: true });
    rmSync(join(STATE, SCRUBBED_IMPORT));
  }
  // A server's people are its Admins' to add, on the Users page.
  if (!local) return;
  await seedPeople(listed, {
    call,
    teams: must('listing the teams', await call('GET', `/orgs/${site}/teams`), 200),
    enrol: (name, password) => enrolSecondFactor({ forgejo: FORGEJO }, name, password),
    known,
    remember,
    passwordOf,
    account,
    log: (line) => console.log(line),
  });
}

// A person's password: from a secret of their own where one is mounted, else from the one they
// share (src/people.js).
function passwordOf(name) {
  const file = passwordFilesOf(name).find((one) => existsSync(join(SECRETS, one)));
  if (!file) throw new Error(`no password for ${name}: neither ${passwordFilesOf(name).map((one) => join(SECRETS, one)).join(' nor ')} is there`);
  return secret(file);
}

async function main() {
  // The machine accounts, the instance's and the site's organisation are no one's to take. A
  // server's settings list no one.
  const listed = local ? peopleOf(process.env, { taken: [...CORE_ACCOUNTS, site] }) : [];
  writeFileSync(SEEDED_PEOPLE, `${JSON.stringify(listed.map(({ name }) => name))}\n`, { mode: 0o600 });
  searchKeys();
  const instancePassword = secret('instance-password');
  const instanceKey = await enrol('konzilo', instancePassword, 'instance-totp');
  const token = await instanceToken(instancePassword, instanceKey);
  const call = api(token);
  const first = !known('seeded');

  if (first) {
    must('making the organisation', await call('POST', '/orgs', {
      username: site,
      visibility: 'private',
      repo_admin_change_team_access: false,
    }), 201, 422);

    const made = await call('POST', `/orgs/${site}/repos`, { name: REPOSITORY, private: true, auto_init: false, default_branch: 'main' });
    must('making the repository', made, 201, 409);
    const branches = must('listing the branches', await call('GET', `/repos/${site}/${REPOSITORY}/branches`), 200);
    if (branches.length === 0) {
      if (local) await pushSource(token, demoContent(), 'Start with the demo content');
      else await pushSource(token, [], 'Start the site');
    }
  }
  // What nobody may do to the source's branches and tags, before anything else is read of them. Of
  // `main` in a site that has run, the purge's program makes sure, once an update has passed.
  await keepSource(call, `${site}/${REPOSITORY}`, { isNew: first });
  // Every original in LFS, which a source seeded before a folder of them was added lacks.
  await keepLfsAttributes(call, `${site}/${REPOSITORY}`);

  // The teams have write access and never ownership, so that no customer reaches webhooks or
  // settings (ADR 0008), and publishing makes sure of them before anyone is put in one.
  await publishing(call, instancePassword, instanceKey);
  await people(call, listed);
  if (first) remember('seeded', new Date().toISOString());
}

await main();
console.log('seed: done');
