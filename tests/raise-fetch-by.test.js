// The asking a raise's reading takes in place of fetch (raise/lib/fetch-by.js), by the ask of the tests
// of a site on a server (acceptance/lib/own-server.js), against a server on the loopback: an answer
// whose bytes are no text comes whole, as the originals and the documents a raise compares do; and a
// question whose connection broke is asked again where asking twice changes nothing, and is told of.

import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { after, before, test } from 'node:test';

import { ask } from '../acceptance/lib/own-server.js';
import { fetchBy } from '../raise/lib/fetch-by.js';

const BYTES = Buffer.from([0x25, 0x50, 0xff, 0xfe, 0x00, 0xc3, 0x28]);
const server = createServer((request, answer) => answer.writeHead(200, { 'content-type': 'application/pdf', 'set-cookie': ['a=1', 'b=2'] }).end(BYTES));
let get;
// How many of the next connections the server breaks, what it was asked, and what was said of it.
let breaks = 0;
const asked = [];
const said = [];
server.prependListener('request', ({ method, socket }) => {
  asked.push(method);
  if (breaks > 0) {
    breaks -= 1;
    socket.resetAndDestroy();
  }
});

before(async () => {
  await new Promise((up) => server.listen(0, '127.0.0.1', up));
  const { port } = server.address();
  get = fetchBy((options) => ask({ ...options, address: '127.0.0.1', port, secure: false }), { say: (line) => said.push(line), wait: async () => {} });
});
after(() => server.close());

test('gives an answer\'s bytes as they came, and each of its cookies', async () => {
  const answer = await get('http://site.example/documents/prices.pdf');
  assert.deepEqual([...Buffer.from(await answer.arrayBuffer())], [...BYTES]);
  assert.deepEqual(answer.headers.getSetCookie(), ['a=1', 'b=2']);
});

test('asks again where the connection broke, and says so, and gives up where it goes on breaking', async () => {
  asked.length = 0;
  breaks = 2;
  assert.equal((await get('http://site.example/')).status, 200);
  assert.deepEqual([asked.length, said.length], [3, 2]);
  assert.match(said[0], /^site\.example broke the connection as \/ was asked for, ECONNRESET: asking again$/);
  breaks = 3;
  await assert.rejects(get('http://site.example/'), { code: 'ECONNRESET' });
  breaks = 0;
});

test('never sends a save or a form twice', async () => {
  asked.length = 0;
  breaks = 1;
  await assert.rejects(get('http://site.example/save', { method: 'POST', body: 'words' }), { code: 'ECONNRESET' });
  assert.deepEqual(asked, ['POST']);
});
