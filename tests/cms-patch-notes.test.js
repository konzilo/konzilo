// The note of each patch of Sveltia (src/cms/patches.json) says what the patch does and why,
// and stands on its own: no phrase in it points at what the editor did before the patch.
// A phrase of behaviour over time, such as a draft backup that can no longer be saved, is
// no such pointer and is not looked for.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const PATCHES = JSON.parse(readFileSync(new URL('../src/cms/patches.json', import.meta.url), 'utf8'));
const POINTERS = /\b(as before|as (?:it|they) did|previously|formerly|until now|now that|nowhere now)\b/i;

test('every patch has a note of its own', () => {
  for (const patch of PATCHES) assert.ok(typeof patch.why === 'string' && patch.why.trim().length > 0, patch.find);
});

test('no patch note points at earlier work', () => {
  const pointing = PATCHES.filter((patch) => POINTERS.test(patch.why)).map((patch) => `${patch.why.match(POINTERS)[0]}: ${patch.why}`);
  assert.deepEqual(pointing, []);
});
