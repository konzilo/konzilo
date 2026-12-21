// What each file of the server test does alike (server/lib/run.js): works run beside each other, as
// the budgets' content is written while their server is made; and a host asked though this machine's
// resolver keeps a name server's failed answer.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { asking, together, wait } from '../server/lib/run.js';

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

// A host asked where the machine's resolver finds nothing, as it goes on doing for more than a
// minute once a name server has failed to answer it: `at` holds the address each try was made at,
// none where the machine's resolver looks the name up.
const unfound = (at) => async ({ name, address }) => {
  at.push(address);
  if (!address) throw Object.assign(new Error(`getaddrinfo ENOTFOUND ${name}`), { code: 'ENOTFOUND' });
  return { status: 200 };
};

test('asks the name server itself where this machine\'s resolver keeps a failed answer, until it gives the name\'s address', async () => {
  const at = [];
  let looked = 0;
  const ask = asking(undefined, { every: 1, by: unfound(at), look: async (name) => {
    assert.equal(name, 'git.example.org');
    looked += 1;
    if (looked < 5) throw Object.assign(new Error('queryA ESERVFAIL'), { code: 'ESERVFAIL' });
    return ['192.0.2.7'];
  } });
  assert.deepEqual(await ask({ name: 'git.example.org' }), { status: 200 });
  assert.equal(at.at(-1), '192.0.2.7');
  assert.equal(looked, 5);
});

test('gives up on a name no server knows once its time is out, with what the resolver said', async () => {
  const at = [];
  const ask = asking(undefined, { every: 1, within: 30, by: unfound(at), look: async () => {
    throw Object.assign(new Error('queryA ENOTFOUND'), { code: 'ENOTFOUND' });
  } });
  await assert.rejects(ask({ name: 'git.example.org' }), /getaddrinfo ENOTFOUND git\.example\.org/);
  assert.ok(at.length > 1, 'tried again first');
});

test('throws at once what is no failed lookup, such as a refused certificate', async () => {
  let tries = 0;
  const ask = asking(undefined, { every: 1, by: async () => {
    tries += 1;
    throw Object.assign(new Error('unable to verify the first certificate'), { code: 'UNABLE_TO_VERIFY_LEAF_SIGNATURE' });
  }, look: async () => assert.fail('no name is looked up') });
  await assert.rejects(ask({ name: 'git.example.org' }), /unable to verify/);
  assert.equal(tries, 1);
});
