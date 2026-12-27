// What a site's folder lacks of the files its local copy is run by (ADR 0011), as `konzilo up` and the
// other commands say it: its settings, and its known passwords, the files the release's Compose file
// takes from their folder and `konzilo new-site` writes, where Compose itself, asked how it resolves
// the project, finds them. What a developer's commands do of it is in local-copy-commands.test.js.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { parse } from 'yaml';

import { KNOWN_PASSWORDS, passwordsMissing } from '../src/local-copy-files.js';

const core = fileURLToPath(new URL('..', import.meta.url)).replace(/\/$/, '');

test('knows the files the release\'s Compose file takes from the folder, and the site template has', () => {
  const { secrets } = parse(readFileSync(join(core, 'compose/compose.yaml'), 'utf8'));
  const taken = Object.values(secrets).map(({ file }) => file).filter((file) => file.includes('KONZILO_SECRETS'));
  assert.deepEqual(taken, KNOWN_PASSWORDS.map((name) => `\${KONZILO_SECRETS:-\${KONZILO_SITE_DIR}/local-secrets}/${name}`));
  assert.deepEqual(readdirSync(join(core, 'site-template/files/local-secrets')).sort(), [...KNOWN_PASSWORDS].sort());
});

const compose = spawnSync('docker', ['compose', 'version'], { encoding: 'utf8' }).status === 0;
test('names what is missing as Compose resolves the project, with the site\'s own Compose files and a folder of the home folder', { skip: !compose && 'Docker\'s Compose is not here' }, () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), `konzilo-local-passwords-${process.pid}-`)));
  const site = join(root, 'lantern');
  const env = { ...process.env, KONZILO_CORE: core };
  for (const name of Object.keys(env)) if (/^COMPOSE_|^KONZILO_/.test(name) && name !== 'KONZILO_CORE') delete env[name];
  const passwords = (folder) => {
    mkdirSync(folder, { recursive: true });
    for (const name of KNOWN_PASSWORDS) writeFileSync(join(folder, name), 'known\n');
  };
  const secrets = join(site, 'local-secrets');
  const said = (more = {}) => passwordsMissing({ site, env: { ...env, ...more }, secrets: more.KONZILO_SECRETS ?? secrets });
  try {
    mkdirSync(site);
    writeFileSync(join(site, '.env'), 'KONZILO_SITE=lantern\nKONZILO_PORT_SITE=20101\nKONZILO_PORT_ADMIN=20102\nKONZILO_PORT_GIT=20103\nKONZILO_PORT_PREVIEW=20104\nKONZILO_PORT_MAIL=20105\nKONZILO_ACCOUNT=anna\n');
    assert.match(said(), new RegExp(`^${site} holds no local-secrets/, the known passwords of the site's local copy: `));
    passwords(secrets);
    assert.equal(said(), null);
    rmSync(join(secrets, 'account-password'));
    assert.match(said(), new RegExp(`^${secrets} holds no account-password, a known password of `));

    // Compose takes `~` for the home folder where a setting's file names it so.
    passwords(join(root, 'kept'));
    assert.equal(said({ HOME: root, KONZILO_SECRETS: '~/kept' }), null);

    passwords(secrets);
    writeFileSync(join(site, 'compose.override.yaml'), 'services:\n  seed:\n    secrets: [account-password-ebba]\nsecrets:\n  account-password-ebba:\n    file: ./local-secrets/account-password-ebba\n');
    assert.equal(said(), `the site's Compose files take the secret account-password-ebba from ${join(secrets, 'account-password-ebba')}, which is not there: write it in that file, and run the command again`);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
