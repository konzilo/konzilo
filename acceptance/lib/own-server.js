// What the tests of a site on a server of its own share, those on this machine
// (acceptance/own-server.test.js and acceptance/own-server-sources.test.js) and the server test
// (server/site.test.js): a version versions.env pins, an answer of the web server with its
// certificate checked, the stand-in SMTP server, and a data source's module that tries the ways
// out it is given, with the commands that hand it a run as the service for editors does and tell
// whether the service has run it.

import { execFileSync } from 'node:child_process';
import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const core = fileURLToPath(new URL('../../', import.meta.url));

// The version versions.env pins for `key`, read by scripts/versions.
export const version = (key) => execFileSync('sh', [join(core, 'scripts/versions'), key], { encoding: 'utf8' }).trim();

// An answer of the web server for `name` at `path`, over HTTPS with its certificate checked against
// `ca`, where given, else the system's roots, for `servername`, `name` unless given, or over HTTP:
// { status, headers, body, bytes, certificate }, `body` the text of `bytes`. It is asked at `address`,
// `name` unless given, at `port`, the protocol's own unless given, for the host `host`, `name`
// unless given, within 30 seconds.
export const ask = ({ name, address = name, port, path = '/', host = name, servername = name, ca, secure = true, method = 'GET', headers = {}, body }) => new Promise((resolve, reject) => {
  // No agent, so that no TLS session is resumed: a resumed one shows no certificate.
  const options = { host: address, ...(port ? { port } : {}), path, method, headers: { host, ...headers }, timeout: 30_000, agent: false, ...(secure ? { servername, ...(ca ? { ca } : {}) } : {}) };
  const asked = (secure ? httpsRequest : httpRequest)(options, (answer) => {
    const chunks = [];
    const certificate = secure ? answer.socket.getPeerCertificate(true) : null;
    answer.on('data', (chunk) => chunks.push(chunk));
    answer.on('end', () => resolve({ status: answer.statusCode, headers: answer.headers, body: Buffer.concat(chunks).toString('utf8'), bytes: Buffer.concat(chunks), certificate }));
  });
  asked.on('timeout', () => asked.destroy(new Error(`no answer from ${address} within 30 s`)));
  asked.on('error', reject);
  asked.end(body);
});

// The stand-in SMTP server, the local mailbox's image, which keeps each mail and shows them on its
// page, as lines of a Compose file's `services`, its page published at `page`, such as
// `127.0.0.1:8025:8025`, where given.
export const standInMail = ({ page } = {}) => [
  '  stand-in-mail:',
  `    image: axllent/mailpit:${version('MAILPIT')}@sha256:${version('MAILPIT_DIGEST')}`,
  '    read_only: true',
  '    cap_drop: [ALL]',
  '    tmpfs: ["/tmp"]',
  '    user: "1000:1000"',
  '    environment:',
  '      MP_DISABLE_VERSION_CHECK: "true"',
  ...(page ? ['    ports:', `      - "${page}"`] : []),
];

// A data source's module that tries the ways out `plan` gives, and says what each reached and what
// it was handed, as its state: `fetched`, { name: address }, each asked by the core's fetch, as
// { status, body } or { refused }; `asked`, the same, each by `node:http`, as { status,
// proxyStatus, body, location where it leads elsewhere } or { refused }; `followed`, the same, each
// by `node:http` with a redirect followed by hand, as a library on it follows one, as { status,
// location, then }, `then` what the address it leads to answered as `asked` says, `location` null
// where it leads nowhere; `straight`, an address asked by an agent of its own, which takes no
// proxy; `looked`, a name it looks up, whether it was found, as `named`; `readable`, { name: path },
// whether each file is read, or why not; and `listed`, { name: path }, each folder's files, or why
// not.
export const sourceProbe = (plan) => `import { readFileSync, readdirSync } from 'node:fs';
import { lookup } from 'node:dns/promises';
import { Agent, get } from 'node:http';
const plan = ${JSON.stringify(plan)};
const fetched = (fetch, address) => fetch(address).then(async (answer) => ({ status: answer.status, body: await answer.text() }), (error) => ({ refused: error.message }));
const asked = (address, options = {}) => new Promise((done) => {
  const asking = get(address, options, (answer) => {
    let body = '';
    answer.on('data', (chunk) => { body += chunk; });
    answer.on('end', () => done({ status: answer.statusCode, proxyStatus: answer.headers['proxy-status'] ?? null, body, ...(answer.headers.location ? { location: answer.headers.location } : {}) }));
  });
  asking.setTimeout(5000, () => asking.destroy(Object.assign(new Error('no answer'), { code: 'timeout' })));
  asking.on('error', (error) => done({ refused: error.code ?? error.message }));
});
const followed = (address) => new Promise((done) => {
  get(address, (answer) => {
    answer.resume();
    const location = answer.headers.location ?? null;
    if (location === null) return done({ status: answer.statusCode, location });
    return asked(new URL(location, address).href).then((then) => done({ status: answer.statusCode, location, then }));
  }).on('error', (error) => done({ refused: error.code ?? error.message }));
});
const readable = (path) => { try { return readFileSync(path, 'utf8').length > 0 ? 'read' : 'empty'; } catch (error) { return error.code; } };
const listed = (path) => { try { return readdirSync(path); } catch (error) { return error.code; } };
const each = async (given = {}, how) => {
  const out = {};
  for (const [name, value] of Object.entries(given)) out[name] = await how(value);
  return out;
};
export async function read({ settings, fetch }) {
  return { state: {
    environment: Object.keys(process.env).sort(),
    settings,
    fetched: await each(plan.fetched, (address) => fetched(fetch, address)),
    asked: await each(plan.asked, (address) => asked(address)),
    followed: await each(plan.followed, followed),
    straight: plan.straight ? await asked(plan.straight, { agent: new Agent() }) : null,
    named: plan.looked ? await lookup(plan.looked).then(() => true, () => false) : null,
    readable: await each(plan.readable, readable),
    listed: await each(plan.listed, listed),
  } };
}
`;

// The command, as Compose's arguments, that hands `given`, { name, settings, ... }, to `sources`
// as the service for editors hands in a run, from its own container, and prints the answer as JSON.
export const handIn = (given) => ['exec', '-T', 'editors', 'node', '--input-type=module', '-e', [
  'const { sourcesControl } = await import("/konzilo/src/sources/control.js");',
  'process.stdout.write(JSON.stringify(await sourcesControl("/sources-control").run(JSON.parse(process.argv[1]))));',
].join('\n'), JSON.stringify({ state: null, settings: {}, now: new Date().toISOString(), ...given })];

// The command, as Compose's arguments, that prints how many of the site's sources the service has
// run, as it runs each once at its first minute; the folder the two share holds one run at a time,
// so a test hands in its own after that.
export const serviceRuns = ['exec', '-T', 'editors', 'node', '--input-type=module', '-e', [
  'const { DatabaseSync } = await import("node:sqlite");',
  'const data = new DatabaseSync("/service-data/service.sqlite", { readOnly: true });',
  'process.stdout.write(String(data.prepare("SELECT COUNT(*) AS ran FROM source WHERE run_at IS NOT NULL").get().ran));',
].join('\n')];

// `args` as a shell's words, each quoted, for a command run on a server.
export const shellWords = (args) => args.map((arg) => `'${arg.replaceAll('\'', '\'\\\'\'')}'`).join(' ');
