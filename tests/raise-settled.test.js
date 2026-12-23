// How a raise waits until a site has come to rest (raise/lib/settled.js): it looks again while a first
// build may be under way, says how long that took, and where nothing could be read says why.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { settled } from '../raise/lib/settled.js';

// What settled() gives and says where `looks` answers one look after another, each two seconds on.
async function given(looks) {
  let clock = 0;
  const said = [];
  const lines = await settled('the site', async () => {
    const look = looks.length > 1 ? looks.shift() : looks[0];
    if (look instanceof Error) throw look;
    return look;
  }, { within: 10_000, say: (line) => said.push(line), now: () => clock, wait: async (ms) => { clock += ms; } });
  return { lines, said };
}

test('looks until nothing is off, and says how long that took', async () => {
  assert.deepEqual(await given([['the post a is gone'], new Error('no answer'), []]), { lines: [], said: ['the site was as it is to be after 4 s'] });
});

test('gives what was off at the last look, where something still is', async () => {
  const { lines, said } = await given([['the post a is gone', 'the post b is gone'], ['the post b is gone']]);
  assert.deepEqual(lines, ['the post b is gone']);
  assert.deepEqual(said, ['the site was not as it is to be within 10 s']);
});

test('fails by what every look failed by, where none could be made', async () => {
  await assert.rejects(given([new Error('adam does not sign in')]), /adam does not sign in/);
});

test('fails by the last look\'s fault, where an earlier one could be made and the last could not', async () => {
  await assert.rejects(given([['the post a is gone'], new Error('adam does not sign in')]), /adam does not sign in/);
});
