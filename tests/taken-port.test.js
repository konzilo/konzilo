// A site's start that finds one of its host ports taken by something else on the machine, between
// the port's choice and Docker's bind of it (acceptance/lib/taken-port.js, ADR 0104).

import assert from 'node:assert/strict';
import { createServer } from 'node:net';
import { test } from 'node:test';

import { freePortNow, startOnFreePorts, takenPortIn } from '../acceptance/lib/taken-port.js';

// What Compose says when Docker cannot bind a host port of the web server's.
const TAKEN = 'docker compose up --wait --wait-timeout 600: 1\n\n Container accept-1-web-1 Error response from daemon: failed to set up container networking: driver failed programming external connectivity on endpoint accept-1-web-1 (e3d70fce5206): failed to bind host port 127.0.0.1:58633/tcp: address already in use\n';

// A start that answers each call by the next of `outcomes`: a string it gives back, or an Error it throws.
const starting = (outcomes) => {
  const calls = [];
  return {
    calls,
    start: () => {
      const outcome = outcomes[calls.length];
      calls.push(outcome);
      if (outcome instanceof Error) throw outcome;
      return outcome;
    },
  };
};

test('chooses another port for the host whose port was taken, says so, and starts once more', () => {
  const ports = { site: 58630, admin: 58633, git: 58640, preview: 58641, mail: 58642 };
  const { start, calls } = starting([new Error(TAKEN), 'started']);
  const chosen = [];
  const said = [];
  const result = startOnFreePorts({ start, ports, choose: (which) => { chosen.push(which); return 61001; }, say: (words) => said.push(words) });
  assert.equal(result, 'started');
  assert.equal(calls.length, 2);
  assert.deepEqual(chosen, ['admin']);
  assert.deepEqual(said, ['the admin host\'s port 58633 was taken when the site started, so it starts again with the admin host on 61001']);
});

test('makes one more choice and no more: a port taken again fails the start with what the second start said', () => {
  const ports = { site: 58630, admin: 58633, git: 58640, preview: 58641, mail: 58642 };
  const again = new Error(TAKEN.replace('58633', '61001'));
  const { start, calls } = starting([new Error(TAKEN), again, 'never']);
  const chosen = [];
  const said = [];
  assert.throws(() => startOnFreePorts({ start, ports, choose: (which) => { chosen.push(which); ports[which] = 61001; return 61001; }, say: (words) => said.push(words) }), (error) => error === again);
  assert.equal(calls.length, 2);
  assert.deepEqual(chosen, ['admin']);
  assert.equal(said.length, 1);
});

test('fails at once on any other failure, choosing nothing, as on a port that is none of the site\'s', () => {
  const ports = { site: 58630, admin: 58634, git: 58640, preview: 58641, mail: 58642 };
  for (const failure of [new Error('docker compose up --wait --wait-timeout 600: 1\ncontainer accept-1-seed-1 exited (1)'), new Error(TAKEN)]) {
    const { start, calls } = starting([failure, 'never']);
    const chosen = [];
    assert.throws(() => startOnFreePorts({ start, ports, choose: (which) => { chosen.push(which); return 61001; }, say: () => {} }), (error) => error === failure);
    assert.equal(calls.length, 1);
    assert.deepEqual(chosen, []);
  }
});

test('reads the port Docker could not bind in each of the ways Docker says it, on either loopback', () => {
  assert.equal(takenPortIn(TAKEN), 58633);
  assert.equal(takenPortIn('failed to bind host port [::1]:58633/tcp: address already in use'), 58633);
  assert.equal(takenPortIn('failed to bind host port for 127.0.0.1:58633:172.18.0.4:58633/tcp: address already in use'), 58633);
  assert.equal(takenPortIn('driver failed programming external connectivity on endpoint accept-1-web-1 (e3d7): Bind for 127.0.0.1:58633 failed: port is already allocated'), 58633);
  assert.equal(takenPortIn('Error starting userland proxy: listen tcp4 127.0.0.1:58633: bind: address already in use'), 58633);
  assert.equal(takenPortIn('Error starting userland proxy: listen tcp6 [::1]:58633: bind: address already in use'), 58633);
  for (const other of ['container accept-1-seed-1 exited (1)', 'failed to bind host port 127.0.0.1:58633/tcp: permission denied', '', undefined]) assert.equal(takenPortIn(other), null);
});

test('chooses a port of the loopback free just now, as a start that cannot wait for a promise can', async () => {
  const port = freePortNow();
  assert.ok(Number.isInteger(port) && port > 0 && port < 65536, String(port));
  const server = createServer();
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', resolve);
  });
  await new Promise((resolve) => {
    server.close(resolve);
  });
});
