// The content the server test measures ADR 0005's budgets against (server/lib/content.js): the
// demo content as source files, as a local copy's seed starts with it, and, at a release, articles
// of the test's own beside it, each with a photograph of its own made by code, as the editor's
// browser makes an upload of one, its alternative text saying what it shows, written as the editor
// writes them, which the intake takes as it takes an editor's saves.

import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import sharp from 'sharp';

import { budgetContent } from '../server/lib/content.js';
import { intake } from '../src/intake/index.js';
import { readSiteDescriptionWithoutTakenComponents } from '../src/site-description.js';
import { namedImages, NOW } from './lib/intake.js';

const site = fileURLToPath(new URL('../site-template/files', import.meta.url));
const folders = [];
const folder = () => {
  const made = mkdtempSync(join(tmpdir(), 'konzilo-budget-content-'));
  folders.push(made);
  return made;
};
after(() => {
  for (const made of folders) rmSync(made, { recursive: true, force: true });
});

// Every source file under `into`, as the intake takes them.
const filesIn = (into, below = '') => readdirSync(join(into, below), { withFileTypes: true }).flatMap((entry) => {
  const path = below ? `${below}/${entry.name}` : entry.name;
  return entry.isDirectory() ? filesIn(into, path) : [{ path, contents: path.startsWith('media/') ? readFileSync(join(into, path)) : readFileSync(join(into, path), 'utf8') }];
});

test('writes the demo content alone as source files, and with articles of its own, each with a photograph of its own that the intake takes', async () => {
  const demo = folder();
  const alone = await budgetContent({ site, articles: 0, into: demo });
  const withArticles = folder();
  const made = await budgetContent({ site, articles: 3, into: withArticles });
  assert.equal(made.articles.length, alone.articles.length + 3);
  const own = made.articles.filter(({ path }) => !alone.articles.some((one) => one.path === path));
  assert.equal(own.length, 3);
  // Each made of words and an image of its own, its address by its slug.
  for (const { path, title, address } of own) {
    const text = readFileSync(join(withArticles, path), 'utf8');
    assert.ok(text.includes(`title: "${title}"`), text);
    assert.match(address, /^\/[a-z-]+\/$/);
    const { src, alt } = JSON.parse(/^image: (.+)$/m.exec(text)[1]);
    assert.match(src, /^\/media\/[a-z-]+-[0-9a-f]{10}\.webp$/);
    assert.match(alt, /^(Green|Brown autumn|Dry) hills and a meadow under (a blue sky with clouds|an evening sky with clouds|an overcast sky)$/, 'what the photograph shows');
  }
  const images = readdirSync(join(withArticles, 'media')).filter((name) => !readdirSync(join(demo, 'media')).includes(name));
  assert.equal(images.length, 3);
  // A photograph's size and weight, as the editor's browser makes of one: lossy WebP, as libwebp
  // writes it at the site settings' quality, its detail at every scale, so that it compresses as a
  // photograph does.
  for (const name of images) {
    const file = readFileSync(join(withArticles, 'media', name));
    const { format, width, height } = await sharp(file).metadata();
    assert.deepEqual([format, width, height], ['webp', 1600, 1067], name);
    assert.equal(file.subarray(12, 16).toString('latin1'), 'VP8 ', `${name} is lossy`);
    assert.ok(file.length > 150_000 && file.length < 300_000, `${name} is ${file.length} bytes`);
  }
  assert.equal(readdirSync(join(withArticles, 'image-library')).length, readdirSync(join(demo, 'image-library')).length + 3);

  // The intake takes every post, each of the test's own live at its address.
  const description = readSiteDescriptionWithoutTakenComponents(join(site, 'site-description.json'));
  const result = intake({ files: filesIn(withArticles), site: description, now: NOW, images: namedImages({ width: 1600, height: 1067 }) });
  assert.deepEqual(result.refusals, []);
  for (const { address } of own) assert.ok(result.posts.some((post) => post.address === address && post.state === 'live'), address);

  // And the same files at a second run, each image named by its digest.
  const again = folder();
  await budgetContent({ site, articles: 3, into: again });
  assert.deepEqual(filesIn(again).map(({ path }) => path).sort(), filesIn(withArticles).map(({ path }) => path).sort());
});
