// The budgets of ADR 0005, which compose/budgets.json holds and the gate and the server test both
// read (scripts/budgets.js): what a measure is held to, the words a broken budget fails a run with,
// naming the budget, the measure and the limit, the report of the measures beside their budgets,
// and the rule each budget is set by from the runs that measure it. Measuring is the gate's,
// acceptance/image-sizes.test.js, and the server test's, server/budgets.test.js.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { brokenBudget, brokenImageBudgets, budgetFrom, budgetReport, imageBudgetFrom, imageReport, limitSaid, MEASURES, readBudgets, serverBudgets } from '../scripts/budgets.js';

const LIMITS = { startSeconds: 60, idleMemoryMebibytes: 1500, saveToPublicPageSeconds: 20, firstByteMilliseconds: 15 };

test('names the budget, the measure and the limit where a measure breaks its budget, and nothing where it holds', () => {
  assert.equal(brokenBudget('saveToPublicPageSeconds', 48.24, LIMITS), 'the budget of the save to the public page is broken: 48.2 s, over its limit of 20 s');
  assert.equal(brokenBudget('idleMemoryMebibytes', 1612.4, LIMITS), 'the budget of the idle memory is broken: 1,612 MiB, over its limit of 1,500 MiB');
  assert.equal(brokenBudget('firstByteMilliseconds', 8.04, { ...LIMITS, firstByteMilliseconds: 8 }), null, 'a measure at its limit, as it is said, holds');
  assert.equal(brokenBudget('firstByteMilliseconds', 8.06, { ...LIMITS, firstByteMilliseconds: 8 }), 'the budget of the first byte of a page is broken: 8.1 ms, over its limit of 8.0 ms');
  assert.equal(brokenBudget('startSeconds', 31.5, LIMITS), null);
  assert.throws(() => brokenBudget('startSeconds', 31.5, { idleMemoryMebibytes: 1500 }), /no budget of the start/);
});

// A budget is set to two significant figures, so a limit is said to two at least, as 8.0 beside 7.7.
test('says a limit to the two significant figures a budget is set to, at least', () => {
  assert.deepEqual([limitSaid(8, 'ms'), limitSaid(7.7, 'ms'), limitSaid(45, 's'), limitSaid(120, 's'), limitSaid(1500, 'MiB'), limitSaid(0.5, 's'), limitSaid(7.75, 'ms')], ['8.0 ms', '7.7 ms', '45 s', '120 s', '1,500 MiB', '0.50 s', '7.75 ms']);
});

// A person lowers a budget by hand in compose/budgets.json, so each key says its unit.
test('names each measure\'s unit in its key, as compose/budgets.json holds it', () => {
  const WORDS = { s: 'Seconds', ms: 'Milliseconds', MiB: 'Mebibytes' };
  for (const { key, unit } of MEASURES) assert.ok(key.endsWith(WORDS[unit]), `${key} in ${unit}`);
  const { images, server } = readBudgets();
  assert.ok(Object.hasOwn(images, 'megabytes'));
  for (const limits of Object.values(server.content)) assert.deepEqual(Object.keys(limits), MEASURES.map(({ key }) => key));
});

// An image's size is the bytes of its layers as a registry holds them, compressed, which a server
// downloads, in megabytes of a million bytes, as a registry shows it.
test('names each image over its size budget, and each with none, for the platform the budgets are set for, and reports each beside its budget', () => {
  const images = { platform: 'linux/amd64', megabytes: { 'konzilo-web': 50, 'konzilo-builder': 300 } };
  const sizes = { 'konzilo-web': 49_960_000, 'konzilo-builder': 300_060_000, 'konzilo-new': 12_345_678 };
  assert.deepEqual(brokenImageBudgets(sizes, images), [
    'konzilo-builder is 300.1 MB for linux/amd64, over its budget of 300 MB',
    'konzilo-new is 12.3 MB for linux/amd64, and has no budget in compose/budgets.json',
  ]);
  assert.deepEqual(imageReport(sizes, images), [
    'konzilo-web is 50 MB for linux/amd64, within its budget of 50 MB',
    'konzilo-builder is 300.1 MB for linux/amd64, over its budget of 300 MB',
    'konzilo-new is 12.3 MB for linux/amd64, and has no budget in compose/budgets.json',
  ]);
  assert.deepEqual(brokenImageBudgets({ 'konzilo-web': 50_049_999, 'konzilo-builder': 123_456_789 }, images), []);
  assert.deepEqual(imageReport({ 'konzilo-builder': 1_234_567_890 }, { ...images, megabytes: { 'konzilo-builder': 1300 } }), ['konzilo-builder is 1,234.6 MB for linux/amd64, within its budget of 1,300 MB']);
});

