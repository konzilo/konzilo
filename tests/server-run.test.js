// What each file of the server test does alike (server/lib/run.js): works run beside each other, as
// the budgets' content is written while their server is made.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { together, wait } from '../server/lib/run.js';

test('runs works beside each other, giving what each gave once all have ended', async () => {
  const order = [];
  const given = await together(async () => {
    order.push('content begun');
    await wait(30);
    order.push('content ended');
    return 'articles';
  }, async () => {
    order.push('server begun');
    await wait(5);
    order.push('server ended');
    return 'server';
  });
  assert.deepEqual(given, ['articles', 'server']);
  assert.deepEqual(order, ['content begun', 'server begun', 'server ended', 'content ended']);
});

test('throws what failed only once every work has ended, so that none goes on beside the cleanup', async () => {
  let ended = false;
  await assert.rejects(together(() => {
    throw new Error('no location has room for ccx13');
  }, async () => {
    await wait(20);
    ended = true;
  }), /no location has room for ccx13/);
  assert.equal(ended, true, 'the other work ended first');
  await assert.rejects(together(async () => {
    await wait(10);
    throw new Error('the content');
  }, async () => {
    throw new Error('the server');
  }), /the content/, 'the first work\'s failure where more than one failed');
});
