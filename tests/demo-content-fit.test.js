// The core's demo content in a site whose site description declares less than the built-in one, as a
// site's whose templates are its own (ADR 0025): what the description does not declare is left out,
// from the settings and the posts alike, and one line says so, so that what a local copy starts with
// is taken by its intake and by Astro's schemas.

import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { copyDemoContent, demoContentOf } from '../src/demo-content.js';
import { saidOfDemoContent } from '../src/demo-content-said.js';
import { demoSource } from '../src/demo-source.js';
import { intake } from '../src/intake/index.js';
import { siteDescription } from '../src/site-description.js';
import { namedImages } from './lib/intake.js';

const template = JSON.parse(readFileSync(fileURLToPath(new URL('../site-template/files/site-description.json', import.meta.url)), 'utf8'));
const NOW = new Date('2026-12-01T10:00:00Z');
const OF_KONZILO = ['hero', 'section', 'aside', 'callout', 'sidenote', 'list-directive', 'cards', 'accordion', 'tabs', 'toc', 'choice', 'eyebrow', 'small', 'breadcrumbs'];

// The built-in description before it named Konzilo's components, two of its menus' and four of its settings.
const { settings: { footerText }, menus: { main }, types, ...rest } = template;
const older = {
  ...rest,
  types: Object.fromEntries(Object.entries(types).map(([name, type]) => [name, { ...type, elements: type.elements.filter((element) => !OF_KONZILO.includes(element)) }])),
  menus: { main },
  settings: { footerText },
};
const LEFT = 'left out of Konzilo\'s demo content what the site\'s description does not declare: the settings slogan, headerActionLabel, headerActionPage and footerNote; the menu social; and the components accordion, aside, callout, cards, eyebrow, hero, list, section and sidenote, whose words stay in the posts';

describe('the core\'s demo content in a site that declares less than it holds', () => {
  let folder;
  let count = 0;
  before(() => {
    folder = mkdtempSync(join(tmpdir(), `konzilo-demo-fit-${process.pid}-`));
  });
  after(() => rmSync(folder, { recursive: true, force: true }));
  // A site with templates of its own, by its Astro configuration, and `declared`, its description.
  const siteOf = (declared) => {
    const site = join(folder, `site-${(count += 1)}`);
    mkdirSync(site);
    writeFileSync(join(site, 'astro.config.mjs'), 'export default {};\n');
    writeFileSync(join(site, 'site-description.json'), JSON.stringify(declared));
    return site;
  };
  const seeded = (declared) => {
    const said = [];
    const site = siteDescription(declared);
    const files = demoSource(site, demoContentOf(siteOf(declared)), { now: NOW, warn: (line) => said.push(line) });
    return { said, ...intake({ files: files.map(({ path, content }) => ({ path, contents: content })), site, now: NOW, images: namedImages() }) };
  };
  const copied = (declared) => {
    const site = siteOf(declared);
    const content = join(site, 'content');
    const said = saidOfDemoContent(site, content, copyDemoContent(site, content, { now: NOW }));
    return { said, read: (path) => (existsSync(join(content, path)) ? readFileSync(join(content, path), 'utf8') : null) };
  };

  test('is seeded whole and without a word on the built-in description', () => {
    const { said, refusals } = seeded(template);
    assert.deepEqual([said, refusals], [[], []]);
    assert.equal(copied(template).said.some((line) => line.startsWith('left out of Konzilo')), false);
  });

  test('is seeded without what the site does not declare, the words of its posts kept, and the intake refuses nothing', () => {
    const { said, refusals, files } = seeded(older);
    assert.deepEqual([said, refusals], [[LEFT], []]);
    const landing = files.find(({ path }) => path === 'canvases/spring-in-the-valley.md').contents;
    assert.doesNotMatch(landing, /^:{2,}(?!post-list)/m);
    assert.match(landing, /^The gardens open their gates, /m);
    assert.match(landing, /^### Does it cost anything\?$/m);
    assert.match(files.find(({ path }) => path === 'articles/every-element.md').contents, /^### Start Docker first$/m);
    assert.equal(files.some(({ path }) => path === 'menus/social.json'), false);
  });

  test('is copied without it too, for a copy without Compose, whose schemas refuse a setting nobody declares', () => {
    const { said, read } = copied(older);
    assert.equal(said.filter((line) => line === LEFT).length, 1, said.join('\n'));
    const settings = JSON.parse(read('settings.json'));
    for (const name of ['slogan', 'headerActionLabel', 'headerActionPage', 'footerNote']) assert.equal(Object.hasOwn(settings, name), false, name);
    assert.match(settings.footerText, /^The gardens, /);
    assert.equal(read('menus/social.json'), null);
    assert.doesNotMatch(read('canvases/spring-in-the-valley.md'), /^:{2,}(?!post-list)/m);
  });

  test('leaves out the posts of a type the site has not, what names it, and a list that lists it', () => {
    // Without the article, whose built-in taxonomies go with it.
    const declared = structuredClone(older);
    delete declared.types.article;
    delete declared.taxonomies;
    const { said, read } = copied(declared);
    assert.match(said.join('\n'), /^left out of Konzilo's demo content .*the articles/m);
    assert.equal(read('articles/every-element.md'), null);
    const { search } = JSON.parse(read('settings.json'));
    assert.equal(Object.hasOwn(search.types, 'article'), false);
    assert.doesNotMatch(read('canvases/spring-in-the-valley.md'), /::post-list/);
    assert.deepEqual(seeded(declared).refusals, []);
  });

  test('leaves a site\'s own demo content as it is', () => {
    const site = siteOf(older);
    mkdirSync(join(site, 'demo-content/articles'), { recursive: true });
    const text = '---\ntitle: "Own"\ndate: 2026-10-01T08:00:00Z\n---\n\n:::callout\n\nText.\n\n:::\n';
    writeFileSync(join(site, 'demo-content/articles/own.md'), text);
    writeFileSync(join(site, 'demo-content/settings.json'), '{ "slogan": "Own" }\n');
    copyDemoContent(site, join(site, 'content'), { now: NOW });
    assert.equal(readFileSync(join(site, 'content/articles/own.md'), 'utf8'), text);
    assert.equal(readFileSync(join(site, 'content/settings.json'), 'utf8'), '{ "slogan": "Own" }\n');
  });
});
