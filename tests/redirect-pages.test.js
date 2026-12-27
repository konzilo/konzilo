// The files a build writes for the rules, at an address longer than a file or a folder can be named: the rule answers all the
// same, on the web server, and the build goes on.

import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';

import { belowBase, buildRedirects } from '../src/astro/redirects.js';

test('a rule at an address no file can have has its line for the web server and no page of its own', () => {
  const root = mkdtempSync(join(tmpdir(), `konzilo-redirect-pages-${process.pid}-`));
  try {
    const dir = join(root, 'dist');
    mkdirSync(join(root, 'content', 'stories'), { recursive: true });
    mkdirSync(join(dir, 'a-story'), { recursive: true });
    writeFileSync(join(dir, 'a-story', 'index.html'), '<title>A story</title>');
    writeFileSync(join(root, 'site-description.json'), JSON.stringify({
      language: 'en_GB',
      images: { smallestWidth: 400, displayWidth: 1280 },
      types: { story: { label: 'Story', plural: 'Stories', collection: 'stories', address: '/{slug}/', elements: ['paragraph'] } },
    }));
    // 86 of the three-byte letter 東 are 258 bytes, and 774 characters in an address.
    const long = { letters: 'a'.repeat(256), bytes: encodeURIComponent('東'.repeat(86)), whole: Array.from({ length: 30 }, () => 'b'.repeat(200)).join('/'), fits: encodeURIComponent('東'.repeat(85)) };
    writeFileSync(join(root, 'content', 'stories', 'a-story.md'), `---\ntitle: A story\notherAddresses:\n  - address: /shown/${long.letters}/\n    answer: show\n---\n\nA text.\n`);
    writeFileSync(join(root, 'content', 'redirects.json'), JSON.stringify({ rules: Object.values(long).map((step) => ({ from: `/old/${step}/`, to: '/a-story/', status: 301 })) }));
    const { list, warnings } = buildRedirects(root, { dir: pathToFileURL(`${dir}/`), pages: [], based: belowBase('/') });
    for (const step of Object.values(long)) assert.ok(list.includes(`/old/${step}/ /a-story/ 301\n`), step.slice(0, 20));
    assert.deepEqual(readdirSync(join(dir, 'old')), ['東'.repeat(85)]);
    assert.ok(readFileSync(join(dir, 'old', '東'.repeat(85), 'index.html'), 'utf8').includes('/a-story/'));
    assert.ok(!existsSync(join(dir, 'shown')));
    assert.deepEqual(warnings.map((warning) => warning.replace(/a{256}/, '…')), ['the post shown at /shown/…/ does not answer, since no page of the release can be at that address']);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
