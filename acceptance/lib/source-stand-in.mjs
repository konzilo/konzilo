// A stand-in for the interface a data source reads, in a container of its own on the data sources'
// network in a site's Compose project, so that no run reaches an outside address. It goes by two
// names there: one the setting names, which a source's fetch may reach despite its private
// address, and one it does not. `/prices` answers with a closing price, and `/inward` redirects to
// `/prices` under the name the setting does not name.

import { createServer } from 'node:http';

createServer((incoming, outgoing) => {
  const { pathname } = new URL(incoming.url, 'http://stand-in');
  if (pathname === '/prices') {
    outgoing.writeHead(200, { 'content-type': 'application/json' });
    return outgoing.end('{"close":118.25}');
  }
  if (pathname === '/inward') {
    outgoing.writeHead(302, { location: 'http://private-stand-in:8080/prices' });
    return outgoing.end();
  }
  outgoing.writeHead(404);
  return outgoing.end();
}).listen(8080);
