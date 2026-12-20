// What a gate's report may keep of a log, an error or an address (scripts/sanitise.js): no
// token, cookie, header, one-time code, query value, mail address or secret of the site's, each
// planted here and looked for after, and still what explains a failure: the line, the path, the
// status, an exit code and a commit's first characters.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { sanitise, sanitisedUrl, sanitisedValue } from '../scripts/sanitise.js';

const PLANTED = {
  token: '6f1d2c3b4a5968778695a4b3c2d1e0f9a8b7c6d5',
  cookie: 'PlantedCookieValue1234',
  otp: '493817',
  query: 'planted-query-value',
  mail: 'anna.planted@example.org',
  secret: 'Planted-Env-Secret-9f8e7d',
  bearer: 'PlantedBearerToken-AbC123xYz',
  jwt: 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJhbm5hIn0.c2lnbmF0dXJlLXBsYW50ZWQ',
};

const leaks = (text) => Object.entries(PLANTED).filter(([, value]) => text.includes(value)).map(([name]) => name);

test('keeps no planted secret of a log\'s lines, however a line holds it', () => {
  const log = [
    `2026-12-20T09:00:00Z GET /_konzilo/locks/articles%2Fone.md?tab=${PLANTED.query}&other=2 502`,
    `Cookie: i_like_gitea=${PLANTED.cookie}; lang=en-GB`,
    `set-cookie: session=${PLANTED.cookie}`,
    `Authorization: token ${PLANTED.token}`,
    `asked with Bearer ${PLANTED.bearer} for the feed`,
    `posted user_name=anna&passcode=${PLANTED.otp}`,
    `{"level":"error","logger":"http.log.error","msg":"EOF","request":{"method":"PUT","uri":"/_konzilo/locks/a?tab=${PLANTED.query}","headers":{"Cookie":["i_like_gitea=${PLANTED.cookie}"],"Authorization":["token ${PLANTED.token}"]}},"status":502}`,
    `mail to ${PLANTED.mail} queued`,
    `the account's password is ${PLANTED.secret}`,
    `id ${PLANTED.jwt} given`,
    `{"otp":"${PLANTED.otp}","token":"${PLANTED.token}"}`,
  ].join('\n');
  const kept = sanitise(log, { secrets: [PLANTED.secret] });
  assert.deepEqual(leaks(kept), []);
  assert.equal(kept.split('\n').length, 11, 'a line for each line');
});

test('keeps what explains a failure: the path, the status, the method, an exit code and a commit\'s start', () => {
  assert.equal(sanitise('GET /_konzilo/locks/articles%2Fone.md?tab=abc&x=1 502'), 'GET /_konzilo/locks/articles%2Fone.md?tab=…&x=… 502');
  assert.equal(sanitise('typesense exited with code: 137 (OOMKilled true)'), 'typesense exited with code: 137 (OOMKilled true)');
  assert.equal(sanitise('built c4a1f3b6de710ec1a666defbaac9fab58439b2bd in 4.2 s'), 'built c4a1f3b6… in 4.2 s');
  assert.equal(sanitise('dial tcp 172.18.0.5:3000: connect: connection refused'), 'dial tcp 172.18.0.5:3000: connect: connection refused');
  const line = JSON.parse(sanitise('{"level":"error","msg":"EOF","request":{"method":"PUT","uri":"/a?tab=1","headers":{"Cookie":["x"]}},"status":502}'));
  assert.deepEqual(line, { level: 'error', msg: 'EOF', request: { method: 'PUT', uri: '/a?tab=…', headers: '[redacted]' }, status: 502 });
});

test('gives an address as its host\'s role and its path, with its query\'s names and none of its values', () => {
  const origins = { admin: 'http://localhost:51234', site: 'http://localhost:51235' };
  assert.equal(sanitisedUrl(`http://localhost:51234/_konzilo/locks/articles%2Fone.md?tab=${PLANTED.query}`, origins), 'admin /_konzilo/locks/articles%2Fone.md?tab=…');
  assert.equal(sanitisedUrl('http://localhost:51235/en/news/', origins), 'site /en/news/');
  assert.equal(sanitisedUrl('http://localhost:51234/#/collections/articles/entries/one', origins), 'admin /#/collections/articles/entries/one');
  assert.equal(sanitisedUrl(`http://localhost:51234/callback#access_token=${PLANTED.token}`, origins), 'admin /callback#…');
  assert.equal(sanitisedUrl('https://elsewhere.example/x?y=1', origins), 'elsewhere.example /x?y=…');
  assert.equal(sanitisedUrl('not an address'), 'not an address');
});

test('keeps of a record the fields it names, with headers, cookies and secrets left out', () => {
  const kept = sanitisedValue({ message: `failed at /x?code=${PLANTED.query}`, headers: { cookie: PLANTED.cookie }, password: PLANTED.secret, nested: [{ token: PLANTED.token, status: 502 }] });
  assert.deepEqual(kept, { message: 'failed at /x?code=…', headers: '[redacted]', password: '[redacted]', nested: [{ token: '[redacted]', status: 502 }] });
});
