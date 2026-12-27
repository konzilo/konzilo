// What a site's design can count on (docs/site-design.md): every class the core's markup writes
// is written down there, and nothing there is gone from the markup.

import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const core = fileURLToPath(new URL('../', import.meta.url));
const SOURCE = /\.(astro|js)$/;
const textsIn = (folders) => folders.flatMap((folder) => readdirSync(join(core, folder), { withFileTypes: true }).filter((entry) => entry.isFile() && SOURCE.test(entry.name)).map(({ name }) => ({ name, text: readFileSync(join(core, folder, name), 'utf8') })));
const sources = textsIn(['src/astro', 'src/consent']).map(({ text }) => text);
// Konzilo's components, which write a class as any text of theirs. What stands in for scroll-driven animations in a
// browser without them names the animations' keyframes, which are no classes.
const drawing = textsIn(['src/design/render', 'src/design/directives', 'src/design/frame', 'src/astro/components', 'src/astro/page-parts', 'src/astro/presentations'])
  .filter(({ name }) => !name.endsWith('-polyfill.js')).map(({ text }) => text);
const namesIn = (source) => new Set([...source.matchAll(/(?<![\w-])kz-[a-z0-9]+(?:-[a-z0-9]+)*/g)].map(([name]) => name));

// A class as the markup has it, with a name filled in at the time as `<>`.
const classesIn = (source) => {
  const found = new Set();
  const lists = [
    ...source.matchAll(/class="([^"]*)"/g),
    ...source.matchAll(/class=\{`([^`]*)`\}/g),
    ...source.matchAll(/className = (?:'([^']*)'|`([^`]*)`)/g),
    ...source.matchAll(/\bclass: (?:'([^']*)'|`([^`]*)`)/g),
    ...source.matchAll(/className: \['([^']*)'\]/g),
    ...source.matchAll(/'className', \['([^']*)'\]/g),
  ];
  for (const [, plain, filled] of lists) {
    for (const name of (plain ?? filled).replace(/\$\{[^}]*\}/g, '<>').split(/\s+/)) {
      if (name.startsWith('kz-')) found.add(name);
    }
  }
  return found;
};

test('every class the core\'s markup writes is in the document, and nothing else is', () => {
  const inMarkup = new Set([...sources.flatMap((source) => [...classesIn(source)]), ...drawing.flatMap((source) => [...namesIn(source)])]);
  const document = readFileSync(join(core, 'docs/site-design.md'), 'utf8');
  const written = new Set([...document.matchAll(/`\.(kz-[a-z0-9-]*(?:<[a-z]+>)?)`/g)].map(([, name]) => name.replace(/<[a-z]+>/, '<>')));
  assert.deepEqual([...inMarkup].filter((name) => !written.has(name)).sort(), [], 'in the markup and not in the document');
  assert.deepEqual([...written].filter((name) => !inMarkup.has(name)).sort(), [], 'in the document and not in the markup');
});
