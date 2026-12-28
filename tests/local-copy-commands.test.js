// A developer's commands for a site's local copy (ADR 0011): `konzilo up`, `down`, `code` and
// `compose` run Compose on the site, from its folder, with the release's Compose file and the site's
// settings (src/site-compose.js), since the site's files hold no Compose file. `up` says the copy's
// addresses once its hosts answer. A site that lists the core or Astro is refused before Compose
// runs. A stand-in Docker on the PATH records what each is asked and in which environment.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, beforeEach, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const command = fileURLToPath(new URL('../bin/konzilo.js', import.meta.url));

// A stand-in for Docker that writes each call, its arguments, folder and Compose's settings, as a
// line of JSON, and exits with the status in the file `status` beside it, else 0. Asked which of the
// developer's own containers run, it gives the file `developing` beside it, and Compose's down with
// --remove-orphans empties that. Asked how Compose resolves the project, it gives the file `config`.
const DOCKER = `#!/usr/bin/env node
const { appendFileSync, existsSync, readFileSync, rmSync } = require('node:fs');
const { join } = require('node:path');
const developing = join(__dirname, 'developing');
if (process.argv[2] === 'ps') {
  const ours = ['label=com.docker.compose.project=lantern', 'label=com.docker.compose.service=develop'].every((label) => process.argv.includes(label));
  if (ours && existsSync(developing)) process.stdout.write(readFileSync(developing, 'utf8'));
  process.exit(0);
}
// Asked on Linux alone: a Docker by which the image's own user is every person's, so that these tests
// are of the same commands whoever runs them there (person-up.test.js has the others).
if (process.argv[2] === 'info') console.log('[name=userns]');
if (['info', 'volume'].includes(process.argv[2])) process.exit(0);
if (process.argv.includes('config') && process.argv.includes('json')) {
  process.stdout.write(readFileSync(join(__dirname, 'config'), 'utf8'));
  process.exit(0);
}
// Asked what forgejo-secrets wrote as the copy started, it gives the file \`of-key\` beside it.
const asked = process.argv.slice(2).join(' ');
if (/ ps --all --format json forgejo-secrets$/.test(asked)) {
  process.stdout.write('{"ID":"0f3c","Service":"forgejo-secrets"}\\n');
  process.exit(0);
}
if (asked === 'inspect --type container --format {{.State.StartedAt}} 0f3c') {
  process.stdout.write('2026-12-28T05:02:11.1Z\\n');
  process.exit(0);
}
if (/ logs --no-color --no-log-prefix --since 2026-12-28T05:02:11.1Z forgejo-secrets$/.test(asked)) {
  if (existsSync(join(__dirname, 'of-key'))) process.stdout.write(readFileSync(join(__dirname, 'of-key'), 'utf8'));
  process.exit(0);
}
if (process.argv.includes('--remove-orphans')) rmSync(developing, { force: true });
const pick = ['KONZILO_CORE', 'KONZILO_SITE_DIR', 'COMPOSE_FILE', 'COMPOSE_ENV_FILES'];
appendFileSync(join(__dirname, 'calls'), JSON.stringify({ args: process.argv.slice(2), cwd: process.cwd(), env: Object.fromEntries(pick.map((name) => [name, process.env[name]])) }) + '\\n');
if (process.argv.slice(2).includes('run')) process.stdout.write('123456\\n');
const status = join(__dirname, 'status');
process.exit(existsSync(status) ? Number(readFileSync(status, 'utf8')) : 0);
`;

