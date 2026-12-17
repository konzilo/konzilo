// A site's data sources on a server of its own, as far as this machine can show it (ADR 0087): the
// server overlay with a `server.env` as own-server.test.js runs it, and a site that declares a
// source whose module tries every way out. Its network has no way out of its own, and its one way
// out is the data sources' proxy, which lets public addresses through alone, unless the setting names
// the host: by the core's fetch, by `node:http` and by a redirect alike. A stand-in at a public
// address stands on a network of the test's own, in a range kept for documentation, which the proxy
// alone shares, and a stand-in on the server's own network, at a private address, goes by a name
// the setting names and one it does not. A source is handed its own settings, and reads none of the
// server's secrets, which lie outside the site repository. The site's dependencies are installed
// through the proxy. The server test proves the same on a server.

import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { makeSite } from './lib/site.js';

const core = fileURLToPath(new URL('../', import.meta.url));
const version = (key) => execFileSync('sh', [join(core, 'scripts/versions'), key], { encoding: 'utf8' }).trim();

const freePort = () => new Promise((resolve, reject) => {
  const probe = createServer().listen(0, '127.0.0.1', () => {
    const { port } = probe.address();
    probe.close(() => resolve(port));
  });
  probe.on('error', reject);
});

// The public stand-in's address, in TEST-NET-3 (RFC 5737), which no check counts as private.
const PUBLIC = '203.0.113.10';

// A module that tries every way out, and says what it reached and what it was handed.
const PROBE = `import { Agent, get } from 'node:http';
import { lookup } from 'node:dns/promises';
const fetched = (fetch, address) => fetch(address).then(async (answer) => ({ status: answer.status, body: await answer.text() }), (error) => ({ refused: error.message }));
const asked = (address, options = {}) => new Promise((done) => {
  const asking = get(address, options, (answer) => {
    let body = '';
    answer.on('data', (chunk) => { body += chunk; });
    answer.on('end', () => done({ status: answer.statusCode, proxyStatus: answer.headers['proxy-status'] ?? null, body }));
  });
  asking.setTimeout(5000, () => asking.destroy(Object.assign(new Error('no answer'), { code: 'timeout' })));
  asking.on('error', (error) => done({ refused: error.code ?? error.message }));
});
// A redirect followed by hand through node:http, as a library on it follows one: the first answer's
// status and where it leads, and what that address answered.
const followed = (address) => new Promise((done) => {
  get(address, (answer) => {
    answer.resume();
    const location = answer.headers.location ?? null;
    if (location === null) return done({ status: answer.statusCode, location });
    return asked(new URL(location, address).href).then((then) => done({ status: answer.statusCode, location, then }));
  }).on('error', (error) => done({ refused: error.code ?? error.message }));
});
export async function read({ settings, fetch }) {
  return { state: {
    environment: Object.keys(process.env).sort(),
    settings,
    fetched: {
      public: await fetched(fetch, 'http://public-stand-in:8080/prices'),
      named: await fetched(fetch, 'http://source-stand-in:8080/prices'),
      unnamed: await fetched(fetch, 'http://private-stand-in:8080/prices'),
      inward: await fetched(fetch, 'http://public-stand-in:8080/inward'),
    },
    asked: {
      public: await asked('http://public-stand-in:8080/prices'),
      named: await asked('http://source-stand-in:8080/prices'),
      unnamed: await asked('http://private-stand-in:8080/prices'),
    },
    followed: await followed('http://public-stand-in:8080/inward'),
    // Straight out, by an agent of its own, which takes no proxy, to the public stand-in's address.
    straight: await asked('http://${PUBLIC}:8080/prices', { agent: new Agent() }),
    named: await lookup('public-stand-in').then(() => true, () => false),
  } };
}
`;

