// The archive an update takes while saves are held, made of the one it took before it (ADR 0099,
// src/backup/beyond.js): what has not changed is taken from within the first, and what has is
// collected anew, so that it costs what has changed. It is whole by itself all the same, and is read
// here once the first is gone: what was saved before the first, between the two, and an original
// uploaded between them. What each holds is judged by the site as it stands, so that nothing a purge
// took between the two comes back by what the first holds.

import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { DatabaseSync } from 'node:sqlite';
import { after, test } from 'node:test';

import { forgejoVolume } from '../src/archive/forgejo-data.js';
import { readArchive } from '../src/archive/index.js';
import { writeArchiveBeyond } from '../src/backup/beyond.js';
import { collectParts } from '../src/backup/collect.js';
import { collectionFor } from '../src/backup/marks.js';
import { buildControl } from '../src/build/record.js';
import { purgeControl } from '../src/purge/control.js';
import { claimWhileAsked } from '../src/trial/claim.js';
import { git, ORIGINAL, RELEASE, sha256, siteVolumes } from './lib/site-volumes.mjs';

const folder = mkdtempSync(join(tmpdir(), `konzilo-backup-beyond-${process.pid}-`));
after(() => rmSync(folder, { recursive: true, force: true }));

const VERSIONS = { core: '0.45.0', forgejo: '17.0.5' };
let made = 0;
// A site of its own, and its archives: `take(earlier)` collects it and writes one, after `earlier`,
// what the archive before it left, and gives { file, collected, left, said }.
function siteOf() {
  const at = join(folder, `site-${(made += 1)}`);
  const site = siteVolumes(at);
  let taken = 0;
  return {
    ...site,
    control: buildControl(site.folders.control),
    async take(earlier = null, { ofUpdate = false, onNoneKept = () => assert.fail('something of the first is taken') } = {}) {
      const into = join(at, `parts-${(taken += 1)}`);
      const said = [];
      const collected = await collectParts({ into, work: `${into}-work`, collection: collectionFor('backup'), folders: site.folders, ofUpdate, earlier, onNoneKept: () => onNoneKept([into, `${into}-work`]), sleep: async () => {}, log: (line) => said.push(line) });
      const file = join(at, `archive-${taken}.konzilo`);
      const { left } = await writeArchiveBeyond(file, { collected, earlier, kind: 'whole', holds: collected.holds, visitorsLeftOnServer: false, site: 'acme', made: collected.at, ...VERSIONS, hosts: ['example.org'], instruction: '# An archive\n', lock: null });
      rmSync(into, { recursive: true });
      return { file, collected, left, said, laidOut: collected.parts.map(({ path }) => path) };
    },
    // What the archive `file` alone gives back: { parts, saved(path), messages }, a post's text by its
    // path in the repository Forgejo gets, or null.
    async restored(file) {
      const parts = join(at, `read-${(taken += 1)}`);
      await readArchive(file, { into: parts, ...VERSIONS });
      const volume = `${parts}-forgejo`;
      await mkdir(volume);
      await forgejoVolume(parts, volume);
      const service = new DatabaseSync(join(parts, 'service/service.sqlite'), { readOnly: true });
      const messages = service.prepare('SELECT text FROM submission ORDER BY id').all().map(({ text }) => text);
      service.close();
      return {
        parts,
        messages,
        originals: readdirSync(join(parts, 'forgejo/lfs')).sort(),
        saved(path) {
          try {
            return git(join(volume, 'git/repositories/acme/source.git'), 'show', `main:${path}`);
          } catch {
            return null;
          }
        },
      };
    },
  };
}

test('holds alone what was saved before the first archive, between the two, and an original uploaded between them, and lays out only what has changed', async () => {
  const site = siteOf();
  const first = await site.take();
  site.save({ 'later.md': '# Saved between the two\n' });
  const uploaded = site.upload('an original uploaded between the two');
  site.send('Sent between the two');
  const second = await site.take(first.left);
  assert.deepEqual(second.laidOut, ['forgejo/forgejo.db', 'forgejo/keys/app.ini', `forgejo/lfs/${uploaded}`, 'forgejo/repositories/acme/source.bundle', 'service/service.sqlite', 'state/instance-token'], 'the site\'s code, the first\'s original and the release from within the first');
  rmSync(first.file);

  const back = await site.restored(second.file);
  assert.equal(back.saved('post.md'), '# A post');
  assert.equal(back.saved('later.md'), '# Saved between the two');
  assert.deepEqual(back.originals, [sha256(ORIGINAL), uploaded].sort());
  assert.equal(readFileSync(join(back.parts, 'forgejo/lfs', sha256(ORIGINAL)), 'utf8'), ORIGINAL);
  assert.deepEqual(back.messages, ['Hello', 'Sent between the two']);
  assert.equal(readFileSync(join(back.parts, 'release/pages/index.html'), 'utf8'), '<!doctype html>');
  assert.match(git(folder, 'bundle', 'list-heads', join(back.parts, 'site.bundle')), new RegExp(`^${git(site.folders.site, 'rev-parse', 'HEAD')} refs/heads/main$`, 'm'));
});

test('is the same bytes, part for part and in its order, as one that is collected whole', async () => {
  const site = siteOf();
  const first = await site.take();
  site.save({ 'later.md': '# Later\n' });
  const second = await site.take(first.left);
  const whole = await site.take();
  const listed = ({ left }) => left.parts.map(({ path, size, sha256: digest }) => ({ path, size, digest }));
  const inBoth = (one) => listed(one).filter(({ path }) => !/\.(?:db|sqlite)$/.test(path));
  assert.deepEqual(listed(second).map(({ path }) => path), listed(whole).map(({ path }) => path));
  assert.deepEqual(inBoth(second), inBoth(whole));
});

