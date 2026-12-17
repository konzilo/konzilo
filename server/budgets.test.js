// The budgets of a site on a server of its own (ADR 0005): a site installed by the line that installs
// a site, compose/konzilo-install.sh, from a release of this checkout the test makes, as
// server/site.test.js installs one, on a throwaway server of the one type the budgets were set on,
// compose/budgets.json says which, with fresh names in a test zone; its source given the demo
// content, as a local copy's seed gives it, and, where KONZILO_TEST_ARTICLES says so, as at a
// release, 1,000 articles of the test's own beside it, each with an image of its own made by code
// (server/lib/content.js). It measures four budgets, each against its limit for that content, and
// fails on each that is broken, naming the budget, the measure and the limit (scripts/budgets.js):
//
//   the start              from every container of the site stopped, as after the server restarts,
//                          until `docker compose up --wait` has every one up and the public host's
//                          start page answers, on the server; the median of three
//   the idle memory        what the site's containers hold together a minute after the last start,
//                          with nothing asked of them, as `docker stats` says it, the median of three
//   the save to the        from a save of an article, a commit by Forgejo's API, as the editor
//   public page            saves, until its public page shows it, here; the median of three
//   the first byte of a    the time to the first byte of the article's page over a new HTTPS
//   page                   connection, on the server, once the idle memory is measured, with
//                          nothing else asked of it; the median of 21
//
// and reports each beside its limit. The type is never another: where no location has room for it,
// the test waits and asks again, half an hour at most, and then fails (server/lib/lab.js). It
// removes the server and its names whatever happened.
//
//   npm run server                                  with server/site.test.js, the demo content
//   KONZILO_TEST_ARTICLES=1000 npm run server       at a release (docs/agents/release.md)
//
// with the environment server/site.test.js says, KONZILO_TEST_CA=production among it at a release.

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { appendFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { ask as askWith, standInMail } from '../acceptance/lib/own-server.js';
import { brokenBudget, budgetReport, readBudgets, serverBudgets } from '../scripts/budgets.js';
import { budgetContent } from './lib/content.js';
import { labFrom, made as makings } from './lib/lab.js';
import { compose, COMPOSE, install, PLACES, upload } from './lib/prepare.js';
import { makeReleases } from './lib/release.js';
import { remoteServer } from './lib/remote.js';
import { siteRepository } from './lib/site-repository.js';

const core = fileURLToPath(new URL('../', import.meta.url));
const wait = (ms) => new Promise((go) => setTimeout(go, ms));
const median = (values) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];

// The budgets of the content measured, and the server type they were set on.
const wanted = serverBudgets(readBudgets(), process.env);

// The CA, and the roots its certificates are checked against, as server/site.test.js has them.
const PRODUCTION = process.env.KONZILO_TEST_CA === 'production';
const CA = PRODUCTION ? 'https://acme-v02.api.letsencrypt.org/directory' : 'https://acme-staging-v02.api.letsencrypt.org/directory';
const ROOTS = PRODUCTION ? [] : readdirSync(join(core, 'server/roots/letsencrypt-staging')).sort().map((file) => join(core, 'server/roots/letsencrypt-staging', file));
const TRUSTED = PRODUCTION ? undefined : ROOTS.map((file) => readFileSync(file, 'utf8'));
// What curl on the server checks a certificate against.
const CURL_ROOTS = PRODUCTION ? '' : `--cacert ${PLACES.test}/certificate-roots.pem`;

const THIS = JSON.parse(readFileSync(join(core, 'package.json'), 'utf8')).version;
const SITE = 'site';
const ADMIN = { login: 'adam', name: 'Adam Admin', email: 'adam@example.org' };
// Where the server keeps the content the test pushes, outside the site's folder, readable by the
// containers' user.
const CONTENT = '/var/tmp/konzilo-budget-content';

const ask = async (options, tries = 3) => {
  try {
    return await askWith({ ca: TRUSTED, ...options });
  } catch (error) {
    if (tries <= 1 || !['ENOTFOUND', 'EAI_AGAIN'].includes(error.code)) throw error;
    await wait(5000);
    return ask(options, tries - 1);
  }
};