describe('a site\'s data sources on a server of its own, on this machine', () => {
  const name = `accept-server-sources-${process.pid}`;
  const names = { site: `${name}.localhost`, admin: `cms.${name}.localhost` };
  // The server's own instance password, which no local copy knows.
  const password = randomBytes(18).toString('base64url');
  let site;

  // A run, handed in as the service for editors hands one in, from its own container.
  const run = (given) => JSON.parse(site.compose('exec', '-T', 'editors', 'node', '--input-type=module', '-e', [
    'const { sourcesControl } = await import(\'/konzilo/src/sources/control.js\');',
    'process.stdout.write(JSON.stringify(await sourcesControl(\'/sources-control\').run(JSON.parse(process.argv[1]))));',
  ].join('\n'), JSON.stringify({ state: null, settings: {}, now: '2026-12-17T09:00:00Z', ...given })));
  // Whether the service has run the source itself, at its first minute, as it does, since the
  // folder the two share holds one run at a time.
  const ranByService = () => JSON.parse(site.compose('exec', '-T', 'editors', 'node', '--input-type=module', '-e', [
    'const { DatabaseSync } = await import(\'node:sqlite\');',
    'const data = new DatabaseSync(\'/service-data/service.sqlite\', { readOnly: true });',
    'process.stdout.write(JSON.stringify(data.prepare(\'SELECT COUNT(*) AS ran FROM source WHERE run_at IS NOT NULL\').get().ran));',
  ].join('\n')));
  // The files in `sources` that hold `secret`, as the module's own user reads them, every one it may
  // reach but the processes' and the devices' own, and the dependencies' folders, which hold none.
  // grep says 2 where it met a file it may not read, as the module may not either.
  const holding = (secret) => {
    const swept = spawnSync('docker', ['compose', 'exec', '-T', 'sources', 'grep', '-rlsF', '--exclude-dir=proc', '--exclude-dir=sys', '--exclude-dir=dev', '--exclude-dir=node_modules', '--exclude-dir=.git', '-f', '-', '/'], { cwd: site.directory, env: site.env, input: secret, encoding: 'utf8' });
    assert.ok([0, 1, 2].includes(swept.status), `${swept.status}: ${swept.stderr}`);
    return swept.stdout.trim().split('\n').filter(Boolean);
  };

  before(async () => {
    site = await makeSite({ name });
    const secrets = join(site.directory, '..', 'server-secrets');
    mkdirSync(secrets);
    writeFileSync(join(secrets, 'instance-password'), `${password}\n`);
    const ports = { http: await freePort(), https: await freePort() };
    const standIn = join(site.directory, 'source-stand-in');
    mkdirSync(standIn);
    copyFileSync(join(core, 'acceptance/lib/source-stand-in.mjs'), join(standIn, 'serve.mjs'));
    const node = `node:${version('NODE_RELEASE')}-bookworm-slim@sha256:${version('NODE_DIGEST')}`;
    writeFileSync(join(site.directory, 'server-sources.yaml'), [
      'services:',
      '  web:',
      '    ports: !override',
      `      - "127.0.0.1:${ports.http}:80"`,
      `      - "127.0.0.1:${ports.https}:443"`,
      '  stand-in-mail:',
      `    image: axllent/mailpit:${version('MAILPIT')}@sha256:${version('MAILPIT_DIGEST')}`,
      '    read_only: true',
      '    cap_drop: [ALL]',
      '    tmpfs: ["/tmp"]',
      '    user: "1000:1000"',
      '    environment:',
      '      MP_DISABLE_VERSION_CHECK: "true"',
      // An interface outside, at a public address, on a network the proxy alone shares with it.
      '  public-stand-in:',
      `    image: ${node}`,
      '    command: ["node", "/stand-in/serve.mjs"]',
      '    volumes: ["./source-stand-in:/stand-in:ro"]',
      '    networks:',
      '      outside:',
      `        ipv4_address: ${PUBLIC}`,
      // An interface on the server's own network, at a private address, by a name the setting names
      // and one it does not.
      '  private-stand-in:',
      `    image: ${node}`,
      '    command: ["node", "/stand-in/serve.mjs"]',
      '    volumes: ["./source-stand-in:/stand-in:ro"]',
      '    networks:',
      '      sources-way-out:',
      '        aliases: [source-stand-in]',
      '  sources-proxy:',
      '    networks: [outside]',
      'networks:',
      '  outside:',
      '    ipam:',
      '      config:',
      '        - subnet: 203.0.113.0/24',
      '',
    ].join('\n'));
    writeFileSync(join(site.directory, 'server.env'), `${Object.entries({
      COMPOSE_FILE: `compose.yaml:${join(core, 'compose/server.yaml')}:server-sources.yaml`,
      COMPOSE_PROFILES: '',
      KONZILO_PORT_MAIL: '',
      KONZILO_SECRETS: secrets,
      KONZILO_PUBLIC_HOST: names.site,
      KONZILO_ADMIN_HOST: names.admin,
      KONZILO_CERTIFICATE_EMAIL: 'web@example.org',
      KONZILO_FORGEJO_MAIL: 'true',
      KONZILO_FORGEJO_MAIL_PROTOCOL: 'smtp',
      KONZILO_FORGEJO_MAIL_FROM: 'konzilo@example.org',
      KONZILO_FORGEJO_SMTP_ADDR: 'stand-in-mail',
      KONZILO_FORGEJO_SMTP_PORT: '1025',
      KONZILO_FIRST_ADMIN_USERNAME: 'adam',
      KONZILO_FIRST_ADMIN_NAME: 'Adam Admin',
      KONZILO_FIRST_ADMIN_EMAIL: 'adam@example.org',
      KONZILO_SOURCE_PRIVATE_HOSTS: 'source-stand-in',
    }).map(([setting, value]) => `${setting}=${value}`).join('\n')}\n`, { mode: 0o600 });
    site.env.COMPOSE_ENV_FILES = '.env,server.env';
    delete site.env.KONZILO_PORT_MAIL;
    // A source that tries every way out, declared before the first start.
    const description = JSON.parse(readFileSync(join(site.directory, 'site-description.json'), 'utf8'));
    description.sources = { probe: { label: 'Probe', module: 'sources/probe.js', types: ['report'], every: 1440, staleAfter: 1440, settings: { apiKey: { label: 'API key', secret: true } } } };
    writeFileSync(join(site.directory, 'site-description.json'), `${JSON.stringify(description, null, 2)}\n`);
    mkdirSync(join(site.directory, 'sources'));
    writeFileSync(join(site.directory, 'sources/probe.js'), PROBE);
    site.up('--build');
    const deadline = Date.now() + 300_000;
    while (ranByService() < 1) {
      assert.ok(Date.now() < deadline, 'the service ran the source in time');
      await new Promise((go) => setTimeout(go, 5000));
    }
  }, { timeout: 1_200_000 });

  after(() => site?.remove());

  test('installs the site\'s dependencies through the proxy, the one way out of the data sources\' network', () => {
    assert.match(site.compose('logs', 'sources'), /sources runs probe/);
    assert.match(site.compose('logs', 'sources-proxy'), /lets through public addresses alone, and source-stand-in/);
  });

  test('lets a source reach a public address, and a private one the setting names, by fetch and by node:http, and no other', () => {
    const { state } = run({ name: 'probe', settings: { apiKey: 'probe-key' } }).answer;
    assert.deepEqual(state.fetched.public, { status: 200, body: '{"close":118.25}' });
    assert.deepEqual(state.fetched.named, { status: 200, body: '{"close":118.25}' });
    assert.equal(state.fetched.unnamed.refused, 'private-stand-in:8080 leads to a private network, which a data source does not reach unless a setting names the host');
    assert.equal(state.fetched.inward.refused, 'private-stand-in:8080 leads to a private network, which a data source does not reach unless a setting names the host', 'nor where a public address leads there');
    assert.deepEqual(state.asked.public, { status: 200, proxyStatus: null, body: '{"close":118.25}' });
    assert.deepEqual(state.asked.named, { status: 200, proxyStatus: null, body: '{"close":118.25}' });
    assert.equal(state.asked.unnamed.status, 502);
    assert.equal(state.asked.unnamed.proxyStatus, 'konzilo-sources-proxy; error=destination_ip_prohibited');
    assert.ok(state.straight.refused, `no way out but the proxy: ${JSON.stringify(state.straight)}`);
    assert.equal(state.named, false, 'and no name outside its network');
    assert.match(site.compose('logs', 'sources-proxy'), /refused private-stand-in:8080, which leads to a private network/);
  }, { timeout: 180_000 });

  test('refuses a redirect from a public address to a private one, which a module follows through node:http', () => {
    const { state } = run({ name: 'probe', settings: { apiKey: 'probe-key' } }).answer;
    assert.deepEqual(state.followed, {
      status: 302,
      location: 'http://private-stand-in:8080/prices',
      then: {
        status: 502,
        proxyStatus: 'konzilo-sources-proxy; error=destination_ip_prohibited',
        body: 'private-stand-in:8080 leads to a private network, which a data source does not reach unless a setting names the host\n',
      },
    });
  }, { timeout: 180_000 });

  test('hands a source its own settings, and none of the server\'s secrets, which lie outside the site repository', () => {
    const { state } = run({ name: 'probe', settings: { apiKey: 'probe-key' } }).answer;
    assert.deepEqual(state.settings, { apiKey: 'probe-key' });
    assert.deepEqual(state.environment, ['HTTPS_PROXY', 'HTTP_PROXY', 'KONZILO_SOURCE_RUN', 'NODE_USE_ENV_PROXY', 'PATH', 'http_proxy', 'https_proxy']);
    assert.deepEqual(holding(password), [], 'the server\'s instance password, nowhere a source reads');
    // What a source does read: the site repository's local-secrets/, a local copy's known passwords.
    const known = readFileSync(join(site.directory, 'local-secrets/instance-password'), 'utf8').trim();
    assert.ok(holding(known).includes('/site/local-secrets/instance-password'));
  }, { timeout: 300_000 });
});
