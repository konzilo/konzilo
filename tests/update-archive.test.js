// The archive an update writes of a site with no backup destination (ADR 0013), unlocked, which holds
// every secret of the site: that one which an update left behind as it was stopped before its mark
// goes at the next start or update, or at the update timer's next tick, and no other archive does, both where it was stopped as it made
// the second of two, for which the first is kept until the second is whole. In folders of the test's own, with
// stand-ins for Compose and the export. That a start and an update ask for it is tests/update.test.js's.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { archiveName } from '../src/archive/index.js';
import { siteIn } from './lib/archiving-site.mjs';

const STATE = { at: '2026-12-23T03:00:00Z', from: 'a'.repeat(40), to: 'b'.repeat(40), inUse: '1.4.2', version: '1.4.3', data: { forgejo: { version: 1 }, service: 1 }, hosts: [], moved: true };

// `run` the folder of a server, removed once it is done.
async function inFolder(run) {
  const folder = mkdtempSync(join(tmpdir(), 'konzilo-update-left-'));
  try {
    mkdirSync(join(folder, 'updates'));
    // One a person put there, of the same site.
    writeFileSync(join(folder, 'updates/www-20261201T120000Z.konzilo'), 'a person\'s');
    await run(folder, () => readdirSync(join(folder, 'updates')).filter((name) => name.endsWith('.konzilo')));
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}
const OWN = 'www-20261201T120000Z.konzilo';

test('lets go of the archive an update left as it was killed, half written or whole, and of no other', () => inFolder(async (folder, archives) => {
  for (const when of ['half written', 'whole']) {
    const program = `
      import { siteIn } from ${JSON.stringify(new URL('./lib/archiving-site.mjs', import.meta.url).href)};
      const server = siteIn(${JSON.stringify(folder)}, ${when === 'whole' ? 'null' : '() => process.kill(process.pid, "SIGKILL")'});
      await server.backup(() => {});
      process.kill(process.pid, "SIGKILL");
    `;
    const { signal, stderr } = spawnSync(process.execPath, ['--input-type=module', '--eval', program], { encoding: 'utf8', env: { ...process.env, NODE_TEST_CONTEXT: undefined } });
    assert.equal(signal, 'SIGKILL', stderr);
    const left = archives().filter((name) => name !== OWN);
    assert.equal(left.length, 1, when);
    const said = [];
    siteIn(folder).removeLeftArchive((line) => said.push(line));
    assert.deepEqual(archives(), [OWN], when);
    assert.deepEqual(said, [`removed ${join(folder, 'updates', left[0])}, the archive of the site an update that was stopped had left, which held every secret of it`]);
    siteIn(folder).removeLeftArchive((line) => said.push(line));
    assert.equal(said.length, 1, 'once');
  }
}));

// The names are of a second each, and the second archive is of a later one.
const nextSecond = () => new Promise((go) => setTimeout(go, 1000 - (Date.now() % 1000) + 5));

test('makes the second archive of an update after the first, which goes once the second is whole, and leaves neither where the update is let go', () => inFolder(async (folder, archives) => {
  const asked = [];
  const there = [];
  const server = siteIn(folder, () => there.push(archives().length), asked);
  const first = await server.backup(() => {}, { more: true });
  await nextSecond();
  const second = await server.backup(() => {});
  assert.deepEqual(asked.map((beyond) => beyond?.earlier?.file ?? beyond), [{ earlier: null }, first.file]);
  assert.deepEqual(there, [2, 3], 'the first there as the second is made');
  server.forget(first);
  assert.deepEqual(archives(), [OWN, second.file.split('/').at(-1)]);
  siteIn(folder).removeLeftArchive(() => {});
  assert.deepEqual(archives(), [OWN], 'the second still the update\'s own, until its mark names it');
  // One alone is made after none, and leaves nothing for another.
  await nextSecond();
  server.forget(await server.backup(() => {}));
  assert.deepEqual([asked.at(-1), archives()], [null, [OWN]]);
}));

test('lets go of both archives of an update that was killed as it made the second, or once it had', () => inFolder(async (folder, archives) => {
  for (const when of ['half written', 'whole']) {
    const program = `
      import { siteIn } from ${JSON.stringify(new URL('./lib/archiving-site.mjs', import.meta.url).href)};
      const server = siteIn(${JSON.stringify(folder)}, (count) => count === 2 && ${when === 'half written'} && process.kill(process.pid, "SIGKILL"));
      await server.backup(() => {}, { more: true });
      await new Promise((go) => setTimeout(go, 1000 - (Date.now() % 1000) + 5));
      await server.backup(() => {});
      process.kill(process.pid, "SIGKILL");
    `;
    const { signal, stderr } = spawnSync(process.execPath, ['--input-type=module', '--eval', program], { encoding: 'utf8', env: { ...process.env, NODE_TEST_CONTEXT: undefined } });
    assert.equal(signal, 'SIGKILL', stderr);
    assert.equal(archives().length, 3, when);
    const said = [];
    const next = siteIn(folder);
    assert.equal(next.leavesArchive(), true, 'which the update timer looks for at each tick');
    next.removeLeftArchive((line) => said.push(line));
    assert.deepEqual(archives(), [OWN], when);
    assert.equal(said.length, 2, said.join('\n'));
    assert.equal(next.leavesArchive(), false);
  }
}));

test('keeps the archive an update\'s mark names, and once it is brought back from, when a person has been told of it', () => inFolder(async (folder, archives) => {
  const server = siteIn(folder);
  const backup = await server.backup(() => {});
  server.markUpdate({ ...STATE, backup });
  server.removeLeftArchive(() => assert.fail('nothing is removed'));
  assert.equal(archives().length, 2);
  server.unmarkUpdate();
  server.removeLeftArchive(() => assert.fail('nothing is removed'));
  assert.equal(existsSync(backup.file), true);
  // One let go of leaves nothing to remove, and the next is another's.
  const next = await siteIn(mkdtempSync(join(folder, 'other-'))).backup(() => {});
  assert.ok(existsSync(next.file));
  server.forget(backup);
  server.removeLeftArchive(() => assert.fail('nothing is removed'));
  assert.deepEqual(archives(), [OWN]);
}));

test('never takes for its own an archive that was there before it, nor what its note cannot have named', () => inFolder(async (folder, archives) => {
  // One at the very name the update was to write.
  const server = siteIn(folder, () => assert.fail('it is written over'));
  for (let second = 0; second < 60; second += 1) writeFileSync(join(folder, 'updates', archiveName('www', new Date(Date.now() + second * 1000))), 'a person\'s');
  const all = archives();
  await assert.rejects(server.backup(() => {}), /EEXIST|exists already/);
  server.removeLeftArchive(() => assert.fail('nothing is removed'));
  assert.deepEqual(archives(), all);
  for (const said of ['', '../site/server.env', 'server.env', '/etc/hosts', '..']) {
    writeFileSync(join(folder, 'updates/unfinished'), said);
    server.removeLeftArchive(() => assert.fail(said));
    assert.ok(existsSync(join(folder, 'site/server.env')));
    assert.equal(existsSync(join(folder, 'updates/unfinished')), false, 'the note goes');
  }
}));
