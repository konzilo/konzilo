// What a reading of an archive refuses (ADR 0006), each before it takes anything from it, in
// words that name what it found: a newer format, core or Forgejo, a part missing, changed or of
// another size, and a member no archive Konzilo writes holds, outside the root, at an absolute
// path, a link or a device. A refusal leaves nothing written.

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';

import { readArchive } from '../src/archive/index.js';
import { manifest, manifestMember, member, tar } from './lib/tar.js';

const folder = mkdtempSync(join(tmpdir(), `konzilo-archive-refusals-${process.pid}-`));
after(() => rmSync(folder, { recursive: true, force: true }));

const READER = { core: '0.32.0', forgejo: '17.0.2' };
const FILES = { 'README.md': '# Acme\n', 'site.bundle': 'bundle', 'forgejo/forgejo.db': 'database' };
const fileMembers = (files = FILES) => Object.entries(files).map(([name, body]) => member({ name, body }));

let made = 0;

// Reads the tar of `members` into a folder of its own, in a parent of its own, and gives the
// refusal; the parent is left as it was, empty, or the test fails.
async function refusal(members) {
  const parent = join(folder, `case-${(made += 1)}`);
  mkdirSync(parent);
  const file = join(folder, `case-${made}.konzilo`);
  writeFileSync(file, tar(members));
  const into = join(parent, 'read');
  const caught = await readArchive(file, { into, ...READER }).then(() => assert.fail('it was read'), (error) => error);
  assert.deepEqual(readdirSync(parent), [], 'a refusal leaves nothing written');
  assert.equal(caught.name, 'ArchiveRefusal');
  return caught;
}

test('reads the archive made by hand as it stands, so that each refusal below is of its one fault', async () => {
  const file = join(folder, 'sound.konzilo');
  writeFileSync(file, tar([manifestMember(manifest(FILES)), ...fileMembers()]));
  const into = join(folder, 'sound');
  assert.deepEqual(await readArchive(file, { into, ...READER }), manifest(FILES));
});

test('refuses an archive of a newer format, naming both', async () => {
  const refused = await refusal([manifestMember(manifest(FILES, { format: 2, core: '0.40.0' })), ...fileMembers()]);
  assert.equal(refused.code, 'newer-format');
  assert.match(refused.message, /format 2, newer than format 1/);
  assert.match(refused.message, /core that made it, 0\.40\.0,/);
});

test('refuses an archive from a newer core, naming both, and reads one from an older', async () => {
  for (const newer of ['0.33.0', '0.32.1', '1.0.0']) {
    const refused = await refusal([manifestMember(manifest(FILES, { core: newer })), ...fileMembers()]);
    assert.equal(refused.code, 'newer-core', newer);
    assert.equal(refused.core, newer, 'by which a server takes one that reads it');
    assert.match(refused.message, new RegExp(`Konzilo ${newer.replaceAll('.', '\\.')}, newer than this one, 0\\.32\\.0`));
  }
  // Konzilo's command runs the newest release of the site's major on a computer, and takes the one an
  // archive needs on a server, so the archive of a release of that major is refused there only where
  // none that reads it is out; one of a later major waits for the site's own.
  assert.match((await refusal([manifestMember(manifest(FILES, { core: '0.33.0' })), ...fileMembers()])).message, /Import it with Konzilo 0\.33\.0 or later, of the major 0\.33: Konzilo's command takes one that reads it, on a computer and on a server alike, where the site's package\.json names that major as engines\.konzilo, once the release address lists it$/);
  const file = join(folder, 'older-core.konzilo');
  writeFileSync(file, tar([manifestMember(manifest(FILES, { core: '0.9.10' })), ...fileMembers()]));
  assert.equal((await readArchive(file, { into: join(folder, 'older-core'), ...READER })).core, '0.9.10', 'by numbers, not as text');
  assert.equal((await readArchive(file, { into: join(folder, 'older-core-rc'), ...READER, core: '0.32.0-rc.1' })).core, '0.9.10');
});

test('refuses an archive from a newer Forgejo than the one the core pins, naming both', async () => {
  const refused = await refusal([manifestMember(manifest(FILES, { forgejo: '17.1.0' })), ...fileMembers()]);
  assert.equal(refused.code, 'newer-forgejo');
  assert.match(refused.message, /Forgejo 17\.1\.0, newer than 17\.0\.2, the one this Konzilo pins/);
  const file = join(folder, 'older-forgejo.konzilo');
  writeFileSync(file, tar([manifestMember(manifest(FILES, { forgejo: '11.0.4' })), ...fileMembers()]));
  assert.equal((await readArchive(file, { into: join(folder, 'older-forgejo'), ...READER })).forgejo, '11.0.4');
});