// Pushes the content in CONTENT to the site's source repository, in one commit, as the seed pushes a
// local copy's demo content: from a container of the seed's own, in the web server's network, with
// the instance's credential, each original by Git LFS, at the address an LFS answer names, which
// the CA's roots the server's settings name are checked against. It says the commit.
const PUSH = [
  'set -e',
  'export HOME=/tmp/home GIT_TERMINAL_PROMPT=0',
  'mkdir -p "$HOME"',
  'if [ -n "${KONZILO_CERTIFICATE_ROOTS:-}" ]; then export GIT_SSL_CAINFO="$KONZILO_CERTIFICATE_ROOTS" GIT_SSL_CAPATH=/etc/ssl/certs; fi',
  'export GIT_CONFIG_COUNT=4 GIT_CONFIG_KEY_0=http.extraHeader GIT_CONFIG_KEY_1=user.name GIT_CONFIG_VALUE_1=Konzilo GIT_CONFIG_KEY_2=user.email GIT_CONFIG_VALUE_2=konzilo@localhost.invalid GIT_CONFIG_KEY_3=advice.ignoredHook GIT_CONFIG_VALUE_3=false',
  'GIT_CONFIG_VALUE_0="Authorization: Basic $(printf \'konzilo:%s\' "$(cat /state/instance-token)" | base64 -w0)"',
  'export GIT_CONFIG_VALUE_0',
  `git clone --quiet http://forgejo:3000/${SITE}/source.git /tmp/source`,
  'cd /tmp/source',
  'git lfs install --local --skip-repo >/dev/null',
  'cp -R /content/. .',
  'git add --all',
  'git commit --quiet --message="Add the content the budgets are measured against"',
  // Hooks cannot run from a noexec temporary folder, so LFS is pushed by name.
  'git lfs push --all origin main >/dev/null',
  'git push --quiet origin main',
  'git rev-parse HEAD',
].join('\n');

