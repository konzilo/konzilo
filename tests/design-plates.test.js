// Which plate a part of the design stands on, by the ground around it: what the markup is written
// with (src/design/directives/surfaces.js) and what the stylesheet gives a part written without
// knowing its ground (src/design/css/surfaces.css) say the same. The browsers' own side of it is in
// tests/design/plate-ground.test.js.

import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import test from 'node:test';

import { surfaceOf } from '../src/design/directives/surfaces.js';
import { SURFACE_KINDS } from '../src/design/format.js';

const PARTS = ['link-card', 'action-card', 'behind-card', 'fact-box', 'choice-answer', 'choice-panel'];
const folder = new URL('../src/design/css/', import.meta.url);
const surfaces = await readFile(new URL('surfaces.css', folder), 'utf8');

// Each rule that gives a part another plate: the ground, the plate it is written with and what it
// takes, as the rule has it.
const rules = [...surfaces.matchAll(/^@container (style\(--kz-surface-kind: .*\)) \{\n:is\((.*)\)\[data-konzilo-surface="([\w-]+)"\] \{\n([^}]*)\n\}\n\}/gm)]
  .flatMap(([, grounds, parts, written, block]) => [...grounds.matchAll(/--kz-surface-kind: ([\w-]+)/g)].map(([, ground]) => ({ ground, parts, written, block })));

// What tells each part from the others in the selector of its rule.
const SELECTORS = {
  'link-card': '.kz-card:has(> .kz-card-heading .kz-card-link)',
  'action-card': '.kz-card:has(.kz-actions)',
  'fact-box': '.kz-fact-box',
  'choice-answer': '.kz-choice-answer',
  'choice-panel': '.kz-choice-panel',
};

const blockOf = (kind) => surfaces.match(new RegExp(`(?:^|\\n)\\[data-konzilo-surface="${kind}"\\] \\{\\n([^}]*)\\n\\}`))[1];

test('a part has the same plate on a ground that is not known as on the page, and a card with none has none', () => {
  for (const part of PARTS) {
    assert.equal(surfaceOf(part), surfaceOf(part, undefined), part);
    assert.equal(surfaceOf(part), surfaceOf(part, 'page'), part);
  }
  assert.equal(surfaceOf('card'), null);
});

test('a part on the raised grey takes the page\'s plate on every coloured band: the tint, the brand band and the accent band of every brand colour', () => {
  const coloured = SURFACE_KINDS.filter((kind) => /^(?:tint|brand|accent)(?:-|$)/.test(kind));
  assert.equal(coloured.length, 9);
  for (const kind of SURFACE_KINDS) assert.equal(surfaceOf('link-card', kind), kind === 'raised' || coloured.includes(kind) ? 'page' : 'raised', kind);
});

test('the stylesheet gives a part the other plate on exactly the grounds the markup would, with all that plate has', () => {
  const turns = PARTS.flatMap((part) => SURFACE_KINDS.filter((ground) => surfaceOf(part, ground) !== surfaceOf(part))
    .map((ground) => `${part} on ${ground}: ${surfaceOf(part)} to ${surfaceOf(part, ground)}`));
  const given = rules.flatMap(({ ground, parts, written, block }) => {
    const taken = block.match(/--kz-surface-kind: ([\w-]+);/)[1];
    assert.equal(block, blockOf(taken), `${written} on ${ground} takes all that ${taken} has`);
    return Object.entries(SELECTORS).filter(([, selector]) => parts.split(', ').includes(selector)).map(([part]) => `${part} on ${ground}: ${written} to ${taken}`);
  });
  assert.deepEqual(given.sort(), turns.sort());
});

test('every Surface names its kind, and nothing else reads it: a part that prints in its page\'s colours hands it back', async () => {
  for (const kind of SURFACE_KINDS) assert.match(blockOf(kind), new RegExp(`^ {2}--kz-surface-kind: ${kind};$`, 'm'), kind);
  for (const file of (await readdir(folder)).filter((name) => name.endsWith('.css') && name !== 'surfaces.css')) {
    const named = [...(await readFile(new URL(file, folder), 'utf8')).matchAll(/--kz-surface-kind[^;)]*[;)]/g)].map(([found]) => found);
    assert.deepEqual(named.filter((found) => found !== '--kz-surface-kind: inherit;'), [], file);
  }
});
