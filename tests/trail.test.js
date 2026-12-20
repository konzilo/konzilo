// The trail of a browser of the editor's session (acceptance/lib/trail.js): what it keeps of
// each entry, sanitised, how many it keeps, and the part of it before an error.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { lockAnswer, trailOf } from '../acceptance/lib/trail.js';

const PLANTED = 'Planted-Env-Secret-4c3b2a';
const origins = { admin: 'http://localhost:51234', preview: 'http://localhost:51235' };

// A clock that stands at `start` and goes on by `step` milliseconds each time it is read.
const clock = (start = Date.parse('2026-12-20T09:00:00Z'), step = 0) => {
  let at = start - step;
  return () => {
    at += step;
    return new Date(at);
  };
};

test('keeps where a frame went, its size and a rejection with its stack, each frame by its role, and nothing secret', () => {
  const trail = trailOf({ engine: 'chromium', origins, now: clock() });
  trail.keep({ kind: 'navigated', frame: `http://localhost:51235/a-post/?draft=${PLANTED}`, top: false });
  trail.keep({ kind: 'resized', frame: 'http://localhost:51235/a-post/', size: '1280×1312' });
  trail.keep({
    kind: 'rejection',
    frame: 'http://localhost:51235/a-post/',
    size: '1280×1312',
    name: 'InvalidStateError',
    message: `Transition was aborted, token=${PLANTED}`,
    stack: `InvalidStateError: Transition was aborted\n${Array.from({ length: 30 }, (_, at) => `    at f${at} (http://localhost:51235/x.js?v=${PLANTED}:1:${at})`).join('\n')}`,
  });
  const [navigated, resized, rejection] = trail.entries;
  assert.deepEqual(navigated, { at: '2026-12-20T09:00:00.000Z', engine: 'chromium', kind: 'navigated', frame: 'preview /a-post/?draft=…', top: false });
  assert.deepEqual(resized, { at: '2026-12-20T09:00:00.000Z', engine: 'chromium', kind: 'resized', frame: 'preview /a-post/', size: '1280×1312' });
  assert.equal(rejection.name, 'InvalidStateError');
  assert.equal(rejection.message, 'Transition was aborted, token=[redacted]');
  assert.equal(rejection.stack.length, 20);
  assert.equal(rejection.stack[1], '    at f0 (http://localhost:51235/x.js?v=…:1:0)');
  assert.doesNotMatch(JSON.stringify(trail.entries), new RegExp(PLANTED));
});

test('keeps each answer to a lock request by its method, operation and status, with its time, and nothing of the tab or the form', () => {
  const form = `articles%2Fentries%2F${PLANTED}`;
  const tab = `tab=${PLANTED}`;
  const at = 'http://localhost:51234/_konzilo/locks';
  assert.deepEqual(lockAnswer({ method: 'PUT', url: `${at}/${form}?${tab}`, status: 200 }), { kind: 'lock', method: 'PUT', how: 'hold', status: 200 });
  assert.deepEqual(lockAnswer({ method: 'PUT', url: `${at}/${form}?${tab}&takeOver=true`, status: 502 }), { kind: 'lock', method: 'PUT', how: 'take over', status: 502 });
  assert.deepEqual(lockAnswer({ method: 'DELETE', url: `${at}/${form}?${tab}`, status: 204 }), { kind: 'lock', method: 'DELETE', how: 'release', status: 204 });
  assert.deepEqual(lockAnswer({ method: 'DELETE', url: `${at}?${tab}`, status: 204 }), { kind: 'lock', method: 'DELETE', how: 'end', status: 204 });
  assert.deepEqual(lockAnswer({ method: 'GET', url: `${at}?${tab}&after=3`, status: 200 }), { kind: 'lock', method: 'GET', how: 'watch', status: 200 });
  for (const url of ['http://localhost:51234/_konzilo/lockstep', 'http://localhost:51234/api/v1/repos', 'not an address']) assert.equal(lockAnswer({ method: 'GET', url, status: 200 }), null, url);
  const trail = trailOf({ engine: 'firefox', origins, now: clock() });
  trail.keep(lockAnswer({ method: 'PUT', url: `${at}/${form}?${tab}`, status: 502 }));
  assert.deepEqual(trail.entries, [{ at: '2026-12-20T09:00:00.000Z', engine: 'firefox', kind: 'lock', how: 'hold', method: 'PUT', status: 502 }]);
});

test('keeps the last hundred entries', () => {
  const trail = trailOf({ engine: 'webkit', origins, now: clock() });
  for (let at = 0; at < 130; at += 1) trail.keep({ kind: 'resized', size: `${at}×1` });
  assert.equal(trail.entries.length, 100);
  assert.equal(trail.entries[0].size, '30×1');
  assert.equal(trail.entries.at(-1).size, '129×1');
});

test('gives an error the entries of the ten seconds before it, the last twelve at most, and not itself', () => {
  const trail = trailOf({ engine: 'firefox', origins, now: clock(Date.parse('2026-12-20T09:00:00Z'), 500) });
  for (let at = 0; at < 40; at += 1) trail.keep({ kind: 'resized', size: `${at}×1` });
  const error = trail.keep({ kind: 'pageerror', message: 'Viewport size changed' });
  const before = trail.before(error);
  assert.deepEqual(before.map(({ size }) => size), Array.from({ length: 12 }, (_, at) => `${28 + at}×1`));
  assert.equal(before.includes(error), false);

  const quiet = trailOf({ engine: 'firefox', origins, now: clock(Date.parse('2026-12-20T09:00:00Z'), 4000) });
  for (let at = 0; at < 5; at += 1) quiet.keep({ kind: 'resized', size: `${at}×1` });
  // At 20 s: the entries at 12 and 16 s are within ten seconds, the one at 8 s is not.
  assert.deepEqual(quiet.before(quiet.keep({ kind: 'pageerror', message: 'late' })).map(({ size }) => size), ['3×1', '4×1']);
});
