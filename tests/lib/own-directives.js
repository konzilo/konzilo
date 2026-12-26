// Components a site made from the site template draws itself, named in its astro.config.mjs as the site's developer
// names them, under konzilo({ directives }).

import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * @param {string} folder The site's folder, whose astro.config.mjs is the site template's.
 * @param {Record<string, string>} directives Each component's file in the site, by its directive's name.
 */
export function drawItself(folder, directives) {
  const file = join(folder, 'astro.config.mjs');
  const template = readFileSync(file, 'utf8');
  const options = 'integrations: [konzilo({';
  assert.ok(template.includes(options), 'the site template gives Konzilo its options as this reads them');
  writeFileSync(file, template.replace(options, `${options}\n    directives: ${JSON.stringify(directives)},`));
}
