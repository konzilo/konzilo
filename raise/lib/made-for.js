// What a developer does to a site's own files as they take a release of another major (ADR 0011), all
// of it as Konzilo's command tells them to: names the major in its package.json, writes each import of
// the core's package anew where the site's code has it by the package's former name
// (src/former-name.js), begins the name of the site's own component with `site-`, with the guide's
// migration step for the posts that hold it (src/former-components.js), and writes each class and
// custom property of Konzilo's by the name it has now (src/former-styles.js).

import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { holdsOwnTemplates } from '../../src/built-in-templates.js';
import { formerImports } from '../../src/former-name.js';
import { formerStyleNames } from '../../src/former-styles.js';
import { guideStep } from '../../tests/lib/guide-step.js';

const STEP = '0001-name-the-sites-components';
// The component the guide's step names, which a raise's site has (raise/lib/filled.js).
const [FORMER, NOW] = ['booking', 'site-booking'];

// Names `major` in the package.json of the site in `folder`.
export function nameMajor(folder, major) {
  const file = join(folder, 'package.json');
  const manifest = JSON.parse(readFileSync(file, 'utf8'));
  writeFileSync(file, `${JSON.stringify({ ...manifest, engines: { ...manifest.engines, konzilo: major } }, null, 2)}\n`);
}

// Makes the site in `folder` for the major `major`: { written, step }, `written` each file written but
// its package.json, { path: its SHA-256 }, and `step` the migration step among them, as the module a
// build runs, or null where the site needs none.
export async function makeFor(folder, major) {
  const written = {};
  const read = (file) => readFileSync(join(folder, file), 'utf8');
  const write = (file, text) => {
    mkdirSync(dirname(join(folder, file)), { recursive: true });
    writeFileSync(join(folder, file), text);
    written[file] = createHash('sha256').update(text).digest('hex');
  };
  nameMajor(folder, major);
  for (const { file, line, former, now } of formerImports(folder)) write(file, read(file).split('\n').map((text, at) => (at === line - 1 ? text.replace(former, now) : text)).join('\n'));
  // A name with nothing in its place goes on being the site's own.
  for (const { file, former, now } of formerStyleNames(folder)) if (now !== null) write(file, read(file).replace(new RegExp(`(?<![\\w-])${former}(?![\\w-])`, 'g'), now));

  // On the built-in templates the site has no description of its own, nor a component.
  if (!holdsOwnTemplates(folder)) return { written, step: null };
  const { components, types, ...rest } = JSON.parse(read('site-description.json'));
  if (!components || !Object.hasOwn(components, FORMER)) return { written, step: null };
  const { [FORMER]: component, ...others } = components;
  const named = Object.fromEntries(Object.entries(types).map(([type, one]) => [type, one.elements ? { ...one, elements: one.elements.map((element) => (element === FORMER ? NOW : element)) } : one]));
  write('site-description.json', `${JSON.stringify({ ...rest, types: named, components: { ...others, [NOW]: component } }, null, 2)}\n`);
  write('astro.config.mjs', read('astro.config.mjs').replace(`${FORMER}: './src`, `'${NOW}': './src`));
  const text = guideStep(STEP);
  write(`migrations/${STEP}.js`, text);
  return { written, step: await import(`data:text/javascript,${encodeURIComponent(text)}`) };
}
