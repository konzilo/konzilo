// Forgejo's first step (compose/forgejo/init.sh), which makes a new site's key, its database and the
// instance's administrator before Forgejo first starts, and hands no command a password, which any
// list of processes would show: Forgejo makes up the administrator's, which nobody is told, and the
// step after gives the account the site's own (src/forgejo-secrets/instance-password.js). The script as
// it is, its folders below a temporary one, with stand-ins on the PATH for Forgejo's commands and for
// sed, whose `-i` differs between systems.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, beforeEach, describe, test } from 'node:test';

import { KEY_ON_ITS_WAY } from '../src/forgejo-secrets/key.js';

const INIT = readFileSync(new URL('../compose/forgejo/init.sh', import.meta.url), 'utf8');
const NOBODY = 'ID Username Email IsActive\n';

describe('Forgejo\'s first step', () => {
  let root;
  let folder;
  before(() => { root = mkdtempSync(join(tmpdir(), `konzilo-forgejo-init-${process.pid}-`)); });
  after(() => rmSync(root, { recursive: true, force: true }));

  // A folder of its own for each test, with the stand-ins, each of which adds a line of its arguments
  // to `calls`: Forgejo's command, which lists the accounts in `accounts`, makes the database, gives a
  // key and tells a password; and the one that writes Forgejo's settings, which adds the key it is
  // given a file of.
  beforeEach(() => {
    folder = mkdtempSync(join(root, 'site-'));
    for (const one of ['bin', 'templates', 'gitea/data', 'gitea/custom/conf', 'tmp']) mkdirSync(join(folder, one), { recursive: true });
    const calls = join(folder, 'calls');
    writeFileSync(calls, '');
    writeFileSync(join(folder, 'accounts'), NOBODY);
    const command = (name, text) => {
      writeFileSync(join(folder, 'bin', name), `#!/bin/sh\n${text}`);
      chmodSync(join(folder, 'bin', name), 0o755);
    };
    command('forgejo', `echo "forgejo $*" >> '${calls}'\ncase "$*" in\n"admin user list --admin") cat '${join(folder, 'accounts')}' ;;\nmigrate) touch '${join(folder, 'gitea/data/gitea.db')}' ;;\n"generate secret SECRET_KEY") printf %s 'a key made up' ;;\n"admin user create "*) echo "generated random password is 'made up'" ;;\nesac\n`);
    command('environment-to-ini', `echo "environment-to-ini $* with $(cat "$FORGEJO__security__SECRET_KEY__FILE")" >> '${calls}'\n`);
    command('sed', '');
  });

  const start = () => {
    // Each folder of the script's by the one below the test's, in one pass, since the test's may itself lie in /tmp.
    const folders = { '/var/lib/gitea': 'gitea', '/konzilo/templates': 'templates', '/tmp': 'tmp' };
    const script = INIT.replace(/\/var\/lib\/gitea|\/konzilo\/templates|\/tmp(?=\/)/g, (one) => join(folder, folders[one]));
    const started = spawnSync('sh', ['-c', script], { env: { ...process.env, PATH: `${join(folder, 'bin')}:${process.env.PATH}`, KONZILO_ADMIN_ORIGIN: 'http://localhost:4402', GITEA_APP_INI: '/settings/app.ini' }, encoding: 'utf8' });
    return { ...started, calls: readFileSync(join(folder, 'calls'), 'utf8').trimEnd().split('\n').filter(Boolean) };
  };
  const CREATE = 'forgejo admin user create --admin --username konzilo --email konzilo@localhost.invalid --random-password --random-password-length 64 --must-change-password=true';

  test('gives a new site a key of its own before its database is made, and then makes the administrator, whose password it tells nobody', () => {
    const { status, stdout, stderr, calls } = start();
    assert.equal(status, 0, stderr);
    assert.deepEqual(calls, [
      'forgejo generate secret SECRET_KEY',
      'environment-to-ini --config /settings/app.ini with a key made up',
      'forgejo migrate',
      'forgejo admin user list --admin',
      CREATE,
    ]);
    assert.equal(stdout + stderr, '');
  });

  test('leaves the key, and the administrator, as they are once they are there', () => {
    writeFileSync(join(folder, 'gitea/data/gitea.db'), '');
    writeFileSync(join(folder, 'accounts'), `${NOBODY}1 konzilo konzilo@localhost.invalid true\n`);
    const { status, stderr, calls } = start();
    assert.equal(status, 0, stderr);
    assert.deepEqual(calls, ['forgejo migrate', 'forgejo admin user list --admin']);
  });

  test('makes the administrator at the next start, where the first was stopped before it had', () => {
    writeFileSync(join(folder, 'gitea/data/gitea.db'), '');
    assert.deepEqual(start().calls, ['forgejo migrate', 'forgejo admin user list --admin', CREATE]);
  });

  // Forgejo refuses the database until the change is done, which the next step sees to.
  test('asks Forgejo nothing where a change of its key was stopped half-way', () => {
    writeFileSync(join(folder, 'gitea/data/gitea.db'), '');
    writeFileSync(join(folder, 'gitea/custom/conf', KEY_ON_ITS_WAY), 'a key\n');
    const { status, stderr, calls } = start();
    assert.equal(status, 0, stderr);
    assert.deepEqual(calls, []);
  });
});
