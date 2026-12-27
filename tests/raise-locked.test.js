// How a raise, and the acceptance suite, read what Forgejo keeps locked (raise/lib/locked.js), from a
// database and settings as Forgejo has them, the script run here in place of a container: whose second
// factors the public key opens, and whose the site's own does not.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, test } from 'node:test';

import { lockedIn } from '../raise/lib/locked.js';
import { PUBLIC_KEY, sealed } from '../src/forgejo-secrets/sealed.js';

const folder = mkdtempSync(join(tmpdir(), `konzilo-raise-locked-${process.pid}-`));
after(() => rmSync(folder, { recursive: true, force: true }));

const OWN = 'a key of the site\'s own';
const boundTo = (id) => Buffer.from([...Buffer.from('secret:'), 0, 0, 0, 0, 0, 0, 0, id]);

// A shell where `docker run` with the volume `site_forgejo-data` runs Node here, the volume's folder in
// place of its path in the container.
function shellOf({ key, locked }) {
  const volume = mkdtempSync(join(folder, 'volume-'));
  mkdirSync(join(volume, 'data'));
  mkdirSync(join(volume, 'custom/conf'), { recursive: true });
  writeFileSync(join(volume, 'custom/conf/app.ini'), `[security]\nINSTALL_LOCK = true\nSECRET_KEY = ${key}\n`);
  const database = new DatabaseSync(join(volume, 'data/gitea.db'));
  database.exec('CREATE TABLE user (id INTEGER PRIMARY KEY, lower_name TEXT); CREATE TABLE two_factor (id INTEGER PRIMARY KEY, uid INTEGER, secret BLOB)');
  Object.entries(locked).forEach(([login, by], at) => {
    database.prepare('INSERT INTO user VALUES (?, ?)').run(at + 1, login);
    database.prepare('INSERT INTO two_factor VALUES (?, ?, ?)').run(at + 5, at + 1, sealed(Buffer.from('JBSWY3DPEHPK3PXP'), { key: by, context: 'totp', bound: boundTo(at + 5) }));
  });
  database.close();
  const docker = `docker() { case "$1" in ps) echo c0ffee;; inspect) echo sha256:1234;; run) case "$*" in *"--volume site_forgejo-data:/v sha256:1234 node --eval "*) shift $(($# - 1)); "${process.execPath}" --eval "$(printf %s "$1" | sed "s|/v/|${volume}/|g")";; *) echo "no such container: $*" >&2; return 1;; esac;; esac; }`;
  return async (script) => {
    const { status, stdout, stderr } = spawnSync('sh', ['-c', `${docker}\n${script}`], { encoding: 'utf8' });
    assert.equal(status, 0, stderr);
    return stdout;
  };
}

test('tells a site whose Forgejo has no key of its own, everybody\'s second factor open by the public one', async () => {
  const shell = shellOf({ key: '', locked: { anna: PUBLIC_KEY, ebba: PUBLIC_KEY } });
  assert.deepEqual(await lockedIn('site', shell), { hasOwnKey: false, people: ['anna', 'ebba'], openToAll: ['anna', 'ebba'], shut: [] });
});

test('tells one with a key of its own, naming whoever the public key still opens and whoever its own does not', async () => {
  assert.deepEqual(await lockedIn('site', shellOf({ key: OWN, locked: { anna: OWN, ebba: OWN } })), { hasOwnKey: true, people: ['anna', 'ebba'], openToAll: [], shut: [] });
  assert.deepEqual(await lockedIn('site', shellOf({ key: OWN, locked: { anna: OWN, ebba: PUBLIC_KEY, erik: 'another' } })), { hasOwnKey: true, people: ['anna', 'ebba', 'erik'], openToAll: ['ebba'], shut: ['ebba', 'erik'] });
});
