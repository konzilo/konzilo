// A site on a server of its own (ADR 0002): the core's `compose.yaml` and its server overlay,
// `compose/server.yaml`, read as Compose merges them with a server's settings, so that a slip shows
// in a second rather than on a server. Every origin is https:// and the settings' names, the web
// server answers on 80 and 443 on every address, Forgejo's cookies are `__Host-` and `Secure`
// (ADR 0004), the builder alone is told of launch, the accounts' program alone of the first Admin,
// and nothing starts before the settings' checker has taken them. Real Compose merges them in the
// acceptance suite's own-server.test.js, and the server test on a server.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { parse, YAMLSeq } from 'yaml';

import { SERVER_SETTINGS } from '../src/server-settings.js';

const read = (path) => readFileSync(fileURLToPath(new URL(`../${path}`, import.meta.url)), 'utf8');

// A sequence the overlay marks `!override`, which takes the place of the core's, as Compose has it.
class Overridden extends YAMLSeq {
  toJSON(key, context) {
    return { override: super.toJSON(key, context) };
  }
}
const OVERRIDE = { tag: '!override', collection: 'seq', nodeClass: Overridden, resolve: (seq) => Object.assign(new Overridden(seq.schema), { items: seq.items }) };
const yaml = (path) => parse(read(path), { merge: true, customTags: [OVERRIDE] });

// `over` merged into `under` as Compose merges a file given after another: a mapping key by key, a
// sequence after the other's, but one marked `!override` and a command, which take its place, and
// anything else in its place.
const REPLACED = new Set(['command', 'entrypoint', 'test']);
const merged = (under, over, key = null) => {
  if (over?.override) return over.override;
  if (Array.isArray(under) && Array.isArray(over)) return REPLACED.has(key) ? over : [...under, ...over];
  if (under && over && typeof under === 'object' && typeof over === 'object' && !Array.isArray(under) && !Array.isArray(over)) {
    const out = { ...under };
    for (const [name, value] of Object.entries(over)) out[name] = Object.hasOwn(under, name) ? merged(under[name], value, name) : (value?.override ?? value);
    return out;
  }
  return over;
};

// `text` with each `${NAME}`, `${NAME:-default}`, `${NAME-default}` and `${NAME:+other}` put in from
// `environment`, a default within a default too.
const put = (text, environment) => {
  let out = '';
  for (let at = 0; at < text.length;) {
    if (text.startsWith('$$', at)) {
      out += '$';
      at += 2;
    } else if (text.startsWith('${', at)) {
      let depth = 0;
      let end = at;
      for (; end < text.length; end += 1) {
        if (text.startsWith('${', end)) depth += 1;
        else if (text[end] === '}' && (depth -= 1) === 0) break;
      }
      const [, name, colon, sign, fallback] = /^([A-Za-z_][A-Za-z0-9_]*)(?:(:?)([-?+])([\s\S]*))?$/.exec(text.slice(at + 2, end));
      const value = environment[name];
      const missing = value === undefined || (colon === ':' && value === '');
      if (sign === '+') out += missing ? '' : put(fallback, environment);
      else out += sign === '-' && missing ? put(fallback, environment) : value ?? '';
      at = end + 1;
    } else {
      out += text[at];
      at += 1;
    }
  }
  return out;
};
const resolvedWith = (value, environment) => {
  if (typeof value === 'string') return put(value, environment);
  if (Array.isArray(value)) return value.map((one) => resolvedWith(one, environment));
  if (value !== null && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, one]) => [key, resolvedWith(one, environment)]));
  return value;
};