test('refuses an archive that lacks a part its manifest names, naming it', async () => {
  const refused = await refusal([manifestMember(manifest(FILES)), ...fileMembers({ 'README.md': FILES['README.md'], 'site.bundle': 'bundle' })]);
  assert.equal(refused.code, 'missing');
  assert.match(refused.message, /lacks forgejo\/forgejo\.db/);
});

test('refuses a part whose bytes do not match its digest, naming it', async () => {
  const refused = await refusal([manifestMember(manifest(FILES)), ...fileMembers({ ...FILES, 'site.bundle': 'bundlE' })]);
  assert.equal(refused.code, 'digest');
  assert.match(refused.message, /site\.bundle .*SHA-256/);
});

test('refuses a part of another size than its manifest says, naming both sizes', async () => {
  const refused = await refusal([manifestMember(manifest(FILES)), ...fileMembers({ ...FILES, 'site.bundle': 'bundles' })]);
  assert.equal(refused.code, 'size');
  assert.match(refused.message, /site\.bundle in the archive is 7 bytes, where its manifest says 6/);
});

test('refuses a member outside the archive\'s root, naming it', async () => {
  for (const name of ['../evil', 'release/../../evil', 'release/./index.html']) {
    const refused = await refusal([manifestMember(manifest(FILES)), ...fileMembers(), member({ name, body: 'x' })]);
    assert.equal(refused.code, 'outside', name);
    assert.ok(refused.message.includes(name), refused.message);
  }
});

test('refuses a member at an absolute path, naming it', async () => {
  const refused = await refusal([manifestMember(manifest(FILES)), member({ name: '/etc/cron.d/evil', body: 'x' }), ...fileMembers()]);
  assert.equal(refused.code, 'absolute');
  assert.match(refused.message, /\/etc\/cron\.d\/evil, an absolute path/);
});

test('refuses a symbolic or a hard link, naming it and where it leads', async () => {
  for (const type of ['2', '1']) {
    const refused = await refusal([manifestMember(manifest(FILES)), ...fileMembers(), member({ name: 'release/index.html', type, link: '/etc/passwd' })]);
    assert.equal(refused.code, 'link');
    assert.match(refused.message, /release\/index\.html, a (symbolic|hard) link to \/etc\/passwd/);
  }
});

test('refuses a device', async () => {
  const refused = await refusal([manifestMember(manifest(FILES)), ...fileMembers(), member({ name: 'state/null', type: '3' })]);
  assert.equal(refused.code, 'device');
  assert.match(refused.message, /state\/null, a character device/);
});

test('refuses a member its manifest does not name, or names once and holds twice', async () => {
  const unlisted = await refusal([manifestMember(manifest(FILES)), ...fileMembers(), member({ name: 'release/extra.html', body: 'x' })]);
  assert.equal(unlisted.code, 'unlisted');
  assert.match(unlisted.message, /release\/extra\.html, which its manifest does not name/);
  const twice = await refusal([manifestMember(manifest(FILES)), ...fileMembers(), member({ name: 'site.bundle', body: 'bundle' })]);
  assert.equal(twice.code, 'twice');
});

test('refuses what is not an archive, or whose manifest is not one', async () => {
  const first = await refusal([...fileMembers(), manifestMember(manifest(FILES))]);
  assert.equal(first.code, 'not-an-archive');
  assert.match(first.message, /first member is README\.md, not konzilo-archive\.json/);
  assert.equal((await refusal([])).code, 'not-an-archive');
  assert.equal((await refusal([member({ name: 'konzilo-archive.json', body: '{' }), ...fileMembers()])).code, 'manifest');
  assert.equal((await refusal([manifestMember(manifest(FILES, { kind: 'partial' })), ...fileMembers()])).code, 'manifest');
  const secret = await refusal([manifestMember(manifest({ ...FILES, 'state/instance-token': 't' })), ...fileMembers({ ...FILES, 'state/instance-token': 't' })]);
  assert.equal(secret.code, 'manifest');
  assert.match(secret.message, /a scrubbed archive holds state\/instance-token, which only a whole one holds/);
});

test('refuses a damaged tar: a header that does not match its checksum, or one cut short', async () => {
  const header = Buffer.from(member({ name: 'site.bundle', body: 'bundle' }));
  header[0] = 'S'.charCodeAt(0);
  assert.equal((await refusal([manifestMember(manifest(FILES)), header])).code, 'damaged');
  const whole = tar([manifestMember(manifest(FILES)), ...fileMembers()]);
  const parent = join(folder, 'cut');
  mkdirSync(parent);
  const file = join(folder, 'cut.konzilo');
  writeFileSync(file, whole.subarray(0, whole.length - 1024 - 700));
  await assert.rejects(readArchive(file, { into: join(parent, 'read'), ...READER }), { code: 'damaged' });
  assert.deepEqual(readdirSync(parent), []);
});
