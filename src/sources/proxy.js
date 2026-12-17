// The data sources' proxy (ADR 0087): on a server, the one way out of the network the container
// `sources` is in, which has none of its own, so that whatever a run reaches outside, by the core's
// fetch, `node:http`, a library or a program it starts, reaches public addresses alone, every
// address a redirect leads to among them, unless KONZILO_SOURCE_PRIVATE_HOSTS names the host, as
// the core's fetch is held to where no proxy stands between (public-addresses.js). It takes what
// HTTP_PROXY and HTTPS_PROXY have Node, npm and the common tools ask of a proxy: a tunnel asked for
// by CONNECT, as HTTPS and anything else asks, and a plain HTTP request passed on, with its target's
// Host, and itself in Via, as a proxy passes one on (RFC 9112, RFC 9110). It looks a name up
// once, checks every address it leads to, and connects to those addresses and no other, so that a
// name answered otherwise a moment later leads nowhere else. A refusal says why in its answer and in
// Proxy-Status (RFC 9209), and the proxy's log names its host and port, and nothing of its path. It
// answers the core's fetch whether a host may be reached, at /reachable, so that the fetch a module
// is handed refuses a private address before it asks, saying why, as it does where no proxy stands
// between, and that it is up, at /health.

import { lookup as resolved } from 'node:dns/promises';
import { createServer, request, STATUS_CODES } from 'node:http';
import { connect } from 'node:net';

import { bareHost, publicAddresses } from '../public-addresses.js';

// The port the proxy listens on, a forward proxy's usual one.
export const PROXY_PORT = 3128;

// The proxy's name in Proxy-Status and Via.
const NAME = 'konzilo-sources-proxy';

// The headers of one connection alone, which a request passed on, or its answer, does not carry
// further, beside those its Connection header names.
const HOP_BY_HOP = new Set(['connection', 'keep-alive', 'proxy-connection', 'proxy-authenticate', 'proxy-authorization', 'te', 'trailer', 'transfer-encoding', 'upgrade']);
// The headers of `message`, a request or an answer, as the proxy passes it on: without those of one
// connection alone, and with the proxy named after whatever else it came through in Via, by the
// version of HTTP it came in (RFC 9110, 7.6.3).
const passedOn = ({ headers, httpVersion }) => {
  const named = new Set(String(headers.connection ?? '').split(',').map((name) => name.trim().toLowerCase()));
  const kept = Object.fromEntries(Object.entries(headers).filter(([name]) => !HOP_BY_HOP.has(name) && !named.has(name)));
  return { ...kept, via: [kept.via, `${httpVersion} ${NAME}`].filter(Boolean).join(', ') };
};

// A host and a port, as CONNECT names them, `host:port` or `[address]:port`.
const AUTHORITY = /^(\[[0-9a-fA-F:.]+\]|[^\s:[\]/]+):([0-9]{1,5})$/;

// The proxies a run reaches the outside through, by scheme, { http, https }, each an origin, from
// `environment` as Node and the common tools read it: HTTP_PROXY and HTTPS_PROXY, in either case.
export const proxiesIn = (environment) => ({
  http: environment.HTTP_PROXY || environment.http_proxy || undefined,
  https: environment.HTTPS_PROXY || environment.https_proxy || undefined,
});

// What a run is handed of `proxies`, as proxiesIn() gives them: each in both cases, which Node, npm,
// curl and Git each read, and NODE_USE_ENV_PROXY, which has Node's own fetch, `node:http` and
// `node:https` take them. No host is left to reach without them, so no NO_PROXY.
export function proxyEnvironment({ http, https } = {}) {
  if (!http && !https) return {};
  return {
    ...(http ? { HTTP_PROXY: http, http_proxy: http } : {}),
    ...(https ? { HTTPS_PROXY: https, https_proxy: https } : {}),
    NODE_USE_ENV_PROXY: '1',
  };
}