// A site's `.env` as new-site writes it, a local copy's, and a server's settings after it.
const SITE_ENV = {
  KONZILO_SITE: 'acme',
  KONZILO_CORE: '/srv/konzilo/core',
  KONZILO_PORT_SITE: '20001',
  KONZILO_PORT_ADMIN: '20002',
  KONZILO_PORT_GIT: '20003',
  KONZILO_PORT_PREVIEW: '20004',
  KONZILO_PORT_MAIL: '20005',
  KONZILO_ACCOUNT: 'anna',
  COMPOSE_PROFILES: 'local-mailbox',
  KONZILO_FORGEJO_MAIL: 'true',
  KONZILO_FORGEJO_MAIL_PROTOCOL: 'smtp',
  KONZILO_FORGEJO_SMTP_ADDR: 'mailbox',
  KONZILO_FORGEJO_SMTP_PORT: '1025',
};
const SERVER_ENV = {
  KONZILO_PORT_MAIL: '',
  COMPOSE_PROFILES: '',
  KONZILO_SECRETS: '/srv/konzilo/secrets',
  KONZILO_PUBLIC_HOST: 'example.org',
  KONZILO_ADMIN_HOST: 'cms.example.org',
  KONZILO_CERTIFICATE_EMAIL: 'web@example.org',
  KONZILO_FORGEJO_SMTP_ADDR: 'smtp.example.net',
  KONZILO_FORGEJO_SMTP_PORT: '587',
  KONZILO_FORGEJO_MAIL_PROTOCOL: 'smtp+starttls',
  KONZILO_FIRST_ADMIN_USERNAME: 'adam',
  KONZILO_FIRST_ADMIN_NAME: 'Adam Admin',
  KONZILO_FIRST_ADMIN_EMAIL: 'adam@example.org',
};
const server = (settings = {}) => resolvedWith(merged(yaml('compose/compose.yaml'), yaml('compose/server.yaml')), { ...SITE_ENV, ...SERVER_ENV, ...settings });

// Where a browser reaches each host on the server, by the host it names, as each service is told it.
const NAMES = { site: 'example.org', admin: 'cms.example.org', git: 'git.cms.example.org', preview: 'preview.cms.example.org' };
const ORIGINS = {
  forgejo: { FORGEJO__server__ROOT_URL: 'git', FORGEJO__cors__ALLOW_DOMAIN: 'admin' },
  'forgejo-init': { FORGEJO__server__ROOT_URL: 'git', FORGEJO__cors__ALLOW_DOMAIN: 'admin', KONZILO_ADMIN_ORIGIN: 'admin' },
  web: { KONZILO_FORGEJO_ORIGIN: 'git', KONZILO_PREVIEW_ORIGIN: 'preview', KONZILO_ADMIN_ORIGIN: 'admin' },
  seed: { KONZILO_FORGEJO_ORIGIN: 'git', KONZILO_ADMIN_ORIGIN: 'admin', KONZILO_PREVIEW_ORIGIN: 'preview' },
  builder: { KONZILO_ORIGIN: 'site', KONZILO_SITE_ORIGIN: 'site', KONZILO_ADMIN_ORIGIN: 'admin', KONZILO_FORGEJO_ORIGIN: 'git', KONZILO_PREVIEW_ORIGIN: 'preview' },
  trial: { KONZILO_ORIGIN: 'site', KONZILO_SITE_ORIGIN: 'site', KONZILO_ADMIN_ORIGIN: 'admin', KONZILO_FORGEJO_ORIGIN: 'git', KONZILO_PREVIEW_ORIGIN: 'preview' },
  editors: { KONZILO_PREVIEW_ORIGIN: 'preview', KONZILO_SITE_ORIGIN: 'site' },
  visitors: { KONZILO_SITE_ORIGIN: 'site' },
  preview: { KONZILO_SITE_ORIGIN: 'site', KONZILO_ADMIN_ORIGIN: 'admin', KONZILO_FORGEJO_ORIGIN: 'git', KONZILO_PREVIEW_ORIGIN: 'preview' },
};

