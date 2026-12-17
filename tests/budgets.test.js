// The budgets of ADR 0005, which compose/budgets.json holds and the gate and the server test both
// read (scripts/budgets.js): what a measure is held to, the words a broken budget fails a run with,
// naming the budget, the measure and the limit, and the report of the measures beside their
// budgets. Measuring is the gate's, acceptance/image-sizes.test.js, and the server test's,
// server/budgets.test.js.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { brokenBudget, brokenImageBudgets, budgetReport, MEASURES, readBudgets, serverBudgets } from '../scripts/budgets.js';

const LIMITS = { start: 60, idleMemory: 1500, saveToPublicPage: 20, firstByte: 15 };

test('names the budget, the measure and the limit where a measure breaks its budget, and nothing where it holds', () => {
  assert.equal(brokenBudget('saveToPublicPage', 48.24, LIMITS), 'the budget of the save to the public page is broken: 48.2 s, over its limit of 20 s');
  assert.equal(brokenBudget('idleMemory', 1612.4, LIMITS), 'the budget of the idle memory is broken: 1,612 MiB, over its limit of 1,500 MiB');
  assert.equal(brokenBudget('firstByte', 15, LIMITS), null, 'a measure at its limit holds');
  assert.equal(brokenBudget('start', 31.5, LIMITS), null);
  assert.throws(() => brokenBudget('start', 31.5, { idleMemory: 1500 }), /no budget of the start/);
});

// An image's size is the bytes of its layers as a registry holds them, compressed, which a server
// downloads, in megabytes of a million bytes, as a registry shows it.
test('names each image over its size budget, and each with none, for the platform the budgets are set for', () => {
  const images = { platform: 'linux/amd64', megabytes: { 'konzilo-web': 50, 'konzilo-builder': 300 } };
  assert.deepEqual(brokenImageBudgets({ 'konzilo-web': 49_960_000, 'konzilo-builder': 300_060_000, 'konzilo-new': 12_345_678 }, images), [
    'konzilo-builder is 300.1 MB for linux/amd64, over its budget of 300 MB',
    'konzilo-new is 12.3 MB for linux/amd64, and has no budget in compose/budgets.json',
  ]);
  assert.deepEqual(brokenImageBudgets({ 'konzilo-web': 50_049_999, 'konzilo-builder': 123_456_789 }, images), []);
});

// The server test holds a site with the demo content to its budgets, and at a release one with
// 1,000 articles beside it, each with an image of its own, to theirs, on the one server type the
// budgets were set on.
test('gives the server test the budgets of the content it measures, and the server type they were set on', () => {
  const budgets = { server: { servers: 'hetzner', type: 'cpx32', content: { demo: LIMITS, 1000: { ...LIMITS, saveToPublicPage: 45 } } } };
  assert.deepEqual(serverBudgets(budgets, {}), { servers: 'hetzner', type: 'cpx32', articles: 0, content: 'the demo content', limits: LIMITS });
  assert.deepEqual(serverBudgets(budgets, { KONZILO_TEST_ARTICLES: '1000' }), { servers: 'hetzner', type: 'cpx32', articles: 1000, content: 'the demo content and 1,000 articles', limits: { ...LIMITS, saveToPublicPage: 45 } });
  assert.throws(() => serverBudgets(budgets, { KONZILO_TEST_ARTICLES: '500' }), /KONZILO_TEST_ARTICLES.*1000/);
});

test('reports each measure beside its limit, one not measured among them', () => {
  assert.deepEqual(budgetReport({ start: 31.54, saveToPublicPage: 48.24, firstByte: 6.04 }, LIMITS), [
    'the start: 31.5 s, within its limit of 60 s',
    'the idle memory: not measured, its limit 1,500 MiB',
    'the save to the public page: 48.2 s, over its limit of 20 s',
    'the first byte of a page: 6 ms, within its limit of 15 ms',
  ]);
});

// ADR 0005 says the budgets compose/budgets.json holds, with the day they were set, so that the
// record and what the checks read are one.
test('are said in ADR 0005 as compose/budgets.json holds them, with the day they were set', () => {
  const adr = readFileSync(new URL('../docs/adr/0005-build-every-container-for-security-and-performance-and-guard-both-with-budgets.md', import.meta.url), 'utf8');
  const budgets = readBudgets();
  const number = (value) => value.toLocaleString('en-GB').replaceAll('.', '\\.');
  assert.ok(adr.includes(`**The images' size budgets, set on ${budgets.date}**`), 'the images\' table, titled with the day');
  assert.ok(adr.includes(`**The budgets of a site on a server, set on ${budgets.date}**`), 'the server\'s table, titled with the day');
  for (const [name, megabytes] of Object.entries(budgets.images.megabytes)) assert.match(adr, new RegExp(`^\\| \`${name}\` \\| ${number(megabytes)} MB \\|$`, 'm'), name);
  const { demo, ...counts } = budgets.server.content;
  const [[count, atCount]] = Object.entries(counts);
  assert.match(adr, new RegExp(`^\\| Budget \\| With the demo content \\| With ${number(Number(count))} articles more \\|$`, 'm'));
  for (const { key, name, unit } of MEASURES) {
    const label = name.replace(/^the /, '');
    assert.match(adr, new RegExp(`^\\| ${label[0].toUpperCase()}${label.slice(1)} \\| ${number(demo[key])} ${unit} \\| ${number(atCount[key])} ${unit} \\|$`, 'm'), name);
  }
  assert.ok(adr.includes(`\`${budgets.server.type}\``), 'the server type');
});
