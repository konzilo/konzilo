// A server of the core's own that the web server passes requests on to, the service in either role
// and the live preview's gate (ADR 0044): Node's, as createServer() makes it, but that it keeps a
// connection with no request on it open for IDLE_KEPT, a minute longer than the web server keeps
// its own end of one, as each proxy's `keepalive` in compose/web/Caddyfile says, so that the web
// server alone ever closes an idle connection between them. A server that closed one first could
// do so as the web server sends a request on it, which the server then never reads; the web
// server sends again only a GET, a HEAD, an OPTIONS or a TRACE, and answers any other with 502,
// such as a lock's PUT or DELETE, or a form's POST, which never reached the server.

import { createServer } from 'node:http';

export const IDLE_KEPT = 3 * 60_000;

// `options` and `listener` as createServer() takes them, but `keepAliveTimeout`, which is IDLE_KEPT.
export const proxiedServer = (options, listener) => createServer({ ...options, keepAliveTimeout: IDLE_KEPT }, listener);