// The error a Proxy-Status `header` names (RFC 9209), such as `destination_ip_prohibited`, or
// undefined.
const errorIn = (header) => /;\s*error=([a-z_]+)/.exec(header ?? '')?.[1];

// Whether the proxy at `proxy`, an origin, lets a run reach `url`'s host: true or false, or a throw
// where it finds the host nowhere, as mayReach() answers (public-addresses.js), each read by the
// error its Proxy-Status names. It is asked directly, by a connection of its own, since what a run
// asks of Node by itself goes through it.
export const reachableThrough = (proxy) => (url) => new Promise((resolve, reject) => {
  const asked = request(new URL(`/reachable?host=${encodeURIComponent(url.hostname)}`, proxy), { agent: false }, (answer) => {
    answer.resume();
    const error = errorIn(answer.headers['proxy-status']);
    if (answer.statusCode === 204) resolve(true);
    else if (error === 'destination_ip_prohibited') resolve(false);
    else reject(new Error(error === 'dns_error' ? 'the data sources\' proxy finds no address for it' : `the data sources' proxy answered ${answer.statusCode}`));
  });
  asked.on('error', reject);
  asked.end();
});

// How each connection is made, to `host` at `port`: to `addresses`, as the proxy checked them, or,
// where they are not given, to whatever `host` is looked up as.
const dialled = ({ host, port, addresses }) => connect({
  host,
  port,
  ...(addresses ? { lookup: (_name, options, done) => (options.all ? done(null, addresses) : done(null, addresses[0].address, addresses[0].family)) } : {}),
});

