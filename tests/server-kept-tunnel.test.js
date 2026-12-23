// A forward over SSH that the server test opens again where its connection is cut.

import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { test } from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';

import { keptTunnel } from '../server/lib/kept-tunnel.js';

// Forwards as stand-ins, in the order they were started, and what was done between them.
function given(options = {}) {
  const children = [];
  const steps = [];
  const tunnel = keptTunnel(() => {
    const child = Object.assign(new EventEmitter(), { exitCode: null, signalCode: null });
    child.cut = () => {
      child.exitCode = 255;
      child.emit('exit', 255, null);
    };
    child.kill = () => {
      child.signalCode = 'SIGTERM';
      child.emit('exit', null, 'SIGTERM');
    };
    children.push(child);
    steps.push('start');
    return child;
  }, { every: 1, clear: async () => steps.push('clear'), log: (text) => steps.push(text), ...options });
  return { tunnel, children, steps };
}

test('opens a forward again each time it is cut, once what the last one left is gone', async () => {
  const { tunnel, children, steps } = given();
  tunnel.keep();
  children[0].cut();
  await wait(20);
  children[1].cut();
  await wait(20);
  assert.deepEqual(steps, ['start', 'was cut, and is opened again', 'clear', 'start', 'was cut, and is opened again', 'clear', 'start']);
  assert.equal(tunnel.ended(), false);
});

test('opens it again where what is left cannot be taken away, and where it was cut just before it was to be kept', async () => {
  const { tunnel, children } = given({ clear: async () => { throw new Error('no route'); } });
  children[0].cut();
  await wait(20);
  assert.equal(children.length, 1, 'one that never stood is not');
  assert.equal(tunnel.ended(), true);
  tunnel.keep();
  await wait(20);
  assert.equal(children.length, 2);
});

test('leaves a closed one closed, also where it is closed as it waits', async () => {
  const closed = given();
  closed.tunnel.keep();
  closed.tunnel.close();
  await wait(20);
  assert.deepEqual(closed.steps, ['start']);
  const waiting = given({ every: 10 });
  waiting.tunnel.keep();
  waiting.children[0].cut();
  waiting.tunnel.close();
  await wait(40);
  assert.equal(waiting.children.length, 1);
});
