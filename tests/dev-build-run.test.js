// A developer's `konzilo dev`, `konzilo build` and `konzilo run <script>` (ADR 0011): on the
// developer's computer each runs in Konzilo's image, with the site's folder mounted, as Compose's
// one-off `develop`, since the site's files hold neither the core nor Astro; there, in a copy of the
// site's code that takes both from the image, `dev` is Astro's dev server, `build` Astro's build,
// and `run` a script of the site's own package.json. The template's `npm run dev` and `npm run
// build` call the first two, in the image as on the computer. A stand-in Docker and a stand-in
// Astro record what each is asked.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, beforeEach, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const core = fileURLToPath(new URL('../', import.meta.url)).replace(/\/$/, '');
const command = join(core, 'bin/konzilo.js');

// A stand-in that writes each call, its arguments and folder, as a line of JSON into `calls`
// beside it, and exits with the status in the file `status` beside it, else 0. Asked how Docker runs,
// it says under user namespaces, where each command runs as the image's own user whoever runs this
// (developer-person.test.js), and writes nothing.
const STAND_IN = `#!/usr/bin/env node
const { appendFileSync, existsSync, readFileSync } = require('node:fs');
const { join } = require('node:path');
if (process.argv[2] === 'info') {
  console.log('[name=userns]');
  process.exit(0);
}
// The container is gone once Compose has ended.
if (process.argv[2] === 'inspect') process.exit(1);
const record = process.env.STAND_IN_CALLS;
appendFileSync(record, JSON.stringify({ args: process.argv.slice(2), cwd: process.cwd() }) + '\\n');
const status = join(require('node:path').dirname(record), 'status');
process.exit(existsSync(status) ? Number(readFileSync(status, 'utf8')) : 0);
`;

let root;
let calls;
before(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), `konzilo-dev-build-run-${process.pid}-`)));
  calls = join(root, 'calls');
});
after(() => rmSync(root, { recursive: true, force: true }));
beforeEach(() => {
  rmSync(calls, { force: true });
  rmSync(join(root, 'status'), { force: true });
});

// Each call, but for the name Compose's one-off container is given (developer-ended.test.js).
const called = () => (existsSync(calls) ? readFileSync(calls, 'utf8').trim().split('\n').map((line) => JSON.parse(line)) : [])
  .map(({ args, cwd }) => ({ args: args.filter((arg, at) => arg !== '--name' && args[at - 1] !== '--name'), cwd }));
const standIn = (path) => {
  mkdirSync(join(path, '..'), { recursive: true });
  writeFileSync(path, STAND_IN);
  chmodSync(path, 0o755);
};

