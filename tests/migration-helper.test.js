// The core's helper for a site's own tests of its migration steps (ADR 0091): it runs the site's
// steps over its demo content as the source holds it, or over files a test gives, and the intake
// over what they give, so that a step is proved before it goes out. A site imports it by the
// package's name, as this test does, through the package's own `exports`.

import assert from 'node:assert/strict';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { runSteps } from '@konzilo/core/migrations';

const template = fileURLToPath(new URL('../site-template/files/', import.meta.url));
// The example steps of site-template/README.md, *A site's migration steps*, *Components in a site's own
// templates* and what it says of a site from before Konzilo drew every site, as the guide gives them.
const guide = readFileSync(fileURLToPath(new URL('../site-template/README.md', import.meta.url)), 'utf8');
const stepOf = (name) => new RegExp(`\`\`\`js\\n {3}// migrations/${name}\\.js\\n([\\s\\S]*?) {3}\`\`\``).exec(guide)[1].replace(/^ {3}/gm, '');
const exampleStep = stepOf('0001-rename-summary');
const namingStep = stepOf('0001-name-the-sites-components');
const listsStep = stepOf('0001-name-the-lists');

describe('the helper a site\'s tests run its migration steps with', () => {
  let folder;
  let count = 0;
  before(() => {
    folder = mkdtempSync(join(tmpdir(), 'konzilo-steps-helper-'));
  });
  after(() => rmSync(folder, { recursive: true, force: true }));

  // A site made from the template, with the core's demo content and these steps.
  const siteWith = (steps) => {
    const site = join(folder, `site-${(count += 1)}`);
    mkdirSync(join(site, 'migrations'), { recursive: true });
    copyFileSync(join(template, 'site-description.json'), join(site, 'site-description.json'));
    for (const [name, text] of Object.entries(steps)) writeFileSync(join(site, 'migrations', name), text);
    return site;
  };

  test('runs the steps over the demo content, and the intake takes what they give', async () => {
    const site = siteWith({ '0001-shout.js': 'export const posts = { article: ({ data, body }) => ({ data: { ...data, title: data.title.toUpperCase() }, body }) };' });
    const { changed, files, refusals } = await runSteps({ site });
    assert.ok(changed.length > 0);
    assert.ok(changed.every(({ path, by }) => path.startsWith('articles/') && by.join() === '0001-shout'));
    const one = files.find(({ path }) => path === changed[0].path);
    assert.match(one.text, /^title: "?[^a-z\n]+"?$/m);
    assert.deepEqual(refusals, []);
  });

  test('runs them over files a test gives, from the step it names, and gives the intake\'s refusals', async () => {
    const site = siteWith({ '0001-bad.js': 'export const posts = { article: (post) => ({ ...post, data: { ...post.data, status: \'gone\' } }) };' });
    const given = [{ path: 'articles/aaaaaaaaaaaa.md', text: '---\ntitle: "Lamps"\nslug: lamps\nstatus: published\ndate: 2026-11-01T08:00:00Z\n---\n\nText.\n' }];
    const { changed, refusals } = await runSteps({ site, files: given });
    assert.deepEqual(changed.map(({ path }) => path), ['articles/aaaaaaaaaaaa.md']);
    assert.deepEqual([...new Set(refusals.map(({ file }) => file))], ['articles/aaaaaaaaaaaa.md']);
    assert.deepEqual((await runSteps({ site, files: given, from: 1 })).changed, []);
  });

  test('names the step that fails, the file and why', async () => {
    const site = siteWith({ '0001-throws.js': 'export const settings = () => { throw new Error(\'not yet\'); };' });
    const { failed } = await runSteps({ site });
    assert.deepEqual(failed, { step: '0001-throws', file: 'settings.json', message: 'not yet' });
  });

  test('the guide\'s example step brings a file in the old shape, the new or both forward, and the intake takes each', async () => {
    const site = siteWith({ '0001-rename-summary.js': exampleStep });
    const article = (slug, fields) => `---\ntitle: "Lamps"\nheadline: "Lamps"\nslug: ${slug}\nstatus: published\ndate: 2026-11-01T08:00:00Z\n${fields}---\n\nText.\n`;
    const given = [
      { path: 'articles/aaaaaaaaaaaa.md', text: article('lamps', 'summary: Lit at dusk.\n') },
      { path: 'articles/bbbbbbbbbbbb.md', text: article('lanterns', 'standfirst: Typed after the change.\nsummary: Lit at dusk.\n') },
      { path: 'articles/cccccccccccc.md', text: article('torches', 'standfirst: Already new.\n') },
    ];
    const { failed, files, refusals } = await runSteps({ site, files: given });
    assert.equal(failed, undefined);
    const text = (path) => files.find((one) => one.path === path).text;
    assert.match(text('articles/aaaaaaaaaaaa.md'), /^standfirst: Lit at dusk\.$/m);
    assert.match(text('articles/bbbbbbbbbbbb.md'), /^standfirst: Typed after the change\.$/m);
    for (const path of ['articles/aaaaaaaaaaaa.md', 'articles/bbbbbbbbbbbb.md']) assert.doesNotMatch(text(path), /summary/);
    assert.equal(text('articles/cccccccccccc.md'), given[2].text);
    assert.deepEqual(refusals, []);
  });

  test('the guide\'s step that names a site\'s own components gives them their new names in the bodies alone, once, and leaves Konzilo\'s and the text as they are', async () => {
    const site = siteWith({ '0001-name-the-sites-components.js': namingStep });
    const file = join(site, 'site-description.json');
    const description = JSON.parse(readFileSync(file, 'utf8'));
    description.components = {
      'site-booking': { label: 'Booking', form: 'leaf', body: 'none', attributes: { quay: { type: 'string', label: 'Quay' } } },
      'site-price': { label: 'Price', form: 'container', body: 'blocks' },
    };
    description.types.page.elements = ['paragraph', 'section', 'site-booking', 'site-price'];
    writeFileSync(file, JSON.stringify(description));
    const page = (slug, body) => ({ path: `pages/${slug}.md`, text: `---\ntitle: "::booking"\nslug: ${slug}\nstatus: published\ndate: 2026-11-01T08:00:00Z\n---\n\n${body}\n` });
    const given = page('aaaaaaaaaaaa', '::booking{quay="Quay"}\n\n::::section\n\n:::price\n\nA price, and a booking by the quay.\n\n:::\n\n::::\n\n::booking');
    const named = page('aaaaaaaaaaaa', '::site-booking{quay="Quay"}\n\n::::section\n\n:::site-price\n\nA price, and a booking by the quay.\n\n:::\n\n::::\n\n::site-booking');
    const { failed, files, refusals } = await runSteps({ site, files: [given] });
    assert.equal(failed, undefined);
    assert.equal(files[0].text, named.text);
    assert.deepEqual(refusals, []);
    assert.deepEqual((await runSteps({ site, files: [named] })).changed, []);
  });

  test('the guide\'s step that names the lists of a site from before gives them Konzilo\'s presentations, once, and leaves every other setting and the text as they are', async () => {
    const site = siteWith({ '0001-name-the-lists.js': listsStep });
    const page = (body) => ({ path: 'pages/aaaaaaaaaaaa.md', text: `---\ntitle: "A presentation=\\"list\\""\nslug: lists\nstatus: published\ndate: 2026-11-01T08:00:00Z\n---\n\n${body}\n` });
    const given = page('::post-list{type="article" where="date>2026-01-01" presentation="list" date="true" empty="No date yet"}\n\nWords of a presentation="list".\n\n::post-list{type="article" number="3" presentation="cards" columns="3"}');
    const named = page('::post-list{type="article" where="date>2026-01-01" presentation="rows" empty="No date yet"}\n\nWords of a presentation="list".\n\n::post-list{type="article" number="3" presentation="cards"}');
    const { failed, files, refusals } = await runSteps({ site, files: [given] });
    assert.equal(failed, undefined);
    assert.equal(files[0].text, named.text);
    assert.deepEqual(refusals, []);
    assert.deepEqual((await runSteps({ site, files: [named] })).changed, []);
  });
});
