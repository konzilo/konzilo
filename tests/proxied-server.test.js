// A connection with no request on it, between the web server and a server of the core's own that
// it passes requests on to, the service in either role and the live preview's gate: the web server
// closes it first. A server that closed it first could do so as the web server sends a request on
// it, which the server then never reads, and which the web server answers 502 unless it is a GET,
// a HEAD, an OPTIONS or a TRACE, the only requests it sends again (ADR 0044).

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { IDLE_KEPT, proxiedServer } from '../src/proxied-server.js';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

// Each of the web server's proxies, by the peer it names, with what its block says.
const proxies = () => [...read('compose/web/Caddyfile').matchAll(/^(\t+)reverse_proxy (?:@\S+ )?\{\$KONZILO_PEER_([A-Z]+):[^}]+\}(?: \{\n([\s\S]*?)\n\1\})?$/gm)]
  .map(([, , peer, block = '']) => ({ peer, block }));

// A Caddy duration, such as `2m` or `1m30s`, in milliseconds.
const duration = (text) => {
  const parts = [...text.matchAll(/(\d+(?:\.\d+)?)(ms|s|m|h)/g)];
  assert.equal(parts.map(([part]) => part).join(''), text, `a duration: ${text}`);
  return parts.reduce((sum, [, amount, unit]) => sum + Number(amount) * { ms: 1, s: 1000, m: 60_000, h: 3_600_000 }[unit], 0);
};

// The peers that are servers of the core's own; Forgejo is a program of its own.
const OWN = new Set(['EDITORS', 'VISITORS', 'PREVIEW']);

test('the web server keeps an idle connection to each server of the core\'s own for a time it names, a minute or more shorter than the server keeps it', () => {
  const own = proxies().filter(({ peer }) => OWN.has(peer));
  // The public host's to the role for visitors, the admin host's, its status address's and the
  // preview host's to the role for editors, the preview host's to the preview's gate, and the check
  // of the role for visitors and of the gate for the status address (ADR 0003).
  assert.deepEqual(own.map(({ peer }) => peer).sort(), ['EDITORS', 'EDITORS', 'EDITORS', 'PREVIEW', 'PREVIEW', 'VISITORS', 'VISITORS']);
  for (const { peer, block } of own) {
    const transport = /^\t+transport http \{\n([\s\S]*?)\n\t+\}$/m.exec(block)?.[1];
    assert.ok(transport, `${peer}: a transport of its own`);
    const kept = /^\t+keepalive (\S+)$/m.exec(transport)?.[1];
    assert.ok(kept, `${peer}: how long the web server keeps an idle connection`);
    assert.ok(duration(kept) + 60_000 <= IDLE_KEPT, `${peer}: the web server's ${kept} against the server's ${IDLE_KEPT} ms`);
  }
});

test('a server the web server passes requests on to keeps an idle connection that long, whatever else its options say', () => {
  const plain = proxiedServer({}, () => {});
  assert.equal(plain.keepAliveTimeout, IDLE_KEPT);
  // The role for visitors', which answers each request within ten seconds.
  const timed = proxiedServer({ requestTimeout: 10_000, headersTimeout: 10_000, keepAliveTimeout: 5000 }, () => {});
  assert.equal(timed.keepAliveTimeout, IDLE_KEPT);
  assert.equal(timed.requestTimeout, 10_000);
  assert.equal(timed.headersTimeout, 10_000);
});

test('the service, in either role, and the preview\'s gate make their servers so', () => {
  for (const program of ['bin/konzilo-service.js', 'bin/konzilo-preview.js']) {
    const source = read(program);
    assert.ok(/^import \{ proxiedServer \} from '\.\.\/src\/proxied-server\.js';$/m.test(source), program);
    assert.ok(!/\bcreateServer\b/.test(source), program);
  }
});
