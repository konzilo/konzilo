// A stand-in for a press release distributor's interface, which a data source of the acceptance
// suite's site reads, in a container of its own on the data sources' network in a site's Compose
// project, so that no run reaches an outside address. It answers from the folder the test writes,
// read at each request: `/releases` with `releases.json`, and `/files/<name>` with `files/<name>`,
// each only to the key `key` holds, as `Authorization: Bearer <key>`, else 401; and 503 to
// everything while the folder holds a file `down`.

import { existsSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { basename, join } from 'node:path';

const FOLDER = '/stand-in';
const held = (...path) => join(FOLDER, ...path);

createServer((incoming, outgoing) => {
  const answer = (status, type, body) => {
    outgoing.writeHead(status, type ? { 'content-type': type } : {});
    outgoing.end(body);
  };
  if (existsSync(held('down'))) return answer(503);
  const key = readFileSync(held('key'), 'utf8').trim();
  if (incoming.headers.authorization !== `Bearer ${key}`) return answer(401);
  const { pathname } = new URL(incoming.url, 'http://distributor');
  if (pathname === '/releases') return answer(200, 'application/json', readFileSync(held('releases.json')));
  const file = held('files', basename(pathname));
  if (pathname.startsWith('/files/') && existsSync(file)) return answer(200, 'application/pdf', readFileSync(file));
  return answer(404);
}).listen(8080);
