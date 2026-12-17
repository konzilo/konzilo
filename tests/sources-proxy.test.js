// The data sources' proxy (ADR 0087): on a server, the one way out of the network `sources` is in.
// It lets a request through to a public address alone, a tunnel asked for by CONNECT as a request
// passed on, unless the setting names the host, connects to the addresses it checked and no other,
// says why it refuses in Proxy-Status (RFC 9209), and answers the core's fetch whether a host may
// be reached. Its far side here is a stand-in on the loopback, which it is let to reach by what
// stands in for its connections.

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer, request } from 'node:http';
import { connect } from 'node:net';
import { after, before, describe, test } from 'node:test';

import { sourcesProxy } from '../src/sources/proxy.js';

const HOSTS = {
  'prices.example.com': ['93.184.215.14'],
  'mixed.example.com': ['93.184.215.14', '10.0.0.7'],
  'internal.example.com': ['10.0.0.7'],
  'down.example.com': ['93.184.215.15'],
  'stand-in': ['172.18.0.5'],
};
const lookup = async (host) => {
  if (!Object.hasOwn(HOSTS, host)) throw Object.assign(new Error(`getaddrinfo ENOTFOUND ${host}`), { code: 'ENOTFOUND' });
  return HOSTS[host].map((address) => ({ address, family: 4 }));
};

// What a server on the loopback at `port` says to `message`, written as it stands, to the end.
const said = (port, message) => new Promise((resolve, reject) => {
  const socket = connect({ host: '127.0.0.1', port });
  let heard = '';
  socket.on('data', (chunk) => { heard += chunk.toString('latin1'); });
  socket.on('end', () => resolve(heard));
  socket.on('error', reject);
  socket.write(message);
});

