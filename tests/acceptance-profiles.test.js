// The acceptance suite's override for the profile `free` (acceptance/lib/profile-free.yaml, ADR
// 0104): it lifts the ceiling on processors of every service compose/compose.yaml gives one, and
// nothing else, so that a site under it runs the product's own files but for that.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { parse } from 'yaml';

import { FREE } from '../acceptance/lib/start-steps.js';

const RESET = Symbol('reset');
const read = (path) => parse(readFileSync(path, 'utf8'), { merge: true, customTags: [{ tag: '!reset', resolve: () => RESET }] });
const product = read(new URL('../compose/compose.yaml', import.meta.url));
const free = read(FREE);

test("lifts the ceiling on processors of every service the product gives one, and of none it lacks", () => {
  const ceilinged = Object.entries(product.services).filter(([, service]) => 'cpus' in service).map(([name]) => name).sort();
  assert.ok(ceilinged.length >= 14, 'every service has a ceiling');
  assert.deepEqual(Object.keys(free.services).sort(), ceilinged);
});

test('leaves every other limit as the product sets it, and names no file, volume or network', () => {
  for (const [name, service] of Object.entries(free.services)) assert.deepEqual(service, { cpus: RESET }, name);
  assert.deepEqual(Object.keys(free), ['services']);
  // The weights and the memory a test still runs under are the product's.
  for (const [name, service] of Object.entries(product.services)) {
    assert.ok('cpu_shares' in service, `${name} has a weight`);
    assert.ok('mem_limit' in service, `${name} has a memory limit`);
  }
});