// `privateHosts`: the hosts reached although they lead to a private address. `lookup`: as
// publicAddresses() takes it. `dial({ host, port, addresses })`: gives a connection, a socket.
// `log(line)`: what is said of each refusal, and of each failure of the proxy's own. Gives the
// proxy, an http.Server not yet listening.
export function sourcesProxy({ privateHosts = [], lookup = resolved, dial = dialled, log = (line) => console.error(line) } = {}) {
  // Where `host` is reached: { addresses } checked, every one public, or { addresses: undefined }
  // for a host the setting names; or a refusal, { status, error, says }, which names it as `shown`,
  // with its port where one was asked for.
  const wayTo = async (host, shown = host) => {
    if (privateHosts.includes(bareHost(host))) return { addresses: undefined };
    let addresses;
    try {
      addresses = await publicAddresses(host, { lookup });
    } catch (error) {
      return { status: 502, error: 'dns_error', says: `${shown} cannot be found: ${error.message}` };
    }
    if (addresses === null) return { status: 502, error: 'destination_ip_prohibited', says: `${shown} leads to a private network, which a data source does not reach unless a setting names the host` };
    return { addresses };
  };
  const status = (error) => `${NAME}; error=${error}`;
  const refuse = (outgoing, { status: code, error, says }) => {
    outgoing.writeHead(code, { 'content-type': 'text/plain; charset=utf-8', 'proxy-status': status(error), connection: 'close' });
    outgoing.end(`${says}\n`);
  };
  // The same, on the connection a tunnel was asked for on, which is then ended.
  const answered = (socket, { status: code, error, says }) => socket.end(`HTTP/1.1 ${code} ${STATUS_CODES[code]}\r\nProxy-Status: ${status(error)}\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Length: ${Buffer.byteLength(`${says}\n`)}\r\nConnection: close\r\n\r\n${says}\n`);
  const told = (at, refusal) => {
    if (refusal.error === 'destination_ip_prohibited') log(`The data sources' proxy refused ${at}, which leads to a private network.`);
  };

  const unread = { status: 400, error: 'http_request_error', says: 'the proxy cannot read what this request asks for' };
  // What a handler throws, which ends no more than its own request, since the proxy is every run's
  // one way out: it is logged, and answered as the proxy's own failure, 500 with Proxy-Status
  // (RFC 9209), where nothing has been answered yet, or the connection is ended where something has.
  const failure = { status: 500, error: 'proxy_internal_error', says: 'the data sources\' proxy failed at this request' };
  const failed = (error) => log(`The data sources' proxy failed at a request: ${error?.message ?? error}`);
  const failedAt = (_incoming, outgoing) => (outgoing.headersSent ? outgoing.destroy() : refuse(outgoing, failure));
  const guarded = (handle, answer) => (...given) => {
    const fail = (error) => {
      failed(error);
      try {
        answer(...given);
      } catch {
        // Nothing more is said where even that fails.
      }
    };
    try {
      Promise.resolve(handle(...given)).catch(fail);
    } catch (error) {
      fail(error);
    }
  };

  // What is asked of the proxy itself: whether a host may be reached, and whether it is up.
  const own = async (incoming, outgoing) => {
    const asked = URL.parse(incoming.url, 'http://proxy');
    if (!asked) return refuse(outgoing, unread);
    const { pathname, searchParams } = asked;
    if (pathname === '/health') {
      outgoing.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' });
      return outgoing.end('ok\n');
    }
    if (pathname !== '/reachable') {
      outgoing.writeHead(404);
      return outgoing.end();
    }
    const host = searchParams.get('host');
    if (!host) return refuse(outgoing, { status: 400, error: 'http_request_error', says: 'name the host, ?host=<host>' });
    const way = await wayTo(host);
    if (way.status) return refuse(outgoing, way);
    outgoing.writeHead(204);
    return outgoing.end();
  };

  const server = createServer(guarded(async (incoming, outgoing) => {
    if (incoming.url.startsWith('/')) return own(incoming, outgoing);
    const url = URL.parse(incoming.url);
    if (url?.protocol !== 'http:') return refuse(outgoing, { status: 400, error: 'http_request_error', says: 'the proxy passes on a plain http:// request alone, and tunnels the rest by CONNECT' });
    const port = Number(url.port || 80);
    const way = await wayTo(url.hostname, url.host);
    if (way.status) {
      told(url.host, way);
      return refuse(outgoing, way);
    }
    const passing = request({
      method: incoming.method,
      path: `${url.pathname}${url.search}`,
      // The target's authority in Host, whatever the request came with (RFC 9112, 3.2.2).
      headers: { ...passedOn(incoming), host: url.host },
      createConnection: () => dial({ host: bareHost(url.hostname), port, addresses: way.addresses }),
    }, guarded((answer) => {
      outgoing.writeHead(answer.statusCode, answer.statusMessage, passedOn(answer));
      answer.pipe(outgoing);
    }, () => failedAt(incoming, outgoing)));
    passing.on('error', (error) => {
      if (outgoing.headersSent) return outgoing.destroy();
      return refuse(outgoing, { status: 503, error: 'destination_unavailable', says: `${url.host} could not be reached: ${error.message}` });
    });
    outgoing.on('close', () => passing.destroy());
    return incoming.pipe(passing);
  }, failedAt));

  server.on('connect', guarded(async (incoming, socket, head) => {
    socket.on('error', () => {});
    const [, host, given] = AUTHORITY.exec(incoming.url) ?? [];
    const port = Number(given);
    if (!host || port < 1 || port > 65535) return answered(socket, { status: 400, error: 'http_request_error', says: 'a tunnel is asked for by a host and its port, host:port' });
    const way = await wayTo(host, incoming.url);
    if (way.status) {
      told(incoming.url, way);
      return answered(socket, way);
    }
    const far = dial({ host: bareHost(host), port, addresses: way.addresses });
    let open = false;
    far.once('connect', () => {
      open = true;
      socket.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      if (head.length > 0) far.write(head);
      far.pipe(socket);
      socket.pipe(far);
    });
    far.on('error', (error) => {
      if (open) socket.destroy();
      else answered(socket, { status: 503, error: 'destination_unavailable', says: `${incoming.url} could not be reached: ${error.message}` });
    });
    socket.on('close', () => far.destroy());
    return undefined;
  }, (_incoming, socket) => (socket.bytesWritten > 0 ? socket.destroy() : answered(socket, failure))));

  return server;
}
