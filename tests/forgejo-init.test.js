// Forgejo's first step (compose/forgejo/init.sh), which makes the instance's administrator before
// Forgejo first starts: where it cannot read the administrator's password, it stops the start and
// names the file, and makes no account, since one made with no password is one the seed never signs
// in as, however right the file is made afterwards. The script as it is, its folders below a
// temporary one, with stand-ins on the PATH for Forgejo's command and for sed, whose `-i` differs
// between systems.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, beforeEach, describe, test } from 'node:test';

const INIT = readFileSync(new URL('../compose/forgejo/init.sh', import.meta.url), 'utf8');

describe('Forgejo\'s first step', () => {
  let root;
  let made;
  let secret;
  before(() => {
    root = mkdtempSync(join(tmpdir(), `konzilo-forgejo-init-${process.pid}-`));
    made = join(root, 'made');
    secret = join(root, 'secrets/instance-password');
    for (const folder of ['bin', 'secrets', 'templates', 'gitea']) mkdirSync(join(root, folder));
    // The accounts there are, a line for each as Forgejo lists them, are in `accounts`; one made adds
    // its arguments to `made`.
    writeFileSync(join(root, 'bin/forgejo'), `#!/bin/sh\ncase "$*" in\n"admin user list --admin") cat '${join(root, 'accounts')}' ;;\n"admin user create "*) printf '%s\\n' "$@" > '${made}' ;;\nesac\n`);
    writeFileSync(join(root, 'bin/sed'), '#!/bin/sh\n');
    for (const name of ['forgejo', 'sed']) chmodSync(join(root, 'bin', name), 0o755);
  });
  after(() => rmSync(root, { recursive: true, force: true }));
  beforeEach(() => {
    for (const path of [made, secret]) rmSync(path, { force: true });
    writeFileSync(join(root, 'accounts'), 'ID Username Email IsActive\n');
  });

  const start = () => {
    const script = INIT.replaceAll('/var/lib/gitea', join(root, 'gitea')).replaceAll('/konzilo/templates', join(root, 'templates')).replaceAll('/run/secrets', join(root, 'secrets'));
    return spawnSync('sh', ['-c', script], { env: { ...process.env, PATH: `${join(root, 'bin')}:${process.env.PATH}`, KONZILO_ADMIN_ORIGIN: 'http://localhost:4402' }, encoding: 'utf8' });
  };

  test('makes the administrator with the password the file holds', () => {
    writeFileSync(secret, 'a password of its own\n');
    const started = start();
    assert.equal(started.status, 0, started.stderr);
    assert.match(readFileSync(made, 'utf8'), /^--username\nkonzilo$/m);
    assert.match(readFileSync(made, 'utf8'), /^--password\na password of its own$/m);
  });

  test('stops the start, names the file and says what to do, making no account, where it cannot be read or holds nothing', () => {
    for (const [why, text, mode] of [['missing', null], ['empty', '\n', 0o600], ['another\'s', 'a password of its own\n', 0o000]]) {
      // Root reads any file.
      if (mode === 0o000 && process.getuid() === 0) continue;
      if (text !== null) writeFileSync(secret, text);
      if (text !== null) chmodSync(secret, mode);
      const started = start();
      assert.equal(started.status, 1, why);
      assert.match(started.stderr, /^The file instance-password, which holds the password of Forgejo's administrator, is empty or cannot be read\. It is in .*local-secrets\/\. Write a password in it, and start the site again\.$/m, why);
      assert.equal(existsSync(made), false, why);
    }
  });

  test('asks for no password once the administrator is there', () => {
    writeFileSync(join(root, 'accounts'), 'ID Username Email IsActive\n1 konzilo konzilo@localhost.invalid true\n');
    const started = start();
    assert.equal(started.status, 0, started.stderr);
    assert.equal(existsSync(made), false);
  });
});