describe('the data sources\' proxy', () => {
  // The far side: what it heard, and its port.
  const heard = [];
  let far;
  let proxy;
  let port;
  // A port nothing listens on.
  let shut;
  // Each connection the proxy made, with the addresses it was to reach, which all go to the far side,
  // but those to down.example.com, which go nowhere.
  const dialled = [];
  const dial = ({ host, port: to, addresses }) => {
    dialled.push({ host, port: to, addresses: addresses?.map(({ address }) => address) });
    return connect({ host: '127.0.0.1', port: host === 'down.example.com' ? shut : far.address().port });
  };
  const refusals = [];

  before(async () => {
    far = createServer((incoming, outgoing) => {
      heard.push({ url: incoming.url, host: incoming.headers.host, headers: incoming.headers });
      outgoing.writeHead(200, { 'content-type': 'application/json', connection: 'close' });
      outgoing.end('{"close":118.25}');
    });
    await new Promise((go) => far.listen(0, '127.0.0.1', go));
    const closed = createServer();
    await new Promise((go) => closed.listen(0, '127.0.0.1', go));
    shut = closed.address().port;
    await new Promise((go) => closed.close(go));
    proxy = sourcesProxy({ lookup, privateHosts: ['stand-in'], dial, log: (line) => refusals.push(line) });
    await new Promise((go) => proxy.listen(0, '127.0.0.1', go));
    port = proxy.address().port;
  });
  after(() => {
    proxy?.close();
    far?.close();
  });

  // A request to the proxy itself, `path` in the absolute form a request passed on is in, or the
  // proxy's own: { status, headers, body }.
  const ask = (path, headers = {}) => new Promise((resolve, reject) => {
    const asked = request({ host: '127.0.0.1', port, path, headers: { 'proxy-connection': 'keep-alive', ...headers }, agent: false }, (answer) => {
      const chunks = [];
      answer.on('data', (chunk) => chunks.push(chunk));
      answer.on('end', () => resolve({ status: answer.statusCode, headers: answer.headers, body: Buffer.concat(chunks).toString('utf8') }));
    });
    asked.on('error', reject);
    asked.end();
  });
  // A tunnel asked for by CONNECT to `authority`: the proxy's answer, and over a tunnel it opened, the
  // far side's answer to a plain request.
  const tunnel = (authority) => new Promise((resolve, reject) => {
    const socket = connect({ host: '127.0.0.1', port });
    let said = '';
    let sent = false;
    socket.on('error', reject);
    socket.on('data', (chunk) => {
      said += chunk.toString('latin1');
      if (!sent && said.startsWith('HTTP/1.1 200') && said.includes('\r\n\r\n')) {
        sent = true;
        socket.write('GET /tunnelled HTTP/1.1\r\nHost: prices.example.com\r\nConnection: close\r\n\r\n');
      }
    });
    socket.on('end', () => {
      const [head, ...rest] = said.split('\r\n\r\n');
      resolve({ status: Number(head.split(' ')[1]), head, rest: rest.join('\r\n\r\n') });
    });
    socket.write(`CONNECT ${authority} HTTP/1.1\r\nHost: ${authority}\r\n\r\n`);
  });

  test('passes a request for a public address on, to the address it looked up, without what was for the proxy alone', async () => {
    heard.length = 0;
    dialled.length = 0;
    const answer = await ask('http://prices.example.com/close?day=2026-12-05', { host: 'prices.example.com', 'proxy-authorization': 'Basic eDp5', accept: 'application/json' });
    assert.equal(answer.status, 200);
    assert.equal(answer.body, '{"close":118.25}');
    assert.deepEqual(dialled, [{ host: 'prices.example.com', port: 80, addresses: ['93.184.215.14'] }]);
    assert.equal(heard[0].url, '/close?day=2026-12-05');
    assert.equal(heard[0].host, 'prices.example.com');
    assert.equal(heard[0].headers.accept, 'application/json');
    assert.equal(heard[0].headers['proxy-authorization'], undefined);
    assert.equal(heard[0].headers['proxy-connection'], undefined);
  });

  test('passes a request on with its target\'s Host in place of the one it came with (RFC 9112, 3.2.2)', async () => {
    heard.length = 0;
    await ask('http://prices.example.com/close', { host: 'internal.example.com' });
    await ask('http://stand-in:8080/prices', { host: 'elsewhere.example.org' });
    assert.deepEqual(heard.map(({ host }) => host), ['prices.example.com', 'stand-in:8080']);
  });

  test('names itself in Via on what it passes on, both ways (RFC 9110, 7.6.3)', async () => {
    heard.length = 0;
    const answer = await ask('http://prices.example.com/close', { host: 'prices.example.com' });
    assert.equal(heard[0].headers.via, '1.1 konzilo-sources-proxy');
    assert.equal(answer.headers.via, '1.1 konzilo-sources-proxy');
    await ask('http://prices.example.com/close', { host: 'prices.example.com', via: '1.1 first-proxy' });
    assert.equal(heard[1].headers.via, '1.1 first-proxy, 1.1 konzilo-sources-proxy', 'after those it came through');
  });

  test('opens a tunnel to a public address asked for by CONNECT, as HTTPS asks for one', async () => {
    heard.length = 0;
    dialled.length = 0;
    const answer = await tunnel('prices.example.com:443');
    assert.equal(answer.status, 200);
    assert.match(answer.rest, /\{"close":118\.25\}/);
    assert.deepEqual(dialled, [{ host: 'prices.example.com', port: 443, addresses: ['93.184.215.14'] }]);
    assert.equal(heard[0].url, '/tunnelled');
  });

  test('refuses a private address, by a name or written out, passed on or tunnelled, saying why, and connects nowhere', async () => {
    dialled.length = 0;
    refusals.length = 0;
    for (const host of ['internal.example.com', 'mixed.example.com', '127.0.0.1', '[::1]', '169.254.169.254', '100.64.0.1', '[fd00::1]']) {
      const passed = await ask(`http://${host}/secret`, { host });
      assert.equal(passed.status, 502, host);
      assert.equal(passed.headers['proxy-status'], 'konzilo-sources-proxy; error=destination_ip_prohibited', host);
      assert.match(passed.body, new RegExp(`${host.replace(/[[\].]/g, '\\$&')} leads to a private network`), host);
      const tunnelled = await tunnel(`${host}:443`);
      assert.equal(tunnelled.status, 502, host);
      assert.match(tunnelled.head, /\r\nProxy-Status: konzilo-sources-proxy; error=destination_ip_prohibited(\r\n|$)/i, host);
    }
    assert.deepEqual(dialled, []);
    assert.ok(refusals.length > 0 && refusals.every((line) => !line.includes('/secret')), 'says what it refused, by host and port, and no path');
  });

  test('reaches a host the setting names, though it leads to a private address, looking it up as ever', async () => {
    dialled.length = 0;
    const passed = await ask('http://stand-in:8080/prices', { host: 'stand-in:8080' });
    assert.equal(passed.status, 200);
    const tunnelled = await tunnel('stand-in:8443');
    assert.equal(tunnelled.status, 200);
    assert.deepEqual(dialled, [{ host: 'stand-in', port: 8080, addresses: undefined }, { host: 'stand-in', port: 8443, addresses: undefined }]);
  });

  test('refuses a name that leads nowhere, and what is no request it passes on', async () => {
    dialled.length = 0;
    const nowhere = await ask('http://nowhere.example.com/', { host: 'nowhere.example.com' });
    assert.equal(nowhere.status, 502);
    assert.equal(nowhere.headers['proxy-status'], 'konzilo-sources-proxy; error=dns_error');
    const tunnelled = await tunnel('nowhere.example.com:443');
    assert.equal(tunnelled.status, 502);
    assert.match(tunnelled.head, /\r\nProxy-Status: konzilo-sources-proxy; error=dns_error(\r\n|$)/i);
    assert.equal((await tunnel('prices.example.com')).status, 400, 'a tunnel with no port');
    assert.equal((await ask('ftp://prices.example.com/close')).status, 400);
    assert.deepEqual(dialled, []);
  });

  test('says a public address it cannot reach is unavailable, passed on or tunnelled', async () => {
    const passed = await ask('http://down.example.com/close', { host: 'down.example.com' });
    assert.equal(passed.status, 503);
    assert.equal(passed.headers['proxy-status'], 'konzilo-sources-proxy; error=destination_unavailable');
    assert.match(passed.body, /^down\.example\.com could not be reached: /);
    const tunnelled = await tunnel('down.example.com:443');
    assert.equal(tunnelled.status, 503);
    assert.match(tunnelled.head, /^HTTP\/1\.1 503 Service Unavailable\r\n/);
    assert.match(tunnelled.head, /\r\nProxy-Status: konzilo-sources-proxy; error=destination_unavailable(\r\n|$)/i);
  });

  test('answers a request it cannot read with 400, and its own failure with 500, and stays up for every other run', async () => {
    // The proxy in a process of its own, as it runs in its container, where a throw that no handler
    // catches ends it; its connections fail at once.
    const running = spawn(process.execPath, ['--input-type=module', '-e', [
      `const { sourcesProxy } = await import(${JSON.stringify(new URL('../src/sources/proxy.js', import.meta.url).href)});`,
      'const lookup = async () => [{ address: \'93.184.215.14\', family: 4 }];',
      'const dial = () => { throw new Error(\'no connection\'); };',
      'const proxy = sourcesProxy({ lookup, dial, log: (line) => process.stderr.write(`${line}\\n`) }).listen(0, \'127.0.0.1\', () => process.stdout.write(`${proxy.address().port}\\n`));',
    ].join('\n')], { stdio: ['ignore', 'pipe', 'pipe'] });
    let logged = '';
    running.stderr.on('data', (chunk) => { logged += chunk; });
    try {
      const [line] = await once(running.stdout, 'data');
      const at = Number(String(line).trim());
      for (const target of ['//', '//[']) {
        const answer = await said(at, `GET ${target} HTTP/1.1\r\nHost: proxy\r\nConnection: close\r\n\r\n`);
        assert.match(answer, /^HTTP\/1\.1 400 /, target);
        assert.match(answer, /\r\nProxy-Status: konzilo-sources-proxy; error=http_request_error\r\n/i, target);
      }
      const failed = await said(at, 'CONNECT prices.example.com:443 HTTP/1.1\r\nHost: prices.example.com:443\r\n\r\n');
      assert.match(failed, /^HTTP\/1\.1 500 /);
      assert.match(failed, /\r\nProxy-Status: konzilo-sources-proxy; error=proxy_internal_error\r\n/i);
      assert.match(logged, /failed at a request: no connection/);
      assert.match(await said(at, 'GET /health HTTP/1.1\r\nHost: proxy\r\nConnection: close\r\n\r\n'), /^HTTP\/1\.1 200 /);
      assert.equal(running.exitCode, null, 'the proxy still runs');
    } finally {
      running.kill();
    }
  });

  test('answers whether a host may be reached, as the core\'s fetch asks it, and that it is up', async () => {
    assert.equal((await ask('/reachable?host=prices.example.com')).status, 204);
    assert.equal((await ask('/reachable?host=stand-in')).status, 204);
    const refused = await ask('/reachable?host=internal.example.com');
    assert.equal(refused.status, 502);
    assert.equal(refused.headers['proxy-status'], 'konzilo-sources-proxy; error=destination_ip_prohibited');
    assert.equal((await ask('/reachable?host=%5B%3A%3A1%5D')).status, 502);
    const nowhere = await ask('/reachable?host=nowhere.example.com');
    assert.equal(nowhere.status, 502);
    assert.equal(nowhere.headers['proxy-status'], 'konzilo-sources-proxy; error=dns_error');
    assert.equal((await ask('/reachable')).status, 400);
    assert.equal((await ask('/health')).status, 200);
    assert.equal((await ask('/elsewhere')).status, 404);
  });
});
