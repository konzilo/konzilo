// What a site is told whose site description takes its components from a package, or declares one of
// its own by a name without `site-` (src/former-components.js, ADR 0100): each key and component by its
// line, what to write there, and a last line that says by itself what to change, which is all an
// update that tries the release tells a server's owner; and that a site whose components are named so
// is told nothing.

import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';

import { siteRefusal } from '../src/site-packages.js';
import { worseSaid } from '../src/trial/verdict.js';

let site;
beforeEach(() => {
  site = mkdtempSync(join(tmpdir(), `konzilo-former-components-${process.pid}-`));
  writeFileSync(join(site, 'package.json'), '{ "engines": { "konzilo": "0.45" } }');
});
afterEach(() => rmSync(site, { recursive: true, force: true }));

const describes = (description) => writeFileSync(join(site, 'site-description.json'), typeof description === 'string' ? description : JSON.stringify(description, null, 2));
const lines = () => siteRefusal(site)?.split('\n') ?? [];

test('a site that takes its components from a package is told, by line, to leave out the file and the package\'s check', () => {
  describes({ language: 'en_GB', componentsFrom: '@example/design/components.json', componentLabels: { section: { label: 'Band' } }, componentChecks: '@example/design/checks' });
  assert.deepEqual(lines(), [
    'site-description.json:3: componentsFrom: Konzilo has the components itself, hero, section and the rest, on every site: leave componentsFrom out, and declare a component of the site\'s own under components, by a name that begins with site-',
    'site-description.json:9: componentChecks: @example/design/checks is a package\'s module, and Konzilo checks its own components itself: name a module of the site\'s own files, such as component-checks.js, which checks the site\'s own, or leave componentChecks out',
    'In site-description.json, leave out componentsFrom and componentChecks, and their drawings in konzilo({ directives, presentations }), since Konzilo has the components.',
  ]);
});

test('a site is told, by line, of each component of its own whose name does not begin with site-, and of one Konzilo has', () => {
  describes({ components: { section: { label: 'Section', form: 'container', body: 'blocks' }, 'site-price': { label: 'Price', form: 'leaf', body: 'text' }, booking: { label: 'Booking', form: 'leaf', body: 'none' } }, componentChecks: 'checks.js' });
  assert.deepEqual(lines(), [
    'site-description.json:3: components.section: section is Konzilo\'s own, which every site has: leave it out, or name a component of the site\'s own site-section',
    'site-description.json:13: components.booking: the name of a component of the site\'s own begins with site-, which no name of Konzilo\'s does: name it site-booking, here, in elements, in konzilo({ directives }) and, by a migration step, in the posts that hold it',
    'In site-description.json, begin the names of the site\'s own components with site-, in konzilo({ directives }) too and, by a migration step, in its posts.',
  ]);
});

// An update that tries the release has room for one line of 300 characters, the last (src/trial/verdict.js).
test('the last line tells an owner by itself what to change, whole, whatever is found', () => {
  const both = { componentsFrom: '@example/design/components.json', componentChecks: '@example/design/checks', components: { booking: { label: 'Booking', form: 'leaf', body: 'none' } } };
  const said = () => worseSaid({ reason: { name: null, reason: 'the site\'s code could not be prepared' }, detail: siteRefusal(site) });
  describes(both);
  assert.equal(said(), `the site's code could not be prepared: ${lines().at(-1)}`);
  assert.match(said(), /leave out componentsFrom and componentChecks.*begin the names of the site's own components with site-/);
  writeFileSync(join(site, 'astro.config.mjs'), "import konzilo from '@kntnt/konzilo/astro';\n");
  assert.equal(said(), 'the site\'s code could not be prepared: In the site\'s own files, import @konzilo/core in place of @kntnt/konzilo and begin Konzilo\'s classes and custom properties with kz-; in site-description.json, leave out what takes components from a package and begin the site\'s own ones with site-. On a developer\'s computer, konzilo up says where.');
  assert.deepEqual(lines().map((line) => line.split(':')[0]), ['astro.config.mjs', 'site-description.json', 'site-description.json', 'site-description.json', lines().at(-1).split(':')[0]]);
});

test('a site whose own components are named so, or that declares none, is told nothing, and neither is one with no description to read', () => {
  assert.equal(siteRefusal(site), null);
  describes('{ "components": ');
  assert.equal(siteRefusal(site), null, 'what is no JSON is refused where the description is read');
  describes([]);
  assert.equal(siteRefusal(site), null);
  describes({ components: { 'site-booking': { label: 'Booking', form: 'leaf', body: 'none' } }, componentLabels: { hero: { label: 'Banner' } }, componentChecks: 'component-checks.js' });
  assert.equal(siteRefusal(site), null);
});
