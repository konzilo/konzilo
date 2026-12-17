#!/usr/bin/env node
// The data sources' proxy (ADR 0087), which the server overlay runs in a container of its own: on a
// server, the one way out of the network `sources` is in. It lets through what a run asks of a
// public address alone, unless KONZILO_SOURCE_PRIVATE_HOSTS names the host, and the site's
// dependencies that `sources` installs with them, and says in its log each host and port it
// refuses (src/sources/proxy.js). It holds no credential and reads nothing of the site's.

import { hostsNamed } from '../src/public-addresses.js';
import { PROXY_PORT, sourcesProxy } from '../src/sources/proxy.js';

process.on('SIGTERM', () => process.exit(0));

const privateHosts = hostsNamed(process.env.KONZILO_SOURCE_PRIVATE_HOSTS);
sourcesProxy({ privateHosts }).listen(PROXY_PORT, () => {
  console.error(`The data sources' proxy lets through public addresses alone${privateHosts.length > 0 ? `, and ${privateHosts.join(', ')}` : ''}, on the port ${PROXY_PORT}.`);
});