test('gives every program its origins as https:// and the settings\' names, and none on a local name', () => {
  const { services } = server();
  for (const [service, origins] of Object.entries(ORIGINS)) {
    for (const [variable, host] of Object.entries(origins)) {
      assert.equal(services[service].environment[variable], `https://${NAMES[host]}${variable === 'FORGEJO__server__ROOT_URL' ? '/' : ''}`, `${service} ${variable}`);
    }
    // The CA's address is none of the site's.
    for (const [variable, value] of Object.entries(services[service].environment)) {
      if (/^https?:\/\//.test(value) && variable !== 'KONZILO_CERTIFICATE_CA') assert.ok(Object.hasOwn(origins, variable), `${service} ${variable} is listed`);
    }
  }
  for (const [name, { environment }] of Object.entries(services)) assert.doesNotMatch(JSON.stringify(environment ?? {}), /http:\/\/(localhost|127\.0\.0\.1|\[::1\])\b/, `no local origin in ${name}`);
  assert.equal(services.editors.environment.KONZILO_LOCAL_MAILBOX, '', 'and no local mailbox');
});

test('publishes the web server on the ports 80 and 443, and 443 over UDP, on every address, and nothing else', () => {
  const { services } = server();
  assert.deepEqual(services.web.ports, ['80:80', '443:443', '443:443/udp']);
  // The mailbox and a developer's dev server run only by a profile a server never names.
  for (const [name, service] of Object.entries(services)) if (!['web', 'mailbox', 'develop'].includes(name)) assert.equal(service.ports, undefined, name);
});

test('addresses each host by its name, with a certificate from the CA the settings name, and answers for the site\'s names alone', () => {
  const { environment } = server().services.web;
  assert.equal(environment.KONZILO_WEB_HTTPS, 'on');
  assert.deepEqual([environment.KONZILO_HOST_SITE, environment.KONZILO_HOST_ADMIN, environment.KONZILO_HOST_GIT, environment.KONZILO_HOST_PREVIEW], [NAMES.site, NAMES.admin, NAMES.git, NAMES.preview]);
  for (const host of ['SITE', 'ADMIN', 'GIT', 'PREVIEW']) assert.equal(environment[`KONZILO_PORT_${host}`], '443', host);
  assert.equal(environment.KONZILO_REDIRECT_HOSTS, 'www.example.org');
  assert.equal(environment.KONZILO_WEB_HOSTS.split(/\s+/).filter(Boolean).join(' '), 'example.org www.example.org cms.example.org git.cms.example.org preview.cms.example.org');
  assert.equal(environment.KONZILO_CERTIFICATE_EMAIL, 'web@example.org');
  assert.equal(environment.KONZILO_CERTIFICATE_CA, 'https://acme-v02.api.letsencrypt.org/directory', 'Let\'s Encrypt\'s unless another is set');
  assert.equal(server({ KONZILO_CERTIFICATE_CA: 'https://acme-staging-v02.api.letsencrypt.org/directory' }).services.web.environment.KONZILO_CERTIFICATE_CA, 'https://acme-staging-v02.api.letsencrypt.org/directory');
  // The bare domain leading to www, by the setting; and no name leading anywhere, set empty.
  const reversed = server({ KONZILO_PUBLIC_HOST: 'www.example.org', KONZILO_REDIRECT_HOSTS: 'example.org' }).services.web.environment;
  assert.deepEqual([reversed.KONZILO_HOST_SITE, reversed.KONZILO_REDIRECT_HOSTS], ['www.example.org', 'example.org']);
  assert.equal(server({ KONZILO_REDIRECT_HOSTS: '' }).services.web.environment.KONZILO_REDIRECT_HOSTS, '');
  // Its health on the loopback, over HTTP, which needs no certificate.
  assert.match(server().services.web.healthcheck.test.join(' '), /^CMD-SHELL wget -q -O \/dev\/null http:\/\/127\.0\.0\.1:2080\/ && wget -q -O \/dev\/null http:\/\/127\.0\.0\.1:2080\/api\/healthz$/);
});

// The programs that share the web server's network, and `purge`, reach Forgejo where an LFS answer
// names it, its public name, at the web server, without leaving the server (ADR 0005).
test('names the web server by Forgejo\'s public name in the site\'s own network, and by no local name', () => {
  const { services } = server();
  assert.deepEqual(services.web.networks.default, { aliases: ['git.cms.example.org'] });
  for (const service of ['seed', 'builder', 'preview']) assert.equal(services[service].network_mode, 'service:web', service);
});

test('gives Forgejo\'s session and remember cookies `__Host-` names, sent over HTTPS alone, and leaves the CSRF cookie\'s name', () => {
  for (const service of ['forgejo', 'forgejo-init']) {
    const { environment } = server().services[service];
    assert.equal(environment.FORGEJO__session__COOKIE_NAME, '__Host-forgejo_session', service);
    assert.equal(environment.FORGEJO__security__COOKIE_REMEMBER_NAME, '__Host-forgejo_remember', service);
    assert.equal(environment.FORGEJO__session__COOKIE_SECURE, 'true', service);
    assert.equal(environment.FORGEJO__security__CSRF_COOKIE_NAME, 'acme_csrf', service);
  }
});

test('tells the builder, and the trial of an update that builds beside it, that the site is launched, and the accounts\' program alone who the first Admin is', () => {
  const { services } = server({ KONZILO_LAUNCHED: '1' });
  assert.equal(services.builder.environment.KONZILO_LAUNCHED, '1');
  assert.equal(server().services.builder.environment.KONZILO_LAUNCHED, '');
  assert.equal(services.trial.environment.KONZILO_LAUNCHED, '1');
  assert.deepEqual(
    [services.accounts.environment.KONZILO_FIRST_ADMIN_USERNAME, services.accounts.environment.KONZILO_FIRST_ADMIN_NAME, services.accounts.environment.KONZILO_FIRST_ADMIN_EMAIL],
    ['adam', 'Adam Admin', 'adam@example.org'],
  );
  for (const [name, service] of Object.entries(services)) {
    if (name === 'settings') continue;
    const names = Object.keys(service.environment ?? {});
    if (!['builder', 'trial'].includes(name)) assert.ok(!names.includes('KONZILO_LAUNCHED'), name);
    if (name !== 'accounts') assert.ok(!names.some((one) => one.startsWith('KONZILO_FIRST_ADMIN_')), name);
  }
});

test('starts nothing before the settings\' checker has taken them, which runs alone with no network', () => {
  const { services } = server();
  const { settings } = services;
  assert.equal(settings.network_mode, 'none');
  assert.equal(settings.restart, 'no');
  assert.deepEqual(settings.command, ['node', '/konzilo/bin/konzilo-server-settings.js']);
  assert.equal(settings.read_only, true);
  assert.deepEqual(settings.cap_drop, ['ALL']);
  assert.deepEqual(Object.keys(settings.environment).sort(), [...SERVER_SETTINGS].sort(), 'every setting it checks, and no other');
  // The site's folder, and the server's secrets, the file of Forgejo's SMTP password and the
  // backup's files of secrets, each read-only and as it is, never made where it is missing, by
  // which it finds whether any lies within the site's folder.
  const kept = (source, target) => ({ type: 'bind', source, target, read_only: true, bind: { create_host_path: false } });
  const BACKUP = ['key', '1-access', '2-access', '3-access', 'ssh-key'];
  assert.deepEqual(settings.volumes, ['.:/site:ro', kept('/srv/konzilo/secrets', '/secrets'), kept('/srv/konzilo/core/compose/forgejo/no-password', '/smtp-password'), ...BACKUP.map((file) => kept('/srv/konzilo/core/compose/backup/none', `/backup/${file}`))]);
  assert.equal(settings.environment.KONZILO_FORGEJO_SMTP_PASSWORD_FILE, '', 'the core\'s empty file, which it does not check');
  assert.equal(settings.environment.KONZILO_BACKUP_KEY_FILE, '');
  const given = server({ KONZILO_SITE_DIR: '/srv/site', KONZILO_FORGEJO_SMTP_PASSWORD_FILE: '/srv/konzilo/secrets/smtp', KONZILO_BACKUP_KEY_FILE: '/srv/konzilo/secrets/backup-key', KONZILO_BACKUP_2_ACCESS_FILE: '/srv/konzilo/secrets/backup-2-access' }).services.settings;
  assert.deepEqual(given.volumes.slice(0, 3), ['/srv/site:/site:ro', kept('/srv/konzilo/secrets', '/secrets'), kept('/srv/konzilo/secrets/smtp', '/smtp-password')]);
  assert.deepEqual([given.volumes[3], given.volumes[5]], [kept('/srv/konzilo/secrets/backup-key', '/backup/key'), kept('/srv/konzilo/secrets/backup-2-access', '/backup/2-access')]);
  assert.equal(given.environment.KONZILO_FORGEJO_SMTP_PASSWORD_FILE, '/smtp-password', 'where it finds the file');
  assert.deepEqual([given.environment.KONZILO_BACKUP_KEY_FILE, given.environment.KONZILO_BACKUP_2_ACCESS_FILE, given.environment.KONZILO_BACKUP_1_ACCESS_FILE], ['/backup/key', '/backup/2-access', '']);
  // Each service that runs on a server waits for it, by what it waits for.
  const waitsFor = (name, seen = new Set()) => Object.keys(services[name].depends_on ?? {}).some((one) => one === 'settings' || (!seen.has(one) && waitsFor(one, seen.add(one))));
  for (const [name, service] of Object.entries(services)) {
    if (name === 'settings' || service.profiles) continue;
    assert.ok(waitsFor(name), name);
  }
  assert.equal(services['forgejo-init'].depends_on.settings.condition, 'service_completed_successfully');
});

test('gives the seed no person\'s password, and what reaches Forgejo at its public name the CA\'s roots where the settings name them', () => {
  assert.deepEqual(server().services.seed.secrets, ['instance-password']);
  for (const name of ['seed', 'builder', 'preview', 'purge']) {
    const without = server().services[name];
    assert.ok(without.volumes.includes('/srv/konzilo/core/compose/builder/no-certificate-roots.pem:/certificate-roots.pem:ro'), name);
    assert.equal(without.environment.KONZILO_CERTIFICATE_ROOTS, '', name);
    const given = server({ KONZILO_CERTIFICATE_ROOTS_FILE: '/srv/konzilo/staging-roots.pem' }).services[name];
    assert.ok(given.volumes.includes('/srv/konzilo/staging-roots.pem:/certificate-roots.pem:ro'), name);
    assert.equal(given.environment.KONZILO_CERTIFICATE_ROOTS, '/certificate-roots.pem', name);
  }
  assert.equal(read('compose/builder/no-certificate-roots.pem'), '');
});

// The web server's configuration on a server: Caddy obtains each host's certificate by itself
// from the CA named, refuses every other name on both ports, leads the names that lead to the
// public host there for good, and answers its health check on the loopback; a local copy, which
// says none of it, keeps its hosts at their ports with no certificate.
test('has the web server take each host\'s certificate by itself on a server, and none locally, from one Caddyfile', () => {
  const caddyfile = read('compose/web/Caddyfile');
  const snippet = (name) => new RegExp(`^\\(${name}\\) \\{\\n([\\s\\S]*?)^\\}$`, 'm').exec(caddyfile)?.[1] ?? null;
  assert.equal(snippet('https_off'), '\tauto_https off\n');
  assert.equal(snippet('https_on'), '\temail {$KONZILO_CERTIFICATE_EMAIL}\n\tacme_ca {$KONZILO_CERTIFICATE_CA}\n');
  assert.match(caddyfile, /^\{\n\tadmin off\n\tpersist_config off\n\tskip_install_trust\n\timport https_\{\$KONZILO_WEB_HTTPS:off\}\n(?:\t.*\n)*\}$/m);
  assert.equal(snippet('hosts_off'), '');
  assert.match(snippet('hosts_on'), /^\t:80 \{\n\t\trespond 421\n\t\}\n\t:443 \{\n\t\trespond 421\n\t\}\n/);
  assert.match(snippet('hosts_on'), /^\thttp:\/\/127\.0\.0\.1:2080 \{\n\t\tbind 127\.0\.0\.1\n/m);
  assert.match(caddyfile, /^import hosts_\{\$KONZILO_WEB_HTTPS:off\}$/m);
  assert.equal(snippet('redirects_off'), '');
  assert.equal(snippet('redirects_on'), '\t@konzilo_redirected not host {$KONZILO_HOST_SITE}\n\thandle @konzilo_redirected {\n\t\tredir https://{$KONZILO_HOST_SITE}{uri} permanent\n\t}\n');
  // Every name the Caddyfile reads without a default of its own, the server overlay gives the web
  // server, and Compose gives a local copy what a local copy reads of them.
  const web = server().services.web.environment;
  for (const [, name] of caddyfile.matchAll(/\{\$(KONZILO_[A-Z_]+)\}/g)) {
    if (['KONZILO_REPOSITORY', 'KONZILO_CONTENT_REPOSITORY', 'KONZILO_ADMIN_ORIGIN'].includes(name) || name.startsWith('KONZILO_PORT_')) continue;
    assert.ok(Object.hasOwn(web, name), name);
  }
});

// A site's data sources on a server (ADR 0087): their network has no way out of its own, and its one
// way out is the data sources' proxy, a container of the overlay's own, which alone has one and lets
// public addresses through alone, unless the setting names the host; `sources` installs the site's
// dependencies and hands each run the proxy by the variables Node, npm and the common tools read.
// A local copy has neither, and its sources' network keeps its way out.
test('holds the data sources on a server to a proxy, their network\'s one way out, and a local copy to neither', async () => {
  const { PROXY_PORT } = await import('../src/sources/proxy.js');
  const { services, networks } = server();
  assert.equal(networks.sources.internal, true);
  assert.ok(Object.hasOwn(networks, 'sources-way-out'));
  assert.notEqual(networks['sources-way-out']?.internal, true, 'the proxy\'s own, with a way out');
  const proxy = services['sources-proxy'];
  assert.deepEqual([...proxy.networks].sort(), ['sources', 'sources-way-out']);
  assert.deepEqual(proxy.command, ['node', '/konzilo/bin/konzilo-sources-proxy.js']);
  assert.equal(proxy.depends_on.settings.condition, 'service_completed_successfully');
  assert.deepEqual(Object.keys(proxy.environment), ['KONZILO_SOURCE_PRIVATE_HOSTS']);
  assert.equal(proxy.environment.KONZILO_SOURCE_PRIVATE_HOSTS, '');
  assert.equal(server({ KONZILO_SOURCE_PRIVATE_HOSTS: 'api.internal.example' }).services['sources-proxy'].environment.KONZILO_SOURCE_PRIVATE_HOSTS, 'api.internal.example');
  assert.equal(proxy.read_only, true);
  assert.deepEqual(proxy.cap_drop, ['ALL']);
  assert.deepEqual(proxy.security_opt, ['no-new-privileges:true']);
  assert.ok(proxy.mem_limit && proxy.pids_limit, 'limits on its memory and processes');
  for (const key of ['ports', 'volumes', 'secrets', 'network_mode']) assert.equal(proxy[key], undefined, key);
  assert.match(proxy.healthcheck.test.join(' '), new RegExp(`http://127\\.0\\.0\\.1:${PROXY_PORT}/health`));

  const { sources } = services;
  assert.deepEqual(sources.networks, ['sources']);
  assert.equal(sources.environment.HTTP_PROXY, `http://sources-proxy:${PROXY_PORT}`);
  assert.equal(sources.environment.HTTPS_PROXY, `http://sources-proxy:${PROXY_PORT}`);
  assert.equal(sources.depends_on['sources-proxy'].condition, 'service_healthy');
  for (const [name, service] of Object.entries(services)) {
    if (['sources', 'sources-proxy'].includes(name)) continue;
    const on = Array.isArray(service.networks) ? service.networks : Object.keys(service.networks ?? {});
    assert.ok(!on.some((network) => ['sources', 'sources-way-out'].includes(network)), name);
    for (const variable of ['HTTP_PROXY', 'HTTPS_PROXY']) assert.ok(!Object.hasOwn(service.environment ?? {}, variable), `${name} ${variable}`);
  }

  const local = yaml('compose/compose.yaml');
  assert.equal(local.services['sources-proxy'], undefined);
  assert.equal(local.networks.sources?.internal, undefined);
  assert.ok(!Object.hasOwn(local.services.sources.environment, 'HTTP_PROXY'));
});