test('collects the site\'s code and a release anew where they have changed, but for the files of the release that are the same', async () => {
  const site = siteOf();
  site.release(RELEASE, { 'pages/about.html': '<!doctype html>About', 'images/a.webp': 'a picture' });
  const first = await site.take();
  site.code({ 'layouts/page.njk': 'a layout\n' });
  site.release('20261217T040000.000Z-b2c3d4e5f6a1', { 'pages/index.html': '<!doctype html>Anew', 'images/a.webp': 'a picture', 'images/b.webp': 'another picture' });
  const second = await site.take(first.left);
  assert.deepEqual(second.laidOut.filter((path) => /^(?:site|release)/.test(path)), ['site.bundle', 'release/images/b.webp', 'release/pages/index.html']);
  rmSync(first.file);
  const back = await site.restored(second.file);
  assert.deepEqual(readdirSync(join(back.parts, 'release'), { recursive: true }).sort(), ['images', 'images/a.webp', 'images/b.webp', 'pages', 'pages/index.html'], 'and no page the site no longer has');
  assert.equal(readFileSync(join(back.parts, 'release/pages/index.html'), 'utf8'), '<!doctype html>Anew');
  assert.match(git(folder, 'bundle', 'list-heads', join(back.parts, 'site.bundle')), new RegExp(`^${git(site.folders.site, 'rev-parse', 'HEAD')} HEAD$`, 'm'));
});

test('holds nothing of what a purge between the two took, and takes nothing from within the first', async () => {
  const site = siteOf();
  site.save({ 'secret.md': '# Words to purge\n' });
  const oid = site.upload('an original to purge');
  const first = await site.take();
  assert.equal(first.laidOut.includes(`forgejo/lfs/${oid}`), true);
  site.purge({ path: 'secret.md', oid, at: '2026-12-17T05:00:00.000Z', control: site.control });
  // The first goes before anything is collected, so that the site is never on the disk once more than
  // for an archive made whole, which is what the update made sure of.
  const told = [];
  const second = await site.take(first.left, { onNoneKept(folders) {
    told.push(folders.flatMap((one) => readdirSync(one)));
    rmSync(first.file);
  } });
  assert.deepEqual(told, [[]], 'told once, with nothing collected yet');
  assert.deepEqual(second.collected.kept, []);
  assert.ok(second.said.some((line) => /a purge/.test(line)), second.said.join('\n'));
  assert.deepEqual(second.collected.holds, ['site'], 'the release built before the purge left out, as of any archive');
  const back = await site.restored(second.file);
  assert.equal(back.saved('secret.md'), null);
  assert.equal(back.saved('post.md'), '# A post');
  assert.deepEqual(back.originals, [sha256(ORIGINAL)]);
  assert.equal(existsSync(join(back.parts, 'release')), false);
  assert.equal(readFileSync(second.file).includes('an original to purge'), false);
});

test('is the update\'s own within its claim on the builds, after a purge that ran as it was asked for and over one that waits for it, with all that was saved between the two', async () => {
  const site = siteOf();
  site.save({ 'secret.md': '# Words to purge\n' });
  const oid = site.upload('an original to purge');
  const first = await site.take(null, { ofUpdate: true });
  site.save({ 'later.md': '# Saved between the two\n' });
  // The purge holds the builds as the update asks for them.
  site.control.holdBuilds();
  const input = new PassThrough();
  const waited = [];
  let claim;
  const taken = new Promise((go) => {
    claim = claimWhileAsked({ folder: site.folders.control, input, every: 5, say: (line) => (line.waits ? waited.push(line.waits) : go(line)) });
  });
  try {
    site.purge({ path: 'secret.md', oid, at: '2026-12-17T05:00:00.000Z', control: site.control });
    site.control.releaseBuilds();
    assert.deepEqual(await taken, { taken: true });
    purgeControl(site.folders.purgeControl).askPurge({ id: 'later', passage: 'Saved between' });

    await assert.rejects(site.take(first.left), { reason: 'busy' }, 'no backup but the update\'s own');
    const second = await site.take(first.left, { ofUpdate: true, onNoneKept: () => rmSync(first.file) });
    assert.deepEqual(second.collected.kept, []);
    // One more, with nothing purged since, though a purge waits still.
    const third = await site.take(second.left, { ofUpdate: true });
    assert.ok(third.collected.kept.includes('site.bundle'));
    for (const { file } of [second, third]) {
      const back = await site.restored(file);
      assert.deepEqual([back.saved('secret.md'), back.saved('later.md'), back.originals], [null, '# Saved between the two', [sha256(ORIGINAL)]]);
    }
  } finally {
    input.end();
    await claim;
  }
});

test('leaves out what is gone from the site though no purge took it, and is written by no archive that has changed since', async () => {
  const site = siteOf();
  const oid = site.upload('an original Forgejo lets go of');
  const first = await site.take();
  rmSync(site.lfsPath(oid));
  const second = await site.take(first.left);
  assert.deepEqual((await site.restored(second.file)).originals, [sha256(ORIGINAL)]);
  rmSync(first.file);
  await assert.rejects(site.take(first.left), { code: 'ENOENT' });
});