describe('a local copy\'s commands', () => {
  let root;
  let site;
  let bin;
  let core;

  before(() => {
    root = realpathSync(mkdtempSync(join(tmpdir(), `konzilo-local-copy-${process.pid}-`)));
    site = join(root, 'lantern');
    bin = join(root, 'bin');
    core = join(root, 'release/core');
    for (const folder of [site, bin, join(core, 'compose')]) mkdirSync(folder, { recursive: true });
    writeFileSync(join(bin, 'docker'), DOCKER);
    chmodSync(join(bin, 'docker'), 0o755);
    writeFileSync(join(site, 'package.json'), '{\n  "name": "lantern",\n  "engines": { "konzilo": "0.42" }\n}\n');
    writeFileSync(join(site, '.env'), 'KONZILO_SITE=lantern\nKONZILO_PORT_SITE=20101\nKONZILO_PORT_ADMIN=20102\nKONZILO_PORT_GIT=20103\nKONZILO_PORT_PREVIEW=20104\nKONZILO_PORT_MAIL=20105\nKONZILO_PORT_DEV=20106\nKONZILO_ACCOUNT=anna\nCOMPOSE_PROFILES=local-mailbox\n#KONZILO_LOCAL_HOST=lantern.localhost\n');
    passwords(join(site, 'local-secrets'));
  });

  after(() => rmSync(root, { recursive: true, force: true }));

  beforeEach(() => {
    rmSync(join(bin, 'calls'), { force: true });
    rmSync(join(bin, 'status'), { force: true });
    rmSync(join(bin, 'developing'), { force: true });
  });

  // The known passwords of a local copy, in `folder`.
  function passwords(folder) {
    mkdirSync(folder, { recursive: true });
    for (const name of ['instance-password', 'account-password']) writeFileSync(join(folder, name), 'known\n');
  }

  const env = (more = {}) => {
    const given = { ...process.env, PATH: `${bin}:${process.env.PATH}`, KONZILO_CORE: core, KONZILO_SITE_DIR: site, ...more };
    for (const name of ['COMPOSE_FILE', 'COMPOSE_ENV_FILES', 'COMPOSE_PROJECT_NAME', 'KONZILO_LOCAL_HOST', 'KONZILO_PORT_SITE', 'KONZILO_PORT_ADMIN', 'KONZILO_PORT_MAIL']) if (!(name in more)) delete given[name];
    return given;
  };
  const run = (args, more) => spawnSync(process.execPath, [command, ...args], { cwd: site, env: env(more), encoding: 'utf8' });
  const calls = () => {
    try {
      return readFileSync(join(bin, 'calls'), 'utf8').trim().split('\n').map((line) => JSON.parse(line));
    } catch {
      return [];
    }
  };
  const composed = () => ({
    KONZILO_CORE: core,
    KONZILO_SITE_DIR: site,
    COMPOSE_FILE: join(core, 'compose/compose.yaml'),
    COMPOSE_ENV_FILES: `.env,${join(core, 'versions.env')}`,
  });

  test('konzilo up starts the whole local copy and waits for it, with the release\'s Compose file, and says its addresses', () => {
    const up = run(['up']);
    assert.equal(up.status, 0, up.stderr);
    assert.deepEqual(calls(), [{ args: ['compose', '--project-directory', site, 'up', '--wait'], cwd: site, env: composed() }]);
    assert.equal(up.stdout, [
      'The site:      http://localhost:20101',
      'The editor:    http://localhost:20102, as anna; konzilo code gives the code',
      'The mailbox:   http://localhost:20105, every mail the copy sends',
      '',
    ].join('\n'));
  });

  test('konzilo up says what the copy said of its key as it started, beside the addresses and not among them', () => {
    writeFileSync(join(bin, 'of-key'), 'Forgejo could not be given a key of its own: no room.\n');
    try {
      const up = run(['up']);
      assert.equal(up.status, 0, up.stderr);
      assert.match(up.stderr, /^konzilo: Forgejo could not be given a key of its own: no room\.$/m);
      assert.match(up.stdout, /^The site: /);
      writeFileSync(join(bin, 'status'), '1');
      assert.doesNotMatch(run(['up']).stderr, /key of its own/, 'a copy that did not come up says why first');
    } finally {
      rmSync(join(bin, 'of-key'));
    }
  });

  test('konzilo up takes Compose\'s own options, and the names and ports the shell sets go first', () => {
    const up = run(['up', '--build'], { KONZILO_LOCAL_HOST: 'lantern.localhost', KONZILO_PORT_SITE: '30001' });
    assert.equal(up.status, 0, up.stderr);
    assert.deepEqual(calls()[0].args, ['compose', '--project-directory', site, 'up', '--wait', '--build']);
    assert.match(up.stdout, /^The site: {6}http:\/\/lantern\.localhost:30001$/m);
    assert.match(up.stdout, /^The editor: {4}http:\/\/lantern\.localhost:20102, as anna/m);
  });

  test('konzilo up says no mailbox where the copy runs none, and names the Admin the settings name', () => {
    writeFileSync(join(site, '.env.other'), 'KONZILO_SITE=lantern\nKONZILO_PORT_SITE=20101\nKONZILO_PORT_ADMIN=20102\nKONZILO_ACCOUNT=ines\n');
    try {
      const up = run(['up'], { COMPOSE_ENV_FILES: '.env.other' });
      assert.equal(up.status, 0, up.stderr);
      assert.doesNotMatch(up.stdout, /mailbox/);
      assert.match(up.stdout, /as ines;/);
    } finally {
      rmSync(join(site, '.env.other'));
    }
  });

  test('konzilo up passes Compose\'s failure on, and says no address', () => {
    writeFileSync(join(bin, 'status'), '1');
    const up = run(['up']);
    assert.equal(up.status, 1);
    assert.equal(up.stdout, '');
    assert.match(up.stderr, /^konzilo: the local copy did not come up: docker compose up --wait exited 1; konzilo compose logs <service> says why$/m);
  });

  test('konzilo down stops it and keeps what is saved; konzilo code gives a person\'s code', () => {
    assert.equal(run(['down']).status, 0);
    assert.equal(run(['code']).stdout, '123456\n');
    assert.equal(run(['code', 'ebba']).status, 0);
    assert.deepEqual(calls().map(({ args }) => args), [['compose', '--project-directory', site, '--profile', '*', 'down'], ['compose', '--project-directory', site, 'run', '--rm', 'code'], ['compose', '--project-directory', site, 'run', '--rm', 'code', 'ebba']]);
    for (const call of calls()) assert.deepEqual(call.env, composed());
  });

  // Every profile, since what is run only when asked, as konzilo dev is, has a network and a volume of
  // its own, which Compose leaves where the profile is off; the mailbox's own is among them.
  test('konzilo down takes what the developer\'s commands made too, with Compose\'s own options', () => {
    const down = run(['down', '--volumes']);
    assert.equal(down.status, 0, down.stderr);
    assert.deepEqual(calls().map(({ args }) => args), [['compose', '--project-directory', site, '--profile', '*', 'down', '--volumes']]);
    assert.equal(down.stderr, '');
  });

  test('konzilo down says which of the developer\'s commands still run, and leaves them running', () => {
    writeFileSync(join(bin, 'developing'), 'lantern-develop-run-0123456789ab\t"node /konzilo/bin/konzilo-develop.js dev"\nlantern-develop-run-ba9876543210\t"node /konzilo/bin/konzilo-develop.js run check --quick"\n');
    const down = run(['down', '--volumes']);
    assert.equal(down.status, 0);
    assert.equal(down.stderr, [
      'konzilo: konzilo dev still runs, in the container lantern-develop-run-0123456789ab: it goes on, and what it uses stays. End it, and run konzilo down --volumes again',
      'konzilo: konzilo run check --quick still runs, in the container lantern-develop-run-ba9876543210: it goes on, and what it uses stays. End it, and run konzilo down --volumes again',
      '',
    ].join('\n'));
  });

  test('konzilo down says which of them it stopped, where Compose is asked to', () => {
    writeFileSync(join(bin, 'developing'), 'lantern-develop-run-0123456789ab\t"node /konzilo/bin/konzilo-develop.js dev"\n');
    const down = run(['down', '--remove-orphans']);
    assert.equal(down.status, 0);
    assert.equal(down.stderr, 'konzilo: konzilo dev, in the container lantern-develop-run-0123456789ab, ended with it\n');
  });

  test('konzilo compose runs any of Compose\'s commands on the copy, as given', () => {
    const logs = run(['compose', 'logs', '--tail', '5', 'builder']);
    assert.equal(logs.status, 0, logs.stderr);
    assert.deepEqual(calls(), [{ args: ['compose', '--project-directory', site, 'logs', '--tail', '5', 'builder'], cwd: site, env: composed() }]);
    assert.equal(run(['compose']).status, 2, 'Compose\'s command is needed');
  });

  test('takes the site\'s folder from Konzilo\'s command where it is run deeper in it', () => {
    mkdirSync(join(site, 'src'), { recursive: true });
    const down = spawnSync(process.execPath, [command, 'down'], { cwd: join(site, 'src'), env: env(), encoding: 'utf8' });
    assert.equal(down.status, 0, down.stderr);
    assert.equal(calls()[0].cwd, site);
  });

  test('refuses a site that lists the core or Astro, naming the line, and runs nothing', () => {
    const manifest = readFileSync(join(site, 'package.json'), 'utf8');
    writeFileSync(join(site, 'package.json'), '{\n  "name": "lantern",\n  "engines": { "konzilo": "0.42" },\n  "dependencies": { "astro": "7.4.13" }\n}\n');
    try {
      for (const args of [['up'], ['down'], ['code'], ['compose', 'ps']]) {
        const refused = run(args);
        assert.equal(refused.status, 1, args.join(' '));
        assert.equal(refused.stderr, 'konzilo: package.json:4: "astro" comes from Konzilo\'s images, as "@konzilo/core" does, never from a site\'s own packages: remove "astro": "7.4.13" from "dependencies"\n');
      }
      assert.deepEqual(calls(), []);
    } finally {
      writeFileSync(join(site, 'package.json'), manifest);
    }
  });

  test('refuses to run a site whose own files import the core by its package\'s former name, naming the import to write, and stops it all the same', () => {
    mkdirSync(join(site, 'src'), { recursive: true });
    writeFileSync(join(site, 'src/own.js'), "import '@kntnt/konzilo/astro';\n");
    try {
      const refused = run(['up']);
      assert.equal(refused.status, 1);
      assert.match(refused.stderr, /^konzilo: src\/own\.js:1: import "@konzilo\/core\/astro" in place of "@kntnt\/konzilo\/astro"\n/);
      assert.deepEqual(calls(), []);
      // All there is to change is said at once, what stops the command last.
      writeFileSync(join(site, 'src/own.css'), '.konzilo-form { margin: 0; }\n');
      assert.match(run(['up']).stderr, /^konzilo: src\/own\.css:1: warning: .*\n(?:.*\n)*src\/own\.js:1: import .*\n.*import @konzilo\/core in place of @kntnt\/konzilo, in src\/own\.js, .*\n$/);
      rmSync(join(site, 'src/own.css'));
      assert.equal(run(['down']).status, 0);
    } finally {
      rmSync(join(site, 'src/own.js'));
    }
  });

  // A rule by such a name breaks nothing that anyone sees said, so the person is told of it as they run
  // the site, which runs all the same.
  test('names each former class and custom property in the site\'s own files as it runs the site\'s pages, and runs them all the same', () => {
    mkdirSync(join(site, 'src'), { recursive: true });
    writeFileSync(join(site, 'src/own.css'), '.konzilo-form {\n  color: var(--kn-text);\n}\n');
    const told = 'konzilo: src/own.css:1: warning: the class konzilo-form is kz-form now\nkonzilo: src/own.css:2: warning: the custom property --kn-text is --kz-text now\nkonzilo: A warning, which stops nothing: ';
    try {
      for (const command of ['up', 'dev', 'build']) {
        const ran = run([command]);
        assert.equal(ran.status, 0, ran.stderr);
        assert.ok(ran.stderr.includes(told), `${command}: ${ran.stderr}`);
        assert.ok(calls().length > 0, command);
      }
      assert.ok(!run(['down']).stderr.includes('warning'));
    } finally {
      rmSync(join(site, 'src/own.css'));
    }
  });

  // Such a package fails in a build with what a bundler says of a name that is not there, so it is told
  // whether the copy came up or not.
  test('names each package the site depends on that is made for the core by its former name, also where the copy does not come up', () => {
    writeFileSync(join(site, 'package-lock.json'), '{\n  "lockfileVersion": 3,\n  "packages": {\n    "node_modules/acme-cards": { "version": "1.2.0", "peerDependencies": { "@kntnt/konzilo": ">=0.41" } }\n  }\n}\n');
    const told = 'konzilo: package-lock.json:4: warning: the package acme-cards 1.2.0 is made for @kntnt/konzilo, ';
    try {
      for (const command of ['up', 'dev', 'build']) {
        const ran = run([command]);
        assert.equal(ran.status, 0, ran.stderr);
        assert.ok(ran.stderr.includes(told), `${command}: ${ran.stderr}`);
      }
      assert.ok(!run(['down']).stderr.includes('warning'));
      writeFileSync(join(bin, 'status'), '1');
      const failed = run(['up']);
      assert.equal(failed.status, 1);
      assert.ok(failed.stderr.indexOf(told) >= 0 && failed.stderr.indexOf(told) < failed.stderr.indexOf('the local copy did not come up'), failed.stderr);
    } finally {
      rmSync(join(site, 'package-lock.json'));
    }
  });

  // One that new-site did not make, or whose developer kept them out of Git.
  test('says of a site\'s folder without its settings where they are had, and runs nothing', () => {
    const cloned = join(root, 'cloned');
    mkdirSync(cloned, { recursive: true });
    writeFileSync(join(cloned, 'package.json'), '{ "name": "cloned", "engines": { "konzilo": "0.42" } }\n');
    const every = [['up'], ['down'], ['code'], ['compose', 'ps'], ['dev'], ['build'], ['run', 'check'], ['eject'], ['export', '--scrubbed', '--unlocked'], ['import', 'archive.tar'], ['restore', '--list'], ['first-password', 'anna'], ['start'], ['design', 'import', 'package.json'], ['design', 'export'], ['design', 'previous']];
    for (const args of every) {
      const refused = spawnSync(process.execPath, [command, ...args], { cwd: cloned, env: env({ KONZILO_SITE_DIR: cloned }), encoding: 'utf8' });
      assert.equal(refused.status, 1, args.join(' '));
      assert.equal(refused.stderr, `konzilo: ${cloned} holds no .env, the settings of the site's local copy: run konzilo new-site <the site's name> in another folder, and copy .env and local-secrets/ from the site it makes\n`);
    }
    assert.deepEqual(calls(), []);
  });

  // What Compose says of a missing file names neither what it is nor where it is had.
  describe('where a password the copy takes is missing', () => {
    const secrets = () => join(site, 'local-secrets');
    // The project as Compose resolves it, whose services take the two from `folder`, and the seed
    // `own`, a file the site's own Compose files give it.
    const resolved = (folder, own) => writeFileSync(join(bin, 'config'), JSON.stringify({
      services: {
        web: {},
        'forgejo-init': { secrets: [{ source: 'instance-password' }, { source: 'smtp' }] },
        seed: { secrets: [{ source: 'instance-password' }, { source: 'account-password' }, ...(own ? [{ source: 'account-password-ebba' }] : [])] },
      },
      secrets: {
        'instance-password': { file: join(folder, 'instance-password') },
        'account-password': { file: join(folder, 'account-password') },
        ...(own ? { 'account-password-ebba': { file: own } } : {}),
        smtp: { environment: 'SMTP' },
        unused: { file: '/nowhere/unused' },
      },
    }));
    const FROM = 'run konzilo new-site <the site\'s name> in another folder, and copy';
    const refuses = (says, more) => {
      const refused = run(['up'], more);
      assert.equal(refused.stderr, says.map((line) => `konzilo: ${line}\n`).join(''));
      assert.equal(refused.status, 1);
      assert.equal(refused.stdout, '');
      assert.deepEqual(calls(), [], 'nothing is run');
    };

    beforeEach(() => {
      resolved(secrets());
      passwords(secrets());
    });
    after(() => passwords(secrets()));

    test('konzilo up says so of the whole folder, and where it is had', () => {
      rmSync(secrets(), { recursive: true });
      refuses([`${site} holds no local-secrets/, the known passwords of the site's local copy: ${FROM} local-secrets/ from the site it makes`]);
    });

    test('konzilo up names the one file that is missing, or both', () => {
      rmSync(join(secrets(), 'instance-password'));
      refuses([`${secrets()} holds no instance-password, a known password of the site's local copy: ${FROM} local-secrets/instance-password from the site it makes`]);
      rmSync(join(secrets(), 'account-password'));
      refuses([`${secrets()} holds no instance-password and no account-password, the known passwords of the site's local copy: ${FROM} both from local-secrets/ in the site it makes`]);
    });

    test('konzilo up looks in the folder KONZILO_SECRETS names, and says where to copy them', () => {
      const elsewhere = join(root, 'kept/passwords');
      rmSync(secrets(), { recursive: true });
      resolved(elsewhere);
      refuses([`${join(root, 'kept')} holds no passwords/, the known passwords of the site's local copy: ${FROM} local-secrets/ from the site it makes to ${elsewhere}`], { KONZILO_SECRETS: elsewhere });
      passwords(elsewhere);
      const started = run(['up'], { KONZILO_SECRETS: elsewhere });
      assert.equal(started.status, 0, started.stderr);
    });

    test('konzilo up names a file of the site\'s own Compose files, which new-site makes none of', () => {
      const own = join(secrets(), 'account-password-ebba');
      writeFileSync(join(site, 'compose.override.yaml'), 'services: {}\n');
      try {
        resolved(secrets(), own);
        refuses([`the site's Compose files take the secret account-password-ebba from ${own}, which is not there: write it in that file, and run the command again`]);
        writeFileSync(own, 'known\n');
        assert.equal(run(['up']).status, 0);
      } finally {
        rmSync(join(site, 'compose.override.yaml'));
        rmSync(own, { force: true });
      }
    });

    // As a folder of the person's home folder, by `~`, which Compose reads and a path here does not.
    test('konzilo up goes by where Compose finds the files', () => {
      const elsewhere = join(root, 'home/passwords');
      passwords(elsewhere);
      resolved(elsewhere);
      const started = run(['up'], { KONZILO_SECRETS: '~/passwords' });
      assert.equal(started.status, 0, started.stderr);
    });

    // They take none of the passwords, and a copy must be possible to stop without them.
    test('the commands that take none of them run', () => {
      rmSync(secrets(), { recursive: true });
      for (const args of [['down'], ['build'], ['dev'], ['code'], ['compose', 'ps']]) {
        const ran = run(args);
        assert.equal(ran.status, 0, `${args[0]}: ${ran.stderr}`);
        assert.ok(!ran.stderr.includes('local-secrets'), ran.stderr);
      }
    });

    test('konzilo compose says so where Compose fails, below what Compose says', () => {
      rmSync(secrets(), { recursive: true });
      writeFileSync(join(bin, 'status'), '1');
      const failed = run(['compose', 'up', '--detach']);
      assert.equal(failed.status, 1);
      assert.equal(failed.stderr, `konzilo: ${site} holds no local-secrets/, the known passwords of the site's local copy: ${FROM} local-secrets/ from the site it makes\n`);
      passwords(secrets());
      assert.equal(run(['compose', 'up', '--detach']).stderr, '');
    });

    // A server's secrets are its own, and what it says of them is its own to say (server-settings.js).
    test('nothing is said on a server', () => {
      rmSync(secrets(), { recursive: true });
      writeFileSync(join(site, 'server.env'), 'KONZILO_SECRETS=/srv/secrets\n');
      try {
        const started = run(['up']);
        assert.equal(started.status, 0, started.stderr);
        assert.ok(!started.stderr.includes('new-site'), started.stderr);
      } finally {
        rmSync(join(site, 'server.env'));
      }
    });
  });

  test('refuses a folder that is no site\'s, and runs nothing', () => {
    const elsewhere = join(root, 'elsewhere');
    mkdirSync(elsewhere, { recursive: true });
    for (const args of [['up'], ['export', '--scrubbed', '--unlocked'], ['import', 'archive.tar'], ['restore', '--list'], ['first-password', 'anna'], ['design', 'previous']]) {
      const refused = spawnSync(process.execPath, [command, ...args], { cwd: elsewhere, env: env({ KONZILO_SITE_DIR: '' }), encoding: 'utf8' });
      assert.equal(refused.status, 1, args[0]);
      assert.equal(refused.stderr, `konzilo: ${elsewhere} holds no site: run konzilo ${args[0]} in a site's folder, which holds its package.json and .env\n`);
    }
    assert.deepEqual(calls(), []);
  });

  // The folder a developer made the site from, where the third line of new-site's Next: may be
  // run, holds no site, and eject writes nothing there that would make it seem one.
  test('konzilo eject refuses a folder that is no site\'s, and writes nothing', () => {
    const elsewhere = join(root, 'made-from');
    mkdirSync(elsewhere, { recursive: true });
    const refused = spawnSync(process.execPath, [command, 'eject'], { cwd: elsewhere, env: env({ KONZILO_SITE_DIR: '' }), encoding: 'utf8' });
    assert.equal(refused.status, 1, refused.stderr);
    assert.equal(refused.stderr, `konzilo: ${elsewhere} holds no site: run konzilo eject in a site's folder, which holds its package.json and .env\n`);
    assert.equal(refused.stdout, '');
    assert.deepEqual(readdirSync(elsewhere), []);
  });

  // On a server, where Git may know nobody, the files eject writes are still committed.
  test('konzilo eject commits the templates on a server where neither the shell nor Git names an author', () => {
    const server = join(root, 'beacon');
    mkdirSync(server, { recursive: true });
    const home = join(root, 'home');
    mkdirSync(home, { recursive: true });
    writeFileSync(join(server, 'package.json'), '{\n  "name": "beacon",\n  "engines": { "konzilo": "0.42" }\n}\n');
    writeFileSync(join(server, '.env'), 'KONZILO_SITE=beacon\n');
    writeFileSync(join(server, 'server.env'), 'KONZILO_PUBLIC_HOST=www.example.com\n');
    const git = (...args) => spawnSync('git', ['-c', 'user.name=Site', '-c', 'user.email=site@example.com', ...args], { cwd: server, encoding: 'utf8' });
    git('init', '--quiet', '--initial-branch=main');
    git('add', '--all');
    git('commit', '--quiet', '--message=Create the site');
    const nobody = env({ KONZILO_SITE_DIR: server, HOME: home, XDG_CONFIG_HOME: home, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: join(home, 'none') });
    for (const name of ['GIT_AUTHOR_NAME', 'GIT_AUTHOR_EMAIL', 'GIT_COMMITTER_NAME', 'GIT_COMMITTER_EMAIL', 'EMAIL']) delete nobody[name];
    const ejected = spawnSync(process.execPath, [command, 'eject'], { cwd: server, env: nobody, encoding: 'utf8' });
    assert.equal(ejected.status, 0, ejected.stderr);
    assert.equal(git('log', '-1', '--format=%an <%ae> %s').stdout.trim(), 'konzilo eject <eject@konzilo.invalid> Write the built-in templates out as the site\'s own');
    assert.equal(git('status', '--porcelain').stdout, '');
  });
});
