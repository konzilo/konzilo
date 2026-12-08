// The core's helper for a site's own tests of its migration steps (ADR 0091): it runs the site's
// steps over its demo content as the source holds it, or over files a test gives, and the intake
// over what they give, so that a step is proved before it goes out.

import assert from 'node:assert/strict';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { runSteps } from '../src/migrations/testing.js';

const template = fileURLToPath(new URL('../site-template/files/', import.meta.url));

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
});
