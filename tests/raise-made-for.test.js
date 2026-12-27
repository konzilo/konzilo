// What a raise does as a site's developer (raise/lib/made-for.js): all that Konzilo's command tells them
// to change of the site's own files for the release, and nothing else.

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';

import { ownFiles } from '../raise/lib/filled.js';
import { makeFor } from '../raise/lib/made-for.js';
import { formerStyles } from '../src/former-styles.js';
import { siteRefusal } from '../src/site-packages.js';

let site;
beforeEach(() => {
  site = mkdtempSync(join(tmpdir(), `konzilo-made-for-${process.pid}-`));
});
afterEach(() => rmSync(site, { recursive: true, force: true }));

const read = (file) => readFileSync(join(site, file), 'utf8');
const holds = (files) => {
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(dirname(join(site, file)), { recursive: true });
    writeFileSync(join(site, file), text);
  }
};
const SITE = {
  'package.json': '{ "name": "garden", "engines": { "konzilo": "0.44" } }\n',
  'site-description.json': '{ "types": { "page": { "collection": "pages", "elements": ["paragraph"] } } }\n',
};
// The site as the release before makes it, whose package has the name `name`, with what a raise adds.
const siteBy = (name, files = {}) => {
  holds({ ...SITE, 'astro.config.mjs': `import konzilo from '${name}/astro';\nexport default { integrations: [konzilo({ searchPage: './s.astro' })] };\n`, ...files });
  for (const [file, change] of Object.entries(ownFiles(name))) holds({ [file]: change(SITE[file] ?? (file === 'astro.config.mjs' ? read(file) : null)) });
};

test('writes the major, each import, the name of the site\'s own component with a step for its posts, and each class anew, as the site is told', async () => {
  siteBy('@kntnt/konzilo', { 'src/styles/site.css': '.konzilo-form { color: var(--kn-text); }\n[data-konzilo-form] { margin: 0; }\n' });
  assert.match(siteRefusal(site), /@konzilo\/core/);
  assert.ok(formerStyles(site).length > 0);
  const { written, step } = await makeFor(site, '0.45');
  assert.equal(siteRefusal(site), null);
  assert.deepEqual(formerStyles(site), []);
  assert.equal(JSON.parse(read('package.json')).engines.konzilo, '0.45');
  assert.equal(read('src/styles/site.css'), '.kz-form { color: var(--kz-text); }\n[data-konzilo-form] { margin: 0; }\n');
  const { components, types } = JSON.parse(read('site-description.json'));
  assert.deepEqual([Object.keys(components), types.page.elements], [['site-booking'], ['paragraph', 'site-booking']]);
  assert.match(read('astro.config.mjs'), /'site-booking': '\.\/src\/components\/Booking\.astro'/);
  assert.deepEqual(step.posts.page({ data: {}, body: '::booking[Come]\n' }), { data: {}, body: '::site-booking[Come]\n' });
  assert.deepEqual(Object.keys(written).sort(), ['astro.config.mjs', 'migrations/0001-name-the-sites-components.js', 'site-description.json', 'src/components/Booking.astro', 'src/pages/results.astro', 'src/styles/site.css']);
  for (const [file, sha256] of Object.entries(written)) assert.equal(sha256, createHash('sha256').update(read(file)).digest('hex'), file);
});

test('writes the major alone where the release tells of nothing else', async () => {
  siteBy('@konzilo/core');
  assert.equal(siteRefusal(site), null);
  assert.deepEqual(formerStyles(site), []);
  assert.deepEqual(await makeFor(site, '1'), { written: {}, step: null });
  assert.equal(JSON.parse(read('package.json')).engines.konzilo, '1');
});

test('writes the major alone on a site that runs the built-in templates, which has no site description of its own', async () => {
  holds({ 'package.json': SITE['package.json'] });
  assert.deepEqual(await makeFor(site, '0.45'), { written: {}, step: null });
  assert.equal(JSON.parse(read('package.json')).engines.konzilo, '0.45');
});
