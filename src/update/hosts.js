// Whether a server's site answers (ADR 0013): each of its hosts over HTTPS on the server's own
// port 443, by its name, its certificate checked against the system's roots and the CA's roots
// the settings name, as a browser would check it, never ignored (ADR 0014). An update checks the
// hosts that answered before it, once the new version is up.

import { request } from 'node:https';
import { rootCertificates } from 'node:tls';

// Each host of the site in `config`, as `docker compose config` resolves it, by the origins the
// builder is given: { host, name, path }, the path one that answers without signing in, Forgejo's
// its health. A local copy's, whose origins are no `https://` ones, has none.
export function hostChecks(config) {
  const environment = config.services?.builder?.environment ?? {};
  const checks = [
    { host: 'site', origin: environment.KONZILO_SITE_ORIGIN, path: '/' },
    { host: 'admin', origin: environment.KONZILO_ADMIN_ORIGIN, path: '/' },
    { host: 'git', origin: environment.KONZILO_FORGEJO_ORIGIN, path: '/api/healthz' },
    { host: 'preview', origin: environment.KONZILO_PREVIEW_ORIGIN, path: '/' },
  ];
  return checks.filter(({ origin }) => origin?.startsWith('https://')).map(({ host, origin, path }) => ({ host, name: new URL(origin).hostname, path }));
}

// The roots a certificate is checked against: the system's, and those of `extra`, a PEM text.
export const rootsWith = (extra) => (extra ? [...rootCertificates, extra] : undefined);

// What the host `name` answers at `path`, asked at `address`:443: its status, or the error's words.
export function ask({ name, path, address = '127.0.0.1', ca, timeout = 15_000 }) {
  return new Promise((resolve) => {
    const asked = request({ host: address, port: 443, servername: name, path, method: 'GET', headers: { host: name }, ca, agent: false, timeout }, (answer) => {
      answer.resume();
      answer.on('end', () => resolve({ status: answer.statusCode }));
    });
    asked.on('timeout', () => asked.destroy(new Error(`no answer within ${timeout / 1000} s`)));
    asked.on('error', (error) => resolve({ error: error.message }));
    asked.end();
  });
}

// The names of `checks` whose host answers, with a status below 500.
export async function answering(checks, { ca, asking = ask } = {}) {
  const answered = [];
  for (const check of checks) {
    const { status } = await asking({ ...check, ca });
    if (status && status < 500) answered.push(check.name);
  }
  return answered;
}

// Waits until each of `checks` whose name is in `names` answers, for `within` ms at most, and gives
// the words of each that did not: [] where all did.
export async function untilAnswering(checks, names, { ca, within = 180_000, every = 5000, asking = ask } = {}) {
  const deadline = Date.now() + within;
  const waited = checks.filter(({ name }) => names.includes(name));
  for (;;) {
    const failing = [];
    for (const check of waited) {
      const said = await asking({ ...check, ca });
      if (!(said.status && said.status < 500)) failing.push(`${check.name} ${said.status ? `answered ${said.status}` : `did not answer: ${said.error}`}`);
    }
    if (failing.length === 0 || Date.now() >= deadline) return failing;
    await new Promise((go) => setTimeout(go, every));
  }
}