describe('on the developer\'s computer', () => {
  let site;
  let bin;
  before(() => {
    site = join(root, 'lantern');
    bin = join(root, 'bin');
    mkdirSync(site, { recursive: true });
    standIn(join(bin, 'docker'));
    writeFileSync(join(site, 'package.json'), '{\n  "name": "lantern",\n  "scripts": { "dev": "konzilo dev", "build": "konzilo build", "check": "node check.js" },\n  "engines": { "konzilo": "0.42" }\n}\n');
    writeFileSync(join(site, '.env'), 'KONZILO_SITE=lantern\nKONZILO_PORT_SITE=20101\nKONZILO_PORT_ADMIN=20102\nKONZILO_PORT_DEV=20106\n');
  });
  const run = (args) => {
    const env = { ...process.env, PATH: `${bin}:${process.env.PATH}`, STAND_IN_CALLS: calls, KONZILO_CORE: core, KONZILO_SITE_DIR: site };
    for (const name of ['KONZILO_PORT_DEV', 'KONZILO_LOCAL_HOST', 'COMPOSE_FILE', 'COMPOSE_ENV_FILES']) delete env[name];
    return spawnSync(process.execPath, [command, ...args], { cwd: site, env, encoding: 'utf8' });
  };

  test('konzilo dev runs Astro\'s dev server in Konzilo\'s image at the site\'s port, and says where', () => {
    const dev = run(['dev', '--open']);
    assert.equal(dev.status, 0, dev.stderr);
    assert.deepEqual(called().map(({ args, cwd }) => ({ args, cwd })), [{ args: ['compose', '--project-directory', site, 'run', '--rm', '--service-ports', 'develop', 'dev', '--open'], cwd: site }]);
    assert.equal(dev.stdout, 'The dev server: http://localhost:20106, reloading as the site\'s files change\n');
  });

  test('konzilo build and konzilo run <script> run in Konzilo\'s image, with what follows passed on', () => {
    assert.equal(run(['build']).status, 0);
    assert.equal(run(['run', 'check', '--', '--quick']).status, 0);
    assert.deepEqual(called().map(({ args }) => args), [
      ['compose', '--project-directory', site, 'run', '--rm', 'develop', 'build'],
      ['compose', '--project-directory', site, 'run', '--rm', 'develop', 'run', 'check', '--quick'],
    ]);
  });

  test('passes the image\'s exit status on', () => {
    writeFileSync(join(root, 'status'), '3');
    assert.equal(run(['build']).status, 3);
  });

  test('konzilo run takes a script of the site\'s own package.json, and names those there are', () => {
    const none = run(['run']);
    assert.equal(none.status, 2);
    assert.match(none.stderr, /run takes the name of a script of the site's package\.json: dev, build, check/);
    const unknown = run(['run', 'deploy']);
    assert.equal(unknown.status, 1);
    assert.equal(unknown.stderr, 'konzilo: the site\'s package.json has no script deploy: its scripts are dev, build, check\n');
    assert.deepEqual(called(), []);
  });

  test('refuses a site that lists Astro, naming the line, and runs nothing', () => {
    const manifest = readFileSync(join(site, 'package.json'), 'utf8');
    writeFileSync(join(site, 'package.json'), '{\n  "name": "lantern",\n  "devDependencies": { "astro": "7.4.13" }\n}\n');
    try {
      for (const args of [['dev'], ['build'], ['run', 'check']]) {
        const refused = run(args);
        assert.equal(refused.status, 1, args.join(' '));
        assert.match(refused.stderr, /^konzilo: package\.json:3: "astro" comes from Konzilo's images, as "@konzilo\/core" does, never from a site's own packages: remove "astro": "7\.4\.13" from "devDependencies"$/m);
      }
      assert.deepEqual(called(), []);
    } finally {
      writeFileSync(join(site, 'package.json'), manifest);
    }
  });
});

// A copy of the site's code that takes the core from the image, as Konzilo's image makes it: the
// core at node_modules/@konzilo/core, and Astro's command at node_modules/.bin/astro.
describe('in Konzilo\'s image', () => {
  let copy;
  before(() => {
    copy = join(root, 'work/site');
    mkdirSync(join(copy, 'node_modules/@konzilo'), { recursive: true });
    symlinkSync(core, join(copy, 'node_modules/@konzilo/core'));
    standIn(join(copy, 'node_modules/.bin/astro'));
    symlinkSync('../@konzilo/core/bin/konzilo.js', join(copy, 'node_modules/.bin/konzilo'));
    writeFileSync(join(copy, 'package.json'), '{\n  "name": "lantern",\n  "scripts": { "build": "konzilo build", "check": "node -e \\"process.exit(Number(process.argv[1]))\\" 4" }\n}\n');
  });
  const run = (args, more = {}) => spawnSync(process.execPath, [command, ...args], { cwd: copy, env: { ...process.env, STAND_IN_CALLS: calls, KONZILO_SITE_DIR: '', ...more }, encoding: 'utf8' });

  test('konzilo build is Astro\'s build, with the demo content first where the copy has no content', () => {
    const built = run(['build', '--verbose']);
    assert.equal(built.status, 0, built.stderr);
    assert.deepEqual(called().map(({ args, cwd }) => ({ args, cwd })), [{ args: ['build', '--verbose'], cwd: copy }]);
    assert.match(built.stdout, /^konzilo: copied the demo content in .* into .*\/work\/site\/content$/m);
    assert.ok(existsSync(join(copy, 'content')));
  });

  test('konzilo dev is Astro\'s dev server, with what follows passed on, and the content left as it is', () => {
    writeFileSync(join(copy, 'content/kept.md'), 'kept\n');
    const dev = run(['dev', '--port', '20106']);
    assert.equal(dev.status, 0, dev.stderr);
    assert.deepEqual(called().map(({ args }) => args), [['dev', '--port', '20106']]);
    assert.equal(readFileSync(join(copy, 'content/kept.md'), 'utf8'), 'kept\n');
  });

  test('as npm run build calls it, and with Astro\'s exit status passed on', () => {
    writeFileSync(join(root, 'status'), '1');
    const built = spawnSync('npm', ['run', 'build', '--silent'], { cwd: copy, env: { ...process.env, STAND_IN_CALLS: calls, KONZILO_SITE_DIR: '' }, encoding: 'utf8' });
    assert.equal(built.status, 1);
    assert.deepEqual(called().map(({ args }) => args), [['build']]);
  });

  test('konzilo run <script> runs the site\'s own script, its status passed on', () => {
    assert.equal(run(['run', 'check']).status, 4);
  });
});
