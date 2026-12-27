// konzilo-intake asks a video's service once for each save (ADR 0090): the build that takes up a
// post saved since the last asks, a build of the post unchanged, the check of the waiting posts
// and a share link's build ask nothing. Its services are a stand-in (lib/services-stand-in.js).

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { sourcePost } from './lib/intake.js';

const core = fileURLToPath(new URL('../', import.meta.url));
const command = join(core, 'bin/konzilo-intake.js');
const standIn = new URL('./lib/services-stand-in.js', import.meta.url).href;
const VIMEO = 'https://vimeo.com/76979871';
const description = { language: 'en_GB', images: { smallestWidth: 10, displayWidth: 10 }, types: { note: { label: 'Note', plural: 'Notes', collection: 'notes', address: '/{slug}/', elements: ['paragraph', 'embed'], fields: { date: {} } } } };

let root;
before(() => {
  root = mkdtempSync(join(tmpdir(), `konzilo-video-facts-${process.pid}-`));
});
after(() => rmSync(root, { recursive: true, force: true }));

const put = (path, contents) => {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), contents);
};
const asked = () => (existsSync(join(root, 'asked.txt')) ? readFileSync(join(root, 'asked.txt'), 'utf8').split('\n').filter(Boolean) : []);

function intake(...args) {
  return intakeWith({}, ...args);
}

function intakeWith(given, ...args) {
  const env = { ...process.env, KONZILO_TEST_ANSWERS: join(root, 'answers.json'), KONZILO_TEST_ASKED: join(root, 'asked.txt'), NODE_OPTIONS: [process.env.NODE_OPTIONS, `--import=${standIn}`].filter(Boolean).join(' ') };
  delete env.KONZILO_CONTENT;
  delete env.KONZILO_VIDEO_SERVICES;
  Object.assign(env, given);
  const result = spawnSync(process.execPath, [command, join(root, 'source'), '--no-roles', '--content', join(root, 'content'), '--now', '2026-11-03T12:00:00Z', ...args], { cwd: root, env, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout);
}

test('asks a video\'s service for a post saved since the last build alone, and never in the check of the waiting posts or a share link\'s build', () => {
  writeFileSync(join(root, 'site-description.json'), JSON.stringify(description));
  put('answers.json', JSON.stringify({ [VIMEO]: { body: { title: 'The harbour at dusk', thumbnail_url: 'https://i.vimeocdn.com/video/1.jpg', upload_date: '2013-10-15 14:08:29' } } }));
  mkdirSync(join(root, 'content'), { recursive: true });
  put('source/notes/aaaaaaaaaaaa.md', sourcePost({ title: 'Film', slug: 'film', status: 'published', date: '2026-10-20T08:00:00Z' }, VIMEO));
  put('source/notes/bbbbbbbbbbbb.md', sourcePost({ title: 'Later', slug: 'later', status: 'scheduled', date: '2026-12-20T08:00:00Z' }, `Soon.\n\n${VIMEO}`));

  const first = intake();
  assert.deepEqual(first.refusals, []);
  assert.equal(asked().length, 2);
  assert.ok(asked().every((address) => address.startsWith('https://vimeo.com/api/oembed.json?')));
  assert.match(readFileSync(join(root, 'content/notes/film.md'), 'utf8'), /\nvideoFacts: \[\{"address":"https:\/\/vimeo\.com\/76979871","name":"The harbour at dusk","thumbnailUrl":"https:\/\/i\.vimeocdn\.com\/video\/1\.jpg","uploadDate":"2013-10-15"\}\]\n/);

  intake();
  intake('--foresee');
  intake('--share', 'notes/bbbbbbbbbbbb.md');
  assert.equal(asked().length, 2);

  // A save a build takes up with the services off is taken without asking, and asks nothing
  // until the post is saved again, as the ledger knows its source file.
  put('source/notes/aaaaaaaaaaaa.md', sourcePost({ title: 'Film', slug: 'film', status: 'published', date: '2026-10-20T08:00:00Z' }, `Saved again.\n\n${VIMEO}`));
  intakeWith({ KONZILO_VIDEO_SERVICES: 'off' });
  assert.equal(asked().length, 2);
  intake();
  assert.equal(asked().length, 2);
  put('source/notes/aaaaaaaaaaaa.md', sourcePost({ title: 'Film', slug: 'film', status: 'published', date: '2026-10-20T08:00:00Z' }, `Saved once more.\n\n${VIMEO}`));
  intake();
  assert.equal(asked().length, 3);
});

// The live preview runs the intake as a function, as the check of the waiting posts does, and asks
// nothing: what asks a service is called by this command alone.
test('nothing but the intake command asks a video\'s service', () => {
  const callers = spawnSync('grep', ['-rl', 'askVideoFacts', join(core, 'src'), join(core, 'bin')], { encoding: 'utf8' }).stdout.split('\n').filter(Boolean).map((path) => path.slice(core.length)).sort();
  assert.deepEqual(callers, ['bin/konzilo-intake.js', 'src/intake/videos.js']);
});
