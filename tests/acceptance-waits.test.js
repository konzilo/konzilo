// The acceptance suite's fixed waits (ADR 0105): a test waits for a state, and a pause of a set
// length stands only where it says why. A browser's `waitForTimeout()` is allowed as the step of a
// loop whose header holds the state it waits for, or with a comment on its own line or on the
// line just above, which gives its reason; any other is named here by its file and line.

import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { until } from '../acceptance/lib/waits.js';

const core = fileURLToPath(new URL('../', import.meta.url));

// The lines of `text` that hold a fixed wait with neither a condition nor a reason, counted from 1.
function unexplainedWaits(text) {
  const lines = text.split('\n');
  const found = [];
  lines.forEach((line, index) => {
    const at = line.indexOf('waitForTimeout(');
    if (at === -1) return;
    const before = line.slice(0, at);
    if (/\b(for|while)\s*\(/.test(before)) return;
    if (/\/\/ /.test(line.slice(at))) return;
    if (index > 0 && lines[index - 1].trim().startsWith('//')) return;
    found.push(index + 1);
  });
  return found;
}

const sources = (folder) => readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
  const path = join(folder, entry.name);
  if (entry.isDirectory()) return entry.name === 'node_modules' ? [] : sources(path);
  return /\.m?js$/.test(entry.name) ? [path] : [];
});

test('takes a pause that is the step of a loop on a state as waiting for that state', () => {
  assert.deepEqual(unexplainedWaits('for (let waited = 0; waited < 5000 && !(await ready()); waited += 50) await page.waitForTimeout(50);'), []);
  assert.deepEqual(unexplainedWaits('while (!(await ready())) await page.waitForTimeout(100);'), []);
});

test('takes a comment just above a pause, or beside it, as its reason', () => {
  assert.deepEqual(unexplainedWaits('// The keys come at the pace a person types them.\nawait page.waitForTimeout(gap);'), []);
  assert.deepEqual(unexplainedWaits('await page.waitForTimeout(gap); // the pace a person types at'), []);
});

test('names each pause with neither a state nor a reason, by its line', () => {
  const text = [
    '// A comment two lines above says nothing of the pause.',
    'await page.click();',
    'await page.waitForTimeout(100);',
    '',
    'await page.waitForTimeout(300);',
    "const at = 'for (';",
  ].join('\n');
  assert.deepEqual(unexplainedWaits(text), [3, 5]);
});

test('goes on with what a state gives once it is so, asking again meanwhile', async () => {
  let asked = 0;
  assert.equal(await until('the third look', () => {
    asked += 1;
    return asked === 3 && 'found';
  }, { within: 1000, every: 1 }), 'found');
  assert.equal(asked, 3);
});

test('fails saying what it waited for where the state never comes', async () => {
  await assert.rejects(until('a state that never comes', () => false, { within: 20, every: 5 }), /waited 20 ms in vain for a state that never comes/);
});

test('every fixed wait in the acceptance suite waits for a state or says why it cannot', () => {
  const unexplained = sources(join(core, 'acceptance')).flatMap((path) => unexplainedWaits(readFileSync(path, 'utf8')).map((line) => `${relative(core, path)}:${line}`));
  assert.deepEqual(unexplained, []);
});