// The server test holds a site with the demo content to its budgets, and at a release one with
// 1,000 articles beside it, each with an image of its own, to theirs, on the one server type the
// budgets were set on, and measures none where its servers are made otherwise.
test('gives the server test the budgets of the content it measures, and the server type they were set on', () => {
  const budgets = { server: { servers: 'hetzner', type: 'cpx32', content: { demo: LIMITS, 1000: { ...LIMITS, saveToPublicPageSeconds: 45 } } } };
  const lab = { KONZILO_TEST_SERVERS: 'hetzner' };
  assert.deepEqual(serverBudgets(budgets, lab), { servers: 'hetzner', type: 'cpx32', articles: 0, content: 'the demo content', limits: LIMITS, unmeasured: null });
  assert.deepEqual(serverBudgets(budgets, { ...lab, KONZILO_TEST_ARTICLES: '1000' }), { servers: 'hetzner', type: 'cpx32', articles: 1000, content: 'the demo content and 1,000 articles', limits: { ...LIMITS, saveToPublicPageSeconds: 45 }, unmeasured: null });
  assert.throws(() => serverBudgets(budgets, { ...lab, KONZILO_TEST_ARTICLES: '500' }), /KONZILO_TEST_ARTICLES.*1000/);
});

test('says why the budgets are not measured where the server test makes its servers by another adapter, or names none', () => {
  const budgets = { server: { servers: 'hetzner', type: 'ccx13', content: { demo: LIMITS } } };
  assert.equal(serverBudgets(budgets, { KONZILO_TEST_SERVERS: 'other' }).unmeasured, 'the budgets are measured on ccx13 alone, the server type they were set on, which KONZILO_TEST_SERVERS=hetzner makes (compose/budgets.json), and here KONZILO_TEST_SERVERS is other');
  assert.match(serverBudgets(budgets, {}).unmeasured, /, and here KONZILO_TEST_SERVERS is not set$/);
});

test('reports each measure beside its limit, one not measured among them', () => {
  assert.deepEqual(budgetReport({ startSeconds: 31.54, saveToPublicPageSeconds: 48.24, firstByteMilliseconds: 6.04 }, { ...LIMITS, firstByteMilliseconds: 8 }), [
    'the start: 31.5 s, within its limit of 60 s',
    'the idle memory: not measured, its limit 1,500 MiB',
    'the save to the public page: 48.2 s, over its limit of 20 s',
    'the first byte of a page: 6 ms, within its limit of 8.0 ms',
  ]);
});

// ADR 0005's *Budgets*: each budget is the highest of the runs that set it, and its margin more,
// rounded up to two significant figures; an image's its size and a twentieth more, rounded up to
// a whole megabyte.
test('sets each budget from its runs by the margin rule, as ADR 0005 says it', () => {
  assert.equal(budgetFrom('startSeconds', [12.4, 14.8, 14.4]), 23, '14.8 s and half again is 22.2 s');
  assert.equal(budgetFrom('idleMemoryMebibytes', [670, 680, 686]), 860, '686 MiB and a quarter again is 857.5 MiB');
  assert.equal(budgetFrom('saveToPublicPageSeconds', [76.7, 79.9, 72.6]), 120, '79.9 s and half again is 119.85 s');
  assert.equal(budgetFrom('firstByteMilliseconds', [5.3, 5.2, 5.1]), 8, '5.3 ms and half again is 7.95 ms');
  assert.equal(budgetFrom('firstByteMilliseconds', [5.6]), 8.4);
  assert.equal(budgetFrom('saveToPublicPageSeconds', [66.4]), 100, '99.6 s rounds up to 100 s');
  assert.throws(() => budgetFrom('startSeconds', []), /no run sets the budget of the start/);
  assert.deepEqual([imageBudgetFrom(55_200_000), imageBudgetFrom(154_349_999), imageBudgetFrom(80_100_000)], [58, 163, 85]);
});

// ADR 0005 says the budgets compose/budgets.json holds, with the day they were set, so that the
// record and what the checks read are one.
test('are said in ADR 0005 as compose/budgets.json holds them, with the day they were set', () => {
  const adr = readFileSync(new URL('../docs/adr/0005-build-every-container-for-security-and-performance-and-guard-both-with-budgets.md', import.meta.url), 'utf8');
  const budgets = readBudgets();
  const pattern = (text) => text.replaceAll('.', '\\.');
  assert.ok(adr.includes(`**The images' size budgets, set on ${budgets.setOn}**`), 'the images\' table, titled with the day');
  assert.ok(adr.includes(`**The budgets of a site on a server, set on ${budgets.setOn}**`), 'the server\'s table, titled with the day');
  for (const [name, megabytes] of Object.entries(budgets.images.megabytes)) assert.match(adr, new RegExp(`^\\| \`${name}\` \\| ${pattern(limitSaid(megabytes, 'MB'))} \\|$`, 'm'), name);
  const { demo, ...counts } = budgets.server.content;
  const [[count, atCount]] = Object.entries(counts);
  assert.match(adr, new RegExp(`^\\| Budget \\| With the demo content \\| With ${pattern(Number(count).toLocaleString('en-GB'))} articles more \\|$`, 'm'));
  for (const { key, name, unit } of MEASURES) {
    const label = name.replace(/^the /, '');
    assert.match(adr, new RegExp(`^\\| ${label[0].toUpperCase()}${label.slice(1)} \\| ${pattern(limitSaid(demo[key], unit))} \\| ${pattern(limitSaid(atCount[key], unit))} \\|$`, 'm'), name);
  }
  assert.ok(adr.includes(`\`${budgets.server.type}\``), 'the server type');
});