describe(`the budgets of a site on a server of its own, with ${wanted.content}`, () => {
  const keys = mkdtempSync(join(tmpdir(), 'konzilo-budgets-test-'));
  const log = process.env.KONZILO_TEST_LOG || join(tmpdir(), `konzilo-budgets-test-${process.pid}.log`);
  const say = (line) => {
    appendFileSync(log, `\n# ${new Date().toISOString()} ${line}\n`);
    console.log(`budgets: ${line}`);
  };
  let lab;
  let making;
  let remote;
  let server;
  let releases;
  let repository;
  let tunnelBack;
  let names;
  let token;
  // The content's articles, each { path, title, address }, and the one the saves change.
  let articles;
  let saved;
  const site = PLACES.site;
  const measured = {};

  const api = async (method, path, body) => {
    const answer = await ask({ name: names.git, path: `/api/v1${path}`, method, headers: { authorization: `token ${token}`, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
    if (answer.status >= 400) throw new Error(`${method} ${path}: ${answer.status} ${answer.body.slice(0, 300)}`);
    return answer.body ? JSON.parse(answer.body) : null;
  };
  const until = async (what, look, within = 120_000, every = 2000) => {
    const deadline = Date.now() + within;
    for (;;) {
      let found;
      try {
        found = await look();
      } catch (error) {
        if (Date.now() > deadline) throw error;
      }
      if (found) return found;
      if (Date.now() > deadline) assert.fail(`no ${what} within ${within / 1000} s`);
      await wait(every);
    }
  };
  // The record of the last build, as the builder keeps it, and a build of `commit`, once recorded.
  const published = async () => JSON.parse(await compose(remote, site, 'exec -T builder cat /control/published.json', { quiet: true }));
  const built = async (commit, within = 900_000) => {
    const record = await until(`a build of ${commit}`, async () => {
      const last = await published();
      return last.source === commit && last;
    }, within, 5000);
    assert.equal(record.outcome, 'live', JSON.stringify(record));
    return record;
  };
  // Asks the public host for `path` on the server itself, as curl on its loopback, with `format`,
  // curl's --write-out, once for each of `times`: what curl wrote, a line each.
  const onServer = (path, format, times = 1) => remote.run(`for n in $(seq ${times}); do curl -s -o /dev/null --compressed ${CURL_ROOTS} --resolve ${names.site}:443:127.0.0.1 -w '${format}\\n' https://${names.site}${path}; done`, { quiet: true });
  // The memory each of the site's containers holds, as `docker stats` says it, in MiB, but the test's
  // own stand-in SMTP server's: { total, each }.
  const memory = async () => {
    const said = await remote.run(`docker stats --no-stream --format '{{.Name}}\\t{{.MemUsage}}' $(docker ps -q --filter label=com.docker.compose.project=${SITE})`, { quiet: true });
    const UNITS = { B: 1 / 1024 ** 2, KiB: 1 / 1024, kB: 1000 / 1024 ** 2, MiB: 1, MB: 1e6 / 1024 ** 2, GiB: 1024, GB: 1e9 / 1024 ** 2 };
    const each = Object.fromEntries(said.trim().split('\n').filter((line) => !line.startsWith(`${SITE}-stand-in-mail-`)).map((line) => {
      const [name, usage] = line.split('\t');
      const [, value, unit] = /^([\d.]+)\s*([A-Za-z]+)/.exec(usage) ?? assert.fail(`docker stats said ${line}`);
      return [name, Number(value) * (UNITS[unit] ?? assert.fail(`docker stats said ${line}`))];
    }));
    return { total: Object.values(each).reduce((sum, value) => sum + value, 0), each };
  };
  const holds = (key) => {
    const broken = brokenBudget(key, measured[key], wanted.limits);
    assert.ok(broken === null, broken);
  };

  let removed = null;
  const removeAll = () => {
    removed ??= (async () => {
      tunnelBack?.close();
      try {
        await making?.remove();
      } finally {
        repository?.remove();
        releases?.remove();
      }
      rmSync(keys, { recursive: true, force: true });
    })();
    return removed;
  };
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.once(signal, () => removeAll().finally(() => process.exit(1)));
  }

  before(async () => {
    if (process.env.KONZILO_TEST_SERVERS !== wanted.servers) throw new Error(`the budgets were set on ${wanted.servers}'s ${wanted.type} (compose/budgets.json), which KONZILO_TEST_SERVERS=${wanted.servers} makes, not ${process.env.KONZILO_TEST_SERVERS || 'none'}`);
    lab = labFrom(process.env);
    say(`the log is ${log}; making ${lab.label} below ${lab.names.zone}, ${wanted.type} alone, with ${PRODUCTION ? 'Let\'s Encrypt\'s production' : 'Let\'s Encrypt\'s staging'} CA, and ${wanted.content}`);
    making = makings(lab, { log: say });
    // The release, which the line installs the site from; the scan is server/site.test.js's.
    releases = await makeReleases({ core, name: `konzilo-server-test-${lab.label}`, versions: [{ version: THIS, scan: false }], say });
    repository = await siteRepository({
      core,
      name: SITE,
      releases: pathToFileURL(releases.releases).href,
      tag: `v${THIS}`,
      files: { 'server-test.yaml': ['services:', ...standInMail(), ''].join('\n') },
      message: 'Add the server test\'s stand-in SMTP server',
    });
    say(`writing ${wanted.content} as source files`);
    mkdirSync(join(keys, 'content'));
    ({ articles } = await budgetContent({ site: repository.work, articles: wanted.articles, into: join(keys, 'content') }));
    [saved] = articles;
    const zone = `${lab.label}.${lab.names.zone}`;
    names = { site: zone, www: `www.${zone}`, admin: `cms.${zone}`, git: `git.cms.${zone}`, preview: `preview.cms.${zone}` };

    execFileSync('ssh-keygen', ['-q', '-t', 'ed25519', '-N', '', '-C', `${lab.label}-key`, '-f', join(keys, 'key')]);
    server = await making.server(lab.label, readFileSync(join(keys, 'key.pub'), 'utf8').trim(), { ipv6: false, type: wanted.type });
    assert.equal(server.type, wanted.type);
    await making.point(Object.values(names), server.ipv4);
    remote = remoteServer({ address: server.ipv4, key: join(keys, 'key'), knownHosts: join(keys, 'known_hosts'), log });
    await remote.reachable();
    await remote.run(`mkdir -p -m 0700 ${PLACES.test}`, { quiet: true });
    if (ROOTS.length > 0) await remote.write(`${PLACES.test}/certificate-roots.pem`, TRUSTED.join('\n'));
    tunnelBack = await remote.reverse({ [releases.port]: releases.port, [repository.port]: repository.port });
    say('waiting for the zone\'s servers to answer with the names');
    await making.served();
    say(`installing the site, which pins ${THIS}, by the line`);
    const installed = await install(remote, core, [
      '--repository', repository.address,
      '--public-host', names.site,
      '--admin-host', names.admin,
      '--certificate-email', `${lab.label}@${lab.names.zone}`,
      '--certificate-ca', CA,
      ...(ROOTS.length > 0 ? ['--certificate-roots', `${PLACES.test}/certificate-roots.pem`] : []),
      '--smtp', 'stand-in-mail:1025',
      '--smtp-protocol', 'smtp',
      '--mail-from', `konzilo@${names.site}`,
      '--first-admin-username', ADMIN.login,
      '--first-admin-name', ADMIN.name,
      '--first-admin-email', ADMIN.email,
      '--backup', 'none',
      '--setting', 'COMPOSE_FILE=compose.yaml:vendor/konzilo/compose/server.yaml:server-test.yaml',
    ]);
    assert.equal(installed.status, 0, installed.said);
    token = (await compose(remote, site, 'run --rm --no-deps --entrypoint cat code /state/instance-token', { quiet: true })).trim();
    say('waiting for the certificates');
    for (const name of Object.values(names)) await until(`a certificate for ${name}`, async () => (await ask({ name, path: name === names.git ? '/api/healthz' : '/' })).status > 0, 600_000, 5000);

    say(`pushing ${wanted.content}, ${articles.length.toLocaleString('en-GB')} articles in all`);
    await upload(remote, join(keys, 'content'), ['.'], CONTENT);
    await remote.run(`chmod -R a+rX ${CONTENT}`, { quiet: true });
    const pushed = Date.now();
    const commit = (await compose(remote, site, `run --rm --no-deps -T --volume ${CONTENT}:/content:ro --entrypoint sh seed -s`, { input: PUSH })).trim().split('\n').at(-1);
    assert.match(commit, /^[0-9a-f]{40}$/);
    say(`waiting for the first build of ${commit.slice(0, 8)}`);
    await built(commit, 10_800_000);
    say(`the first build with ${wanted.content} was public ${((Date.now() - pushed) / 60_000).toFixed(1)} min after the push`);
    // What a release holds on the disk, which ADR 0005 records beside the budgets.
    const release = await compose(remote, site, 'exec -T builder sh -c \'du -sm "$(ls -d /public/releases/*/ | sort | tail -1)"\'', { quiet: true }).then((said) => `${said.trim().split(/\s/)[0]} MiB`, (error) => `what du could not say: ${error.message.split('\n')[0]}`);
    say(`its release holds ${release} on the disk`);
    await until(`${saved.address} on the public site`, async () => (await ask({ name: names.site, path: saved.address })).status === 200, 300_000, 3000);
  }, { timeout: 14_400_000 });

  after(async () => {
    try {
      for (const line of budgetReport(measured, wanted.limits)) say(`${line}${server ? `, with ${wanted.content}, on ${server.type} at ${server.location}` : ''}`);
      if (remote) await compose(remote, site, 'logs --no-color', { quiet: true }).then((said) => appendFileSync(log, `\n# Compose's logs\n${said}`), () => {});
    } finally {
      const failed = await removeAll().then(() => null, (error) => error);
      if (lab) {
        await lab.servers.remove({ name: lab.label });
        assert.deepEqual((await lab.servers.list(lab.labels)).filter(({ name }) => name === lab.label), [], 'no server of the run left');
      }
      if (failed) throw failed;
      say('removed the server and its names');
    }
  }, { timeout: 600_000 });

  test('holds the save to the public page to its budget', async () => {
    const times = [];
    for (let n = 1; n <= 3; n += 1) {
      const marker = `Saved by the measure ${n} of ${lab.label}.`;
      const { sha, content } = await api('GET', `/repos/${SITE}/source/contents/${saved.path}?ref=main`);
      const text = `${Buffer.from(content, 'base64').toString('utf8').trimEnd()}\n\n${marker}\n`;
      const begun = performance.now();
      const { commit } = await api('POST', `/repos/${SITE}/source/contents`, { branch: 'main', message: `Save ${n} of the budgets' measure`, files: [{ operation: 'update', path: saved.path, sha, content: Buffer.from(text).toString('base64') }] });
      await until(`save ${n} on the public site`, async () => (await ask({ name: names.site, path: saved.address })).body.includes(marker), 900_000, 500);
      times.push((performance.now() - begun) / 1000);
      say(`save ${n} was on the public page after ${times.at(-1).toFixed(1)} s`);
      // Its build recorded, before the next save.
      await built(commit.sha);
    }
    measured.saveToPublicPage = median(times);
    holds('saveToPublicPage');
  }, { timeout: 3_600_000 });

  test('holds the start to its budget', async () => {
    const services = (await compose(remote, site, 'ps --services', { quiet: true })).trim().split('\n').filter((service) => service !== 'stand-in-mail');
    const times = [];
    for (let n = 1; n <= 3; n += 1) {
      await compose(remote, site, `stop ${services.join(' ')}`);
      const milliseconds = await remote.run([
        `cd ${site}`,
        'begun=$(date +%s%N)',
        `${COMPOSE} up --wait --wait-timeout 1200 >/dev/null`,
        `until [ "$(curl -s -o /dev/null ${CURL_ROOTS} --resolve ${names.site}:443:127.0.0.1 -w '%{http_code}' https://${names.site}/)" = 200 ]; do sleep 0.2; done`,
        'echo $(( ($(date +%s%N) - begun) / 1000000 ))',
      ].join('\n'));
      times.push(Number(milliseconds.trim().split('\n').at(-1)) / 1000);
      say(`start ${n}: the site was up in ${times.at(-1).toFixed(1)} s`);
    }
    measured.start = median(times);
    holds('start');
  }, { timeout: 3_600_000 });

  test('holds the idle memory to its budget', async () => {
    await wait(60_000);
    const samples = [];
    for (let n = 0; n < 3; n += 1) {
      if (n > 0) await wait(10_000);
      samples.push(await memory());
    }
    const middle = samples.find(({ total }) => total === median(samples.map((one) => one.total)));
    say(`the idle memory: ${Object.entries(middle.each).sort(([, a], [, b]) => b - a).map(([name, mib]) => `${name} ${mib.toFixed(0)}`).join(', ')} MiB`);
    measured.idleMemory = middle.total;
    holds('idleMemory');
  }, { timeout: 600_000 });

  // Last, once the site has been left alone a while, so that no work a save left behind moves it.
  test('holds the first byte of a page to its budget', async () => {
    const times = (await onServer(saved.address, '%{http_code} %{time_starttransfer}', 21)).trim().split('\n').map((line) => {
      const [status, seconds] = line.split(' ');
      assert.equal(status, '200', line);
      return Number(seconds) * 1000;
    });
    say(`the first byte of ${saved.address} on the server: ${times.map((ms) => ms.toFixed(1)).join(', ')} ms`);
    measured.firstByte = median(times);
    holds('firstByte');
  });
});
